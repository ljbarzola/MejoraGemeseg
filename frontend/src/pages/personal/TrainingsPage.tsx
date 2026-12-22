import { useState, useEffect, useRef, forwardRef, useImperativeHandle } from 'react';
import { Plus, X, CheckCircle2, RotateCcw, Paperclip, Trash2, FolderOpen, FolderPlus } from 'lucide-react';
import RrhhPageHeader from '../../components/personal/RrhhPageHeader';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import DateInput from '../../components/common/DateInput';
import BuscadorSelect from '../../components/common/BuscadorSelect';
import {
  getTrainings,
  createTraining,
  updateTraining,
  deleteTraining,
  setTrainingCompleted,
  addTrainingAttachment,
  removeTrainingAttachment,
  uploadTrainingFile,
  crearCarpetaCapacitacion,
  getDriveConfig,
  TRAINING_TYPES,
  type Training,
  type TrainingAttachment,
  type CarpetaDecision,
} from '../../services/personal.service';
import { usePerm } from '../../contexts/PermissionsContext';
import { buildDriveFolderLink } from '../../utils/driveLink';
import { diaDe, fechaDia, hoyEcuador } from '../../components/personal/padron/fechas';
import FileOrLinkInput from '../../components/common/FileOrLinkInput';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import { useColumnFilters } from '../../hooks/useColumnFilters';

const DRIVE_FOLDER_TYPE = 'CAPACITACIONES';
const EMPTY_FORM = { name: '', type: 'INDUCCION', customType: '', description: '', dueDate: '', isAnnualPlan: false };

interface StagedAttachment { url: string; name?: string }

function typeLabel(type: string) {
  return TRAINING_TYPES.find((t) => t.value === type)?.label || type;
}

