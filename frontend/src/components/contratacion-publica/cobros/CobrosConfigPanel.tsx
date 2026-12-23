import { useEffect, useRef, useState } from 'react';
import { BellRing } from 'lucide-react';
import { getConfigCobros, guardarConfigCobros, revisarAvisosCobros, type ConfigCobros } from '../../../services/contratacion-publica.service';
import { AREA_DEL_PASO, etiquetaMes } from './cobrosComun';

const MESES = (() => {
  const out: string[] = [];
  const d = new Date();
  for (let i = 0; i < 36; i++) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    d.setMonth(d.getMonth() - 1);
  }
  return out;
})();

/**
 * «Avisos de cobro» (Configuración de Contratación Pública): a cuántos días de cada paso se avisa. Cada aviso llega a UNA sola área
 * por la campana de la app (sin correos): meses terminados sin factura y CUR sin pago a Contabilidad; facturas sin CUR a Contratación Pública.
 */
export default function CobrosConfigPanel({ puedeEditar }: { puedeEditar: boolean }) {
  const [cfg, setCfg] = useState<ConfigCobros | null>(null);
  const [f, setF] = useState({ diasSinFactura: '10', diasSinCur: '15', diasSinPago: '30', contarDesde: '' });
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);

  const aplicar = (c: ConfigCobros) => {
    setCfg(c);
    setF({ diasSinFactura: String(c.diasSinFactura), diasSinCur: String(c.diasSinCur), diasSinPago: String(c.diasSinPago), contarDesde: c.contarDesde });
  };
  useEffect(() => {
    getConfigCobros().then(aplicar).catch(() => setError('No se pudo cargar la configuración de los avisos de cobro.'));
  }, []);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(''); setOk('');
    setTrabajando(true);
    try {
      aplicar(await guardarConfigCobros({ diasSinFactura: Number(f.diasSinFactura), diasSinCur: Number(f.diasSinCur), diasSinPago: Number(f.diasSinPago), contarDesde: f.contarDesde }));
      setOk('Guardado.');
    } catch (err: any) {
      setError(err?.response?.data?.message || 'No se pudo guardar. Inténtalo de nuevo.');
    } finally {
      setTrabajando(false);
    }
  };

  const revisar = async () => {
    setError(''); setOk('');
    setTrabajando(true);
    try {
      const r = await revisarAvisosCobros();
      setOk(r.avisos.length ? `Avisos enviados: ${r.avisos.map((a) => `${a.nuevos} a ${AREA_DEL_PASO[a.paso]}`).join(', ')}.` : 'No hay meses nuevos que avisar.');
    } catch (err: any) {
      setError(err?.response?.data?.message || 'No se pudieron revisar los avisos. Inténtalo de nuevo.');
    } finally {
      setTrabajando(false);
    }
  };

  if (!cfg && !error) return <div className="empty-state">Cargando…</div>;
  const campo = (k: 'diasSinFactura' | 'diasSinCur' | 'diasSinPago', etiqueta: string, ayuda: string) => (
    <div className="form-group" style={{ maxWidth: 420 }}>
      <label htmlFor={`cobro-${k}`}>{etiqueta}</label>
      <input id={`cobro-${k}`} type="number" min={0} max={365} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} disabled={!puedeEditar} />
      <small style={{ color: '#718096' }}>{ayuda}</small>
    </div>
  );
  return (
    <form className="admin-section" onSubmit={guardar}>
      <h3 style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 0 }}><BellRing size={18} /> Avisos de cobro de las órdenes</h3>
      <p style={{ color: '#4a5568', fontSize: '0.88rem', lineHeight: 1.5, maxWidth: 680 }}>
        Cada mes de una orden pasa por factura, CUR y pago. Si un mes lleva más días de los indicados esperando su paso, la campana avisa al área que lo tiene que mover (una sola).
      </p>
      {error && <div className="form-error" ref={errorRef}>{error}</div>}
      {ok && <div className="form-success" style={{ marginBottom: 12 }}>{ok}</div>}
      {campo('diasSinFactura', 'Mes terminado sin factura: avisar a Contabilidad a los (días)', 'Se cuentan desde el último día del mes.')}
      {campo('diasSinCur', 'Factura sin CUR: avisar a Contratación Pública a los (días)', 'Se cuentan desde la fecha de la factura.')}
      {campo('diasSinPago', 'CUR sin pago: avisar a Contabilidad a los (días)', 'Se cuentan desde la fecha del CUR.')}
      <div className="form-group" style={{ maxWidth: 420 }}>
        <label htmlFor="cobro-desde">Contar los meses desde</label>
        <select id="cobro-desde" className="filter-select" value={f.contarDesde} onChange={(e) => setF({ ...f, contarDesde: e.target.value })} disabled={!puedeEditar}>
          {[...new Set([f.contarDesde, ...MESES].filter(Boolean))].sort().reverse().map((m) => <option key={m} value={m}>{etiquetaMes(m)}</option>)}
        </select>
        <small style={{ color: '#718096' }}>Los meses anteriores no avisan ni cuentan como detenidos (así no se llena de avisos del pasado).</small>
      </div>
      {puedeEditar && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="submit" className="auth-btn" disabled={trabajando}>{trabajando ? 'Guardando…' : 'Guardar'}</button>
          <button type="button" className="btn-secondary" onClick={revisar} disabled={trabajando} title="Hace ahora la revisión que la app hace sola una vez al día">Revisar ahora</button>
        </div>
      )}
      {cfg?.ultimaRevision && <p style={{ fontSize: '0.8rem', color: '#718096' }}>Última revisión: {cfg.ultimaRevision.split('-').reverse().join('/')}</p>}
    </form>
  );
}
