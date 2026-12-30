import { useEffect, useMemo, useRef, useState } from 'react';
import AyudaTermino from './AyudaTermino';
import { opcionesSustento, tiposElegibles } from './opcionesCatalogo';
import SelectPropio from './SelectPropio';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import DateInput from '../common/DateInput';
import ProveedorFormModal from './ProveedorFormModal';
import CampoEmpresa from './CampoEmpresa';
import { dinero } from '../ventas/dashboard/DashboardBits';
import {
  actualizarGasto, crearGasto, getPosiblesDuplicados, getProveedores, getSugerenciaProveedor, subirAdjuntoGasto,
  type FormaPagoGasto, type GastoDetalle, type GastoForm, type PosibleDuplicado, type Proveedor, type SugerenciaGasto, type VistaPreviaXml,
} from '../../services/contabilidad-gastos.service';
import { ivaDe, normalizarNumero, numeroDe, r2, useCatalogosGastos } from '../../utils/gastos';
import { hoyIso, mensajeDe, sumarDias, textoDia } from '../../utils/facturacion';
import '../../pages/contabilidad/gastos.css';

const CENTROS_SUGERIDOS = ['Guayaquil', 'Loja', 'Machala', 'Administración', 'Operaciones'];
const MONTOS = [
  { k: 'subtotal15', label: 'Base 15 %', ayuda: 'Lo que cuesta sin IVA y lleva IVA del 15 %. Es lo más común en facturas de compras.' },
  { k: 'subtotal5', label: 'Base 5 %', ayuda: 'Lo que cuesta sin IVA y lleva IVA del 5 % (algunos materiales de construcción).' },
  { k: 'subtotal0', label: 'Base 0 %', ayuda: 'Lo que está en la factura con IVA de 0 %: lleva tarifa pero no se cobra IVA (alimentos, medicinas, libros).' },
  { k: 'subtotalNoObjeto', label: 'No objeto de IVA', ayuda: 'Valores que la ley no considera una venta, por eso no tienen IVA: por ejemplo, el reembolso de gastos o una propina.' },
  { k: 'subtotalExento', label: 'Exento de IVA', ayuda: 'Valores que la ley libera del IVA aunque sí son una venta: por ejemplo, un servicio de salud o de educación.' },
] as const;
type ClaveMonto = (typeof MONTOS)[number]['k'];
const ACEPTA = '.pdf,.jpg,.jpeg,.png,.xml,application/pdf,image/jpeg,image/png,text/xml,application/xml';

/**
 * Registrar o editar un gasto o compra. El servidor recalcula todo; aquí se muestra el IVA y el total en vivo y se avisa
 * lo que falta antes de guardar. Con `xml` llega precargado desde una factura electrónica (vista previa antes de guardar).
 */
