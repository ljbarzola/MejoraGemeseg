import '../../../components/common/select-flecha.css';
import { useState, useEffect } from 'react';
import PageHeader from '../../../components/common/PageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { getClients, createClient, updateClient, deleteClient } from '../../../services/cacao.service';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import FormModal from '../../../components/common/FormModal';
import ErrorBanner from '../../../components/common/ErrorBanner';
import { apiErrorMessage } from '../utils';
import { Trash2, Pencil, Plus } from 'lucide-react';
import { Seccion, Rejilla, Campo, useAvisoExito } from '../ui';
import { useTablaCacao } from '../useTablaCacao';

export default function ClientsPage() {
  const exito = useAvisoExito();
  const [clients, setClients] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({ name: '', country: '', contact: '', email: '', phone: '', idType: 'RUC', idNumber: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState<number | null>(null);
  // Un error al eliminar (p. ej. el cliente ya tiene embarques) se muestra sobre la lista.
  const [errorLista, setErrorLista] = useState('');

  const load = () => {
    setLoading(true);
    getClients().then(setClients).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  function resetForm() {
    setErrorLista('');
    setForm({ name: '', country: '', contact: '', email: '', phone: '', idType: 'RUC', idNumber: '' });
    setEditingId(null);
    setShowForm(false);
    setError('');
  }

  async function handleSubmit() {
    if (!form.name.trim()) { setError('El nombre es requerido'); return; }
    setSaving(true);
    setError('');
    try {
      // Sin número no hay tipo de identificación que guardar.
      const idNumber = form.idNumber.trim();
      const datos = { ...form, idNumber: idNumber || null, idType: idNumber ? form.idType : null };
      if (editingId) {
        await updateClient(editingId, datos);
        exito.mostrar(`Cliente «${datos.name.trim()}» actualizado`);
      } else {
        await createClient(datos);
        exito.mostrar(`Cliente «${datos.name.trim()}» creado`);
      }
      resetForm();
      load();
    } catch (err: any) {
      console.error(err);
      setError(apiErrorMessage(err, 'No se pudo guardar el cliente. Revisa los datos e inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  function startEdit(c: any) {
    setErrorLista('');
    setForm({ name: c.name, country: c.country || '', contact: c.contact || '', email: c.email || '', phone: c.phone || '', idType: c.idType || 'RUC', idNumber: c.idNumber || '' });
    setEditingId(c.id);
    setError('');
    setShowForm(true);
  }

  function handleDelete(id: number) {
    setConfirmandoEliminar(id);
  }

  async function confirmarEliminar() {
    const id = confirmandoEliminar;
    if (!id) return;
    setConfirmandoEliminar(null);
    setErrorLista('');
    const nombre = clients.find((x) => x.id === id)?.name;
    try { await deleteClient(id); exito.mostrar(nombre ? `Cliente «${nombre}» eliminado` : 'Cliente eliminado'); load(); } catch (err: any) {
      setErrorLista(apiErrorMessage(err, 'No se pudo eliminar el cliente. Si ya tiene embarques, no se puede borrar.'));
    }
  }

  const { tabla, selectorColumnas, buscador, botonExportar, limpiarBusqueda, hayBusqueda } = useTablaCacao<any>({
    clave: 'clientes',
    filas: clients,
    idFila: (c) => c.id,
    ordenInicial: 'nombre',
    principal: { key: 'nombre', filtro: { tipo: 'texto', getValue: (c) => c.name }, ancho: 220, label: 'Nombre', clase: 'tasks-table-title', orden: (c) => c.name, celda: (c) => c.name },
    columnas: [
      { key: 'identificacion', filtro: { tipo: 'texto', getValue: (c) => c.idNumber }, excel: { valor: (c) => (c.idNumber ? `${c.idType === 'CEDULA' ? 'Cédula' : c.idType === 'PASAPORTE' ? 'Pasaporte' : c.idType === 'RUC' ? 'RUC' : ''} ${c.idNumber}`.trim() : '') }, ancho: 190, label: 'RUC o cédula', orden: (c) => c.idNumber, celda: (c) => (c.idNumber ? <span><span className="cc-sub" style={{ marginLeft: 0, marginRight: 6 }}>{c.idType === 'CEDULA' ? 'Cédula' : c.idType === 'PASAPORTE' ? 'Pasaporte' : c.idType === 'RUC' ? 'RUC' : ''}</span><span className="cc-id">{c.idNumber}</span></span> : <span className="cc-vacio">—</span>) },
      { key: 'pais', filtro: { tipo: 'valores', vacio: 'Sin país', getValues: (c) => c.country }, ancho: 120, label: 'País', orden: (c) => c.country, celda: (c) => c.country || '—' },
      { key: 'email', filtro: { tipo: 'texto', getValue: (c) => c.email }, ancho: 220, label: 'Correo', orden: (c) => c.email, celda: (c) => c.email || '—' },
      { key: 'telefono', filtro: { tipo: 'texto', getValue: (c) => c.phone }, ancho: 130, label: 'Teléfono', orden: (c) => c.phone, celda: (c) => c.phone || '—' },
      { key: 'contacto', ocultaPorDefecto: true, filtro: { tipo: 'texto', getValue: (c) => c.contact }, ancho: 160, label: 'Contacto', orden: (c) => c.contact, celda: (c) => c.contact || '—' },
    ],
    acciones: (c) => (
      <div className="tools-actions-cell">
        <button className="btn-secondary icon-btn" onClick={() => startEdit(c)} title="Editar cliente" aria-label={`Editar a ${c.name}`}><Pencil size={14} /></button>
        <button className="btn-secondary icon-btn" style={{ color: '#c53030' }} onClick={() => handleDelete(c.id)} title="Eliminar cliente" aria-label={`Eliminar a ${c.name}`}><Trash2 size={14} /></button>
      </div>
    ),
  });

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Clientes"
        description="Los compradores y exportadores a los que les vendes tu cacao."
        actions={
          <>
            <button className="auth-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => { resetForm(); setShowForm(true); }}><Plus size={15} aria-hidden /> Nuevo cliente</button>
          </>
        }
      />

      <div className="filter-bar filter-bar--cacao">
        <div className="filter-bar-fields">{buscador}</div>
        <div className="filter-bar-actions">
          {selectorColumnas}
          {botonExportar}
          <ClearFiltersButton onClear={limpiarBusqueda} disabled={!hayBusqueda} />
        </div>
      </div>

      <ErrorBanner mensaje={errorLista} />

      {exito.aviso}

      {showForm && (
        <FormModal
          title={editingId ? 'Editar cliente' : 'Nuevo cliente'}
          descripcion="El comprador o exportador al que le vendes cacao. Solo el nombre es obligatorio."
          submitLabel={editingId ? 'Guardar cambios' : 'Crear cliente'}
          saving={saving}
          error={error}
          onClose={resetForm}
          onSubmit={handleSubmit}
          tamano="md"
          className="cc-modal"
          faltan={form.name.trim() ? [] : [{ id: 'cli-nombre', etiqueta: 'Nombre' }]}
        >
          <Seccion titulo="Identificación">
            <Rejilla>
              <Campo etiqueta="Nombre" htmlFor="cli-nombre" obligatorio ancho={8}>
                <input id="cli-nombre" type="text" maxLength={120} autoComplete="off" placeholder="Ej: Chocolates del Mundo S.A." value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </Campo>
              <Campo etiqueta="País" htmlFor="cli-pais" ancho={4}>
                <input id="cli-pais" type="text" maxLength={80} autoComplete="off" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} />
              </Campo>
              <Campo etiqueta="Tipo de identificación" htmlFor="cli-idtipo" ancho={4}>
                <select id="cli-idtipo" className="select-flecha" value={form.idType} onChange={(e) => setForm({ ...form, idType: e.target.value })}>
                  <option value="RUC">RUC</option>
                  <option value="CEDULA">Cédula</option>
                  <option value="PASAPORTE">Pasaporte</option>
                  <option value="OTRO">Otro</option>
                </select>
              </Campo>
              <Campo etiqueta="RUC o cédula" htmlFor="cli-idnumero" ancho={8}>
                <input id="cli-idnumero" type="text" maxLength={20} autoComplete="off" spellCheck={false} placeholder="Ej: 0991234567001" value={form.idNumber} onChange={(e) => setForm({ ...form, idNumber: e.target.value.replace(/\s/g, '') })} />
              </Campo>
            </Rejilla>
          </Seccion>

          <Seccion titulo="Contacto">
            <Rejilla>
              <Campo etiqueta="Persona de contacto" htmlFor="cli-contacto" ancho={6}>
                <input id="cli-contacto" type="text" maxLength={120} autoComplete="off" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
              </Campo>
              <Campo etiqueta="Teléfono" htmlFor="cli-telefono" ancho={6}>
                <input id="cli-telefono" type="tel" inputMode="tel" maxLength={40} autoComplete="off" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </Campo>
              <Campo etiqueta="Correo electrónico" htmlFor="cli-email" ancho={12}>
                <input id="cli-email" type="email" maxLength={160} autoComplete="off" spellCheck={false} placeholder="nombre@empresa.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </Campo>
            </Rejilla>
          </Seccion>
        </FormModal>
      )}

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando clientes...</div>
        ) : clients.length === 0 ? (
          <div className="empty-state">Todavía no tienes clientes. Crea el primero con «Nuevo cliente» para poder registrar embarques.</div>
        ) : (
          tabla
        )}
      </div>

      {confirmandoEliminar !== null && (
        <ConfirmDialog
          title="Eliminar cliente"
          message={`¿Eliminar a «${clients.find((x) => x.id === confirmandoEliminar)?.name ?? 'este cliente'}»? Solo se puede si no tiene embarques.`}
          confirmLabel="Sí, eliminar"
          danger
          onConfirm={confirmarEliminar}
          onCancel={() => setConfirmandoEliminar(null)}
        />
      )}
    </div>
  );
}
