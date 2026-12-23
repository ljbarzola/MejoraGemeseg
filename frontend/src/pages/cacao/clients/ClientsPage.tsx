import '../../../components/common/select-flecha.css';
import { useState, useEffect } from 'react';
import { useIrAlPrimerError } from '../irAlPrimerError';
import PageHeader from '../../../components/common/PageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { getClients, createClient, updateClient, deleteClient } from '../../../services/cacao.service';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import FormModal from '../../../components/common/FormModal';
import ErrorBanner from '../../../components/common/ErrorBanner';
import { apiErrorMessage, formatDateEc } from '../utils';
import { avisoDigitoVerificador, errorIdentificacion, esPaisExterior, mensajeIdentificacionRepetida, registroConIdentificacion, repetidaDelServidor } from '../identificacion';
import { getUser } from '../../../services/auth.service';
import { Trash2, Pencil, Plus } from 'lucide-react';
import { Seccion, Rejilla, Campo, useAvisoExito } from '../ui';
import { useTablaCacao } from '../useTablaCacao';
import SoloConPagos from '../SoloConPagos';
import SelectorCacao from '../SelectorCacao';

const FORM_VACIO = { name: '', country: 'Ecuador', contact: '', email: '', phone: '', idType: 'RUC', idNumber: '' };

