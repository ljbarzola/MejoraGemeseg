import { useState, useEffect, useRef } from 'react';
import { X, Settings2, ListOrdered, Trash2, QrCode } from 'lucide-react';
import Selector from '../../components/common/Selector';
import { limpiarCambiosEn } from '../../utils/cierreDeModales';
import { useToast } from '../../contexts/ToastContext';
import {
  getAllComplaints,
  changeComplaintStage,
  replyComplaint,
  deleteComplaint,
  getComplaintFields,
  getComplaintStages,
  type Complaint,
  type ComplaintFieldDefinition,
  type ComplaintStage,
} from '../../services/personal.service';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import RrhhPageHeader from '../../components/personal/RrhhPageHeader';
import { usePerm } from '../../contexts/PermissionsContext';
import ComplaintFieldsConfigModal from '../../components/personal/ComplaintFieldsConfigModal';
import ComplaintStagesConfigModal from '../../components/personal/ComplaintStagesConfigModal';
import ComplaintPublicConfigModal from '../../components/personal/ComplaintPublicConfigModal';

// Etiqueta «Del personal» / «Formulario público»: de dónde llegó la queja.
function EtiquetaOrigen({ origen }: { origen: Complaint['origen'] }) {
  const externa = origen === 'EXTERNA';
  return (
    <span
      style={{
        display: 'inline-block', padding: '1px 8px', borderRadius: 999, fontSize: '0.68rem', fontWeight: 700,
        background: externa ? '#fefcbf' : '#e2e8f0', color: externa ? '#744210' : '#4a5568',
      }}
    >
      {externa ? 'Formulario público' : 'Del personal'}
    </span>
  );
}

// «Anónima» o el nombre que dejó (las externas no tienen usuario).
// ¿Al guardar una respuesta le llega un aviso a alguien? Solo si la queja es de una persona con cuenta que NO la envió
// anónima: de una anónima no se guarda quién fue, y las del formulario público no tienen cuenta a quien avisar.
function avisaAlEmpleado(c: Complaint) {
  return c.origen !== 'EXTERNA' && !c.isAnonymous && !!c.submitter;
}

function autorDe(c: Complaint) {
  if (c.isAnonymous) return 'Anónima';
  if (c.origen === 'EXTERNA') return c.contactoNombre || c.contactoEmail || c.contactoTelefono || 'Sin nombre';
  return c.submitter?.fullName || 'Empleado';
}

