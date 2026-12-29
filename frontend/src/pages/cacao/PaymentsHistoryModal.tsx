import { useState, type ReactNode } from 'react';
import MotivoDialog from './MotivoDialog';
import ErrorBanner from '../../components/common/ErrorBanner';
import { apiErrorMessage, formatDateEc, formatMoney, PAYMENT_METHOD_LABEL } from './utils';
import { Estado } from './ui';
import { useTablaCacao } from './useTablaCacao';
import './cacao-pagos.css';

interface Props {
  title: string;
  /** 'pago' para cuentas por pagar, 'cobro' para cuentas por cobrar. */
  noun: 'pago' | 'cobro';
  payments: any[];
  canVoid: boolean;
  /** Línea informativa sobre la tabla (p. ej. el anticipo que ya se descontó de esta cuenta). */
  nota?: ReactNode;
  onVoid: (paymentId: number, reason: string) => Promise<void>;
  onClose: () => void;
}

/** Movimientos de una cuenta por pagar o por cobrar, con la opción de anular uno registrado por error. */
export default function PaymentsHistoryModal({ title, noun, payments, canVoid, nota, onVoid, onClose }: Props) {
  const [voidingId, setVoidingId] = useState<number | null>(null);
  const [error, setError] = useState('');

  async function handleVoid(reason: string) {
    if (voidingId == null) return;
    setError('');
    try {
      await onVoid(voidingId, reason);
    } catch (err: any) {
      setError(apiErrorMessage(err, `No se pudo anular el ${noun}.`));
    } finally {
      setVoidingId(null);
    }
  }

  // Movimientos con el botón «Columnas»: cada persona elige qué ve, en qué orden y de qué ancho. Una clave por tipo (pagos / cobros).
  const t = useTablaCacao<any>({
    recordar: false, // ventana: cada vez puede ser de otra cosa
    clave: `historial-${noun}`,
    filas: payments,
    idFila: (p) => p.id,
    anchoAcciones: 100,
    estiloFila: (p) => (p.voidedAt ? { color: '#a0aec0' } : undefined),
    principal: { key: 'fecha', ancho: 105, anchoExacto: true, label: 'Fecha', filtro: { tipo: 'fecha', getValue: (p) => p.createdAt }, orden: (p) => new Date(p.createdAt).getTime(), excel: { tipo: 'fecha' }, celda: (p) => formatDateEc(p.createdAt) },
    columnas: [
      { key: 'monto', ancho: 115, anchoExacto: true, derecha: true, label: 'Monto', filtro: { tipo: 'numero', getValue: (p) => Number(p.amount), formato: (n: number) => formatMoney(n) }, orden: (p) => Number(p.amount), excel: { tipo: 'moneda', titulo: 'Monto ($)' }, celda: (p) => (p.voidedAt ? <s>{formatMoney(p.amount)}</s> : <strong>{formatMoney(p.amount)}</strong>) },
      { key: 'metodo', ancho: 125, anchoExacto: true, label: 'Método', filtro: { tipo: 'valores', getValues: (p) => PAYMENT_METHOD_LABEL[p.method] || p.method }, orden: (p) => PAYMENT_METHOD_LABEL[p.method] || p.method, celda: (p) => PAYMENT_METHOD_LABEL[p.method] || p.method },
      { key: 'referencia', ancho: 150, anchoExacto: true, label: 'Referencia', filtro: { tipo: 'texto', getValue: (p) => p.reference }, orden: (p) => p.reference, excel: { valor: (p) => p.reference || '' }, celda: (p) => p.reference || '—' },
      {
        key: 'estado', ancho: 160, anchoExacto: true, label: 'Estado',
        filtro: { tipo: 'valores', getValues: (p) => (p.voidedAt ? 'Anulado' : 'Vigente') }, orden: (p) => (p.voidedAt ? 'Anulado' : 'Vigente'),
        excel: { valor: (p) => (p.voidedAt ? `Anulado${p.voidReason ? `: ${p.voidReason}` : ''}` : 'Vigente') },
        celda: (p) => (<>
          {p.voidedAt
            ? <Estado tono="neutro" title={p.voidReason || undefined}>Anulado</Estado>
            : <Estado tono="ok">Vigente</Estado>}
          {p.voidedAt && p.voidReason && <span className="cc-sub" title={p.voidReason}>{p.voidReason}</span>}
        </>),
      },
    ],
    acciones: canVoid ? (p) => (
      !p.voidedAt ? <button className="btn-sm-edit btn-sm-edit--texto" onClick={() => setVoidingId(p.id)}>Anular</button> : null
    ) : undefined,
  });

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{title}</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          <ErrorBanner mensaje={error} />
          {nota && <div className="cc-nota"><span>{nota}</span></div>}
          {payments.length === 0 ? (
            <div className="empty-state">No hay movimientos registrados.</div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>{t.selectorColumnas}</div>
              {t.tabla}
            </>
          )}
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>Cerrar</button>
        </div>
      </div>

      {voidingId != null && (
        <MotivoDialog
          tipo="PAGO"
          title={`Anular ${noun}`}
          message={`Indica el motivo. La cuenta recupera el saldo de este ${noun}.`}
          confirmLabel="Anular"
          onCancel={() => setVoidingId(null)}
          onConfirm={handleVoid}
        />
      )}
    </div>
  );
}
