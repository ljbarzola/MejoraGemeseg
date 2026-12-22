import { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation, Link } from 'react-router-dom';
import { Printer } from 'lucide-react';
import { getShipments, cancelShipment } from '../../../services/cacao.service';
import { formatDateEc, formatMoney, formatNum, formatKg } from '../utils';
import { useCompany } from '../../../contexts/ThemeContext';
import { ABREVIATURA_UNIDAD as UNIT_ABBR } from '../useCacaoUnidades';
import { getUser } from '../../../services/auth.service';
import MotivoDialog from '../MotivoDialog';
import ErrorBanner from '../../../components/common/ErrorBanner';
import SoloAdminDialog from '../../../components/common/SoloAdminDialog';
import PageHeader from '../../../components/common/PageHeader';
import { apiErrorMessage, estadoCuenta } from '../utils';
import { usePerm } from '../../../contexts/PermissionsContext';
import { Tarjeta, Ficha, Par, Estado, Codigo, NoEncontrado, esIdValido, Ayuda, type Tono } from '../ui';
import { useUnidadPrecio, desdeKg } from '../precioUnidad';
import '../cacao-ux-flujos.css';
import SoloConPagos from '../SoloConPagos';

function ShipmentDetailContenido() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { theme } = useCompany();
  const [shipment, setShipment] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [anulando, setAnulando] = useState(false);
  const [error, setError] = useState('');
  // Quien no es administrador ve el botón igual y, al usarlo, se le explica a quién acudir (no se esconde).
  const [soloAdmin, setSoloAdmin] = useState<string | null>(null);
  const esAdmin = getUser()?.role === 'ADMIN';
  // Costo, precio, margen y cuenta por cobrar son dinero: solo con el permiso «Cacao · Pagos y cobros».
  const conDinero = usePerm().canView('CACAO_PAGOS');
  // Los precios se ven en la misma unidad que en las compras ($/qq o $/kg).
  const { unidad: unidadPrecio } = useUnidadPrecio();
  const abrevPrecio = unidadPrecio === 'QQ' ? 'qq' : 'kg';
  const precioTxt = (porKg: number) => `${formatMoney(desdeKg(porKg, unidadPrecio))}/${abrevPrecio}`;

  const cargar = () => (!esIdValido(id) ? Promise.resolve().then(() => setShipment(null)).finally(() => setLoading(false)) : getShipments().then((data: any[]) => {
    const found = data.find((s: any) => s.id === Number(id));
    setShipment(found || null);
  }).catch((err) => console.error(err)).finally(() => setLoading(false)));

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { cargar(); }, [id]);

  async function anular(reason: string) {
    setAnulando(false);
    setError('');
    try {
      await cancelShipment(shipment.id, reason);
      await cargar();
    } catch (err: any) {
      console.error(err);
      setError(apiErrorMessage(err, 'No se pudo anular el embarque.'));
    }
  }

  useEffect(() => {
    if (shipment) document.title = `EMB-${String(shipment.id).padStart(4, '0')} — ${theme.name}`;
    return () => { document.title = 'GEMESEG Mejora'; };
  }, [shipment, theme.name]);

  if (loading) return <div className="loading-state">Cargando embarque…</div>;
  if (!shipment) return <NoEncontrado titulo="Embarque no encontrado" mensaje="Este embarque no existe o ya no está disponible. Revisa el enlace o busca el embarque en la lista." volverA="/cacao/shipments" volverTexto="Volver a Embarques" />;

  const codigo = `EMB-${String(shipment.id).padStart(4, '0')}`;
  const unitAbbr = UNIT_ABBR[shipment.unitOfMeasure] || 'kg';
  const anulado = shipment.status === 'CANCELLED';
  const estado: { label: string; tono: Tono } = anulado
    ? { label: 'Anulado', tono: 'alerta' }
    : !conDinero
      ? { label: 'Registrado', tono: 'info' }
      : shipment.status === 'COMPLETED'
      ? { label: 'Completado', tono: 'ok' }
      : { label: 'Pendiente', tono: 'espera' };
  const lotes: any[] = shipment.lots || [];
  const totalKg = lotes.reduce((s, sl) => s + (sl.quantityKg || 0), 0);
  const totalVenta = lotes.reduce((s, sl) => s + (sl.saleAmount || 0), 0);
  // Venta total y costo de cada línea: los mismos que calcula el servidor (common/ganancia.util).
  const ventaTotal: number = typeof shipment.totalSale === 'number' ? shipment.totalSale : Math.round(totalVenta * 100) / 100;
  const costoLinea = (sl: any): number => (typeof sl.cost === 'number' ? sl.cost : Math.round((sl.quantityKg || 0) * (sl.unitCost || 0) * 100) / 100);
  // Un lote sin precio (costo 0 al embarcar) o con recepciones sin proveedor identificado deja el costo, y la ganancia, sin valor real.
  const loteSinDatos = (sl: any) => !(sl.unitCost > 0) || (sl.lot?.receptions ?? []).some((r: any) => r.supplier?.esGenerico);
  const hayLotesSinDatos = !anulado && conDinero && lotes.some(loteSinDatos);

  return (
    <div className="page-container">
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .page-container { padding: 8px !important; font-size: 12px !important; }
          .page-card, .admin-section, .cc-ficha-tarjeta { box-shadow: none !important; border: none !important; margin: 0 !important; padding: 8px 0 !important; }
          .page-card { max-width: 100% !important; }
          .print-header { display: flex !important; }
          body { background: white !important; }
          .tasks-table { font-size: 11px !important; }
          .tasks-table th, .tasks-table td { padding: 4px 6px !important; }
        }
        .print-header { display: none; align-items: center; gap: 16px; padding: 12px 0; border-bottom: 2px solid #1a202c; margin-bottom: 12px; }
      `}</style>

      <div className="print-header">
        {theme.logoUrl && <img src={theme.logoUrl} alt={theme.name} style={{ height: '40px' }} />}
        <div>
          <div style={{ fontSize: '16px', fontWeight: 800, color: '#1a202c' }}>{theme.name}</div>
          <div style={{ fontSize: '10px', color: '#718096' }}>Embarque {codigo}</div>
        </div>
      </div>

      <div className="no-print">
        <PageHeader
          eyebrow="Cacao"
          title={`Embarque ${codigo}`}
          onVolver={() => navigate(location.state?.from || '/cacao/shipments')}
          actions={
            <>
              {!anulado && (
                <button type="button" className="btn-secondary" style={{ color: '#c53030' }} onClick={() => (esAdmin ? setAnulando(true) : setSoloAdmin('anule embarques'))}>
                  Anular embarque
                </button>
              )}
              <button type="button" className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => window.print()}>
                <Printer size={14} aria-hidden /> Descargar PDF
              </button>
            </>
          }
        />
      </div>

      <div className="no-print"><ErrorBanner mensaje={error} /></div>
      {anulado && (
        <div className="auth-error-banner no-print" style={{ marginBottom: 16 }}>
          <strong>Embarque anulado</strong>{shipment.cancelledAt ? ` el ${formatDateEc(shipment.cancelledAt)}` : ''}: {shipment.cancelReason || 'sin motivo'}. Los kilos volvieron a sus lotes y la cuenta por cobrar quedó anulada.
        </div>
      )}

      {hayLotesSinDatos && (
        <div className="cc-aviso no-print" role="alert">
          <strong>La ganancia de este embarque no es real:</strong> incluye lotes sin precio (o sin proveedor). Ponles precio para que el costo sea correcto.
        </div>
      )}

      <Tarjeta titulo="Resumen del embarque">
        <Ficha>
          <Par etiqueta="Código"><Codigo>{codigo}</Codigo></Par>
          <Par etiqueta="Estado"><Estado tono={estado.tono}>{estado.label}</Estado></Par>
          <Par etiqueta="Fecha">{formatDateEc(shipment.date)}</Par>
          <Par etiqueta="Cliente">{shipment.client?.name}</Par>
          <Par etiqueta="Referencia"><Codigo>{shipment.contractRef}</Codigo></Par>
          <Par etiqueta="Peso total">
            {formatNum(shipment.totalWeight)} {unitAbbr}
            {shipment.totalWeightKg != null && unitAbbr !== 'kg' && <span className="cc-sub">({formatKg(shipment.totalWeightKg)})</span>}
          </Par>
          {conDinero && <Par etiqueta="Precio de venta">{precioTxt(shipment.salePrice)}</Par>}
          {conDinero && <Par etiqueta="Venta total">{formatMoney(ventaTotal)}</Par>}
          {conDinero && <Par etiqueta="Costo total" ayuda="Lo que costó el cacao vendido: kg de cada lote × su costo real (con humedad, impurezas y calidad ya descontadas).">{formatMoney(shipment.totalCost)}</Par>}
          {conDinero && <Par etiqueta="Ganancia" ayuda="Venta total − costo total. El porcentaje es la ganancia sobre el costo: (venta ÷ costo − 1).">
            <span className={ventaTotal - shipment.totalCost < 0 ? 'cc-neg' : 'cc-pos'}>{formatMoney(ventaTotal - shipment.totalCost)}</span>
            <span className="cc-sub"> ({formatNum(shipment.margin)}% sobre el costo)</span>
          </Par>}
        </Ficha>
      </Tarjeta>

      <Tarjeta titulo="Lotes incluidos">
        {!lotes.length ? (
          <div className="empty-state">Este embarque no tiene lotes.</div>
        ) : (
          <div className="cc-tabla-ficha tasks-table-wrapper">
            <table className="tasks-table">
              <thead>
                <tr>
                  <th>Lote</th>
                  <th className="cc-num">Cantidad ({unitAbbr})</th>
                  {unitAbbr !== 'kg' && <th className="cc-num">Cantidad (kg)</th>}
                  {conDinero && <th className="cc-num">Costo real ($/{abrevPrecio})<Ayuda texto="Lo que cuesta el cacao del lote con la humedad, las impurezas y la calidad ya descontadas. Debajo, el precio pactado con el proveedor (sobre el peso bruto)." /></th>}
                  {conDinero && <th className="cc-num">Costo</th>}
                  {conDinero && <th className="cc-num">Venta</th>}
                  {conDinero && <th className="cc-num">Ganancia</th>}
                </tr>
              </thead>
              <tbody>
                {lotes.map((sl: any) => (
                  <tr key={sl.id}>
                    <td>
                      {sl.lot ? <Link className="cc-id" to={`/cacao/lots/${sl.lot.id}`} state={{ from: `/cacao/shipments/${shipment.id}` }} title="Abrir el lote">{sl.lot.code}</Link> : <Codigo>{null}</Codigo>}
                      {sl.lot?.quality?.name && <span className="cc-sub cc-sub--bloque">{sl.lot.quality.name}</span>}
                    </td>
                    <td className="cc-num">{formatNum(sl.quantity)}</td>
                    {unitAbbr !== 'kg' && <td className="cc-num">{sl.quantityKg != null ? formatNum(sl.quantityKg, 4) : '—'}</td>}
                    {conDinero && <td className="cc-num">
                      {formatMoney(desdeKg(sl.unitCost, unidadPrecio))}
                      {sl.lot?.averageCost > 0 && <span className="cc-sub cc-sub--bloque">pactado {formatMoney(desdeKg(sl.lot.averageCost, unidadPrecio))}</span>}
                    </td>}
                    {conDinero && <td className="cc-num">{formatMoney(costoLinea(sl))}</td>}
                    {conDinero && <td className="cc-num">{formatMoney(sl.saleAmount)}</td>}
                    {conDinero && <td className={`cc-num ${sl.saleAmount - costoLinea(sl) < 0 ? 'cc-neg' : ''}`}>{formatMoney(sl.saleAmount - costoLinea(sl))}</td>}
                  </tr>
                ))}
              </tbody>
              {lotes.length > 1 && (
                <tfoot>
                  <tr>
                    <td colSpan={unitAbbr !== 'kg' ? 2 : 1}>Total</td>
                    <td className="cc-num">{formatNum(totalKg, 4)}</td>
                    {conDinero && <td />}
                    {conDinero && <td className="cc-num">{formatMoney(shipment.totalCost)}</td>}
                    {conDinero && <td className="cc-num">{formatMoney(totalVenta)}</td>}
                    {conDinero && <td className="cc-num">{formatMoney(totalVenta - shipment.totalCost)}</td>}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </Tarjeta>

      {conDinero && shipment.receivable && (
        <Tarjeta titulo="Cuenta por cobrar">
          <Ficha>
            <Par etiqueta="Cuenta"><Codigo>{`COB-${String(shipment.receivable.id).padStart(4, '0')}`}</Codigo></Par>
            <Par etiqueta="Estado"><Estado tono={estadoCuenta(shipment.receivable.status).tono}>{estadoCuenta(shipment.receivable.status).label}</Estado></Par>
            <Par etiqueta="Monto">{formatMoney(shipment.receivable.totalAmount)}</Par>
            <Par etiqueta="Cobrado">{formatMoney(shipment.receivable.receivedAmount)}</Par>
            <Par etiqueta="Vence">{formatDateEc(shipment.receivable.dueDate)}</Par>
          </Ficha>
        </Tarjeta>
      )}
      {anulando && (
        <MotivoDialog
          tipo="ANULACION"
          title="Anular embarque"
          message="Los kilos vuelven a sus lotes y la cuenta por cobrar se anula. Si ya hay cobros registrados, primero hay que anularlos."
          confirmLabel="Anular embarque"
          onCancel={() => setAnulando(false)}
          onConfirm={anular}
        />
      )}
      {soloAdmin && <SoloAdminDialog accion={soloAdmin} onClose={() => setSoloAdmin(null)} />}
    </div>
  );
}

// Solo con el permiso de Pagos y cobros (ver SoloConPagos).
export default function ShipmentDetail() {
  return <SoloConPagos><ShipmentDetailContenido /></SoloConPagos>;
}
