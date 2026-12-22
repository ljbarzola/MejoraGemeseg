import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { MapPinned, Plus, X } from 'lucide-react';
import { updateConfigCustodias } from '../../../services/custodia.service';
import type { ConfigCustodias } from '../../../types/custodiaGuia';
import { INTERVALOS_MARCACION_SUGERIDOS, type ConfigSeguimiento } from '../../../types/custodiaSeguimiento';
import ErrorBanner from '../../common/ErrorBanner';
import BloqueConfig from './BloqueConfig';
import FaltaLista, { type FaltaFormulario } from '../../common/FaltaLista';
import { mensajeDeError } from '../ClienteSelect';
import '../../../styles/custodiaMonitoreo.css';

const MAX_MOTIVOS = 20;
const MAX_LARGO_MOTIVO = 40;

/** Los campos numéricos se editan como texto (así se puede borrar y volver a escribir) y se validan al guardar. */
interface FormSeg {
  intervalo: string;
  auto: string;
  tolerancia: string;
  paradaMin: string;
  paradaRadio: string;
  puntoRadio: string;
  /** M-087: horas antes de salir desde las que el celular del custodio ve el detalle del viaje. */
  horasDetalle: string;
  motivos: string[];
}

const formDe = (c: ConfigSeguimiento): FormSeg => ({
  intervalo: String(c.intervaloMarcacionMin),
  auto: String(c.ubicacionAutoMin),
  tolerancia: String(c.toleranciaMarcacionMin),
  paradaMin: String(c.paradaMinutos),
  paradaRadio: String(c.paradaRadioM),
  puntoRadio: String(c.puntoRutaRadioM),
  horasDetalle: String((c as Partial<ConfigCustodias>).horasDetalleCampo ?? 2),
  motivos: [...c.paradaMotivos],
});

/** Rangos que acepta el servidor (en producción el servidor exige además un mínimo mayor para el intervalo y la ubicación). */
const RANGOS = {
  intervalo: { min: 1, max: 240 },
  auto: { min: 1, max: 120 },
  tolerancia: { min: 0, max: 60 },
  paradaMin: { min: 2, max: 240 },
  paradaRadio: { min: 20, max: 2000 },
  puntoRadio: { min: 50, max: 5000 },
  horasDetalle: { min: 0, max: 72 },
} as const;
type ClaveNum = keyof typeof RANGOS;

const ETIQUETA: Record<ClaveNum, string> = {
  intervalo: 'Marcar cada',
  auto: 'Ubicación automática cada',
  tolerancia: 'Tolerancia',
  paradaMin: 'Minutos sin moverse',
  paradaRadio: 'Distancia para contar como «sin moverse»',
  puntoRadio: 'Radio de un punto de la ruta',
  horasDetalle: 'Mostrar el viaje desde',
};

function numeroValido(texto: string, clave: ClaveNum): boolean {
  const t = texto.trim();
  if (!/^\d+$/.test(t)) return false;
  const n = Number(t);
  return n >= RANGOS[clave].min && n <= RANGOS[clave].max;
}

function CampoNumero({
  id, clave, valor, onChange, soloLectura, unidad, ejemplo, ayuda,
}: {
  id: string; clave: ClaveNum; valor: string; onChange: (v: string) => void; soloLectura: boolean; unidad: string; ejemplo: string; ayuda: string;
}) {
  const mal = valor.trim() !== '' && !numeroValido(valor, clave);
  return (
    <div className="form-group">
      <label htmlFor={id}>{ETIQUETA[clave]} *</label>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <input
          id={id} type="number" inputMode="numeric" min={RANGOS[clave].min} max={RANGOS[clave].max} step={1}
          value={valor} disabled={soloLectura} onChange={(e) => onChange(e.target.value)} placeholder={`Ej: ${ejemplo}`}
          style={{ width: 110, ...(mal ? { borderColor: '#e53e3e' } : {}) }} aria-invalid={mal}
        />
        <span style={{ fontSize: '0.82rem', color: '#718096' }}>{unidad}</span>
      </div>
      {mal
        ? <span className="field-error" role="alert">Escribe un número entero entre {RANGOS[clave].min} y {RANGOS[clave].max}.</span>
        : <span className="seguimiento-ayuda">{ayuda}</span>}
    </div>
  );
}

