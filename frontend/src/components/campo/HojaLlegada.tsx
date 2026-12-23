import { Children, useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, Flag, PenLine } from 'lucide-react';
import type { FotoPedida } from '../../types/custodiaCampo';
import { camposFaltantes, cargaFaltante, gruposDeCarga, gruposDeDatos } from '../../utils/guiaCampo';
import { horaEC } from '../../utils/formatoCampo';
import type { AccionesViaje, VistaViaje } from './PantallaViaje';
import Campo, { Req } from './Campo';
import DatosGuia from './DatosGuia';
import FirmaPad, { FirmaCampos, type DatosFirmaPad, type EstadoFirma, type FirmaCamposHandle } from './FirmaPad';
import FotosSlot from './FotosSlot';
import Hoja from './Hoja';
import { AvisoBorrador, useBorrador } from './borrador';
import { irAlCampo, useErrores, type Fallo } from './errores';
import CampoTextoDictado from './Dictado';

/**
 * «Llegamos»: UN solo botón que abre esta hoja con todo lo que pide la llegada, en orden y con lo obligatorio
 * marcado con asterisco: (1) dónde llegaron, (2) las fotos de llegada, (3) los datos de la guía que faltan y
 * (4) la firma del cliente si el viaje la pide al llegar. «Confirmar llegada» guarda todo junto en la cola del
 * celular (la firma primero, la llegada después) con la hora de ese momento, y funciona igual sin señal.
 * Lo escrito se guarda como borrador por si la pantalla se cierra a medias (por ejemplo al abrir la cámara).
 */
