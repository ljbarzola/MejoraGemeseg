import { useEffect, useMemo, useRef, useState } from 'react';
import SelectPropio from './SelectPropio';
import { Plus, Trash2 } from 'lucide-react';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import './factura-form.css';
import '../../pages/contabilidad/gastos.css';
import { avisoCorreo } from '../../utils/validacionDatos';
import { problemaIdentificacion } from '../../utils/problemaIdentificacion';
import DateInput from '../common/DateInput';
import { dinero } from '../ventas/dashboard/DashboardBits';
import {
  actualizarFactura, buscarClientesContab, crearFactura, getClienteContab,
  type ClienteBusqueda, type DescuentoTipo, type FacturaDetalle, type FacturaForm, type FacturaTipoId, type PorFacturar,
} from '../../services/contabilidad.service';
import { TIPO_ID_LABEL, calcularTotales, hoyIso, mensajeDe } from '../../utils/facturacion';
import CampoEmpresa from './CampoEmpresa';
import OrdenCpSelector from './OrdenCpSelector';

interface LineaEditable { codigo: string; descripcion: string; cantidad: string; precioUnitario: string; ivaPct: number }
/** Número escrito a mano: acepta coma o punto decimal. Vacío o texto = NaN. */
const num = (t: string) => (t.trim() === '' ? NaN : Number(t.replace(',', '.')));
/** Solo se escriben números (y el signo menos, para poder avisar que no se admite). */
const soloNumero = (t: string) => /^-?[0-9]*[.,]?[0-9]*$/.test(t);
const LINEA_VACIA = (): LineaEditable => ({ codigo: '', descripcion: '', cantidad: '1', precioUnitario: '', ivaPct: 15 });

/** Tipo de identificación de un cliente de Ventas: el guardado, o el que sale de la longitud de su RUC / cédula. */
function tipoDeCliente(c: ClienteBusqueda): FacturaTipoId {
  const t = c.tipoIdentificacion as FacturaTipoId | null | undefined;
  if (t && t in TIPO_ID_LABEL) return t;
  const id = (c.ruc || '').replace(/\D/g, '');
  return id.length === 13 ? 'RUC' : 'CEDULA';
}

/**
 * Crear o editar una factura en BORRADOR. El cliente se elige de Ventas (rellena los datos fiscales, que siguen
 * siendo editables) o se escribe a mano. Los totales de abajo se calculan con la misma regla que el servidor
 * (descuento antes del IVA); el servidor los recalcula al guardar y manda.
 */
