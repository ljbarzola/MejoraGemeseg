import { useState, useEffect } from 'react';
import PageHeader from '../../../components/common/PageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { getReceivables, receiveReceivable, voidReceipt } from '../../../services/cacao.service';
import { getUser } from '../../../services/auth.service';
import { formatDateEc, formatMoney, estadoCuenta, apiErrorMessage } from '../utils';
import FormModal from '../../../components/common/FormModal';
import PaymentsHistoryModal from '../PaymentsHistoryModal';
import { useTablaCacao } from '../useTablaCacao';
import { Estado, Codigo, Rejilla, Campo, useAvisoExito } from '../ui';
import SelectorCacao from '../SelectorCacao';
// Métodos de pago que se pueden elegir al registrar un pago o cobro.
const METODOS_PAGO = [{ value: 'TRANSFER', label: 'Transferencia' }, { value: 'CASH', label: 'Efectivo' }, { value: 'CHECK', label: 'Cheque' }];

import '../../../components/common/select-flecha.css';
import '../cacao-pagos.css';

export default function ReceivablesList() {
  const exito = useAvisoExito();
  const [receivables, setReceivables] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [historyId, setHistoryId] = useState<number | null>(null);
  const [receiveForm, setReceiveForm] = useState({ amount: '', method: 'TRANSFER', reference: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const canVoid = getUser()?.role === 'ADMIN';

  const load = () => {
    setLoading(true);
    return getReceivables().then(setReceivables).finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const editing = receivables.find((r) => r.id === editingId);
  const remainingOf = (r: any) => Math.round((r.totalAmount - r.receivedAmount) * 100) / 100;

  function startReceive(r: any) {
    setError('');
    setEditingId(r.id);
    setReceiveForm({ amount: remainingOf(r).toFixed(2), method: 'TRANSFER', reference: '' });
  }

  async function handleReceive() {
    if (!editing) return;
    const amount = Number(receiveForm.amount);
    if (!receiveForm.amount || !(amount > 0)) { setError('El monto debe ser mayor a cero'); return; }
    if (amount > remainingOf(editing) + 0.005) { setError(`El monto no puede superar el saldo pendiente (${formatMoney(remainingOf(editing))})`); return; }
    setSaving(true);
    setError('');
    try {
      await receiveReceivable(editing.id, {
        amount,
        method: receiveForm.method,
        reference: receiveForm.reference.trim() || undefined,
      });
      exito.mostrar('Cobro registrado');
      setEditingId(null);
      load();
    } catch (err: any) {
      setError(apiErrorMessage(err, 'No se pudo registrar el cobro. Revisa los datos e inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  const fmt = formatMoney;
  const history = receivables.find((r) => r.id === historyId);

  const { tabla, selectorColumnas, buscador, botonExportar, limpiarBusqueda, hayBusqueda } = useTablaCacao<any>({
    clave: 'cuentas-por-cobrar',
    filas: receivables,
    idFila: (r) => r.id,
    ordenInicial: 'vence',
    principal: { key: 'cliente', filtro: { tipo: 'valores', vacio: 'Sin cliente', getValues: (r) => (r.client?.name ? { valor: String(r.client.id ?? r.client.name), etiqueta: r.client.name } : null) }, ancho: 200, label: 'Cliente', orden: (r) => r.client?.name, celda: (r) => r.client?.name || '—' },
    columnas: [
      { key: 'embarque', filtro: { tipo: 'texto', getValue: (r) => r.shipment?.contractRef }, ancho: 150, label: 'Embarque', orden: (r) => r.shipment?.contractRef, celda: (r) => <Codigo>{r.shipment?.contractRef}</Codigo> },
      { key: 'total', filtro: { tipo: 'numero', formato: (n) => fmt(n), getValue: (r) => r.totalAmount }, excel: { tipo: 'moneda', titulo: 'Valor de la venta ($)' }, derecha: true, ancho: 130, label: 'Venta', orden: (r) => r.totalAmount, celda: (r) => fmt(r.totalAmount) },
      {
        key: 'saldo', filtro: { tipo: 'numero', formato: (n) => fmt(n), getValue: (r) => remainingOf(r) }, excel: { tipo: 'moneda', titulo: 'Saldo ($)' }, derecha: true, ancho: 130,
        label: 'Saldo',
        orden: (r) => remainingOf(r),
        celda: (r) => <strong>{fmt(remainingOf(r))}</strong>,
      },
      { key: 'vence', filtro: { tipo: 'fecha', soloDia: true, getValue: (r) => r.dueDate }, excel: { tipo: 'fecha', titulo: 'Fecha de vencimiento' }, ancho: 120, label: 'Vence', orden: (r) => new Date(r.dueDate).getTime(), celda: (r) => formatDateEc(r.dueDate) },
      {
        key: 'estado', filtro: { tipo: 'valores', getValues: (r) => ({ valor: r.status, etiqueta: estadoCuenta(r.status).label }) }, ancho: 140,
        label: 'Estado',
        orden: (r) => estadoCuenta(r.status).label,
        celda: (r) => {
          const estado = estadoCuenta(r.status);
          return <Estado tono={estado.tono}>{estado.label}</Estado>;
        },
      },
      { key: 'cobrado', ocultaPorDefecto: true, filtro: { tipo: 'numero', formato: (n) => fmt(n), getValue: (r) => r.receivedAmount }, excel: { tipo: 'moneda', titulo: 'Cobrado ($)' }, derecha: true, ancho: 130, label: 'Cobrado', orden: (r) => r.receivedAmount, celda: (r) => fmt(r.receivedAmount) },
    ],
    // «Cobrar» e «Historial» tienen cada uno su sitio fijo: si la fila no tiene «Cobrar», el hueco queda y «Historial» no se mueve.
    anchoAcciones: 224,
    acciones: (r) => (
      <div className="cc-acciones-fijas">
        {r.status !== 'RECEIVED' && r.status !== 'CANCELLED'
          ? <button className="btn-sm-edit btn-sm-edit--texto" title="Registrar un cobro de esta cuenta" onClick={() => startReceive(r)}>Cobrar</button>
          : <span aria-hidden />}
        {r.payments?.length > 0
          ? <button className="btn-sm-edit btn-sm-edit--texto" onClick={() => { setError(''); setHistoryId(r.id); }} title="Historial de cobros de esta cuenta" aria-label="Historial de cobros">Historial</button>
          : <span aria-hidden />}
      </div>
    ),
  });

  return (
    <div className="page-container">
      <PageHeader eyebrow="Cacao" title="Cuentas por cobrar" description="Lo que te deben tus clientes. Cada cuenta nace con un embarque." />

      <div className="filter-bar filter-bar--cacao">
        <div className="filter-bar-fields">{buscador}</div>
        <div className="filter-bar-actions">
          {selectorColumnas}
          {botonExportar}
          <ClearFiltersButton onClear={limpiarBusqueda} disabled={!hayBusqueda} />
        </div>
      </div>

      {exito.aviso}

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando cuentas por cobrar...</div>
        ) : receivables.length === 0 ? (
          <div className="empty-state">No hay cuentas por cobrar. Se crean solas cuando registras un embarque.</div>
        ) : (
          tabla
        )}
      </div>

      {editing && (
        <FormModal
          title="Cobrar"
          descripcion="Anota lo que te pagó el cliente; el saldo de la cuenta baja de inmediato."
          tamano="sm"
          className="cc-modal"
          submitLabel="Registrar cobro"
          saving={saving}
          error={error}
          onClose={() => setEditingId(null)}
          onSubmit={handleReceive}
        >
          <div className="cp-cuenta-resumen">
            <strong>{editing.client?.name}</strong>
            <span>Saldo pendiente <strong className="cp-cuenta-cifra">{fmt(remainingOf(editing))}</strong></span>
          </div>
          <Rejilla>
            <Campo etiqueta="Monto ($)" htmlFor="cobro-monto" obligatorio ancho={6}>
              <input id="cobro-monto" type="number" inputMode="decimal" step="0.01" min="0" value={receiveForm.amount} onChange={(e) => setReceiveForm({ ...receiveForm, amount: e.target.value })} />
            </Campo>
            <Campo etiqueta="Método de cobro" htmlFor="cobro-metodo" ancho={6}>
              <SelectorCacao id="cobro-metodo" value={receiveForm.method} options={METODOS_PAGO} onChange={(v) => setReceiveForm({ ...receiveForm, method: String(v) || 'TRANSFER' })} />
            </Campo>
            <Campo etiqueta="Referencia" htmlFor="cobro-ref" ancho={12}>
              <input id="cobro-ref" type="text" maxLength={120} autoComplete="off" value={receiveForm.reference} onChange={(e) => setReceiveForm({ ...receiveForm, reference: e.target.value })} placeholder="Nro. de comprobante o de transferencia" />
            </Campo>
          </Rejilla>
        </FormModal>
      )}

      {history && (
        <PaymentsHistoryModal
          title={`Historial de cobros de ${history.client?.name || 'la cuenta'}`}
          noun="cobro"
          payments={history.payments || []}
          canVoid={canVoid}
          onVoid={async (paymentId, reason) => { await voidReceipt(paymentId, reason); await load(); }}
          onClose={() => setHistoryId(null)}
        />
      )}
    </div>
  );
}
