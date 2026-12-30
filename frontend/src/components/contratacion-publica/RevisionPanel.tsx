import { RegistroFechasContext, useFechasInvalidas } from '../common/fechasInvalidas';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, ChevronLeft, ChevronRight, ExternalLink, X, XCircle } from 'lucide-react';
import FilePreview from '../common/FilePreview';
import DateInput from '../common/DateInput';
import ErrorBanner from '../common/ErrorBanner';
import HistorialEntrega from './HistorialEntrega';
import RevisionIA from './RevisionIA';
import { fetchArchivoEntrega } from '../../services/contratacion-publica.service';
import type { CPEstadoEntrega } from '../../types/contratacion-publica';
import { ESTADO_COLOR, ESTADO_LABEL, formatoFecha, mensajeError } from '../../utils/entregasCp';
import { MIN_MOTIVO_RECHAZO_ENTREGA as MIN_MOTIVO_RECHAZO, MOTIVOS_RECHAZO_RAPIDOS } from '../../utils/motivosRechazo';
import { formatFechaHoraSync } from '../../utils/formatFechaHora';
import { getUser } from '../../services/auth.service';

/** Lo que el panel necesita saber de un documento (viene del detalle de la entidad o de la bandeja). */
export interface DocumentoRevisable {
  id: number;
  nombre: string;
  descripcion: string | null;
  entidadNombre: string;
  /** Ej. "Septiembre de 2026". */
  periodo: string;
  estado: CPEstadoEntrega;
  fechaLimite: string;
  vencida: boolean;
  origen: 'ARCHIVO' | 'ENLACE' | 'NOTA' | null;
  url: string | null;
  /** La nota de entrega (origen NOTA: se entregó sin archivo). */
  nota?: string | null;
  /** Pedido de renovación de un documento: al aprobar hay que dar los datos del documento nuevo. */
  renovacion?: boolean;
  /** El tipo vence: solo entonces «Vence» es obligatorio al aprobar una renovación. */
  tipoVence?: boolean;
  /** Primera vez que se pide (no hay versión anterior): no es una renovación. */
  primeraVez?: boolean;
  /** Documento de «Documentos» al que pasa lo aprobado (para «Ver en Documentos»). */
  documentoId?: number | null;
  motivoRechazo: string | null;
  entregadoPorNombre: string | null;
  entregadoAt: string | null;
  revisadoPorNombre: string | null;
  revisadoAt: string | null;
}

/** Datos del documento nuevo al aprobar una renovación. */
export interface DatosRenovacion {
  numero?: string;
  emitidoEl?: string;
  venceEl?: string;
}

interface Props {
  /** Documentos por los que se puede pasar con Anterior / Siguiente. */
  items: DocumentoRevisable[];
  /** Documento con el que se abre. */
  inicioId: number;
  /** Personal de Contratación Pública: puede aprobar y rechazar. Los demás solo ven. */
  puedeRevisar: boolean;
  /** El agente revisor solo lo ve el personal de Contratación Pública (por defecto sí). */
  conIA?: boolean;
  onAprobar: (id: number, datos?: DatosRenovacion) => Promise<void>;
  onRechazar: (id: number, motivo: string) => Promise<void>;
  onClose: () => void;
}

/**
 * Pantalla de revisión: a la izquierda el archivo entregado, a la derecha los
 * datos, el historial y la decisión. Al aprobar o rechazar pasa sola al
 * siguiente documento que falta revisar, para revisar uno tras otro sin salir.
 */
