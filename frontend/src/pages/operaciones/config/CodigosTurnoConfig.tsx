import { useState, useEffect, type ReactNode } from 'react';
import { Plus, Pencil, Trash2, X } from 'lucide-react';
import {
  getCodigosTurno,
  createCodigoTurno,
  updateCodigoTurno,
} from '../../../services/contratacion-publica.service';
import type { CPCodigoTurno } from '../../../types/contratacion-publica';
import { usePerm } from '../../../contexts/PermissionsContext';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import TablaFiltrable, { type ColumnaTabla } from '../../../components/contratacion-publica/TablaFiltrable';
import AvisoExito from '../inventario/AvisoExito';
import EliminarCodigoModal from './EliminarCodigoModal';
import { duracionDeCodigo } from '../../../utils/codigosTurno';
import { useDescartarCambios } from '../../../hooks/useDescartarCambios';
import { useEsMovil } from '../../../hooks/useEsMovil';

const COLOR_DEFAULT = '#3b82f6';
// Colores para elegir con un clic (sin el selector de colores del navegador). Si el código ya tenía otro, se muestra también.
const PALETA = ['#3b82f6', '#0ea5e9', '#14b8a6', '#22c55e', '#84cc16', '#eab308', '#f97316', '#ef4444', '#ec4899', '#a855f7', '#6366f1', '#64748b'];

/** Ventana del formulario: Esc, la X, Cancelar y el clic fuera preguntan antes de descartar si ya escribiste algo. */
function VentanaCodigo({ titulo, contenido, onClose, children }: { titulo: string; contenido: unknown; onClose: () => void; children: (cerrar: () => void) => ReactNode }) {
  const { cerrar, dialogo } = useDescartarCambios(contenido, onClose);
  return (
    <div className="modal-overlay" onClick={cerrar}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{titulo}</h3>
          <button type="button" className="modal-close" aria-label="Cerrar" onClick={cerrar}><X size={16} /></button>
        </div>
        {children(cerrar)}
        {dialogo}
      </div>
    </div>
  );
}

type TipoCodigo = 'TURNO' | 'DESCANSO' | 'CUSTODIA';

const TIPOS: Record<TipoCodigo, { titulo: string; ayuda: string }> = {
  TURNO: { titulo: 'Turno en el puesto', ayuda: 'La persona trabaja en el puesto (día, noche, 12 h…). Cuenta para la cobertura mínima.' },
  DESCANSO: { titulo: 'Descanso o libre', ayuda: 'No trabaja ese día. No cuenta para la cobertura mínima.' },
  CUSTODIA: { titulo: 'Día de custodia', ayuda: 'Trabaja, pero fuera del puesto, en un viaje de Custodias. No cubre el puesto y se cruza con las custodias registradas.' },
};

const tipoDe = (c: { esDescanso: boolean; esCustodia?: boolean }): TipoCodigo =>
  c.esCustodia ? 'CUSTODIA' : c.esDescanso ? 'DESCANSO' : 'TURNO';

