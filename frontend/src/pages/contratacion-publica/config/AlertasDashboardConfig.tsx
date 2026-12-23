import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getConfigDashboardCP, guardarConfigDashboardCP } from '../../../services/contratacion-publica.service';
import { useToast } from '../../../contexts/ToastContext';

/**
 * Alertas del Dashboard de Contratación Pública (2026-12-17). Hoy una: desde cuántos contratos en una provincia el Dashboard avisa
 * (franja azul) que conviene un asesor comercial ahí. Solo por provincia, decisión de la dueña.
 */
export default function AlertasDashboardConfig({ puedeEditar }: { puedeEditar: boolean }) {
  const { showToast } = useToast();
  const [valor, setValor] = useState('');
  const [guardado, setGuardado] = useState<number | null>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getConfigDashboardCP()
      .then((c) => { setValor(String(c.umbralContratosProvincia)); setGuardado(c.umbralContratosProvincia); })
      .catch((err) => { console.error(err); setError('No se pudo cargar el ajuste. Recarga la página.'); })
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);

  const n = Number(valor);
  const valido = valor.trim() !== '' && Number.isInteger(n) && n >= 1 && n <= 500;

  const guardar = async (e: FormEvent) => {
    e.preventDefault();
    if (!valido) { setError('Escribe un número entero entre 1 y 500.'); return; }
    setGuardando(true);
    setError('');
    try {
      const c = await guardarConfigDashboardCP(n);
      setGuardado(c.umbralContratosProvincia);
      showToast('Ajuste guardado.', 'success');
    } catch (err) {
      console.error(err);
      setError('No se pudo guardar el ajuste. Inténtalo de nuevo en un momento.');
    } finally {
      setGuardando(false);
    }
  };

  if (cargando) return <div className="loading-state">Cargando...</div>;

  return (
    <div className="admin-section" style={{ maxWidth: 640 }}>
      <h3 style={{ marginTop: 0, fontSize: '0.95rem' }}>Asesor comercial por provincia</h3>
      <p style={{ margin: '0 0 14px', fontSize: '0.85rem', color: '#4a5568' }}>
        El Dashboard muestra un aviso azul cuando una provincia tiene tantos contratos vigentes como el número de abajo, o más:
        «Hay 12 contratos en Guayas: conviene un asesor comercial ahí».
      </p>
      <form onSubmit={guardar}>
        {error && <div ref={errorRef} className="form-error" style={{ marginBottom: 12 }}>{error}</div>}
        <div className="form-group">
          <label htmlFor="umbral-provincia">Contratos en una provincia para avisar</label>
          <input
            id="umbral-provincia"
            type="number"
            min={1}
            max={500}
            step={1}
            inputMode="numeric"
            value={valor}
            onChange={(e) => setValor(e.target.value)}
            disabled={!puedeEditar}
            style={{ width: 150, paddingRight: 30 }}
          />
        </div>
        <p style={{ margin: '0 0 14px', fontSize: '0.8rem', color: '#718096' }}>
          Por defecto 10. Cuenta las órdenes vigentes de cada provincia, sin importar los filtros de la pantalla. Solo se avisa por provincia, no por ciudad ni por región.
          {guardado != null && <> Ahora avisa desde <strong>{guardado}</strong>.</>}
        </p>
        {puedeEditar ? (
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="auth-btn" disabled={guardando || !valido}>{guardando ? 'Guardando...' : 'Guardar'}</button>
          </div>
        ) : (
          <p style={{ margin: 0, fontSize: '0.85rem', color: '#7b341e' }}>Tu usuario solo puede ver este ajuste.</p>
        )}
      </form>
    </div>
  );
}
