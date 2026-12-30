import { RegistroFechasContext, useFechasInvalidas } from '../common/fechasInvalidas';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { getTask, updateTask, getProjectMembers, getAssignableUsers, deleteTask } from '../../services/task.service';

import type { Task, ProjectMember } from '../../types/task';
import { responsablesDe, enCopiaDe } from '../../types/task';
import { STATUS_LABELS, STATUS_COLORS, COMPLEJIDAD_LABELS, COMPLEJIDAD_MAX, esEstadoRetirado } from '../../types/task';
import ConfirmDialog from '../common/ConfirmDialog';
import DateInput from '../common/DateInput';
import PersonasTarea from './PersonasTarea';
import AvanceTarea from './AvanceTarea';
import ReminderPicker, { RECORDATORIOS_POR_DEFECTO } from './ReminderPicker';
import { errorFechasTarea } from '../../utils/fechasTarea';

/** Altura máxima (px) de la descripción antes de que empiece a desplazarse por dentro (~15 líneas). */
const DESCRIPCION_ALTURA_MAX = 360;

interface Props {
  taskId: number;
  onClose: () => void;
  /** Se llama tras guardar o eliminar, antes de cerrar: el padre recarga su lista. */
  onChanged?: () => void;
  /** «Probar» del tablero: lleva la vista a la descripción (los pasos de prueba) y la resalta. */
  enfocarPasos?: boolean;
}

const FORM_VACIO = {
  title: '',
  description: '',
  priority: 'MEDIUM',
  complexity: null as number | null,
  startDate: '',
  endDate: '',
  estimatedHours: 0,
  status: 'TODO',
};

/**
 * Tarea abierta como ventana encima de la pantalla en la que estás (lista de «Mis tareas», proyecto o
 * tablero), en vez de llevarte a otra página. Es el mismo formulario que tenía TaskDetailPage.
 * Cerrar con cambios sin guardar pregunta antes; guardar cierra y refresca la lista de atrás.
 */