// Drag-and-drop HTML5 nativo (sin librería). Desde la Fase 5 las columnas ya
// no son fijas: se cargan como ComplaintStage[] configurable por empresa
// (ver ComplaintStagesConfigModal), ordenadas por `order`, con su propio
// `color` en vez del STAGE_COLOR hardcodeado de antes.
export default function ComplaintsManagementPage() {
  const { canWrite } = usePerm();
  const canManage = canWrite('RRHH');
  const { showToast } = useToast();
  const fondoDetalleRef = useRef<HTMLDivElement>(null);

  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [fields, setFields] = useState<ComplaintFieldDefinition[]>([]);
  const [stages, setStages] = useState<ComplaintStage[]>([]);
  const [loading, setLoading] = useState(true);
  const [draggedComplaint, setDraggedComplaint] = useState<Complaint | null>(null);
  const [detail, setDetail] = useState<Complaint | null>(null);
  const [notes, setNotes] = useState('');
  const [savingStage, setSavingStage] = useState(false);
  const [showFieldsConfig, setShowFieldsConfig] = useState(false);
  const [showStagesConfig, setShowStagesConfig] = useState(false);
  const [showPublicConfig, setShowPublicConfig] = useState(false);
  const [filtroOrigen, setFiltroOrigen] = useState<'TODAS' | 'INTERNA' | 'EXTERNA'>('TODAS');
  const [moverQuejaError, setMoverQuejaError] = useState('');
  const moverQuejaErrorRef = useRef<HTMLDivElement>(null);
  const [avanzarEtapaError, setAvanzarEtapaError] = useState('');
  const avanzarEtapaErrorRef = useRef<HTMLDivElement>(null);
  const [respuesta, setRespuesta] = useState('');
  const [guardandoRespuesta, setGuardandoRespuesta] = useState(false);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState(false);
  const [etapaDestino, setEtapaDestino] = useState('');

  useEffect(() => {
    if (moverQuejaError) {
      moverQuejaErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [moverQuejaError]);

  useEffect(() => {
    if (avanzarEtapaError) {
      avanzarEtapaErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [avanzarEtapaError]);

  // La primera vez se muestra «Cargando…»; al guardar algo, la lista se refresca por detrás sin vaciar la pantalla (antes
  // parpadeaba y la ventana abierta se cerraba y volvía a abrir).
  const load = () => {
    Promise.all([getAllComplaints(), getComplaintFields(), getComplaintStages()])
      .then(([c, f, s]) => { setComplaints(c); setFields(f); setStages(s); })
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const visibles = complaints.filter((c) => filtroOrigen === 'TODAS' || c.origen === filtroOrigen);
  const getComplaintsForStage = (key: string) => visibles.filter((c) => c.status === key);
  const stageLabel = (key: string) => stages.find((s) => s.key === key)?.label || key;

  const handleDragStart = (e: React.DragEvent, complaint: Complaint) => {
    setDraggedComplaint(complaint);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = async (e: React.DragEvent, key: string) => {
    e.preventDefault();
    if (!draggedComplaint || draggedComplaint.status === key) { setDraggedComplaint(null); return; }
    setMoverQuejaError('');
    try {
      await changeComplaintStage(draggedComplaint.id, { toStatus: key });
    } catch (err: any) {
      setMoverQuejaError(err.response?.data?.message || 'No se pudo mover la queja o sugerencia.');
    } finally {
      setDraggedComplaint(null);
      load();
    }
  };

  const openDetail = (c: Complaint) => {
    setDetail(c);
    setNotes('');
    setRespuesta('');
    setEtapaDestino('');
    setAvanzarEtapaError('');
    setConfirmandoEliminar(false);
  };

  const currentIndex = detail ? stages.findIndex((s) => s.key === detail.status) : -1;
  const nextStage = currentIndex >= 0 ? stages[currentIndex + 1] : undefined;

  const handleReply = async () => {
    if (!detail) return;
    setGuardandoRespuesta(true);
    setAvanzarEtapaError('');
    try {
      const updated = await replyComplaint(detail.id, respuesta);
      setRespuesta('');
      setDetail(updated);
      // Lo escrito ya quedó guardado: si no queda nada más sin guardar, cerrar la ventana no debe preguntar «¿Descartar?».
      if (!etapaDestino && !notes.trim()) limpiarCambiosEn(fondoDetalleRef.current);
      showToast(
        avisaAlEmpleado(detail)
          ? `Respuesta guardada. Se avisó a ${autorDe(detail)}.`
          : 'Nota guardada en el historial de la queja.',
        'success',
      );
      load();
    } catch (err: any) {
      setAvanzarEtapaError(err.response?.data?.message || 'No se pudo guardar la respuesta.');
    } finally {
      setGuardandoRespuesta(false);
    }
  };

  const handleDeleteComplaint = async () => {
    if (!detail) return;
    setConfirmandoEliminar(false);
    setAvanzarEtapaError('');
    try {
      await deleteComplaint(detail.id);
      setDetail(null);
      load();
    } catch (err: any) {
      setAvanzarEtapaError(err.response?.data?.message || 'No se pudo eliminar la queja o sugerencia.');
    }
  };

  const handleMoveToStage = async () => {
    if (!detail || !etapaDestino || etapaDestino === detail.status) return;
    setSavingStage(true);
    setAvanzarEtapaError('');
    try {
      await changeComplaintStage(detail.id, { toStatus: etapaDestino, notes: notes.trim() || undefined });
      showToast(avisaAlEmpleado(detail) ? 'Etapa actualizada. Se avisó al empleado.' : 'Etapa actualizada.', 'success');
      setDetail(null);
      load();
    } catch (err: any) {
      setAvanzarEtapaError(err.response?.data?.message || 'No se pudo actualizar la etapa.');
    } finally {
      setSavingStage(false);
    }
  };

  const handleAdvanceFromDetail = async () => {
    if (!detail || !nextStage) return;
    setSavingStage(true);
    setAvanzarEtapaError('');
    try {
      await changeComplaintStage(detail.id, { toStatus: nextStage.key, notes: notes.trim() || undefined });
      showToast(avisaAlEmpleado(detail) ? 'Etapa actualizada. Se avisó al empleado.' : 'Etapa actualizada.', 'success');
      setDetail(null);
      load();
    } catch (err: any) {
      setAvanzarEtapaError(err.response?.data?.message || 'No se pudo actualizar la etapa.');
    } finally {
      setSavingStage(false);
    }
  };

  if (!canManage) return null;
  if (loading) return <div className="loading-state">Cargando quejas y sugerencias...</div>;

  return (
    <div className="page-container">
      <RrhhPageHeader
        title="Gestionar quejas y sugerencias"
        description="Da seguimiento a las quejas y sugerencias del personal: arrastra una tarjeta entre columnas para avanzar su etapa, o haz click para ver el detalle y el historial."
        actions={
          <>
            {/* Tres ajustes de la pantalla, cada uno con su nombre a la vista (antes eran tres íconos sin texto). */}
            <button type="button" className="btn-secondary" onClick={() => setShowPublicConfig(true)} title="Enlace y código QR del formulario que llena el personal externo">
              <QrCode size={16} /> Formulario público (QR)
            </button>
            <button type="button" className="btn-secondary" onClick={() => setShowStagesConfig(true)} title="Las columnas del tablero">
              <ListOrdered size={16} /> Etapas
            </button>
            <button type="button" className="btn-secondary" onClick={() => setShowFieldsConfig(true)} title="Los datos extra que se piden al enviar una queja">
              <Settings2 size={16} /> Campos del formulario
            </button>
          </>
        }
      />

      {showFieldsConfig && <ComplaintFieldsConfigModal onClose={() => setShowFieldsConfig(false)} />}
      {showPublicConfig && <ComplaintPublicConfigModal onClose={() => setShowPublicConfig(false)} />}

      <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }} role="group" aria-label="Filtrar por origen">
        {([['TODAS', 'Todas'], ['INTERNA', 'Del personal'], ['EXTERNA', 'Formulario público']] as const).map(([valor, texto]) => {
          const n = valor === 'TODAS' ? complaints.length : complaints.filter((c) => c.origen === valor).length;
          return (
            <button
              key={valor}
              type="button"
              className={filtroOrigen === valor ? 'auth-btn' : 'btn-secondary'}
              onClick={() => setFiltroOrigen(valor)}
              style={{ padding: '6px 14px', fontSize: '0.82rem' }}
            >
              {texto} ({n})
            </button>
          );
        })}
      </div>
      {showStagesConfig && (
        <ComplaintStagesConfigModal
          onClose={() => setShowStagesConfig(false)}
          onChanged={load}
        />
      )}

      {moverQuejaError && (
        <div ref={moverQuejaErrorRef} style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{moverQuejaError}</div>
      )}

      {stages.length === 0 ? (
        <p style={{ fontSize: '0.85rem', color: '#a0aec0' }}>
          Esta empresa aún no tiene etapas configuradas. Usa el botón «Etapas» (arriba a la derecha) para crear la primera.
        </p>
      ) : (
        <div style={{ display: 'flex', gap: '16px', overflowX: 'auto', paddingBottom: '16px', alignItems: 'flex-start' }}>
          {stages.map((stage) => (
            <div
              key={stage.key}
              onDrop={(e) => handleDrop(e, stage.key)}
              onDragOver={handleDragOver}
              style={{
                minWidth: '260px', maxWidth: '300px', flex: '1 0 260px',
                background: '#f7fafc', borderRadius: '12px', border: '1px solid #e2e8f0',
                display: 'flex', flexDirection: 'column',
              }}
            >
              <div style={{ padding: '12px 16px', borderBottom: `3px solid ${stage.color}` }}>
                <strong style={{ color: 'var(--azul-oscuro)' }}>{stage.label}</strong>
                <span style={{ marginLeft: '8px', fontSize: '0.8rem', color: '#718096' }}>
                  ({getComplaintsForStage(stage.key).length})
                </span>
              </div>
              <div style={{ padding: '8px', flex: 1, minHeight: '100px' }}>
                {getComplaintsForStage(stage.key).map((c) => (
                  <div
                    key={c.id}
                    draggable
                    onDragStart={(e) => handleDragStart(e, c)}
                    onClick={() => openDetail(c)}
                    style={{
                      background: 'white', borderRadius: '8px', padding: '12px', marginBottom: '8px',
                      border: '1px solid #e2e8f0', cursor: 'grab',
                    }}
                  >
                    <div style={{ fontSize: '0.78rem', color: '#a0aec0', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <EtiquetaOrigen origen={c.origen} />
                      <span>{autorDe(c)} · {new Date(c.createdAt).toLocaleDateString('es-EC')}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px' }}>
                      <div style={{ fontSize: '0.85rem', color: 'var(--azul-oscuro)', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden', flex: 1 }}>
                        {c.description}
                      </div>
                      {canWrite('RRHH') && (
                        <button
                          type="button"
                          title="Eliminar"
                          aria-label="Eliminar queja o sugerencia"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDetail(c);
                            setConfirmandoEliminar(true);
                          }}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#c53030', padding: 0, flexShrink: 0 }}
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {detail && (
        <div className="modal-overlay" ref={fondoDetalleRef} onClick={() => setDetail(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Detalle de la queja o sugerencia</h3>
              <button className="modal-close" onClick={() => setDetail(null)} aria-label="Cerrar"><X size={16} /></button>
            </div>
            <div className="modal-body">
              <div style={{ fontSize: '0.78rem', color: '#a0aec0', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <EtiquetaOrigen origen={detail.origen} />
                <span>{autorDe(detail)} · {new Date(detail.createdAt).toLocaleDateString('es-EC')}</span>
              </div>
              {detail.origen === 'EXTERNA' && (
                <div style={{ fontSize: '0.8rem', color: '#4a5568', background: '#f7fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px', marginBottom: 10, display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span><strong>Tipo:</strong> {detail.tipo || '—'}</span>
                  <span><strong>Sede:</strong> {detail.sede || '—'}</span>
                  <span><strong>Fecha de la inducción:</strong> {detail.fechaInduccion ? detail.fechaInduccion.split('-').reverse().join('/') : '—'}</span>
                  {detail.personasInvolucradas && <span><strong>Personas involucradas:</strong> {detail.personasInvolucradas}</span>}
                  {detail.isAnonymous ? (
                    <span><strong>Contacto:</strong> anónima, no dejó datos</span>
                  ) : (
                    <>
                      {detail.contactoNombre && <span><strong>Nombre:</strong> {detail.contactoNombre}</span>}
                      {detail.contactoEmail && <span><strong>Correo:</strong> {detail.contactoEmail}</span>}
                      {detail.contactoTelefono && <span><strong>Teléfono:</strong> {detail.contactoTelefono}</span>}
                    </>
                  )}
                </div>
              )}
              <p style={{ fontSize: '0.9rem', color: 'var(--azul-oscuro)' }}>{detail.description}</p>

              {avanzarEtapaError && (
                <div ref={avanzarEtapaErrorRef} className="form-error" style={{ marginBottom: '10px' }}>{avanzarEtapaError}</div>
              )}

              {fields.length > 0 && detail.origen !== 'EXTERNA' && (
                <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {fields.map((f) => (
                    <div key={f.id} style={{ fontSize: '0.8rem', color: '#718096' }}>
                      <strong>{f.label}:</strong>{' '}
                      {detail.customFieldValues?.[String(f.id)] || <em style={{ color: '#a0aec0' }}>No especificado</em>}
                    </div>
                  ))}
                </div>
              )}

              <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid #f1f5f9' }}>
                <p style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--azul-oscuro)', margin: '0 0 8px' }}>Historial</p>
                <div style={{ fontSize: '0.78rem', color: '#718096', marginBottom: '4px' }}>
                  {new Date(detail.createdAt).toLocaleDateString('es-EC')} — Entró en <strong>{stageLabel(detail.stageChanges?.[0]?.fromStatus || detail.status)}</strong>
                </div>
                {(detail.stageChanges || []).map((sc) => (
                  <div key={sc.id} style={{ fontSize: '0.78rem', color: '#718096', marginBottom: '4px' }}>
                    {new Date(sc.createdAt).toLocaleDateString('es-EC')} — {sc.changer?.fullName || 'RRHH'}{' '}
                    {sc.fromStatus === sc.toStatus
                      ? <>respondió{sc.notes ? <>: {sc.notes}</> : null}</>
                      : <>movió a <strong>{stageLabel(sc.toStatus)}</strong>{sc.notes ? <>: {sc.notes}</> : null}</>}
                  </div>
                ))}
                {(detail.stageChanges || []).length === 0 && (
                  <div style={{ fontSize: '0.78rem', color: '#a0aec0' }}>Todavía no hay respuestas ni cambios de etapa.</div>
                )}
              </div>

              <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid #f1f5f9' }}>
                <div className="form-group">
                  <label>{avisaAlEmpleado(detail) ? 'Respuesta para el empleado' : 'Nota interna'}</label>
                  <textarea value={respuesta} onChange={(e) => setRespuesta(e.target.value)} rows={3} placeholder={avisaAlEmpleado(detail) ? 'Escribe la respuesta de RRHH...' : 'Escribe la nota para el historial...'} />
                  {detail.isAnonymous && (
                    <small className="queja-nota-anonima">Queja anónima: la respuesta no le llegará a nadie.</small>
                  )}
                  {!detail.isAnonymous && detail.origen === 'EXTERNA' && (
                    <small className="queja-nota-anonima">Viene del formulario público: la respuesta queda en el historial y no se avisa a quien la envió.</small>
                  )}
                </div>
                <button className="btn-secondary" type="button" onClick={handleReply} disabled={guardandoRespuesta || respuesta.trim().length < 2}>
                  {guardandoRespuesta ? 'Guardando...' : avisaAlEmpleado(detail) ? 'Guardar y avisar al empleado' : 'Guardar nota interna'}
                </button>
              </div>

              {stages.filter((s) => s.key !== detail.status).length > 0 && (
                <div style={{ marginTop: '14px', paddingTop: '14px', borderTop: '1px solid #f1f5f9' }}>
                  <div className="form-group">
                    <label>Mover a otra etapa</label>
                    <Selector
                      aria-label="Mover a otra etapa"
                      value={etapaDestino}
                      onChange={setEtapaDestino}
                      placeholder="Elige una etapa"
                      options={stages.filter((s) => s.key !== detail.status).map((s) => ({ value: s.key, label: s.label }))}
                    />
                  </div>
                  <div className="form-group">
                    <label>Nota al mover (opcional)</label>
                    <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} />
                  </div>
                </div>
              )}

              {/* Eliminar va aparte, al final del contenido y no junto a «Cerrar», para no pulsarlo por error. */}
              <div className="queja-zona-eliminar">
                <button className="queja-eliminar" type="button" onClick={() => setConfirmandoEliminar(true)}>
                  <Trash2 size={14} /> Eliminar esta queja
                </button>
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setDetail(null)}>Cerrar</button>
              {etapaDestino && (
                <button className="auth-btn" onClick={handleMoveToStage} disabled={savingStage}>
                  {savingStage ? 'Guardando...' : 'Mover'}
                </button>
              )}
              {nextStage && !etapaDestino && (
                <button className="auth-btn" onClick={handleAdvanceFromDetail} disabled={savingStage}>
                  {savingStage ? 'Guardando...' : `Avanzar a "${nextStage.label}"`}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {confirmandoEliminar && detail && (
        <ConfirmDialog
          title="Eliminar queja o sugerencia"
          message="Se borrará esta queja y su historial. Esta acción no se puede deshacer."
          confirmLabel="Sí, eliminar"
          danger
          onConfirm={handleDeleteComplaint}
          onCancel={() => setConfirmandoEliminar(false)}
        />
      )}
    </div>
  );
}
