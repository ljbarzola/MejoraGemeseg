import { useEffect, useRef, useState } from 'react';
import { getPreciosModelos, guardarPreciosModelos } from '../../../services/agent.service';
import type { PrecioModelo } from '../../../types/agent';

interface Fila { modelo: string; entrada: string; salida: string; unidad: string }
type Campo = 'entrada' | 'salida' | 'unidad';

const texto = (v: number | null) => (v === null || v === undefined ? '' : String(v));

/** Vacío = sin precio (null). Acepta coma o punto decimal. Devuelve undefined si no es un número válido (≥ 0). */
function leer(v: string): number | null | undefined {
  const t = v.trim().replace(',', '.');
  if (t === '') return null;
  if (!/^\d+(\.\d+)?$/.test(t)) return undefined;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/**
 * Precios por modelo (Sistemas → Agentes → pestaña «Oficina»). Son precios de lista de Google Cloud que pone una persona
 * de Sistemas; la lista empieza vacía y el costo que se ve en la oficina es solo un estimado.
 */
export default function PreciosModelosModal({ onClose, onGuardado }: { onClose: () => void; onGuardado: () => void }) {
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [errorCarga, setErrorCarga] = useState(false);
  const [error, setError] = useState('');
  const [malos, setMalos] = useState<Set<string>>(new Set());
  const [guardando, setGuardando] = useState(false);
  const errorRef = useRef<HTMLDivElement | null>(null);

  function cargar() {
    setErrorCarga(false);
    setFilas(null);
    getPreciosModelos()
      .then((precios) => setFilas(precios.map((p) => ({ modelo: p.modelo, entrada: texto(p.entradaPorMillon), salida: texto(p.salidaPorMillon), unidad: texto(p.porUnidad) }))))
      .catch(() => setErrorCarga(true));
  }
  useEffect(cargar, []);

  // El error se pinta arriba y la tabla puede haber scrolleado: se lleva a la vista.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  function cambiar(modelo: string, campo: Campo, valor: string) {
    setFilas((fs) => (fs ?? []).map((f) => (f.modelo === modelo ? { ...f, [campo]: valor } : f)));
    setMalos((m) => { const n = new Set(m); n.delete(`${modelo}|${campo}`); return n; });
  }

  async function guardar() {
    if (!filas) return;
    const nuevosMalos = new Set<string>();
    const precios: PrecioModelo[] = filas.map((f) => {
      const e = leer(f.entrada), s = leer(f.salida), u = leer(f.unidad);
      if (e === undefined) nuevosMalos.add(`${f.modelo}|entrada`);
      if (s === undefined) nuevosMalos.add(`${f.modelo}|salida`);
      if (u === undefined) nuevosMalos.add(`${f.modelo}|unidad`);
      return { modelo: f.modelo, entradaPorMillon: e ?? null, salidaPorMillon: s ?? null, porUnidad: u ?? null };
    });
    setMalos(nuevosMalos);
    if (nuevosMalos.size > 0) {
      setError('Revisa los precios marcados: deben ser números de cero en adelante, o quedar vacíos si no hay precio.');
      return;
    }
    setError('');
    setGuardando(true);
    try {
      await guardarPreciosModelos(precios);
      onGuardado();
      onClose();
    } catch (err) {
      const status = (err as { response?: { status?: number } })?.response?.status;
      setError(status === 403 ? 'No tienes permiso para cambiar los precios.' : 'No se pudieron guardar los precios. Inténtalo de nuevo.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Precios por modelo">
        <div className="modal-header"><h3>Precios por modelo</h3></div>
        <div className="modal-body">
          {error && <div ref={errorRef} className="form-error" role="alert">{error}</div>}

          {errorCarga ? (
            <div>
              <p style={{ margin: '0 0 10px', color: '#718096' }}>No se pudo cargar la lista de modelos.</p>
              <button type="button" className="btn-secondary" onClick={cargar}>Reintentar</button>
            </div>
          ) : filas === null ? (
            <div className="loading-state">Cargando…</div>
          ) : filas.length === 0 ? (
            <div className="empty-state">Todavía no se ha usado ningún modelo. Aparecerán aquí cuando los agentes hagan su primera llamada.</div>
          ) : (
            <div className="tasks-table-wrapper">
              <table className="tasks-table of-precios-tabla">
                <thead>
                  <tr>
                    <th>Modelo</th>
                    <th title="Dólares por cada millón de tokens que entran">Entrada ($ por millón de tokens)</th>
                    <th title="Dólares por cada millón de tokens que salen">Salida ($ por millón de tokens)</th>
                    <th title="Dólares por cada imagen o video generado">Por unidad ($ imagen o video)</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((f) => (
                    <tr key={f.modelo}>
                      <td>{f.modelo}</td>
                      {(['entrada', 'salida', 'unidad'] as Campo[]).map((campo) => (
                        <td key={campo}>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={f[campo]}
                            placeholder="Sin precio"
                            className={malos.has(`${f.modelo}|${campo}`) ? 'input-error' : undefined}
                            aria-label={`${campo === 'entrada' ? 'Entrada' : campo === 'salida' ? 'Salida' : 'Por unidad'} de ${f.modelo}`}
                            aria-invalid={malos.has(`${f.modelo}|${campo}`)}
                            onChange={(e) => cambiar(f.modelo, campo, e.target.value)}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="of-precios-nota">Precios de lista de Google Cloud; el costo que se muestra es un estimado.</p>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={guardando}>Cancelar</button>
          <button type="button" className="auth-btn" onClick={guardar} disabled={guardando || filas === null || filas.length === 0}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
      </div>
    </div>
  );
}
