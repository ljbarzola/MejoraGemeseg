import { useMemo, useState } from 'react';
import SelectPropio from './SelectPropio';
import FormModal, { type FaltaFormulario } from '../common/FormModal';
import DateInput from '../common/DateInput';
import { dinero } from '../ventas/dashboard/DashboardBits';
import { reponerCajaChica, type CajaChicaDetalle, type ReposicionCaja } from '../../services/contabilidad-caja-chica.service';
import { useCatalogosGastos } from '../../utils/gastos';
import { hoyIso, mensajeDe } from '../../utils/facturacion';
import '../../pages/contabilidad/gastos.css';
import '../../pages/contabilidad/cajachica.css';

const MEDIOS: Record<string, string> = { TRANSFERENCIA: 'Transferencia', CHEQUE: 'Cheque', EFECTIVO: 'Efectivo' };

/**
 * Reponer el fondo de una caja chica: junta TODOS los gastos menores pendientes, crea un gasto por cada uno que tiene comprobante
 * y deja la caja otra vez con su fondo completo. El resumen muestra qué va a pasar antes de confirmar.
 */
export default function CajaChicaReponerModal({
  caja, onClose, onHecho,
}: { caja: CajaChicaDetalle; onClose: () => void; onHecho: (r: ReposicionCaja) => void }) {
  const cat = useCatalogosGastos();
  const hoy = hoyIso();
  const pendientes = useMemo(() => caja.movimientos.filter((m) => m.estado === 'PENDIENTE'), [caja.movimientos]);
  const con = pendientes.filter((m) => m.conComprobante);
  const sin = pendientes.filter((m) => !m.conComprobante);
  const totalCon = con.reduce((s, m) => s + m.total, 0);
  const totalSin = sin.reduce((s, m) => s + m.total, 0);
  const total = totalCon + totalSin;
  const desde = pendientes.reduce((mn, m) => (m.fecha.slice(0, 10) < mn ? m.fecha.slice(0, 10) : mn), hoy);
  const ultimaFecha = pendientes.reduce((mx, m) => (m.fecha.slice(0, 10) > mx ? m.fecha.slice(0, 10) : mx), '');

  const [fecha, setFecha] = useState(hoy);
  const [fechaInvalida, setFechaInvalida] = useState(false);
  const [medio, setMedio] = useState('TRANSFERENCIA');
  const [referencia, setReferencia] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [intentado, setIntentado] = useState(false);

  const fechaMala = fechaInvalida || (!!fecha && (fecha > hoy || fecha < ultimaFecha));
  const faltan = useMemo(() => {
    const f: FaltaFormulario[] = [];
    if (fechaMala) f.push({ id: 'cc-repfecha', etiqueta: 'Fecha', tipo: 'revisar' });
    else if (!fecha) f.push({ id: 'cc-repfecha', etiqueta: 'Fecha' });
    if (pendientes.length === 0) f.push({ id: 'cc-repmedio', etiqueta: 'Gastos pendientes' });
    return f;
  }, [fechaMala, fecha, pendientes.length]);
  const marca = (id: string, extra = false) => ((intentado && faltan.some((x) => x.id === id)) || extra ? 'gasto-campo-error' : undefined);

  async function guardar() {
    setError('');
    setGuardando(true);
    try { onHecho(await reponerCajaChica(caja.id, { fecha, medio, referencia: referencia.trim() })); }
    catch (e) { setError(mensajeDe(e, 'No se pudo reponer el fondo. Inténtalo de nuevo.')); }
    finally { setGuardando(false); }
  }

  return (
    <FormModal avisarAlDescartar
      title="Reponer fondo"
      descripcion={`«${caja.nombre}» vuelve a tener su fondo completo de ${dinero(caja.montoFondo)}. Los gastos con comprobante se registran en Contabilidad → Gastos.`}
      onClose={onClose} onSubmit={guardar} submitLabel={`Reponer ${dinero(total)}`} saving={guardando} error={error}
      tamano="md" alineado faltan={faltan} onIrACampo={() => setIntentado(true)}
    >
      <div className="gasto-seccion" style={{ borderTop: 'none', paddingTop: 0 }}>Qué se va a reponer</div>
      <div className="cc-resumen-rep">
        <div><span>Gastos menores pendientes</span><strong>{pendientes.length}</strong> <small style={{ color: '#718096' }}>desde el {desde.split('-').reverse().join('/')}</small></div>
        <div><span>Con comprobante ({con.length})</span><strong>{dinero(totalCon)}</strong></div>
        <div><span>Sin comprobante ({sin.length})</span><strong>{dinero(totalSin)}</strong></div>
        <div><span>Total a reponer</span><strong>{dinero(total)}</strong></div>
        <div><span>Gastos que se crearán</span><strong>{con.length}</strong></div>
      </div>
      {sin.length > 0 && <p className="gasto-ayuda">{sin.length === 1 ? 'El gasto sin comprobante se repone' : `Los ${sin.length} gastos sin comprobante se reponen`} en efectivo pero no se crea como gasto ni va al ATS (el reporte mensual de compras y ventas que se entrega al SRI).</p>}

      <div className="form-row">
        <div className="form-group">
          <label htmlFor="cc-repfecha">Fecha de la reposición *</label>
          <div id="cc-repfecha-campo" className={marca('cc-repfecha', fechaMala)}>
            <DateInput id="cc-repfecha" value={fecha} onChange={setFecha} onInvalidoChange={setFechaInvalida} min={ultimaFecha || undefined} max={hoy} required placeholder="Ej: 05/12/2026" />
          </div>
          {fechaMala && <p className="gasto-ayuda gasto-ayuda--error">Desde el último gasto menor ({ultimaFecha.split('-').reverse().join('/')}) hasta hoy.</p>}
        </div>
        <div className="form-group">
          <label htmlFor="cc-repmedio">Cómo se repone *</label>
          <SelectPropio id="cc-repmedio" value={medio} onChange={(e) => setMedio(e.target.value)}>
            {Object.keys(MEDIOS).map((k) => <option key={k} value={k}>{cat?.mediosPago?.[k] ?? MEDIOS[k]}</option>)}
          </SelectPropio>
        </div>
      </div>
      <div className="form-group">
        <label htmlFor="cc-repref">Referencia</label>
        <input id="cc-repref" value={referencia} onChange={(e) => setReferencia(e.target.value)} maxLength={200} placeholder="Ej: Transferencia 88231 Banco Pichincha" autoComplete="off" />
      </div>
    </FormModal>
  );
}
