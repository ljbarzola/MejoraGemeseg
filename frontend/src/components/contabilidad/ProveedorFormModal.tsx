import { useMemo, useState } from 'react';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import AvisoCampo from '../custodias/AvisoCampo';
import { actualizarProveedor, crearProveedor, type Proveedor, type ProveedorForm, type TipoIdProveedor } from '../../services/contabilidad-gastos.service';
import { avisoCedula, avisoCorreo, avisoRuc, avisoTelefono } from '../../utils/validacionDatos';
import { TIPO_ID_PROVEEDOR_LABEL, useCatalogosGastos } from '../../utils/gastos';
import { mensajeDe } from '../../utils/facturacion';
import '../../pages/contabilidad/gastos.css';

/** Lo que el servidor bloquea (largo y forma); el dígito verificador del RUC de sociedad solo se avisa. */
function problemaId(tipo: TipoIdProveedor, id: string): string | null {
  const v = id.trim().replace(/[\s.-]/g, '');
  if (!v) return null;
  if (tipo === 'RUC') {
    if (!/^\d{13}$/.test(v)) return 'El RUC debe tener 13 números, sin letras.';
    // Lo mismo que bloquea el servidor (`problemaIdentificacionProveedor`): antes salía solo como aviso ámbar y el
    // botón dejaba guardar, pero el servidor lo rechazaba (verificación 2026-12-07).
    const provincia = Number(v.slice(0, 2));
    if (!((provincia >= 1 && provincia <= 24) || provincia === 30)) return 'Los dos primeros números (la provincia) van del 01 al 24 o son 30.';
    if (v.slice(10) === '000') return 'El RUC termina en 001 (o en otro establecimiento), nunca en 000.';
    const tercero = Number(v[2]);
    if (tercero === 7 || tercero === 8) return 'El tercer número del RUC no puede ser 7 ni 8.';
    if (tercero < 6 && avisoCedula(v.slice(0, 10))) return 'Es un RUC de persona natural: sus 10 primeros números deben ser una cédula válida.';
  }
  if (tipo === 'CEDULA') {
    if (!/^\d{10}$/.test(v)) return 'La cédula debe tener 10 números. Si es un RUC, elige «RUC».';
    const aviso = avisoCedula(v);
    if (aviso) return aviso;
  }
  if ((tipo === 'PASAPORTE' || tipo === 'EXTERIOR') && !/^[A-Za-z0-9-]{3,20}$/.test(v)) return 'De 3 a 20 letras o números, sin espacios.';
  return null;
}

/**
 * Crear o editar un proveedor (maestro propio de Contabilidad). Pide lo que exige el SRI para registrar sus comprobantes:
 * tipo de identificación, RUC o cédula validados y razón social. `inicial` permite precargarlo desde un XML.
 */
