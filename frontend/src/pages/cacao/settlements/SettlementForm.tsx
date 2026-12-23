import '../../../components/common/select-flecha.css';
import { useState, useEffect, useRef } from 'react';
import { useIrAlPrimerError } from '../irAlPrimerError';
import { Navigate, useLocation } from 'react-router-dom';
import { Plus, Trash2, RotateCcw } from 'lucide-react';
import { getSuppliers, getAvailableLots, createSettlement, getNextSettlementId, getCacaoConfig, getSupplierAdvances } from '../../../services/cacao.service';
import { useCacaoUnidades } from '../useCacaoUnidades';
import DateInput from '../../../components/common/DateInput';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import FormModal, { type FaltaFormulario } from '../../../components/common/FormModal';
import SelectorCacao from '../SelectorCacao';
import { apiErrorMessage, formatNum, formatKg, formatMoney } from '../utils';
import { etiquetaTipoId } from '../identificacion';
import { ABREVIATURA_UNIDAD as UNIT_ABBR } from '../useCacaoUnidades';
import { Seccion, Rejilla, Campo, Calculado, ResumenItem, Codigo, Ayuda } from '../ui';
import { useUnidadEscritura, desdeKg, aKg, precioEnAmbas, precioPactadoPartes, type UnidadPrecio } from '../precioUnidad';
import '../cacao-pagos.css';

function round4(n: number) { return Math.round(n * 10000) / 10000; }
function round2(n: number) { return Math.round(n * 100) / 100; }
function getTodayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

// Cómo se piensa pagar lo que queda por pagar. «Crédito» es la parte que se deja a plazo.
const METODOS_PLAN: { value: string; label: string }[] = [
  { value: 'TRANSFER', label: 'Transferencia' },
  { value: 'CASH', label: 'Efectivo' },
  { value: 'CHECK', label: 'Cheque' },
  { value: 'CREDIT', label: 'Crédito (a plazo)' },
];

interface LotSelection {
  lotId: number;
  quantity: string;
  humidityPct: number | null;
  impurityPct: number | null;
  // Calificación %: un solo porcentaje por ticket que descuenta peso (null = la del ticket).
  ratingPct: number | null;
  // Rebaja de precio (antes «castigo») escrita en la unidad de precio elegida ($/qq o $/kg); se convierte a $/kg antes de calcular y enviar.
  punishmentText: string;
}

/**
 * Descuento que se propone para un lote: lo MEDIDO en la recepción (humedad e impurezas del ticket) y,
 * solo si el lote no trae medición, el porcentaje de su calidad. Quien liquida puede cambiarlo.
 */
function descuentoPropuesto(lot: any) {
  return {
    humedad: lot.measured?.humidityPct ?? lot.quality?.humidityDiscount ?? 0,
    impurezas: lot.measured?.impurityPct ?? lot.quality?.impurityDiscount ?? 0,
    calificacion: lot.measured?.ratingPct ?? 0,
    deMedicion: !!lot.measured,
  };
}

/**
 * La ruta vieja /cacao/settlements/new ya no es una pantalla: abre la ventana «Nueva liquidación» encima de la lista
 * (2026-12-21, rediseño). Conserva los parámetros que traiga el enlace y el estado de navegación.
 */
export default function NuevaLiquidacionRuta() {
  const { search, state } = useLocation();
  const q = new URLSearchParams(search);
  q.set('nueva', '1');
  return <Navigate to={`/cacao/settlements?${q.toString()}`} state={state} replace />;
}

/**
 * Ventana «Nueva liquidación»: lo que se le paga a un proveedor por los lotes que entregó. Los totales y el monto
 * los calcula el servidor; aquí solo se elige qué lotes, qué descuentos, el anticipo y la forma de pago prevista.
 * Secciones: Proveedor y periodo · Lotes a liquidar · Anticipo · Forma de pago.
 */
/** Lo que llega ya elegido desde «Liquidar» en Recepciones: proveedor, lote y periodo (en texto, como viene en la dirección). */
export interface InicialLiquidacion { supplierId: string; lotId: string; desde: string; hasta: string }

