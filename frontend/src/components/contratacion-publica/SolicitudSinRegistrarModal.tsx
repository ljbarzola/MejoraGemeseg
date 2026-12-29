import ChipNoEnviado from '../documentos/ChipNoEnviado';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BellRing, Pencil, Plus, Search, Send, Trash2, Upload, Users, X } from 'lucide-react';
import {
  addDocumentoSolicitud,
  aprobarDocumento,
  deleteDocumentoSolicitud,
  deleteSolicitud,
  enviarSolicitud,
  getSolicitud,
  rechazarDocumento,
  recordarDocumento,
  updateDocumentoSolicitud,
  vincularSolicitud,
} from '../../services/contratacion-publica.service';
import { getUsers, type AdminUser } from '../../services/user.service';
import type { CPEntregaDocumento, CPSolicitudMensual } from '../../types/contratacion-publica';
import { usePerm } from '../../contexts/PermissionsContext';
import ConfirmDialog from '../common/ConfirmDialog';
import TipoPedidoTag from './TipoPedidoTag';
import ErrorBanner from '../common/ErrorBanner';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import ClearFiltersButton from '../common/ClearFiltersButton';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useSortableTable } from '../../hooks/useSortableTable';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { ESTADO_COLOR, ESTADO_LABEL, formatoFecha, mensajeError, tituloMes } from '../../utils/entregasCp';
import DocumentoModal from './DocumentoModal';
import EntregarModal from './EntregarModal';
import RevisionPanel, { type DocumentoRevisable } from './RevisionPanel';
import AQuienDelPedidoModal from '../documentos/AQuienDelPedidoModal';

/**
 * Pedido a nombre de una entidad que NO está registrada (Por entregar › Nuevo documento › «Otra»). No hay ficha de
 * entidad donde verlo, así que se abre aquí, desde «Por entregar» (también desde el enlace del aviso). Lo mismo que el
 * detalle de un mes de una entidad, en pequeño: documentos, responsables, fechas y entrega con enlace. Vincularlo a una
 * entidad es opcional: solo aparece un aviso discreto si después se registra una entidad de nombre parecido.
 */
