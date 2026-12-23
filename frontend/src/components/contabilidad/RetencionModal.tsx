import { useEffect, useState } from 'react';
import FormModal from '../common/FormModal';
import DateInput from '../common/DateInput';
import { dinero } from '../ventas/dashboard/DashboardBits';
import { getBasesRetencion, registrarRetencion, type FacturaDetalle } from '../../services/contabilidad.service';
import { hoyIso, mensajeDe } from '../../utils/facturacion';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
// Porcentajes que más se usan; el campo admite cualquier otro valor.
const PCT_IVA = [10, 20, 30, 50, 70, 100];
const PCT_RENTA = [1, 1.75, 2, 2.75, 8, 10];

/**
 * Registrar una retención recibida: el cliente (agente de retención) no paga toda la factura, retiene una parte del IVA
 * y/o del impuesto a la renta y la entrega al SRI; nos da un «comprobante de retención». Aquí se anota ese comprobante y
 * la parte retenida queda como saldada en la factura (sin ser dinero que entró al banco). Los valores los calcula el
 * servidor sobre la base de la factura; aquí se ven antes de guardar.
 */
export default function RetencionModal({
  factura, onClose, onHecho,
}: {
  factura: FacturaDetalle;
  onClose: () => void;
  onHecho: (detalle: FacturaDetalle) => void;
}) {
  const [fecha, setFecha] = useState(hoyIso());
  const [comprobante, setComprobante] = useState('');
  const [autorizacion, setAutorizacion] = useState('');
  const [ivaPct, setIvaPct] = useState('');
  const [rentaPct, setRentaPct] = useState('');
  const [bases, setBases] = useState<{ ivaBase: number; rentaBase: number } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getBasesRetencion(factura.id).then(setBases).catch(() => setBases({ ivaBase: factura.iva, rentaBase: factura.baseImponible }));
  }, [factura.id, factura.iva, factura.baseImponible]);

  const ivaValor = r2(((bases?.ivaBase ?? 0) * (Number(ivaPct) || 0)) / 100);
  const rentaValor = r2(((bases?.rentaBase ?? 0) * (Number(rentaPct) || 0)) / 100);
  const total = r2(ivaValor + rentaValor);

  async function guardar() {
    setError('');
    if (!/^\d{3}-?\d{3}-?\d{9}$/.test(comprobante.trim())) { setError('El número del comprobante debe tener el formato 001-001-000000001.'); return; }
    if (!(Number(ivaPct) > 0) && !(Number(rentaPct) > 0)) { setError('Indica el porcentaje retenido de IVA, de renta o de los dos.'); return; }
    if (total > factura.saldo + 0.005) { setError(`La retención (${dinero(total)}) supera el saldo de la factura (${dinero(factura.saldo)}).`); return; }
    setGuardando(true);
    try {
      onHecho(await registrarRetencion(factura.id, {
        fecha, numeroComprobante: comprobante.trim(), autorizacion: autorizacion.trim() || undefined,
        ivaPct: Number(ivaPct) || 0, rentaPct: Number(rentaPct) || 0,
      }));
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo registrar la retención. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  const fila = (titulo: string, ayuda: string, base: number, pct: string, setPct: (v: string) => void, opciones: number[], valor: number) => (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '10px 14px', display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 13 }}>{titulo}</strong>
        <span style={{ fontSize: 12, color: '#718096' }}>{ayuda}: <b style={{ fontFamily: 'monospace' }}>{dinero(base)}</b></span>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {opciones.map((o) => (
          <button key={o} type="button" className={Number(pct) === o ? 'auth-btn' : 'btn-secondary'} style={{ padding: '3px 10px', fontSize: 12 }} onClick={() => setPct(String(o))}>{o}%</button>
        ))}
        <input type="number" min={0} max={100} step="0.01" value={pct} onChange={(e) => setPct(e.target.value)} aria-label={`Porcentaje de ${titulo}`} placeholder="Otro %" style={{ width: 90 }} />
        <button type="button" className="btn-secondary" style={{ padding: '3px 10px', fontSize: 12 }} onClick={() => setPct('')} disabled={!pct}>Quitar</button>
        <span style={{ marginLeft: 'auto', fontFamily: 'monospace', fontWeight: 700 }}>{dinero(valor)}</span>
      </div>
    </div>
  );

  return (
    <FormModal avisarAlDescartar
      title={`Registrar retención · factura ${factura.numero ?? ''}`}
      descripcion={`${factura.clienteNombre} retuvo una parte del IVA y/o de la renta y te dio un comprobante de retención. Esa parte queda saldada en la factura, pero no es dinero que entró al banco. Saldo actual: ${dinero(factura.saldo)}.`}
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Registrar retención"
      saving={guardando}
      error={error}
      tamano="md"
    >
      <div className="form-row">
        <div className="form-group">
          <label>Fecha del comprobante *</label>
          <DateInput value={fecha} onChange={setFecha} min={factura.fechaEmision} max={hoyIso()} required />
        </div>
        <div className="form-group" style={{ flex: 1.4 }}>
          <label>N.º del comprobante de retención *</label>
          <input value={comprobante} onChange={(e) => setComprobante(e.target.value)} maxLength={20} placeholder="001-001-000000001" style={{ fontFamily: 'monospace' }} />
        </div>
      </div>
      <div className="form-group">
        <label>N.º de autorización del SRI (opcional)</label>
        <input value={autorizacion} onChange={(e) => setAutorizacion(e.target.value)} maxLength={60} placeholder="Solo dígitos, está en el comprobante" style={{ fontFamily: 'monospace' }} />
      </div>

      {fila('Retención de IVA', 'IVA de la factura', bases?.ivaBase ?? 0, ivaPct, setIvaPct, PCT_IVA, ivaValor)}
      {fila('Retención de impuesto a la renta', 'Base imponible de la factura', bases?.rentaBase ?? 0, rentaPct, setRentaPct, PCT_RENTA, rentaValor)}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', borderTop: '1px solid #e2e8f0', paddingTop: 10 }}>
        <span style={{ fontSize: 13 }}>Total retenido → saldo que queda: <b style={{ fontFamily: 'monospace' }}>{dinero(Math.max(0, factura.saldo - total))}</b></span>
        <strong style={{ fontFamily: 'monospace', fontSize: 16 }}>{dinero(total)}</strong>
      </div>
    </FormModal>
  );
}