export default function CodigosTurnoConfig() {
  const { canWrite } = usePerm();
  const canEdit = canWrite('OPERACIONES');

  const [codigos, setCodigos] = useState<CPCodigoTurno[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const movil = useEsMovil(768);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<CPCodigoTurno | null>(null);
  const [formCodigo, setFormCodigo] = useState('');
  const [formNombre, setFormNombre] = useState('');
  const [formColor, setFormColor] = useState(COLOR_DEFAULT);
  const [formActivo, setFormActivo] = useState(true);
  const [formTipo, setFormTipo] = useState<TipoCodigo>('TURNO');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [confirmandoEliminar, setConfirmandoEliminar] = useState<CPCodigoTurno | null>(null);
  const [aviso, setAviso] = useState('');
  // Columnas a gusto de cada persona (el «Código» va siempre primero).
  const columnPrefs = useColumnPreferences('op-codigos-turno-v1', ['nombre', 'duracion', 'horas', 'color', 'tipo', 'estado']);

  const load = () => {
    setLoading(true);
    setError('');
    getCodigosTurno()
      .then(setCodigos)
      .catch((err) => setError(err.response?.data?.message || 'No se pudieron cargar los códigos de turno.'))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const resetForm = () => {
    setFormCodigo(''); setFormNombre(''); setFormColor(COLOR_DEFAULT); setFormActivo(true); setFormTipo('TURNO'); setFormError('');
  };

  const openCreate = () => { setEditing(null); resetForm(); setShowModal(true); };
  const openEdit = (c: CPCodigoTurno) => {
    setEditing(c);
    setFormCodigo(c.codigo);
    setFormNombre(c.nombre);
    setFormColor(c.color || COLOR_DEFAULT);
    setFormActivo(c.activo);
    setFormTipo(tipoDe(c));
    setFormError('');
    setShowModal(true);
  };

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!formCodigo.trim() || !formNombre.trim()) {
      setFormError('Código y nombre son obligatorios.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const payload = {
        codigo: formCodigo.trim().toUpperCase(),
        nombre: formNombre.trim(),
        color: formColor,
        activo: formActivo,
        esDescanso: formTipo === 'DESCANSO',
        esCustodia: formTipo === 'CUSTODIA',
      };
      if (editing) {
        await updateCodigoTurno(editing.id, payload);
      } else {
        await createCodigoTurno(payload);
      }
      setShowModal(false);
      resetForm();
      load();
    } catch (err: any) {
      setFormError(err.response?.data?.message || 'No se pudo guardar el código de turno.');
    } finally {
      setSaving(false);
    }
  };

  const tipoTexto = (c: CPCodigoTurno) => TIPOS[tipoDe(c)].titulo;
  const columnas: ColumnaTabla<CPCodigoTurno>[] = [
    { key: 'codigo', etiqueta: 'Código', ancho: 110, filtro: { tipo: 'texto', getValue: (c) => c.codigo }, celda: (c) => <strong style={{ fontFamily: 'monospace' }}>{c.codigo}</strong> },
    { key: 'nombre', etiqueta: 'Nombre', filtro: { tipo: 'texto', getValue: (c) => c.nombre }, celda: (c) => c.nombre },
    { key: 'duracion', etiqueta: 'Duración', ancho: 120, filtro: { tipo: 'numero', getValue: (c) => duracionDeCodigo(c) }, celda: (c) => { const d = duracionDeCodigo(c); return d == null ? <span style={{ color: '#a0aec0' }}>—</span> : `${d} h`; } },
    { key: 'horas', etiqueta: 'Horas', ancho: 150, filtro: { tipo: 'texto', getValue: (c) => (c.horaInicio && c.horaFin ? `${c.horaInicio} a ${c.horaFin}` : null) }, nowrap: true, celda: (c) => (c.horaInicio && c.horaFin ? `${c.horaInicio} a ${c.horaFin}` : <span style={{ color: '#a0aec0' }} title="La hora de entrada la pone cada puesto">según el puesto</span>) },
    { key: 'color', etiqueta: 'Color', ancho: 130, filtro: { tipo: 'texto', getValue: (c) => c.color }, celda: (c) => (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
        <span style={{ width: 14, height: 14, borderRadius: 4, background: c.color || '#cbd5e0', display: 'inline-block', border: '1px solid #e2e8f0' }} />
        {c.color || '—'}
      </span>
    ) },
    { key: 'tipo', etiqueta: 'Tipo', filtro: { tipo: 'valores', getValues: (c) => ({ valor: tipoDe(c), etiqueta: tipoTexto(c) }), orden: ['TURNO', 'DESCANSO', 'CUSTODIA'] }, celda: (c) => tipoTexto(c) },
    { key: 'estado', etiqueta: 'Estado', ancho: 110, filtro: { tipo: 'valores', getValues: (c) => (c.activo ? { valor: 'A', etiqueta: 'Activo' } : { valor: 'I', etiqueta: 'Inactivo' }), orden: ['A', 'I'] }, celda: (c) => (
      <span className="status-badge" style={{ background: c.activo ? '#c6f6d5' : '#fed7d7', color: c.activo ? '#276749' : '#c53030' }}>{c.activo ? 'Activo' : 'Inactivo'}</span>
    ) },
    ...(canEdit ? [{ key: 'acciones', etiqueta: 'Acciones', ancho: 110, derecha: true, filtro: { tipo: 'texto' as const, getValue: () => null }, celda: (c: CPCodigoTurno) => (
      <div className="acciones-iconos">
        <button type="button" className="btn-secondary icon-btn" title="Editar" aria-label={`Editar el código ${c.codigo}`} onClick={() => openEdit(c)}><Pencil size={16} /></button>
        <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} title="Eliminar" aria-label={`Eliminar el código ${c.codigo}`} onClick={() => setConfirmandoEliminar(c)}><Trash2 size={16} /></button>
      </div>
    ) }] : []),
  ];
  const elegibles = columnas.filter((c) => c.key !== 'codigo' && c.key !== 'acciones').map((c) => ({ key: c.key, label: c.etiqueta }));
  const visiblesElegidas = columnPrefs.visible.filter((k) => elegibles.some((c) => c.key === k));
  const visibles = ['codigo', ...visiblesElegidas, ...(canEdit ? ['acciones'] : [])];

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 12 }}>
        <p style={{ fontSize: '0.88rem', color: '#4a5568', margin: 0, maxWidth: 760 }}>
          Catálogo por empresa usado en la grilla del horario y en las bitácoras (ej. D = Día, N = Noche, L = Libre). El color se usa para pintar la celda correspondiente.
        </p>
        {/* En el celular, con la tabla a la vista, «Nuevo código» va en la barra de la tabla (junto a Columnas y limpiar), no en una fila aparte. */}
        {canEdit && !(movil && codigos.length > 0) && (
          <button className="auth-btn" onClick={openCreate}>
            <Plus size={16} /> Nuevo código
          </button>
        )}
      </div>

      {error && <div className="form-error" style={{ marginBottom: '16px' }}>{error}</div>}

      {codigos.some((c) => /por confirmar/i.test(c.nombre)) && (
        <div role="note" style={{ background: '#fffaf0', border: '1px solid #fbd38d', color: '#7b341e', borderRadius: 10, padding: '8px 14px', marginBottom: 14, fontSize: '0.84rem', lineHeight: 1.5 }}>
          Los códigos «por confirmar» ({codigos.filter((c) => /por confirmar/i.test(c.nombre)).map((c) => c.codigo).join(', ')}) llegaron de horarios importados. Se piensan por cuántas horas duran (D8 = 8 horas); la hora de entrada la pone cada puesto, no el código.
          {codigos.some((c) => c.codigo === 'D/8') && codigos.some((c) => c.codigo === 'D8') && ' D/8 y D8 son lo mismo: usa solo uno y elimina el otro (si algún horario lo usa, la pantalla te deja cambiarlo por el que queda).'}
        </div>
      )}

      {aviso && <AvisoExito texto={aviso} onCerrar={() => setAviso('')} />}

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando códigos...</div>
        ) : codigos.length === 0 ? (
          <div className="empty-state">No hay códigos de turno configurados. Crea al menos uno (ej. "D" para Día) antes de generar un horario.</div>
        ) : (
          <>
            <TablaFiltrable
              acciones={(
                <>
                {movil && canEdit && (
                  <button className="auth-btn" style={{ marginRight: 'auto' }} onClick={openCreate}>
                    <Plus size={16} /> Nuevo código
                  </button>
                )}
                <ColumnPickerMenu
                  columns={elegibles}
                  visible={visiblesElegidas}
                  pinned={columnPrefs.pinned}
                  maxPinned={columnPrefs.maxPinned}
                  fixedLabel="Código"
                  onApply={async (keys, fijas) => { await columnPrefs.set(keys, fijas); }}
                />
                </>
              )}
              filas={codigos}
              columnas={columnas}
              visibles={visibles}
              vacio="No hay códigos que coincidan con los filtros."
              clave={(c) => c.id}
              claveAncho="op-codigos-turno"
            />
          </>
        )}
      </div>

      {showModal && (
        <VentanaCodigo titulo={editing ? 'Editar Código de Turno' : 'Nuevo Código de Turno'} contenido={{ formCodigo, formNombre, formColor, formActivo, formTipo }} onClose={() => setShowModal(false)}>
          {(cerrar) => (
            <form onSubmit={handleSubmit}>
              <div className="modal-body">
                {formError && <div className="form-error">{formError}</div>}
                <div className="form-group">
                  <label>Código *</label>
                  <input type="text" value={formCodigo} onChange={(e) => setFormCodigo(e.target.value)} placeholder="Ej: D" maxLength={4} required />
                </div>
                <div className="form-group">
                  <label>Nombre *</label>
                  <input type="text" value={formNombre} onChange={(e) => setFormNombre(e.target.value)} placeholder="Ej: Día 8 h" required />
                  <small style={{ color: '#718096' }}>Si es un turno corto, escribe sus horas en el nombre (Día 8 h): así se sabe cuánto dura. La hora de entrada la pone cada puesto.</small>
                </div>
                <div className="form-group">
                  <label>Color</label>
                  <div role="radiogroup" aria-label="Color del código" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {(PALETA.includes(formColor) ? PALETA : [formColor, ...PALETA]).map((col) => (
                      <button
                        key={col}
                        type="button"
                        role="radio"
                        aria-checked={formColor === col}
                        aria-label={`Color ${col}`}
                        onClick={() => setFormColor(col)}
                        style={{ width: 28, height: 28, borderRadius: 8, background: col, cursor: 'pointer', padding: 0, border: formColor === col ? '3px solid #1a365d' : '2px solid #fff', boxShadow: '0 0 0 1px #cbd5e0' }}
                      />
                    ))}
                  </div>
                </div>
                <div className="form-group">
                  <label>Tipo de código</label>
                  <div style={{ display: 'grid', gap: 8 }}>
                    {(Object.keys(TIPOS) as TipoCodigo[]).map((t) => (
                      <label key={t} style={{ display: 'flex', alignItems: 'flex-start', gap: 10, fontWeight: 500, cursor: 'pointer', padding: '8px 10px', border: '1px solid #e2e8f0', borderRadius: 8, background: formTipo === t ? '#ebf8ff' : '#fff' }}>
                        <input type="radio" name="cp-codigo-tipo" checked={formTipo === t} onChange={() => setFormTipo(t)} style={{ width: 'auto', marginTop: 3 }} />
                        <span>
                          <strong>{TIPOS[t].titulo}</strong>
                          <span style={{ display: 'block', fontSize: '0.8rem', color: '#718096', fontWeight: 400 }}>{TIPOS[t].ayuda}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 500, cursor: 'pointer', margin: '4px 0 0' }}>
                  <input type="checkbox" checked={formActivo} onChange={(e) => setFormActivo(e.target.checked)} style={{ width: 'auto' }} />
                  Activo (se puede usar en horarios nuevos)
                </label>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={cerrar}>Cancelar</button>
                <button type="submit" className="auth-btn" disabled={saving}>{saving ? 'Guardando...' : editing ? 'Guardar Cambios' : 'Crear Código'}</button>
              </div>
            </form>
          )}
        </VentanaCodigo>
      )}

      {confirmandoEliminar && (
        <EliminarCodigoModal
          codigo={confirmandoEliminar}
          onClose={() => setConfirmandoEliminar(null)}
          onDone={(m) => { setConfirmandoEliminar(null); setAviso(m); load(); }}
        />
      )}
    </div>
  );
}
