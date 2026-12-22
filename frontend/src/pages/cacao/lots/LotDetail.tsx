import { useState, useEffect, Fragment } from 'react';
import { useCacaoUnidades } from '../useCacaoUnidades';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { Printer, Pencil } from 'lucide-react';
import { getLotById, setLotDryWeight } from '../../../services/cacao.service';
import { getUser } from '../../../services/auth.service';
import ErrorBanner from '../../../components/common/ErrorBanner';
import SoloAdminDialog from '../../../components/common/SoloAdminDialog';
import PageHeader from '../../../components/common/PageHeader';
import FormModal from '../../../components/common/FormModal';
import { formatDateEc, formatMoney, formatNum, formatKg, formatUnitario, unitarioKardex, valorKardex, apiErrorMessage, rotuloValorLote } from '../utils';
import { useUnidadPrecio, precioEnAmbas } from '../precioUnidad';
import { usePerm } from '../../../contexts/PermissionsContext';
import { useCompany } from '../../../contexts/ThemeContext';
import { ABREVIATURA_UNIDAD as UNIT_ABBR, NOMBRE_UNIDAD as UNIT_FULL } from '../useCacaoUnidades';
import { Tarjeta, Ficha, Par, Estado, Codigo, Seccion, Rejilla, Campo, Ayuda, NoEncontrado, esIdValido, type Tono } from '../ui';
import '../cacao-ux-flujos.css';

const estadoLote = (status: string): { label: string; tono: Tono } =>
  status === 'OPEN' ? { label: 'Abierto', tono: 'ok' }
  : status === 'VOIDED' ? { label: 'Anulado', tono: 'alerta' }
  : { label: 'Cerrado', tono: 'neutro' };