export default function FacturaFormModal({
  editar, desdeOportunidad, desdeOrden, onClose, onGuardado,
}: {
  editar?: FacturaDetalle | null;
  /** Mes sin factura de una orden pública: parte de la entidad, la orden, el mes y su valor (sin IVA). Todo se puede cambiar. */
  desdeOrden?: { contratoId: number; numero: string; entidad: string; mes: string; etiquetaMes: string; valor: number } | null;
  /** Oportunidad ganada sin cotización: la factura parte de su cliente y su nombre, y queda enlazada a ella. */
  desdeOportunidad?: PorFacturar | null;
  onClose: () => void;
  onGuardado: (d: FacturaDetalle) => void;
}) {
  const [coincidencias, setCoincidencias] = useState<ClienteBusqueda[]>([]);
  const [errorBusqueda, setErrorBusqueda] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [listaAbierta, setListaAbierta] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  // Empresa que factura (obligatoria): la del borrador, la propuesta por la cotización o, si no, la que sugiere CampoEmpresa.
  const [emisorId, setEmisorId] = useState<number | null>(editar?.emisorId ?? desdeOportunidad?.emisorSugeridoId ?? null);
  const [salesClientId, setSalesClientId] = useState<number | null>(editar?.salesClientId ?? desdeOportunidad?.salesClientId ?? null);
  const [tipoId, setTipoId] = useState<FacturaTipoId>(editar?.clienteTipoId ?? 'RUC');
  const [identificacion, setIdentificacion] = useState(editar?.clienteIdentificacion ?? '');
  const [nombre, setNombre] = useState(editar?.clienteNombre ?? desdeOportunidad?.clienteNombre ?? desdeOrden?.entidad ?? '');
  const [direccion, setDireccion] = useState(editar?.clienteDireccion ?? '');
  const [email, setEmail] = useState(editar?.clienteEmail ?? '');
  const [telefono, setTelefono] = useState(editar?.clienteTelefono ?? '');
  const [fechaEmision, setFechaEmision] = useState(editar?.fechaEmision?.slice(0, 10) ?? hoyIso());
  const [fechaVencimiento, setFechaVencimiento] = useState(editar?.fechaVencimiento?.slice(0, 10) ?? '');
  const [observaciones, setObservaciones] = useState(editar?.observaciones ?? '');
  const [descTipo, setDescTipo] = useState<DescuentoTipo>(editar?.descuentoTipo ?? 'none');
  const [descValor, setDescValor] = useState(String(editar?.descuentoValor ?? 0));
  const [lineas, setLineas] = useState<LineaEditable[]>(() =>
    editar?.lineas?.length
      ? editar.lineas.map((l) => ({ codigo: l.codigo ?? '', descripcion: l.descripcion, cantidad: String(l.cantidad), precioUnitario: String(l.precioUnitario), ivaPct: l.ivaPct }))
      : [desdeOrden
        ? { ...LINEA_VACIA(), descripcion: `Servicio de seguridad, ${desdeOrden.etiquetaMes} · orden ${desdeOrden.numero}`, precioUnitario: desdeOrden.valor > 0 ? String(desdeOrden.valor) : '' }
        : { ...LINEA_VACIA(), descripcion: desdeOportunidad?.nombre ?? '' }],
  );
  const [cpContratoId, setCpContratoId] = useState<number | null>(editar?.cpContratoId ?? desdeOrden?.contratoId ?? null);
  const [cpMes, setCpMes] = useState<string | null>(editar?.cpMes ?? desdeOrden?.mes ?? null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  // Desde una oportunidad: se rellenan los datos fiscales del cliente del Directorio (con el permiso de Contabilidad).
  useEffect(() => {
    if (!desdeOportunidad?.salesClientId) return;
    getClienteContab(desdeOportunidad.salesClientId).then(elegirCliente).catch(() => setErrorBusqueda(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Desde una orden pública: si el Directorio tiene un cliente con el mismo nombre que la entidad, se rellenan su RUC y demás datos.
  useEffect(() => {
    if (!desdeOrden) return;
    const igual = (s?: string | null) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
    buscarClientesContab(desdeOrden.entidad)
      .then((cs) => { const c = cs.find((x) => igual(x.name) === igual(desdeOrden.entidad) || igual(x.razonSocial) === igual(desdeOrden.entidad)); if (c) elegirCliente(c); })
      .catch(() => setErrorBusqueda(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Buscador de clientes (M8): lo resuelve el servidor con el permiso de Contabilidad, sin traer todo el Directorio.
  useEffect(() => {
    if (!listaAbierta) return;
    let vigente = true;
    const t = setTimeout(() => {
      buscarClientesContab(busqueda.trim())
        .then((cs) => { if (vigente) { setCoincidencias(cs.slice(0, 8)); setErrorBusqueda(false); } })
        .catch(() => { if (vigente) { setCoincidencias([]); setErrorBusqueda(true); } });
    }, 250);
    return () => { vigente = false; clearTimeout(t); };
  }, [busqueda, listaAbierta]);
  // Cerrar la lista de clientes al hacer clic fuera.
  useEffect(() => {
    const fuera = (e: MouseEvent) => { if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) setListaAbierta(false); };
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
  }, []);

  function elegirCliente(c: ClienteBusqueda) {
    setSalesClientId(c.id);
    setTipoId(tipoDeCliente(c));
    setIdentificacion(c.ruc || '');
    setNombre(c.razonSocial || c.name);
    setDireccion(c.address || '');
    setEmail(c.emailFacturacion || c.email || '');
    setTelefono(c.phone || '');
    setBusqueda(c.name);
    setListaAbierta(false);
  }

  const calc = useMemo(
    () => calcularTotales(
      lineas.map((l) => ({ cantidad: num(l.cantidad) || 0, precioUnitario: num(l.precioUnitario) || 0, ivaPct: l.ivaPct })),
      descTipo, (num(descValor) || 0),
    ),
    [lineas, descTipo, descValor],
  );

  const cambiarLinea = (i: number, parche: Partial<LineaEditable>) => setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, ...parche } : l)));

  // Como en el formulario de Proveedor: cada campo avisa al salir de él (`tocado`) y, al intentar guardar, todos a la vez.
  const [tocado, setTocado] = useState<Set<string>>(new Set());
  const [intentado, setIntentado] = useState(false);
  const tocar = (id: string) => setTocado((t) => (t.has(id) ? t : new Set(t).add(id)));
  const ver = (id: string) => intentado || tocado.has(id);

  const errorId = tipoId === 'CONSUMIDOR_FINAL' ? null : problemaIdentificacion(tipoId, identificacion);
  const errorCorreo = avisoCorreo(email);
  const sinFechaVence = !!fechaVencimiento && !!fechaEmision && fechaVencimiento < fechaEmision;
  const descMalo = (descTipo === 'percent' && ((num(descValor) || 0) < 0 || (num(descValor) || 0) > 100)) || (descTipo === 'fixed' && ((num(descValor) || 0) < 0 || (num(descValor) || 0) > calc.bruto));
  // Las líneas que la persona de verdad llenó (una fila en blanco no cuenta).
  const idxUtiles = lineas.map((l, i) => (l.descripcion.trim() || l.precioUnitario.trim() ? i : -1)).filter((i) => i >= 0);
  const errorLinea = (i: number) => {
    const l = lineas[i];
    const cant = num(l.cantidad); const precio = num(l.precioUnitario);
    return {
      desc: l.descripcion.trim() ? null : 'Escribe qué se factura en esta línea.',
      cant: Number.isFinite(cant) && cant > 0 ? null : 'La cantidad debe ser mayor que cero.',
      precio: l.precioUnitario.trim() === '' ? 'Indica el precio unitario.' : !Number.isFinite(precio) ? 'Escribe el precio con números.' : precio < 0 ? 'El precio no puede ser negativo: escribe 0 o más.' : null,
    };
  };

  const faltan = useMemo(() => {
    const f: FaltaFormulario[] = [];
    if (!emisorId) f.push({ id: 'fac-empresa', etiqueta: 'Empresa' });
    if (nombre.trim().length < 2) f.push({ id: 'fac-nombre', etiqueta: 'Razón social' });
    if (tipoId !== 'CONSUMIDOR_FINAL') {
      if (!identificacion.trim()) f.push({ id: 'fac-id', etiqueta: 'Identificación' });
      else if (errorId) f.push({ id: 'fac-id', etiqueta: tipoId === 'RUC' ? 'RUC' : 'Identificación', tipo: 'revisar' });
    }
    if (errorCorreo) f.push({ id: 'fac-email', etiqueta: 'Correo', tipo: 'revisar' });
    if (!fechaEmision) f.push({ id: 'fac-emision', etiqueta: 'Fecha de emisión' });
    if (sinFechaVence) f.push({ id: 'fac-vence', etiqueta: 'Vencimiento', tipo: 'revisar' });
    if (idxUtiles.length === 0) f.push({ id: 'fac-l0-desc', etiqueta: 'Detalle' });
    for (const i of idxUtiles) {
      const e = errorLinea(i);
      if (e.desc) f.push({ id: `fac-l${i}-desc`, etiqueta: `Línea ${i + 1}: descripción` });
      if (e.cant) f.push({ id: `fac-l${i}-cant`, etiqueta: `Línea ${i + 1}: cantidad`, tipo: 'revisar' });
      if (e.precio) f.push({ id: `fac-l${i}-precio`, etiqueta: `Línea ${i + 1}: precio`, tipo: lineas[i].precioUnitario.trim() === '' ? 'falta' : 'revisar' });
    }
    if (descMalo) f.push({ id: 'fac-descuento', etiqueta: 'Descuento', tipo: 'revisar' });
    if (idxUtiles.length > 0 && !descMalo && !f.some((x) => x.id.startsWith('fac-l')) && !(calc.total > 0)) f.push({ id: 'fac-l0-precio', etiqueta: 'Total mayor a $0', tipo: 'revisar' });
    return f;
  }, [emisorId, nombre, tipoId, identificacion, errorId, errorCorreo, fechaEmision, sinFechaVence, lineas, idxUtiles.length, descMalo, calc.total]); // eslint-disable-line react-hooks/exhaustive-deps

  async function guardar() {
    setError('');
    if (faltan.length > 0 || !emisorId) { setIntentado(true); return; }
    const utiles = idxUtiles.map((i) => lineas[i]);
    if (cpContratoId != null && !cpMes) { setError('Elige el mes que cubre la orden de Contratación Pública, o quita la orden.'); return; }
    const body: FacturaForm = {
      cpContratoId: cpContratoId != null ? cpContratoId : (editar ? null : undefined),
      cpMes: cpContratoId != null ? cpMes : (editar ? null : undefined),
      emisorId,
      salesClientId,
      opportunityId: desdeOportunidad?.opportunityId ?? null,
      clienteTipoId: tipoId,
      clienteIdentificacion: identificacion.trim(),
      clienteNombre: nombre.trim(),
      clienteDireccion: direccion.trim() || undefined,
      clienteEmail: email.trim() || undefined,
      clienteTelefono: telefono.trim() || undefined,
      fechaEmision,
      fechaVencimiento: fechaVencimiento || null,
      observaciones: observaciones.trim() || undefined,
      descuentoTipo: descTipo,
      descuentoValor: descTipo === 'none' ? 0 : (num(descValor) || 0) || 0,
      lineas: utiles.map((l) => ({
        codigo: l.codigo.trim() || undefined, descripcion: l.descripcion.trim(),
        cantidad: num(l.cantidad), precioUnitario: num(l.precioUnitario), ivaPct: l.ivaPct,
      })),
    };
    setGuardando(true);
    try {
      const d = editar ? await actualizarFactura(editar.id, body) : await crearFactura(body);
      onGuardado(d);
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo guardar la factura. Revisa los datos e inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal avisarAlDescartar
      title={editar ? `Editar borrador${editar.numero ? ` ${editar.numero}` : ''}` : 'Nueva factura'}
      descripcion={desdeOportunidad
        ? `Oportunidad sin cotización: escribe las líneas y el precio${desdeOportunidad.monto > 0 ? ` (monto registrado en Ventas: ${dinero(desdeOportunidad.monto)})` : ''}. Se guarda como borrador.`
        : 'Se guarda como borrador: no tiene número ni cuenta en las cifras hasta que la emitas.'}
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Guardar borrador"
      saving={guardando}
      error={error}
      tamano="lg"
      alineado
      faltan={faltan}
      onIrACampo={() => setIntentado(true)}
    >
      <div id="fac-empresa">
        <CampoEmpresa
          valor={emisorId} onChange={setEmisorId} etiqueta="Empresa que factura"
          ayuda={editar ? 'Se puede cambiar mientras sea borrador; al emitirla queda fija y toma el número de esa empresa.' : 'Cada empresa tiene su RUC y su propia numeración. Se propone según el filtro de arriba o la línea de servicio.'}
        />
      </div>

      <div className="form-group" ref={pickerRef} style={{ position: 'relative' }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setListaAbierta(false); }}>
        <label htmlFor="fac-buscar">Buscar cliente del Directorio (opcional)</label>
        <input
          id="fac-buscar"
          value={busqueda}
          onChange={(e) => { setBusqueda(e.target.value); setListaAbierta(true); }}
          onClick={() => setListaAbierta(true)}
          placeholder="Escribe el nombre o el RUC para rellenar los datos del cliente..."
          autoComplete="off"
        />
        {listaAbierta && coincidencias.length > 0 && (
          <div role="listbox" onMouseDown={(e) => e.preventDefault()} style={{ position: 'absolute', zIndex: 5, left: 0, right: 0, top: '100%', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, boxShadow: '0 6px 18px rgba(0,0,0,0.08)', maxHeight: 230, overflowY: 'auto' }}>
            {coincidencias.map((c) => (
              <button
                key={c.id} type="button" role="option" aria-selected={c.id === salesClientId}
                onClick={() => elegirCliente(c)}
                style={{ display: 'flex', justifyContent: 'space-between', gap: 10, width: '100%', textAlign: 'left', padding: '8px 12px', background: 'none', border: 0, borderBottom: '1px solid #f1f5f9', cursor: 'pointer', fontSize: 13 }}
              >
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.name}</span>
                <span style={{ color: '#718096', fontFamily: 'monospace' }}>{c.ruc || 'sin RUC'}</span>
              </button>
            ))}
          </div>
        )}
        {errorBusqueda && <small style={{ color: '#b7791f' }}>No se pudo buscar en el Directorio. Puedes escribir los datos del cliente a mano.</small>}
        {salesClientId && <small style={{ color: '#718096' }}>Ligada al cliente del Directorio; los datos de abajo se pueden corregir solo para esta factura.</small>}
      </div>

      <div className="form-row fac-fila">
        <div className="form-group">
          <label htmlFor="fac-tipo">Tipo de identificación *</label>
          <SelectPropio id="fac-tipo" value={tipoId} onChange={(e) => setTipoId(e.target.value as FacturaTipoId)}>
            {(Object.keys(TIPO_ID_LABEL) as FacturaTipoId[]).map((t) => <option key={t} value={t}>{TIPO_ID_LABEL[t]}</option>)}
          </SelectPropio>
        </div>
        <div className="form-group">
          <label htmlFor="fac-id">{tipoId === 'RUC' ? 'RUC *' : tipoId === 'CEDULA' ? 'Cédula *' : tipoId === 'CONSUMIDOR_FINAL' ? 'Identificación' : 'Identificación *'}</label>
          <input id="fac-id" className={ver('fac-id') && (errorId || (!identificacion.trim() && tipoId !== 'CONSUMIDOR_FINAL')) ? 'gasto-campo-error' : undefined}
            value={identificacion} onChange={(e) => setIdentificacion(e.target.value)} onBlur={() => tocar('fac-id')} maxLength={20}
            inputMode={tipoId === 'RUC' || tipoId === 'CEDULA' ? 'numeric' : undefined} autoComplete="off"
            placeholder={tipoId === 'RUC' ? 'Ej: 0992345678001' : tipoId === 'CEDULA' ? 'Ej: 0912345678' : ''} />
          {ver('fac-id') && errorId && <p className="gasto-ayuda gasto-ayuda--error">{errorId}</p>}
          {ver('fac-id') && !errorId && !identificacion.trim() && tipoId !== 'CONSUMIDOR_FINAL' && <p className="gasto-ayuda gasto-ayuda--error">Escribe la identificación del cliente.</p>}
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="fac-nombre">Razón social / nombre *</label>
        <input id="fac-nombre" className={ver('fac-nombre') && nombre.trim().length < 2 ? 'gasto-campo-error' : undefined} value={nombre}
          onChange={(e) => setNombre(e.target.value)} onBlur={() => tocar('fac-nombre')} maxLength={200} />
        {ver('fac-nombre') && nombre.trim().length < 2 && <p className="gasto-ayuda gasto-ayuda--error">Escribe el nombre o la razón social del cliente.</p>}
      </div>
      <div className="form-row fac-fila">
        <div className="form-group">
          <label htmlFor="fac-dir">Dirección</label>
          <input id="fac-dir" value={direccion} onChange={(e) => setDireccion(e.target.value)} maxLength={250} />
        </div>
        <div className="form-group">
          <label htmlFor="fac-email">Correo</label>
          <input id="fac-email" type="text" inputMode="email" className={ver('fac-email') && errorCorreo ? 'gasto-campo-error' : undefined} value={email}
            onChange={(e) => setEmail(e.target.value)} onBlur={() => tocar('fac-email')} maxLength={200} placeholder="Ej: facturacion@cliente.com" autoComplete="off" />
          {ver('fac-email') && errorCorreo && <p className="gasto-ayuda gasto-ayuda--error">{errorCorreo}</p>}
        </div>
        <div className="form-group">
          <label htmlFor="fac-tel">Teléfono</label>
          <input id="fac-tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} maxLength={40} />
        </div>
      </div>
      <div className="form-row fac-fila">
        <div className="form-group">
          <label htmlFor="fac-emision">Fecha de emisión *</label>
          <DateInput id="fac-emision" value={fechaEmision} onChange={setFechaEmision} required />
        </div>
        <div className="form-group">
          <label htmlFor="fac-vence">Vence (opcional)</label>
          <DateInput id="fac-vence" value={fechaVencimiento} onChange={setFechaVencimiento} min={fechaEmision} />
          {sinFechaVence && <p className="gasto-ayuda gasto-ayuda--error">El vencimiento no puede ser anterior a la emisión.</p>}
        </div>
      </div>

      <OrdenCpSelector facturaId={editar?.id ?? null} salesClientId={salesClientId} identificacion={identificacion} nombre={nombre}
        contratoId={cpContratoId} mes={cpMes} onChange={(c, m) => { setCpContratoId(c); setCpMes(m); }} />

      <div>
        <label style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 6 }}>Detalle</label>
        <div className="fl-lista">
          {lineas.map((l, i) => {
            const e = errorLinea(i);
            const tocada = (campo: string) => ver(`fac-l${i}-${campo}`);
            const enUso = !!(l.descripcion.trim() || l.precioUnitario.trim());
            return (
              <div className="fl-linea" key={i}>
                <div className="fl-linea-cab">
                  <span className="fl-linea-n">Línea {i + 1}</span>
                  <button type="button" className="btn-secondary icon-btn" onClick={() => setLineas((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [LINEA_VACIA()]))} aria-label={`Quitar la línea ${i + 1}`} title="Quitar línea">
                    <Trash2 size={15} />
                  </button>
                </div>
                <div className="fl-fila1">
                  <div className="form-group">
                    <label htmlFor={`fac-l${i}-cod`}>Código</label>
                    <input id={`fac-l${i}-cod`} value={l.codigo} onChange={(ev) => cambiarLinea(i, { codigo: ev.target.value })} maxLength={30} placeholder="Opcional" />
                  </div>
                  <div className="form-group">
                    <label htmlFor={`fac-l${i}-desc`}>Descripción *</label>
                    <input id={`fac-l${i}-desc`} className={enUso && tocada('desc') && e.desc ? 'gasto-campo-error' : undefined} value={l.descripcion}
                      onChange={(ev) => cambiarLinea(i, { descripcion: ev.target.value })} onBlur={() => tocar(`fac-l${i}-desc`)} maxLength={300} placeholder="Ej: Custodia de carga, mes de diciembre" />
                    {enUso && tocada('desc') && e.desc && <p className="gasto-ayuda gasto-ayuda--error">{e.desc}</p>}
                  </div>
                </div>
                <div className="fl-fila2">
                  <div className="form-group">
                    <label htmlFor={`fac-l${i}-cant`}>Cantidad *</label>
                    <input id={`fac-l${i}-cant`} className={`fl-num${enUso && tocada('cant') && e.cant ? ' gasto-campo-error' : ''}`} inputMode="decimal" value={l.cantidad} autoComplete="off"
                      onChange={(ev) => { if (soloNumero(ev.target.value)) cambiarLinea(i, { cantidad: ev.target.value }); }} onBlur={() => tocar(`fac-l${i}-cant`)} />
                    {enUso && tocada('cant') && e.cant && <p className="gasto-ayuda gasto-ayuda--error">{e.cant}</p>}
                  </div>
                  <div className="form-group">
                    <label htmlFor={`fac-l${i}-precio`}>Precio unitario *</label>
                    <input id={`fac-l${i}-precio`} className={`fl-num${enUso && tocada('precio') && e.precio ? ' gasto-campo-error' : ''}`} inputMode="decimal" value={l.precioUnitario} placeholder="0.00" autoComplete="off"
                      onChange={(ev) => { if (soloNumero(ev.target.value)) cambiarLinea(i, { precioUnitario: ev.target.value }); }} onBlur={() => tocar(`fac-l${i}-precio`)} />
                    {enUso && tocada('precio') && e.precio && <p className="gasto-ayuda gasto-ayuda--error">{e.precio}</p>}
                  </div>
                  <div className="form-group">
                    <label htmlFor={`fac-l${i}-iva`}>IVA</label>
                    <SelectPropio id={`fac-l${i}-iva`} value={l.ivaPct} onChange={(ev) => cambiarLinea(i, { ivaPct: Number(ev.target.value) })}>
                      <option value={15}>15%</option>
                      <option value={0}>0%</option>
                    </SelectPropio>
                  </div>
                  <div className="fl-total-linea">
                    <span>Total línea</span>
                    <span className={`fl-total-v${calc.totales[i] < 0 ? ' fl-total-v--neg' : ''}`}>{dinero(calc.totales[i])}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <button type="button" className="btn-secondary" style={{ marginTop: 10, display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setLineas((ls) => [...ls, LINEA_VACIA()])}>
          <Plus size={15} /> Agregar línea
        </button>
      </div>

      <div className="form-row" style={{ alignItems: 'flex-start' }}>
        <div className="form-group fl-obs" style={{ flex: 2 }}>
          <label>Observaciones</label>
          <textarea className="form-textarea" style={{ width: "100%", boxSizing: "border-box" }} rows={4} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} maxLength={600} />
        </div>
        <div className="fl-resumen">
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Subtotal</span><strong style={{ fontFamily: 'monospace' }}>{dinero(calc.bruto)}</strong></div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span style={{ flex: 1 }}>Descuento</span>
            <SelectPropio id="fac-descuento" value={descTipo} onChange={(e) => setDescTipo(e.target.value as DescuentoTipo)} aria-label="Tipo de descuento" style={{ width: 130 }}>
              <option value="none">Ninguno</option>
              <option value="percent">%</option>
              <option value="fixed">Valor $</option>
            </SelectPropio>
            {descTipo !== 'none' && (
              <input inputMode="decimal" className={descMalo ? 'gasto-campo-error' : undefined} value={descValor} onChange={(e) => { if (soloNumero(e.target.value)) setDescValor(e.target.value); }} aria-label="Valor del descuento" style={{ width: 100, textAlign: 'right' }} />
            )}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: calc.descuento > 0 ? '#c53030' : undefined }}><span>Descuento aplicado</span><span style={{ fontFamily: 'monospace' }}>{calc.descuento > 0 ? `−${dinero(calc.descuento)}` : dinero(0)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Base imponible</span><span style={{ fontFamily: 'monospace' }}>{dinero(calc.base)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>IVA</span><span style={{ fontFamily: 'monospace' }}>{dinero(calc.iva)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #e2e8f0', paddingTop: 6, fontSize: 15 }}><strong>Total</strong><strong style={{ fontFamily: 'monospace' }}>{dinero(calc.total)}</strong></div>
        </div>
      </div>
    </FormModal>
  );
}
