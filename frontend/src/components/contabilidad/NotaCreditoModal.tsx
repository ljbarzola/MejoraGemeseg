import { useMemo, useState } from 'react';
import { Trash2 } from 'lucide-react';
import FormModal from '../common/FormModal';
import DateInput from '../common/DateInput';
import { dinero } from '../ventas/dashboard/DashboardBits';
import { crearNotaCredito, type FacturaDetalle } from '../../services/contabilidad.service';
import { calcularTotales, hoyIso, mensajeDe } from '../../utils/facturacion';

const CAMPO_LINEA = { width: '100%', boxSizing: 'border-box', padding: '5px 8px', fontSize: 13, textAlign: 'right' } as const;

/**
 * Nota de crédito: corrige una factura ya emitida SIN borrarla. Arranca como copia de la factura (anularla completa) y se
 * edita para devolver solo una parte: se quitan líneas o se baja la cantidad o el precio. No puede pasar del saldo que el
 * cliente todavía debe. Emite su propio número y rebaja la deuda de la factura.
 */
export default function NotaCreditoModal({
  factura, onClose, onHecho,
}: {
  factura: FacturaDetalle;
  onClose: () => void;
  onHecho: (detalle: FacturaDetalle) => void;
}) {
  const [fecha, setFecha] = useState(hoyIso());
  const [motivo, setMotivo] = useState('');
  const [lineas, setLineas] = useState(() =>
    factura.lineas.map((l) => ({ facturaLineaId: l.id, tope: l.cantidad, codigo: l.codigo ?? '', descripcion: l.descripcion, cantidad: String(l.cantidad), precioUnitario: String(l.precioUnitario), ivaPct: l.ivaPct })),
  );
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const numeros = lineas.map((l) => ({ cantidad: Number(l.cantidad) || 0, precioUnitario: Number(l.precioUnitario) || 0, ivaPct: l.ivaPct }));
  const calc = useMemo(
    () => calcularTotales(numeros, factura.descuentoTipo, factura.descuentoValor),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lineas, factura.descuentoTipo, factura.descuentoValor],
  );
  const pasaDelSaldo = calc.total > factura.saldo + 0.005;
  const exceso = Math.round((calc.total - factura.saldo) * 100) / 100;
  // Cantidad que se acredita de una línea por encima de lo facturado (el servidor también lo rechaza).
  const lineaConExceso = lineas.findIndex((l) => (Number(l.cantidad) || 0) > l.tope + 1e-9);

  const cambiar = (i: number, cambio: Partial<(typeof lineas)[number]>) => setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, ...cambio } : l)));

  async function guardar() {
    setError('');
    if (motivo.trim().length < 3) { setError('Escribe el motivo de la nota de crédito.'); return; }
    if (!lineas.length) { setError('Deja al menos una línea.'); return; }
    if (lineas.some((l) => !l.descripcion.trim())) { setError('Todas las líneas necesitan una descripción.'); return; }
    if (numeros.some((l) => !(l.cantidad > 0))) { setError('La cantidad de cada línea debe ser mayor que cero.'); return; }
    if (!(calc.total > 0)) { setError('El total de la nota de crédito debe ser mayor que cero.'); return; }
    if (pasaDelSaldo) { setError(`La nota de crédito (${dinero(calc.total)}) supera el saldo de la factura (${dinero(factura.saldo)}) por ${dinero(exceso)}. Quita líneas o baja cantidades hasta que el total no pase del saldo.`); return; }
    if (lineaConExceso >= 0) { setError(`«${lineas[lineaConExceso].descripcion}»: la factura tiene ${lineas[lineaConExceso].tope} y no se puede acreditar más que eso.`); return; }
    setGuardando(true);
    try {
      onHecho(await crearNotaCredito(factura.id, {
        fecha, motivo: motivo.trim(), descuentoTipo: factura.descuentoTipo, descuentoValor: factura.descuentoValor,
        lineas: lineas.map((l, i) => ({ facturaLineaId: l.facturaLineaId, codigo: l.codigo.trim() || undefined, descripcion: l.descripcion.trim(), cantidad: numeros[i].cantidad, precioUnitario: numeros[i].precioUnitario, ivaPct: l.ivaPct })),
      }));
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo emitir la nota de crédito. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal
      title={`Nota de crédito sobre la factura ${factura.numero ?? ''}`}
      descripcion={`Corrige la factura sin borrarla y baja lo que ${factura.clienteNombre} debe. Arranca con todas las líneas (anula todo lo pendiente): quita líneas o baja cantidades para devolver solo una parte. Saldo actual: ${dinero(factura.saldo)}.`}
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Emitir nota de crédito"
      saving={guardando}
      error={error}
      tamano="lg"
    >
      <div className="form-row">
        <div className="form-group">
          <label>Fecha *</label>
          <DateInput value={fecha} onChange={setFecha} min={factura.fechaEmision} max={hoyIso()} required />
        </div>
        <div className="form-group" style={{ flex: 3 }}>
          <label>Motivo *</label>
          <input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Ej: Devolución de 2 equipos / error en el valor facturado" />
        </div>
      </div>

      <div>
        <label style={{ display: 'block', fontWeight: 600, fontSize: 13, marginBottom: 6 }}>Lo que se acredita</label>
        <table className="tasks-table tabla-lineas" style={{ width: '100%', tableLayout: 'fixed' }}>
          <colgroup>
            <col />
            <col style={{ width: 112 }} />
            <col style={{ width: 144 }} />
            <col style={{ width: 64 }} />
            <col style={{ width: 158 }} />
            <col style={{ width: 48 }} />
          </colgroup>
          <thead>
            <tr>
              <th>Descripción</th>
              <th>Cant.</th>
              <th>Precio</th>
              <th>IVA</th>
              <th style={{ textAlign: 'right' }}>Total</th>
              <th><span className="visually-hidden">Quitar</span></th>
            </tr>
          </thead>
          <tbody>
            {lineas.map((l, i) => (
              <tr key={i}>
                <td style={{ overflowWrap: 'anywhere', fontSize: 13 }} title="La descripción es la de la factura">{l.descripcion}</td>
                <td><input style={CAMPO_LINEA} type="number" min={0} step="any" value={l.cantidad} onChange={(e) => cambiar(i, { cantidad: e.target.value })} aria-label="Cantidad" /></td>
                <td><input style={CAMPO_LINEA} type="number" min={0} step="0.01" value={l.precioUnitario} onChange={(e) => cambiar(i, { precioUnitario: e.target.value })} aria-label="Precio unitario" /></td>
                <td style={{ textAlign: 'center' }}>{l.ivaPct}%</td>
                <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 600, whiteSpace: 'nowrap' }}>{dinero(calc.totales[i])}</td>
                <td>
                  <button type="button" className="btn-secondary icon-btn" onClick={() => setLineas((ls) => ls.filter((_, j) => j !== i))} aria-label="Quitar línea" title="Quitar línea">
                    <Trash2 size={15} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {lineas.length === 0 && <p style={{ margin: '8px 0 0', color: '#c53030', fontSize: 13 }}>No queda ninguna línea: la nota de crédito necesita al menos una.</p>}
      </div>

      <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 14px', fontSize: 13, display: 'grid', gap: 6, maxWidth: 380, marginLeft: 'auto' }}>
        {calc.descuento > 0 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#c53030' }}><span>Descuento (el de la factura)</span><span style={{ fontFamily: 'monospace' }}>−{dinero(calc.descuento)}</span></div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Base imponible</span><span style={{ fontFamily: 'monospace' }}>{dinero(calc.base)}</span></div>
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>IVA</span><span style={{ fontFamily: 'monospace' }}>{dinero(calc.iva)}</span></div>
        <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid #e2e8f0', paddingTop: 6, fontSize: 15 }}><strong>Total a acreditar</strong><strong style={{ fontFamily: 'monospace', color: pasaDelSaldo ? '#c53030' : undefined }}>{dinero(calc.total)}</strong></div>
        <div style={{ display: 'flex', justifyContent: 'space-between', color: pasaDelSaldo ? '#c53030' : '#718096' }}><span>Saldo que quedaría</span><span style={{ fontFamily: 'monospace' }}>{pasaDelSaldo ? '−' : ''}{dinero(Math.abs(factura.saldo - calc.total))}</span></div>
        {pasaDelSaldo && (
          <div className="dash-aviso" role="alert" style={{ marginTop: 2 }}>
            <span><strong>Pasa del saldo por {dinero(exceso)}.</strong> La factura solo debe {dinero(factura.saldo)}: quita líneas o baja cantidades.</span>
          </div>
        )}
      </div>
    </FormModal>
  );
}
