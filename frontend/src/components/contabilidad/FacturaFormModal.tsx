import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import FormModal from '../common/FormModal';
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
// Campos de la tabla «Detalle»: compactos (como en la nota de crédito) para que el valor se vea completo; los números van a la derecha.
const CAMPO_LINEA: CSSProperties = { width: '100%', boxSizing: 'border-box', minWidth: 0, padding: '5px 8px', fontSize: 13 };
const CAMPO_NUM: CSSProperties = { ...CAMPO_LINEA, textAlign: 'right' };
const LINEA_VACIA = (): LineaEditable => ({ codigo: '', descripcion: '', cantidad: '1', precioUnitario: '', ivaPct: 15 });

/** «RUC» o «Cédula» según el tipo guardado o la longitud de la identificación (para mostrarla junto al nombre). */
const etiquetaIdentificacion = (c: { ruc: string | null; tipoIdentificacion: string | null }) => {
  const t = (c.tipoIdentificacion ?? '').toUpperCase();
  if (t === 'PASAPORTE') return 'Pasaporte';
  if (t === 'CEDULA') return 'Cédula';
  if (t === 'RUC') return 'RUC';
  return (c.ruc ?? '').replace(/\D/g, '').length === 13 ? 'RUC' : 'Cédula';
};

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
  editar, desdeOportunidad, onClose, onGuardado,
}: {
  editar?: FacturaDetalle | null;
  /** Oportunidad ganada sin cotización: la factura parte de su cliente y su nombre, y queda enlazada a ella. */
  desdeOportunidad?: PorFacturar | null;
  onClose: () => void;
  onGuardado: (d: FacturaDetalle) => void;
}) {
  const [coincidencias, setCoincidencias] = useState<ClienteBusqueda[]>([]);
  const [errorBusqueda, setErrorBusqueda] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [listaAbierta, setListaAbierta] = useState(false);
  /** Texto con el que se obtuvo la última respuesta del buscador (para avisar «no está entre los clientes» solo cuando ya respondió). */
  const [buscadoCon, setBuscadoCon] = useState<string | null>(null);
  /** Cliente elegido sin RUC ni cédula: se avisa y se lleva al campo para completarlo antes de guardar. */
  const [faltaIdentificacion, setFaltaIdentificacion] = useState(false);
  const identificacionRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  // Empresa que factura (obligatoria): la del borrador, la propuesta por la cotización o, si no, la que sugiere CampoEmpresa.
  const [emisorId, setEmisorId] = useState<number | null>(editar?.emisorId ?? desdeOportunidad?.emisorSugeridoId ?? null);
  const [salesClientId, setSalesClientId] = useState<number | null>(editar?.salesClientId ?? desdeOportunidad?.salesClientId ?? null);
  const [tipoId, setTipoId] = useState<FacturaTipoId>(editar?.clienteTipoId ?? 'RUC');
  const [identificacion, setIdentificacion] = useState(editar?.clienteIdentificacion ?? '');
  const [nombre, setNombre] = useState(editar?.clienteNombre ?? desdeOportunidad?.clienteNombre ?? '');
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
      : [{ ...LINEA_VACIA(), descripcion: desdeOportunidad?.nombre ?? '' }],
  );
  const [cpContratoId, setCpContratoId] = useState<number | null>(editar?.cpContratoId ?? null);
  const [cpMes, setCpMes] = useState<string | null>(editar?.cpMes ?? null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  // Desde una oportunidad: se rellenan los datos fiscales del cliente del Directorio (con el permiso de Contabilidad).
  useEffect(() => {
    if (!desdeOportunidad?.salesClientId) return;
    getClienteContab(desdeOportunidad.salesClientId).then(elegirCliente).catch(() => setErrorBusqueda(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Buscador de clientes (M8): lo resuelve el servidor con el permiso de Contabilidad, sin traer todo el Directorio.
  useEffect(() => {
    if (!listaAbierta) return;
    let vigente = true;
    const t = setTimeout(() => {
      buscarClientesContab(busqueda.trim())
        .then((cs) => { if (vigente) { setCoincidencias(cs.slice(0, 8)); setErrorBusqueda(false); setBuscadoCon(busqueda.trim()); } })
        .catch(() => { if (vigente) { setCoincidencias([]); setErrorBusqueda(true); setBuscadoCon(null); } });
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
    const sinIdent = !(c.ruc ?? '').trim();
    setFaltaIdentificacion(sinIdent);
    if (sinIdent) setTimeout(() => identificacionRef.current?.focus(), 0);
  }

  const calc = useMemo(
    () => calcularTotales(
      lineas.map((l) => ({ cantidad: Number(l.cantidad), precioUnitario: Number(l.precioUnitario), ivaPct: l.ivaPct })),
      descTipo, Number(descValor),
    ),
    [lineas, descTipo, descValor],
  );

  const cambiarLinea = (i: number, parche: Partial<LineaEditable>) => setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, ...parche } : l)));

  async function guardar() {
    setError('');
    if (!emisorId) { setError('Elige la empresa que factura.'); return; }
    if (!nombre.trim()) { setError('Escribe el nombre o razón social del cliente.'); return; }
    if (!identificacion.trim() && tipoId !== 'CONSUMIDOR_FINAL') { setError('Escribe la identificación del cliente.'); return; }
    if (!fechaEmision) { setError('Indica la fecha de emisión.'); return; }
    if (fechaVencimiento && fechaVencimiento < fechaEmision) { setError('El vencimiento no puede ser anterior a la emisión.'); return; }
    const utiles = lineas.filter((l) => l.descripcion.trim() || Number(l.precioUnitario) > 0);
    if (utiles.length === 0) { setError('Agrega al menos una línea con su descripción y precio.'); return; }
    for (const l of utiles) {
      if (!l.descripcion.trim()) { setError('Todas las líneas necesitan una descripción.'); return; }
      if (!(Number(l.cantidad) > 0)) { setError('La cantidad de cada línea debe ser mayor que cero.'); return; }
      if (!(Number(l.precioUnitario) >= 0) || l.precioUnitario === '') { setError('Indica el precio unitario de cada línea.'); return; }
    }
    if (descTipo === 'percent' && (Number(descValor) < 0 || Number(descValor) > 100)) { setError('El descuento en porcentaje va de 0 a 100.'); return; }
    if (descTipo === 'fixed' && Number(descValor) > calc.bruto) { setError('El descuento no puede superar el subtotal.'); return; }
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
      descuentoValor: descTipo === 'none' ? 0 : Number(descValor) || 0,
      lineas: utiles.map((l) => ({
        codigo: l.codigo.trim() || undefined, descripcion: l.descripcion.trim(),
        cantidad: Number(l.cantidad), precioUnitario: Number(l.precioUnitario), ivaPct: l.ivaPct,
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
    <FormModal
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
    >
      <CampoEmpresa
        valor={emisorId} onChange={setEmisorId} etiqueta="Empresa que factura"
        ayuda={editar ? 'Se puede cambiar mientras sea borrador; al emitirla queda fija y toma el número de esa empresa.' : 'Cada empresa tiene su RUC y su propia numeración. Se propone según el filtro de arriba o la línea de servicio.'}
      />

      <div className="form-group" ref={pickerRef} style={{ position: 'relative' }}>
        <label>Buscar cliente del Directorio (opcional)</label>
        <input
          value={busqueda}
          onChange={(e) => { setBusqueda(e.target.value); setListaAbierta(true); }}
          onFocus={() => setListaAbierta(true)}
          placeholder="Escribe el nombre o el RUC para rellenar los datos del cliente..."
          autoComplete="off"
        />
        {listaAbierta && coincidencias.length > 0 && (
          <div role="listbox" style={{ position: 'absolute', zIndex: 5, left: 0, right: 0, top: '100%', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, boxShadow: '0 6px 18px rgba(0,0,0,0.08)', maxHeight: 230, overflowY: 'auto' }}>
            {coincidencias.map((c) => (
              <button
                key={c.id} type="button" role="option" aria-selected={c.id === salesClientId}
                onClick={() => elegirCliente(c)}
                style={{ display: 'flex', justifyContent: 'space-between', gap: 10, width: '100%', textAlign: 'left', padding: '8px 12px', background: 'none', border: 0, borderBottom: '1px solid #f1f5f9', cursor: 'pointer', fontSize: 13 }}
              >
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {c.name}
                  {c.razonSocial && c.razonSocial.trim().toLowerCase() !== c.name.trim().toLowerCase() && <small style={{ color: '#718096' }}> · {c.razonSocial}</small>}
                </span>
                <span style={{ flex: '0 0 auto', color: c.ruc ? '#718096' : '#b7791f', fontWeight: c.ruc ? 400 : 600, fontFamily: 'monospace' }}>{c.ruc ? `${etiquetaIdentificacion(c)} ${c.ruc}` : 'Falta RUC'}</span>
              </button>
            ))}
          </div>
        )}
        {listaAbierta && !errorBusqueda && busqueda.trim() !== '' && coincidencias.length === 0 && buscadoCon === busqueda.trim() && (
          <small style={{ color: '#718096' }}>No está entre los clientes. Si es un posible cliente, márcalo como Aceptado en Ventas.</small>
        )}
        {errorBusqueda && <small style={{ color: '#b7791f' }}>No se pudo buscar en el Directorio. Puedes escribir los datos del cliente a mano.</small>}
        {salesClientId && faltaIdentificacion && !identificacion.trim() && tipoId !== 'CONSUMIDOR_FINAL' && (
          <small style={{ color: '#b7791f' }}>Este cliente no tiene RUC ni cédula. Escríbelo abajo antes de guardar la factura.</small>
        )}
        {salesClientId && <small style={{ color: '#718096' }}>Ligada al cliente del Directorio; los datos de abajo se pueden corregir solo para esta factura.</small>}
      </div>

      <div className="form-row">
        <div className="form-group">
          <label>Tipo de identificación *</label>
          <select value={tipoId} onChange={(e) => setTipoId(e.target.value as FacturaTipoId)}>
            {(Object.keys(TIPO_ID_LABEL) as FacturaTipoId[]).map((t) => <option key={t} value={t}>{TIPO_ID_LABEL[t]}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label>Identificación {tipoId === 'CONSUMIDOR_FINAL' ? '' : '*'}</label>
          <input ref={identificacionRef} value={identificacion} onChange={(e) => setIdentificacion(e.target.value)} maxLength={20} />
        </div>
      </div>
      <div className="form-group">
        <label>Razón social / nombre *</label>
        <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={200} />
      </div>
      <div className="form-row">
        <div className="form-group">
          <label>Dirección</label>
          <input value={direccion} onChange={(e) => setDireccion(e.target.value)} maxLength={250} />
        </div>
        <div className="form-group">
          <label>Correo</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} />
        </div>
        <div className="form-group">
          <label>Teléfono</label>
          <input value={telefono} onChange={(e) => setTelefono(e.target.value)} maxLength={40} />
        </div>
      </div>
      <div className="form-row">
        <div className="form-group">
          <label>Fecha de emisión *</label>
          <DateInput value={fechaEmision} onChange={setFechaEmision} required />
        </div>
        <div className="form-group">
          <label>Vence (opcional)</label>
          <DateInput value={fechaVencimiento} onChange={setFechaVencimiento} min={fechaEmision} />
        </div>
      </div>

      <OrdenCpSelector facturaId={editar?.id ?? null} salesClientId={salesClientId} identificacion={identificacion} nombre={nombre}
        contratoId={cpContratoId} mes={cpMes} onChange={(c, m) => { setCpContratoId(c); setCpMes(m); }} />

      <div>
        <label style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 6 }}>Detalle</label>
        <div style={{ flexShrink: 0 }}>
          <table className="tasks-table tabla-lineas" style={{ width: '100%', tableLayout: 'fixed' }}>
            <colgroup>
              <col style={{ width: 80 }} />
              <col />
              <col style={{ width: 112 }} />
              <col style={{ width: 144 }} />
              <col style={{ width: 100 }} />
              <col style={{ width: 158 }} />
              <col style={{ width: 48 }} />
            </colgroup>
            <thead>
              <tr>
                <th>Código</th>
                <th>Descripción</th>
                <th>Cant.</th>
                <th>Precio</th>
                <th>IVA</th>
                <th style={{ textAlign: 'right' }}>Total</th>
                <th><span className="visually-hidden">Quitar</span></th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l, i) => (
                <tr key={i}>
                  <td><input style={CAMPO_LINEA} value={l.codigo} onChange={(e) => cambiarLinea(i, { codigo: e.target.value })} maxLength={30} aria-label="Código" /></td>
                  <td><input style={CAMPO_LINEA} value={l.descripcion} onChange={(e) => cambiarLinea(i, { descripcion: e.target.value })} maxLength={300} aria-label="Descripción" /></td>
                  <td><input style={CAMPO_NUM} type="number" min={0} step="any" value={l.cantidad} onChange={(e) => cambiarLinea(i, { cantidad: e.target.value })} aria-label="Cantidad" /></td>
                  <td><input style={CAMPO_NUM} type="number" min={0} step="0.01" value={l.precioUnitario} onChange={(e) => cambiarLinea(i, { precioUnitario: e.target.value })} aria-label="Precio unitario" /></td>
                  <td>
                    <select style={CAMPO_LINEA} value={l.ivaPct} onChange={(e) => cambiarLinea(i, { ivaPct: Number(e.target.value) })} aria-label="IVA">
                      <option value={15}>15%</option>
                      <option value={0}>0%</option>
                    </select>
                  </td>
                  <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>{dinero(calc.totales[i])}</td>
                  <td>
                    <button type="button" className="btn-secondary icon-btn" onClick={() => setLineas((ls) => (ls.length > 1 ? ls.filter((_, j) => j !== i) : [LINEA_VACIA()]))} aria-label="Quitar línea" title="Quitar línea">
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <button type="button" className="btn-secondary" style={{ marginTop: 8, display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setLineas((ls) => [...ls, LINEA_VACIA()])}>
          <Plus size={15} /> Agregar línea
        </button>
      </div>

      <div className="form-row" style={{ alignItems: 'flex-start' }}>
        <div className="form-group" style={{ flex: 2 }}>
          <label>Observaciones</label>
          <textarea className="form-textarea" rows={4} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} maxLength={600} />
        </div>
        <div style={{ flex: 1.4, border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 14px', fontSize: 13, display: 'grid', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Subtotal</span><strong style={{ fontFamily: 'monospace' }}>{dinero(calc.bruto)}</strong></div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span style={{ flex: 1 }}>Descuento</span>
            <select value={descTipo} onChange={(e) => setDescTipo(e.target.value as DescuentoTipo)} aria-label="Tipo de descuento" style={{ width: 130 }}>
              <option value="none">Ninguno</option>
              <option value="percent">%</option>
              <option value="fixed">Valor $</option>
            </select>
            {descTipo !== 'none' && (
              <input type="number" min={0} step="0.01" value={descValor} onChange={(e) => setDescValor(e.target.value)} aria-label="Valor del descuento" style={{ width: 130, boxSizing: 'border-box', padding: '5px 8px', fontSize: 13, textAlign: 'right' }} />
            )}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#c53030' }}><span>Descuento aplicado</span><span style={{ fontFamily: 'monospace' }}>{calc.descuento > 0 ? `−${dinero(calc.descuento)}` : dinero(0)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Base imponible</span><span style={{ fontFamily: 'monospace' }}>{dinero(calc.base)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>IVA</span><span style={{ fontFamily: 'monospace' }}>{dinero(calc.iva)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #e2e8f0', paddingTop: 6, fontSize: 15 }}><strong>Total</strong><strong style={{ fontFamily: 'monospace' }}>{dinero(calc.total)}</strong></div>
        </div>
      </div>
    </FormModal>
  );
}
