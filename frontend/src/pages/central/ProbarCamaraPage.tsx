import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import PageHeader from '../../components/common/PageHeader';
import PageTabs from '../../components/common/PageTabs';
import ErrorBanner from '../../components/common/ErrorBanner';
import { useCamaraPrueba, type Alarma, type Procesador } from '../../components/central/useCamaraPrueba';
import {
  analizarFotos, getEstadoPrueba, getRecursos,
  type EstadoPrueba, type ModeloPrueba, type RecursosEquipo, type ResultadoAnalisis,
} from '../../services/central-prueba.service';
import '../../styles/central-prueba.css';

type Pestana = 'laptop' | 'gemini';
interface Pico { cpu: number; ramUsadaGb: number; gpu: number; memoriaGpuMb: number; vatios: number }
interface Consulta extends ResultadoAnalisis { id: number; alarma: number; hora: string; pico: Pico | null; pensar: boolean }

const NOMBRE_MODELO: Record<ModeloPrueba, string> = {
  'gemini-3.5-flash-lite': 'Gemini económico',
  'gemini-3.8-flash': 'Gemini fuerte',
  'qwen3-vl:2b': 'Local (qwen3-vl 2B)',
};
const NIVEL = { normal: 'Normal', revisar: 'Revisar', alarma: 'Alarma' } as const;
const usd = (v: number) => `US$ ${v.toLocaleString('es-EC', { minimumFractionDigits: v < 0.01 ? 5 : 2, maximumFractionDigits: v < 0.01 ? 5 : 2 })}`;
const seg = (ms: number) => `${(ms / 1000).toLocaleString('es-EC', { maximumFractionDigits: 1 })} s`;
const num = (v: number) => v.toLocaleString('es-EC');
const wh = (v: number) => `${v.toLocaleString('es-EC', { maximumFractionDigits: 3 })} Wh`;
const reloj = (s: number) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

function subirPico(p: Pico | null, r: RecursosEquipo): Pico {
  return {
    cpu: Math.max(p?.cpu ?? 0, r.cpu),
    ramUsadaGb: Math.max(p?.ramUsadaGb ?? 0, r.ramUsadaGb),
    gpu: Math.max(p?.gpu ?? 0, r.gpu?.uso ?? 0),
    memoriaGpuMb: Math.max(p?.memoriaGpuMb ?? 0, r.gpu?.memoriaMb ?? 0),
    vatios: Math.max(p?.vatios ?? 0, r.gpu?.vatios ?? 0),
  };
}