export default function ProveedorFormModal({
  proveedor, inicial, onClose, onGuardado,
}: {
  proveedor?: Proveedor | null;
  inicial?: ProveedorForm;
  onClose: () => void;
  onGuardado: (p: Proveedor) => void;
}) {
  const cat = useCatalogosGastos();
  const base = proveedor ?? inicial ?? {};
  const [tipo, setTipo] = useState<TipoIdProveedor>((base.tipoIdentificacion as TipoIdProveedor) ?? 'RUC');
  const [identificacion, setIdentificacion] = useState(base.identificacion ?? '');
  const [razonSocial, setRazonSocial] = useState(base.razonSocial ?? '');
  const [nombreComercial, setNombreComercial] = useState(base.nombreComercial ?? '');
  const [email, setEmail] = useState(base.email ?? '');
  const [telefono, setTelefono] = useState(base.telefono ?? '');
  const [direccion, setDireccion] = useState(base.direccion ?? '');
  const [diasCredito, setDiasCredito] = useState(base.diasCredito != null ? String(base.diasCredito) : '');
  const [categoria, setCategoria] = useState(base.categoriaDefecto ?? '');
  const [activo, setActivo] = useState(proveedor ? proveedor.activo : true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [intentado, setIntentado] = useState(false);

  const errorId = problemaId(tipo, identificacion);
  const avisoId = !errorId && tipo === 'RUC' ? avisoRuc(identificacion) : null;
  const diasMalos = diasCredito.trim() !== '' && !(/^\d{1,3}$/.test(diasCredito.trim()) && Number(diasCredito) <= 365);
  const correoMalo = !!avisoCorreo(email);

  const faltan = useMemo(() => {
    const f: FaltaFormulario[] = [];
    if (!identificacion.trim()) f.push({ id: 'prov-id', etiqueta: tipo === 'RUC' ? 'RUC' : 'Identificación' });
    else if (errorId) f.push({ id: 'prov-id', etiqueta: tipo === 'RUC' ? 'RUC' : 'Identificación', tipo: 'revisar' });
    if (razonSocial.trim().length < 2) f.push({ id: 'prov-razon', etiqueta: 'Razón social' });
    if (correoMalo) f.push({ id: 'prov-email', etiqueta: 'Correo', tipo: 'revisar' });
    if (diasMalos) f.push({ id: 'prov-dias', etiqueta: 'Días de crédito', tipo: 'revisar' });
    return f;
  }, [identificacion, errorId, razonSocial, correoMalo, diasMalos, tipo]);
  const marcar = (id: string) => intentado && faltan.some((f) => f.id === id);

  async function guardar() {
    setError('');
    setGuardando(true);
    const dto: ProveedorForm = {
      tipoIdentificacion: tipo, identificacion: identificacion.trim(), razonSocial: razonSocial.trim(), nombreComercial: nombreComercial.trim(),
      email: email.trim(), telefono: telefono.trim(), direccion: direccion.trim(),
      diasCredito: diasCredito.trim() === '' ? null : Number(diasCredito), categoriaDefecto: categoria, activo,
    };
    try {
      const p = proveedor ? await actualizarProveedor(proveedor.id, dto) : await crearProveedor(dto);
      onGuardado(p);
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo guardar el proveedor. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal
      title={proveedor ? 'Editar proveedor' : 'Nuevo proveedor'}
      descripcion="Quien te vende o te presta un servicio. Con su RUC se registran sus facturas y lo que se le debe."
      onClose={onClose}
      onSubmit={guardar}
      submitLabel={proveedor ? 'Guardar cambios' : 'Guardar proveedor'}
      saving={guardando}
      error={error}
      tamano="md"
      alineado
      faltan={faltan}
      onIrACampo={() => setIntentado(true)}
    >
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="prov-tipo">Tipo de identificación *</label>
          <select id="prov-tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoIdProveedor)}>
            {(Object.keys(TIPO_ID_PROVEEDOR_LABEL) as TipoIdProveedor[]).map((t) => <option key={t} value={t}>{TIPO_ID_PROVEEDOR_LABEL[t]}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label htmlFor="prov-id">{tipo === 'RUC' ? 'RUC *' : tipo === 'CEDULA' ? 'Cédula *' : 'Identificación *'}</label>
          <input id="prov-id" className={marcar('prov-id') || (errorId && identificacion) ? 'gasto-campo-error' : undefined} value={identificacion}
            onChange={(e) => setIdentificacion(e.target.value)} maxLength={20} inputMode={tipo === 'RUC' || tipo === 'CEDULA' ? 'numeric' : undefined}
            placeholder={tipo === 'RUC' ? 'Ej: 0992345678001' : tipo === 'CEDULA' ? 'Ej: 0912345678' : 'Ej: AB123456'} autoComplete="off" />
          {errorId ? <p className="gasto-ayuda gasto-ayuda--error">{errorId}</p> : <AvisoCampo aviso={avisoId} />}
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="prov-razon">Razón social *</label>
        <input id="prov-razon" className={marcar('prov-razon') ? 'gasto-campo-error' : undefined} value={razonSocial} onChange={(e) => setRazonSocial(e.target.value)}
          maxLength={300} placeholder="Ej: Combustibles del Pacífico S.A." />
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="prov-comercial">Nombre comercial</label>
          <input id="prov-comercial" value={nombreComercial} onChange={(e) => setNombreComercial(e.target.value)} maxLength={300} placeholder="Ej: Gasolinera El Faro" />
        </div>
        <div className="form-group">
          <label htmlFor="prov-cat">Categoría habitual</label>
          <select id="prov-cat" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
            <option value="">Sin categoría fija</option>
            {cat && Object.entries(cat.categorias).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <p className="gasto-ayuda">Se propone sola al registrar sus gastos.</p>
        </div>
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="prov-email">Correo</label>
          <input id="prov-email" className={correoMalo ? 'gasto-campo-error' : undefined} value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} placeholder="Ej: facturacion@proveedor.com" />
          <AvisoCampo aviso={avisoCorreo(email)} />
        </div>
        <div className="form-group">
          <label htmlFor="prov-tel">Teléfono</label>
          <input id="prov-tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} maxLength={40} placeholder="Ej: 0991234567" />
          <AvisoCampo aviso={avisoTelefono(telefono)} />
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="prov-dir">Dirección</label>
        <input id="prov-dir" value={direccion} onChange={(e) => setDireccion(e.target.value)} maxLength={500} placeholder="Ej: Av. 9 de Octubre 100, Guayaquil" />
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="prov-dias">Días de crédito</label>
          <input id="prov-dias" className={diasMalos ? 'gasto-campo-error' : undefined} value={diasCredito} onChange={(e) => setDiasCredito(e.target.value)} inputMode="numeric" placeholder="Ej: 30" />
          <p className={diasMalos ? 'gasto-ayuda gasto-ayuda--error' : 'gasto-ayuda'}>{diasMalos ? 'De 0 a 365 días.' : 'Para calcular el vencimiento de sus facturas a crédito.'}</p>
        </div>
        {proveedor && (
          <div className="form-group">
            <label htmlFor="prov-activo">Estado</label>
            <select id="prov-activo" value={activo ? '1' : '0'} onChange={(e) => setActivo(e.target.value === '1')}>
              <option value="1">Activo</option>
              <option value="0">Inactivo (no sale al registrar gastos)</option>
            </select>
          </div>
        )}
      </div>
    </FormModal>
  );
}
