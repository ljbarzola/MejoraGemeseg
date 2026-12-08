import { useMemo, useState } from 'react';
import {
  BookOpen, Car, Check, CheckCircle2, ChevronRight, ClipboardCheck, Clock, CloudOff, Loader2, LogOut, MapPin,
  Plus, RefreshCw, ScanLine, ShieldAlert, UserPlus, XCircle,
} from 'lucide-react';
import type { PantallaGuardia, RegistroBitacoraGuardia, TurnoDelGuardia } from '../../types/guardia';
import type { PendienteGuardia } from '../../utils/colaGuardia';
import {
  HojaConsignas, HojaEntregar, HojaNovedad, HojaObservacionRecepcion, HojaRonda, HojaVehiculo, HojaVisita,
} from '../../components/guardia/HojasGuardia';
import BotonPanico from '../../components/guardia/BotonPanico';
import type { AccionesGuardia } from './accionesGuardia';

export type EstadoBanda =
  | { tipo: 'ok' }
  | { tipo: 'enviando'; pendientes: number }
  | { tipo: 'pendientes'; pendientes: number; sinSenal: boolean }
  | { tipo: 'rechazado'; titulo: string; mensaje: string };

/** HH:mm de una hora del servidor (ya viene «06:58») o de un ISO. */
export function horaCorta(v: string | null | undefined): string {
  if (!v) return '';
  if (/^\d{1,2}:\d{2}/.test(v)) return v.slice(0, 5);
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit', hour12: false });
}

function BandaEnvio({ banda, onReintentar, onCerrarRechazo }: { banda: EstadoBanda; onReintentar: () => void; onCerrarRechazo: () => void }) {
  if (banda.tipo === 'rechazado') {
    return (
      <div className="gd-banda gd-banda--rojo" data-testid="banda-envio" role="alert">
        <XCircle size={20} aria-hidden="true" />
        <span><strong>No se aceptó «{banda.titulo}».</strong> {banda.mensaje}</span>
        <button type="button" className="gd-banda-btn" onClick={onCerrarRechazo}>Entendido</button>
      </div>
    );
  }
  if (banda.tipo === 'enviando') {
    return (
      <div className="gd-banda gd-banda--azul" data-testid="banda-envio" role="status">
        <Loader2 size={20} className="gd-gira" aria-hidden="true" /><span>Enviando…</span>
      </div>
    );
  }
  if (banda.tipo === 'pendientes') {
    return (
      <div className="gd-banda gd-banda--naranja" data-testid="banda-envio" role="status">
        <CloudOff size={20} aria-hidden="true" />
        <span>{banda.sinSenal ? 'Sin señal' : 'Por enviar'} · {banda.pendientes} pendiente{banda.pendientes === 1 ? '' : 's'}</span>
        <button type="button" className="gd-banda-btn" onClick={onReintentar}><RefreshCw size={16} /> Reintentar</button>
      </div>
    );
  }
  return (
    <div className="gd-banda gd-banda--verde" data-testid="banda-envio" role="status">
      <CheckCircle2 size={14} aria-hidden="true" /><span>Todo enviado</span>
    </div>
  );
}

type Hoja = null | 'novedad' | 'ronda' | 'visita' | 'vehiculo' | 'entregar' | 'consignas' | 'recibir-obs';

interface FilaBitacora { clave: string; hora: string; resumen: string; quien: string; pendiente: boolean; urgente: boolean; conFoto: boolean }

const ESTADO_TEXTO: Partial<Record<string, string>> = { A_TIEMPO: 'a tiempo', TARDE: 'tarde' };

