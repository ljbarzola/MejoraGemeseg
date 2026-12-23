import { useState, useEffect } from 'react';
import { useIrAlPrimerError } from '../irAlPrimerError';
import '../../../components/common/select-flecha.css';
import { useNavigate } from 'react-router-dom';
import { usePerm } from '../../../contexts/PermissionsContext';
import PageHeader from '../../../components/common/PageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { getSuppliers, createSupplier, updateSupplier, deleteSupplier, importarProveedores, descargarPlantillaProveedores } from '../../../services/cacao.service';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import FormModal from '../../../components/common/FormModal';
import ErrorBanner from '../../../components/common/ErrorBanner';
import { apiErrorMessage, formatMoney, formatDateEc } from '../utils';
import { avisoDigitoVerificador, errorIdentificacion, mensajeIdentificacionRepetida, registroConIdentificacion, repetidaDelServidor } from '../identificacion';
import { Trash2, Pencil, Paperclip, Wallet, Upload, Plus } from 'lucide-react';
import { getUser } from '../../../services/auth.service';
import SupplierDocumentsModal from './SupplierDocumentsModal';
import { useTablaCacao } from '../useTablaCacao';
import ImportarCacaoModal from '../ImportarCacaoModal';
import SelectorCacao from '../SelectorCacao';
import { Seccion, Rejilla, Campo, useAvisoExito } from '../ui';

const FORM_VACIO = {
  name: '', contact: '', phone: '', paymentTerms: '', bank: '',
  idType: '', idNumber: '', email: '', address: '',
  bankAccountType: '', bankAccountNumber: '', bankAccountHolder: '', rating: '',
};

const TIPOS_ID: Record<string, string> = { CEDULA: 'Cédula', RUC: 'RUC', PASAPORTE: 'Pasaporte', OTRO: 'Otro' };
const TIPOS_CUENTA: Record<string, string> = { AHORRO: 'Ahorros', CORRIENTE: 'Corriente' };

const estrellas = (n?: number | null) => (n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '—');

