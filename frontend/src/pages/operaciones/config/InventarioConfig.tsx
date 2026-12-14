import { useEffect, useRef, useState } from 'react';
import { getConfigInventario, guardarConfigInventario } from '../../../services/inventario.service';
import { mensajeError } from '../inventario/inventarioUi';

/** Ajustes del inventario: cada cuántos meses toca el mantenimiento de un arma (vale para toda la empresa). */
export default function InventarioConfig({ puedeEscribir }: { puedeEscribir: boolean }) {
  const [meses, setMeses] = useState('');
  const [guardado, setGuardado] = useState<number | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [ok, setOk] = useState('');
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getConfigInventario()
      .then((c) => { setMeses(String(c.mantenimientoMeses)); setGuardado(c.mantenimientoMeses); })
      .catch((err) => setError(mensajeError(err, 'No se pudo cargar el ajuste.')));
  }, []);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const guardar = async () => {
    const n = Number(meses);
    if (!Number.isInteger(n) || n < 1 || n > 60) { setError('El plazo debe ser un número entero de 1 a 60 meses.'); return; }
    setGuardando(true);
    setError('');
    try {
      const c = await guardarConfigInventario(n);
      setGuardado(c.mantenimientoMeses);
      setOk('Guardado.');
      window.setTimeout(() => setOk(''), 2500);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar el plazo.'));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <>
      {error && <div ref={errorRef} className="form-error" style={{ marginBottom: 16 }}>{error}</div>}
      <div className="admin-section" style={{ padding: 16 }}>
        <h3 style={{ margin: '0 0 4px', fontSize: '1.05rem', color: 'var(--azul-oscuro)' }}>Plazo del mantenimiento de las armas</h3>
        <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: '#718096' }}>
          Cada cuántos meses toca la revisión a fondo de un arma. En Inventario → Armas, la fecha del último mantenimiento se pinta de naranja cuando faltan 30 días o menos para cumplir el plazo y de rojo cuando ya lo pasó. Es distinto de la vigencia del permiso. Vale para toda la empresa; por defecto son 6 meses.
        </p>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label htmlFor="mantenimiento-meses">Meses</label>
            <input id="mantenimiento-meses" type="number" min={1} max={60} value={meses} disabled={!puedeEscribir} onChange={(e) => setMeses(e.target.value)} style={{ width: 110 }} />
          </div>
          {puedeEscribir && (
            <button type="button" className="auth-btn" onClick={guardar} disabled={guardando || guardado === null || String(guardado) === meses}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          )}
          {ok && <span style={{ color: '#276749', fontSize: '0.9rem' }}>{ok}</span>}
        </div>
      </div>
    </>
  );
}
