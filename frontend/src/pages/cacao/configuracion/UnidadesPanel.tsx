import { useState, useEffect } from 'react';
import { Trash2, Pencil, Plus } from 'lucide-react';
import { getUnitConfig, createUnitConfig, updateUnitConfig, deleteUnitConfig } from '../../../services/cacao.service';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import FormModal, { type FaltaFormulario } from '../../../components/common/FormModal';
import ErrorBanner from '../../../components/common/ErrorBanner';
import { apiErrorMessage, formatKg } from '../utils';
import { Seccion, Rejilla, Campo, Casilla, Estado } from '../ui';
import { useTablaCacao } from '../useTablaCacao';
import '../cacao-tablas.css';

const FORM_VACIO = { name: '', displayName: '', kgPerUnit: '', isDefault: false };

/**
 * Cuánto pesa un saco en esta empresa. Las toneladas (1000 kg), los quintales (100 libras) y los kilos son universales; el saco
 * cambia de una empresa a otra, y sin él no se puede registrar ni embarcar en sacos.
 */
export default function UnidadesPanel({ puedeEditar }: { puedeEditar: boolean }) {
  const [unidades, setUnidades] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(FORM_VACIO);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState<number | null>(null);
  // Quien no puede editar ve los botones igual y, al usarlos, se le explica a quién acudir (no se esconden).

  const load = () => {
    setLoading(true);
    getUnitConfig().then(setUnidades).catch(() => setError('No se pudieron cargar las unidades.')).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const sinSaco = !loading && !unidades.some((u) => u.isDefault);

  function resetForm() {
    setForm(FORM_VACIO);
    setEditingId(null);
    setShowForm(false);
    setError('');
  }

  function startEdit(u: any) {
    setForm({ name: u.name, displayName: u.displayName, kgPerUnit: String(u.kgPerUnit), isDefault: !!u.isDefault });
    setEditingId(u.id);
    setShowForm(true);
    setError('');
  }

  async function handleSubmit() {
    const kg = form.kgPerUnit.trim() === '' ? NaN : Number(form.kgPerUnit);
    if (!form.displayName.trim()) { setError('El nombre es requerido'); return; }
    if (Number.isNaN(kg) || kg <= 0) { setError('El peso por unidad debe ser mayor a cero'); return; }
    setSaving(true);
    setError('');
    try {
      const nombre = form.name.trim() || form.displayName.trim().toUpperCase().replace(/\s+/g, '_');
      const data = { name: nombre, displayName: form.displayName.trim(), kgPerUnit: kg, isDefault: form.isDefault };
      if (editingId) await updateUnitConfig(editingId, data);
      else await createUnitConfig(data);
      resetForm();
      load();
    } catch (err: any) {
      setError(apiErrorMessage(err, 'No se pudo guardar la unidad. Revisa los datos e inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  async function marcarPorDefecto(id: number) {
    setError('');
    try {
      await updateUnitConfig(id, { isDefault: true });
      load();
    } catch (err: any) {
      setError(apiErrorMessage(err, 'No se pudo cambiar la unidad por defecto.'));
    }
  }

  async function confirmarEliminar() {
    const id = confirmandoEliminar;
    if (!id) return;
    setConfirmandoEliminar(null);
    try {
      await deleteUnitConfig(id);
      load();
    } catch (err: any) {
      setError(apiErrorMessage(err, 'No se pudo eliminar la unidad.'));
    }
  }

  const faltan: FaltaFormulario[] = [];
  if (!form.displayName.trim()) faltan.push({ id: 'uni-nombre', etiqueta: 'Nombre' });
  if (form.kgPerUnit.trim() === '') faltan.push({ id: 'uni-peso', etiqueta: 'Peso por unidad' });

  // «Columnas»: cada persona elige qué ve, en qué orden y de qué ancho.
  const t = useTablaCacao<any>({
    clave: 'unidades',
    filas: unidades,
    idFila: (u) => u.id,
    anchoAcciones: 100,
    principal: { key: 'nombre', ancho: 240, label: 'Nombre', clase: 'tasks-table-title', filtro: { tipo: 'texto', getValue: (u) => u.displayName }, orden: (u) => u.displayName, celda: (u) => u.displayName },
    columnas: [
      { key: 'peso', ancho: 150, anchoExacto: true, derecha: true, label: 'Peso por unidad', filtro: { tipo: 'numero', getValue: (u) => Number(u.kgPerUnit), formato: (n: number) => formatKg(n) }, orden: (u) => Number(u.kgPerUnit), excel: { titulo: 'Peso por unidad (kg)' }, celda: (u) => formatKg(u.kgPerUnit) },
      {
        key: 'porDefecto', ancho: 190, anchoExacto: true, label: 'Por defecto',
        filtro: { tipo: 'valores', getValues: (u) => (u.isDefault ? 'Por defecto' : 'No') }, orden: (u) => (u.isDefault ? 0 : 1),
        excel: { valor: (u) => (u.isDefault ? 'Sí' : 'No') },
        celda: (u) => (u.isDefault ? (
          <Estado tono="ok">Por defecto</Estado>
        ) : puedeEditar ? (
          <button className="btn-sm-edit btn-sm-edit--texto" onClick={() => marcarPorDefecto(u.id)}>Marcar por defecto</button>
        ) : (
          <span className="cc-vacio">—</span>
        )),
      },
    ],
    acciones: puedeEditar ? (u) => (
      <div className="tools-actions-cell">
        <button className="btn-secondary icon-btn" onClick={() => startEdit(u)} title="Editar" aria-label="Editar"><Pencil size={14} /></button>
        <button className="btn-secondary icon-btn" style={{ color: '#c53030' }} onClick={() => setConfirmandoEliminar(u.id)} disabled={u.isDefault} title={u.isDefault ? 'No se puede eliminar la unidad por defecto' : 'Eliminar unidad'} aria-label="Eliminar unidad"><Trash2 size={14} /></button>
      </div>
    ) : undefined,
  });

  return (
    <>
      <div className="config-intro">
        <p>
          Define cuánto pesa un saco en tu empresa. La unidad marcada «Por defecto» es la que se usa al registrar
          recepciones y embarques en sacos. Las toneladas (1.000 kg), los quintales (100 libras, 45,3592 kg) y los kilogramos no necesitan configuración.
        </p>
        {puedeEditar && <button className="auth-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => { resetForm(); setShowForm(true); }}><Plus size={15} aria-hidden /> Nueva unidad</button>}
      </div>

      {sinSaco && (
        <div className="cc-aviso">
          <strong>Falta el peso del saco.</strong>
          <span>{puedeEditar ? 'Así no se puede registrar ni embarcar en sacos. Crea una unidad con lo que pesa tu saco (por ejemplo 70 kg): la primera que crees queda como la unidad por defecto.' : 'Así no se puede registrar ni embarcar en sacos. Pide a un administrador de tu empresa que cree la unidad con lo que pesa el saco.'}</span>
        </div>
      )}

      {!showForm && <ErrorBanner mensaje={error} />}

      {showForm && (
        <FormModal
          title={editingId ? 'Editar unidad' : 'Nueva unidad'}
          descripcion="Cuánto pesa en kilos la unidad que usas al recibir o embarcar (por ejemplo, un saco)."
          submitLabel={editingId ? 'Guardar cambios' : 'Crear unidad'}
          saving={saving}
          error={error}
          onClose={resetForm}
          onSubmit={handleSubmit}
          tamano="sm"
          className="cc-modal"
          faltan={faltan}
        >
          <Seccion titulo="Unidad">
            <Rejilla>
              <Campo etiqueta="Nombre" htmlFor="uni-nombre" obligatorio ancho={12}>
                <input id="uni-nombre" type="text" maxLength={80} autoComplete="off" placeholder="Ej: Saco estándar" value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} />
              </Campo>
              <Campo etiqueta="Peso por unidad (kg)" htmlFor="uni-peso" obligatorio ancho={6}>
                <input id="uni-peso" type="number" inputMode="decimal" step="0.01" min="0" placeholder="Ej: 70" value={form.kgPerUnit} onChange={(e) => setForm({ ...form, kgPerUnit: e.target.value })} />
              </Campo>
              <Casilla checked={form.isDefault} onChange={(v) => setForm({ ...form, isDefault: v })}>Usar como unidad por defecto</Casilla>
            </Rejilla>
          </Seccion>
        </FormModal>
      )}

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando unidades...</div>
        ) : unidades.length === 0 ? (
          <div className="empty-state">{puedeEditar ? 'Aún no hay unidades configuradas. Si recibes o vendes en sacos, crea una con lo que pesa tu saco (por ejemplo 70 kg).' : 'Aún no hay unidades configuradas. Un administrador de tu empresa debe crear la que pesa el saco.'}</div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>{t.selectorColumnas}</div>
            {t.tabla}
          </>
        )}
      </div>

      {confirmandoEliminar !== null && (
        <ConfirmDialog
          title="Eliminar unidad"
          message="¿Eliminar esta unidad de medida?"
          confirmLabel="Sí, eliminar"
          danger
          onConfirm={confirmarEliminar}
          onCancel={() => setConfirmandoEliminar(null)}
        />
      )}
    </>
  );
}