export default function ProbarCamaraPage() {
  const camara = useCamaraPrueba();
  const [params, setParams] = useSearchParams();
  const pestana: Pestana = params.get('tab') === 'gemini' ? 'gemini' : 'laptop';

  const [estado, setEstado] = useState<EstadoPrueba | null>(null);
  const [recursos, setRecursos] = useState<RecursosEquipo | null>(null);
  const [reposo, setReposo] = useState<RecursosEquipo | null>(null);
  const [error, setError] = useState('');
  const [pregunta, setPregunta] = useState('');
  const [modeloGemini, setModeloGemini] = useState<ModeloPrueba>('gemini-3.5-flash-lite');
  const [pensarLocal, setPensarLocal] = useState(false);
  const [ocupado, setOcupado] = useState<ModeloPrueba | null>(null);
  const [consultas, setConsultas] = useState<Consulta[]>([]);
  const numero = useRef(0);
  const errorRef = useRef<HTMLDivElement>(null);
  const archivoRef = useRef<HTMLInputElement>(null);
  const enMarcha = camara.fuente === 'camara' || camara.fuente === 'video';

  useEffect(() => {
    getEstadoPrueba().then(setEstado).catch((e) => { console.error(e); setError('No se pudo preguntar al servidor qué modelos están listos.'); });
  }, []);

  useEffect(() => {
    let vigente = true;
    const leer = () => getRecursos().then((r) => { if (vigente) { setRecursos(r); setReposo((v) => v ?? r); } }).catch((e) => console.error(e));
    leer();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') leer(); }, 2000);
    return () => { vigente = false; window.clearInterval(t); };
  }, []);

  const mensaje = camara.error || error;
  useEffect(() => { if (mensaje) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [mensaje]);

  const analizar = async (modelo: ModeloPrueba, alarma: Alarma) => {
    setError('');
    setOcupado(modelo);
    // Mientras el modelo local trabaja se mide cada medio segundo, para quedarse con el pico.
    let pico: Pico | null = null;
    const pensar = modelo === 'qwen3-vl:2b' && pensarLocal;
    const medir = modelo === 'qwen3-vl:2b'
      ? window.setInterval(() => { getRecursos().then((r) => { pico = subirPico(pico, r); setRecursos(r); }).catch(() => {}); }, 500)
      : undefined;
    try {
      const r = await analizarFotos({ modelo, fotos: alarma.fotos.map((f) => f.slice(f.indexOf(',') + 1)), pregunta: pregunta.trim() || undefined, pensar: pensar || undefined, origen: alarma.origen.slice(0, 150) });
      numero.current++;
      setConsultas((c) => [{ ...r, id: numero.current, alarma: alarma.numero, hora: new Date().toLocaleTimeString('es-EC'), pico, pensar }, ...c]);
    } catch (e) {
      console.error(e);
      const m = (e as { response?: { data?: { message?: unknown } } }).response?.data?.message;
      setError(typeof m === 'string' ? m : 'No se pudo analizar. Vuelve a intentar.');
    } finally {
      window.clearInterval(medir);
      setOcupado(null);
      if (modelo !== 'qwen3-vl:2b') getEstadoPrueba().then(setEstado).catch(() => {});
    }
  };

  const modelo: ModeloPrueba = pestana === 'gemini' ? modeloGemini : 'qwen3-vl:2b';
  const listo = pestana === 'gemini' ? estado?.geminiListo : estado?.localListo;
  const visibles = consultas.filter((c) => (pestana === 'gemini' ? c.modelo !== 'qwen3-vl:2b' : c.modelo === 'qwen3-vl:2b'));
  const tokensEntrada = visibles.reduce((t, c) => t + c.tokensEntrada, 0);
  const tokensSalida = visibles.reduce((t, c) => t + c.tokensSalida, 0);
  const gasto = visibles.reduce((t, c) => t + c.costoUsd, 0);
  const medidas = visibles.filter((c) => c.consumo);
  const sumar = (de: (c: Consulta) => number) => medidas.reduce((t, c) => t + de(c), 0);
  const conEnergia = medidas.filter((c) => c.consumo?.energiaWh != null);

  return (
    <div className="page-container">
      <PageHeader eyebrow="Central" title="Probar cámara"
        description="Banco de pruebas: usa la cámara o sube una imagen o un video. Cuando hay movimiento se toman 4 fotos y le pides a un modelo que diga qué pasó." />
      <PageTabs label="Dónde corre el modelo" value={pestana} onChange={(t) => setParams({ tab: t })}
        tabs={[{ key: 'laptop', label: 'En esta laptop' }, { key: 'gemini', label: 'Gemini (Google)' }]} />
      <div ref={errorRef}><ErrorBanner mensaje={mensaje} /></div>

      <div className="prueba-columnas">
        <section className="prueba-caja" aria-label="Cámara">
          <div className="prueba-video">
            <video ref={camara.videoRef} muted playsInline />
            <img ref={camara.imagenRef} alt={camara.archivo} hidden={camara.fuente !== 'imagen'} />
            <canvas ref={camara.marcoRef} />
            {!camara.fuente && <p>Enciende la cámara o sube un archivo</p>}
          </div>
          {camara.fuente === 'video' && (
            <div className="prueba-reproductor">
              <button type="button" className="btn-secondary" onClick={camara.alternarVideo}>{camara.video.reproduciendo ? 'Pausar' : 'Reproducir'}</button>
              {/* Algunas grabaciones de pantalla no traen la duración: ahí no hay barra que mover. */}
              {camara.video.duracion > 0 && (
                <input type="range" min={0} max={camara.video.duracion} step={0.1} value={camara.video.segundo}
                  onChange={(e) => camara.irA(Number(e.target.value))} aria-label="Posición del video" />
              )}
              <span>{reloj(camara.video.segundo)}{camara.video.duracion > 0 && ` / ${reloj(camara.video.duracion)}`}</span>
            </div>
          )}
          {camara.archivo && <p className="prueba-nota">{camara.archivo}</p>}
          {(camara.fuente === 'camara' || camara.fuente === 'video') && <p className="prueba-nota">Deja esta pestaña a la vista: si la escondes, el navegador frena la vigilancia.</p>}
          {camara.fuente === 'video' && camara.vigilando && !camara.capturando && camara.video.duracion > 0 && camara.video.segundo >= camara.video.duracion - 0.3 && (
            <p className="prueba-nota prueba-rojo" role="status">El video terminó sin que se notara movimiento. Sube la sensibilidad a «Alta» y pulsa «Reproducir», o usa «Capturar ahora».</p>
          )}
          <div className="prueba-botones">
            {camara.fuente === 'camara'
              ? <button type="button" className="btn-secondary" onClick={camara.apagar}>Apagar cámara</button>
              : <button type="button" className="auth-btn" onClick={camara.encender} disabled={camara.cargando}>{camara.cargando ? 'Abriendo...' : 'Encender cámara'}</button>}
            <button type="button" className="btn-secondary" onClick={() => archivoRef.current?.click()} disabled={camara.cargando}>Subir imagen o video</button>
            <input ref={archivoRef} type="file" accept="image/*,video/mp4,video/webm,video/quicktime" hidden
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) camara.abrirArchivo(f); }} />
            {camara.archivo && <button type="button" className="btn-secondary" onClick={camara.apagar}>Quitar archivo</button>}
            {enMarcha && (
              <>
                <button type="button" className="btn-secondary" onClick={camara.capturar} disabled={camara.capturando}>Capturar ahora</button>
                <button type="button" className="btn-secondary" onClick={camara.vigilar} disabled={camara.vigilando || camara.capturando}>Vigilar de nuevo</button>
              </>
            )}
          </div>
          <div className="prueba-ajustes">
            <label>Sensibilidad al movimiento
              <select value={camara.sensibilidad} onChange={(e) => camara.setSensibilidad(e.target.value as 'baja' | 'media' | 'alta')}>
                <option value="baja">Baja</option><option value="media">Media</option><option value="alta">Alta</option>
              </select>
            </label>
            <label>El detector usa
              <select value={camara.procesador} onChange={(e) => camara.setProcesador(e.target.value as Procesador)}>
                <option value="CPU">El procesador</option><option value="GPU">La tarjeta gráfica</option>
              </select>
            </label>
          </div>
          <dl className="prueba-datos">
            <div><dt>Movimiento (sin IA)</dt><dd className={camara.hayMovimiento ? 'prueba-rojo' : ''}>{enMarcha ? `${camara.hayMovimiento ? 'Sí' : 'No'} · ${Math.round(camara.movimiento * 100)}% de la imagen` : '—'}</dd></div>
            <div><dt>El detector ve</dt><dd>{camara.vio.length ? camara.vio.join(', ') : '—'}</dd></div>
            <div><dt>El detector tarda</dt><dd>{camara.msDetector ? `${camara.msDetector} ms por cuadro` : '—'}</dd></div>
          </dl>
        </section>

        <div className="prueba-derecha">
          <section className="prueba-caja" aria-label="Última alarma">
            {pestana === 'gemini' && (
              <p className="prueba-aviso" role="note">
                <strong>Estas fotos salen de tu computadora.</strong> Al pulsar «Preguntar a Gemini», las fotos de la alarma se envían a Google (de un video van solo esas fotos, no el video). Si no quieres que salgan, usa la pestaña «En esta laptop».
              </p>
            )}
            <h3>{camara.alarma ? `Alarma ${camara.alarma.numero} · ${camara.alarma.hora}` : 'Última alarma'}</h3>
            {camara.capturando && <p className="prueba-nota" role="status">Tomando las 4 fotos...</p>}
            {!camara.capturando && !camara.alarma && <p className="prueba-nota">Enciende la cámara y muévete, o sube una imagen o un video: aquí quedan las fotos.</p>}
            {camara.alarma && (
              <>
                <div className={camara.alarma.fotos.length === 1 ? 'prueba-fotos prueba-fotos--una' : 'prueba-fotos'}>{camara.alarma.fotos.map((f, i) => <img key={i} src={f} alt={`Foto ${i + 1} de la alarma ${camara.alarma!.numero}`} />)}</div>
                <p className="prueba-nota">El detector vio: {camara.alarma.vio.join(', ') || 'nada conocido'}.</p>
              </>
            )}
            <div className="prueba-preguntar">
              <label>Pregunta extra (opcional)
                <input value={pregunta} onChange={(e) => setPregunta(e.target.value)} maxLength={300} placeholder="Ej: ¿alguien está forzando la puerta?" />
              </label>
              {pestana === 'gemini' && (
                <label>Modelo
                  <select value={modeloGemini} onChange={(e) => setModeloGemini(e.target.value as ModeloPrueba)}>
                    <option value="gemini-3.5-flash-lite">Económico</option><option value="gemini-3.8-flash">Fuerte</option>
                  </select>
                </label>
              )}
              {pestana === 'laptop' && (
                <label>Modo
                  <select value={pensarLocal ? 'pensar' : 'rapido'} onChange={(e) => setPensarLocal(e.target.value === 'pensar')}>
                    <option value="rapido">Rápido</option><option value="pensar">Piensa un poco</option>
                  </select>
                </label>
              )}
              <button type="button" className="auth-btn" disabled={!camara.alarma || !!ocupado || !listo}
                onClick={() => camara.alarma && analizar(modelo, camara.alarma)}>
                {ocupado ? 'Mirando...' : pestana === 'gemini' ? 'Preguntar a Gemini' : 'Preguntar al modelo local'}
              </button>
            </div>
            {estado && !listo && <p className="prueba-nota prueba-rojo">{pestana === 'gemini' ? 'Gemini no está configurado en este servidor.' : 'El modelo local no está disponible: abre Ollama.'}</p>}
          </section>

          <section className="prueba-caja" aria-label="Consumo">
            {pestana === 'laptop' ? (
              <>
                <h3>Consumo de la laptop</h3>
                <table className="prueba-consumo">
                  <thead><tr><th /><th>En reposo</th><th>Ahora</th></tr></thead>
                  <tbody>
                    <tr><th scope="row">Procesador</th><td>{reposo ? `${reposo.cpu}%` : '—'}</td><td>{recursos ? `${recursos.cpu}%` : '—'}</td></tr>
                    <tr><th scope="row">Memoria RAM</th><td>{reposo ? `${reposo.ramUsadaGb} GB` : '—'}</td><td>{recursos ? `${recursos.ramUsadaGb} de ${recursos.ramTotalGb} GB` : '—'}</td></tr>
                    <tr><th scope="row">Tarjeta gráfica</th><td>{reposo?.gpu ? `${reposo.gpu.uso}%` : '—'}</td><td>{recursos?.gpu ? `${recursos.gpu.uso}%` : '—'}</td></tr>
                    <tr><th scope="row">Memoria de la tarjeta</th><td>{reposo?.gpu ? `${reposo.gpu.memoriaMb} MB` : '—'}</td><td>{recursos?.gpu ? `${recursos.gpu.memoriaMb} de ${recursos.gpu.memoriaTotalMb} MB` : '—'}</td></tr>
                    <tr><th scope="row">Temperatura y energía de la tarjeta</th>
                      <td>{reposo?.gpu ? `${reposo.gpu.temperatura} °C · ${reposo.gpu.vatios ?? '—'} W` : '—'}</td>
                      <td>{recursos?.gpu ? `${recursos.gpu.temperatura} °C · ${recursos.gpu.vatios ?? '—'} W` : '—'}</td></tr>
                  </tbody>
                </table>
                <p className="prueba-nota">Son cifras de toda la laptop, con lo demás que tengas abierto.
                  {recursos?.modeloCargado ? ` El modelo local ocupa ${recursos.modeloCargado.memoriaMb} MB (${recursos.modeloCargado.enGpu}% en la tarjeta).` : ' El modelo local no está cargado en memoria.'}</p>
                <p className="prueba-nota">La memoria de la tarjeta casi no cambia entre preguntas: el modelo la reserva al cargarse y la suelta 5 minutos después de la última. «En reposo» es la lectura al abrir la pantalla; si el modelo ya estaba cargado, lo incluye.</p>
                <h3 className="prueba-subtitulo">Gastado por el modelo en esta pantalla</h3>
                {medidas.length ? (
                  <>
                    <dl className="prueba-datos">
                      <div><dt>Alarmas preguntadas</dt><dd>{medidas.length} ({sumar((c) => c.consumo!.llamadas)} llamadas al modelo)</dd></div>
                      <div><dt>Tokens de entrada</dt><dd>{num(sumar((c) => c.tokensEntrada))}, de ellos {num(sumar((c) => c.consumo!.tokensReutilizados))} reutilizados</dd></div>
                      <div><dt>Tokens de salida</dt><dd>{num(sumar((c) => c.tokensSalida))}</dd></div>
                      <div><dt>Tiempo ocupado</dt><dd>{seg(sumar((c) => c.ms))}</dd></div>
                      <div><dt>Energía de la tarjeta</dt><dd>{conEnergia.length ? wh(conEnergia.reduce((t, c) => t + c.consumo!.energiaWh!, 0)) : 'No se pudo leer el sensor'}</dd></div>
                    </dl>
                    <p className="prueba-nota">Medido en esta computadora. La energía es solo la de la tarjeta gráfica (sin procesador ni pantalla); 1.000 Wh son 1 kWh de la planilla.</p>
                  </>
                ) : <p className="prueba-nota">Aparece cuando le preguntes por una alarma.</p>}
              </>
            ) : (
              <>
                <h3>Consumo de Gemini</h3>
                <dl className="prueba-datos">
                  <div><dt>Consultas de hoy</dt><dd>{estado ? `${estado.consultasGemini} de ${estado.topeGemini}` : '—'}</dd></div>
                  <div><dt>Tokens en esta pantalla</dt><dd>{tokensEntrada.toLocaleString('es-EC')} de entrada · {tokensSalida.toLocaleString('es-EC')} de salida</dd></div>
                  <div><dt>Gastado en esta pantalla</dt><dd>{usd(gasto)}</dd></div>
                  <div><dt>Si fueran 200 alarmas al día</dt><dd>{visibles.length ? `${usd((gasto / visibles.length) * 200 * 30)} al mes` : '—'}</dd></div>
                </dl>
                <p className="prueba-nota">Precio de lista; el del modelo fuerte es el que rige desde enero de 2027.</p>
              </>
            )}
          </section>

          <section className="prueba-caja" aria-label="Respuestas">
            <h3>Respuestas</h3>
            {!visibles.length && <p className="prueba-nota">Todavía no le has preguntado nada.</p>}
            <ul className="prueba-respuestas">
              {visibles.map((c) => (
                <li key={c.id}>
                  <div><span className={`prueba-nivel prueba-nivel--${c.nivel}`}>{NIVEL[c.nivel]}</span><strong>{c.accion}</strong></div>
                  {!!c.alertas?.length && <p className="prueba-rojo">Alarma por: {c.alertas.join(', ')}.</p>}
                  {c.respuesta && <p>{c.respuesta}</p>}
                  <p className="prueba-nota">
                    Alarma {c.alarma} · {NOMBRE_MODELO[c.modelo]}{c.modelo === 'qwen3-vl:2b' ? (c.pensar ? ', piensa un poco' : ', rápido') : ''} · {c.hora} · tardó {seg(c.ms)}
                    {c.msCarga !== null && c.msCarga > 1000 ? ` (${seg(c.msCarga)} fueron cargar el modelo)` : ''}
                    {c.costoUsd ? ` · ${usd(c.costoUsd)}` : ''}
                    {c.pico ? ` · pico: procesador ${c.pico.cpu}%, tarjeta ${c.pico.gpu}%, ${c.pico.memoriaGpuMb} MB` : ''}
                  </p>
                  {c.consumo && (
                    <p className="prueba-nota">
                      {c.consumo.llamadas} llamadas · tokens: {num(c.tokensEntrada)} de entrada ({num(c.consumo.tokensReutilizados)} reutilizados) y {num(c.tokensSalida)} de salida
                      {c.consumo.tokensPorSegundo ? ` · escribe ${c.consumo.tokensPorSegundo} por segundo` : ''}
                      {c.consumo.energiaWh != null ? ` · ${wh(c.consumo.energiaWh)} de la tarjeta (${c.consumo.vatios} W de media)` : ''}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
