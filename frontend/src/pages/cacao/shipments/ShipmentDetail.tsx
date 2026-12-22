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
import { Tarjeta, Ficha, Par, Estado, Codigo, NoEncontrado, esIdValido, type Tono } from '../ui';
import { useUnidadPrecio, desdeKg } from '../precioUnidad';
import { useTablaCacao } from '../useTablaCacao';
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

  const lotes: any[] = shipment?.lots || [];
  const totalKg = lotes.reduce((s, sl) => s + (sl.quantityKg || 0), 0);
  const totalVenta = lotes.reduce((s, sl) => s + (sl.saleAmount || 0), 0);
  const costoLinea = (sl: any): number => (typeof sl.cost === 'number' ? sl.cost : Math.round((sl.quantityKg || 0) * (sl.unitCost || 0) * 100) / 100);
  const unidadEmb = shipment ? (UNIT_ABBR[shipment.unitOfMeasure] || 'kg') : 'kg';

  // Lotes del embarque con el botón «Columnas»: cada persona elige qué ve, en qué orden y de qué ancho. Costo, venta y ganancia son dinero.
  const t = useTablaCacao<any>({
    clave: 'embarque-lotes',
    filas: lotes,
    idFila: (sl) => sl.id,
    principal: {
      key: 'lote', ancho: 170, anchoExacto: true, label: 'Lote', filtro: { tipo: 'texto', getValue: (sl) => sl.lot?.code }, orden: (sl) => sl.lot?.code,
      excel: { titulo: 'Lote', valor: (sl) => `${sl.lot?.code ?? ''} ${sl.lot?.quality?.name ?? ''}`.trim() },
      celda: (sl) => (<>
        {sl.lot ? <Link className="cc-id" to={`/cacao/lots/${sl.lot.id}`} state={{ from: `/cacao/shipments/${shipment.id}` }} title="Abrir el lote">{sl.lot.code}</Link> : <Codigo>{null}</Codigo>}
        {sl.lot?.quality?.name && <span className="cc-sub cc-sub--bloque">{sl.lot.quality.name}</span>}
      </>),
    },
    columnas: [
      { key: 'cantidad', ancho: 130, anchoExacto: true, derecha: true, label: `Cantidad (${unidadEmb})`, filtro: { tipo: 'numero', getValue: (sl) => sl.quantity }, orden: (sl) => sl.quantity, excel: { titulo: `Cantidad (${unidadEmb})` }, celda: (sl) => formatNum(sl.quantity) },
      ...(unidadEmb !== 'kg' ? [{ key: 'cantidadKg', ancho: 130, anchoExacto: true, derecha: true, label: 'Cantidad (kg)', filtro: { tipo: 'numero' as const, getValue: (sl: any) => sl.quantityKg }, orden: (sl: any) => sl.quantityKg, excel: { titulo: 'Cantidad (kg)' }, celda: (sl: any) => (sl.quantityKg != null ? formatNum(sl.quantityKg, 4) : '—') }] : []),
      {
        key: 'costoReal', dinero: true, ancho: 160, anchoExacto: true, derecha: true, label: `Costo real ($/${abrevPrecio})`,
        ayuda: 'Lo que cuesta el cacao del lote con la humedad, las impurezas y la calidad ya descontadas. Debajo, el precio pactado con el proveedor (sobre el peso neto de báscula).',
        orden: (sl) => desdeKg(sl.unitCost, unidadPrecio), excel: { titulo: `Costo real ($/${abrevPrecio})`, valor: (sl) => desdeKg(sl.unitCost, unidadPrecio) },
        celda: (sl) => (<>
          {formatMoney(desdeKg(sl.unitCost, unidadPrecio))}
          {sl.lot?.averageCost > 0 && <span className="cc-sub cc-sub--bloque">pactado {formatMoney(desdeKg(sl.lot.averageCost, unidadPrecio))}</span>}
        </>),
      },
      { key: 'costo', dinero: true, ancho: 120, anchoExacto: true, derecha: true, label: 'Costo', filtro: { tipo: 'numero', getValue: (sl) => costoLinea(sl), formato: (n: number) => formatMoney(n) }, orden: (sl) => costoLinea(sl), excel: { titulo: 'Costo ($)', valor: (sl) => costoLinea(sl) }, celda: (sl) => formatMoney(costoLinea(sl)) },
      { key: 'venta', dinero: true, ancho: 120, anchoExacto: true, derecha: true, label: 'Venta', filtro: { tipo: 'numero', getValue: (sl) => sl.saleAmount, formato: (n: number) => formatMoney(n) }, orden: (sl) => sl.saleAmount, excel: { titulo: 'Venta ($)' }, celda: (sl) => formatMoney(sl.saleAmount) },
      { key: 'ganancia', dinero: true, ancho: 120, anchoExacto: true, derecha: true, label: 'Ganancia', filtro: { tipo: 'numero', getValue: (sl) => sl.saleAmount - costoLinea(sl), formato: (n: number) => formatMoney(n) }, orden: (sl) => sl.saleAmount - costoLinea(sl), excel: { titulo: 'Ganancia ($)', valor: (sl) => sl.saleAmount - costoLinea(sl) }, celda: (sl) => <span className={sl.saleAmount - costoLinea(sl) < 0 ? 'cc-neg' : ''}>{formatMoney(sl.saleAmount - costoLinea(sl))}</span> },
    ],
    pie: lotes.length > 1 ? {
      etiqueta: 'Total',
      celdas: {
        cantidad: () => (unidadEmb === 'kg' ? formatNum(totalKg, 4) : null),
        cantidadKg: () => formatNum(totalKg, 4),
        costo: () => formatMoney(shipment.totalCost),
        venta: () => formatMoney(totalVenta),
        ganancia: () => formatMoney(totalVenta - shipment.totalCost),
      },
    } : undefined,
  });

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
  // Venta total y costo de cada línea: los mismos que calcula el servidor (common/ganancia.util).
  const ventaTotal: number = typeof shipment.totalSale === 'number' ? shipment.totalSale : Math.round(totalVenta * 100) / 100;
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
          .cf-btn, .col-resizer { display: none !important; }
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

      <Tarjeta titulo="Lotes incluidos" acciones={!!lotes.length && <span className="no-print">{t.selectorColumnas}</span>}>
        {!lotes.length ? (
          <div className="empty-state">Este embarque no tiene lotes.</div>
        ) : (
          <div className="cc-tabla-ficha">{t.tabla}</div>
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
