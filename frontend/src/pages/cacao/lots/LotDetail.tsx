import { useState, useEffect } from 'react';
import { useCacaoUnidades } from '../useCacaoUnidades';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { getLotById, setLotDryWeight } from '../../../services/cacao.service';
import { getUser } from '../../../services/auth.service';
import ErrorBanner from '../../../components/common/ErrorBanner';
import SoloAdminDialog from '../../../components/common/SoloAdminDialog';
import { formatDateEc, formatMoney, apiErrorMessage } from '../utils';
import { usePerm } from '../../../contexts/PermissionsContext';
import { useCompany } from '../../../contexts/ThemeContext';
import { ABREVIATURA_UNIDAD as UNIT_ABBR, NOMBRE_UNIDAD as UNIT_FULL } from '../useCacaoUnidades';


export default function LotDetail() {
  const { factor: factorUnidad } = useCacaoUnidades();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { theme } = useCompany();
  // Costos y valores del lote y del kárdex son dinero: solo con el permiso «Cacao · Pagos y cobros».
  const conDinero = usePerm().canView('CACAO_PAGOS');
  const [lot, setLot] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  // Peso seco: quien no es administrador ve el botón igual y, al usarlo, se le explica a quién acudir.
  const [pesoSeco, setPesoSeco] = useState('');
  const [guardandoSeco, setGuardandoSeco] = useState(false);
  const [errorSeco, setErrorSeco] = useState('');
  const [soloAdmin, setSoloAdmin] = useState<string | null>(null);

  useEffect(() => {
    if (id) {
      getLotById(Number(id))
        .then((l) => { setLot(l); setPesoSeco(l.dryWeight != null ? String(l.dryWeight) : ''); })
        .finally(() => setLoading(false));
    }
  }, [id]);

  async function guardarPesoSeco(quitar = false) {
    if (getUser()?.role !== 'ADMIN') { setSoloAdmin('registre el peso seco'); return; }
    const texto = quitar ? '' : pesoSeco.trim();
    const valor = texto === '' ? null : Number(texto);
    if (valor !== null && (!Number.isFinite(valor) || valor <= 0)) { setErrorSeco('El peso seco debe ser mayor a cero'); return; }
    setGuardandoSeco(true);
    setErrorSeco('');
    try {
      const actualizado = await setLotDryWeight(lot.id, valor);
      setLot(actualizado);
      setPesoSeco(actualizado.dryWeight != null ? String(actualizado.dryWeight) : '');
    } catch (err: any) {
      setErrorSeco(apiErrorMessage(err, 'No se pudo guardar el peso seco. Inténtalo de nuevo.'));
    } finally { setGuardandoSeco(false); }
  }

  useEffect(() => {
    if (lot) document.title = `${lot.code} — ${theme.name}`;
    return () => { document.title = 'GEMESEG Mejora'; };
  }, [lot, theme.name]);

  function getOrigWeight(kg: number, unit: string | null) {
    if (!unit || unit === 'KG') return null;
    const factor = factorUnidad(unit);
    if (!factor) return null;
    return { value: (kg / factor).toFixed(2), abbr: UNIT_ABBR[unit] || unit, full: UNIT_FULL[unit] || unit };
  }

  if (loading) return <div className="loading-state">Cargando lote...</div>;
  if (!lot) return <div className="empty-state">Lote no encontrado.</div>;

  // El servidor devuelve la lista `receptions` (cada recepción forma su propio lote, así que es una).
  const recepcion = lot.receptions?.[0] || null;
  const receptionUnit = recepcion?.unitOfMeasure || null;
  // Lo recibido (suma de las entregas), no `lot.netWeight`: ese baja con cada embarque.
  const origWeight = getOrigWeight(lot.receivedKg ?? lot.netWeight, receptionUnit);
  const unitAbbr = UNIT_ABBR[receptionUnit] || 'kg';

  return (
    <div className="page-container">
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .page-container { padding: 8px !important; font-size: 11px !important; }
          .page-card, .admin-section { box-shadow: none !important; border: none !important; margin: 0 !important; padding: 8px 0 !important; }
          .page-card { max-width: 100% !important; }
          .print-only { display: block !important; }
          .print-header { display: flex !important; }
          body { background: white !important; }
          .tasks-table { font-size: 10px !important; }
          .tasks-table th, .tasks-table td { padding: 4px 6px !important; }
        }
        .print-only { display: none; }
        .print-header { display: none; align-items: center; gap: 16px; padding: 12px 0; border-bottom: 2px solid #1a202c; margin-bottom: 12px; }
      `}</style>

      {/* Print Header - solo visible en impresión */}
      <div className="print-header">
        {theme.logoUrl && <img src={theme.logoUrl} alt={theme.name} style={{ height: '40px' }} />}
        <div>
          <div style={{ fontSize: '16px', fontWeight: 800, color: '#1a202c' }}>{theme.name}</div>
          <div style={{ fontSize: '10px', color: '#718096' }}>Kárdex de Inventario</div>
        </div>
      </div>
      <div className="page-header-row no-print">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <button className="cacao-back-btn" onClick={() => navigate(location.state?.from || '/cacao/lots')}>← Volver</button>
          <div>
            <p className="page-eyebrow">CACAO</p>
            <h1>{lot.code}</h1>
          </div>
        </div>
        <button
          onClick={() => window.print()}
          style={{
            padding: '8px 16px',
            backgroundColor: '#e53e3e',
            color: 'white',
            border: 'none',
            borderRadius: '8px',
            fontSize: '13px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          🖨️ Descargar PDF
        </button>
      </div>

      <div className="page-card" style={{ marginBottom: '16px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px 32px' }}>
          <div><strong>Calidad:</strong> {lot.quality?.name || '—'}</div>
          <div>
            <strong>Peso Neto:</strong> {lot.netWeight.toLocaleString()} kg
            {origWeight && (
              <span style={{ fontSize: '13px', color: '#2b6cb0', marginLeft: '8px', fontWeight: 600 }}>
                ({origWeight.value} {origWeight.abbr} recibidos)
              </span>
            )}
          </div>
          {conDinero && <div><strong>Costo Promedio:</strong> ${lot.averageCost.toFixed(2)}/kg</div>}
          <div>
            <strong>Estado:</strong>{' '}
            <span className="status-badge" style={{ backgroundColor: lot.status === 'OPEN' ? '#c6f6d5' : '#fed7d7', color: lot.status === 'OPEN' ? '#276749' : '#9b2c2c' }}>
              {lot.status === 'OPEN' ? 'Abierto' : 'Cerrado'}
            </span>
          </div>
        </div>

        {/* Unidad de entrada info */}
        {receptionUnit && receptionUnit !== 'KG' && (
          <div style={{
            marginTop: '16px',
            padding: '14px 18px',
            backgroundColor: '#ebf8ff',
            border: '1px solid #bee3f8',
            borderRadius: '8px',
            fontSize: '13px',
          }}>
            <div style={{ fontWeight: 700, color: '#2b6cb0', marginBottom: '6px', textTransform: 'uppercase', fontSize: '11px' }}>
              Unidad de Entrada Original
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px' }}>
              <span>Se recibió en: <strong>{UNIT_FULL[receptionUnit]}</strong></span>
              <span>Peso original recibido: <strong>{origWeight?.value} {unitAbbr}</strong></span>
              <span>Factor de conversión: <strong>1 {unitAbbr} = {factorUnidad(receptionUnit) ?? '—'} kg</strong></span>
            </div>
            <div style={{ marginTop: '6px', color: '#718096', fontSize: '12px' }}>
              El lote almacena en kilogramos. El kárdex también está en kg.
            </div>
          </div>
        )}

        {recepcion && (
          <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid #e2e8f0', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '8px 32px', fontSize: '14px' }}>
            <div><strong>Proveedor:</strong> {recepcion.supplier?.name || '—'}</div>
            <div><strong>Guía:</strong> {recepcion.guideNumber}</div>
            <div><strong>Fecha Recepción:</strong> {formatDateEc(recepcion.date)}</div>
            {recepcion.ticketNumber && <div><strong>Ticket:</strong> {recepcion.ticketNumber}</div>}
            {recepcion.weighingProfile && <div><strong>Perfil de pesaje:</strong> {recepcion.weighingProfile === 'BULTOS' ? 'Por bultos' : 'En báscula'}</div>}
            {recepcion.driverName && <div><strong>Chofer:</strong> {recepcion.driverName}</div>}
            {recepcion.vehiclePlate && <div><strong>Placa:</strong> {recepcion.vehiclePlate}</div>}
            {recepcion.consigned && <div><strong>Consignación:</strong> Sí, se paga después de venderla</div>}
          </div>
        )}

        {/* Pesadas: solo si el ticket se pesó por tandas. */}
        {Array.isArray(lot.weighings) && lot.weighings.length > 0 && (
          <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid #e2e8f0' }}>
            <div style={{ fontWeight: 700, color: '#4a5568', marginBottom: '8px', textTransform: 'uppercase', fontSize: '11px' }}>
              Pesadas del ticket ({lot.weighings.length})
            </div>
            <div className="tasks-table-wrapper">
              <table className="tasks-table" style={{ fontSize: '13px' }}>
                <thead>
                  <tr><th>Pesada</th><th>Bruto (kg)</th><th>Tara (kg)</th><th>Neto (kg)</th></tr>
                </thead>
                <tbody>
                  {lot.weighings.map((w: any) => (
                    <tr key={w.id}>
                      <td>{w.lineNo}</td>
                      <td>{w.grossWeight.toLocaleString()}</td>
                      <td>{w.tare.toLocaleString()}</td>
                      <td style={{ fontWeight: 600 }}>{w.netWeight.toLocaleString()}</td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 700 }}>
                    <td>Total</td>
                    <td>{lot.weighings.reduce((s: number, w: any) => s + w.grossWeight, 0).toLocaleString()}</td>
                    <td>{lot.weighings.reduce((s: number, w: any) => s + w.tare, 0).toLocaleString()}</td>
                    <td>{lot.weighings.reduce((s: number, w: any) => s + w.netWeight, 0).toLocaleString()}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Merma de secado: lo que perdió de peso el cacao al secarse, contra lo recibido. */}
        <div style={{ marginTop: '16px', paddingTop: '16px', borderTop: '1px solid #e2e8f0' }}>
          <div style={{ fontWeight: 700, color: '#4a5568', marginBottom: '8px', textTransform: 'uppercase', fontSize: '11px' }}>Merma de secado</div>
          <div className="no-print"><ErrorBanner mensaje={errorSeco} /></div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '8px 32px', fontSize: '14px', alignItems: 'center' }}>
            <div><strong>Recibido:</strong> {lot.receivedKg.toLocaleString()} kg</div>
            <div><strong>Peso seco:</strong> {lot.dryWeight != null ? `${lot.dryWeight.toLocaleString()} kg` : 'Sin medir'}</div>
            <div>
              <strong>Merma:</strong>{' '}
              {lot.shrinkagePct != null
                ? <span style={{ fontWeight: 700, color: '#9b2c2c' }}>{lot.shrinkageKg.toLocaleString()} kg ({lot.shrinkagePct}%)</span>
                : '—'}
            </div>
          </div>
          {lot.status !== 'VOIDED' && (
            <div className="no-print" style={{ display: 'flex', gap: '10px', alignItems: 'flex-end', marginTop: '12px', flexWrap: 'wrap' }}>
              <div className="form-group" style={{ margin: 0 }}>
                <label htmlFor="lote-seco">Peso después de secar (kg)</label>
                <input id="lote-seco" type="number" inputMode="decimal" step="0.01" min="0" placeholder="Ej: 950" value={pesoSeco} onChange={(e) => setPesoSeco(e.target.value)} />
              </div>
              <button type="button" className="auth-btn" onClick={() => guardarPesoSeco()} disabled={guardandoSeco}>{guardandoSeco ? 'Guardando…' : 'Guardar peso seco'}</button>
              {lot.dryWeight != null && (
                <button type="button" className="btn-secondary" onClick={() => { setPesoSeco(''); guardarPesoSeco(true); }} disabled={guardandoSeco}>Quitar</button>
              )}
            </div>
          )}
          <div style={{ marginTop: '6px', color: '#718096', fontSize: '12px' }}>
            Es solo un dato de control: no cambia el kárdex ni lo que se le paga al proveedor.
          </div>
        </div>
      </div>

      <div className="admin-section">
        <h2 style={{ fontSize: '16px', fontWeight: 600, marginBottom: '12px' }}>Kardex</h2>
        {!lot.kardex?.length ? (
          <div className="empty-state">Sin movimientos en kardex.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table" style={{ fontSize: '13px', borderCollapse: 'collapse', width: '100%' }}>
              <thead>
                <tr>
                  <th rowSpan={2} style={{ border: '1px solid #e2e8f0', padding: '6px 8px', background: '#f7fafc', textAlign: 'center', verticalAlign: 'middle', width: '80px' }}>Fecha</th>
                  <th rowSpan={2} style={{ border: '1px solid #e2e8f0', padding: '6px 8px', background: '#f7fafc', textAlign: 'center', verticalAlign: 'middle', width: '160px' }}>Detalles</th>
                  <th colSpan={conDinero ? 4 : 2} style={{ border: '1px solid #e2e8f0', padding: '4px', background: '#c6f6d5', color: '#276749', textAlign: 'center', fontWeight: 700 }}>Entradas</th>
                  <th colSpan={conDinero ? 4 : 2} style={{ border: '1px solid #e2e8f0', padding: '4px', background: '#fed7d7', color: '#9b2c2c', textAlign: 'center', fontWeight: 700 }}>Salidas</th>
                  <th colSpan={conDinero ? 3 : 1} style={{ border: '1px solid #e2e8f0', padding: '4px', background: '#ebf8ff', color: '#2b6cb0', textAlign: 'center', fontWeight: 700 }}>Saldos</th>
                </tr>
                <tr>
                  {['#', 'Unds', 'Vr. Unitario', 'Vr. Total', '#', 'Unds', 'Vr. Unitario', 'Vr. Total', '#', 'Vr. Unitario', 'Vr. Total']
                    // Sin el permiso de Pagos y cobros se quitan los valores (posiciones 2, 3, 6, 7, 9 y 10).
                    .filter((_, i) => conDinero || ![2, 3, 6, 7, 9, 10].includes(i))
                    .map((h, i) => (
                    <th key={i} style={{ border: '1px solid #e2e8f0', padding: '4px 6px', background: '#f7fafc', textAlign: 'center', fontWeight: 600, fontSize: '10px', color: '#4a5568' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lot.kardex.map((k: any) => {
                  const isEntry = k.type === 'ENTRY';
                  const refUnit = k.referenceUnit || receptionUnit || 'KG';
                  const refUnitAbbr = UNIT_ABBR[refUnit] || refUnit;
                  const referenceLabel = k.reference?.includes('RECEPCIÓN') || k.reference?.startsWith('REC-') ? `RECEPCIÓN (${refUnitAbbr})` :
                    k.reference?.includes('EMBARQUE') || k.reference?.startsWith('EMB-') ? `EMBARQUE (${refUnitAbbr})` :
                    k.reference || '—';
                  return (
                    <tr key={k.id}>
                      <td style={{ border: '1px solid #e2e8f0', padding: '6px 8px', textAlign: 'center', whiteSpace: 'nowrap', fontSize: '11px' }}>{formatDateEc(k.date)}</td>
                      <td style={{ border: '1px solid #e2e8f0', padding: '6px 8px', fontSize: '11px', color: '#4a5568' }}>{referenceLabel}</td>
                      {/* Entradas */}
                      <td style={{ border: '1px solid #e2e8f0', padding: '6px 8px', textAlign: 'right', fontWeight: 600, color: isEntry ? '#276749' : '#a0aec0', fontSize: '11px' }}>
                        {isEntry ? k.quantity.toLocaleString() : ''}
                      </td>
                      <td style={{ border: '1px solid #e2e8f0', padding: '6px 8px', textAlign: 'right', color: isEntry ? '#718096' : '#a0aec0', fontSize: '10px' }}>
                        {isEntry ? (UNIT_ABBR[refUnit] || refUnit) : ''}
                      </td>
                      {conDinero && <td style={{ border: '1px solid #e2e8f0', padding: '6px 8px', textAlign: 'right', color: isEntry ? '#276749' : '#a0aec0', fontSize: '11px' }}>
                        {isEntry ? `$${k.unitCost.toFixed(2)}` : ''}
                      </td>}
                      {conDinero && <td style={{ border: '1px solid #e2e8f0', padding: '6px 8px', textAlign: 'right', fontWeight: 600, color: isEntry ? '#276749' : '#a0aec0', fontSize: '11px' }}>
                        {isEntry ? `$${k.totalCost.toFixed(2)}` : ''}
                      </td>}
                      {/* Salidas */}
                      <td style={{ border: '1px solid #e2e8f0', padding: '6px 8px', textAlign: 'right', fontWeight: 600, color: !isEntry ? '#9b2c2c' : '#a0aec0', fontSize: '11px' }}>
                        {!isEntry ? k.quantity.toLocaleString() : ''}
                      </td>
                      <td style={{ border: '1px solid #e2e8f0', padding: '6px 8px', textAlign: 'right', color: !isEntry ? '#718096' : '#a0aec0', fontSize: '10px' }}>
                        {!isEntry ? (UNIT_ABBR[refUnit] || refUnit) : ''}
                      </td>
                      {conDinero && <td style={{ border: '1px solid #e2e8f0', padding: '6px 8px', textAlign: 'right', color: !isEntry ? '#9b2c2c' : '#a0aec0', fontSize: '11px' }}>
                        {!isEntry ? `$${k.unitCost.toFixed(2)}` : ''}
                      </td>}
                      {conDinero && <td style={{ border: '1px solid #e2e8f0', padding: '6px 8px', textAlign: 'right', fontWeight: 600, color: !isEntry ? '#9b2c2c' : '#a0aec0', fontSize: '11px' }}>
                        {!isEntry ? `$${k.totalCost.toFixed(2)}` : ''}
                      </td>}
                      {/* Saldos */}
                      <td style={{ border: '1px solid #e2e8f0', padding: '6px 8px', textAlign: 'right', fontWeight: 700, color: '#2b6cb0', background: '#ebf8ff10', fontSize: '11px' }}>
                        {k.balanceQty.toLocaleString()}
                      </td>
                      {conDinero && <td style={{ border: '1px solid #e2e8f0', padding: '6px 8px', textAlign: 'right', color: '#2b6cb0', fontSize: '11px' }}>
                        ${k.balanceCost.toFixed(2)}
                      </td>}
                      {conDinero && <td style={{ border: '1px solid #e2e8f0', padding: '6px 8px', textAlign: 'right', fontWeight: 700, color: '#2b6cb0', background: '#ebf8ff10', fontSize: '11px' }}>
                        {formatMoney(k.balanceQty * k.balanceCost)}
                      </td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {soloAdmin && <SoloAdminDialog accion={soloAdmin} onClose={() => setSoloAdmin(null)} />}
    </div>
  );
}
