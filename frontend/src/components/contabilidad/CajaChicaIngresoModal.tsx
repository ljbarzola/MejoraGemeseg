import { useMemo, useState } from 'react';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import DateInput from '../common/DateInput';
import { dinero } from '../ventas/dashboard/DashboardBits';
import { registrarIngresoCaja, type CajaChicaDetalle } from '../../services/contabilidad-caja-chica.service';
import { hoyIso, mensajeDe } from '../../utils/facturacion';
import '../../pages/contabilidad/gastos.css';

/**
 * Registrar un ingreso a la caja chica (M-053): dinero que entra FUERA de la reposición (devolución de un anticipo, aporte extra,
 * reintegro de un proveedor). Suma al saldo de la caja; no crea ningún gasto.
 */
export default function CajaChicaIngresoModal({
  caja, onClose, onHecho,
}: { caja: CajaChicaDetalle; onClose: () => void; onHecho: () => void }) {
  const hoy = hoyIso();
  const [fecha, setFecha] = useState(hoy);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [concepto, setConcepto] = useState('');
  const [monto, setMonto] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [intentado, setIntentado] = useState(false);

  const montoNum = Number(monto.replace(',', '.'));
  const montoMalo = monto !== '' && (!Number.isFinite(montoNum) || montoNum < 0.01);
  const apertura = caja.fechaApertura.slice(0, 10);
  const fechaMala = fechaInvalida || (!!fecha && (fecha > hoy || fecha < apertura));
  const faltan = useMemo(() => {
    const f: FaltaFormulario[] = [];
    if (fechaMala) f.push({ id: 'cc-ing-fecha', etiqueta: 'Fecha', tipo: 'revisar' });
    else if (!fecha) f.push({ id: 'cc-ing-fecha', etiqueta: 'Fecha' });
    if (concepto.trim().length < 3) f.push({ id: 'cc-ing-concepto', etiqueta: 'De dónde viene' });
    if (montoMalo) f.push({ id: 'cc-ing-monto', etiqueta: 'Monto', tipo: 'revisar' });
    else if (!monto) f.push({ id: 'cc-ing-monto', etiqueta: 'Monto' });
    return f;
  }, [fechaMala, fecha, concepto, monto, montoMalo]);
  const marca = (id: string, extra = false) => ((intentado && faltan.some((x) => x.id === id)) || extra ? 'gasto-campo-error' : undefined);

  async function guardar() {
    setError('');
    setGuardando(true);
    try { await registrarIngresoCaja(caja.id, { fecha, concepto: concepto.trim(), monto: montoNum }); onHecho(); }
    catch (e) { setError(mensajeDe(e, 'No se pudo registrar el ingreso. Inténtalo de nuevo.')); }
    finally { setGuardando(false); }
  }

  return (
    <FormModal avisarAlDescartar
      title="Registrar ingreso"
      descripcion={`Dinero que entra a «${caja.nombre}» fuera de la reposición (devolución, aporte, reintegro). Hoy hay ${dinero(caja.saldo)} en caja.`}
      onClose={onClose} onSubmit={guardar} submitLabel={montoNum >= 0.01 ? `Registrar ${dinero(montoNum)}` : 'Registrar ingreso'} saving={guardando} error={error}
      tamano="sm" faltan={faltan} onIrACampo={() => setIntentado(true)}
    >
      <div className="form-group">
        <label htmlFor="cc-ing-fecha">Fecha *</label>
        <div id="cc-ing-fecha-campo" className={marca('cc-ing-fecha', fechaMala)}>
          <DateInput id="cc-ing-fecha" value={fecha} onChange={setFecha} onInvalidoChange={setFechaInvalida} min={apertura} max={hoy} required placeholder="Ej: 05/12/2026" />
        </div>
        {fechaMala && <p className="gasto-ayuda gasto-ayuda--error">Desde la apertura de la caja ({apertura.split('-').reverse().join('/')}) hasta hoy.</p>}
      </div>
      <div className="form-group">
        <label htmlFor="cc-ing-concepto">De dónde viene *</label>
        <input id="cc-ing-concepto" className={marca('cc-ing-concepto')} value={concepto} onChange={(e) => setConcepto(e.target.value)} maxLength={200}
          placeholder="Ej: Devolución del anticipo del viaje a Quito" autoComplete="off" />
      </div>
      <div className="form-group">
        <label htmlFor="cc-ing-monto">Monto (USD) *</label>
        <input id="cc-ing-monto" className={marca('cc-ing-monto', montoMalo)} inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="0.00" autoComplete="off" />
        {montoMalo && <p className="gasto-ayuda gasto-ayuda--error">Escribe un monto de al menos $0.01.</p>}
      </div>
    </FormModal>
  );
}