export default function LotDetail() {
  const { factor: factorUnidad } = useCacaoUnidades();
  const { unidad: unidadPrecio } = useUnidadPrecio();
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
  const [editandoSeco, setEditandoSeco] = useState(false);
  const [guardandoSeco, setGuardandoSeco] = useState(false);
  const [errorSeco, setErrorSeco] = useState('');
  const [soloAdmin, setSoloAdmin] = useState<string | null>(null);

  useEffect(() => {
    if (!esIdValido(id)) { setLot(null); setLoading(false); return; }
    getLotById(Number(id))
      .then((l) => { setLot(l); setPesoSeco(l.dryWeight != null ? String(l.dryWeight) : ''); })
      .catch((err) => console.error(err))
      .finally(() => setLoading(false));
  }, [id]);

  function abrirPesoSeco() {
    if (getUser()?.role !== 'ADMIN') { setSoloAdmin('registre el peso seco'); return; }
    setErrorSeco('');
    setPesoSeco(lot?.dryWeight != null ? String(lot.dryWeight) : '');
    setEditandoSeco(true);
  }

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
      setEditandoSeco(false);
    } catch (err: any) {
      console.error(err);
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
    return { value: formatNum(kg / factor), abbr: UNIT_ABBR[unit] || unit, full: UNIT_FULL[unit] || unit };
  }

  if (loading) return <div className="loading-state">Cargando lote…</div>;
  if (!lot) return <NoEncontrado titulo="Lote no encontrado" mensaje="Este lote no existe o ya no está disponible. Revisa el enlace o busca el lote en la lista." volverA="/cacao/lots" volverTexto="Volver a Lotes" />;

  // El servidor devuelve la lista `receptions` (cada recepción forma su propio lote, así que es una).
  const recepcion = lot.receptions?.[0] || null;
  const receptionUnit = recepcion?.unitOfMeasure || null;
  // Lo recibido (suma de las entregas), no `lot.netWeight`: ese baja con cada embarque.
  const origWeight = getOrigWeight(lot.receivedKg ?? lot.netWeight, receptionUnit);
  const unitAbbr = UNIT_ABBR[receptionUnit] || 'kg';
  const estado = estadoLote(lot.status);
  const pesadas: any[] = Array.isArray(lot.weighings) ? lot.weighings : [];
  const sumaPesadas = (campo: 'grossWeight' | 'tare' | 'netWeight') => pesadas.reduce((s, w) => s + w[campo], 0);
  const pesoSecoNum = Number(pesoSeco.trim());
  const faltanSeco = pesoSeco.trim() === '' || !Number.isFinite(pesoSecoNum) || pesoSecoNum <= 0
    ? [{ id: 'lote-seco', etiqueta: 'Peso seco' }] : [];

  return (
    <div className="page-container">
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .page-container { padding: 8px !important; font-size: 11px !important; }
          .page-card, .admin-section, .cc-ficha-tarjeta { box-shadow: none !important; border: none !important; margin: 0 !important; padding: 8px 0 !important; }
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
          <div style={{ fontSize: '10px', color: '#718096' }}>Kárdex de inventario</div>
        </div>
      </div>

      <div className="no-print">
        <PageHeader
          eyebrow="Cacao"
          title={lot.code}
          onVolver={() => navigate(location.state?.from || '/cacao/lots')}
          actions={
            <button type="button" className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => window.print()}>
              <Printer size={14} aria-hidden /> Descargar PDF
            </button>
          }
        />
      </div>

      <Tarjeta titulo="Resumen del lote">
        <Ficha>
          <Par etiqueta="Estado"><Estado tono={estado.tono}>{estado.label}</Estado></Par>
          <Par etiqueta="Calidad">{lot.quality?.name}</Par>
          <Par etiqueta="Saldo en bodega" ayuda="Lo que queda hoy del lote en la bodega. No es el peso neto del ticket de la recepción: baja cuando se embarca.">
            {formatKg(lot.netWeight)}
            {origWeight && <span className="cc-sub">({origWeight.value} {origWeight.abbr} recibidos)</span>}
          </Par>
          {/* Costo real = el que usan el Valor y el kárdex. El precio pactado se muestra aparte y rotulado. */}
          {conDinero && <Par etiqueta="Costo real" ayuda="Lo que cuesta cada kg que queda, con la humedad, las impurezas y la calidad ya descontadas. Es el que usan el Valor y el kárdex.">{lot.costoKgReal > 0 ? precioEnAmbas(lot.costoKgReal, unidadPrecio) : 'Sin precio'}</Par>}
          {conDinero && lot.averageCost > 0 && <Par etiqueta="Precio pactado" ayuda="El precio acordado con el proveedor, sobre el peso neto de báscula (antes de descontar humedad, impurezas y calidad).">{precioEnAmbas(lot.averageCost, unidadPrecio)}</Par>}
          {conDinero && typeof lot.valorActual === 'number' && <Par etiqueta="Valor" ayuda={lot.costoKgReal > 0 ? `${formatKg(lot.netWeight)} × $${Number(lot.costoKgEmbarque ?? lot.costoKgReal).toFixed(6)}/kg (costo real), redondeado al centavo una sola vez. ${rotuloValorLote(lot.valorEstado, lot.valorEnAprobacion)}` : rotuloValorLote(lot.valorEstado, lot.valorEnAprobacion)}>{lot.sinPrecio ? 'Sin precio' : formatMoney(lot.valorActual)}{!lot.sinPrecio && lot.valorEstado !== 'LIQUIDADO' && <span className="cc-sub"> {lot.valorEstado === 'PARCIAL' ? 'en parte provisional' : 'provisional'}</span>}{!lot.sinPrecio && lot.valorEnAprobacion && <span className="cc-sub"> en aprobación</span>}</Par>}
        </Ficha>
        {/* Unidad de entrada: solo cuando el lote entró en otra unidad que el kilo. */}
        {receptionUnit && receptionUnit !== 'KG' && (
          <div className="cc-nota" style={{ marginTop: 14 }}>
            <span>Se recibió en <strong>{UNIT_FULL[receptionUnit]}</strong></span>
            <span>Peso original <strong>{origWeight?.value} {unitAbbr}</strong></span>
            <span>1 {unitAbbr} = <strong>{factorUnidad(receptionUnit) ?? '—'} kg</strong></span>
            <span>El lote y el kárdex están en kilogramos.</span>
          </div>
        )}
      </Tarjeta>

      {recepcion && (
        <Tarjeta titulo="Recepción">
          <Ficha>
            <Par etiqueta="Proveedor">{recepcion.supplier?.name}</Par>
            <Par etiqueta="Fecha de recepción">{formatDateEc(recepcion.date)}</Par>
            <Par etiqueta="Guía de remisión"><Codigo>{recepcion.guideNumber}</Codigo></Par>
            {recepcion.ticketNumber && <Par etiqueta="Ticket"><Codigo>{recepcion.ticketNumber}</Codigo></Par>}
            {recepcion.weighingProfile && <Par etiqueta="Perfil de pesaje" ayuda="Cómo se pesó el cacao: por bultos (sacos contados) o en báscula. Es un dato de referencia: no cambia los cálculos.">{recepcion.weighingProfile === 'BULTOS' ? 'Por bultos' : 'En báscula'}</Par>}
            {recepcion.driverName && <Par etiqueta="Chofer">{recepcion.driverName}</Par>}
            {recepcion.vehiclePlate && <Par etiqueta="Placa"><Codigo>{recepcion.vehiclePlate}</Codigo></Par>}
            {recepcion.consigned && <Par etiqueta="Consignación">Sí, se paga después de venderla</Par>}
          </Ficha>
        </Tarjeta>
      )}

      {/* Pesadas: solo si el ticket se pesó por tandas. */}
      {pesadas.length > 0 && (
        <Tarjeta titulo={`Pesadas del ticket (${pesadas.length})`}>
          <div className="cc-tabla-ficha tasks-table-wrapper">
            <table className="tasks-table">
              <thead>
                <tr><th>Pesada</th><th className="cc-num">Bruto (kg)</th><th className="cc-num">Tara (kg)<Ayuda texto="Peso del envase o del vehículo, que se resta del peso bruto para sacar el neto." /></th><th className="cc-num">Neto (kg)</th></tr>
              </thead>
              <tbody>
                {pesadas.map((w: any) => (
                  <tr key={w.id}>
                    <td>{w.lineNo}</td>
                    <td className="cc-num">{formatNum(w.grossWeight, 2, true)}</td>
                    <td className="cc-num">{formatNum(w.tare, 2, true)}</td>
                    <td className="cc-num">{formatNum(w.netWeight, 2, true)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td className="cc-num">{formatNum(sumaPesadas('grossWeight'), 2, true)}</td>
                  <td className="cc-num">{formatNum(sumaPesadas('tare'), 2, true)}</td>
                  <td className="cc-num">{formatNum(sumaPesadas('netWeight'), 2, true)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Tarjeta>
      )}

      {/* Merma de secado: lo que perdió de peso el cacao al secarse, contra lo recibido. */}
      <Tarjeta
        titulo="Merma de secado"
        acciones={lot.status !== 'VOIDED' ? (
          <div className="no-print" style={{ display: 'flex', gap: 8 }}>
            {lot.dryWeight != null && (
              <button type="button" className="btn-secondary" onClick={() => guardarPesoSeco(true)} disabled={guardandoSeco}>Quitar</button>
            )}
            <button type="button" className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={abrirPesoSeco}>
              <Pencil size={14} aria-hidden /> {lot.dryWeight != null ? 'Cambiar peso seco' : 'Registrar peso seco'}
            </button>
          </div>
        ) : undefined}
      >
        {!editandoSeco && <div className="no-print"><ErrorBanner mensaje={errorSeco} /></div>}
        <Ficha>
          <Par etiqueta="Recibido">{formatKg(lot.receivedKg)}</Par>
          <Par etiqueta="Peso seco">{lot.dryWeight != null ? `${formatKg(lot.dryWeight)}` : 'Sin medir'}</Par>
          <Par etiqueta="Merma" ayuda="Peso que pierde el cacao al secarse, comparado con lo recibido.">{lot.shrinkagePct != null ? `${formatKg(lot.shrinkageKg)} (${formatNum(lot.shrinkagePct)}%)` : null}</Par>
        </Ficha>
        <p className="cc-ayuda" style={{ marginTop: 10 }}>La merma es el peso que pierde el cacao al secarse, comparado con lo recibido. Es solo un dato de control: no cambia el kárdex ni lo que se le paga al proveedor.</p>
      </Tarjeta>

      <Tarjeta titulo="Kárdex">
        <p className="cc-ayuda" style={{ marginBottom: 10 }}>El kárdex es la libreta del lote: cada entrada y salida de cacao, con lo que queda después de cada una. Los kg se muestran con 2 decimales y el unitario con 4; el total y el saldo se calculan con el unitario exacto, por eso kg × unitario puede diferir unos centavos del total.</p>
        {!lot.kardex?.length ? (
          <div className="empty-state">Este lote todavía no tiene movimientos.</div>
        ) : (
          <div className="cc-tabla-ficha cc-kardex tasks-table-wrapper">
            <table className="tasks-table">
              <thead>
                <tr>
                  <th rowSpan={2}>Fecha</th>
                  <th rowSpan={2} className="cc-texto">Detalle</th>
                  <th colSpan={conDinero ? 3 : 1} className="cc-grupo cc-grupo-ini"><span>Entradas</span></th>
                  <th colSpan={conDinero ? 3 : 1} className="cc-grupo cc-grupo-ini"><span>Salidas</span></th>
                  <th colSpan={conDinero ? 3 : 1} className="cc-grupo cc-grupo-ini"><span>Saldo</span></th>
                </tr>
                <tr>
                  {[0, 1, 2].map((g) => (
                    <Fragment key={g}>
                      <th className="cc-num cc-grupo-ini">Kg</th>
                      {conDinero && <th className="cc-num">Unitario<Ayuda texto="Costo por kg con 4 decimales. El total se calcula con el costo exacto: kg × unitario puede diferir unos centavos del total mostrado." /></th>}
                      {conDinero && <th className="cc-num">Total</th>}
                    </Fragment>
                  ))}
                </tr>
              </thead>
              <tbody>
                {lot.kardex.map((k: any) => {
                  const isEntry = k.type === 'ENTRY';
                  const refUnit = k.referenceUnit || receptionUnit || 'KG';
                  const refUnitAbbr = UNIT_ABBR[refUnit] || refUnit;
                  const referenceLabel = k.reference?.includes('RECEPCIÓN') || k.reference?.startsWith('REC-') ? `Recepción (${refUnitAbbr})` :
                    k.reference?.includes('EMBARQUE') || k.reference?.startsWith('EMB-') ? `Embarque (${refUnitAbbr})` :
                    k.reference || '—';
                  return (
                    <tr key={k.id}>
                      <td>{formatDateEc(k.date)}</td>
                      <td className="cc-texto">{referenceLabel}</td>
                      {/* Entradas */}
                      <td className="cc-num cc-grupo-ini">{isEntry ? formatNum(k.quantity, 2, true) : ''}</td>
                      {conDinero && <td className="cc-num">{isEntry ? unitarioKardex(k.unitCost) : ''}</td>}
                      {conDinero && <td className="cc-num">{isEntry ? valorKardex(k.totalCost, k.unitCost) : ''}</td>}
                      {/* Salidas */}
                      <td className="cc-num cc-grupo-ini">{!isEntry ? formatNum(k.quantity, 2, true) : ''}</td>
                      {conDinero && <td className="cc-num">{!isEntry ? unitarioKardex(k.unitCost) : ''}</td>}
                      {conDinero && <td className="cc-num">{!isEntry ? valorKardex(k.totalCost, k.unitCost) : ''}</td>}
                      {/* Saldo */}
                      <td className="cc-num cc-saldo cc-grupo-ini">{formatNum(k.balanceQty, 2, true)}</td>
                      {/* `balanceCost` es el valor total del saldo; el unitario sale de dividirlo entre los kilos. */}
                      {conDinero && <td className="cc-num">{k.unitCost > 0 ? (k.balanceQty > 0 ? formatUnitario(k.balanceCost / k.balanceQty) : '—') : 'Sin precio'}</td>}
                      {conDinero && <td className="cc-num cc-saldo">{valorKardex(k.balanceCost, k.unitCost)}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>

      {editandoSeco && (
        <FormModal
          title="Peso seco del lote"
          descripcion="El peso del cacao después de secarlo, para calcular cuánto perdió."
          tamano="sm"
          className="cc-modal"
          submitLabel="Guardar"
          saving={guardandoSeco}
          error={errorSeco}
          faltan={faltanSeco}
          onClose={() => { setEditandoSeco(false); setErrorSeco(''); }}
          onSubmit={() => guardarPesoSeco()}
        >
          <Seccion titulo="Después de secar">
            <Rejilla>
              <Campo etiqueta="Peso después de secar (kg)" htmlFor="lote-seco" obligatorio ancho={12}
                ayuda={`Recibido: ${formatKg(lot.receivedKg)}. Es solo un dato de control: no cambia el kárdex ni lo que se le paga al proveedor.`}>
                <input id="lote-seco" type="number" inputMode="decimal" step="0.01" min="0" placeholder="Ej: 950" value={pesoSeco} onChange={(e) => setPesoSeco(e.target.value)} />
              </Campo>
            </Rejilla>
          </Seccion>
        </FormModal>
      )}
      {soloAdmin && <SoloAdminDialog accion={soloAdmin} onClose={() => setSoloAdmin(null)} />}
    </div>
  );
}