export function SettlementFormModal({ onClose, onCreated, inicial }: { onClose: () => void; onCreated: (id: number) => void; inicial?: InicialLiquidacion | null }) {
  useIrAlPrimerError(); // al intentar guardar con errores, la vista va al primer campo con error
  const { factor: factorUnidad } = useCacaoUnidades();
  // Unidad de esta ventana (rebaja y precios del borrador): cambiarla no cambia las listas (ronda 8, T4).
  const { unidad, setUnidad } = useUnidadEscritura();
  const abrevPrecio = unidad === 'QQ' ? 'qq' : 'kg';
  const decPrecio = unidad === 'QQ' ? 2 : 4;
  // Precio por kilo → texto en la unidad elegida (la otra va en el title).
  const precioTxt = (porKg: number) => `$${desdeKg(porKg, unidad).toLocaleString('en-US', { minimumFractionDigits: decPrecio, maximumFractionDigits: decPrecio })}/${abrevPrecio}`;
  // El castigo se escribe en la unidad elegida y siempre se calcula y se envía en $/kg.
  // Sin redondear a 4 decimales (ronda 8): $5/qq son $0.110231…/kg y el monto se redondea al centavo una sola vez.
  const castigoKg = (sl: LotSelection) => aKg(Number(sl.punishmentText) || 0, unidad);
  function cambiarUnidad(u: UnidadPrecio) {
    if (u === unidad) return;
    const dec = u === 'QQ' ? 100 : 10000;
    setSelectedLots((prev) => prev.map((sl) => {
      const n = Number(sl.punishmentText);
      if (sl.punishmentText.trim() === '' || !Number.isFinite(n)) return sl;
      return { ...sl, punishmentText: String(Math.round(desdeKg(aKg(n, unidad), u) * dec) / dec) };
    }));
    setUnidad(u);
  }
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [allLots, setAllLots] = useState<any[]>([]);
  const [availableLots, setAvailableLots] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [nextIdCode, setNextIdCode] = useState<string | null>(null);
  const [form, setForm] = useState({
    date: getTodayLocal(),
    supplierId: inicial?.supplierId ?? '',
    periodStart: inicial?.desde ?? '',
    periodEnd: inicial?.hasta ?? '',
    dueDays: '',
  });
  // El lote que vino elegido desde Recepciones se agrega una sola vez, cuando llega la lista de lotes del proveedor.
  const loteInicial = useRef<string>(inicial?.lotId ?? '');
  const [selectedLots, setSelectedLots] = useState<LotSelection[]>([]);
  // Anticipos: saldo disponible del proveedor y lo que se descuenta. Mientras la persona no lo toque, se
  // propone descontar todo el saldo (sin pasar de lo que se le debe); si lo edita, se respeta lo suyo.
  const [saldoAnticipo, setSaldoAnticipo] = useState(0);
  const [anticipoTexto, setAnticipoTexto] = useState('');
  const [anticipoEditado, setAnticipoEditado] = useState(false);
  // Forma de pago prevista (opcional): si se llena, tiene que sumar lo que se debe pagar.
  const [plan, setPlan] = useState<{ method: string; amount: string }[]>([]);
  // El periodo se propone solo con las fechas de los lotes elegidos; si la persona lo escribe a mano, se respeta lo suyo.
  const [periodoManual, setPeriodoManual] = useState(false);
  const isDirty = useRef(false);
  const [confirmarSalir, setConfirmarSalir] = useState(false);
  const cerrar = () => { if (isDirty.current) setConfirmarSalir(true); else onClose(); };

  useEffect(() => {
    Promise.all([getSuppliers(), getNextSettlementId(), getCacaoConfig()])
      .then(([s, nid, cfg]) => {
        setSuppliers(s);
        setNextIdCode(nid.code);
        // El plazo de pago arranca con el que la empresa configuró; esta liquidación puede cambiarlo.
        setForm((prev) => ({ ...prev, dueDays: String(cfg.plazoPagoDias) }));
      })
      .catch((err) => {
        console.error(err);
        setError(apiErrorMessage(err, 'No se pudieron cargar los proveedores. Cierra la ventana e inténtalo de nuevo.'));
      })
      .finally(() => setLoading(false));
  }, []);

  // Al elegir proveedor se traen sus lotes con el peso que aún está pendiente de liquidar
  // (lo recibido menos lo ya liquidado); el servidor es quien lo calcula.
  useEffect(() => {
    setSelectedLots([]);
    if (!form.supplierId) { setAllLots([]); return; }
    let cancelled = false;
    getAvailableLots(Number(form.supplierId))
      .then((data: any[]) => {
        if (cancelled) return;
        const lotes = data.map((l) => ({
          id: l.id,
          code: l.code,
          status: l.status,
          netWeight: l.availableKg,
          averageCost: l.averageCost,
          quality: l.quality,
          guias: (l.guideNumbers ?? []) as string[],
          receptions: [{ date: l.firstReceptionDate, unitOfMeasure: l.unitOfMeasure }],
          // Lo medido en la báscula (de ahí sale el descuento propuesto) y el precio fijado, si hay.
          measured: l.measured ?? null,
          fixedPrice: l.fixedPrice ?? null,
        }));
        setAllLots(lotes);
        // Llegó desde «Liquidar» en Recepciones: el lote de esa entrega queda elegido, con todo lo que queda por liquidar.
        const pedido = Number(loteInicial.current);
        loteInicial.current = '';
        const lote = pedido ? lotes.find((l) => l.id === pedido) : null;
        if (lote && lote.netWeight > 0 && lote.quality) {
          const d = descuentoPropuesto(lote);
          setSelectedLots([{ lotId: lote.id, quantity: String(round4(lote.netWeight)), humidityPct: d.humedad, impurityPct: d.impurezas, ratingPct: d.calificacion, punishmentText: '' }]);
        }
      })
      .catch((err) => { if (!cancelled) { console.error(err); setAllLots([]); setError(apiErrorMessage(err, 'No se pudieron cargar los lotes del proveedor')); } });
    return () => { cancelled = true; };
  }, [form.supplierId]);

  // Al elegir proveedor se trae su saldo de anticipos; cada proveedor empieza sin editar ni forma de pago.
  useEffect(() => {
    setSaldoAnticipo(0);
    setAnticipoTexto('');
    setAnticipoEditado(false);
    setPlan([]);
    if (!form.supplierId) return;
    let cancelled = false;
    getSupplierAdvances(Number(form.supplierId))
      .then((r) => { if (!cancelled) setSaldoAnticipo(r.saldo); })
      .catch(() => { if (!cancelled) setSaldoAnticipo(0); });
    return () => { cancelled = true; };
  }, [form.supplierId]);

  useEffect(() => {
    if (!form.supplierId) {
      setAvailableLots([]);
      return;
    }
    // Se le paga al proveedor lo que entregó, aunque el lote ya se haya embarcado (y esté cerrado).
    let filtered = allLots.filter((lot: any) => lot.netWeight > 0);
    // Solo filtra el periodo que la persona escribió: el propuesto sale de los lotes elegidos y no debe esconder los demás.
    if (periodoManual && form.periodStart && form.periodEnd) {
      // Se compara por día (aaaa-mm-dd): una entrega registrada a media jornada también cae en su día.
      filtered = filtered.filter((lot: any) => {
        const dia = lot.receptions?.[0]?.date ? String(lot.receptions[0].date).slice(0, 10) : null;
        return dia && dia >= form.periodStart && dia <= form.periodEnd;
      });
    }
    setAvailableLots(filtered);
  }, [form.supplierId, form.periodStart, form.periodEnd, allLots, periodoManual]);

  // Periodo desde/hasta = fecha más antigua y más reciente de las entregas de los lotes elegidos (se ajusta al agregar o quitar).
  useEffect(() => {
    if (periodoManual) return;
    const dias = selectedLots
      .map((sl) => allLots.find((l: any) => l.id === sl.lotId)?.receptions?.[0]?.date)
      .filter(Boolean)
      .map((d: any) => String(d).slice(0, 10))
      .sort();
    if (dias.length === 0) return;
    const desde = dias[0];
    const hasta = dias[dias.length - 1];
    setForm((prev) => (prev.periodStart === desde && prev.periodEnd === hasta ? prev : { ...prev, periodStart: desde, periodEnd: hasta }));
  }, [selectedLots, allLots, periodoManual]);

  function setField(field: string, value: string) {
    isDirty.current = true;
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function addLot() {
    isDirty.current = true;
    setSelectedLots([...selectedLots, { lotId: 0, quantity: '', humidityPct: null, impurityPct: null, ratingPct: null, punishmentText: '' }]);
  }

  function updateLot(index: number, field: string, value: any) {
    isDirty.current = true;
    const updated = [...selectedLots];
    if (field === 'lotId') {
      const lotId = Number(value);
      updated[index].lotId = lotId;
      const lot = allLots.find((l: any) => l.id === lotId);
      if (lot?.quality) {
        const d = descuentoPropuesto(lot);
        updated[index].humidityPct = d.humedad;
        updated[index].impurityPct = d.impurezas;
        updated[index].ratingPct = d.calificacion;
        updated[index].punishmentText = '';
      }
    } else {
      (updated[index] as any)[field] = value;
    }
    setSelectedLots(updated);
  }

  function resetDiscounts(index: number) {
    isDirty.current = true;
    const lot = allLots.find((l: any) => l.id === selectedLots[index].lotId);
    if (lot?.quality) {
      const updated = [...selectedLots];
      const d = descuentoPropuesto(lot);
      updated[index].humidityPct = d.humedad;
      updated[index].impurityPct = d.impurezas;
      updated[index].ratingPct = d.calificacion;
      updated[index].punishmentText = '';
      setSelectedLots(updated);
    }
  }

  function removeLot(index: number) {
    isDirty.current = true;
    setSelectedLots(selectedLots.filter((_, i) => i !== index));
  }

  function getLotBreakdown(sl: LotSelection) {
    const lot = allLots.find((l: any) => l.id === sl.lotId);
    if (!lot || !lot.quality) return null;
    const qty = Number(sl.quantity) || 0;
    const q = lot.quality;
    const propuesto = descuentoPropuesto(lot);
    const hPct = sl.humidityPct ?? propuesto.humedad;
    const iPct = sl.impurityPct ?? propuesto.impurezas;
    const humidityDiscount = round4(qty * (hPct / 100));
    const impurityDiscount = round4(qty * (iPct / 100));
    const rPct = sl.ratingPct ?? propuesto.calificacion;
    const ratingDiscount = round4(qty * (rPct / 100));
    // Igual que el servidor (ronda 9): el pagable al centésimo y los descuentos = bruto − pagable, así cuadra a la vista.
    const netWeightAfterDiscount = round2(qty - round4(humidityDiscount + impurityDiscount + ratingDiscount));
    const totalDiscount = round4(qty - netWeightAfterDiscount);
    const avgCost = lot.averageCost || 0;
    const punishment = castigoKg(sl);
    const effectiveCost = Math.max(0, avgCost - punishment);
    const lotAmount = round2(netWeightAfterDiscount * effectiveCost);
    const receptionUnit = lot.receptions?.[0]?.unitOfMeasure || null;
    let origQty = null;
    if (receptionUnit && receptionUnit !== 'KG') {
      const factor = factorUnidad(receptionUnit);
      if (factor) origQty = { value: (qty / factor).toFixed(2), abbr: UNIT_ABBR[receptionUnit] || receptionUnit };
    }
    return {
      code: lot.code,
      qualityName: q.name,
      grossWeight: qty,
      humidityPct: hPct,
      humidityDiscountKg: humidityDiscount,
      defaultHumidityPct: propuesto.humedad,
      qualityHumidityPct: q.humidityDiscount,
      measuredHumidityPct: lot.measured?.humidityPct ?? null,
      measuredImpurityPct: lot.measured?.impurityPct ?? null,
      lotFixedPrice: lot.fixedPrice ?? null,
      impurityPct: iPct,
      impurityDiscountKg: impurityDiscount,
      ratingPct: rPct,
      ratingDiscountKg: ratingDiscount,
      defaultRatingPct: propuesto.calificacion,
      defaultImpurityPct: propuesto.impurezas,
      qualityImpurityPct: q.impurityDiscount,
      qualityPunishment: punishment,
      totalDiscountKg: totalDiscount,
      netWeightAfterDiscount,
      avgCost,
      effectiveCost,
      lotAmount,
      hasFixedPrice: q.isFixedPrice,
      fixedPrice: q.fixedPrice,
      receptionUnit,
      origQty,
    };
  }

  // `index` es la posición real en `selectedLots` (no en la lista filtrada), para editar la fila correcta.
  const selectedLotBreakdowns = selectedLots
    .map((sl, i) => ({ sl, index: i }))
    .filter(({ sl }) => sl.lotId && Number(sl.quantity) > 0)
    .map(({ sl, index }) => ({ breakdown: getLotBreakdown(sl), index }))
    .filter((x) => x.breakdown);

  // Descuentos = bruto − neto ya redondeados (ronda 9): neto + descuentos = bruto se ve exacto.
  const totalNetWeight = round2(selectedLotBreakdowns.reduce((sum, x) => sum + (x.breakdown?.netWeightAfterDiscount || 0), 0));
  const totalDiscountKg = round2(round2(selectedLotBreakdowns.reduce((sum, x) => sum + (x.breakdown?.grossWeight || 0), 0)) - totalNetWeight);
  const totalAmount = round2(selectedLotBreakdowns.reduce((sum, x) => sum + (x.breakdown?.lotAmount || 0), 0));

  // Avisos por lote (no bloquean): descuento menor al medido y precio fijado distinto del liquidado.
  const avisosLotes: string[] = [];
  for (const x of selectedLotBreakdowns) {
    const b = x.breakdown;
    if (!b) continue;
    if (b.measuredHumidityPct !== null && b.humidityPct < b.measuredHumidityPct - 1e-9) {
      avisosLotes.push(`${b.code}: descuentas ${b.humidityPct}% de humedad y en la recepción se midió ${b.measuredHumidityPct}%. Se le pagará más de lo que indica la medición.`);
    }
    if (b.measuredImpurityPct !== null && b.impurityPct < b.measuredImpurityPct - 1e-9) {
      avisosLotes.push(`${b.code}: descuentas ${b.impurityPct}% de impurezas y en la recepción se midió ${b.measuredImpurityPct}%. Se le pagará más de lo que indica la medición.`);
    }
    if (b.lotFixedPrice !== null && Math.abs(b.lotFixedPrice - b.avgCost) > 0.00005) {
      avisosLotes.push(`${b.code}: tiene un precio fijado de $${b.lotFixedPrice.toFixed(4)}/kg, pero se liquida a $${b.avgCost.toFixed(4)}/kg (el precio del lote). La fijación es solo un registro informativo: no cambia lo que se paga. Revisa que el precio liquidado sea el acordado con el proveedor.`);
    }
  }

  // Anticipo a descontar: lo propuesto (todo el saldo, sin cubrir la liquidación entera) o lo que la persona escribió.
  const anticipoPropuesto = round2(Math.max(0, Math.min(saldoAnticipo, totalAmount - 0.01)));
  const anticipo = anticipoEditado ? (Number(anticipoTexto) || 0) : anticipoPropuesto;
  const aPagar = round2(totalAmount - anticipo);
  const sumaPlan = round2(plan.reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const planCuadra = Math.abs(sumaPlan - aPagar) <= 0.005;

  function setPlanRow(i: number, campo: 'method' | 'amount', valor: string) {
    isDirty.current = true;
    setPlan((prev) => prev.map((p, j) => (j === i ? { ...p, [campo]: valor } : p)));
  }

  // Lo que impide guardar: se lista junto al botón («Falta: Proveedor, Periodo») y cada nombre lleva al campo.
  const dueDaysNum = Number(form.dueDays);
  const faltan: FaltaFormulario[] = [];
  if (!form.supplierId) faltan.push({ id: 'liq-proveedor', etiqueta: 'Proveedor' });
  if (!form.periodStart) faltan.push({ id: 'liq-desde', etiqueta: 'Inicio del periodo' });
  if (!form.periodEnd) faltan.push({ id: 'liq-hasta', etiqueta: 'Fin del periodo' });
  if (form.periodStart && form.periodEnd && form.periodStart > form.periodEnd) faltan.push({ id: 'liq-desde', etiqueta: 'Inicio posterior al fin', tipo: 'revisar' });
  if (form.dueDays === '' || !Number.isInteger(dueDaysNum) || dueDaysNum < 0 || dueDaysNum > 365) faltan.push({ id: 'liq-plazo', etiqueta: 'Plazo de pago (0 a 365 días)' });
  if (form.supplierId && !selectedLots.some((sl) => sl.lotId && Number(sl.quantity) > 0)) faltan.push({ id: 'liq-lote-0', etiqueta: 'elegir un lote y su cantidad' });

  async function handleSubmit() {
    if (!form.supplierId) { setError('El proveedor es requerido'); return; }
    if (!form.periodStart || !form.periodEnd) { setError('El periodo es requerido'); return; }
    if (form.periodStart > form.periodEnd) { setError('La fecha de inicio del periodo no puede ser posterior a la fecha fin'); return; }
    const dueDays = Number(form.dueDays);
    if (form.dueDays === '' || !Number.isInteger(dueDays) || dueDays < 0 || dueDays > 365) {
      setError('El plazo de pago debe ser un número entero de días entre 0 y 365');
      return;
    }
    if (selectedLots.length === 0 || selectedLots.every(sl => !sl.lotId)) {
      setError('Debe tener al menos un lote seleccionado');
      return;
    }
    const lotIds = selectedLots.filter(sl => sl.lotId).map(sl => sl.lotId);
    const uniqueLotIds = new Set(lotIds);
    if (lotIds.length !== uniqueLotIds.size) {
      setError('No puede seleccionar el mismo lote dos veces');
      return;
    }
    for (const sl of selectedLots) {
      if (!sl.lotId || !sl.quantity || Number(sl.quantity) <= 0) continue;
      const lot = allLots.find((l: any) => l.id === sl.lotId);
      if (lot && Number(sl.quantity) > lot.netWeight + 0.001) {
        setError(`El lote ${lot.code} tiene ${lot.netWeight} kg disponibles, no puede seleccionar ${sl.quantity} kg`);
        return;
      }
    }
    if (totalAmount < 0.01) { setError('La liquidación sale en $0: revisa que el lote tenga precio (se define en la recepción), la cantidad y los descuentos'); return; }
    if (anticipo < 0 || Math.abs(anticipo * 100 - Math.round(anticipo * 100)) > 1e-6) { setError('El anticipo debe ser un monto en dólares con máximo 2 decimales'); return; }
    if (anticipo > saldoAnticipo + 0.005) { setError(`El anticipo ($${anticipo.toFixed(2)}) supera el saldo disponible del proveedor ($${saldoAnticipo.toFixed(2)})`); return; }
    if (anticipo > 0 && aPagar < 0.01) { setError('El anticipo no puede cubrir toda la liquidación: deja algo por pagar (lo que sobre del anticipo queda para la próxima)'); return; }
    if (plan.length > 0) {
      if (plan.some((p) => !(Number(p.amount) > 0))) { setError('Cada forma de pago debe tener un monto mayor a cero (o quita la fila)'); return; }
      if (!planCuadra) { setError(`La forma de pago suma $${sumaPlan.toFixed(2)} y lo que se debe pagar es $${aPagar.toFixed(2)}: ajústala para que cuadre`); return; }
    }
    setSaving(true);
    setError('');
    try {
      // Los totales y el monto los calcula el servidor; aquí solo se envía qué lotes y qué
      // descuentos se aplican a cada uno, el anticipo y la forma de pago prevista.
      const result = await createSettlement({
        date: form.date,
        supplierId: Number(form.supplierId),
        periodStart: form.periodStart,
        periodEnd: form.periodEnd,
        dueDays,
        advanceApplied: anticipo > 0 ? round2(anticipo) : undefined,
        paymentPlan: plan.length > 0 ? plan.map((p) => ({ method: p.method, amount: round2(Number(p.amount)) })) : undefined,
        lots: selectedLots.filter(sl => sl.lotId && Number(sl.quantity) > 0).map(sl => ({
          lotId: sl.lotId,
          quantity: Number(sl.quantity),
          humidityPct: sl.humidityPct ?? undefined,
          impurityPct: sl.impurityPct ?? undefined,
          ratingPct: sl.ratingPct ?? undefined,
          qualityPunishment: castigoKg(sl),
        })),
      });
      isDirty.current = false;
      onCreated(result.id);
    } catch (err: any) {
      console.error(err);
      setError(apiErrorMessage(err, 'No se pudo crear la liquidación. Revisa los datos e inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  const opcionesProveedor = suppliers.map((s) => ({ value: String(s.id), label: s.name, detalle: s.idNumber ? `${etiquetaTipoId(s.idType)} ${s.idNumber}` : 'Sin identificación' }));
  const hayCifras = selectedLotBreakdowns.length > 0;
  const nombreProveedor = suppliers.find((s) => String(s.id) === form.supplierId)?.name ?? '';
  // Descuentos de peso por motivo, para mostrarlos claros por lote y en el total (M8).
  const totalPesoLotes = selectedLotBreakdowns.reduce((s, x) => s + (x.breakdown?.grossWeight || 0), 0);
  const totalHumedadKg = round4(selectedLotBreakdowns.reduce((s, x) => s + (x.breakdown?.humidityDiscountKg || 0), 0));
  const totalImpurezasKg = round4(selectedLotBreakdowns.reduce((s, x) => s + (x.breakdown?.impurityDiscountKg || 0), 0));
  const totalCalificacionKg = round4(selectedLotBreakdowns.reduce((s, x) => s + (x.breakdown?.ratingDiscountKg || 0), 0));
  const pctDe = (kg: number) => (totalPesoLotes > 0 ? (kg / totalPesoLotes) * 100 : 0);
  /** «12.5 kg» (sin signo, igual que en el detalle de la liquidación), o «0 kg» cuando no hay descuento. */
  const kgTxt = (kg: number, dec = 2) => (Math.round(kg * 10 ** dec) / 10 ** dec > 0 ? `${formatKg(kg, dec)}` : '0 kg');

  const resumen = (
    <>
      <ResumenItem etiqueta="Peso a pagar" valor={hayCifras ? `${formatKg(totalNetWeight)}` : '—'} />
      <ResumenItem etiqueta="Descuentos" valor={hayCifras ? kgTxt(totalDiscountKg) : '—'} />
      <ResumenItem etiqueta="A pagar" valor={hayCifras ? formatMoney(aPagar) : '—'} fuerte={hayCifras && aPagar > 0} />
    </>
  );

  return (
    <>
      <FormModal
        title="Nueva liquidación"
        tamano="lg"
        className="cc-modal cc-liq-modal"
        onClose={cerrar}
        onSubmit={handleSubmit}
        submitLabel="Crear liquidación"
        saving={saving}
        error={error}
        faltan={loading ? [] : faltan}
        resumen={resumen}
      >
        {nextIdCode && (
          <p className="cc-ayuda" style={{ fontSize: '0.82rem' }}>
            Al guardar se crea la liquidación <Codigo>{nextIdCode}</Codigo>. Queda por aprobar: la cuenta por pagar nace cuando un gerente la aprueba.
          </p>
        )}
        {loading ? (
          <div className="loading-state">Cargando proveedores…</div>
        ) : (
          <>
            <Seccion titulo="Proveedor y periodo">
              <Rejilla>
                <Campo etiqueta="Proveedor" htmlFor="liq-proveedor" obligatorio ancho={8}>
                  <SelectorCacao
                    id="liq-proveedor"
                    value={form.supplierId}
                    options={opcionesProveedor}
                    onChange={(v) => setField('supplierId', String(v))}
                    placeholder="Busca por nombre o RUC / cédula"
                    sinOpciones="No hay proveedores: créalos en Proveedores"
                  />
                </Campo>
                <Campo etiqueta="Fecha" obligatorio ancho={4}>
                  <DateInput value={form.date} onChange={(v) => setField('date', v)} />
                </Campo>
                <Campo etiqueta="Periodo desde" htmlFor="liq-desde" obligatorio ancho={4}>
                  <DateInput id="liq-desde" value={form.periodStart} onChange={(v) => { setPeriodoManual(true); setField('periodStart', v); }} />
                </Campo>
                <Campo etiqueta="Periodo hasta" htmlFor="liq-hasta" obligatorio ancho={4}>
                  <DateInput id="liq-hasta" value={form.periodEnd} onChange={(v) => { setPeriodoManual(true); setField('periodEnd', v); }} />
                </Campo>
                <Campo etiqueta="Plazo de pago (días)" htmlFor="liq-plazo" obligatorio ancho={4}>
                  <input id="liq-plazo" type="number" min="0" max="365" step="1" value={form.dueDays} onChange={(e) => setField('dueDays', e.target.value)} />
                </Campo>
              </Rejilla>
            </Seccion>

            <Seccion
              titulo="Lotes a liquidar"
              nota={form.supplierId ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
                  {`${availableLots.length} ${availableLots.length === 1 ? 'lote disponible' : 'lotes disponibles'}`}
                  <span className="cc-precio-unidad" role="group" aria-label="Unidad de los precios" title="Unidad en que se muestran los precios y se escribe la rebaja de precio">
                    <button type="button" aria-pressed={unidad === 'QQ'} onClick={() => cambiarUnidad('QQ')}>$/qq</button>
                    <button type="button" aria-pressed={unidad === 'KG'} onClick={() => cambiarUnidad('KG')}>$/kg</button>
                  </span>
                </span>
              ) : undefined}
            >
              {!form.supplierId ? (
                <p className="cc-nota">Elige un proveedor para ver sus lotes disponibles.</p>
              ) : (
                <div className="cc-filas">
                  {selectedLots.length > 0 && (
                    <div className="cp-lote-fila cp-lote-fila--cab" aria-hidden>
                      <span>Lote</span><span>Cantidad (kg)</span><span /><span />
                    </div>
                  )}
                  {selectedLots.map((sl, i) => {
                    const lot = allLots.find((l: any) => l.id === sl.lotId);
                    const isDuplicate = !!sl.lotId && selectedLots.filter(s => s.lotId === sl.lotId).length > 1;
                    const exceeds = lot && Number(sl.quantity) > lot.netWeight + 0.001;
                    return (
                      <div key={i} className="cp-lote-fila">
                        <div className="form-group">
                          <SelectorCacao id={`liq-lote-${i}`} aria-label={`Lote ${i + 1}`} invalido={isDuplicate || !!exceeds} value={sl.lotId} placeholder="Seleccionar lote…"
                            sinOpciones="No hay lotes por liquidar"
                            options={availableLots
                              .filter((l: any) => !selectedLots.some((s, si) => si !== i && s.lotId === l.id))
                              .map((l: any) => {
                                // Se reconoce por la guía y el proveedor, no solo por el código del lote.
                                const nombre = l.guias.length > 0 ? `${l.code} · Guía ${l.guias.join(', ')}` : l.code;
                                return l.averageCost > 0
                                  ? { value: l.id, label: nombre, detalle: `${nombreProveedor} · ${formatKg(l.netWeight)} por liquidar · ${precioTxt(l.averageCost)}` }
                                  : { value: l.id, label: nombre, deshabilitada: true, motivo: `${nombreProveedor} · Sin precio: ponlo en Recepciones → Poner precio` };
                              })}
                            onChange={(v) => updateLot(i, 'lotId', String(v))} />
                        </div>
                        <div className="form-group">
                          <input type="number" step="0.0001" min="0" max={lot?.netWeight || 99999} placeholder="Cantidad en kg" aria-label={`Cantidad del lote ${i + 1} en kg`} className={exceeds ? 'input-error' : undefined} value={sl.quantity} onChange={(e) => updateLot(i, 'quantity', e.target.value)} />
                        </div>
                        {lot ? <button type="button" className="btn-secondary" onClick={() => updateLot(i, 'quantity', String(round4(lot.netWeight)))} title="Liquidar todo lo que queda de este lote">Usar todo</button> : <span />}
                        <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} onClick={() => removeLot(i)} title="Quitar lote" aria-label={`Quitar el lote ${i + 1}`}><Trash2 size={14} /></button>
                        {isDuplicate && <p className="cp-fila-error">Este lote ya está en otra fila.</p>}
                        {exceeds && <p className="cp-fila-error">Excede lo disponible: {formatKg(lot.netWeight)}.</p>}
                      </div>
                    );
                  })}
                  <button type="button" className="btn-secondary cc-agregar" onClick={addLot}><Plus size={14} aria-hidden /> Agregar lote</button>
                  {selectedLots.length === 0 && availableLots.length === 0 && (
                    <p className="cc-nota">Este proveedor no tiene lotes por liquidar en ese periodo.</p>
                  )}
                </div>
              )}
            </Seccion>

            {hayCifras && (
              <Seccion titulo="Descuentos por lote" nota="Editables; el borde ámbar marca lo que cambiaste">
                <p className="cc-nota" style={{ marginBottom: 10 }}>
                  Solo se paga el cacao seco y limpio: del peso recibido se descuentan la humedad, las impurezas y la calificación. La humedad se descuenta por completo: con 8 % se restan 8 kg por cada 100 kg, porque es agua y no se paga como cacao. Se propone lo que midió la báscula en cada entrega; solo si no hubo medición se usa el porcentaje de la calidad.
                </p>
                <div className="cp-lotes-tabla-caja">
                  <table className="cp-lotes-tabla">
                    <thead>
                      <tr>
                        <th>Lote</th>
                        <th className="cc-num">Peso neto (kg)<Ayuda texto="Lo que pesó el lote en la báscula (bruto menos tara), antes de descontar humedad, impurezas y calificación." /></th>
                        <th className="cc-num">Humedad %</th>
                        <th className="cc-num">Impurezas %</th>
                        <th className="cc-num">Calificación %<Ayuda texto="Porcentaje del peso que no se paga por la calidad del grano." /></th>
                        <th className="cc-num">Rebaja de precio {unidad === 'QQ' ? '$/qq' : '$/kg'}<Ayuda texto={`Rebaja por calidad: se resta del precio por ${unidad === 'QQ' ? 'quintal' : 'kilo'} con el que se paga el lote.`} /></th>
                        <th className="cc-num" title="Suma de lo que se descuenta del peso por humedad, impurezas y calificación">Descontado</th>
                        <th className="cc-num">Peso a pagar<Ayuda texto="Peso neto de la báscula menos los descuentos: es el peso por el que se paga." /></th>
                        <th className="cc-num" title="Peso a pagar × precio del lote">Subtotal</th>
                        <th><span className="visually-hidden">Restablecer</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedLotBreakdowns.map(({ breakdown: b, index: i }) => b && (
                        <tr key={i}>
                          <td>
                            <Codigo>{b.code}</Codigo>
                            <span className="cp-celda-pie" style={{ textAlign: 'left' }}>{b.qualityName}</span>
                          </td>
                          <td className="cc-num" data-etq="Peso neto (kg)">
                            {formatKg(b.grossWeight)}
                            {b.origQty && <span className="cp-celda-pie">{b.origQty.value} {b.origQty.abbr}</span>}
                          </td>
                          <td className="cc-num" data-etq="Humedad %">
                            <div className="cp-celda-input">
                              <input type="number" step="0.1" min="0" max="30" aria-label={`Humedad % del lote ${b.code}`} value={b.humidityPct}
                                className={b.humidityPct !== b.defaultHumidityPct ? 'cp-cambiado' : undefined}
                                onChange={(e) => updateLot(i, 'humidityPct', parseFloat(e.target.value) || 0)} />
                            </div>
                            <span className="cp-celda-pie cp-celda-pie--kg">{kgTxt(b.humidityDiscountKg)}</span>
                            <span className="cp-celda-pie" title={b.measuredHumidityPct !== null ? 'Lo que se midió en la recepción (ticket de la báscula)' : `Esta recepción no trae medición: se usa el porcentaje de la calidad (${b.qualityHumidityPct}%)`}>{b.measuredHumidityPct !== null ? `Medido ${b.measuredHumidityPct}%` : `Calidad ${b.qualityHumidityPct}%`}</span>
                          </td>
                          <td className="cc-num" data-etq="Impurezas %">
                            <div className="cp-celda-input">
                              <input type="number" step="0.1" min="0" max="20" aria-label={`Impurezas % del lote ${b.code}`} value={b.impurityPct}
                                className={b.impurityPct !== b.defaultImpurityPct ? 'cp-cambiado' : undefined}
                                onChange={(e) => updateLot(i, 'impurityPct', parseFloat(e.target.value) || 0)} />
                            </div>
                            <span className="cp-celda-pie cp-celda-pie--kg">{kgTxt(b.impurityDiscountKg)}</span>
                            <span className="cp-celda-pie" title={b.measuredImpurityPct !== null ? 'Lo que se midió en la recepción (ticket de la báscula)' : `Esta recepción no trae medición: se usa el porcentaje de la calidad (${b.qualityImpurityPct}%)`}>{b.measuredImpurityPct !== null ? `Medido ${b.measuredImpurityPct}%` : `Calidad ${b.qualityImpurityPct}%`}</span>
                          </td>
                          <td className="cc-num" data-etq="Calificación %">
                            <div className="cp-celda-input">
                              <input type="number" step="0.01" min="0" max="99" aria-label={`Calificación % del lote ${b.code}`} value={b.ratingPct}
                                className={b.ratingPct !== b.defaultRatingPct ? 'cp-cambiado' : undefined}
                                onChange={(e) => updateLot(i, 'ratingPct', parseFloat(e.target.value) || 0)} />
                            </div>
                            <span className="cp-celda-pie cp-celda-pie--kg">{kgTxt(b.ratingDiscountKg)}</span>
                            <span className="cp-celda-pie" title="Lo que trae el ticket de la recepción">Ticket {b.defaultRatingPct}%</span>
                          </td>
                          <td className="cc-num" data-etq={`Rebaja de precio ${unidad === 'QQ' ? '$/qq' : '$/kg'}`}>
                            <div className="cp-celda-input">
                              <input type="number" inputMode="decimal" step={unidad === 'QQ' ? '0.01' : '0.0001'} min="0" aria-label={`Rebaja de precio en dólares por ${unidad === 'QQ' ? 'quintal' : 'kilo'} del lote ${b.code}`} value={selectedLots[i]?.punishmentText ?? ''}
                                className={b.qualityPunishment > 0 ? 'cp-cambiado' : undefined}
                                onChange={(e) => updateLot(i, 'punishmentText', e.target.value)} />
                            </div>
                            <span className="cp-celda-pie" title={`${precioEnAmbas(b.effectiveCost, unidad)}`}>Precio {precioPactadoPartes(b.effectiveCost, unidad, b.avgCost).principal} <span className="cc-sub">{precioPactadoPartes(b.effectiveCost, unidad, b.avgCost).secundario}</span></span>
                          </td>
                          <td className="cc-num" data-etq="Descontado">
                            {kgTxt(b.totalDiscountKg)}
                            <span className="cp-celda-pie">{formatNum(b.grossWeight > 0 ? (b.totalDiscountKg / b.grossWeight) * 100 : 0)}%</span>
                          </td>
                          <td className="cc-num" data-etq="Peso a pagar">
                            <strong>{formatKg(b.netWeightAfterDiscount)}</strong>
                          </td>
                          <td className="cc-num" data-etq="Subtotal"><strong>{formatMoney(b.lotAmount)}</strong></td>
                          <td className="cp-celda-accion">
                            <button type="button" className="btn-secondary icon-btn cp-restablecer" onClick={() => resetDiscounts(i)} title="Volver a lo medido en la recepción" aria-label={`Restablecer los descuentos del lote ${b.code}`}>
                              <RotateCcw size={13} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    {selectedLotBreakdowns.length > 1 && (
                      <tfoot>
                        <tr>
                          <td>Total</td>
                          <td className="cc-num" data-etq="Peso neto (kg)">{formatKg(totalPesoLotes)}</td>
                          <td className="cc-num" data-etq="Humedad %">{kgTxt(totalHumedadKg)}<span className="cp-celda-pie">{formatNum(pctDe(totalHumedadKg))}%</span></td>
                          <td className="cc-num" data-etq="Impurezas %">{kgTxt(totalImpurezasKg)}<span className="cp-celda-pie">{formatNum(pctDe(totalImpurezasKg))}%</span></td>
                          <td className="cc-num" data-etq="Calificación %">{kgTxt(totalCalificacionKg)}<span className="cp-celda-pie">{formatNum(pctDe(totalCalificacionKg))}%</span></td>
                          <td className="cp-tfoot-vacio" aria-hidden />
                          <td className="cc-num" data-etq="Descontado">{kgTxt(totalDiscountKg)}<span className="cp-celda-pie">{formatNum(pctDe(totalDiscountKg))}%</span></td>
                          <td className="cc-num" data-etq="Peso a pagar">{formatKg(totalNetWeight)}</td>
                          <td className="cc-num" data-etq="Subtotal">{formatMoney(totalAmount)}</td>
                          <td aria-hidden />
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
                <dl className="cp-leyenda">
                  <div><dt>Medido · Calidad · Ticket</dt><dd>bajo cada porcentaje se ve su origen: lo medido en la báscula, el valor de la calidad (si no hubo medición) o la calificación del ticket.</dd></div>
                  <div><dt>Calificación %</dt><dd>porcentaje del peso que se descuenta según el ticket; sin ticket, 0%.</dd></div>
                  <div><dt>Rebaja de precio {unidad === 'QQ' ? '$/qq' : '$/kg'}</dt><dd>baja el precio de cada {unidad === 'QQ' ? 'quintal' : 'kilo'}, no el peso.</dd></div>
                </dl>
                {avisosLotes.length > 0 && (
                  <div role="note" className="cc-aviso" style={{ marginTop: 12, marginBottom: 0, display: 'block' }}>
                    <strong>Revisa antes de crear</strong>
                    <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                      {avisosLotes.map((a, k) => <li key={k}>{a}</li>)}
                    </ul>
                  </div>
                )}
              </Seccion>
            )}

            {form.supplierId && totalAmount > 0 && (
              <>
                <Seccion titulo="Anticipo">
                  <Rejilla>
                    <Calculado etiqueta="Valor del cacao" valor={formatMoney(totalAmount)} ancho={4} />
                    <Campo
                      etiqueta="Anticipo a descontar ($)" htmlFor="liq-anticipo" ancho={4}
                      ayuda={saldoAnticipo > 0
                        ? `Saldo del proveedor: ${formatMoney(saldoAnticipo)}. Se propone descontarlo todo; puedes bajarlo.`
                        : 'Este proveedor no tiene anticipos por descontar.'}
                    >
                      <input
                        id="liq-anticipo"
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        disabled={saldoAnticipo <= 0}
                        value={anticipoEditado ? anticipoTexto : (anticipoPropuesto > 0 ? String(anticipoPropuesto) : '')}
                        placeholder="0.00"
                        onChange={(e) => { isDirty.current = true; setAnticipoEditado(true); setAnticipoTexto(e.target.value); }}
                      />
                    </Campo>
                    <Calculado etiqueta="A pagar (descontado el anticipo)" valor={formatMoney(aPagar)} ancho={4} />
                  </Rejilla>
                </Seccion>

                <Seccion titulo="Forma de pago prevista" nota="Opcional; el pago real se registra en Cuentas por pagar">
                  <div className="cc-filas">
                    {plan.map((p, i) => (
                      <div key={i} className="cp-plan-fila">
                        <div className="form-group">
                          <SelectorCacao value={p.method} aria-label="Forma de pago" options={METODOS_PLAN.map((m) => ({ value: m.value, label: m.label }))}
                            onChange={(v) => setPlanRow(i, 'method', String(v))} />
                        </div>
                        <div className="form-group">
                          <input type="number" inputMode="decimal" step="0.01" min="0" placeholder="Monto en $" value={p.amount} onChange={(e) => setPlanRow(i, 'amount', e.target.value)} aria-label="Monto de esta forma de pago" />
                        </div>
                        <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} onClick={() => { isDirty.current = true; setPlan(plan.filter((_, j) => j !== i)); }} title="Quitar forma de pago" aria-label="Quitar forma de pago"><Trash2 size={14} /></button>
                      </div>
                    ))}
                    <button type="button" className="btn-secondary cc-agregar" onClick={() => { isDirty.current = true; setPlan([...plan, { method: 'TRANSFER', amount: plan.length === 0 ? String(aPagar > 0 ? aPagar : '') : '' }]); }}>
                      <Plus size={14} aria-hidden /> Agregar forma de pago
                    </button>
                    {plan.length > 0 && (
                      <p className={`cp-plan-estado ${planCuadra ? 'cp-plan-estado--ok' : 'cp-plan-estado--mal'}`}>
                        {planCuadra
                          ? `Cuadra: suma ${formatMoney(sumaPlan)}.`
                          : `Suma ${formatMoney(sumaPlan)}: ${sumaPlan < aPagar ? 'faltan' : 'sobran'} ${formatMoney(Math.abs(round2(aPagar - sumaPlan)))} para llegar a ${formatMoney(aPagar)}.`}
                      </p>
                    )}
                  </div>
                </Seccion>
              </>
            )}
          </>
        )}
      </FormModal>
      {confirmarSalir && (
        <ConfirmDialog
          title="¿Descartar la liquidación?"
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