export default function SuppliersPage() {
  useIrAlPrimerError(); // al intentar guardar con errores, la vista va al primer campo con error
  const exito = useAvisoExito();
  const puedeEditar = getUser()?.role === 'ADMIN';
  // Proveedor cuyos documentos se están viendo.
  const [conDocumentos, setConDocumentos] = useState<any | null>(null);
  // Los anticipos son dinero: tienen su pantalla en Pagos a proveedores y solo las ve quien tiene CACAO_PAGOS.
  const navigate = useNavigate();
  const verAnticipos = usePerm().canView('CACAO_PAGOS');
  const [importando, setImportando] = useState(false);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(FORM_VACIO);
  // Cómo estaba el formulario al abrirlo: sirve para avisar si se cierra con cambios sin guardar.
  const [formInicial, setFormInicial] = useState(JSON.stringify(FORM_VACIO));
  const [confirmandoDescartar, setConfirmandoDescartar] = useState(false);
  const [idTocado, setIdTocado] = useState(false);
  // «Este RUC ya es de …» que responde el servidor: se muestra junto al campo, no en un banner.
  const [errorIdServidor, setErrorIdServidor] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmandoEliminar, setConfirmandoEliminar] = useState<number | null>(null);
  // Un error al eliminar (p. ej. el proveedor ya tiene recepciones) se muestra sobre la lista.
  const [errorLista, setErrorLista] = useState('');

  // Si la lista no carga (p. ej. el super administrador, que no tiene empresa), se muestra el motivo
  // del servidor en lugar de «Todavía no tienes proveedores».
  const [errorCarga, setErrorCarga] = useState('');
  const load = () => {
    setLoading(true);
    getSuppliers()
      .then((data) => { setSuppliers(data); setErrorCarga(''); })
      .catch((err) => setErrorCarga(apiErrorMessage(err, 'No se pudieron cargar los proveedores. Recarga la página o inténtalo más tarde.')))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  function resetForm() {
    setErrorLista('');
    setForm(FORM_VACIO);
    setFormInicial(JSON.stringify(FORM_VACIO));
    setConfirmandoDescartar(false);
    setIdTocado(false);
    setErrorIdServidor('');
    setEditingId(null);
    setShowForm(false);
    setError('');
  }

  // Cerrar la ventana con datos escritos pide confirmar antes de perderlos.
  const cerrarForm = () => { if (JSON.stringify(form) !== formInicial) setConfirmandoDescartar(true); else resetForm(); };

  const errorIdBruto = errorIdentificacion(form.idType, form.idNumber);
  // Un número que ya estaba guardado mal solo avisa: no impide corregir otros datos del proveedor.
  const inicial = JSON.parse(formInicial) as typeof FORM_VACIO;
  const idSinCambio = editingId !== null && form.idNumber === inicial.idNumber && form.idType === inicial.idType;
  const errorId = idSinCambio ? '' : errorIdBruto;
  const avisoGuardadoMal = idSinCambio ? errorIdBruto : '';
  // El servidor no deja repetir el número: se avisa al salir del campo, con la lista que ya está cargada.
  const repetido = registroConIdentificacion(suppliers, form.idNumber, editingId);
  const avisoRepetido = repetido ? mensajeIdentificacionRepetida(form.idType, repetido.name).replace(/\.?$/, '.') : '';
  // Lo repetido se avisa apenas se escribe el número completo (con la lista ya cargada), sin esperar a salir del campo; el formato, al salir.
  const errorCampoId = errorIdServidor || avisoRepetido || (idTocado && errorId) || '';
  // RUC de sociedad con dígito verificador que no coincide: solo aviso ámbar, no impide guardar.
  const avisoDigito = errorId || errorCampoId ? '' : avisoDigitoVerificador(form.idType, form.idNumber);

  async function handleSubmit() {
    if (!form.name.trim()) { setError('El nombre es requerido'); return; }
    // El servidor valida lo mismo, pero aquí el mensaje sale claro y sin ir y volver.
    if (form.email.trim() && !/^\S+@\S+\.\S+$/.test(form.email.trim())) { setError('El correo no es válido: revisa que tenga @ y un dominio'); return; }
    if (form.idNumber.trim() && !/^[A-Za-z0-9-]+$/.test(form.idNumber.trim())) { setError('La identificación solo admite letras, números y guion, sin espacios'); return; }
    if (errorId || repetido) { setIdTocado(true); return; }
    if (verAnticipos && form.bankAccountNumber.trim() && !/^[A-Za-z0-9-]+$/.test(form.bankAccountNumber.trim())) { setError('El número de cuenta solo admite letras, números y guion, sin espacios'); return; }
    setSaving(true);
    setError('');
    setErrorIdServidor('');
    try {
      // Lo que se deja vacío se manda como «sin dato» para que también borre lo que había.
      // Sin el permiso de dinero no se mandan los datos bancarios: el proveedor conserva los que ya tenía.
      const { bank, bankAccountType, bankAccountNumber, bankAccountHolder, ...sinBanco } = form;
      const data = {
        ...sinBanco,
        ...(verAnticipos ? { bank, bankAccountType: bankAccountType || null, bankAccountNumber, bankAccountHolder } : {}),
        idType: form.idType || null,
        rating: form.rating ? Number(form.rating) : null,
      };
      if (editingId) {
        await updateSupplier(editingId, data);
        exito.mostrar(`Proveedor «${form.name.trim()}» actualizado`);
      } else {
        await createSupplier(data);
        exito.mostrar(`Proveedor «${form.name.trim()}» creado`);
      }
      resetForm();
      load();
    } catch (err: any) {
      console.error(err);
      const repetidaServidor = repetidaDelServidor(err);
      if (repetidaServidor) {
        setErrorIdServidor(repetidaServidor);
        setIdTocado(true);
        setTimeout(() => document.getElementById('prov-idnum')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
      } else {
        setError(apiErrorMessage(err, 'No se pudo guardar el proveedor. Revisa los datos e inténtalo de nuevo.'));
      }
    } finally { setSaving(false); }
  }

  function startEdit(s: any) {
    setErrorLista('');
    const datos = {
      name: s.name, contact: s.contact || '', phone: s.phone || '', paymentTerms: s.paymentTerms || '', bank: s.bank || '',
      idType: s.idType || '', idNumber: s.idNumber || '', email: s.email || '', address: s.address || '',
      bankAccountType: s.bankAccountType || '', bankAccountNumber: s.bankAccountNumber || '', bankAccountHolder: s.bankAccountHolder || '',
      rating: s.rating ? String(s.rating) : '',
    };
    setForm(datos);
    setFormInicial(JSON.stringify(datos));
    setIdTocado(false);
    setErrorIdServidor('');
    setEditingId(s.id);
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
    const nombre = suppliers.find((x) => x.id === id)?.name;
    try { await deleteSupplier(id); exito.mostrar(nombre ? `Proveedor «${nombre}» eliminado` : 'Proveedor eliminado'); load(); } catch (err: any) {
      console.error(err);
      setErrorLista(apiErrorMessage(err, 'No se pudo eliminar el proveedor. Si ya tiene recepciones, liquidaciones o anticipos, no se puede borrar.'));
    }
  }

  const { tabla, selectorColumnas, buscador, botonExportar, limpiarBusqueda, hayBusqueda } = useTablaCacao<any>({
    clave: 'proveedores',
    filas: suppliers,
    idFila: (s) => s.id,
    // Los recién creados salen primero.
    ordenInicial: 'registrado',
    direccionInicial: 'desc',
    principal: { key: 'nombre', filtro: { tipo: 'texto', getValue: (s) => s.name }, ancho: 220, label: 'Nombre', clase: 'tasks-table-title', orden: (s) => s.name, celda: (s) => s.name },
    columnas: [
      { key: 'identificacion', filtro: { tipo: 'texto', getValue: (s) => s.idNumber }, ancho: 160, label: 'Identificación', orden: (s) => s.idNumber, celda: (s) => (s.idNumber ? `${TIPOS_ID[s.idType] ? TIPOS_ID[s.idType] + ' ' : ''}${s.idNumber}` : '—') },
      { key: 'contacto', ocultaPorDefecto: true, filtro: { tipo: 'texto', getValue: (s) => s.contact }, ancho: 160, label: 'Contacto', orden: (s) => s.contact, celda: (s) => s.contact || '—' },
      { key: 'telefono', filtro: { tipo: 'texto', getValue: (s) => s.phone }, ancho: 130, label: 'Teléfono', orden: (s) => s.phone, celda: (s) => s.phone || '—' },
      { key: 'condiciones', ocultaPorDefecto: true, filtro: { tipo: 'valores', vacio: 'Sin condiciones', getValues: (s) => s.paymentTerms }, ancho: 160, label: 'Condiciones', orden: (s) => s.paymentTerms, celda: (s) => s.paymentTerms || '—' },
      // Los datos bancarios son de quien maneja dinero (CACAO_PAGOS): el servidor tampoco los manda al resto.
      ...(verAnticipos ? [{ key: 'banco', ocultaPorDefecto: true, filtro: { tipo: 'valores' as const, vacio: 'Sin banco', getValues: (s: any) => s.bank }, ancho: 160, label: 'Banco', orden: (s: any) => s.bank, celda: (s: any) => s.bank || '—' }] : []),
      { key: 'correo', filtro: { tipo: 'texto', getValue: (s) => s.email }, ancho: 190, label: 'Correo', orden: (s) => s.email, celda: (s) => s.email || '—', ocultaPorDefecto: true },
      ...(verAnticipos ? [{ key: 'cuenta', filtro: { tipo: 'texto' as const, getValue: (s: any) => s.bankAccountNumber }, ancho: 200, label: 'Cuenta bancaria', orden: (s: any) => s.bankAccountNumber, celda: (s: any) => (s.bankAccountNumber ? `${TIPOS_CUENTA[s.bankAccountType] ? TIPOS_CUENTA[s.bankAccountType] + ' ' : ''}${s.bankAccountNumber}` : '—'), ocultaPorDefecto: true }] : []),
      { key: 'calificacion', filtro: { tipo: 'valores', vacio: 'Sin calificar', getValues: (s) => (s.rating ? `${s.rating} ${s.rating === 1 ? 'estrella' : 'estrellas'}` : '') }, ancho: 130, label: 'Calificación', orden: (s) => s.rating, celda: (s) => <span title={s.rating ? `${s.rating} de 5` : 'Sin calificar'} style={{ color: '#d69e2e', letterSpacing: 1 }}>{estrellas(s.rating)}</span>, ocultaPorDefecto: true },
      ...(verAnticipos
        ? [{ key: 'anticipos', ancho: 140, label: 'Anticipos', derecha: true, orden: (s: any) => s.advanceBalance ?? 0, celda: (s: any) => (s.advanceBalance > 0 ? <span className="cc-num" title="Saldo de anticipos que aún no se descuenta en una liquidación">{formatMoney(s.advanceBalance)}</span> : <span className="cc-vacio">—</span>) }]
        : []),
      { key: 'registrado', ocultaPorDefecto: true, ancho: 120, label: 'Registrado', orden: (s) => s.id, celda: (s) => (s.createdAt ? formatDateEc(s.createdAt) : '—'), excel: { valor: (s) => (s.createdAt ? formatDateEc(s.createdAt) : '') } },
      { key: 'documentos', ancho: 120, label: 'Documentos', orden: (s) => s.documentCount ?? 0, celda: (s) => (s.documentCount ? `${s.documentCount} ${s.documentCount === 1 ? 'archivo' : 'archivos'}` : '—'), ocultaPorDefecto: true },
    ],
    acciones: (s) => (
      <div className="acciones-iconos">
        {verAnticipos && (
          <button className="btn-secondary icon-btn" onClick={() => navigate(`/cacao/anticipos?proveedor=${s.id}`)} title={s.advanceBalance > 0 ? `Ver los anticipos de ${s.name} (saldo ${formatMoney(s.advanceBalance)})` : `Ver los anticipos de ${s.name}`} aria-label={`Ver los anticipos de ${s.name}`}><Wallet size={14} aria-hidden /><span className="cc-accion-texto">Anticipos</span></button>
        )}
        <button className="btn-secondary icon-btn" onClick={() => setConDocumentos(s)} title={s.documentCount ? `Ver y adjuntar documentos de ${s.name} (${s.documentCount})` : `Adjuntar documentos de ${s.name}`} aria-label={`Documentos adjuntos de ${s.name}`}><Paperclip size={14} aria-hidden /><span className="cc-accion-texto">Documentos</span></button>
        {puedeEditar && (
          <>
            <button className="btn-secondary icon-btn" onClick={() => startEdit(s)} title={`Editar los datos de ${s.name}`} aria-label={`Editar a ${s.name}`}><Pencil size={14} aria-hidden /><span className="cc-accion-texto">Editar</span></button>
            <button className="btn-secondary icon-btn" style={{ color: '#c53030' }} onClick={() => handleDelete(s.id)} title={`Eliminar a ${s.name} (solo si no tiene movimientos)`} aria-label={`Eliminar a ${s.name}`}><Trash2 size={14} aria-hidden /><span className="cc-accion-texto">Eliminar</span></button>
          </>
        )}
      </div>
    ),
  });

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Proveedores"
        description="Las personas y empresas a las que les compras cacao."
        // El servidor solo deja crear, importar, editar y borrar al administrador: quien no puede, no ve esos botones.
        actions={puedeEditar ? (
          <>
            <button className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setImportando(true)} title="Crear muchos proveedores desde una hoja de cálculo">
              <Upload size={14} aria-hidden /> Importar
            </button>
            <button className="auth-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => { resetForm(); setShowForm(true); }}><Plus size={15} aria-hidden /> Nuevo proveedor</button>
          </>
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
          title={editingId ? 'Editar proveedor' : 'Nuevo proveedor'}
          descripcion="Quien te vende cacao. Solo el nombre es obligatorio; lo demás sirve para identificarlo y pagarle."
          submitLabel={editingId ? 'Guardar cambios' : 'Crear proveedor'}
          saving={saving}
          error={error}
          onClose={cerrarForm}
          onSubmit={handleSubmit}
          onIrACampo={(id) => { if (id === 'prov-idnum') setIdTocado(true); }}
          tamano="md"
          className="cc-modal"
          faltan={[
            ...(form.name.trim() ? [] : [{ id: 'prov-nombre', etiqueta: 'Nombre' }]),
            ...(errorId ? [{ id: 'prov-idnum', etiqueta: 'Cédula o RUC válido' }] : []),
            ...(errorIdServidor ? [{ id: 'prov-idnum', etiqueta: 'Cédula o RUC repetido', tipo: 'revisar' as const }] : []),
            ...(!errorId && repetido ? [{ id: 'prov-idnum', etiqueta: 'Cédula o RUC repetido', tipo: 'revisar' as const }] : []),
          ]}
        >
          <Seccion titulo="Identificación">
            <Rejilla>
              <Campo etiqueta="Nombre" htmlFor="prov-nombre" obligatorio ancho={12}>
                <input id="prov-nombre" type="text" maxLength={120} autoComplete="off" placeholder="Ej.: Hacienda La Esperanza" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </Campo>
              <Campo etiqueta="Tipo de identificación" htmlFor="prov-idtipo" ancho={4}>
                <SelectorCacao id="prov-idtipo" sinBusqueda value={form.idType} placeholder="Sin especificar" vacio="Sin especificar" aria-label="Tipo de identificación"
                  options={Object.entries(TIPOS_ID).map(([k, v]) => ({ value: k, label: v }))}
                  onChange={(v) => { setErrorIdServidor(''); setForm({ ...form, idType: String(v) }); }} />
              </Campo>
              <Campo etiqueta="Número de identificación" htmlFor="prov-idnum" ancho={8} ayuda={avisoGuardadoMal ? `${avisoGuardadoMal} Así estaba guardado: corrígelo cuando tengas el dato; mientras tanto puedes guardar lo demás.` : 'No se puede repetir entre proveedores. Cédula: 10 dígitos; RUC: 13.'} error={errorCampoId} aviso={avisoDigito}>
                <input id="prov-idnum" type="text" className={errorCampoId ? 'input-error' : undefined} aria-invalid={!!errorCampoId} maxLength={20} autoComplete="off" placeholder="Cédula, RUC o pasaporte" value={form.idNumber} onChange={(e) => { setErrorIdServidor(''); setForm({ ...form, idNumber: e.target.value.replace(/\s/g, '') }); }} onBlur={() => setIdTocado(true)} />
              </Campo>
            </Rejilla>
          </Seccion>

          <Seccion titulo="Contacto">
            <Rejilla>
              <Campo etiqueta="Persona de contacto" htmlFor="prov-contacto" ancho={6}>
                <input id="prov-contacto" type="text" maxLength={120} autoComplete="off" placeholder="Ej.: Juan Mora" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
              </Campo>
              <Campo etiqueta="Teléfono" htmlFor="prov-telefono" ancho={6}>
                <input id="prov-telefono" type="tel" inputMode="tel" maxLength={40} autoComplete="off" placeholder="Ej.: 0987654321" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </Campo>
              <Campo etiqueta="Correo" htmlFor="prov-correo" ancho={6}>
                <input id="prov-correo" type="email" maxLength={120} autoComplete="off" placeholder="nombre@correo.com" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </Campo>
              <Campo etiqueta="Dirección" htmlFor="prov-direccion" ancho={6}>
                <input id="prov-direccion" type="text" maxLength={200} autoComplete="off" placeholder="Finca, recinto o ciudad" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </Campo>
            </Rejilla>
          </Seccion>

          <Seccion titulo="Cómo se le paga">
            <Rejilla>
              <Campo etiqueta="Condiciones de pago" htmlFor="prov-condiciones" ancho={verAnticipos ? 4 : 6}>
                <input id="prov-condiciones" type="text" maxLength={120} autoComplete="off" placeholder="Ej.: 30 días" value={form.paymentTerms} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} />
              </Campo>
              {/* Los datos bancarios son de quien maneja dinero (CACAO_PAGOS). */}
              {verAnticipos && (
                <>
                <Campo etiqueta="Banco" htmlFor="prov-banco" ancho={4}>
                  <input id="prov-banco" type="text" maxLength={120} autoComplete="off" placeholder="Ej.: Banco del Austro" value={form.bank} onChange={(e) => setForm({ ...form, bank: e.target.value })} />
                </Campo>
                <Campo etiqueta="Tipo de cuenta" htmlFor="prov-ctatipo" ancho={4}>
                  <SelectorCacao id="prov-ctatipo" sinBusqueda value={form.bankAccountType} placeholder="Sin especificar" vacio="Sin especificar" aria-label="Tipo de cuenta"
                    options={Object.entries(TIPOS_CUENTA).map(([k, v]) => ({ value: k, label: v }))}
                    onChange={(v) => setForm({ ...form, bankAccountType: String(v) })} />
                </Campo>
                <Campo etiqueta="Número de cuenta" htmlFor="prov-ctanum" ancho={5}>
                  <input id="prov-ctanum" type="text" inputMode="numeric" maxLength={30} autoComplete="off" value={form.bankAccountNumber} onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })} />
                </Campo>
                <Campo etiqueta="Titular de la cuenta" htmlFor="prov-titular" ancho={7}>
                  <input id="prov-titular" type="text" maxLength={120} autoComplete="off" placeholder="A nombre de quién está la cuenta" value={form.bankAccountHolder} onChange={(e) => setForm({ ...form, bankAccountHolder: e.target.value })} />
                </Campo>
                </>
              )}
            </Rejilla>
          </Seccion>

          <Seccion titulo="Calificación">
            <Rejilla>
              <Campo etiqueta="Qué tan bueno es como proveedor" htmlFor="prov-calif" ancho={6}>
                <SelectorCacao id="prov-calif" sinBusqueda value={form.rating} placeholder="Sin calificar" vacio="Sin calificar" aria-label="Calificación del proveedor"
                  options={[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: `${estrellas(n)} (${n} de 5)` }))}
                  onChange={(v) => setForm({ ...form, rating: String(v) })} />
              </Campo>
            </Rejilla>
            {editingId && (
              <p className="cc-ayuda" style={{ marginTop: 10 }}>
                Los documentos del proveedor (cédula, RUC, certificados) se adjuntan con el clip <Paperclip size={12} style={{ verticalAlign: '-2px' }} aria-hidden /> de su fila.
              </p>
            )}
          </Seccion>
        </FormModal>
      )}

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando proveedores...</div>
        ) : errorCarga ? (
          <ErrorBanner mensaje={errorCarga} />
        ) : suppliers.length === 0 ? (
          <div className="empty-state">Todavía no tienes proveedores. Crea el primero con «Nuevo proveedor» para poder registrar sus entregas.</div>
        ) : (
          tabla
        )}
      </div>

      {importando && (
        <ImportarCacaoModal
          titulo="Importar proveedores"
          descripcion="Descarga la plantilla, llena un proveedor por fila (solo el nombre es obligatorio) y súbela. Antes de guardar verás qué filas entran, cuáles tienen error y cuáles ya existen (por identificación); no se crea nada hasta que confirmes."
          clave="importar-proveedores"
          etiquetaReferencia="Nombre"
          etiquetaDetalle="Identificación"
          plural="proveedores"
          nombrePlantilla="plantilla-proveedores.xlsx"
          descargarPlantilla={descargarPlantillaProveedores}
          importar={importarProveedores}
          onClose={() => setImportando(false)}
          onDone={load}
        />
      )}

      {conDocumentos && (
        <SupplierDocumentsModal
          supplierId={conDocumentos.id}
          supplierName={conDocumentos.name}
          puedeEditar={puedeEditar}
          onClose={() => setConDocumentos(null)}
          onChange={load}
        />
      )}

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
          title="Eliminar proveedor"
          message={`¿Eliminar a «${suppliers.find((x) => x.id === confirmandoEliminar)?.name ?? 'este proveedor'}»? Solo se puede si no tiene recepciones, liquidaciones ni anticipos.`}
          confirmLabel="Sí, eliminar"
          danger
          onConfirm={confirmarEliminar}
          onCancel={() => setConfirmandoEliminar(null)}
        />
      )}
    </div>
  );
}