/**
 * Pestaña «Seguimiento» de la Configuración de Custodias (Fase C): cada cuánto marca el custodio, cada cuánto el
 * celular toma su ubicación, cuándo una parada se considera larga y qué motivos de parada ofrece el celular. Cada viaje
 * puede cambiar su propio intervalo de marcación; el resto vale para todos.
 */
export default function SeguimientoConfig({
  config, soloLectura, onConfig,
}: {
  config: ConfigCustodias;
  soloLectura: boolean;
  onConfig: (c: ConfigCustodias) => void;
}) {
  const [form, setForm] = useState<FormSeg>(() => formDe(config));
  const [otroIntervalo, setOtroIntervalo] = useState(() => !(INTERVALOS_MARCACION_SUGERIDOS as readonly number[]).includes(config.intervaloMarcacionMin));
  const [nuevoMotivo, setNuevoMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const motivoRef = useRef<HTMLInputElement>(null);

  // Si la configuración cambia desde fuera (se vuelve a leer), el formulario la sigue.
  useEffect(() => {
    setForm(formDe(config));
    setOtroIntervalo(!(INTERVALOS_MARCACION_SUGERIDOS as readonly number[]).includes(config.intervaloMarcacionMin));
  }, [config]);

  const poner = (patch: Partial<FormSeg>) => { setForm((f) => ({ ...f, ...patch })); setAviso(''); };
  const original = formDe(config);
  const cambio = JSON.stringify(form) !== JSON.stringify(original);

  const faltan: FaltaFormulario[] = (Object.keys(RANGOS) as ClaveNum[])
    .filter((k) => !numeroValido(form[k], k))
    .map((k) => ({ id: `seg-${k}`, etiqueta: ETIQUETA[k], tipo: form[k].trim() === '' ? 'falta' as const : 'revisar' as const }));

  function agregarMotivo() {
    const m = nuevoMotivo.trim().slice(0, MAX_LARGO_MOTIVO);
    if (!m) return;
    if (form.motivos.some((x) => x.toLowerCase() === m.toLowerCase())) { setNuevoMotivo(''); return; }
    if (form.motivos.length >= MAX_MOTIVOS) return;
    poner({ motivos: [...form.motivos, m] });
    setNuevoMotivo('');
    motivoRef.current?.focus();
  }
  const alTeclearMotivo = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); agregarMotivo(); }
  };

  async function guardar() {
    setError('');
    setAviso('');
    if (faltan.length) return;
    // Un motivo escrito y sin añadir también cuenta: así no se pierde si se pulsa «Guardar» directo.
    const pendiente = nuevoMotivo.trim().slice(0, MAX_LARGO_MOTIVO);
    const motivos = pendiente && !form.motivos.some((x) => x.toLowerCase() === pendiente.toLowerCase()) && form.motivos.length < MAX_MOTIVOS
      ? [...form.motivos, pendiente]
      : form.motivos;
    setGuardando(true);
    try {
      onConfig(await updateConfigCustodias({
        intervaloMarcacionMin: Number(form.intervalo),
        ubicacionAutoMin: Number(form.auto),
        toleranciaMarcacionMin: Number(form.tolerancia),
        paradaMinutos: Number(form.paradaMin),
        paradaRadioM: Number(form.paradaRadio),
        puntoRutaRadioM: Number(form.puntoRadio),
        horasDetalleCampo: Number(form.horasDetalle),
        paradaMotivos: motivos,
      }));
      setNuevoMotivo('');
      setAviso('Cambios guardados.');
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudieron guardar los cambios. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  const intervaloActual = Number(form.intervalo);
  const esSugerido = !otroIntervalo && (INTERVALOS_MARCACION_SUGERIDOS as readonly number[]).includes(intervaloActual);

  return (
    <BloqueConfig
      id="seguimiento" titulo="Seguimiento del viaje" icono={MapPinned}
      descripcion="Mientras el viaje va en camino, el custodio marca cada cierto tiempo («todo en orden»), el celular toma su ubicación y la oficina lo ve en Monitoreo. Si una marcación se atrasa más de la tolerancia, suena la alarma."
    >
      <ErrorBanner mensaje={error} />

      <div className="seguimiento-grid">
        <section className="seguimiento-bloque" aria-labelledby="seg-marcaciones">
          <h4 id="seg-marcaciones">Marcaciones</h4>
          <p>Cada cuántos minutos el custodio debe marcar. Cada viaje puede escoger otro intervalo al crearlo.</p>
          <div className="form-group" id="seg-intervalo">
            <label>Marcar cada *</label>
            <div className="seguimiento-chips" role="group" aria-label="Intervalo de marcación por defecto">
              {INTERVALOS_MARCACION_SUGERIDOS.map((n) => (
                <button
                  key={n} type="button" className="seguimiento-chip" aria-pressed={!otroIntervalo && intervaloActual === n}
                  disabled={soloLectura} onClick={() => { setOtroIntervalo(false); poner({ intervalo: String(n) }); }}
                >
                  {n} min
                </button>
              ))}
              <button
                type="button" className="seguimiento-chip" aria-pressed={otroIntervalo || !esSugerido}
                disabled={soloLectura} onClick={() => setOtroIntervalo(true)}
              >
                Otro
              </button>
            </div>
            {(otroIntervalo || !esSugerido) && (
              <div style={{ marginTop: 8 }}>
                <CampoNumero
                  id="seg-intervalo-otro" clave="intervalo" valor={form.intervalo} onChange={(v) => poner({ intervalo: v })}
                  soloLectura={soloLectura} unidad="minutos" ejemplo="45" ayuda="Entre 1 y 240 minutos. En producción el mínimo es 5."
                />
              </div>
            )}
          </div>
          <div className="seguimiento-fila">
            <CampoNumero
              id="seg-tolerancia" clave="tolerancia" valor={form.tolerancia} onChange={(v) => poner({ tolerancia: v })}
              soloLectura={soloLectura} unidad="minutos" ejemplo="5" ayuda="Gracia antes de sonar la alarma."
            />
          </div>
        </section>

        <section className="seguimiento-bloque" aria-labelledby="seg-ubicacion">
          <h4 id="seg-ubicacion">Ubicación y paradas</h4>
          <p>El celular toma la ubicación solo mientras el viaje va en camino y la app está abierta con la pantalla encendida.</p>
          <div className="seguimiento-fila">
            <CampoNumero
              id="seg-auto" clave="auto" valor={form.auto} onChange={(v) => poner({ auto: v })}
              soloLectura={soloLectura} unidad="minutos" ejemplo="5" ayuda="Cada cuántos minutos el celular manda su ubicación al mapa. Lo menos que se puede poner es 2."
            />
            <CampoNumero
              id="seg-paradaMin" clave="paradaMin" valor={form.paradaMin} onChange={(v) => poner({ paradaMin: v })}
              soloLectura={soloLectura} unidad="minutos" ejemplo="10" ayuda="Si el vehículo no se mueve durante este tiempo, el celular pregunta «¿Estás detenido?»."
            />
            <CampoNumero
              id="seg-paradaRadio" clave="paradaRadio" valor={form.paradaRadio} onChange={(v) => poner({ paradaRadio: v })}
              soloLectura={soloLectura} unidad="metros" ejemplo="150" ayuda="Si el celular se mueve menos que esta distancia, se considera que el vehículo sigue en el mismo lugar."
            />
            <CampoNumero
              id="seg-puntoRadio" clave="puntoRadio" valor={form.puntoRadio} onChange={(v) => poner({ puntoRadio: v })}
              soloLectura={soloLectura} unidad="metros" ejemplo="300" ayuda="Cerca de un punto de la ruta, parar es normal."
            />
          </div>
        </section>
      </div>

      <section className="seguimiento-bloque" aria-labelledby="seg-celular" style={{ marginBottom: 14 }}>
        <h4 id="seg-celular">Detalle del viaje en el celular del custodio</h4>
        <p>Para que el custodio no tenga la ruta, el contenedor ni la hora de salida con mucha anticipación, el celular los muestra solo desde estas horas antes de la salida. Antes solo ve el número de guía y el cliente. Con 0 se muestra siempre.</p>
        <div className="seguimiento-fila">
          <CampoNumero
            id="seg-horasDetalle" clave="horasDetalle" valor={form.horasDetalle} onChange={(v) => poner({ horasDetalle: v })}
            soloLectura={soloLectura} unidad="horas antes de salir" ejemplo="2" ayuda="Por defecto 2 horas. Máximo 72."
          />
        </div>
      </section>

      <section className="seguimiento-bloque" aria-labelledby="seg-motivos" style={{ marginBottom: 16 }}>
        <h4 id="seg-motivos">Motivos de parada</h4>
        <p>Lo que el custodio puede elegir cuando se le pregunta por qué está detenido (el celular agrega «Otro» al final, con texto libre).</p>
        <div className="seguimiento-chips" id="seg-motivos-lista">
          {form.motivos.length === 0 && <span style={{ fontSize: '0.82rem', color: '#a0aec0' }}>Todavía no hay motivos: el custodio escribirá el suyo.</span>}
          {form.motivos.map((m) => (
            <span key={m} className="seguimiento-motivo">
              {m}
              {!soloLectura && (
                <button type="button" aria-label={`Quitar el motivo ${m}`} title="Quitar" onClick={() => poner({ motivos: form.motivos.filter((x) => x !== m) })}>
                  <X size={13} />
                </button>
              )}
            </span>
          ))}
        </div>
        {!soloLectura && (
          <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', maxWidth: 420 }}>
            {/* Dentro de un «form-group» para que lleve el mismo estilo que el resto de los campos de la app. */}
            <div className="form-group" style={{ flex: 1, minWidth: 0, margin: 0 }}>
              <input
                ref={motivoRef} id="seg-motivo-nuevo" value={nuevoMotivo} maxLength={MAX_LARGO_MOTIVO} placeholder="Ej: Gasolinera"
                aria-label="Nuevo motivo de parada" disabled={form.motivos.length >= MAX_MOTIVOS}
                onChange={(e) => setNuevoMotivo(e.target.value)} onKeyDown={alTeclearMotivo}
              />
            </div>
            <button type="button" className="btn-secondary" onClick={agregarMotivo} disabled={!nuevoMotivo.trim() || form.motivos.length >= MAX_MOTIVOS} style={{ padding: '6px 14px', fontSize: '0.82rem' }}>
              <Plus size={14} /> Agregar
            </button>
          </div>
        )}
        <span className="seguimiento-ayuda">{form.motivos.length} de {MAX_MOTIVOS} motivos. Cada uno, hasta {MAX_LARGO_MOTIVO} letras.</span>
      </section>

      {!soloLectura && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <button type="button" className="auth-btn" disabled={(!cambio && !nuevoMotivo.trim()) || guardando || faltan.length > 0} onClick={guardar}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </button>
          <FaltaLista faltan={faltan} />
          {aviso && !cambio && <span style={{ fontSize: '0.82rem', color: '#276749' }}>{aviso}</span>}
        </div>
      )}
    </BloqueConfig>
  );
}