export default function HojaLlegada({ vista, acciones, onClose, onError, alertas }: {
  vista: VistaViaje;
  acciones: AccionesViaje;
  onClose: () => void;
  onError: (m: string) => void;
  /** Avisos de lo que el servidor rechazó (por ejemplo una firma muy pesada): la hoja tapa la pantalla, así que también se ven aquí. */
  alertas?: ReactNode;
}) {
  const { viaje } = vista;
  const pedidas: FotoPedida[] = viaje.fotosPedidas?.LLEGADA ?? [];
  const fotosDe = (nombre: string) => vista.fotos.filter((f) => f.momento === 'LLEGADA' && f.etiqueta === nombre);
  const faltanFotos = pedidas.filter((p) => p.obligatoria && fotosDe(p.nombre).length === 0).map((p) => p.nombre);
  const faltanDatos = camposFaltantes(gruposDeDatos(vista.grupos));
  // Contenedores u haciendas: los registra el custodio (la oficina pudo dejarlos vacíos). Se mira el estado local, con lo que está por subir.
  // Los campos obligatorios de cada hacienda se llenan dentro de la hacienda: se piden junto con la carga.
  const faltaCarga = [...cargaFaltante(vista.guia, viaje.tipo), ...camposFaltantes(gruposDeCarga(vista.grupos))];
  const pideFirma = viaje.firmaMomento === 'LLEGADA' || viaje.firmaMomento === 'AMBOS';
  const firmaHecha = vista.firmas.find((f) => f.momento === 'LLEGADA');
  // Firma del custodio a cargo (puede ser el chofer): solo él firma por el equipo, con el dedo en este celular. No bloquea la llegada.
  // Firma en los mismos momentos que el cliente: aquí solo si el viaje pide firma al llegar (sin firma del cliente, tampoco esta).
  const equipo = pideFirma ? (viaje.personal ?? []).filter((p) => p.rol === viaje.aCargo) : [];
  const firmaEquipoDe = (_rol: string) => vista.firmas.find((f) => f.momento === 'EQUIPO:LLEGADA');
  const sinFirmarEquipo = equipo.filter((p) => !firmaEquipoDe(p.rol));
  const [firmandoRol, setFirmandoRol] = useState<string | null>(null);
  const firmante = equipo.find((p) => p.rol === firmandoRol) ?? null;

  // Si el lugar ya se conocía (lo puso Operaciones o el custodio en «Destino»), se muestra tal cual.
  const dirConocida = (viaje.llegada.direccion ?? '').trim();
  const ciudadConocida = (viaje.llegada.ciudad ?? '').trim();

  const control = useBorrador('llegada', { direccion: '', ciudad: '', motivo: '' });
  const { direccion, ciudad, motivo } = control.valor;
  const { errores, limpiar, fallar } = useErrores();
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [verDatos, setVerDatos] = useState(false);
  // Pregunta final antes de cerrar el viaje: con firma, una confirmación simple; sin firma, el motivo (2026-12-22).
  const [cierre, setCierre] = useState<null | { sinFirma: boolean; datosFirma: DatosFirmaPad | null }>(null);
  const [motivoSinFirma, setMotivoSinFirma] = useState('');
  const [errorMotivo, setErrorMotivo] = useState('');
  const [firmarDeNuevo, setFirmarDeNuevo] = useState(false);
  const firma = useRef<FirmaCamposHandle>(null);
  const [estadoFirma, setEstadoFirma] = useState<EstadoFirma>({ completo: false, algo: false, falta: [] });

  const mostrarPad = pideFirma && (!firmaHecha || firmarDeNuevo);
  // «Confirmar llegada» espera a que la firma tenga lo obligatorio solo cuando la empresa la exige. Si es opcional y falta,
  // al confirmar se pide el motivo de cerrar sin la firma del cliente.
  const firmaIncompleta = mostrarPad && viaje.firmaObligatoria && !estadoFirma.completo;

  /** Revisa lo obligatorio y, si todo está, abre la pregunta final (nunca cierra el viaje de un solo toque). */
  function revisar() {
    setError('');
    const fallos: Fallo[] = [];
    if (faltanFotos.length && !motivo.trim()) fallos.push({ id: 'llegada-motivo', mensaje: 'Escribe por qué no tomaste las fotos para poder llegar.' });
    if (faltaCarga.length) fallos.push({ id: 'llegada-carga', mensaje: `Falta registrar ${faltaCarga.join(', ')}.` });
    if (faltanDatos.length) fallos.push({ id: 'llegada-datos', mensaje: `Faltan datos obligatorios: ${faltanDatos.join(', ')}.` });
    // La firma se valida aparte: es obligatoria o, si es opcional, solo si ya empezó a llenarla. Si ya hay otros
    // fallos arriba, la firma deja sus mensajes bajo sus campos pero la vista va al primero de la lista.
    let datosFirma: DatosFirmaPad | null = null;
    let firmaInvalida = false;
    if (mostrarPad && (viaje.firmaObligatoria || estadoFirma.completo)) {
      datosFirma = firma.current?.validar(fallos.length === 0) ?? null;
      firmaInvalida = !datosFirma;
    }
    if (fallos.length || firmaInvalida) {
      if (fallos.length) fallar(fallos);
      return;
    }
    // Sin la firma del cliente (el viaje la pide al llegar y no hay nombre o trazo): se pide el motivo.
    const sinFirma = pideFirma && !datosFirma && !(firmaHecha && !firmarDeNuevo);
    setMotivoSinFirma('');
    setErrorMotivo('');
    setCierre({ sinFirma, datosFirma });
  }

  async function confirmar(sinFirmaMotivo?: string) {
    const datosFirma = cierre?.datosFirma ?? null;
    setGuardando(true);
    try {
      await acciones.onLlegada({
        texto: faltanFotos.length ? `Sin fotos (${faltanFotos.join(', ')}). Motivo: ${motivo.trim()}` : undefined,
        direccion: dirConocida ? undefined : direccion.trim() || undefined,
        ciudad: ciudadConocida ? undefined : ciudad.trim() || undefined,
        firma: datosFirma ?? undefined,
        ...(sinFirmaMotivo ? { sinFirmaMotivo } : {}),
      });
      control.terminar();
      firma.current?.terminar();
      onClose();
    } catch (err) {
      console.error(err);
      setCierre(null);
      setError('No se pudo guardar en el celular. Inténtalo de nuevo.');
      setGuardando(false);
    }
  }

  // Numeración de los pasos según lo que este viaje pide.
  let n = 0;
  const paso = () => ++n;
  const lugar = paso();
  const pasoFotos = pedidas.length > 0 ? paso() : 0;
  const pasoCarga = faltaCarga.length > 0 ? paso() : 0;
  const pasoDatos = faltanDatos.length > 0 ? paso() : 0;
  const pasoEquipo = equipo.length > 0 ? paso() : 0;
  const pasoFirma = pideFirma ? paso() : 0;

  // Si llega un aviso con la hoja abierta (el cuerpo de la hoja se desplaza), se lleva la vista hasta él.
  const zonaAlertas = useRef<HTMLDivElement>(null);
  const cuantasAlertas = Children.count(alertas);
  useEffect(() => {
    if (cuantasAlertas > 0) zonaAlertas.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [cuantasAlertas]);

  return (
    <>
      <Hoja titulo="Llegamos" onClose={onClose} bloqueada={guardando || !!cierre}>
        <p className="cp-leyenda">Los campos con <Req /> son obligatorios. Lo que escribas se guarda aunque salgas de la pantalla.</p>
        <AvisoBorrador control={control} />
        {error && <div className="cp-msg cp-msg--error" role="alert">{error}</div>}
        {cuantasAlertas > 0 && <div ref={zonaAlertas} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>{alertas}</div>}

        <section className="cp-paso">
          <h3><span className="cp-paso-num">{lugar}</span> ¿Dónde llegaron?</h3>
          {dirConocida ? (
            <div className="cp-dato"><small>Dirección registrada</small><span>{dirConocida}</span></div>
          ) : (
            <Campo id="llegada-direccion" etiqueta="Dirección o lugar" ayuda="Opcional. Ayuda a Operaciones a saber dónde terminó el viaje.">
              <CampoTextoDictado id="llegada-direccion" value={direccion} onChange={(t) => control.poner({ direccion: t })} maxLength={200} placeholder="Ej: Bodega 4, vía a Durán" />
            </Campo>
          )}
          {ciudadConocida ? (
            <div className="cp-dato"><small>Ciudad registrada</small><span>{ciudadConocida}</span></div>
          ) : (
            <Campo id="llegada-ciudad" etiqueta="Ciudad">
              <CampoTextoDictado id="llegada-ciudad" value={ciudad} onChange={(t) => control.poner({ ciudad: t })} maxLength={100} placeholder="Ej: Guayaquil" />
            </Campo>
          )}
          {(dirConocida || ciudadConocida) && (
            <p className="cp-campo-ayuda" style={{ margin: 0 }}>Si el lugar es otro, toca «Todavía no llegamos» y corrígelo en la tarjeta «Destino».</p>
          )}
        </section>

        {pedidas.length > 0 && (
          <section className={`cp-paso${errores['llegada-motivo'] ? ' cp-paso--error' : ''}`}>
            <h3><span className="cp-paso-num">{pasoFotos}</span> Fotos de llegada</h3>
            <div>
              {pedidas.map((pedido) => (
                <FotosSlot
                  key={pedido.nombre} pedido={pedido} fotos={fotosDe(pedido.nombre)}
                  deshabilitada={guardando} viajeCreadoEn={viaje.creadoEn} onError={onError}
                  onFotos={(fs) => { acciones.onFotoSlot('LLEGADA', pedido.nombre, fs).catch(() => setError('No se pudo guardar la foto en el celular. Inténtalo de nuevo.')); }}
                />
              ))}
            </div>
            {faltanFotos.length > 0 && (
              <>
                <div className="cp-msg cp-msg--aviso">No tomaste: {faltanFotos.join(', ')}. Si no puedes, escribe por qué y llega igual.</div>
                <Campo id="llegada-motivo" etiqueta="¿Por qué no las tomaste?" obligatorio error={errores['llegada-motivo']}>
                  <CampoTextoDictado id="llegada-motivo" multiline value={motivo} onChange={(t) => { control.poner({ motivo: t }); limpiar('llegada-motivo'); }} maxLength={300} placeholder="Ej: La cámara del celular no funcionaba" invalido={!!errores['llegada-motivo']} />
                </Campo>
              </>
            )}
          </section>
        )}

        {faltaCarga.length > 0 && (
          <section id="llegada-carga" tabIndex={-1} className={`cp-paso${errores['llegada-carga'] ? ' cp-paso--error' : ''}`}>
            <h3><span className="cp-paso-num">{pasoCarga}</span> {viaje.tipo === 'PUERTO' ? 'Contenedores' : 'Haciendas'}<Req /></h3>
            <p className="cp-texto">Falta registrar {faltaCarga.join(', ')}.</p>
            {errores['llegada-carga'] && <span className="cp-campo-error" role="alert">{errores['llegada-carga']}</span>}
            <button type="button" className="cp-btn" onClick={() => { onClose(); window.setTimeout(() => irAlCampo('carga-sellos'), 80); }}>
              Ir a {viaje.tipo === 'PUERTO' ? 'Contenedores y sellos' : 'Haciendas y sellos'}
            </button>
          </section>
        )}

        {faltanDatos.length > 0 && (
          <section className={`cp-paso${errores['llegada-datos'] ? ' cp-paso--error' : ''}`}>
            <h3><span className="cp-paso-num">{pasoDatos}</span> Datos por completar<Req /></h3>
            <p className="cp-texto">Faltan: {faltanDatos.join(', ')}.</p>
            {errores['llegada-datos'] && <span className="cp-campo-error" role="alert">{errores['llegada-datos']}</span>}
            <button id="llegada-datos" type="button" className="cp-btn" onClick={() => { limpiar('llegada-datos'); setVerDatos(true); }}>Completar datos ({faltanDatos.length} por llenar)</button>
          </section>
        )}

        {equipo.length > 0 && (
          <section id="llegada-equipo" className="cp-paso">
            <h3>
              <span className={`cp-paso-num${sinFirmarEquipo.length === 0 ? ' cp-paso-num--ok' : ''}`}>{pasoEquipo}</span>
              Firma del {viaje.aCargo === 'chofer' ? 'chofer' : 'custodio'} a cargo (opcional)
            </h3>
            <p className="cp-texto">Quien va a cargo del viaje firma con el dedo. Su firma sale en el documento que recibe el cliente.</p>
            {equipo.map((p) => {
              const f = firmaEquipoDe(p.rol);
              return (
                <div key={p.rol} className="cp-resumen-fila" style={{ alignItems: 'center', gap: 8 }}>
                  <span style={{ flex: 1 }}><strong>{p.nombre}</strong><br /><small>{p.rol === 'chofer' ? 'Chofer a cargo' : 'Custodio a cargo'}{f ? ` · firmó a las ${horaEC(f.firmadaEn)}${f.pendiente ? ' · por subir' : ''}` : ''}</small></span>
                  <button type="button" className={`cp-btn cp-btn--chico${f ? ' cp-btn--suave' : ''}`} disabled={guardando} onClick={() => setFirmandoRol(p.rol)}>
                    {f ? <CheckCircle2 size={18} /> : <PenLine size={18} />} {f ? 'Firmar de nuevo' : 'Firmar'}
                  </button>
                </div>
              );
            })}
            {sinFirmarEquipo.length > 0 && <p className="cp-campo-ayuda" style={{ margin: 0 }}>Falta la firma de {sinFirmarEquipo.map((p) => p.nombre).join(', ')}. Puedes llegar igual, pero en el documento esa línea queda en blanco.</p>}
          </section>
        )}

        {pideFirma && (
          <section id="llegada-firma" className="cp-paso">
            <h3>
              <span className={`cp-paso-num${firmaHecha && !firmarDeNuevo ? ' cp-paso-num--ok' : ''}`}>{pasoFirma}</span>
              Firma del cliente{viaje.firmaObligatoria ? <Req /> : ' (opcional)'}
            </h3>
            {firmaHecha && !firmarDeNuevo ? (
              <>
                <div className="cp-firma-ok"><CheckCircle2 size={22} /> Firmó {firmaHecha.nombre}{firmaHecha.cargo ? ` (${firmaHecha.cargo})` : ''} a las {horaEC(firmaHecha.firmadaEn)}{firmaHecha.pendiente ? ' · por subir' : ''}</div>
                <button type="button" className="cp-btn cp-btn--suave" onClick={() => setFirmarDeNuevo(true)}>Firmar de nuevo</button>
              </>
            ) : (
              <>
                <p className="cp-texto">Quien recibe la carga puede ser cualquier persona: anota su nombre (y su cargo si lo dice) y pídele que firme con el dedo.</p>
                <FirmaCampos ref={firma} formulario="llegada-firma" quien="recibe" onEstado={setEstadoFirma} opcional={!viaje.firmaObligatoria} />
              </>
            )}
          </section>
        )}

        <button type="button" className="cp-btn cp-btn--ok" disabled={guardando || firmaIncompleta || faltaCarga.length > 0} onClick={revisar}>
          <Flag size={26} /> {guardando ? 'Guardando...' : 'Confirmar llegada'}
        </button>
        {faltaCarga.length > 0 && <p className="cp-campo-ayuda" style={{ margin: 0 }}>Para confirmar falta: {faltaCarga.join(' y ')}.</p>}
        {firmaIncompleta && estadoFirma.falta.length > 0 && <p className="cp-campo-ayuda" style={{ margin: 0 }}>Para confirmar falta, en la firma: {estadoFirma.falta.join(' y ')}.</p>}
        <button type="button" className="cp-btn cp-btn--suave" onClick={onClose} disabled={guardando}>Todavía no llegamos</button>
      </Hoja>

      {cierre && (
        <Hoja titulo={cierre.sinFirma ? 'Cerrar sin firma del cliente' : 'Confirmar llegada'} onClose={() => setCierre(null)} bloqueada={guardando}>
          {cierre.sinFirma ? (
            <>
              <div className="cp-msg cp-msg--aviso" role="alert">
                Vas a cerrar el viaje <strong>sin la firma del cliente</strong>
                {estadoFirma.falta.length > 0 ? ` (falta ${estadoFirma.falta.join(' y ')})` : ''}. La oficina verá el viaje marcado «Sin firma del cliente» con tu motivo.
              </div>
              <Campo id="llegada-sin-firma" etiqueta="¿Por qué no hay firma?" obligatorio error={errorMotivo}>
                <CampoTextoDictado
                  id="llegada-sin-firma" multiline value={motivoSinFirma} maxLength={300} invalido={!!errorMotivo}
                  onChange={(t) => { setMotivoSinFirma(t); setErrorMotivo(''); }} placeholder="Ej: El cliente no estaba en la bodega"
                />
              </Campo>
              <button
                type="button" className="cp-btn cp-btn--ok" disabled={guardando || motivoSinFirma.trim().length < 3}
                onClick={() => {
                  if (motivoSinFirma.trim().length < 3) { setErrorMotivo('Escribe el motivo (mínimo 3 letras) para cerrar sin la firma.'); return; }
                  void confirmar(motivoSinFirma.trim());
                }}
              >
                <Flag size={26} /> {guardando ? 'Guardando...' : 'Cerrar sin firma'}
              </button>
              {motivoSinFirma.trim().length < 3 && <p className="cp-texto">Escribe el motivo (mínimo 3 letras) para poder cerrar sin la firma.</p>}
              <button type="button" className="cp-btn cp-btn--suave" onClick={() => setCierre(null)} disabled={guardando}>Volver a pedir la firma</button>
            </>
          ) : (
            <>
              <p className="cp-texto">
                {cierre.datosFirma ? `Recibió ${cierre.datosFirma.nombre}. ` : firmaHecha ? `Firmó ${firmaHecha.nombre}. ` : ''}
                Al confirmar, el viaje queda como terminado y ya no se puede cambiar desde el celular.
              </p>
              <button type="button" className="cp-btn cp-btn--ok" disabled={guardando} onClick={() => { void confirmar(); }}>
                <Flag size={26} /> {guardando ? 'Guardando...' : 'Sí, llegamos'}
              </button>
              <button type="button" className="cp-btn cp-btn--suave" onClick={() => setCierre(null)} disabled={guardando}>Todavía no</button>
            </>
          )}
        </Hoja>
      )}

      {firmante && (
        <FirmaPad
          titulo={`Firma de ${firmante.nombre}`}
          formulario={`firma-equipo-${firmante.rol}`}
          nombreFijo={firmante.nombre}
          onClose={() => setFirmandoRol(null)}
          onGuardar={(f) => {
            setFirmandoRol(null);
            acciones.onFirmaEquipo('LLEGADA', f.png).catch((err) => { console.error(err); setError('No se pudo guardar la firma en el celular. Inténtalo de nuevo.'); });
          }}
        />
      )}

      {verDatos && (
        <DatosGuia
          grupos={gruposDeDatos(vista.grupos)}
          onClose={() => setVerDatos(false)}
          onGuardar={(cambios) => {
            setVerDatos(false);
            if (cambios.length) acciones.onDatos(cambios).catch(() => setError('No se pudieron guardar los datos en el celular. Inténtalo de nuevo.'));
          }}
        />
      )}
    </>
  );
}
