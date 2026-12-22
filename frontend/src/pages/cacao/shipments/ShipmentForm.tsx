import { useState, useEffect, useRef } from 'react';
import { useIrAlPrimerError } from '../irAlPrimerError';
import { Navigate } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import { getClients, getLots, createShipment, getUnitConfig, getNextShipmentId, getCacaoConfig } from '../../../services/cacao.service';
import { apiErrorMessage, formatNum, formatKg, formatMoney, gananciaSobreCosto, alCentavo } from '../utils';
import { etiquetaTipoId } from '../identificacion';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import DateInput from '../../../components/common/DateInput';
import FormModal, { type FaltaFormulario } from '../../../components/common/FormModal';
import SelectorCacao from '../SelectorCacao';
import { PrecioConUnidad, aKg, desdeKg, type UnidadPrecio } from '../precioUnidad';
import '../../../components/common/select-flecha.css';
import { ABREVIATURA_UNIDAD as UNIT_ABBR, NOMBRE_UNIDAD as UNIT_FULL, KG_POR_QUINTAL } from '../useCacaoUnidades';
import { Seccion, Rejilla, Campo, ResumenItem, Codigo } from '../ui';
import '../cacao-ux-flujos.css';

// Toneladas, quintales y kilos son universales; el peso del saco es el de cada empresa (Cacao → Configuración).
const UNIT_FACTORS: Record<string, number> = { TON: 1000, QQ: KG_POR_QUINTAL, KG: 1 };
function round4(n: number) { return Math.round(n * 10000) / 10000; }
function getTodayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * La ruta vieja /cacao/shipments/new ya no es una pantalla: abre la ventana «Nuevo embarque» encima de la lista
 * (2026-12-21, rediseño). Así siguen funcionando los enlaces guardados y la guía del módulo.
 */
export default function NuevoEmbarqueRuta() {
  return <Navigate to="/cacao/shipments?nueva=1" replace />;
}

/**
 * Ventana «Nuevo embarque»: una venta de cacao. Descuenta los kilos de cada lote en el inventario y crea la
 * cuenta por cobrar. Secciones: Datos del embarque · Lotes que se embarcan. Los totales quedan fijos abajo.
 */