export default function SolicitudSinRegistrarModal({
  solicitudId,
  onClose,
  onCambio,
}: {
  solicitudId: number;
  onClose: () => void;
  /** Algo cambió (documento agregado, entregado, pedido eliminado…): la lista de atrás se recarga. */
  onCambio: () => void;
}) {
  const { canWrite } = usePerm();
  const tablaRef = useResizableColumns('cp-pedido-sin-registrar');
  const canEdit = canWrite('CONTRATACION_PUBLICA');
  const [solicitud, setSolicitud] = useState<CPSolicitudMensual | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [usuarios, setUsuarios] = useState<AdminUser[]>([]);
  const [docModal, setDocModal] = useState<{ editando: CPEntregaDocumento | null } | null>(null);
  const [entregando, setEntregando] = useState<CPEntregaDocumento | null>(null);
  const [panel, setPanel] = useState<{ items: DocumentoRevisable[]; inicioId: number } | null>(null);
  const [confirmarQuitar, setConfirmarQuitar] = useState<CPEntregaDocumento | null>(null);
  const [confirmarRecordar, setConfirmarRecordar] = useState<CPEntregaDocumento | null>(null);
  const [confirmarEliminar, setConfirmarEliminar] = useState(false);
  const [confirmarVincular, setConfirmarVincular] = useState(false);
  // Borrador sin entidad (ronda 11): se completa aquí y se envía; hasta entonces no le llega nada a nadie.
  const [aQuien, setAQuien] = useState(false);
  const [confirmarEnviar, setConfirmarEnviar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);

  const cargar = useCallback(() => {
    setError('');
    return getSolicitud(solicitudId)
      .then(setSolicitud)
      .catch((err) => { setSolicitud(null); setError(mensajeError(err, 'No se pudo abrir el pedido.')); })
      .finally(() => setCargando(false));
  }, [solicitudId]);

  useEffect(() => { void cargar(); }, [cargar]);
  useEffect(() => {
    if (canEdit) getUsers({ isActive: 'true' }).then(setUsuarios).catch(() => setUsuarios([]));
  }, [canEdit]);
  useEffect(() => {
    if (!aviso) return;
    const t = setTimeout(() => setAviso(''), 8000);
    return () => clearTimeout(t);
  }, [aviso]);

  const departamentos = useMemo(() => {
    const m = new Map<number, string>();
    usuarios.forEach((u) => { if (u.department) m.set(u.department.id, u.department.name); });
    return [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [usuarios]);

  const aplicar = (s: CPSolicitudMensual) => { setSolicitud(s); onCambio(); };
  const ejecutar = async (accion: () => Promise<CPSolicitudMensual>, fallback: string) => {
    setError('');
    try { aplicar(await accion()); } catch (err) { setError(mensajeError(err, fallback)); }
  };

  const entregas = useMemo(() => solicitud?.entregas ?? [], [solicitud]);
  const esBorrador = solicitud?.estado === 'BORRADOR';
  const cf = useColumnFilters<CPEntregaDocumento>(entregas, [
    { key: 'nombre', etiqueta: 'Documento', tipo: 'texto', getValue: (e) => e.nombre },
    { key: 'fechaLimite', etiqueta: 'Fecha límite', tipo: 'fecha', soloDia: true, getValue: (e) => e.fechaLimite },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: Object.keys(ESTADO_LABEL), getValues: (e) => ({ valor: e.estado, etiqueta: ESTADO_LABEL[e.estado] }) },
  ], { recordar: false });
  const { filas, thProps, ordenDe } = useSortableTable(
    cf.filas,
    { nombre: (e) => e.nombre, fechaLimite: (e) => e.fechaLimite, estado: (e) => e.estado },
    'fechaLimite', undefined, { recordar: false }
  );

  const periodo = solicitud ? tituloMes(solicitud.anio, solicitud.mes, solicitud.periodoCiclo) : '';

  const abrirPanel = (e: CPEntregaDocumento) => {
    if (!solicitud) return;
    setPanel({
      inicioId: e.id,
      items: filas.filter((d) => d.url || d.origen === 'NOTA').map((d) => ({
        id: d.id,
        nombre: d.nombre,
        descripcion: d.descripcion,
        entidadNombre: solicitud.entidadNombre,
        periodo,
        estado: d.estado,
        fechaLimite: d.fechaLimite,
        vencida: d.vencida,
        origen: d.origen,
        url: d.url,
        nota: d.notaEntrega ?? null,
        renovacion: !!d.renovacion,
        motivoRechazo: d.motivoRechazo,
        entregadoPorNombre: d.entregadoPorNombre,
        entregadoAt: d.entregadoAt,
        revisadoPorNombre: d.revisadoPorNombre,
        revisadoAt: d.revisadoAt,
      })),
    });
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-lg" style={{ width: "min(1040px, 94vw)", maxWidth: "94vw" }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {esBorrador ? 'Borrador del pedido' : solicitud?.tipoPedido === 'GENERAL' ? 'Documentos generales de la empresa' : (solicitud?.entidadNombre ?? 'Pedido')}
            <TipoPedidoTag tipo={solicitud?.tipoPedido} />
            {esBorrador && <ChipNoEnviado />}
          </h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div ref={errorRef}><ErrorBanner mensaje={error} /></div>
          {cargando && <div className="loading-state">Cargando pedido...</div>}
          {solicitud && (
            <>
              <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: '#718096' }}>
                {periodo}{esBorrador && ' · Todavía no le llega a nadie: agrega, cambia o quita documentos y pulsa «Enviar ahora».'}
              </p>

              {canEdit && solicitud.entidadSugerida && (
                <div style={{ fontSize: '0.8rem', color: '#4a5568', background: '#f7fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '6px 12px', marginBottom: 10 }}>
                  ¿Es la entidad <strong>{solicitud.entidadSugerida.nombre}</strong>?{' '}
                  <button type="button" className="enlace-tabla" onClick={() => setConfirmarVincular(true)} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', font: 'inherit', textDecoration: 'underline' }}>
                    Vincular
                  </button>
                </div>
              )}

              {aviso && (
                <div style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: 8, padding: '8px 12px', marginBottom: 10, fontSize: '0.85rem' }}>{aviso}</div>
              )}

              <div className="filter-bar" style={{ marginBottom: 8 }}>
                <div className="filter-bar-fields" />
                <div className="filter-bar-actions">
                  {entregas.length > 0 && <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />}
                  {canEdit && (
                    <>
                      <button className="btn-secondary" onClick={() => setDocModal({ editando: null })}><Plus size={14} /> Agregar documento</button>
                      {esBorrador && entregas.length > 0 && (
                        <button type="button" className="btn-secondary" onClick={() => setAQuien(true)} title="Cambiar las personas de todos los documentos"><Users size={14} aria-hidden /> A quién</button>
                      )}
                      {esBorrador && (
                        <button type="button" className="auth-btn" onClick={() => setConfirmarEnviar(true)} disabled={enviando || entregas.length === 0}><Send size={14} aria-hidden /> {enviando ? 'Enviando…' : 'Enviar ahora'}</button>
                      )}
                      <button type="button" className="btn-secondary icon-btn" style={{ color: "#c53030" }} title="Eliminar pedido" aria-label="Eliminar pedido" onClick={() => setConfirmarEliminar(true)}>
                        <Trash2 size={16} />
                      </button>
                    </>
                  )}
                </div>
              </div>
              {entregas.length > 0 && <ChipsFiltros cf={cf} />}

              {entregas.length === 0 ? (
                <div className="empty-state">
                  {canEdit ? <>Este pedido no tiene documentos. Pulsa <strong>«Agregar documento»</strong>.</> : 'No tienes documentos asignados en este pedido.'}
                </div>
              ) : (
                <div className="tasks-table-wrapper">
                  <table className="tasks-table resizable-table" ref={tablaRef}>
                    <thead>
                      <tr>
                        <th {...thProps('nombre')} style={{ width: '30%' }}>Documento <ColumnFilter cf={cf} col="nombre" orden={ordenDe('nombre')} /></th>
                        <th style={{ width: '20%' }}>Responsables</th>
                        <th {...thProps('fechaLimite')} style={{ width: '15%' }}>Fecha límite <ColumnFilter cf={cf} col="fechaLimite" orden={ordenDe('fechaLimite')} /></th>
                        <th {...thProps('estado')} style={{ width: '17%' }}>Estado <ColumnFilter cf={cf} col="estado" orden={ordenDe('estado')} /></th>
                        <th className="col-acciones col-acciones--iconos"><span className="visually-hidden">Acciones</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filas.length === 0 && (
                        <FilaSinResultados columnas={5} mensaje="No hay documentos que coincidan con los filtros." onLimpiar={cf.limpiar} />
                      )}
                      {filas.map((e) => (
                        <tr key={e.id}>
                          <td>
                            <span className="truncate" title={e.nombre} style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{e.nombre}</span>
                            {e.descripcion && <div style={{ fontSize: '0.75rem', color: '#718096' }}>{e.descripcion}</div>}
                            {e.url && (
                              <button type="button" className="enlace-tabla" onClick={() => abrirPanel(e)} style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', font: 'inherit', fontSize: '0.75rem', display: 'inline-flex', gap: 4, alignItems: 'center' }}>
                                <Search size={12} /> {canEdit && e.estado === 'ENTREGADO' ? 'Revisar' : 'Ver enlace'}
                              </button>
                            )}
                          </td>
                          <td><span className="truncate" title={e.responsables.map((r) => r.nombre).join(', ')}>{e.responsables.map((r) => r.nombre).join(', ') || '—'}</span></td>
                          <td>
                            {formatoFecha(e.fechaLimite)}
                            {e.vencida && <div style={{ color: '#c53030', fontWeight: 700, fontSize: '0.72rem' }}>Vencido</div>}
                          </td>
                          <td>
                            <span className="status-badge" style={{ background: ESTADO_COLOR[e.estado].bg, color: ESTADO_COLOR[e.estado].fg }}>{ESTADO_LABEL[e.estado]}</span>
                            {e.estado === 'RECHAZADO' && e.motivoRechazo && <div style={{ fontSize: '0.72rem', color: '#c53030', marginTop: 2 }}>{e.motivoRechazo}</div>}
                          </td>
                          <td className="col-acciones col-acciones--iconos">
                            <div className="acciones-iconos">
                              {/* Cada botón tiene su lugar fijo: si no aplica queda un hueco, así los iconos se alinean entre filas. */}
                              {[
                                e.puedeEntregar ? { label: e.estado === 'PENDIENTE' ? 'Entregar' : 'Entregar de nuevo', icon: <Upload size={16} />, onClick: () => setEntregando(e) } : null,
                                canEdit && !esBorrador && (e.estado === 'PENDIENTE' || e.estado === 'RECHAZADO') && e.responsables.length > 0
                                  ? { label: 'Recordar al responsable', icon: <BellRing size={16} />, onClick: () => setConfirmarRecordar(e) } : null,
                                canEdit ? { label: 'Editar', icon: <Pencil size={16} />, onClick: () => setDocModal({ editando: e }) } : null,
                                canEdit ? { label: 'Quitar', icon: <Trash2 size={16} />, danger: true, onClick: () => setConfirmarQuitar(e) } : null,
                              ].map((a, i) => a ? (
                                <button key={a.label} type="button" className="btn-secondary icon-btn" style={a.danger ? { color: '#c53030' } : undefined} title={a.label} aria-label={a.label} onClick={a.onClick}>{a.icon}</button>
                              ) : (
                                <span key={`hueco-${i}`} className="icon-btn" aria-hidden="true" />
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
        </div>
      </div>

      {docModal && solicitud && (
        <div onClick={(e) => e.stopPropagation()}>
          <DocumentoModal
            titulo={docModal.editando ? 'Editar documento' : 'Agregar documento'}
            textoGuardar={docModal.editando ? 'Guardar cambios' : 'Agregar documento'}
            editando={docModal.editando}
            anio={solicitud.anio}
            mes={solicitud.mes}
            enviada={!esBorrador}
            usuarios={usuarios}
            departamentos={departamentos}
            onCancel={() => setDocModal(null)}
            onGuardar={async (p) => {
              const s = docModal.editando
                ? await updateDocumentoSolicitud(docModal.editando.id, p)
                : await addDocumentoSolicitud(solicitud.id, { ...p, departmentId: p.departmentId ?? undefined });
              setDocModal(null);
              aplicar(s);
            }}
          />
        </div>
      )}

      {entregando && (
        <div onClick={(e) => e.stopPropagation()}>
          <EntregarModal
            entrega={entregando}
            onCancel={() => setEntregando(null)}
            onEntregada={(s) => { setEntregando(null); aplicar(s); }}
          />
        </div>
      )}

      {panel && (
        <div onClick={(e) => e.stopPropagation()}>
          <RevisionPanel
            items={panel.items}
            inicioId={panel.inicioId}
            puedeRevisar={canEdit}
            onClose={() => setPanel(null)}
            onAprobar={async (docId, datos) => { aplicar(await aprobarDocumento(docId, datos)); }}
            onRechazar={async (docId, motivo) => { aplicar(await rechazarDocumento(docId, motivo)); }}
          />
        </div>
      )}

      {aQuien && solicitud && (
        <div onClick={(e) => e.stopPropagation()}>
          <AQuienDelPedidoModal solicitud={solicitud} onClose={() => setAQuien(false)} onGuardado={(s) => { setAQuien(false); aplicar(s); }} />
        </div>
      )}
      {confirmarEnviar && solicitud && (
        <div onClick={(e) => e.stopPropagation()}>
          <ConfirmDialog
            title="Enviar el pedido"
            message={`Se avisará en la app a cada responsable de sus ${entregas.length === 1 ? 'documento' : `${entregas.length} documentos`}. ¿Enviar?`}
            confirmLabel="Enviar"
            onCancel={() => setConfirmarEnviar(false)}
            onConfirm={async () => {
              setConfirmarEnviar(false);
              setEnviando(true);
              setError('');
              try {
                aplicar(await enviarSolicitud(solicitud.id));
                setAviso('Pedido enviado: cada responsable recibió su aviso.');
              } catch (err) {
                console.error(err);
                setError(mensajeError(err, 'No se pudo enviar el pedido. Inténtalo de nuevo.'));
              } finally {
                setEnviando(false);
              }
            }}
          />
        </div>
      )}
      {confirmarVincular && solicitud?.entidadSugerida && (
        <ConfirmDialog
          title="Vincular a una entidad"
          message={`El pedido «${solicitud.entidadNombre}» pasará a ser de ${solicitud.entidadSugerida.nombre} y aparecerá en su ficha. Sus documentos y entregas no cambian. ¿Vincular?`}
          confirmLabel="Vincular"
          onCancel={() => setConfirmarVincular(false)}
          onConfirm={async () => {
            const destino = solicitud.entidadSugerida!;
            setConfirmarVincular(false);
            setError('');
            try {
              aplicar(await vincularSolicitud(solicitud.id, destino.id));
              setAviso(`Listo: el pedido ahora es de ${destino.nombre}.`);
            } catch (err) {
              setError(mensajeError(err, 'No se pudo vincular el pedido.'));
            }
          }}
        />
      )}

      {confirmarRecordar && (
        <ConfirmDialog
          title="Recordar al responsable"
          message={`Se enviará un recordatorio de "${confirmarRecordar.nombre}" (aviso en la app) a: ${confirmarRecordar.responsables.map((r) => r.nombre).join(', ')}. ¿Enviar?`}
          confirmLabel="Enviar recordatorio"
          onCancel={() => setConfirmarRecordar(null)}
          onConfirm={async () => {
            const doc = confirmarRecordar;
            setConfirmarRecordar(null);
            setError('');
            try {
              await recordarDocumento(doc.id);
              setAviso(`Recordatorio enviado a ${doc.responsables.map((r) => r.nombre).join(', ')}.`);
            } catch (err) {
              setError(mensajeError(err, 'No se pudo enviar el recordatorio. Intenta de nuevo.'));
            }
          }}
        />
      )}

      {confirmarQuitar && (
        <ConfirmDialog
          title="Quitar documento"
          danger
          message={
            confirmarQuitar.estado === 'PENDIENTE'
              ? `¿Quitar "${confirmarQuitar.nombre}" de este pedido?`
              : `"${confirmarQuitar.nombre}" ya está en estado ${ESTADO_LABEL[confirmarQuitar.estado].toLowerCase()}. Si lo quitas se pierde esa entrega. ¿Quitarlo de todas formas?`
          }
          confirmLabel="Quitar"
          onCancel={() => setConfirmarQuitar(null)}
          onConfirm={() => {
            const e = confirmarQuitar;
            setConfirmarQuitar(null);
            ejecutar(() => deleteDocumentoSolicitud(e.id), 'No se pudo quitar el documento.');
          }}
        />
      )}

      {confirmarEliminar && solicitud && (
        <ConfirmDialog
          title="Eliminar pedido"
          danger
          message={`¿Eliminar el pedido «${solicitud.entidadNombre}» (${periodo}) con todos sus documentos y entregas? Esta acción no se puede deshacer.`}
          confirmLabel="Eliminar"
          onCancel={() => setConfirmarEliminar(false)}
          onConfirm={async () => {
            setConfirmarEliminar(false);
            try {
              await deleteSolicitud(solicitud.id);
              onCambio();
              onClose();
            } catch (err) {
              setError(mensajeError(err, 'No se pudo eliminar el pedido.'));
            }
          }}
        />
      )}
    </div>
  );
}