export default function TaskDetailModal({ taskId, onClose, onChanged, enfocarPasos }: Props) {
  const fechasMalas = useFechasInvalidas();
  const [task, setTask] = useState<Task | null>(null);
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  const descripcionRef = useRef<HTMLTextAreaElement>(null);
  const [form, setForm] = useState(FORM_VACIO);

  // La descripción se ajusta a su texto: una corta ocupa lo mínimo (3 líneas) y una larga crece hasta
  // DESCRIPCION_ALTURA_MAX, a partir de ahí se desplaza dentro del campo. Se recalcula al cargar la
  // tarea y con cada cambio (el campo no existe mientras la ventana carga).
  useLayoutEffect(() => {
    const el = descripcionRef.current;
    if (!el) return;
    el.style.height = 'auto';
    // El borde cuenta dentro de la altura del campo: sin sumarlo, el texto queda 4 px justo.
    const deseada = el.scrollHeight + (el.offsetHeight - el.clientHeight);
    el.style.height = `${Math.min(deseada, DESCRIPCION_ALTURA_MAX)}px`;
    el.style.overflowY = deseada > DESCRIPCION_ALTURA_MAX ? 'auto' : 'hidden';
  }, [form.description, loading]);
  const [selectedAssignees, setSelectedAssignees] = useState<number[]>([]);
  const [selectedCc, setSelectedCc] = useState<number[]>([]);
  const [reminderDays, setReminderDays] = useState<number[]>([]);
  const [hoursFocused, setHoursFocused] = useState(false);
  const inicial = useRef<{ form: typeof FORM_VACIO; assignees: number[]; cc: number[]; reminders: number[] } | null>(null);
  const [pidiendoDescartar, setPidiendoDescartar] = useState(false);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState(false);

  // Lo que esta persona puede hacer lo decide el servidor (viene en la ficha); aquí solo se refleja.
  // Mover de etapa, prioridad y demás campos libres: miembros del proyecto. Título, descripción, fecha límite,
  // responsables, En copia y borrar: solo quien la creó o un administrador.
  const puedeMover = task?.permisos?.mover ?? false;
  const puedeEditarCampos = task?.permisos?.editarCampos ?? false;
  const puedeComentar = task?.permisos?.comentar ?? false;
  const isViewer = !puedeMover;

  useEffect(() => {
    setLoading(true);
    getTask(taskId)
      .then(async (t) => {
        const f = {
          title: t.title,
          description: t.description || '',
          priority: t.priority,
          complexity: t.complexity ?? null,
          startDate: t.startDate ? t.startDate.split('T')[0] : '',
          endDate: t.endDate ? t.endDate.split('T')[0] : '',
          estimatedHours: t.estimatedHours ?? 0,
          status: t.status,
        };
        const asignados = responsablesDe(t).map((a) => a.user.id);
        const copias = enCopiaDe(t).map((a) => a.user.id);
        const recordatorios = t.reminderDays ?? [];
        setTask(t);
        setForm(f);
        setSelectedAssignees(asignados);
        setSelectedCc(copias);
        setReminderDays(recordatorios);
        inicial.current = { form: f, assignees: asignados, cc: copias, reminders: recordatorios };
        setMembers(t.projectId == null ? await getAssignableUsers() : await getProjectMembers(t.projectId));
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
  }, [taskId]);

  const dirty =
    !!inicial.current &&
    (JSON.stringify(form) !== JSON.stringify(inicial.current.form) ||
      JSON.stringify([...selectedAssignees].sort()) !== JSON.stringify([...inicial.current.assignees].sort()) ||
      JSON.stringify([...selectedCc].sort()) !== JSON.stringify([...inicial.current.cc].sort()) ||
      JSON.stringify([...reminderDays].sort()) !== JSON.stringify([...inicial.current.reminders].sort()));

  // «Probar»: al terminar de cargar, la descripción (con los pasos) queda a la vista.
  useEffect(() => {
    if (enfocarPasos && !loading && task) {
      descripcionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [enfocarPasos, loading, task]);

  // Un error pintado arriba pasa desapercibido si la persona ya bajó hasta los botones.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  // Recargar la página con cambios sin guardar avisa, igual que cuando esto era una página.
  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  const intentarCerrar = () => {
    if (dirty) setPidiendoDescartar(true);
    else onClose();
  };

  const handleChange = (field: string, value: any) => {
    // Al ponerle fecha fin por primera vez a una tarea sin recordatorios, queda el de 1 día antes.
    if (field === 'endDate' && value && !form.endDate && reminderDays.length === 0) {
      setReminderDays(RECORDATORIOS_POR_DEFECTO);
    }
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const guardar = async (): Promise<boolean> => {
    if (!task) return false;
    const errorFechas = errorFechasTarea(form.startDate, form.endDate);
    if (errorFechas) {
      setError(errorFechas);
      return false;
    }
    setSaving(true);
    setError('');
    try {
      // Quien no la creó solo manda lo que sí puede cambiar (etapa, prioridad, complejidad, horas, inicio):
      // el servidor igual lo valida y respondería 403 si se intentara cambiar el título, la fecha límite o las personas.
      await updateTask(task.id, {
        ...(puedeEditarCampos
          ? {
              title: form.title,
              description: form.description || undefined,
              endDate: form.endDate || undefined,
              assigneeIds: selectedAssignees,
              ccIds: selectedCc,
              reminderDays: form.endDate ? reminderDays : undefined,
            }
          : {}),
        priority: form.priority,
        complexity: form.complexity,
        startDate: form.startDate || undefined,
        estimatedHours: form.estimatedHours,
        // Una tarea vieja con un estado retirado («Cancelado») no lo reenvía: el servidor ya no lo
        // acepta y, si se mandara, no se podría ni corregir su título. Se queda como está hasta que
        // alguien le elija uno de los cuatro estados.
        status: esEstadoRetirado(form.status) ? undefined : form.status,
      });
      onChanged?.();
      onClose();
      return true;
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setError(typeof msg === 'string' && msg.length < 140 ? msg : 'No se pudo guardar la tarea. Inténtalo de nuevo.');
      setPidiendoDescartar(false);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const eliminar = async () => {
    if (!task) return;
    setConfirmandoEliminar(false);
    try {
      await deleteTask(task.id);
      onChanged?.();
      onClose();
    } catch {
      setError('No se pudo eliminar la tarea. Inténtalo de nuevo.');
    }
  };

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <>
    <div className="modal-overlay" onClick={intentarCerrar}>
      <div className="modal modal-tarea" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{task ? `Tarea #${task.id}` : 'Tarea'}</h3>
          <button className="modal-close" onClick={intentarCerrar} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>

        {loading ? (
          <div className="loading-state" style={{ padding: 40 }}>Cargando tarea...</div>
        ) : loadError || !task ? (
          <div className="modal-body">
            <div className="auth-error-banner">No se pudo abrir la tarea. Puede que ya no exista o que no tengas acceso.</div>
          </div>
        ) : (
          <>
            <div className="modal-body">
              {error && (
                <div ref={errorRef} className="auth-error-banner">{error}</div>
              )}

              <p className="tarea-meta">
                Creada por <strong>{task.createdBy?.fullName ?? '—'}</strong> el{' '}
                {new Date(task.createdAt).toLocaleDateString('es-EC', {
                  day: '2-digit',
                  month: 'long',
                  year: 'numeric',
                })}
              </p>

              <div className="form-group">
                <label htmlFor="tm-title">Título *</label>
                <input
                  id="tm-title"
                  type="text"
                  value={form.title}
                  onChange={(e) => handleChange('title', e.target.value)}
                  disabled={!puedeEditarCampos}
                />
              </div>

              <div className={`form-group${enfocarPasos ? ' tarea-pasos-probar' : ''}`}>
                <label htmlFor="tm-description">{enfocarPasos ? 'Descripción y pasos para probar' : 'Descripción'}</label>
                <textarea
                  id="tm-description"
                  value={form.description}
                  onChange={(e) => handleChange('description', e.target.value)}
                  className="form-textarea"
                  ref={descripcionRef}
                  rows={3}
                  disabled={!puedeEditarCampos}
                />
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="tm-priority">Prioridad</label>
                  <select
                    id="tm-priority"
                    value={form.priority}
                    onChange={(e) => handleChange('priority', e.target.value)}
                    disabled={isViewer}
                  >
                    <option value="LOW">Baja</option>
                    <option value="MEDIUM">Media</option>
                    <option value="HIGH">Alta</option>
                    <option value="URGENT">Urgente</option>
                  </select>
                </div>

                <div className="form-group">
                  <label htmlFor="tm-complexity">Complejidad</label>
                  <select
                    id="tm-complexity"
                    value={form.complexity ?? ''}
                    onChange={(e) => handleChange('complexity', e.target.value === '' ? null : Number(e.target.value))}
                    disabled={isViewer}
                  >
                    <option value="">Sin definir</option>
                    {Array.from({ length: COMPLEJIDAD_MAX }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n} · {COMPLEJIDAD_LABELS[n]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label htmlFor="tm-hours">Horas estimadas</label>
                  <input
                    id="tm-hours"
                    type="number"
                    min="0"
                    step="0.5"
                    value={hoursFocused && form.estimatedHours === 0 ? '' : form.estimatedHours}
                    onFocus={() => setHoursFocused(true)}
                    onBlur={() => setHoursFocused(false)}
                    onChange={(e) => handleChange('estimatedHours', e.target.value === '' ? 0 : Number(e.target.value))}
                    disabled={isViewer}
                  />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label htmlFor="tm-start">Fecha inicio</label>
                  <DateInput id="tm-start" value={form.startDate} onChange={(v) => handleChange('startDate', v)} disabled={isViewer} />
                </div>
                <div className="form-group">
                  <label htmlFor="tm-end">Fecha fin</label>
                  <DateInput id="tm-end" value={form.endDate} onChange={(v) => handleChange('endDate', v)} disabled={!puedeEditarCampos} />
                  {errorFechasTarea(form.startDate, form.endDate) && (
                    <span className="field-error">{errorFechasTarea(form.startDate, form.endDate)}</span>
                  )}
                </div>
              </div>

              {form.endDate ? (
                <ReminderPicker
                  value={reminderDays}
                  onChange={setReminderDays}
                  hasDate
                  disabled={!puedeEditarCampos}
                  compacto
                />
              ) : (
                <div className="form-group reminder-picker">
                  <label>Recordatorios</label>
                  <p className="tarea-recordatorios-aviso">
                    Pon una fecha fin para poder elegir recordatorios de aviso a los responsables.
                  </p>
                </div>
              )}

              <PersonasTarea
                members={members}
                responsables={selectedAssignees}
                enCopia={selectedCc}
                onChange={({ responsables, enCopia }) => {
                  setSelectedAssignees(responsables);
                  setSelectedCc(enCopia);
                }}
                soloLectura={!puedeEditarCampos}
              />

              <div className="form-group">
                <label>Estado</label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="filter-btn"
                      style={{
                        borderColor: STATUS_COLORS[s],
                        color: form.status === s ? 'white' : STATUS_COLORS[s],
                        backgroundColor: form.status === s ? STATUS_COLORS[s] : 'white',
                        cursor: isViewer ? 'not-allowed' : 'pointer',
                        opacity: isViewer ? 0.5 : 1,
                      }}
                      onClick={() => !isViewer && handleChange('status', s)}
                      disabled={isViewer}
                    >
                      {STATUS_LABELS[s]}
                    </button>
                  ))}
                </div>
              </div>

              <AvanceTarea
                taskId={task.id}
                progress={task.progress ?? null}
                puedeComentar={puedeComentar}
                onPublicado={(p) => {
                  setTask((prev) => (prev ? { ...prev, progress: p } : prev));
                  onChanged?.();
                }}
              />

              {isViewer && (
                <div className="tarea-solo-lectura-aviso">
                  Solo lectura: los observadores del proyecto no pueden modificar tareas, pero sí comentar si están en ella.
                </div>
              )}
              {!isViewer && !puedeEditarCampos && (
                <div className="tarea-solo-lectura-aviso">
                  Puedes mover la tarea de etapa, cambiar la prioridad, poner el avance y comentar. El título, la descripción, la fecha límite
                  y las personas solo las cambia quien la creó o un administrador.
                </div>
              )}
            </div>

            <div className="modal-actions">
              {puedeEditarCampos && (
                <button
                  className="btn-secondary"
                  onClick={() => setConfirmandoEliminar(true)}
                  style={{ color: '#ef4444', marginRight: 'auto' }}
                >
                  Eliminar tarea
                </button>
              )}
              <button className="btn-secondary" onClick={intentarCerrar}>
                {isViewer ? 'Cerrar' : 'Cancelar'}
              </button>
              {!isViewer && (
                <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} className="auth-btn" onClick={guardar} disabled={fechasMalas.hay || saving || !form.title.trim() || !dirty}>
                  {saving ? 'Guardando...' : 'Guardar'}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>

      {pidiendoDescartar && (
        <div className="modal-overlay" style={{ zIndex: 1100 }}>
          <div className="modal" style={{ maxWidth: 420 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Cambios sin guardar</h3>
            </div>
            <div className="modal-body">
              <p style={{ margin: 0, color: '#666', fontSize: '0.9rem' }}>Tienes cambios sin guardar. ¿Qué deseas hacer?</p>
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setPidiendoDescartar(false)}>Seguir editando</button>
              <button className="btn-secondary" style={{ color: '#ef4444' }} onClick={onClose}>Descartar</button>
              <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} className="auth-btn" onClick={guardar} disabled={fechasMalas.hay || saving || !form.title.trim()}>
                {saving ? 'Guardando...' : 'Guardar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmandoEliminar && (
        <ConfirmDialog
          title="Eliminar tarea"
          message="¿Eliminar esta tarea?"
          confirmLabel="Eliminar"
          danger
          onConfirm={eliminar}
          onCancel={() => setConfirmandoEliminar(false)}
        />
      )}
    </>
    </RegistroFechasContext.Provider>
  );
}