export function ShipmentFormModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: number) => void }) {
  useIrAlPrimerError(); // al intentar guardar con errores, la vista va al primer campo con error
  const [clients, setClients] = useState<any[]>([]);
  const [lots, setLots] = useState<any[]>([]);
  const [unitConfigs, setUnitConfigs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorCarga, setErrorCarga] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [nextIdCode, setNextIdCode] = useState<string | null>(null);
  const [form, setForm] = useState({
    date: getTodayLocal(),
    clientId: '',
    contractRef: '',
    unitOfMeasure: 'QQ',
    salePrice: '',
    dueDays: '',
  });
  // La unidad de venta por defecto es el quintal (la que se usa al comprar y vender) y el precio parte de ella (qq → $/qq, kg → $/kg) y se puede cambiar; no toca la preferencia guardada de las demás pantallas.
  const [unidadPrecio, setUnidadPrecio] = useState<UnidadPrecio>('QQ');
  // Al cambiar de unidad el precio y las cantidades se convierten para que el valor total no cambie. Se recuerda el $/kg exacto
  // de lo convertido (el texto se redondea a 2 o 4 decimales) para que el total no se mueva por redondeo.
  const [precioExacto, setPrecioExacto] = useState<{ texto: string; unidad: UnidadPrecio; porKg: number } | null>(null);
  const [avisoPrecio, setAvisoPrecio] = useState('');
  const [avisoCantidades, setAvisoCantidades] = useState('');
  const [selectedLots, setSelectedLots] = useState<{ lotId: number; quantity: string; unitCost: number }[]>([]);
  const isDirty = useRef(false);
  const [confirmarSalir, setConfirmarSalir] = useState(false);
  const [confirmandoMargenNegativo, setConfirmandoMargenNegativo] = useState(false);

  useEffect(() => {
    Promise.all([getClients(), getLots({ status: 'OPEN' }), getUnitConfig(), getNextShipmentId(), getCacaoConfig()])
      .then(([c, l, uc, nid, cfg]) => {
        setClients(c);
        setLots(l);
        setUnitConfigs(uc);
        setNextIdCode(nid?.code ?? null);
        // El plazo de cobro arranca con el que la empresa configuró; este embarque puede cambiarlo.
        setForm((prev) => ({ ...prev, dueDays: String(cfg.plazoCobroDias) }));
      })
      .catch((err) => { console.error(err); setErrorCarga(apiErrorMessage(err, 'No se pudieron cargar los clientes y los lotes. Cierra la ventana e inténtalo de nuevo.')); })
      .finally(() => setLoading(false));
  }, []);

  function setField(field: string, value: string) {
    isDirty.current = true;
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  const precioPorKgDe = (texto: string, unidad: UnidadPrecio) => (
    precioExacto && precioExacto.texto === texto && precioExacto.unidad === unidad ? precioExacto.porKg : aKg(Number(texto) || 0, unidad)
  );

  /** Pasa el precio escrito a la otra unidad ($/qq ↔ $/kg) sin cambiar lo que vale: el total de la venta queda igual. */
  function convertirPrecio(nueva: UnidadPrecio) {
    if (nueva === unidadPrecio) return;
    const n = Number(form.salePrice);
    if (form.salePrice.trim() !== '' && Number.isFinite(n) && n > 0) {
      const porKg = precioPorKgDe(form.salePrice, unidadPrecio);
      const dec = nueva === 'QQ' ? 100 : 10000;
      const texto = String(Math.round(desdeKg(porKg, nueva) * dec) / dec);
      setField('salePrice', texto);
      setPrecioExacto({ texto, unidad: nueva, porKg });
      const dosDec = (v: number) => '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const cuatroDec = (v: number) => '$' + v.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
      const fmtU = (v: number, u: UnidadPrecio) => (u === 'QQ' ? `${dosDec(v)}/qq` : `${cuatroDec(v)}/kg`);
      setAvisoPrecio(`Convertimos el precio: ${fmtU(n, unidadPrecio)} = ${fmtU(Number(texto), nueva)}`);
    } else {
      setAvisoPrecio('');
    }
    setUnidadPrecio(nueva);
  }

  // Al cambiar la unidad de venta: el precio sigue la misma unidad (quintales → $/qq, kilos → $/kg) y lo ya escrito se convierte,
  // igual que las cantidades de cada lote (10 qq pasan a 453.592 kg, no a «10 kg»).
  function cambiarUnidadVenta(unidad: string) {
    if (unidad === form.unitOfMeasure) return;
    const nuevoFactor = unidad === 'SACO' ? (kgPorSaco ?? 1) : (UNIT_FACTORS[unidad] || 1);
    const conCantidad = selectedLots.some((sl) => sl.quantity.trim() !== '' && Number(sl.quantity) > 0);
    if (conCantidad) {
      setSelectedLots((prev) => prev.map((sl) => (
        sl.quantity.trim() !== '' && Number.isFinite(Number(sl.quantity))
          ? { ...sl, quantity: String(round4((Number(sl.quantity) * unitFactor) / nuevoFactor)) }
          : sl
      )));
      setAvisoCantidades(`Convertimos las cantidades de los lotes a ${(UNIT_FULL[unidad] || unidad).toLowerCase()}: el peso total no cambia.`);
    } else {
      setAvisoCantidades('');
    }
    setField('unitOfMeasure', unidad);
    const nueva: UnidadPrecio | null = unidad === 'QQ' ? 'QQ' : unidad === 'KG' ? 'KG' : null;
    if (nueva) convertirPrecio(nueva);
  }

  const cerrar = () => { if (isDirty.current) setConfirmarSalir(true); else onClose(); };

  const kgPorSaco: number | null = unitConfigs.find((c: any) => c.isDefault)?.kgPerUnit ?? null;
  const unitFactor = form.unitOfMeasure === 'SACO' ? (kgPorSaco ?? 1) : (UNIT_FACTORS[form.unitOfMeasure] || 1);
  const totalWeightInUnit = selectedLots.reduce((sum, sl) => sum + (Number(sl.quantity) || 0), 0);
  const totalWeightKg = totalWeightInUnit * unitFactor;
  // Kg de una línea como los calcula el servidor: si es casi todo el lote, se toma el lote completo (shipments.service).
  const kgLinea = (sl: { lotId: number; quantity: string | number }) => {
    const kg = round4((Number(sl.quantity) || 0) * unitFactor);
    const lote = lots.find((l) => l.id === sl.lotId);
    return lote && Math.abs(kg - lote.netWeight) <= 0.005 * unitFactor + 0.001 ? lote.netWeight : kg;
  };
  // Mismos redondeos que el servidor: cada línea al centavo y luego la suma (common/ganancia.util).
  const totalCost = alCentavo(selectedLots.reduce((sum, sl) => sum + alCentavo(kgLinea(sl) * sl.unitCost), 0));
  // El precio se escribe en $/qq o $/kg (como en las compras); al servidor siempre va en $/kg.
  const salePrice = precioPorKgDe(form.salePrice, unidadPrecio);
  const totalSale = alCentavo(selectedLots.reduce((sum, sl) => sum + alCentavo(kgLinea(sl) * salePrice), 0));
  const margen = gananciaSobreCosto(totalSale, totalCost);
  const margin = formatNum(margen, 1);
  const unitAbbr = UNIT_ABBR[form.unitOfMeasure] || 'kg';
  const isNotKg = form.unitOfMeasure !== 'KG';

  function addLot() {
    isDirty.current = true;
    setSelectedLots([...selectedLots, { lotId: 0, quantity: '', unitCost: 0 }]);
  }

  function updateLot(index: number, field: string, value: any) {
    isDirty.current = true;
    const updated = [...selectedLots];
    if (field === 'lotId') {
      updated[index].lotId = Number(value);
      const lot = lots.find((l) => l.id === Number(value));
      // Costo real por kg pagable (el mismo con el que se valora el lote y que usa el servidor), no el precio pactado.
      // costoKgEmbarque: el mismo costo (6 decimales) que guarda el servidor, así el borrador y el embarque coinciden.
      if (lot) updated[index].unitCost = typeof lot.costoKgEmbarque === 'number' ? lot.costoKgEmbarque : typeof lot.costoKgReal === 'number' ? lot.costoKgReal : lot.averageCost;
    } else {
      (updated[index] as any)[field] = value;
    }
    setSelectedLots(updated);
  }

  function removeLot(index: number) {
    isDirty.current = true;
    setSelectedLots(selectedLots.filter((_, i) => i !== index));
  }

  // Lo que impide guardar: se lista junto al botón («Falta: Cliente, Referencia») y cada nombre lleva al campo.
  const faltan: FaltaFormulario[] = [];
  if (!form.clientId) faltan.push({ id: 'emb-cliente', etiqueta: 'Cliente' });
  if (!form.contractRef.trim()) faltan.push({ id: 'emb-referencia', etiqueta: 'Referencia' });
  if (!form.salePrice || Number(form.salePrice) <= 0) faltan.push({ id: 'emb-precio', etiqueta: 'Precio de venta' });
  const dueDays = Number(form.dueDays);
  if (form.dueDays === '' || !Number.isInteger(dueDays) || dueDays < 0 || dueDays > 365) faltan.push({ id: 'emb-plazo', etiqueta: 'Plazo de cobro (0 a 365 días)' });
  if (selectedLots.length === 0) faltan.push({ id: 'emb-agregar-lote', etiqueta: 'Al menos un lote' });
  selectedLots.forEach((sl, i) => {
    if (!sl.lotId) faltan.push({ id: `emb-lote-${i}`, etiqueta: `elegir el lote en la fila ${i + 1}` });
    else if (!sl.quantity || Number(sl.quantity) <= 0) faltan.push({ id: `emb-cant-${i}`, etiqueta: `indicar la cantidad en la fila ${i + 1}` });
    else {
      const lot = lots.find((l) => l.id === sl.lotId);
      if (lot && Number(sl.quantity) * unitFactor > lot.netWeight + 0.001) faltan.push({ id: `emb-cant-${i}`, etiqueta: `Cantidad excede el lote ${lot.code}`, tipo: 'revisar' });
    }
  });

  async function handleSubmit() {
    if (faltan.length > 0) return;
    if (!form.clientId) { setError('El cliente es requerido'); return; }
    if (!form.contractRef.trim()) { setError('La referencia del contrato es requerida'); return; }
    if (!form.salePrice || Number(form.salePrice) <= 0) { setError('El precio de venta debe ser mayor a 0'); return; }
    if (selectedLots.length === 0) { setError('Debe agregar al menos un lote'); return; }
    if (form.dueDays === '' || !Number.isInteger(dueDays) || dueDays < 0 || dueDays > 365) { setError('El plazo de cobro debe ser un número entero de días entre 0 y 365'); return; }

    for (const sl of selectedLots) {
      if (!sl.lotId) { setError('Debe seleccionar un lote en todas las filas'); return; }
      if (!sl.quantity || Number(sl.quantity) <= 0) { setError('La cantidad de cada lote debe ser mayor a 0'); return; }
      const lot = lots.find((l) => l.id === sl.lotId);
      if (!lot) { setError('Lote no encontrado'); return; }
      const quantityKg = Number(sl.quantity) * unitFactor;
      if (quantityKg > lot.netWeight + 0.001) {
        setError(`El lote ${lot.code} solo tiene ${lot.netWeight} kg disponibles. No puede enviar ${Number(sl.quantity)} ${UNIT_FULL[form.unitOfMeasure]} (${quantityKg.toFixed(0)} kg).`);
        return;
      }
    }

    if (margen < 0) {
      setConfirmandoMargenNegativo(true);
      return;
    }

    await confirmarCrearEmbarque();
  }

  async function confirmarCrearEmbarque() {
    setConfirmandoMargenNegativo(false);
    setSaving(true);
    setError('');
    try {
      const result = await createShipment({
        date: form.date,
        clientId: Number(form.clientId),
        contractRef: form.contractRef,
        unitOfMeasure: form.unitOfMeasure,
        salePrice,
        dueDays: Number(form.dueDays),
        // El costo, el monto y el margen los calcula el servidor con el costo de cada lote.
        lots: selectedLots.map((sl) => ({
          lotId: sl.lotId,
          quantity: Number(sl.quantity),
        })),
      });
      isDirty.current = false;
      onCreated(result.id);
    } catch (err: any) {
      console.error(err);
      setError(apiErrorMessage(err, 'No se pudo crear el embarque. Revisa los datos e inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  const opcionesCliente = clients.map((c) => ({ value: String(c.id), label: c.name, detalle: c.idNumber ? `${etiquetaTipoId(c.idType)} ${c.idNumber}` : 'Sin identificación' }));
  const precioLote = (porKg: number) => unidadPrecio === 'QQ' ? `${formatMoney(desdeKg(porKg, 'QQ'))}/qq` : `${formatMoney(porKg)}/kg`;
  const opcionesLote = lots.map((l) => {
    const recvUnit = l.receptions?.[0]?.unitOfMeasure;
    // Solo se aclara cuando el lote entró en otra unidad; «= kg» a secas no decía nada.
    const recvAbbr = recvUnit && recvUnit !== 'KG' ? UNIT_ABBR[recvUnit] || recvUnit : null;
    // Se reconoce por la guía y el proveedor, no solo por el código del lote (como al liquidar); el buscador busca en ambos.
    const recepciones: any[] = l.receptions ?? [];
    const guias = Array.from(new Set(recepciones.map((r) => r.guideNumber).filter((g: unknown): g is string => !!g)));
    const proveedores = Array.from(new Set(recepciones.map((r) => r.supplier?.name).filter((n: unknown): n is string => !!n)));
    // Sin precio (costo 0 y sin liquidación) o con una recepción sin proveedor identificado: el costo, y con él la ganancia, saldrían mal.
    const sinPrecio = !(l.averageCost > 0) && (l.valorEstado == null || l.valorEstado === 'PROVISIONAL');
    const sinProveedor = recepciones.some((r) => !r.voidedAt && r.supplier?.esGenerico);
    const motivo = sinProveedor ? 'Sin proveedor: asígnalo en Recepciones' : sinPrecio ? 'Sin precio: ponlo en Recepciones → Poner precio' : undefined;
    return {
      value: l.id as number,
      deshabilitada: !!motivo,
      motivo,
      label: guias.length > 0 ? `${l.code} · Guía ${guias.join(', ')}` : l.code,
      detalle: `${proveedores.length > 0 ? `${proveedores.join(', ')} · ` : ''}${formatKg(l.netWeight)}${recvAbbr ? `, recibido en ${recvAbbr}` : ''} · ${l.costoKgReal > 0 ? `costo real ${precioLote(l.costoKgReal)} (pactado ${precioLote(l.averageCost)})` : precioLote(l.averageCost)}${l.quality?.name ? ` · ${l.quality.name}` : ''}${l.quality?.isFixedPrice ? ' · precio fijo' : ''}`,
    };
  });

  const bloqueados = opcionesLote.filter((o) => o.deshabilitada).length;
  const disponibles = opcionesLote.length - bloqueados;

  const resumen = (
    <>
      <ResumenItem etiqueta="Peso total" valor={totalWeightKg > 0 ? `${formatKg(totalWeightKg)}` : '—'} fuerte={totalWeightKg > 0} />
      <ResumenItem etiqueta="Monto de la venta" valor={totalWeightKg > 0 && salePrice > 0 ? formatMoney(totalSale) : '—'} />
    </>
  );

  return (
    <>
      <FormModal
        title="Nuevo embarque"
        descripcion={nextIdCode ? undefined : 'Una venta de cacao: descuenta del inventario y crea su cuenta por cobrar.'}
        tamano="lg"
        className="cc-modal cc-modal--embarque"
        onClose={cerrar}
        onSubmit={handleSubmit}
        submitLabel="Crear embarque"
        saving={saving}
        error={error || errorCarga}
        faltan={loading ? [] : faltan}
        resumen={resumen}
      >
        {nextIdCode && (
          <p className="cc-ayuda" style={{ fontSize: '0.82rem' }}>
            Al guardar se crea el embarque <Codigo>{nextIdCode}</Codigo>, se descuenta del inventario y se crea su cuenta por cobrar.
          </p>
        )}
        {loading ? (
          <div className="loading-state">Cargando clientes y lotes…</div>
        ) : (
          <>
            <Seccion titulo="Datos del embarque">
              <Rejilla>
                <Campo etiqueta="Cliente" htmlFor="emb-cliente" obligatorio ancho={6}>
                  <SelectorCacao
                    id="emb-cliente"
                    value={form.clientId}
                    options={opcionesCliente}
                    onChange={(v) => setField('clientId', String(v))}
                    placeholder="Busca por nombre o RUC / cédula"
                    sinOpciones="No hay clientes: créalos en Clientes"
                  />
                </Campo>
                <Campo etiqueta="Referencia (contrato)" htmlFor="emb-referencia" obligatorio ancho={3} ayuda="El número del contrato de venta con este cliente.">
                  <input id="emb-referencia" type="text" autoComplete="off" placeholder="Ej.: CNT-2026-005" value={form.contractRef} onChange={(e) => setField('contractRef', e.target.value)} />
                </Campo>
                <Campo etiqueta="Fecha" obligatorio ancho={3}>
                  <DateInput value={form.date} onChange={(v) => setField('date', v)} />
                </Campo>
                <Campo etiqueta="Unidad de venta" htmlFor="emb-unidad" obligatorio ancho={4} ayuda="En esta unidad escribes la cantidad de cada lote." aviso={avisoCantidades}>
                  <SelectorCacao id="emb-unidad" sinBusqueda value={form.unitOfMeasure} aria-label="Unidad de venta"
                    options={[
                      { value: 'KG', label: 'Kilogramos (kg)' },
                      { value: 'TON', label: 'Toneladas (T)' },
                      { value: 'QQ', label: 'Quintales (qq)', detalle: `100 lb = ${KG_POR_QUINTAL.toFixed(4)} kg` },
                      kgPorSaco
                        ? { value: 'SACO', label: 'Sacos', detalle: `${kgPorSaco} kg cada uno` }
                        : { value: 'SACO', label: 'Sacos', deshabilitada: true, motivo: 'Configura el peso del saco' },
                    ]}
                    onChange={(v) => cambiarUnidadVenta(String(v))} />
                </Campo>
                <Campo etiqueta="Precio de venta" htmlFor="emb-precio" obligatorio ancho={4} aviso={avisoPrecio}>
                  <PrecioConUnidad id="emb-precio" valor={form.salePrice} onChange={(v) => { setField('salePrice', v); setAvisoPrecio(''); }} unidad={unidadPrecio} onUnidad={convertirPrecio} />
                </Campo>
                <Campo etiqueta="Plazo de cobro (días)" htmlFor="emb-plazo" obligatorio ancho={4} ayuda="Arranca con el plazo de tu empresa (Cacao → Configuración).">
                  <input id="emb-plazo" type="number" inputMode="numeric" min="0" max="365" step="1" value={form.dueDays} onChange={(e) => setField('dueDays', e.target.value)} />
                </Campo>
              </Rejilla>
            </Seccion>

            <Seccion titulo={`Lotes que se embarcan (cantidades en ${(UNIT_FULL[form.unitOfMeasure] || 'kilogramos').toLowerCase()})`} nota={`${selectedLots.filter((sl) => sl.lotId).length} elegido${selectedLots.filter((sl) => sl.lotId).length === 1 ? '' : 's'} · ${disponibles} disponible${disponibles === 1 ? '' : 's'}${bloqueados > 0 ? ` · ${bloqueados} sin precio o proveedor` : ''}`}>
              <div className="cc-lotes">
                {selectedLots.length === 0 ? (
                  <div className="cc-lotes-vacio">Todavía no elegiste ningún lote. Agrega uno para indicar cuánto cacao sale.</div>
                ) : (
                  <div className="cc-lote-fila cc-lote-fila--cab" aria-hidden>
                    <span>Lote</span><span>Cantidad ({unitAbbr})</span><span /><span>En kilos</span><span />
                  </div>
                )}
                {selectedLots.map((sl, i) => {
                  const lot = lots.find((l) => l.id === sl.lotId);
                  const quantityKg = round4((Number(sl.quantity) || 0) * unitFactor);
                  const exceeds = lot && quantityKg > lot.netWeight + 0.001;
                  const receptionUnit = lot?.receptions?.[0]?.unitOfMeasure;
                  return (
                    <div key={i}>
                      <div className="cc-lote-fila">
                        <SelectorCacao
                          id={`emb-lote-${i}`}
                          aria-label={`Lote de la fila ${i + 1}`}
                          value={sl.lotId || ''}
                          options={opcionesLote}
                          onChange={(v) => updateLot(i, 'lotId', v)}
                          placeholder="Busca un lote"
                          sinOpciones="No hay lotes con existencia"
                        />
                        <div className="form-group" style={{ margin: 0 }}>
                          <input id={`emb-cant-${i}`} type="number" inputMode="decimal" step="0.0001" min="0" aria-label={`Cantidad de la fila ${i + 1} en ${unitAbbr}`} placeholder={unitAbbr} className={exceeds ? 'input-error' : undefined} value={sl.quantity} onChange={(e) => updateLot(i, 'quantity', e.target.value)} />
                        </div>
                        {lot ? (
                          <button type="button" className="btn-secondary" onClick={() => updateLot(i, 'quantity', String(Math.round((lot.netWeight / unitFactor) * 100) / 100))}>Usar todo</button>
                        ) : <span />}
                        <span className="cc-lote-kg">{quantityKg > 0 ? `${formatKg(quantityKg)}` : '—'}</span>
                        <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} onClick={() => removeLot(i)} title="Quitar lote" aria-label={`Quitar la fila ${i + 1}`}><Trash2 size={15} aria-hidden /></button>
                      </div>
                      {exceeds && <p className="cc-lote-aviso cc-lote-aviso--error">Excede lo disponible del lote: {formatKg(lot.netWeight)}.</p>}
                      {!exceeds && isNotKg && Number(sl.quantity) > 0 && lot && (
                        <p className="cc-lote-aviso">
                          {formatNum(Number(sl.quantity), 2)} {unitAbbr} × {formatKg(unitFactor, 4)}/{unitAbbr} = {formatKg(quantityKg)}
                          {receptionUnit && receptionUnit !== form.unitOfMeasure && ` (lote recibido en ${UNIT_ABBR[receptionUnit] || receptionUnit})`}
                        </p>
                      )}
                    </div>
                  );
                })}
                <button id="emb-agregar-lote" type="button" className="btn-secondary cc-agregar" onClick={addLot}>
                  <Plus size={14} aria-hidden /> Agregar lote
                </button>
              </div>

              {totalWeightInUnit > 0 && (
                <div className="cc-nota" style={{ marginTop: 12 }}>
                  <span>Total a enviar <strong>{formatNum(totalWeightInUnit, 2)} {unitAbbr}</strong></span>
                  {isNotKg && <span>1 {unitAbbr} = <strong>{formatKg(unitFactor, 4)}</strong></span>}
                  {totalCost > 0 && <span>Costo total <strong>{formatMoney(totalCost)}</strong></span>}
                  {salePrice > 0 && totalCost > 0 && <span>Ganancia sobre costo <strong className={margen < 0 ? 'cc-neg' : undefined}>{margin}%</strong></span>}
                  <span>El kárdex registrará una salida de <strong>{formatKg(totalWeightKg)}</strong> de los lotes elegidos.</span>
                </div>
              )}
            </Seccion>
          </>
        )}
      </FormModal>

      {confirmandoMargenNegativo && (
        <ConfirmDialog
          title="Ganancia negativa"
          message="La ganancia sobre costo es negativa: se vende por debajo del costo. ¿Quieres continuar de todas formas?"
          confirmLabel="Sí, continuar"
          cancelLabel="Corregir"
          onConfirm={confirmarCrearEmbarque}
          onCancel={() => setConfirmandoMargenNegativo(false)}
        />
      )}
      {confirmarSalir && (
        <ConfirmDialog
          title="¿Descartar el embarque?"
          message="Escribiste datos que todavía no se guardaron. Si cierras la ventana se pierden."
          confirmLabel="Descartar"
          cancelLabel="Seguir editando"
          danger
          onConfirm={() => { setConfirmarSalir(false); isDirty.current = false; onClose(); }}
          onCancel={() => setConfirmarSalir(false)}
        />
      )}
    </>
  );
}
