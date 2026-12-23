import { useEffect, useMemo, useRef, useState } from 'react';
import AyudaTermino from './AyudaTermino';
import { opcionesSustento, tiposElegibles } from './opcionesCatalogo';
import SelectPropio from './SelectPropio';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import DateInput from '../common/DateInput';
import ProveedorFormModal from './ProveedorFormModal';
import { dinero } from '../ventas/dashboard/DashboardBits';
import { getProveedores, type Proveedor } from '../../services/contabilidad-gastos.service';
import { crearMovimientoCaja, subirAdjuntoMovimiento, type CajaChica, type MovimientoCaja } from '../../services/contabilidad-caja-chica.service';
import { ivaDe, normalizarNumero, numeroDe, r2, useCatalogosGastos } from '../../utils/gastos';
import { hoyIso, mensajeDe } from '../../utils/facturacion';
import '../../pages/contabilidad/gastos.css';
import '../../pages/contabilidad/cajachica.css';

const ACEPTA = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';

/**
 * Registrar un gasto menor de la caja chica. Con factura o nota de venta pide proveedor y comprobante (igual que un gasto);
 * sin ella, solo descripción y monto. El IVA y el total se muestran en vivo; el servidor recalcula y manda.
 */
export default function CajaChicaMovimientoModal({
  caja, onClose, onGuardado,
}: { caja: CajaChica; onClose: () => void; onGuardado: (m: MovimientoCaja, aviso?: string) => void }) {
  const cat = useCatalogosGastos();
  const hoy = hoyIso();
  const apertura = caja.fechaApertura.slice(0, 10);
  // Empieza como gasto simple (un taxi, un peaje): con factura pide proveedor, comprobante y valores, y casi nunca se tiene.
  const [con, setCon] = useState(false);
  const [fecha, setFecha] = useState(hoy);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [categoria, setCategoria] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [proveedores, setProveedores] = useState<Proveedor[] | null>(null);
  const [nuevoProveedor, setNuevoProveedor] = useState(false);
  const [proveedorId, setProveedorId] = useState('');
  const [tipo, setTipo] = useState('01');
  const [numero, setNumero] = useState('');
  const [autorizacion, setAutorizacion] = useState('');
  const [sustento, setSustento] = useState('');
  const [base15, setBase15] = useState('');
  const [base0, setBase0] = useState('');
  const [monto, setMonto] = useState('');
  const [archivo, setArchivo] = useState<File | null>(null);
  const archivoRef = useRef<HTMLInputElement>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [intentado, setIntentado] = useState(false);

  useEffect(() => {
    getProveedores().then(setProveedores).catch((e) => { setProveedores([]); setError(mensajeDe(e, 'No se pudieron cargar los proveedores.')); });
  }, []);
  const proveedor = proveedores?.find((p) => String(p.id) === proveedorId) ?? null;
  useEffect(() => { if (proveedor?.categoriaDefecto && !categoria) setCategoria(proveedor.categoriaDefecto); }, [proveedor, categoria]);

  const b15 = numeroDe(base15);
  const b0 = numeroDe(base0);
  const m = numeroDe(monto);
  const iva = ivaDe(b15 ?? 0, 0);
  const total = con ? r2((b15 ?? 0) + (b0 ?? 0) + iva) : (m ?? 0);
  const quedaria = r2(caja.saldo - total);

  const conSerie = !cat || cat.tiposConSerie.includes(tipo);
  const pideAutorizacion = !!cat && cat.tiposConAutorizacion.includes(tipo);
  const numeroOk = conSerie ? normalizarNumero(numero) : numero.trim() || null;
  const autLimpia = autorizacion.replace(/\s/g, '');
  const autMala = !!autLimpia && !/^(\d{10}|\d{37}|\d{49})$/.test(autLimpia);
  const fechaMala = fechaInvalida || (!!fecha && (fecha > hoy || fecha < apertura));
  const supera = total > caja.saldo + 0.001;

  const faltan = useMemo(() => {
    const f: FaltaFormulario[] = [];
    if (fechaMala) f.push({ id: 'cc-fecha', etiqueta: 'Fecha', tipo: 'revisar' });
    else if (!fecha) f.push({ id: 'cc-fecha', etiqueta: 'Fecha' });
    if (!categoria) f.push({ id: 'cc-categoria', etiqueta: 'Categoría' });
    if (!descripcion.trim()) f.push({ id: 'cc-desc', etiqueta: 'Descripción' });
    if (con) {
      if (!proveedorId) f.push({ id: 'cc-proveedor', etiqueta: 'Proveedor' });
      if (!sustento) f.push({ id: 'cc-sustento', etiqueta: 'Sustento' });
      if (!numero.trim()) f.push({ id: 'cc-numero', etiqueta: 'Número' });
      else if (!numeroOk) f.push({ id: 'cc-numero', etiqueta: 'Número', tipo: 'revisar' });
      if (pideAutorizacion && !autLimpia) f.push({ id: 'cc-aut', etiqueta: 'Autorización' });
      else if (autMala) f.push({ id: 'cc-aut', etiqueta: 'Autorización', tipo: 'revisar' });
      if (b15 === null || b0 === null) f.push({ id: 'cc-base15', etiqueta: 'Valores', tipo: 'revisar' });
      else if (b15 + b0 <= 0) f.push({ id: 'cc-base15', etiqueta: 'Valores' });
    } else {
      if (m === null) f.push({ id: 'cc-monto', etiqueta: 'Monto', tipo: 'revisar' });
      else if (m <= 0) f.push({ id: 'cc-monto', etiqueta: 'Monto' });
    }
    if (supera) f.push({ id: con ? 'cc-base15' : 'cc-monto', etiqueta: 'Más que el saldo de la caja', tipo: 'revisar' });
    return f;
  }, [fechaMala, fecha, categoria, con, proveedorId, numero, numeroOk, pideAutorizacion, autLimpia, autMala, b15, b0, descripcion, m, supera]);
  const marca = (id: string, extra = false) => ((intentado && faltan.some((x) => x.id === id)) || extra ? 'gasto-campo-error' : undefined);

  async function guardar() {
    setError('');
    setGuardando(true);
    try {
      const mov = await crearMovimientoCaja(caja.id, con ? {
        fecha, descripcion: descripcion.trim(), categoria, conComprobante: true, proveedorId: Number(proveedorId), tipoComprobante: tipo,
        numero: numeroOk ?? numero.trim(), autorizacion: autLimpia, sustento, subtotal15: b15 ?? 0, subtotal0: b0 ?? 0,
      } : { fecha, descripcion: descripcion.trim(), categoria, conComprobante: false, montoSinComprobante: m ?? 0 });
      if (archivo) {
        try {
          onGuardado(await subirAdjuntoMovimiento(mov.id, archivo));
        } catch (e) {
          // El gasto menor ya quedó guardado: se puede adjuntar después desde su fila.
          onGuardado(mov, `El gasto menor se guardó, pero el archivo no se pudo adjuntar (${mensajeDe(e, 'inténtalo de nuevo')}). Adjúntalo desde «⋯» en su fila.`);
        }
        return;
      }
      onGuardado(mov);
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo guardar el gasto menor. Inténtalo de nuevo.'));
    } finally { setGuardando(false); }
  }

  return (
    <>
      <FormModal avisarAlDescartar
        title="Registrar gasto menor"
        descripcion={`Sale de «${caja.nombre}». En caja quedan ${dinero(caja.saldo)}.`}
        onClose={onClose} onSubmit={guardar} submitLabel="Guardar gasto menor" saving={guardando} error={error}
        tamano="lg" alineado faltan={faltan} onIrACampo={() => setIntentado(true)}
      >
        <div className="cc-tipo" role="group" aria-label="Tipo de gasto">
          <button type="button" className={`cc-tipo-btn${!con ? ' activo' : ''}`} aria-pressed={!con} onClick={() => setCon(false)}>
            <strong>Sin factura</strong>
            <span>Peaje, taxi, propina, parqueo</span>
          </button>
          <button type="button" className={`cc-tipo-btn${con ? ' activo' : ''}`} aria-pressed={con} onClick={() => setCon(true)}>
            <strong>Con factura</strong>
            <span>Factura o nota de venta</span>
          </button>
        </div>
        <p className="gasto-ayuda">
          {con ? 'Se registrará como gasto de la empresa al reponer el fondo y irá al ATS (el reporte de compras para el SRI).' : 'Solo se anota qué fue y cuánto. Queda en la reposición de la caja, pero no va al reporte de compras del SRI (ATS).'}
        </p>

        <div className="form-row">
          <div className="form-group">
            <label htmlFor="cc-fecha">Fecha *</label>
            <div id="cc-fecha-campo" className={marca('cc-fecha', fechaMala)}>
              <DateInput id="cc-fecha" value={fecha} onChange={setFecha} onInvalidoChange={setFechaInvalida} min={apertura} max={hoy} required placeholder="Ej: 05/12/2026" />
            </div>
            {fechaMala && <p className="gasto-ayuda gasto-ayuda--error">Entre la apertura de la caja ({apertura.split('-').reverse().join('/')}) y hoy.</p>}
          </div>
          <div className="form-group">
            <label htmlFor="cc-categoria">Categoría *</label>
            <SelectPropio id="cc-categoria" className={marca('cc-categoria')} value={categoria} onChange={(e) => setCategoria(e.target.value)}>
              <option value="">Elegir...</option>
              {cat && Object.entries(cat.categorias).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectPropio>
          </div>
        </div>

        {con ? (
          <>
            <div className="form-row">
              <div className="form-group" style={{ flex: 2 }}>
                <label htmlFor="cc-proveedor">Proveedor *</label>
                <SelectPropio id="cc-proveedor" className={marca('cc-proveedor')} value={proveedorId} onChange={(e) => setProveedorId(e.target.value)} disabled={proveedores === null}>
                  <option value="">{proveedores === null ? 'Cargando...' : 'Elegir proveedor...'}</option>
                  {(proveedores ?? []).filter((p) => p.activo || String(p.id) === proveedorId).map((p) => <option key={p.id} value={p.id}>{`${p.razonSocial} · ${p.identificacion}`}</option>)}
                </SelectPropio>
                <p className="gasto-ayuda">¿No está en la lista? <button type="button" className="gasto-inline-btn" onClick={() => setNuevoProveedor(true)}>Crear proveedor</button></p>
              </div>
              <div className="form-group">
                <label htmlFor="cc-tipo">Tipo de comprobante *</label>
                <SelectPropio id="cc-tipo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
                  {cat ? tiposElegibles(cat.tiposComprobante, tipo).map(([k, v]) => <option key={k} value={k}>{`${k} · ${v}`}</option>) : <option value={tipo}>{tipo}</option>}
                </SelectPropio>
              </div>
            </div>
            <div className="form-row">
              <div className="form-group">
                <label htmlFor="cc-numero">Número *</label>
                <input id="cc-numero" className={marca('cc-numero', !!numero.trim() && !numeroOk)} value={numero} onChange={(e) => setNumero(e.target.value)}
                  onBlur={() => { const nn = conSerie ? normalizarNumero(numero) : null; if (nn) setNumero(nn); }}
                  placeholder={conSerie ? 'Ej: 001-001-000012345' : 'Ej: 4589'} maxLength={40} autoComplete="off" />
                <p className={!!numero.trim() && !numeroOk ? 'gasto-ayuda gasto-ayuda--error' : 'gasto-ayuda'}>{conSerie ? 'Establecimiento, punto de emisión y secuencial.' : 'El número que trae el comprobante.'}</p>
              </div>
              <div className="form-group">
                <label htmlFor="cc-aut">{pideAutorizacion ? 'Autorización del SRI *' : 'Autorización del SRI'}</label>
                <input id="cc-aut" className={marca('cc-aut', autMala)} value={autorizacion} onChange={(e) => setAutorizacion(e.target.value)} placeholder="Ej: 1123456789 o los 49 dígitos" inputMode="numeric" maxLength={60} autoComplete="off" />
                <p className={autMala ? 'gasto-ayuda gasto-ayuda--error' : 'gasto-ayuda'}>{autMala ? 'Son 10 dígitos (impreso) o 49 (electrónico), solo números.' : 'En la electrónica es la clave de acceso.'}</p>
              </div>
              <div className="form-group">
                <label htmlFor="cc-sustento">Sustento tributario * <AyudaTermino titulo="Sustento tributario">Le dice al SRI para qué sirve este comprobante. «01» (crédito tributario) deja descontar el IVA de esta compra de tu IVA por pagar; «02» (costo o gasto) solo sirve para el impuesto a la renta. Si dudas, pregunta a tu contador.</AyudaTermino></label>
                <SelectPropio id="cc-sustento" className={`${marca('cc-sustento') ?? ''} sel-propio--largo`.trim()} value={sustento} onChange={(e) => setSustento(e.target.value)}>
                  <option value="">Elegir...</option>
                  {cat ? opcionesSustento(cat.sustentos) : <option value={sustento}>{sustento}</option>}
                </SelectPropio>
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="cc-desc">Descripción *</label>
              <input id="cc-desc" className={marca('cc-desc')} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={300} placeholder="Ej: Útiles de oficina" />
            </div>
            <div className="gasto-seccion">Valores (sin IVA)</div>
            <div className="gasto-montos">
              <div className="form-group">
                <label htmlFor="cc-base15">Base 15 % <AyudaTermino titulo="Base 15 %">Lo que cuesta sin IVA y lleva IVA del 15 %. Es lo más común en facturas de compra.</AyudaTermino></label>
                <input id="cc-base15" className={marca('cc-base15', b15 === null)} value={base15} onChange={(e) => setBase15(e.target.value)} inputMode="decimal" placeholder="0.00" autoComplete="off" />
              </div>
              <div className="form-group">
                <label htmlFor="cc-base0">Base 0 % <AyudaTermino titulo="Base 0 %">Lo que cuesta sin IVA y no lleva IVA: por ejemplo, alimentos básicos, medicinas o libros.</AyudaTermino></label>
                <input id="cc-base0" className={b0 === null ? 'gasto-campo-error' : undefined} value={base0} onChange={(e) => setBase0(e.target.value)} inputMode="decimal" placeholder="0.00" autoComplete="off" />
              </div>
            </div>
            {(b15 === null || b0 === null) && <p className="gasto-ayuda gasto-ayuda--error">Escribe los valores en números, con hasta 2 decimales (ejemplo: 12.50).</p>}
            <div className="gasto-totales">
              <span>Subtotal <strong>{dinero(r2((b15 ?? 0) + (b0 ?? 0)))}</strong></span>
              <span>IVA 15 % <strong>{dinero(iva)}</strong></span>
              <span className="gasto-total">Total <strong>{dinero(total)}</strong></span>
            </div>
          </>
        ) : (
          <>
            <div className="form-group">
              <label htmlFor="cc-desc">Descripción *</label>
              <input id="cc-desc" className={marca('cc-desc')} value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={300} placeholder="Ej: Peaje Guayaquil - Durán" />
            </div>
            <div className="form-group" style={{ maxWidth: 220 }}>
              <label htmlFor="cc-monto">Monto (USD) *</label>
              <input id="cc-monto" className={marca('cc-monto', m === null)} value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="decimal" placeholder="0.00" autoComplete="off" />
            </div>
            {m === null && <p className="gasto-ayuda gasto-ayuda--error">Escribe el monto en números, con hasta 2 decimales (ejemplo: 1.50).</p>}
          </>
        )}
        <p className={supera ? 'cc-saldo-nota cc-saldo-nota--error' : 'cc-saldo-nota'}>
          {supera ? `Este gasto (${dinero(total)}) supera lo que queda en la caja (${dinero(caja.saldo)}). Repón el fondo primero.` : `Después de este gasto quedarán ${dinero(quedaria)} en la caja.`}
        </p>

        <div className="gasto-seccion">Foto o PDF del comprobante (opcional)</div>
        <div className="gasto-archivo">
          {archivo && <><span>Se adjuntará: <strong>{archivo.name}</strong></span><button type="button" className="gasto-inline-btn" onClick={() => setArchivo(null)}>Quitar</button></>}
          <input ref={archivoRef} type="file" hidden accept={ACEPTA} aria-label="Foto o PDF del comprobante" onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            e.target.value = '';
            if (!f) return;
            if (f.size > 5 * 1024 * 1024) { setError('El archivo pesa más de 5 MB.'); return; }
            setArchivo(f);
          }} />
          <button type="button" className="btn-secondary" onClick={() => archivoRef.current?.click()}>{archivo ? 'Cambiar archivo' : 'Elegir archivo'}</button>
          {!archivo && <span className="gasto-ayuda" style={{ margin: 0 }}>Ningún archivo elegido</span>}
        </div>
        <p className="gasto-ayuda">PDF, JPG o PNG, hasta 5 MB. También puedes adjuntarlo después.</p>
      </FormModal>

      {nuevoProveedor && (
        <ProveedorFormModal
          onClose={() => setNuevoProveedor(false)}
          onGuardado={(p) => {
            setNuevoProveedor(false);
            setProveedores((l) => [...(l ?? []), { ...p, gastos: 0, totalGastado: 0, saldo: 0, vencido: 0 }].sort((a, b) => a.razonSocial.localeCompare(b.razonSocial)));
            setProveedorId(String(p.id));
          }}
        />
      )}
    </>
  );
}
