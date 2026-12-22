import { useMemo, useState } from 'react';
import SelectPropio from './SelectPropio';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import DateInput from '../common/DateInput';
import { dinero } from '../ventas/dashboard/DashboardBits';
import { registrarPagoGasto, type GastoDetalle } from '../../services/contabilidad-gastos.service';
import { numeroDe, useCatalogosGastos } from '../../utils/gastos';
import { hoyIso, mensajeDe, textoDia } from '../../utils/facturacion';
import '../../pages/contabilidad/gastos.css';

/**
 * Registrar un pago (total o abono) a un gasto a crédito: el espejo de «Registrar cobro» de las facturas. El monto arranca
 * con el saldo y no puede pasarlo; se pueden hacer varios abonos hasta dejarlo en $0.
 */
export default function RegistrarPagoGastoModal({
  gasto, onClose, onHecho,
}: {
  gasto: { id: number; numero: string; proveedorNombre: string; saldo: number; fechaEmision: string };
  onClose: () => void;
  onHecho: (g: GastoDetalle) => void;
}) {
  const cat = useCatalogosGastos();
  const hoy = hoyIso();
  const [fecha, setFecha] = useState(hoy);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [monto, setMonto] = useState(gasto.saldo.toFixed(2));
  const [medio, setMedio] = useState('TRANSFERENCIA');
  const [banco, setBanco] = useState('');
  const [referencia, setReferencia] = useState('');
  const [observaciones, setObservaciones] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const valor = numeroDe(monto);
  const fechaFuera = !!fecha && (fecha > hoy || fecha < gasto.fechaEmision);
  const faltan = useMemo(() => {
    const f: FaltaFormulario[] = [];
    if (!fecha) f.push({ id: 'pago-fecha', etiqueta: 'Fecha' });
    else if (fechaInvalida || fechaFuera) f.push({ id: 'pago-fecha', etiqueta: 'Fecha', tipo: 'revisar' });
    if (!monto.trim()) f.push({ id: 'pago-monto', etiqueta: 'Monto' });
    else if (valor === null || valor <= 0 || valor > gasto.saldo + 0.005) f.push({ id: 'pago-monto', etiqueta: 'Monto', tipo: 'revisar' });
    return f;
  }, [fecha, fechaInvalida, fechaFuera, monto, valor, gasto.saldo]);

  async function guardar() {
    setError('');
    setGuardando(true);
    try {
      const g = await registrarPagoGasto(gasto.id, {
        fecha, monto: valor ?? 0, medio, banco: banco.trim() || undefined, referencia: referencia.trim() || undefined, observaciones: observaciones.trim() || undefined,
      });
      onHecho(g);
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo registrar el pago. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  const parcial = valor !== null && valor > 0 && valor < gasto.saldo - 0.005;
  return (
    <FormModal avisarAlDescartar
      title="Registrar pago"
      descripcion={`${gasto.numero} de ${gasto.proveedorNombre}. Saldo pendiente: ${dinero(gasto.saldo)}.`}
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Registrar pago"
      saving={guardando}
      error={error}
      tamano="sm"
      alineado
      faltan={faltan}
    >
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="pago-fecha">Fecha del pago *</label>
          <div id="pago-fecha-campo" className={fechaFuera || fechaInvalida ? 'gasto-campo-error' : undefined}>
            <DateInput id="pago-fecha" value={fecha} onChange={setFecha} onInvalidoChange={setFechaInvalida} min={gasto.fechaEmision} max={hoy} required placeholder="Ej: 07/12/2026" />
          </div>
          {fechaFuera && <p className="gasto-ayuda gasto-ayuda--error">Entre el {textoDia(gasto.fechaEmision)} (emisión) y hoy.</p>}
        </div>
        <div className="form-group">
          <label htmlFor="pago-monto">Monto *</label>
          <input id="pago-monto" className={valor === null || (valor ?? 0) > gasto.saldo + 0.005 ? 'gasto-campo-error' : undefined} value={monto}
            onChange={(e) => setMonto(e.target.value)} inputMode="decimal" placeholder="Ej: 150.00" />
          <p className={(valor ?? 0) > gasto.saldo + 0.005 ? 'gasto-ayuda gasto-ayuda--error' : 'gasto-ayuda'}>
            {(valor ?? 0) > gasto.saldo + 0.005 ? `No puede pasar de ${dinero(gasto.saldo)}.` : parcial ? `Abono: quedará ${dinero(gasto.saldo - (valor ?? 0))} por pagar.` : 'Paga todo el saldo.'}
          </p>
        </div>
      </div>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="pago-medio">Medio de pago *</label>
          <SelectPropio id="pago-medio" value={medio} onChange={(e) => setMedio(e.target.value)}>
            {cat && Object.entries(cat.mediosPago).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </SelectPropio>
        </div>
        <div className="form-group">
          <label htmlFor="pago-banco">Banco</label>
          <input id="pago-banco" value={banco} onChange={(e) => setBanco(e.target.value)} maxLength={80} placeholder="Ej: Banco Pichincha" />
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="pago-ref">Referencia</label>
        <input id="pago-ref" value={referencia} onChange={(e) => setReferencia(e.target.value)} maxLength={120} placeholder="Ej: Transferencia 4521" />
      </div>
      <div className="form-group">
        <label htmlFor="pago-obs">Observaciones</label>
        <textarea id="pago-obs" className="form-textarea" rows={2} value={observaciones} onChange={(e) => setObservaciones(e.target.value)} maxLength={300} />
      </div>
    </FormModal>
  );
}