function ClientsPageContenido() {
  useIrAlPrimerError(); // al intentar guardar con errores, la vista va al primer campo con error
  const exito = useAvisoExito();
  // El servidor solo deja crear, editar y borrar clientes al administrador: quien no puede, no ve esos botones.
  const puedeEditar = getUser()?.role === 'ADMIN';
  const [clients, setClients] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(FORM_VACIO);
  // Cómo estaba el formulario al abrirlo: sirve para avisar si se cierra con cambios sin guardar.
  const [formInicial, setFormInicial] = useState(JSON.stringify(FORM_VACIO));
  const [confirmandoDescartar, setConfirmandoDescartar] = useState(false);
  const [idTocado, setIdTocado] = useState(false);
  const [correoTocado, setCorreoTocado] = useState(false);
  // «Este RUC ya es de …» que responde el servidor: se muestra junto al campo, no en un banner.
  const [errorIdServidor, setErrorIdServidor] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState<number | null>(null);
  // Un error al eliminar (p. ej. el cliente ya tiene embarques) se muestra sobre la lista.
  const [errorLista, setErrorLista] = useState('');

  const load = () => {
    setLoading(true);
    getClients().then(setClients).catch((err) => { console.error(err); setErrorLista('No se pudieron cargar los clientes. Recarga la página o inténtalo más tarde.'); }).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  function resetForm() {
    setErrorLista('');
    setForm(FORM_VACIO);
    setFormInicial(JSON.stringify(FORM_VACIO));
    setConfirmandoDescartar(false);
    setIdTocado(false);
    setCorreoTocado(false);
    setErrorIdServidor('');
    setEditingId(null);
    setShowForm(false);
    setError('');
  }

  // Cerrar la ventana con datos escritos pide confirmar antes de perderlos.
  const cerrarForm = () => { if (JSON.stringify(form) !== formInicial) setConfirmandoDescartar(true); else resetForm(); };

  // Un cliente del exterior (país distinto de Ecuador) puede tener cualquier identificación.
  const exterior = esPaisExterior(form.country);
  const errorIdBruto = errorIdentificacion(form.idType, form.idNumber, exterior);
  // Un número que ya estaba guardado mal solo avisa: no impide corregir otros datos del cliente.
  const inicial = JSON.parse(formInicial) as typeof FORM_VACIO;
  const idSinCambio = editingId !== null && form.idNumber === inicial.idNumber && form.idType === inicial.idType;
  const errorId = idSinCambio ? '' : errorIdBruto;
  const avisoGuardadoMal = idSinCambio ? errorIdBruto : '';
  // El servidor no deja repetir el número: se avisa al salir del campo, con la lista que ya está cargada.
  const repetido = registroConIdentificacion(clients, form.idNumber, editingId);
  // El correo se revisa al salir del campo (y al guardar): se marca en el propio campo, sin cambiar el alto del formulario.
  const errorCorreo = form.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim()) ? 'Escribe un correo válido, por ejemplo nombre@empresa.com.' : '';
  const avisoRepetido = repetido ? mensajeIdentificacionRepetida(form.idType, repetido.name).replace(/\.?$/, '.') : '';
  // Lo repetido se avisa apenas se escribe el número completo (con la lista ya cargada), sin esperar a salir del campo; el formato, al salir.
  const errorCampoId = errorIdServidor || avisoRepetido || (idTocado && errorId) || '';
  // RUC de sociedad con dígito verificador que no coincide: solo aviso ámbar, no impide guardar.
  const avisoDigito = errorId || errorCampoId ? '' : avisoDigitoVerificador(form.idType, form.idNumber, exterior);

  async function handleSubmit() {
    if (!form.name.trim()) { setError('El nombre es requerido'); return; }
    if (errorId || repetido || errorCorreo) { setIdTocado(true); setCorreoTocado(true); return; }
    setSaving(true);
    setError('');
    setErrorIdServidor('');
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
      const repetidaServidor = repetidaDelServidor(err);
      if (repetidaServidor) {
        setErrorIdServidor(repetidaServidor);
        setIdTocado(true);
        setTimeout(() => document.getElementById('cli-idnumero')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
      } else {
        setError(apiErrorMessage(err, 'No se pudo guardar el cliente. Revisa los datos e inténtalo de nuevo.'));
      }
    } finally { setSaving(false); }
  }

  function startEdit(c: any) {
    setErrorLista('');
    const datos = { name: c.name, country: c.country || '', contact: c.contact || '', email: c.email || '', phone: c.phone || '', idType: c.idType || 'RUC', idNumber: c.idNumber || '' };
    setForm(datos);
    setFormInicial(JSON.stringify(datos));
    setIdTocado(false);
    setCorreoTocado(false);
    setErrorIdServidor('');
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
      console.error(err);
      setErrorLista(apiErrorMessage(err, 'No se pudo eliminar el cliente. Si ya tiene embarques, no se puede borrar.'));
    }
  }

  const { tabla, selectorColumnas, buscador, botonExportar, limpiarBusqueda, hayBusqueda } = useTablaCacao<any>({
    clave: 'clientes',
    filas: clients,
    idFila: (c) => c.id,
    // Los recién creados salen primero.
    ordenInicial: 'registrado',
    direccionInicial: 'desc',
    principal: { key: 'nombre', filtro: { tipo: 'texto', getValue: (c) => c.name }, ancho: 220, label: 'Nombre', clase: 'tasks-table-title', orden: (c) => c.name, celda: (c) => c.name },
    columnas: [
      { key: 'identificacion', filtro: { tipo: 'texto', getValue: (c) => c.idNumber }, excel: { valor: (c) => (c.idNumber ? `${c.idType === 'CEDULA' ? 'Cédula' : c.idType === 'PASAPORTE' ? 'Pasaporte' : c.idType === 'RUC' ? 'RUC' : ''} ${c.idNumber}`.trim() : '') }, ancho: 190, label: 'RUC o cédula', orden: (c) => c.idNumber, celda: (c) => (c.idNumber ? <span><span className="cc-sub" style={{ marginLeft: 0, marginRight: 6 }}>{c.idType === 'CEDULA' ? 'Cédula' : c.idType === 'PASAPORTE' ? 'Pasaporte' : c.idType === 'RUC' ? 'RUC' : ''}</span><span className="cc-id">{c.idNumber}</span></span> : <span className="cc-vacio">—</span>) },
      { key: 'pais', filtro: { tipo: 'valores', vacio: 'Sin país', getValues: (c) => c.country }, ancho: 120, label: 'País', orden: (c) => c.country, celda: (c) => c.country || '—' },
      { key: 'email', filtro: { tipo: 'texto', getValue: (c) => c.email }, ancho: 220, label: 'Correo', orden: (c) => c.email, celda: (c) => c.email || '—' },
      { key: 'telefono', filtro: { tipo: 'texto', getValue: (c) => c.phone }, ancho: 130, label: 'Teléfono', orden: (c) => c.phone, celda: (c) => c.phone || '—' },
      // Casi nunca se llena: arranca oculta y se muestra con «Columnas».
      { key: 'contacto', ocultaPorDefecto: true, filtro: { tipo: 'texto', getValue: (c) => c.contact }, ancho: 160, label: 'Contacto', orden: (c) => c.contact, celda: (c) => c.contact || '—' },
      { key: 'registrado', ocultaPorDefecto: true, ancho: 120, label: 'Registrado', orden: (c) => c.id, celda: (c) => (c.createdAt ? formatDateEc(c.createdAt) : '—'), excel: { valor: (c) => (c.createdAt ? formatDateEc(c.createdAt) : '') } },
    ],
    acciones: puedeEditar
      ? (c) => (
          <div className="tools-actions-cell">
            <button className="btn-secondary icon-btn" onClick={() => startEdit(c)} title={`Editar a ${c.name}`} aria-label={`Editar a ${c.name}`}><Pencil size={14} /></button>
            <button className="btn-secondary icon-btn" style={{ color: '#c53030' }} onClick={() => handleDelete(c.id)} title={`Eliminar a ${c.name}`} aria-label={`Eliminar a ${c.name}`}><Trash2 size={14} /></button>
          </div>
        )
      : undefined,
  });

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Clientes"
        description="Los compradores y exportadores a los que les vendes tu cacao."
        actions={puedeEditar ? (
          <button className="auth-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => { resetForm(); setShowForm(true); }}><Plus size={15} aria-hidden /> Nuevo cliente</button>
        ) : undefined}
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
          onClose={cerrarForm}
          onSubmit={handleSubmit}
          onIrACampo={(id) => { if (id === 'cli-idnumero') setIdTocado(true); if (id === 'cli-email') setCorreoTocado(true); }}
          tamano="md"
          className="cc-modal"
          faltan={[
            ...(form.name.trim() ? [] : [{ id: 'cli-nombre', etiqueta: 'Nombre' }]),
            ...(errorId ? [{ id: 'cli-idnumero', etiqueta: 'RUC o cédula válido' }] : []),
            ...(errorIdServidor ? [{ id: 'cli-idnumero', etiqueta: 'RUC o cédula repetido', tipo: 'revisar' as const }] : []),
            ...(!errorId && repetido ? [{ id: 'cli-idnumero', etiqueta: 'RUC o cédula repetido', tipo: 'revisar' as const }] : []),
            ...(errorCorreo ? [{ id: 'cli-email', etiqueta: 'Correo no válido', tipo: 'revisar' as const }] : []),
          ]}
        >
          <Seccion titulo="Identificación">
            <Rejilla>
              <Campo etiqueta="Nombre" htmlFor="cli-nombre" obligatorio ancho={8}>
                <input id="cli-nombre" type="text" maxLength={120} autoComplete="off" placeholder="Ej.: Chocolates del Mundo S.A." value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </Campo>
              <Campo etiqueta="País" htmlFor="cli-pais" ancho={4}>
                <input id="cli-pais" type="text" maxLength={80} autoComplete="off" placeholder="Ej.: Ecuador" value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} />
              </Campo>
              <Campo etiqueta="Tipo de identificación" htmlFor="cli-idtipo" ancho={4}>
                <SelectorCacao id="cli-idtipo" sinBusqueda value={form.idType} aria-label="Tipo de identificación"
                  options={[{ value: 'RUC', label: 'RUC' }, { value: 'CEDULA', label: 'Cédula' }, { value: 'PASAPORTE', label: 'Pasaporte' }, { value: 'OTRO', label: 'Otro' }]}
                  onChange={(v) => { setErrorIdServidor(''); setForm({ ...form, idType: String(v) || 'RUC' }); }} />
              </Campo>
              <Campo etiqueta="RUC o cédula" htmlFor="cli-idnumero" ancho={8} ayuda={avisoGuardadoMal ? `${avisoGuardadoMal} Así estaba guardado: corrígelo cuando tengas el dato; mientras tanto puedes guardar lo demás.` : exterior ? 'Cliente del exterior: puede llevar cualquier identificación.' : 'Cédula: 10 dígitos; RUC: 13.'} error={errorCampoId} aviso={avisoDigito}>
                <input id="cli-idnumero" type="text" className={errorCampoId ? 'input-error' : undefined} aria-invalid={!!errorCampoId} maxLength={20} autoComplete="off" spellCheck={false} placeholder="Ej.: 1790016919001" value={form.idNumber} onChange={(e) => { setErrorIdServidor(''); setForm({ ...form, idNumber: e.target.value.replace(/\s/g, '') }); }} onBlur={() => setIdTocado(true)} />
              </Campo>
            </Rejilla>
          </Seccion>

          <Seccion titulo="Contacto">
            <Rejilla>
              <Campo etiqueta="Persona de contacto" htmlFor="cli-contacto" ancho={6}>
                <input id="cli-contacto" type="text" maxLength={120} autoComplete="off" placeholder="Ej.: María Pérez" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
              </Campo>
              <Campo etiqueta="Teléfono" htmlFor="cli-telefono" ancho={6}>
                <input id="cli-telefono" type="tel" inputMode="tel" maxLength={40} autoComplete="off" placeholder="Ej.: 0991234567" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </Campo>
              <Campo etiqueta="Correo electrónico" htmlFor="cli-email" ancho={12} ayuda="Opcional." error={correoTocado && errorCorreo}>
                <input id="cli-email" type="email" className={correoTocado && errorCorreo ? 'input-error' : undefined} aria-invalid={!!(correoTocado && errorCorreo)} onBlur={() => setCorreoTocado(true)} maxLength={160} autoComplete="off" spellCheck={false} placeholder="nombre@empresa.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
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

      {confirmandoDescartar && (
        <ConfirmDialog
          title="¿Descartar los cambios?"
          message="Escribiste datos que todavía no se guardaron. Si cierras la ventana se pierden."
          confirmLabel="Descartar"
          cancelLabel="Seguir editando"
          danger
          onConfirm={resetForm}
          onCancel={() => setConfirmandoDescartar(false)}
        />
      )}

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

// Solo con el permiso de Pagos y cobros (ver SoloConPagos).
export default function ClientsPage() {
  return <SoloConPagos><ClientsPageContenido /></SoloConPagos>;
}