export default function RevisionPanel({ items, inicioId, puedeRevisar, conIA = true, onAprobar, onRechazar, onClose }: Props) {
  const fechasMalas = useFechasInvalidas();
  const [idx, setIdx] = useState(() => Math.max(0, items.findIndex((i) => i.id === inicioId)));
  // Lo que cambió aquí adentro (la lista de `items` es una foto de cuando se abrió).
  const [cambios, setCambios] = useState<Record<number, Partial<DocumentoRevisable>>>({});
  const [motivo, setMotivo] = useState('');
  const [tocado, setTocado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [recargarHistorial, setRecargarHistorial] = useState(0);
  const [sinPendientes, setSinPendientes] = useState(false);
  // Recién revisado (2026-12-21): se queda en el mismo documento con el aviso; «Siguiente» lo pasa la persona.
  const [hecho, setHecho] = useState<{ id: number; estado: 'APROBADO' | 'RECHAZADO' } | null>(null);
  const [datosNuevo, setDatosNuevo] = useState<DatosRenovacion>({});
  const errorRef = useRef<HTMLDivElement>(null);

  const con = (i: DocumentoRevisable): DocumentoRevisable => ({ ...i, ...cambios[i.id] });
  const actual = items[idx] ? con(items[idx]) : null;

  // Al pasar a otro documento se limpia lo escrito.
  useEffect(() => {
    setMotivo('');
    setTocado(false);
    setError('');
    setDatosNuevo({});
  }, [actual?.id]);

  // El aviso de error se pinta arriba del botón: si la persona ya bajó, hay que llevarlo a la vista.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose]);

  if (!actual) return null;

  const total = items.length;
  const pendientesDeRevisar = items.filter((i) => con(i).estado === 'ENTREGADO').length;
  const motivoCorto = motivo.trim().length < MIN_MOTIVO_RECHAZO;
  const puedeAprobar = puedeRevisar && actual.estado === 'ENTREGADO';
  // Lo aprobado ya no se devuelve (el servidor también lo impide, 2026-12-21).
  const puedeRechazar = puedeRevisar && actual.estado === 'ENTREGADO';

  const irA = (nuevo: number) => {
    if (nuevo < 0 || nuevo >= total) return;
    setSinPendientes(false);
    setHecho(null);
    setIdx(nuevo);
  };

  /** Siguiente documento que todavía falta revisar (primero hacia adelante, luego desde el principio). */
  const siguientePendiente = (despuesDe: number, tras: Record<number, Partial<DocumentoRevisable>>): number => {
    const falta = (i: DocumentoRevisable) => ({ ...i, ...tras[i.id] }).estado === 'ENTREGADO';
    for (let k = despuesDe + 1; k < total; k++) if (falta(items[k])) return k;
    for (let k = 0; k < despuesDe; k++) if (falta(items[k])) return k;
    return -1;
  };

  const terminarRevision = (id: number, nuevo: Partial<DocumentoRevisable>) => {
    const tras = { ...cambios, [id]: { ...cambios[id], ...nuevo, revisadoAt: new Date().toISOString(), revisadoPorNombre: getUser()?.fullName ?? null } };
    setCambios(tras);
    setRecargarHistorial((n) => n + 1);
    setHecho({ id, estado: nuevo.estado === 'RECHAZADO' ? 'RECHAZADO' : 'APROBADO' });
    if (siguientePendiente(idx, tras) < 0) setSinPendientes(true);
  };

  const aprobar = async () => {
    setGuardando(true);
    setError('');
    try {
      await onAprobar(actual.id, actual.renovacion ? datosNuevo : undefined);
      terminarRevision(actual.id, { estado: 'APROBADO', motivoRechazo: null });
    } catch (err) {
      setError(mensajeError(err, 'No se pudo aprobar el documento.'));
    } finally {
      setGuardando(false);
    }
  };

  const rechazar = async () => {
    setTocado(true);
    if (motivoCorto) return;
    setGuardando(true);
    setError('');
    try {
      await onRechazar(actual.id, motivo.trim());
      terminarRevision(actual.id, { estado: 'RECHAZADO', motivoRechazo: motivo.trim() });
    } catch (err) {
      setError(mensajeError(err, 'No se pudo rechazar el documento.'));
    } finally {
      setGuardando(false);
    }
  };

  const color = ESTADO_COLOR[actual.estado];

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <div className="revision-overlay" onClick={onClose}>
      <div className="revision-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Revisar documento">
        {/* Mismo encabezado que el resto de los modales (.modal-header / .modal-close). */}
        <div className="revision-header">
          <div style={{ minWidth: 0 }}>
            <h3 className="revision-title">{actual.nombre}</h3>
            <div className="revision-subtitle">{actual.entidadNombre} · {actual.periodo}</div>
          </div>
          <div className="revision-header-actions">
            {total > 1 && (
              <div className="revision-nav" role="group" aria-label="Cambiar de documento">
                <button type="button" className="revision-nav-btn" title="Documento anterior" aria-label="Documento anterior" onClick={() => irA(idx - 1)} disabled={idx === 0}>
                  <ChevronLeft size={16} />
                </button>
                <span className="revision-nav-count">{idx + 1} de {total}</span>
                <button type="button" className="revision-nav-btn" title="Documento siguiente" aria-label="Documento siguiente" onClick={() => irA(idx + 1)} disabled={idx === total - 1}>
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
          <button type="button" className="modal-close" title="Cerrar (Esc)" aria-label="Cerrar" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="revision-body">
          <div className="revision-preview">
            <FilePreview
              clave={actual.id}
              cargar={actual.origen === 'ARCHIVO' ? (opciones) => fetchArchivoEntrega(actual.id, false, opciones?.pdf) : null}
              cargarOriginal={actual.origen === 'ARCHIVO' ? () => fetchArchivoEntrega(actual.id, true) : undefined}
              urlExterna={actual.url}
              nombreArchivo={actual.nombre}
              mensajeSinVista={
                actual.origen === 'NOTA'
                  ? actual.estado === 'ENTREGADO' && puedeRevisar ? 'Se entregó sin archivo, solo con una nota. Léela a la derecha y aprueba o rechaza.' : 'Se entregó sin archivo, solo con una nota. Léela a la derecha.'
                  : actual.url
                  ? actual.estado === 'ENTREGADO' && puedeRevisar ? 'Este documento se entregó como enlace externo. Ábrelo en una pestaña nueva para revisarlo; aquí abajo puedes aprobarlo o rechazarlo igual.' : 'Este documento se entregó como enlace externo. Ábrelo en una pestaña nueva para verlo.'
                  : 'Todavía no hay nada entregado en este documento.'
              }
            />
          </div>

          <div className="revision-side">
            <div>
              <span className="status-badge" style={{ background: color.bg, color: color.fg }}>{ESTADO_LABEL[actual.estado]}</span>
              {actual.vencida && <span style={{ marginLeft: 8, color: '#c53030', fontWeight: 700, fontSize: '0.75rem' }}>Vencido</span>}
            </div>

            <div style={{ fontSize: '0.84rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
              {actual.descripcion && <div style={{ color: '#4a5568' }}>{actual.descripcion}</div>}
              <div><span style={{ color: '#718096' }}>Fecha límite:</span> {formatoFecha(actual.fechaLimite)}</div>
              {actual.entregadoPorNombre && (
                <div>
                  <span style={{ color: '#718096' }}>Entregado por:</span> {actual.entregadoPorNombre}
                  {actual.entregadoAt ? ` · ${formatFechaHoraSync(actual.entregadoAt)}` : ''}
                </div>
              )}
              {actual.estado !== 'ENTREGADO' && actual.revisadoAt && (
                <div>
                  <span style={{ color: '#718096' }}>Revisado:</span> {actual.revisadoPorNombre ?? ''} · {formatFechaHoraSync(actual.revisadoAt)}
                </div>
              )}
              {actual.estado === 'RECHAZADO' && actual.motivoRechazo && (
                <div style={{ color: '#c53030' }}>Motivo del rechazo: {actual.motivoRechazo}</div>
              )}
              {actual.origen === 'NOTA' && (
                <div style={{ background: '#f7fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 12px', whiteSpace: 'pre-wrap' }}>
                  <span style={{ color: '#718096' }}>Nota de entrega:</span> {actual.nota || 'Sin texto.'}
                </div>
              )}
              {actual.url && (
                <div style={{ marginTop: 4 }}>
                  <a className="btn-secondary" href={actual.url} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none', padding: '6px 12px', fontSize: '0.82rem' }}>
                    <ExternalLink size={14} /> {actual.origen === 'ARCHIVO' ? 'Abrir en Drive' : 'Abrir enlace'}
                  </a>
                </div>
              )}
            </div>

            {/* Nota del agente: solo para quien revisa (quien solo entrega no la ve). */}
            {puedeRevisar && conIA && actual.estado !== 'PENDIENTE' && (
              <RevisionIA
                key={actual.id}
                entregaId={actual.id}
                estadoDocumento={actual.estado}
                puedeProponerMotivo={puedeRechazar}
                onUsarMotivo={(texto, soloSiVacio) => {
                  setMotivo((previo) => (soloSiVacio && previo.trim() ? previo : texto));
                  setTocado(false);
                }}
              />
            )}

            <HistorialEntrega entregaId={actual.id} recargar={recargarHistorial} />

            {hecho && hecho.id === actual.id && (
              <div role="status" style={{ background: hecho.estado === 'APROBADO' ? '#f0fff4' : '#fffaf0', border: `1px solid ${hecho.estado === 'APROBADO' ? '#9ae6b4' : '#fbd38d'}`, color: hecho.estado === 'APROBADO' ? '#276749' : '#9c4221', borderRadius: 8, padding: '10px 12px', fontSize: '0.84rem' }}>
                <b>{hecho.estado === 'APROBADO' ? 'Aprobado · quedó en Documentos' : 'Devuelto: se le avisó para que lo corrija'}</b>
                {hecho.estado === 'APROBADO' && (
                  // Sin tipo, el documento se crea al aprobar (tipo «Otro»): se abre la pestaña, ya con el buscador puesto en su nombre.
                  <> · <Link to={actual.documentoId ? `/documentos?pestana=documentos&documento=${actual.documentoId}` : `/documentos?pestana=documentos&q=${encodeURIComponent(actual.nombre)}`} onClick={onClose}>Ver en Documentos</Link></>
                )}
                <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {sinPendientes
                    ? <><span style={{ alignSelf: 'center' }}>Ya no quedan documentos por revisar en esta lista.</span><button type="button" className="auth-btn" onClick={onClose}>Terminar</button></>
                    : <button type="button" className="auth-btn" onClick={() => irA(siguientePendiente(idx, cambios))}>Siguiente por revisar ({pendientesDeRevisar})</button>}
                </div>
              </div>
            )}

            {puedeRevisar && (puedeAprobar || puedeRechazar) && (
              <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div ref={errorRef}><ErrorBanner mensaje={error} /></div>
                {puedeAprobar && actual.renovacion && (
                  <div style={{ background: '#f0fff4', border: '1px solid #c6f6d5', borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div style={{ fontSize: '0.82rem', fontWeight: 700, color: '#276749' }}>{actual.primeraVez ? 'Al aprobar, queda guardado en Documentos con estos datos.' : 'Es una renovación: al aprobar, esto pasa a ser el documento vigente.'}</div>
                    <div className="form-group" style={{ margin: 0 }}>
                      <label htmlFor="renov-vence">Vence{actual.tipoVence === false ? '' : ' *'}</label>
                      <DateInput id="renov-vence" value={datosNuevo.venceEl ?? ''} onChange={(v) => setDatosNuevo((d) => ({ ...d, venceEl: v }))} />
                    </div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <div className="form-group" style={{ margin: 0, flex: '1 1 120px' }}>
                        <label htmlFor="renov-emision">Emisión</label>
                        <DateInput id="renov-emision" value={datosNuevo.emitidoEl ?? ''} onChange={(v) => setDatosNuevo((d) => ({ ...d, emitidoEl: v }))} />
                      </div>
                      <div className="form-group" style={{ margin: 0, flex: '1 1 120px' }}>
                        <label htmlFor="renov-numero">Número</label>
                        <input id="renov-numero" type="text" value={datosNuevo.numero ?? ''} maxLength={80} onChange={(e) => setDatosNuevo((d) => ({ ...d, numero: e.target.value }))} />
                      </div>
                    </div>
                  </div>
                )}
                {puedeAprobar && (
                  <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} type="button" className="auth-btn" onClick={aprobar} disabled={fechasMalas.hay || guardando} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
                    <CheckCircle2 size={15} /> {guardando ? 'Guardando...' : 'Aprobar'}
                  </button>
                )}

                <div>
                  <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: 700, marginBottom: 6 }}>
                    Motivo del rechazo <span style={{ color: '#c53030' }}>*</span>
                  </label>
                  <textarea
                    value={motivo}
                    onChange={(e) => setMotivo(e.target.value)}
                    onBlur={() => setTocado(true)}
                    rows={3}
                    placeholder="Explica qué hay que corregir, para que la persona lo entregue bien a la primera."
                    style={{
                      width: '100%', padding: '10px 12px', borderRadius: 12, boxSizing: 'border-box', resize: 'vertical', outline: 'none',
                      border: `2px solid ${tocado && motivoCorto ? '#e53e3e' : 'var(--borde-input)'}`, fontSize: '0.88rem', fontFamily: 'inherit',
                    }}
                  />
                  {tocado && motivoCorto && (
                    <div className="form-error" style={{ fontSize: '0.78rem', marginTop: 4 }}>
                      Escribe el motivo (mínimo {MIN_MOTIVO_RECHAZO} caracteres) para poder rechazar.
                    </div>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    {MOTIVOS_RECHAZO_RAPIDOS.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setMotivo(m)}
                        style={{ padding: '4px 10px', borderRadius: 12, fontSize: '0.75rem', cursor: 'pointer', border: '1px solid #e2e8f0', background: '#f7fafc', color: '#4a5568' }}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn-danger"
                    onClick={rechazar}
                    disabled={guardando}
                    style={{ marginTop: 10, width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6, opacity: guardando ? 0.6 : 1 }}
                  >
                    <XCircle size={15} /> {guardando ? 'Guardando...' : 'Rechazar'}
                  </button>
                </div>

                {pendientesDeRevisar > 0 && total > 1 && (
                  <div style={{ fontSize: '0.75rem', color: '#718096' }}>Faltan {pendientesDeRevisar} por revisar en esta lista.</div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
    </RegistroFechasContext.Provider>
  );
}