function isPending(t: Training) {
  const dia = diaDe(t.dueDate);
  if (!dia || t.completed) return false;
  // Se compara el día (no el instante): «vence en 30 días o menos», contado desde hoy en Ecuador.
  const limite = new Date(Date.parse(`${hoyEcuador()}T00:00:00Z`) + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return dia <= limite;
}

// Handle expuesto por AttachmentSection para que el padre pueda, al
// enviar el formulario, recuperar (y limpiar) un archivo/enlace que el
// usuario ya subió o pegó pero todavía no confirmó con "Agregar" — así
// no se pierde silenciosamente ni queda huérfano en Drive.
export interface AttachmentSectionHandle {
  getPendingUrl: () => string;
  clearPending: () => void;
}

// Lista de adjuntos reutilizada tanto para "staged" (sin id de capacitación
// todavía, ej. al crear) como para persistidos de inmediato (al editar) —
// el padre decide qué hace onAdd/onRemove en cada caso.
const AttachmentSection = forwardRef<AttachmentSectionHandle, {
  title: string;
  items: { key: string | number; url: string; name?: string | null }[];
  onAdd: (url: string, name?: string) => void;
  onRemove: (key: string | number) => void;
  canEdit: boolean;
  uploadFn: (file: File) => Promise<{ url: string }>;
}>(function AttachmentSection({ title, items, onAdd, onRemove, canEdit, uploadFn }, ref) {
  const [pendingUrl, setPendingUrl] = useState('');

  useImperativeHandle(ref, () => ({
    getPendingUrl: () => pendingUrl.trim(),
    clearPending: () => setPendingUrl(''),
  }), [pendingUrl]);

  return (
    <div style={{ marginBottom: '16px' }}>
      <p style={{ margin: '0 0 6px', fontSize: '0.85rem', fontWeight: 700, color: 'var(--azul-oscuro)' }}>{title}</p>
      {items.length === 0 ? (
        <p style={{ fontSize: '0.8rem', color: '#a0aec0' }}>Sin adjuntos todavía.</p>
      ) : (
        items.map((a) => (
          <div key={a.key} style={{ display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 0' }}>
            <a href={a.url} target="_blank" rel="noopener noreferrer" style={{ fontSize: '0.85rem', flex: 1 }}>{a.name || a.url}</a>
            {canEdit && (
              <button type="button" onClick={() => onRemove(a.key)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#cbd5e0' }}>
                <Trash2 size={14} />
              </button>
            )}
          </div>
        ))
      )}
      {canEdit && (
        <div style={{ display: 'flex', gap: '8px', marginTop: '8px', alignItems: 'flex-end' }}>
          <div style={{ flex: 1 }}>
            <FileOrLinkInput value={pendingUrl} onChange={setPendingUrl} uploadFn={uploadFn} accept="image/*,.pdf,.doc,.docx" />
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={() => { if (pendingUrl.trim()) { onAdd(pendingUrl.trim()); setPendingUrl(''); } }}
            disabled={!pendingUrl.trim()}
          >
            Agregar
          </button>
        </div>
      )}
    </div>
  );
});

export default function TrainingsPage() {
  const { canWrite } = usePerm();
  const canEdit = canWrite('RRHH');

  const [trainings, setTrainings] = useState<Training[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [driveConfig, setDriveConfig] = useState<any>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);

  const [showModal, setShowModal] = useState(false);
  // Aviso (verde o ámbar) tras guardar: «quedó guardada, pero no se pudo crear la carpeta en Drive».
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'carpeta'; texto: string } | null>(null);
  const [creandoCarpetaId, setCreandoCarpetaId] = useState<number | null>(null);
  const [confirmandoDescartar, setConfirmandoDescartar] = useState(false);
  const formInicial = useRef('');
  const [editingTraining, setEditingTraining] = useState<Training | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [stagedDocs, setStagedDocs] = useState<StagedAttachment[]>([]);
  const [saving, setSaving] = useState(false);
  const archivosLocales = useRef<Map<string, File>>(new Map());
  const creadaRef = useRef<Training | null>(null);
  const decisionRef = useRef<{
    resolve: (d: CarpetaDecision) => void;
    reject: (reason?: unknown) => void;
  } | null>(null);
  const [conflictoCarpeta, setConflictoCarpeta] = useState<{ folderName: string; ubicacion: string } | null>(null);
  const [pidiendoNombre, setPidiendoNombre] = useState(false);
  const [nombreCarpeta, setNombreCarpeta] = useState('');

  // Referencias a las secciones de adjuntos del modal de crear/editar y del
  // de registrar cumplimiento, para poder recuperar (y adjuntar) al enviar
  // el formulario un archivo/enlace "listo" que el usuario no confirmó con
  // "Agregar" — evita guardar la capacitación sin él silenciosamente.
  const docsAttachmentRef = useRef<AttachmentSectionHandle>(null);
  const evidenciaAttachmentRef = useRef<AttachmentSectionHandle>(null);
  const completeEvidenciaAttachmentRef = useRef<AttachmentSectionHandle>(null);

  const [completingTraining, setCompletingTraining] = useState<Training | null>(null);
  const [completing, setCompleting] = useState(false);

  // Errores de guardado/adjuntos dentro del modal de crear/editar y del modal
  // de registrar cumplimiento.
  const [saveError, setSaveError] = useState('');
  const saveErrorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (saveError) saveErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [saveError]);

  const [attachmentError, setAttachmentError] = useState('');
  const attachmentErrorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (attachmentError) attachmentErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [attachmentError]);

  const [completeError, setCompleteError] = useState('');
  const completeErrorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (completeError) completeErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [completeError]);

  // Eliminar capacitación (acción de la tabla, fuera de cualquier modal).
  const [confirmandoEliminar, setConfirmandoEliminar] = useState<Training | null>(null);
  const [deleteError, setDeleteError] = useState('');
  const deleteErrorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (deleteError) deleteErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [deleteError]);

  // Revertir cumplimiento a pendiente (acción de la tabla, fuera de cualquier modal).
  const [confirmandoRevertir, setConfirmandoRevertir] = useState<Training | null>(null);
  const [revertError, setRevertError] = useState('');
  const revertErrorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (revertError) revertErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [revertError]);

  const load = () => {
    setLoading(true);
    getTrainings()
      .then(setTrainings)
      .catch((err: any) => setError(err.response?.data?.message || 'No se pudo cargar las capacitaciones.'))
      .finally(() => setLoading(false));
  };

  const loadConfig = () => {
    setLoadingConfig(true);
    getDriveConfig(DRIVE_FOLDER_TYPE)
      .then(setDriveConfig)
      .catch(() => {})
      .finally(() => setLoadingConfig(false));
  };

  useEffect(() => { load(); loadConfig(); }, []);

  const driveFolderUrl = driveConfig?.driveFolderId
    ? (driveConfig.driveFolderLink || buildDriveFolderLink(driveConfig.driveFolderId))
    : '';

  const soltarArchivosLocales = () => {
    for (const url of archivosLocales.current.keys()) URL.revokeObjectURL(url);
    archivosLocales.current.clear();
  };

  const esConflictoCarpeta = (err: any) => {
    const data = err?.response?.data;
    if (err?.response?.status === 409 && data?.code === 'CARPETA_EXISTE') {
      return { folderName: String(data.folderName || ''), ubicacion: String(data.ubicacion || 'Capacitaciones') };
    }
    return null;
  };

  const pedirDecisionCarpeta = (conflicto: { folderName: string; ubicacion: string }) => {
    setPidiendoNombre(false);
    setNombreCarpeta('');
    setConflictoCarpeta(conflicto);
    return new Promise<CarpetaDecision>((resolve, reject) => {
      decisionRef.current = { resolve, reject };
    });
  };

  const cerrarDecisionCarpeta = (elegida?: CarpetaDecision) => {
    const pending = decisionRef.current;
    decisionRef.current = null;
    setConflictoCarpeta(null);
    setPidiendoNombre(false);
    if (elegida?.folderAction) pending?.resolve(elegida);
    else pending?.reject(new Error('cancelada'));
  };

  const cerrarModal = () => {
    if (decisionRef.current) cerrarDecisionCarpeta();
    soltarArchivosLocales();
    creadaRef.current = null;
    setShowModal(false);
  };

  // ¿Hay algo escrito que se perdería al cerrar? Compara el formulario con como se abrió y mira los adjuntos sin confirmar.
  const hayCambiosSinGuardar = () =>
    JSON.stringify(form) !== formInicial.current
    || stagedDocs.length > 0
    || !!docsAttachmentRef.current?.getPendingUrl()
    || !!evidenciaAttachmentRef.current?.getPendingUrl();

  const intentarCerrarModal = () => {
    if (saving) return;
    if (hayCambiosSinGuardar()) setConfirmandoDescartar(true);
    else cerrarModal();
  };

  // Esc cierra la ventana de arriba: primero la pregunta «¿Descartar?», luego el formulario o el registro de cumplimiento.
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (conflictoCarpeta || confirmandoEliminar || confirmandoRevertir) return; // sus propios diálogos se cierran aparte
      if (confirmandoDescartar) { setConfirmandoDescartar(false); return; }
      if (showModal) intentarCerrarModal();
      else if (completingTraining) setCompletingTraining(null);
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  });

  const subirArchivoCapacitacion = async (file: File) => {
    if (!driveConfig) {
      throw {
        response: {
          data: {
            message: 'Subir un archivo necesita la carpeta de Drive de Capacitaciones. Mientras tanto puedes pegar un enlace.',
          },
        },
      };
    }
    const trainingId = editingTraining?.id ?? completingTraining?.id ?? creadaRef.current?.id;
    if (!trainingId) {
      const url = URL.createObjectURL(file);
      archivosLocales.current.set(url, file);
      return { url };
    }
    let decision: CarpetaDecision | undefined;
    for (;;) {
      try {
        return await uploadTrainingFile(file, trainingId, decision);
      } catch (err: any) {
        const conflicto = esConflictoCarpeta(err);
        if (!conflicto) throw err;
        try {
          decision = await pedirDecisionCarpeta(conflicto);
        } catch {
          throw { response: { data: { message: 'No se subió el archivo.' } } };
        }
      }
    }
  };

  const openCreate = () => {
    soltarArchivosLocales();
    creadaRef.current = null;
    setEditingTraining(null);
    setForm(EMPTY_FORM);
    setStagedDocs([]);
    setSaveError('');
    setAttachmentError('');
    formInicial.current = JSON.stringify(EMPTY_FORM);
    setShowModal(true);
  };

  const openEdit = (t: Training) => {
    soltarArchivosLocales();
    creadaRef.current = null;
    setEditingTraining(t);
    const knownType = TRAINING_TYPES.some((tt) => tt.value === t.type);
    const inicial = {
      name: t.name,
      type: knownType ? t.type : 'OTRO',
      customType: knownType ? '' : t.type,
      description: t.description || '',
      dueDate: diaDe(t.dueDate) ?? '',
      isAnnualPlan: t.isAnnualPlan,
    };
    setForm(inicial);
    formInicial.current = JSON.stringify(inicial);
    setStagedDocs([]);
    setSaveError('');
    setAttachmentError('');
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) return;
    if (form.type === 'OTRO' && !form.customType.trim()) return;
    setSaving(true);
    setSaveError('');
    try {
      const payloadBase = {
        name: form.name.trim(),
        type: form.type === 'OTRO' ? form.customType.trim() : form.type,
        description: form.description,
        dueDate: form.dueDate || undefined,
        isAnnualPlan: form.isAnnualPlan,
      };
      const pendingDocUrl = docsAttachmentRef.current?.getPendingUrl() || '';
      const pendingEvidenciaUrl = evidenciaAttachmentRef.current?.getPendingUrl() || '';
      let decision: CarpetaDecision | undefined;
      let guardada: Training;
      for (;;) {
        const payload = {
          ...payloadBase,
          ...(decision?.folderAction === 'nuevo_nombre' && decision.folderName
            ? { name: decision.folderName, folderAction: decision.folderAction, folderName: decision.folderName }
            : decision?.folderAction === 'usar_existente'
              ? { folderAction: 'usar_existente' as const }
              : {}),
        };
        try {
          if (editingTraining) {
            guardada = await updateTraining(editingTraining.id, payload);
          } else if (creadaRef.current) {
            guardada = await updateTraining(creadaRef.current.id, payload);
          } else {
            guardada = await createTraining(payload);
            creadaRef.current = guardada;
          }
          break;
        } catch (err: any) {
          const conflicto = esConflictoCarpeta(err);
          if (!conflicto) throw err;
          decision = await pedirDecisionCarpeta(conflicto);
        }
      }

      if (editingTraining) {
        if (pendingDocUrl) {
          await addTrainingAttachment(editingTraining.id, { url: pendingDocUrl, kind: 'DOCUMENTO' });
        }
        if (pendingEvidenciaUrl) {
          await addTrainingAttachment(editingTraining.id, { url: pendingEvidenciaUrl, kind: 'EVIDENCIA' });
        }
      } else {
        const id = guardada!.id;
        let queue = pendingDocUrl ? [...stagedDocs, { url: pendingDocUrl }] : [...stagedDocs];
        while (queue.length) {
          const doc = queue[0];
          const file = archivosLocales.current.get(doc.url);
          let url = doc.url;
          let name = doc.name || file?.name;
          if (file) {
            const uploaded = await uploadTrainingFile(file, id);
            url = uploaded.url;
            name = file.name;
            URL.revokeObjectURL(doc.url);
            archivosLocales.current.delete(doc.url);
          }
          if (!url.startsWith('blob:')) {
            await addTrainingAttachment(id, { url, name, kind: 'DOCUMENTO' });
          }
          queue = queue.slice(1);
          setStagedDocs(queue.filter((d) => d.url !== pendingDocUrl));
        }
      }
      docsAttachmentRef.current?.clearPending();
      evidenciaAttachmentRef.current?.clearPending();
      soltarArchivosLocales();
      creadaRef.current = null;
      setShowModal(false);
      setAviso(guardada!.carpetaPendiente
        ? { tipo: 'carpeta', texto: `La capacitación «${guardada!.name}» quedó guardada, pero no se pudo crear su carpeta en Drive. Pulsa «Crear carpeta» en su fila para reintentarlo.` }
        : null);
      load();
    } catch (err: any) {
      if (err?.message !== 'cancelada' && !decisionRef.current) {
        setSaveError(err.response?.data?.message || 'Error al guardar.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCrearCarpeta = async (t: Training) => {
    setCreandoCarpetaId(t.id);
    setAviso(null);
    try {
      await crearCarpetaCapacitacion(t.id);
      setAviso({ tipo: 'ok', texto: `La carpeta de «${t.name}» quedó creada en Drive.` });
      load();
    } catch (err: any) {
      setAviso({ tipo: 'carpeta', texto: err.response?.data?.message || 'No se pudo crear la carpeta en Drive. Inténtalo de nuevo en unos minutos.' });
    } finally {
      setCreandoCarpetaId(null);
    }
  };

  const handleDelete = (t: Training) => {
    setDeleteError('');
    setConfirmandoEliminar(t);
  };

  const confirmarEliminar = async () => {
    const t = confirmandoEliminar;
    if (!t) return;
    setConfirmandoEliminar(null);
    try {
      await deleteTraining(t.id);
      load();
    } catch (err: any) {
      setDeleteError(err.response?.data?.message || 'No se pudo eliminar.');
    }
  };

  // Persistencia inmediata de adjuntos de una capacitación ya existente
  // (editar), llamando a la API en el momento en vez de esperar a "Guardar".
  const handleAddLiveAttachment = async (trainingId: number, kind: 'DOCUMENTO' | 'EVIDENCIA', url: string) => {
    setAttachmentError('');
    try {
      await addTrainingAttachment(trainingId, { url, kind });
      const fresh = await getTrainings();
      setTrainings(fresh);
      if (editingTraining) setEditingTraining(fresh.find((t) => t.id === editingTraining.id) || null);
      if (completingTraining) setCompletingTraining(fresh.find((t) => t.id === completingTraining.id) || null);
    } catch (err: any) {
      setAttachmentError(err.response?.data?.message || 'No se pudo agregar el adjunto.');
    }
  };

  const handleRemoveLiveAttachment = async (trainingId: number, attachmentId: number) => {
    setAttachmentError('');
    try {
      await removeTrainingAttachment(trainingId, attachmentId);
      const fresh = await getTrainings();
      setTrainings(fresh);
      if (editingTraining) setEditingTraining(fresh.find((t) => t.id === editingTraining.id) || null);
    } catch (err: any) {
      setAttachmentError(err.response?.data?.message || 'No se pudo quitar el adjunto.');
    }
  };

  const openCompleteFlow = (t: Training) => {
    setAttachmentError('');
    setCompleteError('');
    setCompletingTraining(t);
  };

  const handleConfirmCompleted = async () => {
    if (!completingTraining) return;
    setCompleting(true);
    setCompleteError('');
    try {
      // Misma protección que en el modal de crear/editar: si hay un
      // archivo/enlace de evidencia "listo" sin confirmar con "Agregar", se
      // adjunta automáticamente antes de marcar la capacitación como
      // cumplida.
      const pendingUrl = completeEvidenciaAttachmentRef.current?.getPendingUrl() || '';
      if (pendingUrl) {
        await addTrainingAttachment(completingTraining.id, { url: pendingUrl, kind: 'EVIDENCIA' });
      }
      await setTrainingCompleted(completingTraining.id, true);
      completeEvidenciaAttachmentRef.current?.clearPending();
      setCompletingTraining(null);
      load();
    } catch (err: any) {
      setCompleteError(err.response?.data?.message || 'No se pudo registrar el cumplimiento.');
    } finally {
      setCompleting(false);
    }
  };

  const handleRevertCompleted = (t: Training) => {
    setRevertError('');
    setConfirmandoRevertir(t);
  };

  const confirmarRevertir = async () => {
    const t = confirmandoRevertir;
    if (!t) return;
    setConfirmandoRevertir(null);
    try {
      await setTrainingCompleted(t.id, false);
      load();
    } catch (err: any) {
      setRevertError(err.response?.data?.message || 'No se pudo actualizar.');
    }
  };

  // Los filtros viven en la cabecera de cada columna (useColumnFilters). Va antes del return de «Cargando…»
  // para que los hooks se llamen siempre en el mismo orden.
  const cf = useColumnFilters<Training>(trainings, [
    { key: 'nombre', etiqueta: 'Capacitación', tipo: 'texto', getValue: (t) => `${t.name} ${t.description || ''}` },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: TRAINING_TYPES.map((x) => x.value), getValues: (t) => ({ valor: t.type, etiqueta: typeLabel(t.type) }) },
    {
      key: 'plan', etiqueta: 'Plan', tipo: 'valores', orden: ['ANUAL', 'PUNTUAL'],
      getValues: (t) => (t.isAnnualPlan ? { valor: 'ANUAL', etiqueta: 'Plan anual' } : { valor: 'PUNTUAL', etiqueta: 'Puntual' }),
    },
    { key: 'fecha', etiqueta: 'Fecha límite', tipo: 'fecha', soloDia: true, getValue: (t) => diaDe(t.dueDate) },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['PENDIENTE', 'COMPLETADA'],
      getValues: (t) => (t.completed ? { valor: 'COMPLETADA', etiqueta: 'Completada' } : { valor: 'PENDIENTE', etiqueta: 'Pendiente' }),
    },
  ]);

  if (loading || loadingConfig) return <div className="loading-state">Cargando capacitaciones...</div>;

  const editDocs = (editingTraining?.attachments || []).filter((a) => a.kind === 'DOCUMENTO');
  const editEvidencia = (editingTraining?.attachments || []).filter((a) => a.kind === 'EVIDENCIA');

  return (
    <div className="page-container">
      <RrhhPageHeader
        title="Capacitaciones"
        description="Registro de las capacitaciones del personal, con sus fechas, archivos y vencimientos."
        actions={
          <>
            {driveFolderUrl && (
              <a
                className="btn-secondary"
                href={driveFolderUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Abrir la carpeta de capacitaciones en Google Drive"
              >
                <FolderOpen size={16} /> Ver carpeta
              </a>
            )}
            {canEdit && (
              <button className="auth-btn" onClick={openCreate}>
                <Plus size={16} /> Nueva capacitación
              </button>
            )}
          </>
        }
      />

      {canEdit && !loadingConfig && !driveConfig && (
        <div style={{ background: '#fffaf0', border: '1px solid #fbd38d', color: '#975a16', borderRadius: '8px', padding: '12px 16px', marginBottom: '16px', fontSize: '0.85rem' }}>
          Puedes registrar la capacitación, las fechas y los enlaces. Subir un archivo sigue bloqueado hasta que Sistemas defina la carpeta de Drive de Capacitaciones.
        </div>
      )}

      <p style={{ fontSize: '0.85rem', color: '#718096', marginBottom: '20px' }}>
        El cumplimiento es general (una vez registrado, ya está listo). Cada capacitación crea su propia carpeta en Drive: las del plan anual, dentro de la carpeta Anual; las puntuales, directo en Capacitaciones.
      </p>

      {aviso && (
        <div
          role="status"
          style={{
            marginBottom: '16px', padding: '10px 14px', borderRadius: '8px', fontSize: '0.85rem',
            background: aviso.tipo === 'ok' ? '#f0fff4' : '#fffaf0', border: `1px solid ${aviso.tipo === 'ok' ? '#c6f6d5' : '#fbd38d'}`,
            color: aviso.tipo === 'ok' ? '#276749' : '#975a16',
          }}
        >
          {aviso.texto}
        </div>
      )}
      {error && <div className="form-error" style={{ marginBottom: '16px' }}>{error}</div>}
      {deleteError && <div ref={deleteErrorRef} className="form-error" style={{ marginBottom: '16px' }}>{deleteError}</div>}
      {revertError && <div ref={revertErrorRef} className="form-error" style={{ marginBottom: '16px' }}>{revertError}</div>}

      <div className="admin-section">
        {trainings.length > 0 && (
          <>
            <div className="filter-bar" style={{ marginBottom: '8px' }}>
              <div className="filter-bar-fields" />
              <div className="filter-bar-actions">
                <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
              </div>
            </div>
            <ChipsFiltros cf={cf} />
          </>
        )}
        {trainings.length === 0 ? (
          <div className="empty-state">No hay capacitaciones registradas todavía.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table">
              <thead>
                <tr>
                  <th>Capacitación<ColumnFilter cf={cf} col="nombre" orden={cf.ordenDe('nombre')} /></th>
                  <th>Tipo<ColumnFilter cf={cf} col="plan" segundo /><ColumnFilter cf={cf} col="tipo" orden={cf.ordenDe('tipo')} /></th>
                  <th>Fecha límite<ColumnFilter cf={cf} col="fecha" orden={cf.ordenDe('fecha')} /></th>
                  <th>Estado<ColumnFilter cf={cf} col="estado" orden={cf.ordenDe('estado')} /></th>
                  <th style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {cf.filas.length === 0 && (
                  <FilaSinResultados columnas={5} mensaje="No hay capacitaciones que coincidan con los filtros." onLimpiar={cf.limpiar} />
                )}
                {cf.filas.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{t.name}</span>
                        {t.attachments.length > 0 && (
                          <span style={{ display: 'flex', alignItems: 'center', gap: '2px', fontSize: '0.72rem', color: '#718096' }}>
                            <Paperclip size={12} /> {t.attachments.length}
                          </span>
                        )}
                      </div>
                      {t.description && <div style={{ fontSize: '0.78rem', color: '#718096' }}>{t.description}</div>}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                        <span className="status-badge" style={{ background: '#ebf8ff', color: '#2b6cb0' }}>{typeLabel(t.type)}</span>
                        <span className="status-badge" style={{ background: t.isAnnualPlan ? '#e9d8fd' : '#edf2f7', color: t.isAnnualPlan ? '#6b46c1' : '#718096' }}>
                          {t.isAnnualPlan ? 'Plan anual' : 'Puntual'}
                        </span>
                      </div>
                    </td>
                    <td>
                      {t.dueDate ? (
                        <span style={{ color: isPending(t) ? '#c53030' : undefined, fontWeight: isPending(t) ? 700 : undefined }}>
                          {fechaDia(t.dueDate)}
                        </span>
                      ) : '—'}
                    </td>
                    <td>
                      <span className="status-badge" style={{ background: t.completed ? '#c6f6d5' : '#fff5f5', color: t.completed ? '#276749' : '#c53030' }}>
                        {t.completed ? 'Completada' : 'Pendiente'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>
                        {canEdit && driveConfig && !t.driveFolderId && (
                          <button
                            className="btn-secondary"
                            style={{ padding: '6px 10px', display: 'flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' }}
                            onClick={() => handleCrearCarpeta(t)}
                            disabled={creandoCarpetaId === t.id}
                            title="Esta capacitación todavía no tiene su carpeta en Drive"
                          >
                            <FolderPlus size={14} /> {creandoCarpetaId === t.id ? 'Creando…' : 'Crear carpeta'}
                          </button>
                        )}
                        {t.completed ? (
                          <button className="btn-secondary" style={{ padding: '6px 10px', display: 'flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' }} onClick={() => handleRevertCompleted(t)}>
                            <RotateCcw size={14} /> Volver a pendiente
                          </button>
                        ) : (
                          <button className="btn-secondary" style={{ padding: '6px 10px', display: 'flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' }} onClick={() => openCompleteFlow(t)}>
                            <CheckCircle2 size={14} /> Registrar cumplimiento
                          </button>
                        )}
                        {canEdit && (
                          <>
                            <button className="btn-secondary" style={{ padding: '6px 10px' }} onClick={() => openEdit(t)}>Editar</button>
                            <button className="btn-secondary" style={{ padding: '6px 10px', color: '#c53030' }} onClick={() => handleDelete(t)}>Eliminar</button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL: CREAR / EDITAR */}
      {showModal && (
        <div className="modal-overlay" onClick={intentarCerrarModal}>
          <div className="modal modal-lg" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{editingTraining ? 'Editar capacitación' : 'Nueva capacitación'}</h3>
              <button className="modal-close" onClick={intentarCerrarModal} aria-label="Cerrar"><X size={16} /></button>
            </div>
            <div className="modal-body">
              {saveError && <div ref={saveErrorRef} className="form-error" style={{ marginBottom: '12px' }}>{saveError}</div>}
              {attachmentError && <div ref={attachmentErrorRef} className="form-error" style={{ marginBottom: '12px' }}>{attachmentError}</div>}
              <div className="form-group">
                <label>Nombre *</label>
                <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div className="form-group">
                <label>Tipo *</label>
                <BuscadorSelect
                  value={form.type}
                  options={TRAINING_TYPES.map((t) => ({ value: t.value, label: t.label }))}
                  onChange={(v) => setForm({ ...form, type: String(v) || 'INDUCCION' })}
                  placeholder="Buscar tipo…"
                />
                {form.type === 'OTRO' && (
                  <input
                    type="text"
                    value={form.customType}
                    onChange={(e) => setForm({ ...form, customType: e.target.value })}
                    placeholder="Escribe el tipo de capacitación"
                    style={{ marginTop: '8px' }}
                  />
                )}
              </div>
              <div className="form-group">
                <label>Descripción</label>
                <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={3} />
              </div>
              <div className="form-group">
                <label>Fecha límite</label>
                <DateInput value={form.dueDate} onChange={(v) => setForm({ ...form, dueDate: v })} />
              </div>
              <div className="form-group">
                <label style={{ display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer' }}>
                  <span className="cfg-switch">
                    <input type="checkbox" checked={form.isAnnualPlan} onChange={(e) => setForm({ ...form, isAnnualPlan: e.target.checked })} />
                    <span />
                  </span>
                  Forma parte del plan anual
                </label>
              </div>

              <div style={{ paddingTop: '10px', borderTop: '1px solid #f1f5f9' }}>
                {editingTraining ? (
                  <AttachmentSection
                    ref={docsAttachmentRef}
                    title="Documentos del plan"
                    items={editDocs.map((a) => ({ key: a.id, url: a.url, name: a.name }))}
                    onAdd={(url) => handleAddLiveAttachment(editingTraining.id, 'DOCUMENTO', url)}
                    onRemove={(key) => handleRemoveLiveAttachment(editingTraining.id, Number(key))}
                    canEdit={canEdit}
                    uploadFn={subirArchivoCapacitacion}
                  />
                ) : (
                  <AttachmentSection
                    ref={docsAttachmentRef}
                    title="Documentos del plan"
                    items={stagedDocs.map((d, i) => ({
                      key: i,
                      url: d.url,
                      name: archivosLocales.current.get(d.url)?.name || d.name,
                    }))}
                    onAdd={(url) => setStagedDocs((prev) => [...prev, { url }])}
                    onRemove={(key) => setStagedDocs((prev) => prev.filter((_, i) => i !== Number(key)))}
                    canEdit={canEdit}
                    uploadFn={subirArchivoCapacitacion}
                  />
                )}

                {editingTraining && (editingTraining.completed || editEvidencia.length > 0) && (
                  <AttachmentSection
                    ref={evidenciaAttachmentRef}
                    title="Evidencia de cumplimiento"
                    items={editEvidencia.map((a) => ({ key: a.id, url: a.url, name: a.name }))}
                    onAdd={(url) => handleAddLiveAttachment(editingTraining.id, 'EVIDENCIA', url)}
                    onRemove={(key) => handleRemoveLiveAttachment(editingTraining.id, Number(key))}
                    canEdit={canEdit}
                    uploadFn={subirArchivoCapacitacion}
                  />
                )}
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={intentarCerrarModal}>Cancelar</button>
              <button className="auth-btn" onClick={handleSave} disabled={saving || !form.name.trim() || (form.type === 'OTRO' && !form.customType.trim())}>
                {saving ? 'Guardando...' : editingTraining ? 'Guardar' : 'Crear'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: REGISTRAR CUMPLIMIENTO (evidencia + confirmar) */}
      {completingTraining && (
        <div className="modal-overlay" onClick={() => setCompletingTraining(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Registrar cumplimiento: {completingTraining.name}</h3>
              <button className="modal-close" onClick={() => setCompletingTraining(null)}><X size={16} /></button>
            </div>
            <div className="modal-body">
              {completeError && <div ref={completeErrorRef} className="form-error" style={{ marginBottom: '12px' }}>{completeError}</div>}
              {attachmentError && <div ref={attachmentErrorRef} className="form-error" style={{ marginBottom: '12px' }}>{attachmentError}</div>}
              <p style={{ fontSize: '0.82rem', color: '#718096', marginBottom: '14px' }}>
                Puedes adjuntar evidencia (foto de asistencia, certificado, lo que sea) antes de confirmar — es opcional.
              </p>
              <AttachmentSection
                ref={completeEvidenciaAttachmentRef}
                title="Evidencia de cumplimiento"
                items={(completingTraining.attachments || []).filter((a) => a.kind === 'EVIDENCIA').map((a: TrainingAttachment) => ({ key: a.id, url: a.url, name: a.name }))}
                onAdd={(url) => handleAddLiveAttachment(completingTraining.id, 'EVIDENCIA', url)}
                onRemove={(key) => handleRemoveLiveAttachment(completingTraining.id, Number(key))}
                canEdit
                uploadFn={subirArchivoCapacitacion}
              />
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setCompletingTraining(null)}>Cancelar</button>
              <button className="auth-btn" onClick={handleConfirmCompleted} disabled={completing} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <CheckCircle2 size={15} /> {completing ? 'Guardando...' : 'Confirmar cumplimiento'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmandoDescartar && (
        <ConfirmDialog
          title={editingTraining ? '¿Descartar los cambios?' : '¿Descartar lo escrito?'}
          message={editingTraining ? 'Hiciste cambios en esta capacitación y todavía no los guardaste. Si cierras ahora, se pierden.' : 'Escribiste datos de esta capacitación y todavía no la creaste. Si cierras ahora, se pierden.'}
          confirmLabel="Descartar"
          cancelLabel="Seguir editando"
          danger
          onConfirm={() => { setConfirmandoDescartar(false); cerrarModal(); }}
          onCancel={() => setConfirmandoDescartar(false)}
        />
      )}

      {confirmandoEliminar && (
        <ConfirmDialog
          title="Eliminar capacitación"
          message={`¿Eliminar la capacitación "${confirmandoEliminar.name}"?`}
          confirmLabel="Sí, eliminar"
          danger
          onConfirm={confirmarEliminar}
          onCancel={() => setConfirmandoEliminar(null)}
        />
      )}

      {confirmandoRevertir && (
        <ConfirmDialog
          title="Volver a pendiente"
          message={`¿Marcar «${confirmandoRevertir.name}» otra vez como pendiente? Se conserva la evidencia que ya adjuntaste.`}
          confirmLabel="Sí, marcar como pendiente"
          onConfirm={confirmarRevertir}
          onCancel={() => setConfirmandoRevertir(null)}
        />
      )}

      {conflictoCarpeta && (
        <div className="modal-overlay" style={{ zIndex: 1200 }} onClick={() => cerrarDecisionCarpeta()}>
          <div className="modal" style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Ya existe esa carpeta</h3>
            </div>
            <div className="modal-body">
              <p style={{ margin: '0 0 14px', color: '#2d3748', lineHeight: 1.5 }}>
                {conflictoCarpeta.ubicacion === 'Anual'
                  ? `Dentro de la carpeta Anual ya hay una carpeta llamada «${conflictoCarpeta.folderName}».`
                  : `En Capacitaciones ya hay una carpeta llamada «${conflictoCarpeta.folderName}».`}
                {' '}Puedes guardar ahí los documentos de esta capacitación, o usar otro nombre.
              </p>
              {pidiendoNombre ? (
                <div className="form-group" style={{ marginBottom: 0 }}>
                  <label>Nombre de la carpeta</label>
                  <input
                    type="text"
                    value={nombreCarpeta}
                    autoFocus
                    onChange={(e) => setNombreCarpeta(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && nombreCarpeta.trim()) {
                        cerrarDecisionCarpeta({ folderAction: 'nuevo_nombre', folderName: nombreCarpeta.trim() });
                      }
                    }}
                  />
                  <p style={{ margin: '8px 0 0', fontSize: '0.78rem', color: '#718096' }}>
                    La capacitación queda con este mismo nombre.
                  </p>
                </div>
              ) : null}
            </div>
            <div className="modal-actions">
              {pidiendoNombre ? (
                <>
                  <button className="btn-secondary" onClick={() => setPidiendoNombre(false)}>Volver</button>
                  <button
                    className="auth-btn"
                    disabled={!nombreCarpeta.trim()}
                    onClick={() => cerrarDecisionCarpeta({ folderAction: 'nuevo_nombre', folderName: nombreCarpeta.trim() })}
                  >
                    Crear carpeta
                  </button>
                </>
              ) : (
                <>
                  <button className="btn-secondary" onClick={() => cerrarDecisionCarpeta()}>Cancelar</button>
                  <button className="btn-secondary" onClick={() => setPidiendoNombre(true)}>Cambiar nombre</button>
                  <button className="auth-btn" onClick={() => cerrarDecisionCarpeta({ folderAction: 'usar_existente' })}>
                    Agregar a esa carpeta
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
