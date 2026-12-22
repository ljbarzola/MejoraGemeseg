import { useState, useEffect, type ReactNode } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { getSettlement, approveSettlement, rejectSettlement, cancelSettlement } from '../../../services/cacao.service';
import { getUser } from '../../../services/auth.service';
import { Download } from 'lucide-react';
import PageHeader from '../../../components/common/PageHeader';
import { formatDateEc, formatKg, estadoLiquidacion, estadoCuenta, apiErrorMessage, PAYMENT_METHOD_LABEL } from '../utils';
import { Tarjeta, Ficha, Par, Estado, Codigo, NoEncontrado, esIdValido, useAvisoExito } from '../ui';
import { useUnidadPrecio, desdeKg, precioEnAmbas, precioPactadoPartes } from '../precioUnidad';
import { useTablaCacao } from '../useTablaCacao';
import '../cacao-pagos.css';
import { useCompany } from '../../../contexts/ThemeContext';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import MotivoDialog from '../MotivoDialog';
import ErrorBanner from '../../../components/common/ErrorBanner';

type Accion = 'approve' | 'reject' | 'cancel' | null;

export default function SettlementDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { theme } = useCompany();
  const { unidad, setUnidad } = useUnidadPrecio();
  const me = getUser();
  const [settlement, setSettlement] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [accion, setAccion] = useState<Accion>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const exito = useAvisoExito();

  useEffect(() => {
    if (!esIdValido(id)) { setSettlement(null); setLoading(false); return; }
    getSettlement(Number(id))
      .then(setSettlement)
      .catch(() => setSettlement(null))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    if (settlement) document.title = `LIQ-${String(settlement.id).padStart(4, '0')} — ${theme.name}`;
    return () => { document.title = 'GEMESEG Mejora'; };
  }, [settlement, theme.name]);

  const fmt = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Precio con el que se paga el lote: el pactado menos la rebaja por calidad (nunca bajo cero), igual que en el servidor.
  const precioFinal = (sl: any) => Math.max(0, (sl.unitCost || 0) - (sl.qualityPunishment || 0));
  const unidadAbrev = unidad === 'QQ' ? 'qq' : 'kg';
  const dec = unidad === 'QQ' ? 2 : 4;
  const precioNum = (porKg: number) => '$' + desdeKg(porKg, unidad).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const subtotal = (sl: any) => sl.amount ?? sl.quantity * sl.unitCost;

  // Líneas de la liquidación con el botón «Columnas»: cada persona elige qué ve, en qué orden y de qué ancho.
  const t = useTablaCacao<any>({
    clave: 'liquidacion-lineas',
    filas: settlement?.lots ?? [],
    idFila: (sl) => sl.id,
    principal: { key: 'lote', ancho: 150, anchoExacto: true, label: 'Lote', filtro: { tipo: 'texto', getValue: (sl) => sl.lot?.code }, orden: (sl) => sl.lot?.code, excel: { titulo: 'Lote', valor: (sl) => `${sl.lot?.code ?? ''} ${sl.lot?.quality?.name ?? ''}`.trim() }, celda: (sl) => <><Codigo>{sl.lot?.code}</Codigo><span className="cp-celda-pie" style={{ textAlign: 'left' }}>{sl.lot?.quality?.name || ''}</span></> },
    columnas: [
      { key: 'pesoBruto', ancho: 115, anchoExacto: true, derecha: true, label: 'Peso neto', ayuda: 'Lo que pesó el lote en la báscula (bruto menos tara), antes de descontar humedad, impurezas y calificación.', filtro: { tipo: 'numero', getValue: (sl) => sl.quantity }, orden: (sl) => sl.quantity, excel: { titulo: 'Peso neto (kg)' }, celda: (sl) => formatKg(sl.quantity) },
      {
        key: 'humedad', ancho: 110, anchoExacto: true, derecha: true, label: 'Humedad', ayuda: 'Se descuenta completa del peso: con 8 %, 8 kg por cada 100 kg.',
        filtro: { tipo: 'numero', getValue: (sl) => sl.humidityPct }, orden: (sl) => sl.humidityPct, excel: { titulo: 'Humedad (%)' },
        celda: (sl) => (<>
          {sl.humidityPct != null ? `${sl.humidityPct}%` : '—'}
          {sl.measured && <span className="cp-celda-pie" style={{ color: sl.humidityPct < sl.measured.humidityPct ? '#b7791f' : undefined }}>Medido {sl.measured.humidityPct}%</span>}
        </>),
      },
      {
        key: 'impurezas', ancho: 110, anchoExacto: true, derecha: true, label: 'Impurezas',
        filtro: { tipo: 'numero', getValue: (sl) => sl.impurityPct }, orden: (sl) => sl.impurityPct, excel: { titulo: 'Impurezas (%)' },
        celda: (sl) => (<>
          {sl.impurityPct != null ? `${sl.impurityPct}%` : '—'}
          {sl.measured && <span className="cp-celda-pie" style={{ color: sl.impurityPct < sl.measured.impurityPct ? '#b7791f' : undefined }}>Medido {sl.measured.impurityPct}%</span>}
        </>),
      },
      // Calificación y rebaja en una sola columna (ronda 7): a 1440 px la tabla ya no corta «Subtotal».
      {
        key: 'calidad', ancho: 140, anchoExacto: true, derecha: true, label: 'Calif. y rebaja', ayuda: 'Calificación: % del peso que no se paga por la calidad del grano. Rebaja: lo que se resta del precio pactado por cada quintal.',
        orden: (sl) => sl.ratingPct ?? 0,
        excel: { titulo: 'Calificación y rebaja', valor: (sl) => [sl.ratingPct ? `Calif. ${sl.ratingPct}%` : '', sl.qualityPunishment ? `Rebaja ${precioNum(sl.qualityPunishment)}/${unidadAbrev}` : ''].filter(Boolean).join(' · ') },
        celda: (sl) => (
          <span title={sl.qualityPunishment ? precioEnAmbas(sl.qualityPunishment, unidad) : undefined}>
            {!sl.ratingPct && !sl.qualityPunishment && <span className="cc-vacio">Ninguna</span>}
            {sl.ratingPct ? <span style={{ display: 'block' }}>Calif. {sl.ratingPct}%</span> : null}
            {sl.qualityPunishment ? <span style={{ display: 'block' }}>Rebaja {precioNum(sl.qualityPunishment)}/{unidadAbrev}</span> : null}
          </span>
        ),
      },
      { key: 'pesoPagable', ancho: 120, anchoExacto: true, derecha: true, label: 'Peso a pagar', ayuda: 'Peso neto menos humedad, impurezas y calificación: es el peso por el que se paga.', filtro: { tipo: 'numero', getValue: (sl) => sl.netKg }, orden: (sl) => sl.netKg, excel: { titulo: 'Peso a pagar (kg)' }, celda: (sl) => (sl.netKg != null ? formatKg(sl.netKg) : '—') },
      {
        key: 'precioFinal', ancho: 130, anchoExacto: true, derecha: true, label: 'Precio final', ayuda: 'Precio pactado menos la rebaja de precio: es con el que se paga el lote.',
        orden: (sl) => precioFinal(sl), excel: { titulo: 'Precio final ($/kg)', valor: (sl) => precioFinal(sl) },
        celda: (sl) => (
          // En la unidad en que se pactó (ronda 9): $4.40/kg si fue por kilo, con «≈ $/qq» debajo, y al revés.
          <span title={precioEnAmbas(precioFinal(sl), unidad)}>
            <strong>{precioPactadoPartes(precioFinal(sl), unidad, sl.unitCost).principal}</strong>
            <span className="cp-celda-pie">{precioPactadoPartes(precioFinal(sl), unidad, sl.unitCost).secundario}</span>
            {sl.qualityPunishment > 0 && <span className="cp-celda-pie" title={precioEnAmbas(sl.unitCost, unidad)}>Pactado {precioPactadoPartes(sl.unitCost, unidad).principal}</span>}
          </span>
        ),
      },
      { key: 'subtotal', ancho: 120, anchoExacto: true, derecha: true, label: 'Subtotal', ayuda: 'Peso a pagar por precio final.', filtro: { tipo: 'numero', getValue: (sl) => subtotal(sl), formato: (n: number) => fmt(n) }, orden: (sl) => subtotal(sl), excel: { titulo: 'Subtotal ($)' }, celda: (sl) => <strong>{fmt(subtotal(sl))}</strong> },
    ],
  });

  if (loading) return <div className="loading-state">Cargando liquidación...</div>;
  if (!settlement) return <NoEncontrado titulo="Liquidación no encontrada" mensaje="Esta liquidación no existe o ya no está disponible. Revisa el enlace o búscala en la lista." volverA="/cacao/settlements" volverTexto="Volver a Liquidaciones" />;

  const estado = estadoLiquidacion(settlement.status);
  const code = `LIQ-${String(settlement.id).padStart(4, '0')}`;
  // Lo que realmente se le debe pagar: el valor del cacao menos el anticipo que se le descontó.
  const aPagar = Math.round(((settlement.totalAmount || 0) - (settlement.advanceApplied || 0)) * 100) / 100;

  // Lotes con precio fijado distinto del precio con el que se liquidó (solo aviso).
  // Con la diferencia en dólares: (fijado − liquidado) × peso a pagar, a favor del proveedor si se fijó más alto.
  const avisosFijacion: string[] = (settlement.lots || [])
    .filter((sl: any) => sl.fixedPrice != null && Math.abs(sl.fixedPrice - precioFinal(sl)) > 0.00005)
    .map((sl: any) => {
      const dif = Math.round((sl.fixedPrice - precioFinal(sl)) * (sl.netKg ?? sl.quantity) * 100) / 100;
      const quien = dif === 0 ? 'sin diferencia' : dif > 0 ? 'a favor del proveedor' : 'a favor de la empresa';
      return `${sl.lot?.code}: precio fijado $${sl.fixedPrice.toFixed(4)}/kg y liquidado a $${precioFinal(sl).toFixed(4)}/kg. Diferencia: ${dif === 0 ? quien : `${fmt(Math.abs(dif))} ${quien}`}.`;
    });
  const enCero = aPagar < 0.01;

  // Aprueban/rechazan/anulan el gerente o el administrador; quien creó la liquidación no puede aprobarla.
  const puedeDecidir = me?.role === 'ADMIN' || me?.role === 'MANAGER';
  const esQuienLaCreo = me?.id === settlement.createdBy;
  const puedeAnular = settlement.status === 'APPROVED' && !(settlement.payable?.paidAmount > 0);

  async function ejecutar(fn: () => Promise<any>, falla: string, exitoMsg?: { texto: ReactNode; accion?: ReactNode }) {
    setBusy(true);
    setError('');
    try {
      setSettlement(await fn());
      if (exitoMsg) exito.mostrar(exitoMsg.texto, exitoMsg.accion);
    } catch (err: any) {
      setError(apiErrorMessage(err, falla));
    } finally {
      setBusy(false);
      setAccion(null);
    }
  }

  const selectorUnidad = (
    <span className="cc-precio-unidad no-print" role="group" aria-label="Unidad de los precios" title="Unidad en que se muestran los precios">
      <button type="button" aria-pressed={unidad === 'QQ'} onClick={() => setUnidad('QQ')}>$/qq</button>
      <button type="button" aria-pressed={unidad === 'KG'} onClick={() => setUnidad('KG')}>$/kg</button>
    </span>
  );

  // Columna izquierda (quién y cuándo) y derecha (cifras), intercaladas porque la ficha se llena por filas.
  const izquierda = [
    <Par key="prov" etiqueta="Proveedor">{settlement.supplier?.name}</Par>,
    <Par key="fecha" etiqueta="Fecha">{formatDateEc(settlement.date)}</Par>,
    <Par key="periodo" etiqueta="Periodo">{formatDateEc(settlement.periodStart)} – {formatDateEc(settlement.periodEnd)}</Par>,
    <Par key="estado" etiqueta="Estado"><Estado tono={estado.tono}>{estado.label}</Estado></Par>,
  ];
  const derecha = [
    <Par key="peso" etiqueta="Peso a pagar" ayuda="Peso neto de la báscula menos humedad, impurezas y calificación: es el peso por el que se paga.">{formatKg(settlement.totalNetWeight)}</Par>,
    // Descuentos = bruto − neto, ya redondeados: neto + descuentos = bruto se ve exacto (ronda 9).
    <Par key="desc" etiqueta="Descuentos" ayuda="Peso neto de la báscula menos el peso a pagar.">{formatKg(Math.round(((settlement.lots ?? []).reduce((s: number, sl: any) => s + Math.round((sl.quantity || 0) * 100) / 100, 0) - Math.round((settlement.totalNetWeight || 0) * 100) / 100) * 100) / 100)}</Par>,
    <Par key="valor" etiqueta="Valor del cacao">{fmt(settlement.totalAmount)}</Par>,
    ...(settlement.advanceApplied > 0 ? [<Par key="ant" etiqueta="Anticipo descontado"><span className="cc-neg">−{fmt(settlement.advanceApplied)}</span></Par>] : []),
    <Par key="apagar" etiqueta="A pagar" total>{fmt(aPagar)}</Par>,
  ];
  const filas = Math.max(izquierda.length, derecha.length);
  const paresFicha = Array.from({ length: filas }).flatMap((_, k) => [
    izquierda[k] ?? <div key={`vl${k}`} aria-hidden />,
    derecha[k] ?? <div key={`vr${k}`} aria-hidden />,
  ]);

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
          <div style={{ fontSize: '10px', color: '#718096' }}>Liquidación {code}</div>
        </div>
      </div>

      <div className="no-print">
        <PageHeader
          eyebrow="Cacao"
          title={`Liquidación ${code}`}
          onVolver={() => navigate(location.state?.from || '/cacao/settlements')}
          actions={
            <>
              {settlement.status === 'PENDING' && puedeDecidir && (
                <button type="button" className="btn-secondary" onClick={() => setAccion('reject')} disabled={busy}>Rechazar</button>
              )}
              {puedeAnular && puedeDecidir && (
                <button type="button" className="btn-secondary" style={{ color: '#c53030' }} onClick={() => setAccion('cancel')} disabled={busy}>Anular liquidación</button>
              )}
              <button type="button" className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => window.print()}>
                <Download size={14} aria-hidden /> Descargar PDF
              </button>
              {settlement.status === 'PENDING' && puedeDecidir && (
                <button type="button" className="auth-btn" onClick={() => setAccion('approve')} disabled={busy || esQuienLaCreo || enCero} title={enCero ? 'Está en $0: no se puede aprobar' : esQuienLaCreo ? 'La debe aprobar otra persona, no quien la creó' : undefined}>Aprobar</button>
              )}
            </>
          }
        />
      </div>

      <div className="no-print"><ErrorBanner mensaje={error} />{exito.aviso}</div>

      {settlement.status === 'PENDING' && (
        <p className="cc-nota no-print" style={{ marginBottom: 16 }}>
          Esta liquidación está por aprobar. La cuenta por pagar se genera cuando un gerente la apruebe
          {esQuienLaCreo && puedeDecidir ? '; como la creaste tú, debe aprobarla otra persona.' : '.'}
        </p>
      )}
      {settlement.status === 'PENDING' && enCero && (
        <div className="cc-aviso no-print" role="note">
          <strong>Está en $0</strong>
          <span>No se puede aprobar: recházala y créala de nuevo con el precio del lote.</span>
        </div>
      )}
      {(settlement.status === 'REJECTED' || settlement.status === 'CANCELLED') && settlement.decisionReason && (
        <div className="cc-aviso" role="note">
          <strong>{settlement.status === 'REJECTED' ? 'Motivo del rechazo' : 'Motivo de la anulación'}</strong>
          <span>{settlement.decisionReason}</span>
        </div>
      )}

      <Tarjeta titulo="Resumen">
        <Ficha>{paresFicha}</Ficha>
        {Array.isArray(settlement.paymentPlan) && settlement.paymentPlan.length > 0 && (
          <div className="cc-nota" style={{ marginTop: 14 }}>
            <span>Forma de pago prevista</span>
            {settlement.paymentPlan.map((p: any, k: number) => (
              <span key={k}>{PAYMENT_METHOD_LABEL[p.method] || p.method} <strong>{fmt(p.amount)}</strong></span>
            ))}
          </div>
        )}
      </Tarjeta>

      <Tarjeta titulo="Lotes incluidos" acciones={<span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>{selectorUnidad}{!!settlement.lots?.length && t.selectorColumnas}</span>}>
        {!settlement.lots?.length ? (
          <div className="empty-state">No hay lotes en esta liquidación.</div>
        ) : (
          <div className="cp-tabla-detalle">{t.tabla}</div>
        )}
        {!!settlement.lots?.length && (
          <p className="cc-nota" style={{ margin: '10px 0 0' }}>La humedad se descuenta por completo del peso (con 8 %, se restan 8 kg por cada 100 kg): es agua y no se paga como cacao. Se usó lo que midió la báscula en cada entrega; si no hubo medición, el porcentaje de la calidad.</p>
        )}
        {avisosFijacion.length > 0 && (
          <div role="note" className="cc-aviso no-print" style={{ display: 'block', marginTop: 14, marginBottom: 0 }}>
            <strong>Precio fijado distinto del liquidado</strong>
            <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
              {avisosFijacion.map((a, k) => <li key={k}>{a}</li>)}
            </ul>
            <div style={{ marginTop: 4 }}>La diferencia es informativa: la fijación de precio no cambia el costo del lote ni lo que se paga, y no genera ningún pago ni cobro.</div>
          </div>
        )}
      </Tarjeta>

      {settlement.payable && (() => {
        const cuenta = estadoCuenta(settlement.payable.status);
        return (
          <Tarjeta titulo={`Pago #${settlement.payable.id} · ${({ PAID: 'Pagado', PARTIAL: 'Pago parcial', CANCELLED: 'Anulado' } as Record<string, string>)[settlement.payable.status] ?? 'Pendiente'}`}>
            <Ficha>
              <Par etiqueta="Vence">{formatDateEc(settlement.payable.dueDate)}</Par>
              <Par etiqueta={settlement.advanceApplied > 0 ? 'A pagar (descontado el anticipo)' : 'A pagar'}>{fmt(settlement.payable.totalAmount)}</Par>
              <Par etiqueta="Estado"><Estado tono={cuenta.tono}>{cuenta.label}</Estado></Par>
              <Par etiqueta="Pagado">{fmt(settlement.payable.paidAmount)}</Par>
            </Ficha>
          </Tarjeta>
        );
      })()}

      {accion === 'approve' && (
        <ConfirmDialog
          title="Aprobar liquidación"
          message={`Vas a aprobar ${code} por ${fmt(settlement.totalAmount)}${settlement.advanceApplied > 0 ? `, con un anticipo descontado de ${fmt(settlement.advanceApplied)} (a pagar ${fmt(aPagar)})` : ''}. Se generará la cuenta por pagar y ya se podrá pagar.`}
          confirmLabel="Aprobar"
          onCancel={() => setAccion(null)}
          onConfirm={() => ejecutar(() => approveSettlement(settlement.id), 'No se pudo aprobar la liquidación.', {
            texto: <>Liquidación <Codigo>{code}</Codigo> aprobada: la cuenta por pagar ya existe.</>,
          })}
        />
      )}
      {accion === 'reject' && (
        <MotivoDialog
          tipo="LIQUIDACION"
          title="Rechazar liquidación"
          message="Indica el motivo del rechazo. Los lotes quedarán libres para liquidarse otra vez."
          confirmLabel="Rechazar"
          onCancel={() => setAccion(null)}
          onConfirm={(reason) => ejecutar(() => rejectSettlement(settlement.id, reason), 'No se pudo rechazar la liquidación.')}
        />
      )}
      {accion === 'cancel' && (
        <MotivoDialog
          tipo="LIQUIDACION"
          title="Anular liquidación"
          message="Indica el motivo de la anulación. Se anula también la cuenta por pagar (y sus solicitudes de pago abiertas) y los lotes quedan libres."
          confirmLabel="Anular"
          onCancel={() => setAccion(null)}
          onConfirm={(reason) => ejecutar(() => cancelSettlement(settlement.id, reason), 'No se pudo anular la liquidación.')}
        />
      )}
    </div>
  );
}