function textoLlegada(t: TurnoDelGuardia, pendiente: PendienteGuardia | undefined): string[] {
  if (pendiente) {
    const p = pendiente.payload;
    return [`Llegada ${horaCorta(p.horaCelular)}`, 'por enviar', p.motivoSinUbicacion ? 'sin ubicación' : ''].filter(Boolean);
  }
  if (!t.llegada) return [];
  const l = t.llegada;
  const lugar = l.sinUbicacion ? 'sin ubicación' : l.dentroDelRadio === true ? 'en el puesto' : l.dentroDelRadio === false ? 'fuera del puesto' : '';
  return [`Llegada ${horaCorta(l.hora)}`, ESTADO_TEXTO[t.estadoLlegada] ?? '', lugar].filter(Boolean);
}

export default function PantallaTurno({
  pantalla, pendientes, banda, relojCorrido, aviso, acciones, onCerrarRechazo,
}: {
  pantalla: PantallaGuardia;
  /** Lo que falta enviar de ESTE guardia. */
  pendientes: PendienteGuardia[];
  banda: EstadoBanda;
  relojCorrido: boolean;
  aviso: { texto: string; tono: 'ok' | 'aviso' } | null;
  acciones: AccionesGuardia;
  onCerrarRechazo: () => void;
}) {
  const [indice, setIndice] = useState(0);
  const [hoja, setHoja] = useState<Hoja>(null);
  const [marcando, setMarcando] = useState(false);
  const turno: TurnoDelGuardia | null = pantalla.turnos[Math.min(indice, pantalla.turnos.length - 1)] ?? null;

  const delPuesto = useMemo(() => (turno ? pendientes.filter((p) => p.payload.puestoId === turno.puestoId) : []), [pendientes, turno]);
  const pend = (tipo: string) => delPuesto.filter((p) => p.payload.tipo === tipo);

  const llegadaPend = pend('LLEGADA')[0];
  const consignasLeidasPend = new Set(pend('CONSIGNA_LEIDA').map((p) => Number(p.payload.datos?.consignaId)));
  const sinLeer = turno ? turno.consignas.filter((c) => !c.leidaEn && !consignasLeidasPend.has(c.id)) : [];
  const recepcionPend = new Set(pend('RECEPCION_TURNO').map((p) => Number(p.payload.datos?.entregaId)));
  const recibir = turno?.recibirTurno && !recepcionPend.has(turno.recibirTurno.entregaId) ? turno.recibirTurno : null;
  const terminado = !!turno && (!!turno.salida || turno.entregado || pend('SALIDA').length > 0);
  const llego = !!turno && (!!turno.llegada || !!llegadaPend);

  const salidasVisita = new Set(pend('VISITA_SALIDA').map((p) => String(p.payload.datos?.entradaUuid ?? '')));
  const salidasVehiculo = new Set(pend('VEHICULO_SALIDA').map((p) => String(p.payload.datos?.entradaUuid ?? '')));
  const visitas = turno ? [
    ...pend('VISITA_ENTRADA').filter((p) => !salidasVisita.has(p.clientUuid) && !turno.visitasAbiertas.some((v) => v.clientUuid === p.clientUuid))
      .map((p) => ({ uuid: p.clientUuid, registroId: null as number | null, nombre: String(p.payload.datos?.nombre ?? ''), detalle: String(p.payload.datos?.destino ?? ''), hora: horaCorta(p.payload.horaCelular), pendiente: true })),
    ...turno.visitasAbiertas.filter((v) => !v.clientUuid || !salidasVisita.has(v.clientUuid))
      .map((v) => ({ uuid: v.clientUuid, registroId: v.registroId as number | null, nombre: v.nombre, detalle: v.destino ?? '', hora: horaCorta(v.hora), pendiente: false })),
  ] : [];
  const vehiculos = turno ? [
    ...pend('VEHICULO_ENTRADA').filter((p) => !salidasVehiculo.has(p.clientUuid) && !turno.vehiculosAdentro.some((v) => v.clientUuid === p.clientUuid))
      .map((p) => ({ uuid: p.clientUuid, registroId: null as number | null, nombre: String(p.payload.datos?.placa ?? ''), detalle: String(p.payload.datos?.conductor ?? ''), hora: horaCorta(p.payload.horaCelular), pendiente: true })),
    ...turno.vehiculosAdentro.filter((v) => !v.clientUuid || !salidasVehiculo.has(v.clientUuid))
      .map((v) => ({ uuid: v.clientUuid, registroId: v.registroId as number | null, nombre: v.placa, detalle: v.conductor ?? '', hora: horaCorta(v.hora), pendiente: false })),
  ] : [];

  const bitacora: FilaBitacora[] = useMemo(() => {
    if (!turno) return [];
    const enServidor = new Set(turno.bitacora.map((b) => b.clientUuid).filter(Boolean));
    const locales: FilaBitacora[] = delPuesto
      .filter((p) => !enServidor.has(p.clientUuid))
      .slice()
      .reverse()
      .map((p) => ({ clave: p.clientUuid, hora: horaCorta(p.payload.horaCelular), resumen: p.titulo, quien: pantalla.guardia.nombre, pendiente: true, urgente: p.payload.tipo === 'PANICO', conFoto: !!p.foto }));
    const servidor: FilaBitacora[] = turno.bitacora.map((b: RegistroBitacoraGuardia) => ({
      clave: `s${b.id}`, hora: b.hora, resumen: b.resumen, quien: b.guardiaNombre, pendiente: false, urgente: b.urgente, conFoto: b.conFoto,
    }));
    return [...locales, ...servidor];
  }, [turno, delPuesto, pantalla.guardia.nombre]);

  const resumenEntrega = useMemo(() => {
    if (!turno) return { novedades: 0, rondas: 0, pendientes: 0 };
    const mios = turno.bitacora.filter((b) => b.guardiaNombre === pantalla.guardia.nombre);
    const enServidor = new Set(turno.bitacora.map((b) => b.clientUuid).filter(Boolean));
    const locales = delPuesto.filter((p) => !enServidor.has(p.clientUuid));
    return {
      novedades: mios.filter((b) => b.tipo === 'NOVEDAD').length + locales.filter((p) => p.payload.tipo === 'NOVEDAD').length,
      rondas: mios.filter((b) => b.tipo === 'RONDA').length + locales.filter((p) => p.payload.tipo === 'RONDA').length,
      pendientes: pendientes.length,
    };
  }, [turno, delPuesto, pendientes.length, pantalla.guardia.nombre]);

  async function llegue() {
    if (!turno || marcando) return;
    setMarcando(true);
    try { await acciones.marcarLlegada(turno); } finally { setMarcando(false); }
  }

  const cabecera = (
    <header className="gd-cab">
      <img className="gd-cab-logo" src="/resources/logo-gemeseg-bgblue.png" alt="Gemeseg" />
      <button type="button" className="gd-btn-salir" data-testid="btn-salir" onClick={acciones.salir}><LogOut size={18} /> Salir</button>
    </header>
  );

  const barraInferior = (
    <nav className="gd-barra" aria-label="Acciones rápidas">
      <BotonPanico onEnviar={(t) => acciones.panico(turno, t)} />
      {turno && !terminado && (
        <button type="button" className="gd-btn-novedad" data-testid="btn-novedad" onClick={() => setHoja('novedad')}>
          <Plus size={20} strokeWidth={2.5} /> Novedad
        </button>
      )}
    </nav>
  );

  const avisoReloj = relojCorrido ? <p className="gd-msg gd-msg--aviso">La hora del celular no es la real. Corrígela en Ajustes.</p> : null;

  const comunes = (
    <>
      <BandaEnvio banda={banda} onReintentar={acciones.reintentar} onCerrarRechazo={onCerrarRechazo} />
      {aviso && <div className={`gd-toast gd-toast--${aviso.tono}`} role="status">{aviso.texto}</div>}
    </>
  );

  // ── Consignas sin leer: van antes que nada ──
  if (turno && sinLeer.length > 0 && !terminado) {
    const c = sinLeer[0];
    return (
      <div className="gd-app">
        {cabecera}
        {comunes}
        <main className="gd-cuerpo">
          {avisoReloj}
          <section className="gd-consigna-nueva" aria-labelledby="gd-consigna-titulo">
            <p className="gd-paso">Consigna nueva{sinLeer.length > 1 ? ` · 1 de ${sinLeer.length}` : ''}</p>
            <h2 id="gd-consigna-titulo">{c.titulo}</h2>
            {c.tipo === 'EVENTUAL' && (c.desde || c.hasta) && (
              <p className="gd-consigna-vigencia"><Clock size={16} /> {c.desde ? `Desde ${new Date(c.desde).toLocaleString('es-EC', { dateStyle: 'short', timeStyle: 'short' })}` : ''}{c.hasta ? ` hasta ${new Date(c.hasta).toLocaleString('es-EC', { dateStyle: 'short', timeStyle: 'short' })}` : ''}</p>
            )}
            <p className="gd-consigna-texto">{c.texto}</p>
            <button type="button" className="gd-btn gd-btn--primario" data-testid="consigna-leido" onClick={() => { void acciones.leerConsigna(turno, c.id, c.titulo); }}>
              <Check size={20} /> Leído
            </button>
          </section>
        </main>
        {barraInferior}
      </div>
    );
  }

  return (
    <div className="gd-app">
      {cabecera}
      {comunes}
      <main className="gd-cuerpo">
        {avisoReloj}
        {pantalla.turnos.length > 1 && (
          <div className="gd-turnos" role="tablist" aria-label="Tus turnos">
            {pantalla.turnos.map((t, i) => (
              <button key={`${t.puestoId}-${t.fecha}-${t.codigo}`} type="button" role="tab" aria-selected={i === indice}
                className={`gd-turno-tab${i === indice ? ' gd-turno-tab--on' : ''}`} onClick={() => setIndice(i)}>
                <strong>{t.puestoNombre}</strong>
                <span>{t.horaInicio && t.horaFin ? `${t.horaInicio}–${t.horaFin}` : t.codigo}</span>
              </button>
            ))}
          </div>
        )}

        {!turno && (
          <section className="gd-tarjeta">
            <h2 className="gd-tarjeta-titulo">Hoy no tienes turno en este puesto</h2>
            <p className="gd-nota">Si crees que es un error, avisa a la oficina.</p>
            <button type="button" className="gd-btn gd-btn--suave" onClick={acciones.recargar}><RefreshCw size={20} /> Actualizar</button>
          </section>
        )}

        {turno && (
          <section className="gd-turno" aria-label="Mi turno">
            <div className="gd-turno-datos">
              <p className="gd-turno-guardia">{pantalla.guardia.nombre}</p>
              <h1 className="gd-turno-puesto">{turno.puestoNombre}</h1>
              <p className="gd-turno-entidad">{turno.entidadNombre}</p>
              <p className="gd-turno-horario">
                <Clock size={16} aria-hidden="true" />
                {turno.horaInicio && turno.horaFin ? `${turno.horaInicio} a ${turno.horaFin}` : `Turno ${turno.codigo}`}
                {turno.fecha !== pantalla.fecha && <span className="gd-etiqueta-tipo">De ayer</span>}
              </p>
            </div>

            {!llego && !terminado && (turno.puedeMarcarLlegada ? (
              <button type="button" className="gd-llegue" data-testid="btn-llegue" onClick={() => { void llegue(); }} disabled={marcando}>
                {marcando ? <Loader2 size={20} className="gd-gira" /> : <MapPin size={20} />}
                <span>{marcando ? 'Tomando ubicación…' : 'Llegué al puesto'}</span>
              </button>
            ) : (
              <p className="gd-msg gd-msg--aviso">{turno.motivoNoLlegada ?? 'Todavía no puedes marcar la llegada.'}</p>
            ))}

            {llego && (
              <p className={`gd-llegada${turno.estadoLlegada === 'TARDE' ? ' gd-llegada--tarde' : ''}`} data-testid="llegada-hecha">
                <CheckCircle2 size={18} aria-hidden="true" /> {textoLlegada(turno, llegadaPend).join(' · ')}
              </p>
            )}
          </section>
        )}

        {turno && recibir && !terminado && (llego || turno.puedeMarcarLlegada) && (
          <section className="gd-tarjeta gd-tarjeta--recibir" aria-label="Recibir turno">
            <div>
              <h2 className="gd-tarjeta-titulo">Recibir turno de {recibir.deNombre}</h2>
              {horaCorta(recibir.hora) && <p className="gd-nota">Entregado a las {horaCorta(recibir.hora)}</p>}
            </div>
            {recibir.texto && <p className="gd-cita" data-testid="recibir-resumen">{recibir.texto}</p>}
            <div className="gd-dos">
              <button type="button" className="gd-btn gd-btn--ok" data-testid="recibir-ok" onClick={() => { void acciones.recibirTurno(turno, recibir.entregaId, false, '', recibir.checklist); }}>
                <Check size={18} /> Recibido
              </button>
              <button type="button" className="gd-btn gd-btn--suave" data-testid="recibir-observacion" onClick={() => setHoja('recibir-obs')}>
                Con observación
              </button>
            </div>
          </section>
        )}

        {turno && terminado && (
          <section className="gd-tarjeta gd-tarjeta--fin" data-testid="turno-terminado">
            <h2 className="gd-tarjeta-titulo"><CheckCircle2 size={22} /> Turno terminado</h2>
            {turno.salida && <p className="gd-nota">Salida {horaCorta(turno.salida.hora)}</p>}
            <button type="button" className="gd-btn gd-btn--suave" onClick={acciones.salir}><LogOut size={20} /> Salir</button>
          </section>
        )}

        {turno && !terminado && (
          <>
            <div className="gd-acciones">
              {turno.modulos.rondas && (
                <button type="button" className="gd-accion" data-testid="btn-ronda" onClick={() => setHoja('ronda')}><ScanLine size={20} /><span className="gd-accion-texto">Ronda</span><ChevronRight size={20} className="gd-accion-chevron" /></button>
              )}
              {turno.modulos.visitas && (
                <button type="button" className="gd-accion" data-testid="btn-visita" onClick={() => setHoja('visita')}><UserPlus size={20} /><span className="gd-accion-texto">Entró visita</span><ChevronRight size={20} className="gd-accion-chevron" /></button>
              )}
              {turno.modulos.vehiculos && (
                <button type="button" className="gd-accion" data-testid="btn-vehiculo" onClick={() => setHoja('vehiculo')}><Car size={20} /><span className="gd-accion-texto">Entró vehículo</span><ChevronRight size={20} className="gd-accion-chevron" /></button>
              )}
              <button type="button" className="gd-accion" data-testid="btn-consignas" onClick={() => setHoja('consignas')}><BookOpen size={20} /><span className="gd-accion-texto">Consignas</span><ChevronRight size={20} className="gd-accion-chevron" /></button>
            </div>
            <button type="button" className="gd-btn gd-btn--suave" data-testid="btn-entregar" onClick={() => setHoja('entregar')}><ClipboardCheck size={20} /> Entregar turno y salir</button>
          </>
        )}

        {turno && turno.modulos.visitas && visitas.length > 0 && (
          <section className="gd-lista-sec" aria-label="Visitas adentro">
            <h2 className="gd-sec-titulo">Visitas adentro · {visitas.length}</h2>
            <ul className="gd-adentro">
              {visitas.map((v) => (
                <li key={v.uuid ?? `r${v.registroId}`}>
                  <div><strong>{v.nombre}</strong><span>{[v.hora, v.detalle, v.pendiente ? 'por enviar' : ''].filter(Boolean).join(' · ')}</span></div>
                  <button type="button" className="gd-btn-chico" data-testid="visita-salio" onClick={() => { void acciones.salidaVisita(turno, 'VISITA_SALIDA', v.uuid, v.registroId, v.nombre); }}>Salió</button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {turno && turno.modulos.vehiculos && vehiculos.length > 0 && (
          <section className="gd-lista-sec" aria-label="Vehículos adentro">
            <h2 className="gd-sec-titulo">Vehículos adentro · {vehiculos.length}</h2>
            <ul className="gd-adentro">
              {vehiculos.map((v) => (
                <li key={v.uuid ?? `r${v.registroId}`}>
                  <div><strong className="gd-placa">{v.nombre}</strong><span>{[v.hora, v.detalle, v.pendiente ? 'por enviar' : ''].filter(Boolean).join(' · ')}</span></div>
                  <button type="button" className="gd-btn-chico" data-testid="vehiculo-salio" onClick={() => { void acciones.salidaVisita(turno, 'VEHICULO_SALIDA', v.uuid, v.registroId, v.nombre); }}>Salió</button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {turno && (
          <section className="gd-lista-sec" aria-label="Bitácora del puesto">
            <h2 className="gd-sec-titulo">Bitácora del puesto</h2>
            {bitacora.length === 0 ? (
              <p className="gd-vacio">Aún no hay registros. Lo que marques aparece aquí.</p>
            ) : (
              <ol className="gd-bitacora" data-testid="bitacora">
                {bitacora.map((b) => (
                  <li key={b.clave} className={`${b.pendiente ? 'gd-bit--pend' : ''}${b.urgente ? ' gd-bit--urgente' : ''}`}>
                    <span className="gd-bit-hora">{b.hora}</span>
                    <div className="gd-bit-txt">
                      <span className="gd-bit-res">{b.urgente && <ShieldAlert size={14} aria-hidden="true" />} {b.resumen}</span>
                      <span className="gd-bit-quien">{b.quien}{b.conFoto ? ' · con foto' : ''}{b.pendiente ? ' · pendiente' : ''}</span>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </section>
        )}
      </main>
      {barraInferior}

      {turno && hoja === 'novedad' && <HojaNovedad onCerrar={() => setHoja(null)} onGuardar={(d) => acciones.novedad(turno, d)} />}
      {turno && hoja === 'ronda' && <HojaRonda puntos={turno.puntosRonda} onCerrar={() => setHoja(null)} onGuardar={(d) => acciones.ronda(turno, d)} />}
      {turno && hoja === 'visita' && <HojaVisita onCerrar={() => setHoja(null)} onGuardar={(d) => acciones.visitaEntrada(turno, d)} />}
      {turno && hoja === 'vehiculo' && <HojaVehiculo onCerrar={() => setHoja(null)} onGuardar={(d) => acciones.vehiculoEntrada(turno, d)} />}
      {turno && hoja === 'entregar' && (
        <HojaEntregar resumen={resumenEntrega} items={turno.entregaItems ?? []} saliente={pantalla.guardia.nombre} entrante={turno.entrante ?? null}
          onCerrar={() => setHoja(null)} onGuardar={(d) => acciones.entregar(turno, d)} />
      )}
      {turno && hoja === 'consignas' && <HojaConsignas consignas={turno.consignas} onCerrar={() => setHoja(null)} />}
      {turno && hoja === 'recibir-obs' && recibir && (
        <HojaObservacionRecepcion deNombre={recibir.deNombre} checklist={recibir.checklist} onCerrar={() => setHoja(null)}
          onGuardar={(d) => acciones.recibirTurno(turno, recibir.entregaId, true, d.texto, d.checklist)} />
      )}
    </div>
  );
}
