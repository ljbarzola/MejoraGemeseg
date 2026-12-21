import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { getClients, getLots, createShipment, getUnitConfig, getNextShipmentId, getCacaoConfig } from '../../../services/cacao.service';
import { apiErrorMessage } from '../utils';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import DateInput from '../../../components/common/DateInput';
import { Trash2 } from 'lucide-react';
import { ABREVIATURA_UNIDAD as UNIT_ABBR, NOMBRE_UNIDAD as UNIT_FULL, KG_POR_QUINTAL } from '../useCacaoUnidades';
import ErrorBanner from '../../../components/common/ErrorBanner';

// Toneladas, quintales y kilos son universales; el peso del saco es de cada empresa (Cacao → Configuración).
const UNIT_FACTORS: Record<string, number> = { TON: 1000, QQ: KG_POR_QUINTAL, KG: 1 };
function round4(n: number) { return Math.round(n * 10000) / 10000; }
function getTodayLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

export default function ShipmentForm() {
  const navigate = useNavigate();
  const location = useLocation();
  const [clients, setClients] = useState<any[]>([]);
  const [lots, setLots] = useState<any[]>([]);
  const [unitConfigs, setUnitConfigs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [createdId, setCreatedId] = useState<number | null>(null);
  const [nextIdCode, setNextIdCode] = useState<string | null>(null);
  const [form, setForm] = useState({
    date: getTodayLocal(),
    clientId: '',
    contractRef: '',
    unitOfMeasure: 'KG',
    salePrice: '',
    dueDays: '',
  });
  const [selectedLots, setSelectedLots] = useState<{ lotId: number; quantity: string; unitCost: number }[]>([]);
  const isDirty = useRef(false);
  const [showUnsaved, setShowUnsaved] = useState(false);
  const pendingNav = useRef<(() => void) | null>(null);
  const [confirmandoMargenNegativo, setConfirmandoMargenNegativo] = useState(false);

  useEffect(() => {
    Promise.all([getClients(), getLots({ status: 'OPEN' }), getUnitConfig(), getNextShipmentId(), getCacaoConfig()])
      .then(([c, l, uc, nid, cfg]) => {
        setClients(c);
        setLots(l);
        setUnitConfigs(uc);
        setNextIdCode(nid.code);
        // El plazo de cobro arranca con el que la empresa configuró; este embarque puede cambiarlo.
        setForm(prev => ({ ...prev, dueDays: String(cfg.plazoCobroDias) }));
      })
      .finally(() => setLoading(false));
  }, []);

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

  const kgPorSaco: number | null = unitConfigs.find((c: any) => c.isDefault)?.kgPerUnit ?? null;
  const getUnitFactor = () => {
    if (form.unitOfMeasure === 'SACO') return kgPorSaco ?? 1;
    return UNIT_FACTORS[form.unitOfMeasure] || 1;
  };

  const unitFactor = getUnitFactor();
  const totalWeightInUnit = selectedLots.reduce((sum, sl) => sum + (Number(sl.quantity) || 0), 0);
  const totalWeightKg = totalWeightInUnit * unitFactor;
  const totalCost = selectedLots.reduce((sum, sl) => sum + (Number(sl.quantity) || 0) * sl.unitCost * unitFactor, 0);
  const salePrice = Number(form.salePrice) || 0;
  const salePricePerKg = totalWeightKg > 0 ? (totalWeightInUnit * salePrice * unitFactor) / totalWeightKg : salePrice;
  const margin = totalWeightKg > 0 && salePrice > 0 ? ((salePricePerKg - (totalCost / totalWeightKg)) / (totalCost / totalWeightKg) * 100).toFixed(1) : '0';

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
      if (lot) {
        updated[index].unitCost = lot.averageCost;
      }
    } else {
      (updated[index] as any)[field] = value;
    }
    setSelectedLots(updated);
  }

  function removeLot(index: number) {
    isDirty.current = true;
    setSelectedLots(selectedLots.filter((_, i) => i !== index));
  }

  async function handleSubmit() {
    if (!form.clientId) { setError('El cliente es requerido'); return; }
    if (!form.contractRef.trim()) { setError('La referencia del contrato es requerida'); return; }
    if (!form.salePrice || Number(form.salePrice) <= 0) { setError('El precio de venta debe ser mayor a 0'); return; }
    if (selectedLots.length === 0) { setError('Debe agregar al menos un lote'); return; }
    const dueDays = Number(form.dueDays);
    if (form.dueDays === '' || !Number.isInteger(dueDays) || dueDays < 0 || dueDays > 365) { setError('El plazo de cobro debe ser un número entero de días entre 0 y 365'); return; }

    for (const sl of selectedLots) {
      if (!sl.lotId) { setError('Debe seleccionar un lote en todas las filas'); return; }
      if (!sl.quantity || Number(sl.quantity) <= 0) { setError('La cantidad de cada lote debe ser mayor a 0'); return; }
      const lot = lots.find((l) => l.id === sl.lotId);
      if (!lot) { setError(`Lote no encontrado`); return; }
      const quantityKg = Number(sl.quantity) * unitFactor;
      if (quantityKg > lot.netWeight + 0.001) {
        setError(`El lote ${lot.code} solo tiene ${lot.netWeight} kg disponibles. No puede enviar ${Number(sl.quantity)} ${UNIT_FULL[form.unitOfMeasure]} (${quantityKg.toFixed(0)} kg).`);
        return;
      }
    }

    if (Number(margin) < 0) {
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
      setCreatedId(result.id);
    } catch (err: any) {
      setError(apiErrorMessage(err, 'No se pudo crear el embarque. Revisa los datos e inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  if (loading) return <div className="loading-state">Cargando datos...</div>;

  if (createdId) {
    return (
      <div className="page-container">
        <div className="page-header-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <button className="cacao-back-btn" onClick={() => navigate('/cacao/shipments')}>← Volver</button>
            <div>
              <p className="page-eyebrow">CACAO</p>
              <h1>Embarque Creado</h1>
            </div>
          </div>
        </div>
        <div className="page-card" style={{ textAlign: 'center', padding: '40px' }}>
          <div style={{ fontSize: '48px', marginBottom: '16px' }}>✅</div>
          <h2 style={{ fontSize: '22px', fontWeight: 700, color: '#276749', marginBottom: '8px' }}>Embarque creado exitosamente</h2>
          <div style={{ fontSize: '28px', fontWeight: 800, color: '#2f855a', fontFamily: 'monospace', marginBottom: '24px' }}>EMB-{String(createdId).padStart(4, '0')}</div>
          <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
            <button className="btn-secondary" onClick={() => navigate('/cacao/shipments')}>Ver Embarques</button>
            <button className="auth-btn" onClick={() => navigate(`/cacao/shipments/${createdId}`, { state: { from: '/cacao/shipments' } })}>Ver Detalle</button>
          </div>
        </div>
      </div>
    );
  }

  const unitAbbr = UNIT_ABBR[form.unitOfMeasure] || 'kg';
  const isNotKg = form.unitOfMeasure !== 'KG';

  return (
    <div className="page-container">
      <div className="page-header-row">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button className="cacao-back-btn" onClick={() => confirmNavigate(() => navigate(location.state?.from || '/cacao/shipments'))}>← Volver</button>
          <div>
            <p className="page-eyebrow">CACAO</p>
            <h1>Nuevo Embarque</h1>
          </div>
        </div>
      </div>

      <div className="page-card">
        <div className="cacao-form">
          <ErrorBanner mensaje={error} />

          {nextIdCode && (
            <div style={{ padding: '16px 20px', backgroundColor: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: '10px', display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
              <span style={{ fontSize: '20px' }}>🚢</span>
              <div>
                <div style={{ fontSize: '12px', color: '#2b6cb0', fontWeight: 600, textTransform: 'uppercase' }}>Embarque que se asignará</div>
                <div style={{ fontSize: '22px', fontWeight: 800, color: '#2c5282', fontFamily: 'monospace' }}>{nextIdCode}</div>
              </div>
            </div>
          )}

          <div className="form-section-title">Datos del Embarque</div>
          <div className="form-row">
            <div className="form-group">
              <label>Fecha *</label>
              <DateInput value={form.date} onChange={(v) => setField('date', v)} />
            </div>
            <div className="form-group">
              <label htmlFor="emb-1">Cliente *</label>
              <select id="emb-1" value={form.clientId} onChange={(e) => setField('clientId', e.target.value)}>
                <option value="">Seleccionar...</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.idNumber ? ` · ${c.idNumber}` : ''}</option>)}
              </select>
            </div>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="emb-2">Referencia (Contrato) *</label>
              <input id="emb-2" type="text" placeholder="Ej: CNT-2026-005" value={form.contractRef} onChange={(e) => setField('contractRef', e.target.value)} />
            </div>
            <div className="form-group">
              <label htmlFor="emb-3">Unidad de Venta (salida) *</label>
              <select id="emb-3" value={form.unitOfMeasure} onChange={(e) => setField('unitOfMeasure', e.target.value)}>
                <option value="KG">Kilogramos (KG)</option>
                <option value="TON">Toneladas (T)</option>
                <option value="QQ">Quintales (100 lb = {KG_POR_QUINTAL.toFixed(2)} kg)</option>
                {kgPorSaco
                  ? <option value="SACO">Sacos ({kgPorSaco} kg)</option>
                  : <option value="SACO" disabled>Sacos (configura el peso del saco)</option>}
              </select>
            </div>
          </div>
          <div className="form-row">
            <div className="form-group" style={{ gridColumn: '1 / -1' }}>
              <label htmlFor="emb-4">Precio Venta ($/kg) *</label>
              <input id="emb-4" type="number" step="0.0001" min="0" value={form.salePrice} onChange={(e) => setField('salePrice', e.target.value)} />
              <div style={{ fontSize: '12px', color: '#718096', marginTop: '4px' }}>Precio por kilogramo, sin importar la unidad en que se embarca</div>
            </div>
            <div className="form-group">
              <label htmlFor="emb-5">Plazo de cobro (días) *</label>
              <input id="emb-5" type="number" min="0" max="365" step="1" value={form.dueDays} onChange={(e) => setField('dueDays', e.target.value)} />
              <div style={{ fontSize: '12px', color: '#718096', marginTop: '4px' }}>Arranca con el plazo de tu empresa (Cacao → Configuración)</div>
            </div>
          </div>

          <div className="form-section-title">Lotes (cantidades en {UNIT_FULL[form.unitOfMeasure]})</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
            <span style={{ fontSize: '13px', color: '#718096' }}>{selectedLots.length} lote(s) seleccionado(s) | Disponibles: {lots.length}</span>
            <button className="btn-secondary" onClick={addLot}>+ Agregar Lote</button>
          </div>
          {selectedLots.map((sl, i) => {
            const lot = lots.find((l) => l.id === sl.lotId);
            const quantityKg = round4((Number(sl.quantity) || 0) * unitFactor);
            const exceeds = lot && quantityKg > lot.netWeight + 0.001;
            const receptionUnit = lot?.receptions?.[0]?.unitOfMeasure;
            return (
              <div key={i} style={{ marginBottom: '12px' }}>
                <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                  <select value={sl.lotId} onChange={(e) => updateLot(i, 'lotId', e.target.value)} style={{ flex: 2, borderColor: exceeds ? '#e53e3e' : undefined }}>
                    <option value="">Seleccionar lote...</option>
                    {lots.map((l) => {
                      const recvUnit = l.receptions?.[0]?.unitOfMeasure;
                      // Solo se aclara cuando el lote entró en otra unidad; «= kg» a secas no decía nada.
                      const recvAbbr = recvUnit && recvUnit !== 'KG' ? UNIT_ABBR[recvUnit] || recvUnit : null;
                      return (
                        <option key={l.id} value={l.id}>
                          {l.code} ({l.netWeight.toLocaleString()} kg{recvAbbr ? `, recibido en ${recvAbbr}` : ''} - ${l.averageCost.toFixed(2)}/kg){l.quality?.isFixedPrice ? ' [Fijo]' : ''}
                        </option>
                      );
                    })}
                  </select>
                  <input type="number" step="0.0001" min="0" placeholder={`Cant. ${unitAbbr}`} value={sl.quantity} onChange={(e) => updateLot(i, 'quantity', e.target.value)} style={{ flex: 1, borderColor: exceeds ? '#e53e3e' : undefined }} />
                  {lot && <button type="button" className="btn-secondary" style={{ fontSize: '11px', padding: '4px 8px', whiteSpace: 'nowrap' }} onClick={() => updateLot(i, 'quantity', String(round4(lot.netWeight / unitFactor)))}>Usar todo</button>}
                  <span style={{ fontSize: '13px', color: '#718096', minWidth: '120px', textAlign: 'right' }}>
                    = {quantityKg.toFixed(0)} kg
                  </span>
                  <button className="btn-secondary icon-btn" style={{ color: '#c53030' }} onClick={() => removeLot(i)} title="Quitar lote" aria-label="Quitar lote"><Trash2 size={14} /></button>
                  {exceeds && <span style={{ color: '#e53e3e', fontSize: '11px', fontWeight: 700, whiteSpace: 'nowrap' }}>¡Excede {lot.netWeight}kg!</span>}
                </div>
                {/* Per-lot conversion display */}
                {isNotKg && Number(sl.quantity) > 0 && lot && (
                  <div style={{ fontSize: '12px', color: '#2b6cb0', marginLeft: '8px', marginTop: '4px' }}>
                    {round4(Number(sl.quantity))} {unitAbbr} × {unitFactor} kg/{unitAbbr} = <strong>{quantityKg.toFixed(2)} kg</strong>
                    {receptionUnit && receptionUnit !== form.unitOfMeasure && (
                      <span style={{ color: '#718096', marginLeft: '8px' }}>(lote recibido en {UNIT_ABBR[receptionUnit] || receptionUnit})</span>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* CONVERSION VISUAL */}
          {totalWeightInUnit > 0 && (
            <div style={{
              padding: '20px 24px',
              backgroundColor: isNotKg ? '#ebf8ff' : '#f0fff4',
              border: `2px solid ${isNotKg ? '#90cdf4' : '#9ae6b4'}`,
              borderRadius: '12px',
              marginTop: '12px',
            }}>
              <div style={{ fontSize: '12px', fontWeight: 700, color: isNotKg ? '#2b6cb0' : '#276749', textTransform: 'uppercase', marginBottom: '12px', letterSpacing: '0.5px' }}>
                {isNotKg ? '🔄 Conversión de Salida a Kilogramos (para kárdex)' : '✅ Cantidades en kilogramos'}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', marginBottom: '6px' }}>
                <span style={{ color: '#4a5568' }}>Peso Total a enviar:</span>
                <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{totalWeightInUnit.toLocaleString()} {unitAbbr}</span>
                {isNotKg && (
                  <>
                    <span style={{ color: '#718096', fontSize: '18px' }}>×</span>
                    <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{unitFactor.toLocaleString()} kg/{unitAbbr}</span>
                    <span style={{ color: '#718096' }}>=</span>
                    <span style={{ fontFamily: 'monospace', fontWeight: 800, fontSize: '16px', color: '#2b6cb0' }}>{totalWeightKg.toLocaleString()} kg</span>
                  </>
                )}
              </div>
              <div style={{ fontSize: '12px', color: '#718096', marginBottom: '8px' }}>
                El kárdex registrará una salida de {totalWeightKg.toLocaleString()} kg de los lotes seleccionados.
              </div>

              <div style={{ display: 'flex', gap: '32px', fontSize: '14px', flexWrap: 'wrap', borderTop: `1px solid ${isNotKg ? '#bee3f8' : '#c6f6d5'}`, paddingTop: '10px' }}>
                <div><strong>Costo Total:</strong> ${totalCost.toFixed(2)}</div>
                <div><strong>Margen:</strong> <span style={{ color: Number(margin) >= 0 ? '#38a169' : '#e53e3e', fontWeight: 600 }}>{margin}%</span></div>
              </div>
            </div>
          )}

          <div style={{ display: 'flex', gap: '10px', marginTop: '16px' }}>
            <button className="btn-secondary" onClick={() => confirmNavigate(() => navigate('/cacao/shipments'))}>Cancelar</button>
            <button className="auth-btn" onClick={handleSubmit} disabled={saving}>{saving ? 'Guardando...' : 'Crear Embarque'}</button>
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

      {confirmandoMargenNegativo && (
        <ConfirmDialog
          title="Margen negativo"
          message="El margen es negativo. ¿Desea continuar de todas formas?"
          confirmLabel="Sí, continuar"
          onConfirm={confirmarCrearEmbarque}
          onCancel={() => setConfirmandoMargenNegativo(false)}
        />
      )}
    </div>
  );
}