export default function GastoFormModal({
  gasto, xml, archivoXml, proveedorIdInicial, inicial, onClose, onGuardado,
}: {
  gasto?: GastoDetalle | null;
  xml?: VistaPreviaXml | null;
  archivoXml?: File | null;
  proveedorIdInicial?: number;
  /** Datos de arranque cuando el gasto sale de otra pantalla (p. ej. una comisión del banco en la Conciliación). */
  inicial?: { fecha: string; descripcion: string; categoria: string; subtotal0: number; referencia?: string };
  onClose: () => void;
  onGuardado: (g: GastoDetalle, nuevo: boolean, aviso?: string) => void;
}) {
  const cat = useCatalogosGastos();
  const hoy = hoyIso();
  const pagoAuto = gasto?.pagos.find((p) => p.automatico);
  const [proveedores, setProveedores] = useState<Proveedor[] | null>(null);
  const [nuevoProveedor, setNuevoProveedor] = useState(false);

  // Empresa del gasto: se elige al crear (el XML propone la empresa cuyo RUC es el comprador); al editar no se cambia.
  const [emisorId, setEmisorId] = useState<number | null>(gasto?.emisorId ?? xml?.emisorSugeridoId ?? null);
  const [proveedorId, setProveedorId] = useState<string>(String(gasto?.proveedorId ?? xml?.proveedorExistente?.id ?? proveedorIdInicial ?? ''));
  const [tipo, setTipo] = useState(gasto?.tipoComprobante ?? xml?.tipoComprobante ?? '01');
  const [numero, setNumero] = useState(gasto?.numero ?? xml?.numero ?? '');
  const [autorizacion, setAutorizacion] = useState(gasto?.autorizacion ?? xml?.autorizacion ?? '');
  const [fecha, setFecha] = useState(gasto?.fechaEmision ?? xml?.fechaEmision ?? inicial?.fecha ?? hoy);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [sustento, setSustento] = useState(gasto?.sustento ?? '');
  const [categoria, setCategoria] = useState(gasto?.categoria ?? xml?.categoriaSugerida ?? inicial?.categoria ?? '');
  const [centro, setCentro] = useState(gasto?.centroCosto ?? '');
  const [viajeRef, setViajeRef] = useState(gasto?.viajeRef ?? '');
  const [medioTransp, setMedioTransp] = useState(gasto?.medioTransporte ?? '');
  const esViaje = categoria === 'ALIMENTACION_VIATICOS' || categoria === 'PASAJES';
  const [descripcion, setDescripcion] = useState(gasto?.descripcion ?? xml?.descripcion ?? inicial?.descripcion ?? '');
  const inicialMonto = (k: ClaveMonto) => {
    const v = gasto ? gasto[k] : xml ? xml.subtotales[k] : k === 'subtotal0' ? inicial?.subtotal0 ?? 0 : 0;
    return v ? String(v) : '';
  };
  const [montos, setMontos] = useState<Record<ClaveMonto, string>>(() => ({
    subtotal15: inicialMonto('subtotal15'), subtotal5: inicialMonto('subtotal5'), subtotal0: inicialMonto('subtotal0'),
    subtotalNoObjeto: inicialMonto('subtotalNoObjeto'), subtotalExento: inicialMonto('subtotalExento'),
  }));
  const ivaInicial = gasto?.iva ?? xml?.iva;
  const [ivaManual, setIvaManual] = useState<string | null>(null);
  const [formaPago, setFormaPago] = useState<FormaPagoGasto>(gasto?.formaPago ?? xml?.formaPagoSugerida ?? 'CONTADO');
  const [vence, setVence] = useState(gasto?.fechaVencimiento ?? xml?.fechaVencimientoSugerida ?? '');
  const [venceInvalido, setVenceInvalido] = useState(false);
  const [medio, setMedio] = useState(pagoAuto?.medio ?? 'TRANSFERENCIA');
  const [fechaPago, setFechaPago] = useState(pagoAuto?.fecha ?? (inicial ? inicial.fecha : ''));
  const [fechaPagoInvalida, setFechaPagoInvalida] = useState(false);
  const [referencia, setReferencia] = useState(pagoAuto?.referencia ?? inicial?.referencia ?? '');
  const [archivo, setArchivo] = useState<File | null>(archivoXml ?? null);
  const archivoRef = useRef<HTMLInputElement>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [intentado, setIntentado] = useState(false);

  useEffect(() => {
    getProveedores().then(setProveedores).catch((e) => { setProveedores([]); setError(mensajeDe(e, 'No se pudieron cargar los proveedores.')); });
  }, []);
  const proveedor = proveedores?.find((p) => String(p.id) === proveedorId) ?? null;
  const opciones = (proveedores ?? []).filter((p) => p.activo || String(p.id) === proveedorId);

  // Sugerencia según cómo se registraron los últimos gastos de este proveedor (con su motivo, siempre editable). Solo al crear:
  // rellena lo que esté vacío; el sustento solo viene si todos los gastos recientes de esa categoría usaron el mismo.
  const [sugerencia, setSugerencia] = useState<SugerenciaGasto | null>(xml?.sugerencia?.motivo ? xml.sugerencia : null);
  useEffect(() => {
    if (gasto || !proveedorId) { setSugerencia(null); return undefined; }
    let vivo = true;
    getSugerenciaProveedor(Number(proveedorId)).then((sg) => {
      if (!vivo) return;
      setSugerencia(sg.motivo ? sg : null);
      if (sg.categoria) setCategoria((c) => c || sg.categoria);
      if (sg.centroCosto) setCentro((c) => c || sg.centroCosto);
      if (sg.sustento) setSustento((c) => c || sg.sustento);
    }).catch((e) => console.error(e));
    return () => { vivo = false; };
  }, [proveedorId, gasto]);

  const n = (k: ClaveMonto) => numeroDe(montos[k]);
  const montosMalos = MONTOS.filter((m) => n(m.k) === null).map((m) => m.k);
  const val = (k: ClaveMonto) => n(k) ?? 0;
  const ivaCalc = ivaDe(val('subtotal15'), val('subtotal5'));
  // Al editar o importar se respeta el IVA del comprobante si está dentro del margen; si cambian las bases, se recalcula.
  const ivaComprobante = ivaInicial !== undefined && Math.abs(ivaInicial - ivaCalc) <= 0.05 ? ivaInicial : null;
  const ivaNum = ivaManual !== null ? numeroDe(ivaManual) : ivaComprobante ?? ivaCalc;
  const ivaFuera = ivaNum !== null && Math.abs(ivaNum - ivaCalc) > 0.05;
  const subtotal = r2(MONTOS.reduce((s, m) => s + val(m.k), 0));
  const total = r2(subtotal + (ivaNum ?? 0));

  // Aviso (no bloqueo) de un gasto parecido ya registrado: mismo proveedor y total, fecha a menos de 3 días y otro número.
  const [parecidos, setParecidos] = useState<PosibleDuplicado[]>(xml?.posiblesDuplicados ?? []);
  useEffect(() => {
    const nro = numero.trim();
    if (!proveedorId || !(total > 0) || !fecha || fechaInvalida) { setParecidos([]); return undefined; }
    let vivo = true;
    const espera = setTimeout(() => {
      getPosiblesDuplicados({ proveedorId: Number(proveedorId), total, fecha, numero: nro, excepto: gasto?.id })
        .then((l) => { if (vivo) setParecidos(l); })
        .catch((e) => console.error(e));
    }, 400);
    return () => { vivo = false; clearTimeout(espera); };
  }, [proveedorId, total, fecha, numero, fechaInvalida, gasto?.id]);

  const conSerie = !cat || cat.tiposConSerie.includes(tipo);
  const pideAutorizacion = !!cat && cat.tiposConAutorizacion.includes(tipo);
  const numeroOk = conSerie ? normalizarNumero(numero) : numero.trim() || null;
  const autLimpia = autorizacion.replace(/\s/g, '');
  const autMala = !!autLimpia && !/^(\d{10}|\d{37}|\d{49})$/.test(autLimpia);
  const fechaFutura = !!fecha && fecha > hoy;
  const venceAntes = formaPago === 'CREDITO' && !!vence && !!fecha && vence < fecha;
  const pagoFuera = formaPago === 'CONTADO' && !!fechaPago && ((!!fecha && fechaPago < fecha) || fechaPago > hoy);

  const faltan = useMemo(() => {
    const f: FaltaFormulario[] = [];
    if (!emisorId) f.push({ id: 'gasto-empresa', etiqueta: 'Empresa' });
    if (!proveedorId) f.push({ id: 'gasto-proveedor', etiqueta: 'Proveedor' });
    if (!numero.trim()) f.push({ id: 'gasto-numero', etiqueta: 'Número' });
    else if (!numeroOk) f.push({ id: 'gasto-numero', etiqueta: 'Número', tipo: 'revisar' });
    if (pideAutorizacion && !autLimpia) f.push({ id: 'gasto-aut', etiqueta: 'Autorización' });
    else if (autMala) f.push({ id: 'gasto-aut', etiqueta: 'Autorización', tipo: 'revisar' });
    // Una fecha imposible (31/02) deja `fecha` vacía: se pide «Revisar», no «Falta», porque sí se escribió algo.
    if (fechaInvalida || fechaFutura) f.push({ id: 'gasto-fecha', etiqueta: 'Fecha de emisión', tipo: 'revisar' });
    else if (!fecha) f.push({ id: 'gasto-fecha', etiqueta: 'Fecha de emisión' });
    if (!sustento) f.push({ id: 'gasto-sustento', etiqueta: 'Sustento' });
    if (!categoria) f.push({ id: 'gasto-categoria', etiqueta: 'Categoría' });
    if (montosMalos.length) f.push({ id: `gasto-${montosMalos[0]}`, etiqueta: 'Valores', tipo: 'revisar' });
    else if (subtotal <= 0) f.push({ id: 'gasto-subtotal15', etiqueta: 'Valores' });
    if (ivaNum === null || ivaFuera) f.push({ id: 'gasto-iva', etiqueta: 'IVA', tipo: 'revisar' });
    if (formaPago === 'CREDITO') {
      if (venceInvalido || venceAntes) f.push({ id: 'gasto-vence', etiqueta: 'Vencimiento', tipo: 'revisar' });
      else if (!vence) f.push({ id: 'gasto-vence', etiqueta: 'Vencimiento' });
    } else if (fechaPagoInvalida || pagoFuera) f.push({ id: 'gasto-fechapago', etiqueta: 'Fecha del pago', tipo: 'revisar' });
    return f;
  }, [emisorId, proveedorId, numero, numeroOk, pideAutorizacion, autLimpia, autMala, fecha, fechaInvalida, fechaFutura, categoria, montosMalos, subtotal,
    ivaNum, ivaFuera, formaPago, vence, venceInvalido, venceAntes, fechaPagoInvalida, pagoFuera]);
  const marcar = (id: string) => intentado && faltan.some((f) => f.id === id);
  const clase = (id: string, extra = false) => (marcar(id) || extra ? 'gasto-campo-error' : undefined);

  async function guardar() {
    setError('');
    setGuardando(true);
    const dto: GastoForm = {
      emisorId: gasto ? gasto.emisorId : emisorId,
      proveedorId: Number(proveedorId), tipoComprobante: tipo, numero: numeroOk ?? numero.trim(), autorizacion: autLimpia, fechaEmision: fecha,
      sustento, categoria, centroCosto: centro.trim(), descripcion: descripcion.trim(),
      viajeRef: esViaje ? viajeRef.trim() : '', medioTransporte: esViaje ? medioTransp : '',
      subtotal15: val('subtotal15'), subtotal5: val('subtotal5'), subtotal0: val('subtotal0'), subtotalNoObjeto: val('subtotalNoObjeto'), subtotalExento: val('subtotalExento'),
      iva: ivaNum ?? ivaCalc, formaPago,
      fechaVencimiento: formaPago === 'CREDITO' ? vence : null,
      medioPago: formaPago === 'CONTADO' ? medio : undefined,
      fechaPago: formaPago === 'CONTADO' ? fechaPago || fecha : undefined,
      referenciaPago: formaPago === 'CONTADO' ? referencia.trim() : undefined,
      origen: gasto ? gasto.origen : xml ? 'XML' : 'MANUAL',
    };
    try {
      let g = gasto ? await actualizarGasto(gasto.id, dto) : await crearGasto(dto);
      if (archivo) {
        try {
          g = await subirAdjuntoGasto(g.id, archivo);
        } catch (e) {
          // El gasto ya quedó guardado: se avisa y se puede adjuntar después desde su detalle.
          onGuardado(g, !gasto, `El gasto se guardó, pero el archivo no se pudo adjuntar (${mensajeDe(e, 'inténtalo de nuevo')}). Adjúntalo desde el detalle del gasto.`);
          return;
        }
      }
      onGuardado(g, !gasto);
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo guardar el gasto. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  const plazo = proveedor?.diasCredito;

  return (
    <>
      <FormModal avisarAlDescartar
        title={gasto ? `Editar gasto ${gasto.numero}` : xml ? 'Revisar factura importada' : 'Registrar gasto'}
        descripcion={xml
          ? 'Estos datos salieron del XML. Revísalos, completa la categoría y guarda: nada se registra hasta que pulses «Guardar gasto».'
          : 'Una factura, nota de venta u otro comprobante de lo que compraste o pagaste. Se calcula el IVA y el total.'}
        onClose={onClose}
        onSubmit={guardar}
        submitLabel={gasto ? 'Guardar cambios' : 'Guardar gasto'}
        saving={guardando}
        error={error}
        tamano="lg"
        alineado
        faltan={faltan}
        onIrACampo={() => setIntentado(true)}
      >
        {xml && (
          <div className={xml.avisos.length ? 'gasto-nota gasto-nota--aviso' : 'gasto-nota'}>
            <strong>Leído del XML:</strong> {xml.proveedor.razonSocial} · {xml.numero} · {textoDia(xml.fechaEmision)} · total {dinero(xml.importeTotal)}
            {xml.avisos.length > 0 && <ul>{xml.avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
          </div>
        )}

        {parecidos.length > 0 && (
          <div className="gasto-nota gasto-nota--aviso" role="status">
            <strong>Se parece a un gasto ya registrado.</strong> Mismo proveedor y mismo total, con fecha dentro de 3 días antes o después, pero otro número:
            <ul>{parecidos.map((p) => <li key={p.id}>{p.numero} del {textoDia(p.fechaEmision)} por {dinero(p.total)}</li>)}</ul>
            Si es el mismo comprobante, no lo guardes dos veces; si es otro, puedes continuar.
          </div>
        )}

        <div className="form-row">
          <div id="gasto-empresa" className={clase('gasto-empresa') ? 'gasto-campo-error' : undefined} style={{ flex: 1 }}>
            <CampoEmpresa valor={emisorId} onChange={setEmisorId} etiqueta="Empresa" soloLectura={!!gasto}
              ayuda={gasto ? 'La empresa de un gasto no se cambia.' : 'Los pagos y la retención de este gasto serán de esta empresa.'} />
          </div>
          {xml?.emisorSugeridoId && !gasto && emisorId !== null && emisorId !== xml.emisorSugeridoId && (
            <div className="gasto-nota gasto-nota--aviso" style={{ flex: 2, alignSelf: 'center' }}>El comprador del XML es otra de tus empresas. Revisa que sea la correcta.</div>
          )}
        </div>

        <div className="form-row">
          <div className="form-group" style={{ flex: 2 }}>
            <label htmlFor="gasto-proveedor">Proveedor *</label>
            <SelectPropio id="gasto-proveedor" buscable placeholderBusqueda="Buscar por nombre o RUC..." className={clase('gasto-proveedor')} value={proveedorId} onChange={(e) => setProveedorId(e.target.value)} disabled={proveedores === null}>
              <option value="">{proveedores === null ? 'Cargando...' : 'Elegir proveedor...'}</option>
              {opciones.map((p) => <option key={p.id} value={p.id}>{`${p.razonSocial} · ${p.identificacion}`}</option>)}
            </SelectPropio>
            <p className="gasto-ayuda">
              ¿No está en la lista? <button type="button" className="gasto-inline-btn" onClick={() => setNuevoProveedor(true)}>Crear proveedor</button>
            </p>
          </div>
          <div className="form-group">
            <label htmlFor="gasto-tipo">Tipo de comprobante *</label>
            <SelectPropio id="gasto-tipo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
              {cat ? tiposElegibles(cat.tiposComprobante, tipo).map(([k, v]) => <option key={k} value={k}>{`${k} · ${v}`}</option>) : <option value={tipo}>{tipo}</option>}
            </SelectPropio>
          </div>
        </div>

        <div className="form-row">
          <div className="form-group">
            <label htmlFor="gasto-numero">Número *</label>
            <input id="gasto-numero" className={clase('gasto-numero', !!numero.trim() && !numeroOk)} value={numero} onChange={(e) => setNumero(e.target.value)}
              onBlur={() => { const nn = conSerie ? normalizarNumero(numero) : null; if (nn) setNumero(nn); }}
              placeholder={conSerie ? 'Ej: 001-001-000012345' : 'Ej: 4589'} maxLength={40} autoComplete="off" />
            <p className={!!numero.trim() && !numeroOk ? 'gasto-ayuda gasto-ayuda--error' : 'gasto-ayuda'}>
              {conSerie ? 'Establecimiento, punto de emisión y secuencial.' : 'El número que trae el comprobante.'}
            </p>
          </div>
          <div className="form-group">
            <label htmlFor="gasto-aut">{pideAutorizacion ? 'Autorización del SRI *' : 'Autorización del SRI'} <AyudaTermino titulo="Autorización del SRI">Es el número largo (de 10 a 49 dígitos) que el SRI le da a cada factura electrónica; sale en el XML o en el PDF del proveedor.</AyudaTermino></label>
            <input id="gasto-aut" className={clase('gasto-aut', autMala)} value={autorizacion} onChange={(e) => setAutorizacion(e.target.value)}
              placeholder="Ej: 1123456789 o los 49 dígitos" inputMode="numeric" maxLength={60} autoComplete="off" />
            <p className={autMala ? 'gasto-ayuda gasto-ayuda--error' : 'gasto-ayuda'}>{autMala ? 'Son 10 dígitos (impreso) o 49 (electrónico), solo números.' : 'En la electrónica es la clave de acceso.'}</p>
          </div>
          <div className="form-group">
            <label htmlFor="gasto-fecha">Fecha de emisión *</label>
            <div id="gasto-fecha-campo" className={clase('gasto-fecha', fechaFutura || fechaInvalida)}>
              <DateInput id="gasto-fecha" sinAviso value={fecha} onChange={setFecha} onInvalidoChange={setFechaInvalida} max={hoy} required placeholder="Ej: 05/12/2026" />
            </div>
            {(fechaInvalida || fechaFutura) && <p className="gasto-ayuda gasto-ayuda--error">{fechaFutura ? 'No puede ser una fecha futura.' : 'Esa fecha no existe o está incompleta.'}</p>}
          </div>
        </div>

        <div className="form-row">
          <div className="form-group" style={{ flex: 2 }}>
            <label htmlFor="gasto-sustento">Sustento tributario * <AyudaTermino titulo="Sustento tributario">Le dice al SRI para qué sirve este comprobante. «01» (crédito tributario) deja descontar el IVA de esta compra de tu IVA por pagar; «02» (costo o gasto) solo sirve para el impuesto a la renta. Si dudas, pregunta a tu contador.</AyudaTermino></label>
            <SelectPropio id="gasto-sustento" className={`${clase('gasto-sustento') ?? ''} sel-propio--largo`.trim()} value={sustento} onChange={(e) => setSustento(e.target.value)}>
              <option value="">Elegir...</option>
              {cat ? opcionesSustento(cat.sustentos) : <option value={sustento}>{sustento}</option>}
            </SelectPropio>
            <p className="gasto-ayuda">Código del SRI. Lo usual en un gasto de la empresa: 01 si da crédito tributario de IVA, 02 si no.</p>
          </div>
          <div className="form-group">
            <label htmlFor="gasto-categoria">Categoría *</label>
            <SelectPropio id="gasto-categoria" className={clase('gasto-categoria')} value={categoria} onChange={(e) => setCategoria(e.target.value)}>
              <option value="">Elegir...</option>
              {cat && Object.entries(cat.categorias).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </SelectPropio>
            {sugerencia && !gasto && categoria === sugerencia.categoria && <p className="gasto-ayuda gasto-ayuda--sugerencia">{sugerencia.categoria ? 'Sugerido: ' : ''}{sugerencia.motivo}</p>}
          </div>
          <div className="form-group">
            <label htmlFor="gasto-centro">Centro de costo <AyudaTermino titulo="Centro de costo">Una etiqueta propia para saber a qué área o proyecto se le carga este gasto (por ejemplo «Custodias» u «Oficina»). Es opcional.</AyudaTermino></label>
            <input id="gasto-centro" list="gasto-centros" value={centro} onChange={(e) => setCentro(e.target.value)} maxLength={80} placeholder="Ej: Guayaquil" />
            <datalist id="gasto-centros">{CENTROS_SUGERIDOS.map((c) => <option key={c} value={c} />)}</datalist>
          </div>
        </div>

        {esViaje && (
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="gasto-viaje">Viaje o guía (opcional)</label>
              <input id="gasto-viaje" value={viajeRef} onChange={(e) => setViajeRef(e.target.value)} maxLength={80} placeholder="Ej: Guía 000123 o Viaje Quito dic-26" autoComplete="off" />
              <p className="gasto-ayuda">Sirve para el reporte «Viáticos y pasajes por viaje» (Gastos → Reporte).</p>
            </div>
            {categoria === 'PASAJES' && (
              <div className="form-group">
                <label htmlFor="gasto-medio-transp">Medio de transporte</label>
                <SelectPropio id="gasto-medio-transp" value={medioTransp} onChange={(e) => setMedioTransp(e.target.value)}>
                  <option value="">Sin indicar</option>
                  {Object.entries(cat?.mediosTransporte ?? {}).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </SelectPropio>
              </div>
            )}
          </div>
        )}

        <div className="form-group">
          <label htmlFor="gasto-desc">Descripción</label>
          <input id="gasto-desc" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={500} placeholder="Ej: Diésel para la camioneta GEM-101" />
        </div>

        <div className="gasto-seccion">Valores (sin IVA)</div>
        <div className="gasto-montos">
          {MONTOS.map((m) => (
            <div className="form-group" key={m.k}>
              <label htmlFor={`gasto-${m.k}`}>{m.label} <AyudaTermino titulo={m.label}>{m.ayuda}</AyudaTermino></label>
              <input id={`gasto-${m.k}`} className={n(m.k) === null ? 'gasto-campo-error' : clase(`gasto-${m.k}`)} value={montos[m.k]}
                onChange={(e) => setMontos((x) => ({ ...x, [m.k]: e.target.value }))} inputMode="decimal" placeholder="0.00" autoComplete="off" />
            </div>
          ))}
          <div className="form-group">
            <label htmlFor="gasto-iva">IVA</label>
            <input id="gasto-iva" className={ivaNum === null || ivaFuera ? 'gasto-campo-error' : undefined}
              value={ivaManual ?? (ivaNum ?? 0).toFixed(2)} onChange={(e) => setIvaManual(e.target.value)} inputMode="decimal" />
          </div>
        </div>
        {montosMalos.length > 0 && <p className="gasto-ayuda gasto-ayuda--error">Escribe los valores en números, con hasta 2 decimales (ejemplo: 125.50).</p>}
        {ivaFuera && (
          <p className="gasto-ayuda gasto-ayuda--error">
            El IVA no cuadra con las bases: debería ser {dinero(ivaCalc)}. <button type="button" className="gasto-inline-btn" onClick={() => setIvaManual(null)}>Usar {dinero(ivaCalc)}</button>
          </p>
        )}
        {!ivaFuera && ivaManual === null && <p className="gasto-ayuda">El IVA se calcula solo. Si la factura trae unos centavos de diferencia por redondeo, corrígelo en «IVA».</p>}
        <div className="gasto-totales">
          <span>Subtotal <strong>{dinero(subtotal)}</strong></span>
          <span>IVA <strong>{dinero(ivaNum ?? 0)}</strong></span>
          <span className="gasto-total">Total <strong>{dinero(total)}</strong></span>
        </div>
        {xml && Math.abs(total - xml.importeTotal) > 0.02 && (
          <div className="gasto-nota gasto-nota--aviso">El total ({dinero(total)}) es distinto del que trae el XML ({dinero(xml.importeTotal)}). Revisa los valores.</div>
        )}

        <div className="gasto-seccion">Pago</div>
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="gasto-forma">Forma de pago *</label>
            <SelectPropio id="gasto-forma" value={formaPago} onChange={(e) => {
              const f = e.target.value as FormaPagoGasto;
              setFormaPago(f);
              if (f === 'CREDITO' && !vence && fecha && plazo) setVence(sumarDias(fecha, plazo));
            }}>
              <option value="CONTADO">Contado (ya se pagó)</option>
              <option value="CREDITO">Crédito (se paga después)</option>
            </SelectPropio>
          </div>
          {formaPago === 'CREDITO' ? (
            <div className="form-group">
              <label htmlFor="gasto-vence">Vencimiento *</label>
              <div id="gasto-vence-campo" className={clase('gasto-vence', venceAntes || venceInvalido)}>
                <DateInput id="gasto-vence" value={vence} onChange={setVence} onInvalidoChange={setVenceInvalido} min={fecha || undefined} required placeholder="Ej: 05/01/2027" />
              </div>
              <p className={venceAntes ? 'gasto-ayuda gasto-ayuda--error' : 'gasto-ayuda'}>
                {venceAntes ? 'No puede ser antes de la fecha de emisión.' : (
                  <>Día en que hay que pagarlo.{fecha && ' '}{fecha && [15, 30, 45, 60].map((d) => (
                    <button key={d} type="button" className="gasto-inline-btn" style={{ marginRight: 6 }} onClick={() => { setVence(sumarDias(fecha, d)); setVenceInvalido(false); }}>{d} días</button>
                  ))}</>
                )}
              </p>
            </div>
          ) : (
            <>
              <div className="form-group">
                <label htmlFor="gasto-medio">Medio de pago *</label>
                <SelectPropio id="gasto-medio" value={medio} onChange={(e) => setMedio(e.target.value)}>
                  {cat && Object.entries(cat.mediosPago).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </SelectPropio>
              </div>
              <div className="form-group">
                <label htmlFor="gasto-fechapago">Fecha del pago</label>
                <div id="gasto-fechapago-campo" className={clase('gasto-fechapago', pagoFuera || fechaPagoInvalida)}>
                  <DateInput id="gasto-fechapago" value={fechaPago} onChange={setFechaPago} onInvalidoChange={setFechaPagoInvalida} min={fecha || undefined} max={hoy} placeholder="La de emisión" />
                </div>
                {pagoFuera && <p className="gasto-ayuda gasto-ayuda--error">Entre la fecha de emisión y hoy.</p>}
              </div>
            </>
          )}
        </div>
        {formaPago === 'CONTADO' && (
          <div className="form-group">
            <label htmlFor="gasto-ref">Referencia del pago</label>
            <input id="gasto-ref" value={referencia} onChange={(e) => setReferencia(e.target.value)} maxLength={200} placeholder="Ej: Transferencia 88231 Banco Pichincha" />
          </div>
        )}

        <div className="gasto-seccion">Archivo del comprobante</div>
        <div className="gasto-archivo">
          {archivo ? (
            <>
              <span>Se adjuntará: <strong>{archivo.name}</strong></span>
              <button type="button" className="gasto-inline-btn" onClick={() => setArchivo(null)}>Quitar</button>
            </>
          ) : gasto?.adjuntoNombre ? (
            <span>Ya tiene adjunto: <strong>{gasto.adjuntoNombre}</strong>. Elige otro solo si quieres reemplazarlo.</span>
          ) : null}
          <input ref={archivoRef} type="file" hidden accept={ACEPTA} aria-label="Archivo del comprobante" onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            e.target.value = '';
            if (!f) return;
            if (f.size > 5 * 1024 * 1024) { setError('El archivo pesa más de 5 MB.'); return; }
            setArchivo(f);
          }} />
          <button type="button" className="btn-secondary" onClick={() => archivoRef.current?.click()}>{archivo ? 'Cambiar archivo' : 'Elegir archivo'}</button>
          {!archivo && !gasto?.adjuntoNombre && <span className="gasto-ayuda" style={{ margin: 0 }}>Ningún archivo elegido</span>}
        </div>
        <p className="gasto-ayuda">PDF, foto (JPG o PNG) o XML, hasta 5 MB.</p>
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
