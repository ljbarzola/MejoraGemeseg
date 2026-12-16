import { useEffect, useRef, useState } from 'react';
import { getConfigInventario, guardarConfigInventario } from '../../../services/inventario.service';
import type { ConfigInventario } from '../../../types/inventario';
import { mensajeError } from '../inventario/inventarioUi';

/** Plazos del inventario (valen para toda la empresa): cada cuánto se inspecciona un arma y cada cuánto toca su mantenimiento a fondo. */
export default function InventarioConfig({ puedeEscribir }: { puedeEscribir: boolean }) {
  const [inspeccion, setInspeccion] = useState('');
  const [mantenimiento, setMantenimiento] = useState('');
  const [guardado, setGuardado] = useState<ConfigInventario | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [ok, setOk] = useState('');
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getConfigInventario()
      .then((c) => { setInspeccion(String(c.inspeccionMeses)); setMantenimiento(String(c.mantenimientoMeses)); setGuardado(c); })
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar los plazos.')));
  }, []);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const guardar = async () => {
    const i = Number(inspeccion);
    const m = Number(mantenimiento);
    if (![i, m].every((n) => Number.isInteger(n) && n >= 1 && n <= 60)) { setError('Cada plazo debe ser un número entero de 1 a 60 meses.'); return; }
    setGuardando(true);
    setError('');
    try {
      const c = await guardarConfigInventario(m, i);
      setGuardado(c);
      setOk('Guardado.');
      window.setTimeout(() => setOk(''), 2500);
    } catch (err) {
      setError(mensajeError(err, 'No se pudieron guardar los plazos.'));
    } finally {
      setGuardando(false);
    }
  };
  const sinCambios = !guardado || (String(guardado.inspeccionMeses) === inspeccion && String(guardado.mantenimientoMeses) === mantenimiento);

  return (
    <>
      {error && <div ref={errorRef} className="form-error" style={{ marginBottom: 16 }}>{error}</div>}
      <div className="admin-section" style={{ padding: 16 }}>
        <h3 style={{ margin: '0 0 4px', fontSize: '1.05rem', color: 'var(--azul-oscuro)' }}>Plazos de las armas</h3>
        <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: '#718096' }}>
          Valen para toda la empresa; por defecto son 6 meses. La <strong>inspección</strong> es la revisión rápida de seis puntos (cañón, corredera, óxido, cargadores, serie, estado general):
          un arma que no se inspecciona dentro del plazo, o que nunca se inspeccionó, sale en «Inspecciones pendientes» del Resumen de Inventario. Un mantenimiento reciente cuenta también como inspección.
          El <strong>mantenimiento</strong> es la revisión a fondo con el armero; su fecha se pinta de naranja cuando faltan 30 días o menos y de rojo cuando se pasó. Ninguno de los dos es la vigencia del permiso.
        </p>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label htmlFor="inspeccion-meses">Inspección cada (meses)</label>
            <input id="inspeccion-meses" type="number" min={1} max={60} value={inspeccion} disabled={!puedeEscribir} onChange={(e) => setInspeccion(e.target.value)} style={{ width: 130 }} />
          </div>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label htmlFor="mantenimiento-meses">Mantenimiento cada (meses)</label>
            <input id="mantenimiento-meses" type="number" min={1} max={60} value={mantenimiento} disabled={!puedeEscribir} onChange={(e) => setMantenimiento(e.target.value)} style={{ width: 130 }} />
          </div>
          {puedeEscribir && (
            <button type="button" className="auth-btn" onClick={guardar} disabled={guardando || sinCambios}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </button>
          )}
          {ok && <span style={{ color: '#276749', fontSize: '0.9rem' }}>{ok}</span>}
        </div>
      </div>
    </>
  );
}
