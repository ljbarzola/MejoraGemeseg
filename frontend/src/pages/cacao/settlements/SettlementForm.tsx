import '../../../components/common/select-flecha.css';
import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { getSuppliers, getAvailableLots, createSettlement, getNextSettlementId, getCacaoConfig, getSupplierAdvances } from '../../../services/cacao.service';
import { useCacaoUnidades } from '../useCacaoUnidades';
import DateInput from '../../../components/common/DateInput';
import ErrorBanner from '../../../components/common/ErrorBanner';
import { apiErrorMessage } from '../utils';
import { Trash2 } from 'lucide-react';
import { ABREVIATURA_UNIDAD as UNIT_ABBR } from '../useCacaoUnidades';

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
  qualityPunishment: number;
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

export default function SettlementForm() {
  const { factor: factorUnidad } = useCacaoUnidades();
  const navigate = useNavigate();
  const location = useLocation();
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [allLots, setAllLots] = useState<any[]>([]);
  const [availableLots, setAvailableLots] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [createdId, setCreatedId] = useState<number | null>(null);
  const [nextIdCode, setNextIdCode] = useState<string | null>(null);
  const [form, setForm] = useState({
    date: getTodayLocal(),
    supplierId: '',
    periodStart: '',
    periodEnd: '',
    dueDays: '',
  });
  const [selectedLots, setSelectedLots] = useState<LotSelection[]>([]);
  // Anticipos: saldo disponible del proveedor y lo que se descuenta. Mientras la persona no lo toque, se
  // propone descontar todo el saldo (sin pasar de lo que se le debe); si lo edita, se respeta lo suyo.
  const [saldoAnticipo, setSaldoAnticipo] = useState(0);
  const [anticipoTexto, setAnticipoTexto] = useState('');
  const [anticipoEditado, setAnticipoEditado] = useState(false);
  // Forma de pago prevista (opcional): si se llena, tiene que sumar lo que se debe pagar.
  const [plan, setPlan] = useState<{ method: string; amount: string }[]>([]);
  const isDirty = useRef(false);
  const [showUnsaved, setShowUnsaved] = useState(false);
  const pendingNav = useRef<(() => void) | null>(null);

  useEffect(() => {
    Promise.all([getSuppliers(), getNextSettlementId(), getCacaoConfig()])
      .then(([s, nid, cfg]) => {
        setSuppliers(s);
        setNextIdCode(nid.code);
        // El plazo de pago arranca con el que la empresa configuró; esta liquidación puede cambiarlo.
        setForm((prev) => ({ ...prev, dueDays: String(cfg.plazoPagoDias) }));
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
        setAllLots(data.map((l) => ({
          id: l.id,
          code: l.code,
          status: l.status,
          netWeight: l.availableKg,
          averageCost: l.averageCost,
          quality: l.quality,
          receptions: [{ date: l.firstReceptionDate, unitOfMeasure: l.unitOfMeasure }],
          // Lo medido en la báscula (de ahí sale el descuento propuesto) y el precio fijado, si hay.
          measured: l.measured ?? null,
          fixedPrice: l.fixedPrice ?? null,
        })));
      })
      .catch((err) => { if (!cancelled) { setAllLots([]); setError(apiErrorMessage(err, 'No se pudieron cargar los lotes del proveedor')); } });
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
    if (form.periodStart && form.periodEnd) {
      const start = new Date(form.periodStart);
      const end = new Date(form.periodEnd);
      filtered = filtered.filter((lot: any) => {
        const lotDate = lot.receptions?.[0]?.date ? new Date(lot.receptions[0].date) : null;
        return lotDate && lotDate >= start && lotDate <= end;
      });
    }
    setAvailableLots(filtered);
  }, [form.supplierId, form.periodStart, form.periodEnd, allLots]);

  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (isDirty.current) { e.preventDefault(); }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  function setField(field: string, value: string) {
    isDirty.current = true;
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function confirmNavigate(go: () => void) {
    if (isDirty.current) {
      pendingNav.current = go;
      setShowUnsaved(true);
    } else {
      go();
    }
  }

  function addLot() {
    isDirty.current = true;
    setSelectedLots([...selectedLots, { lotId: 0, quantity: '', humidityPct: null, impurityPct: null, ratingPct: null, qualityPunishment: 0 }]);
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
        updated[index].qualityPunishment = 0;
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
      updated[index].qualityPunishment = 0;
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
    const totalDiscount = round4(humidityDiscount + impurityDiscount + ratingDiscount);
    const netWeightAfterDiscount = round4(qty - totalDiscount);
    const avgCost = lot.averageCost || 0;
    const punishment = sl.qualityPunishment || 0;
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

  const totalGrossWeight = selectedLotBreakdowns.reduce((sum, x) => sum + (x.breakdown?.grossWeight || 0), 0);
  const totalDiscountKg = selectedLotBreakdowns.reduce((sum, x) => sum + (x.breakdown?.totalDiscountKg || 0), 0);
  const totalNetWeight = selectedLotBreakdowns.reduce((sum, x) => sum + (x.breakdown?.netWeightAfterDiscount || 0), 0);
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
          qualityPunishment: sl.qualityPunishment || 0,
        })),
      });
      isDirty.current = false;
      setCreatedId(result.id);
    } catch (err: any) {
      setError(apiErrorMessage(err, 'No se pudo crear la liquidación. Revisa los datos e inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  if (loading) return <div className="loading-state">Cargando datos...</div>;

  if (createdId) {
    return (
      <div className="page-container">
        <div className="page-header-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button className="cacao-back-btn" onClick={() => navigate('/cacao/settlements')}>← Volver</button>
            <div>
              <p className="page-eyebrow">CACAO</p>
              <h1>Liquidación Creada</h1>
            </div>
          </div>
        </div>
        <div className="page-card" style={{ textAlign: 'center', padding: '40px' }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>✅</div>
          <h2 style={{ fontSize: '22px', fontWeight: 700, color: '#276749', marginBottom: '8px' }}>Liquidación creada exitosamente</h2>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#6b46c1', fontFamily: 'monospace', marginBottom: '12px' }}>LIQ-{String(createdId).padStart(4, '0')}</div>
          <p style={{ fontSize: '13px', color: '#718096', marginBottom: '24px' }}>Queda por aprobar. La cuenta por pagar se genera cuando un gerente la apruebe.</p>
          <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
            <button className="btn-secondary" onClick={() => navigate('/cacao/settlements')}>Ver Liquidaciones</button>
            <button className="auth-btn" onClick={() => navigate(`/cacao/settlements/${createdId}`, { state: { from: '/cacao/settlements' } })}>Ver Detalle</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page-container">
      <div className="page-header-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button className="cacao-back-btn" onClick={() => confirmNavigate(() => navigate(location.state?.from || '/cacao/settlements'))}>← Volver</button>
          <div>
            <p className="page-eyebrow">CACAO</p>
            <h1>Nueva Liquidación</h1>
          </div>
        </div>
      </div>

      <div className="page-card">
        <div className="cacao-form">
          <ErrorBanner mensaje={error} />

          {nextIdCode && (
            <div style={{ padding: '16px 20px', backgroundColor: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
              <span style={{ fontSize: '20px' }}>📋</span>
              <div>
                <div style={{ fontSize: '12px', color: '#2b6cb0', fontWeight: 600, textTransform: 'uppercase' }}>Liquidación que se asignará</div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: '#2c5282', fontFamily: 'monospace' }}>{nextIdCode}</div>
              </div>
            </div>
          )}

          <div className="form-section-title">Datos Generales</div>
          <div className="form-row">
            <div className="form-group">
              <label>Fecha *</label>
              <DateInput value={form.date} onChange={(v) => setField('date', v)} />
            </div>
            <div className="form-group">
              <label htmlFor="liq-1">Proveedor *</label>
              <select id="liq-1" className="select-flecha" value={form.supplierId} onChange={(e) => setField('supplierId', e.target.value)}>
                <option value="">Seleccionar proveedor...</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}{s.idNumber ? ` · ${s.idNumber}` : ''}</option>)}
              </select>
            </div>
          </div>

          <div className="form-section-title">Periodo</div>
          <div className="form-row">
            <div className="form-group">
              <label>Fecha Inicio *</label>
              <DateInput value={form.periodStart} onChange={(v) => setField('periodStart', v)} />
            </div>
            <div className="form-group">
              <label>Fecha Fin *</label>
              <DateInput value={form.periodEnd} onChange={(v) => setField('periodEnd', v)} />
            </div>
            <div className="form-group">
              <label htmlFor="liq-2">Plazo de pago (días) *</label>
              <input id="liq-2" type="number" min="0" max="365" step="1" value={form.dueDays} onChange={(e) => setField('dueDays', e.target.value)} />
            </div>
          </div>

          <div className="form-section-title">Lotes</div>
          {!form.supplierId ? (
            <div style={{ padding: '12px 16px', backgroundColor: '#f7fafc', borderRadius: '8px', fontSize: '13px', color: '#718096' }}>
              Seleccione un proveedor para ver sus lotes disponibles
            </div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <span style={{ fontSize: '13px', color: '#718096' }}>
                  {availableLots.length} lote(s) disponible(s) de este proveedor
                </span>
                <button className="btn-secondary" onClick={addLot}>+ Agregar Lote</button>
              </div>
              {selectedLots.map((sl, i) => {
                const lot = allLots.find((l: any) => l.id === sl.lotId);
                const isDuplicate = sl.lotId && selectedLots.filter(s => s.lotId === sl.lotId).length > 1;
                const exceeds = lot && Number(sl.quantity) > lot.netWeight + 0.001;
                return (
                  <div key={i} style={{ display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '10px' }}>
                    <select className="select-flecha" value={sl.lotId} onChange={(e) => updateLot(i, 'lotId', e.target.value)} style={{ flex: 2, borderColor: isDuplicate || exceeds ? '#e53e3e' : undefined }}>
                      <option value="">Seleccionar lote...</option>
                      {availableLots
                        .filter((l: any) => !selectedLots.some((s, si) => si !== i && s.lotId === l.id))
                        .map((l: any) => (
                          <option key={l.id} value={l.id}>{l.code} ({l.netWeight} kg por liquidar - ${l.averageCost.toFixed(2)}/kg)</option>
                        ))}
                    </select>
                    <input type="number" step="0.0001" min="0" max={lot?.netWeight || 99999} placeholder="Cantidad kg" value={sl.quantity} onChange={(e) => updateLot(i, 'quantity', e.target.value)} style={{ flex: 1, borderColor: exceeds ? '#e53e3e' : undefined }} />
                    {lot && <button type="button" className="btn-secondary" style={{ fontSize: '11px', padding: '4px 8px', whiteSpace: 'nowrap' }} onClick={() => updateLot(i, 'quantity', String(round4(lot.netWeight)))}>Usar todo</button>}
                    <button className="btn-secondary icon-btn" style={{ color: '#c53030' }} onClick={() => removeLot(i)} title="Quitar lote" aria-label="Quitar lote"><Trash2 size={14} /></button>
                    {isDuplicate && <span style={{ color: '#e53e3e', fontSize: '11px', fontWeight: 700 }}>Duplicado</span>}
                    {exceeds && <span style={{ color: '#e53e3e', fontSize: '11px', fontWeight: 700 }}>Excede {lot.netWeight}kg</span>}
                  </div>
                );
              })}
            </>
          )}

          {selectedLotBreakdowns.length > 0 && (
            <>
              <div className="form-section-title">Desglose por Lote (Descuentos Editables)</div>
              <div style={{ padding: '10px 14px', backgroundColor: '#fffbeb', border: '1px solid #f6e05e', borderRadius: '8px', fontSize: '12px', color: '#975a16', marginBottom: '12px' }}>
                <strong>💡</strong> Los descuentos de humedad e impurezas vienen prellenados con lo <strong>medido en la recepción</strong> (el ticket de pesaje); si un lote no trae medición, con los de su calidad. Debajo de cada casilla se ve de dónde viene cada porcentaje y puedes editarlo por lote. La «Calificación %» es un solo porcentaje por ticket que también descuenta peso (viene del ticket). El «Castigo» es otra deducción, en $/kg. Peso neto = peso × (1 − humedad % − impurezas % − calificación %).
              </div>
              <div className="tasks-table-wrapper" style={{ overflowX: 'auto' }}>
                <table className="tasks-table">
                  <thead>
                    <tr>
                      <th>Lote</th>
                      <th>Calidad</th>
                      <th>Peso (kg)</th>
                      <th>Humedad %</th>
                      <th>Impurezas %</th>
                      <th>Calificación %</th>
                      <th>Castigo $/kg</th>
                      <th>Desc. Total</th>
                      <th>Peso Neto</th>
                      <th>Precio/kg</th>
                      <th>Subtotal</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedLotBreakdowns.map(({ breakdown: b, index: i }) => b && (
                      <tr key={i}>
                        <td style={{ fontFamily: 'monospace', fontWeight: 600 }}>{b.code}</td>
                        <td>{b.qualityName}</td>
                        <td>{b.grossWeight.toLocaleString()} kg</td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <input
                              type="number"
                              step="0.1"
                              min="0"
                              max="30"
                              value={b.humidityPct}
                              onChange={(e) => updateLot(i, 'humidityPct', parseFloat(e.target.value) || 0)}
                              style={{ width: '60px', padding: '4px 6px', fontSize: '12px', border: b.humidityPct !== b.defaultHumidityPct ? '2px solid #b7791f' : '1px solid #e2e8f0', borderRadius: '4px' }}
                            />
                            <span style={{ fontSize: '11px', color: '#718096' }}>%</span>
                          </div>
                          <div style={{ fontSize: '10px', color: '#a0aec0' }}>-{b.humidityDiscountKg.toFixed(1)} kg</div>
                          <div style={{ fontSize: '10px', color: '#718096' }}>{b.measuredHumidityPct !== null ? `Medido: ${b.measuredHumidityPct}%` : 'Sin medición'}<br />Calidad: {b.qualityHumidityPct}%</div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <input
                              type="number"
                              step="0.1"
                              min="0"
                              max="20"
                              value={b.impurityPct}
                              onChange={(e) => updateLot(i, 'impurityPct', parseFloat(e.target.value) || 0)}
                              style={{ width: '60px', padding: '4px 6px', fontSize: '12px', border: b.impurityPct !== b.defaultImpurityPct ? '2px solid #b7791f' : '1px solid #e2e8f0', borderRadius: '4px' }}
                            />
                            <span style={{ fontSize: '11px', color: '#718096' }}>%</span>
                          </div>
                          <div style={{ fontSize: '10px', color: '#a0aec0' }}>-{b.impurityDiscountKg.toFixed(1)} kg</div>
                          <div style={{ fontSize: '10px', color: '#718096' }}>{b.measuredImpurityPct !== null ? `Medido: ${b.measuredImpurityPct}%` : 'Sin medición'}<br />Calidad: {b.qualityImpurityPct}%</div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              max="99"
                              value={b.ratingPct}
                              onChange={(e) => updateLot(i, 'ratingPct', parseFloat(e.target.value) || 0)}
                              style={{ width: '68px', padding: '4px 6px', fontSize: '12px', border: b.ratingPct !== b.defaultRatingPct ? '2px solid #b7791f' : '1px solid #e2e8f0', borderRadius: '4px' }}
                            />
                            <span style={{ fontSize: '11px', color: '#718096' }}>%</span>
                          </div>
                          <div style={{ fontSize: '10px', color: '#a0aec0' }}>-{b.ratingDiscountKg.toFixed(1)} kg</div>
                          <div style={{ fontSize: '10px', color: '#718096' }}>Del ticket: {b.defaultRatingPct}%</div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontSize: '11px', color: '#718096' }}>$</span>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={b.qualityPunishment}
                              onChange={(e) => updateLot(i, 'qualityPunishment', parseFloat(e.target.value) || 0)}
                              style={{ width: '65px', padding: '4px 6px', fontSize: '12px', border: b.qualityPunishment > 0 ? '2px solid #e53e3e' : '1px solid #e2e8f0', borderRadius: '4px' }}
                            />
                          </div>
                        </td>
                        <td style={{ color: '#e53e3e', fontWeight: 600 }}>-{b.totalDiscountKg.toFixed(1)} kg</td>
                        <td style={{ fontWeight: 700 }}>{b.netWeightAfterDiscount.toFixed(1)} kg</td>
                        <td>
                          ${b.effectiveCost.toFixed(2)}
                          {b.qualityPunishment > 0 && <div style={{ fontSize: '10px', color: '#e53e3e' }}>(-${b.qualityPunishment} castigo)</div>}
                        </td>
                        <td style={{ fontWeight: 700, color: '#276749' }}>${b.lotAmount.toFixed(2)}</td>
                        <td>
                          <button
                            type="button"
                            onClick={() => resetDiscounts(i)}
                            title="Volver a lo medido en la recepción"
                            style={{ background: 'none', border: '1px solid #e2e8f0', borderRadius: '4px', padding: '4px 6px', cursor: 'pointer', fontSize: '11px', color: '#718096' }}
                          >
                            ↺
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {avisosLotes.length > 0 && (
                <div role="note" style={{ marginTop: '12px', padding: '10px 14px', backgroundColor: '#fffaf0', border: '1px solid #fbd38d', borderRadius: '8px', fontSize: '12px', color: '#7b341e' }}>
                  <div style={{ fontWeight: 700, marginBottom: '4px' }}>Revisa antes de crear</div>
                  <ul style={{ margin: 0, paddingLeft: '18px' }}>
                    {avisosLotes.map((a, k) => <li key={k}>{a}</li>)}
                  </ul>
                </div>
              )}
            </>
          )}

          {form.supplierId && totalAmount > 0 && (
            <>
              <div className="form-section-title">Anticipo y forma de pago</div>
              <div className="form-row" style={{ alignItems: 'flex-end' }}>
                <div className="form-group">
                  <label htmlFor="liq-anticipo">Anticipo a descontar ($)</label>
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
                  <span style={{ fontSize: '11px', color: '#718096' }}>
                    {saldoAnticipo > 0
                      ? `Saldo de anticipos de este proveedor: $${saldoAnticipo.toFixed(2)}. Se propone descontarlo todo; puedes bajarlo.`
                      : 'Este proveedor no tiene anticipos por descontar.'}
                  </span>
                </div>
                <div className="form-group">
                  <label>Lo que se debe pagar</label>
                  <div style={{ fontSize: '20px', fontWeight: 800, color: aPagar > 0 ? '#276749' : '#c53030' }}>${aPagar.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                </div>
              </div>

              <div style={{ marginTop: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <span style={{ fontSize: '13px', color: '#718096' }}>
                    Forma de pago prevista (opcional). Si la llenas, debe sumar lo que se debe pagar. El pago real se registra en Cuentas por pagar.
                  </span>
                  <button type="button" className="btn-secondary" onClick={() => { isDirty.current = true; setPlan([...plan, { method: 'TRANSFER', amount: plan.length === 0 ? String(aPagar > 0 ? aPagar : '') : '' }]); }}>+ Agregar forma de pago</button>
                </div>
                {plan.map((p, i) => (
                  <div key={i} style={{ display: 'flex', gap: '12px', alignItems: 'center', marginBottom: '8px' }}>
                    <select className="select-flecha" value={p.method} onChange={(e) => setPlanRow(i, 'method', e.target.value)} style={{ flex: 1 }} aria-label="Forma de pago">
                      {METODOS_PLAN.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </select>
                    <input type="number" inputMode="decimal" step="0.01" min="0" placeholder="Monto $" value={p.amount} onChange={(e) => setPlanRow(i, 'amount', e.target.value)} style={{ flex: 1 }} aria-label="Monto de esta forma de pago" />
                    <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} onClick={() => { isDirty.current = true; setPlan(plan.filter((_, j) => j !== i)); }} title="Quitar forma de pago" aria-label="Quitar forma de pago"><Trash2 size={14} /></button>
                  </div>
                ))}
                {plan.length > 0 && (
                  <div style={{ fontSize: '12px', fontWeight: 600, color: planCuadra ? '#276749' : '#c53030' }}>
                    {planCuadra
                      ? `Cuadra: suma $${sumaPlan.toFixed(2)}.`
                      : `Suma $${sumaPlan.toFixed(2)}: ${sumaPlan < aPagar ? 'faltan' : 'sobran'} $${Math.abs(round2(aPagar - sumaPlan)).toFixed(2)} para llegar a $${aPagar.toFixed(2)}.`}
                  </div>
                )}
              </div>
            </>
          )}

          <div style={{
            marginTop: '16px',
            padding: '20px 24px',
            backgroundColor: '#2d3748',
            borderRadius: '12px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '16px',
          }}>
            <div style={{ color: '#e2e8f0', fontSize: '14px' }}>
              <div>Peso Bruto Total</div>
              <div style={{ fontSize: '18px', fontWeight: 700 }}>{totalGrossWeight.toLocaleString()} kg</div>
            </div>
            <div style={{ color: '#fc8181', fontSize: '14px' }}>
              <div>Descuentos</div>
              <div style={{ fontSize: '18px', fontWeight: 700 }}>-{totalDiscountKg.toFixed(1)} kg</div>
            </div>
            <div style={{ color: '#e2e8f0', fontSize: '14px' }}>
              <div>Peso Neto</div>
              <div style={{ fontSize: '18px', fontWeight: 700 }}>{totalNetWeight.toFixed(1)} kg</div>
            </div>
            {anticipo > 0 && (
              <>
                <div style={{ color: '#e2e8f0', fontSize: '14px' }}>
                  <div>Valor del cacao</div>
                  <div style={{ fontSize: '18px', fontWeight: 700 }}>${totalAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                </div>
                <div style={{ color: '#fc8181', fontSize: '14px' }}>
                  <div>Anticipo descontado</div>
                  <div style={{ fontSize: '18px', fontWeight: 700 }}>-${round2(anticipo).toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
                </div>
              </>
            )}
            <div style={{ color: '#fff', fontSize: '14px' }}>
              <div>MONTO A PAGAR (estimado)</div>
              <div style={{ fontSize: '32px', fontWeight: 900, color: '#68d391' }}>${aPagar.toLocaleString('en-US', { minimumFractionDigits: 2 })}</div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: '10px', marginTop: '16px' }}>
            <button className="btn-secondary" onClick={() => confirmNavigate(() => navigate('/cacao/settlements'))}>Cancelar</button>
            <button className="auth-btn" onClick={handleSubmit} disabled={saving}>{saving ? 'Guardando...' : 'Crear Liquidación'}</button>
          </div>
        </div>
      </div>

      {showUnsaved && (
        <div className="unsaved-dialog-overlay" onClick={() => { setShowUnsaved(false); pendingNav.current = null; }}>
          <div className="unsaved-dialog" onClick={(e) => e.stopPropagation()}>
            <h3>Cambios sin guardar</h3>
            <p>Tienes datos sin guardar. ¿Qué deseas hacer?</p>
            <div className="unsaved-dialog-actions">
              <button className="btn-secondary" onClick={() => { setShowUnsaved(false); pendingNav.current = null; }}>Seguir editando</button>
              <button className="btn-danger" onClick={() => { isDirty.current = false; pendingNav.current?.(); setShowUnsaved(false); }}>Descartar</button>
              <button className="auth-btn" onClick={() => { setShowUnsaved(false); handleSubmit(); }}>Guardar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
