import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import ErrorBanner from '../../common/ErrorBanner';
import { mensajeDeError } from '../../custodias/ClienteSelect';
import { getConflictosPadron, marcarConflictoPadron, type ConflictoPadron } from '../../../services/padron.service';
import { ESTILO_ENLACE } from './fechas';

const TIPO: Record<ConflictoPadron['tipo'], string> = {
  NOMBRE_DISTINTO: 'Nombre distinto',
  FECHA_INGRESO_DISTINTA: 'Fecha de ingreso distinta',
  ESTADO_DISTINTO: 'Estado distinto',
  POSIBLE_DUPLICADO: 'Posible duplicado',
  ENLAZADO_POR_NOMBRE: 'Enlazada por nombre',
};

/**
 * Aviso «N conflictos por revisar al unir los listados de RRHH y Operaciones · Ver». Solo aparece si hay alguno
 * sin resolver; abre una lista con «Marcar revisado» por fila. `version` cambia cuando la pantalla recarga.
 */
export default function ConflictosPadronAviso({ version, puedeEscribir }: { version: number; puedeEscribir: boolean }) {
  const [conflictos, setConflictos] = useState<ConflictoPadron[]>([]);
  const [abierto, setAbierto] = useState(false);
  const [marcando, setMarcando] = useState<number | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let vivo = true;
    getConflictosPadron()
      .then((c) => { if (vivo) setConflictos((Array.isArray(c) ? c : []).filter((x) => !x.resuelto)); })
      .catch(() => { /* sin acceso: el aviso no se muestra */ });
    return () => { vivo = false; };
  }, [version]);

  useEffect(() => {
    if (!abierto) return;
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierto(false); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [abierto]);

  async function marcar(id: number) {
    setError('');
    setMarcando(id);
    try {
      await marcarConflictoPadron(id, true);
      const resto = conflictos.filter((c) => c.id !== id);
      setConflictos(resto);
      if (resto.length === 0) setAbierto(false);
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo marcar como revisado. Inténtalo de nuevo.'));
    } finally {
      setMarcando(null);
    }
  }

  if (conflictos.length === 0) return null;
  return (
    <>
      <div style={{ fontSize: '0.78rem', margin: '0 0 12px', padding: '8px 12px', borderRadius: '8px', background: '#fffaf0', border: '1px solid #fbd38d', color: '#975a16', display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
        <span>{conflictos.length} {conflictos.length === 1 ? 'conflicto' : 'conflictos'} por revisar al unir los listados de RRHH y Operaciones ·</span>
        <button type="button" onClick={() => { setError(''); setAbierto(true); }} style={ESTILO_ENLACE}>Ver</button>
      </div>

      {abierto && (
        <div className="modal-overlay" onClick={() => setAbierto(false)}>
          <div className="modal modal-ventas-md" role="dialog" aria-modal="true" aria-label="Conflictos por revisar" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Conflictos por revisar</h3>
              <button type="button" className="modal-close" onClick={() => setAbierto(false)} aria-label="Cerrar"><X size={16} /></button>
            </div>
            <div className="modal-body">
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#718096' }}>
                Al unir los listados de RRHH y Operaciones había datos que no coinciden. Revísalos y márcalos cuando estén resueltos.
              </p>
              <ErrorBanner mensaje={error} />
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {conflictos.map((c) => (
                  <li key={c.id} style={{ display: 'flex', gap: '12px', justifyContent: 'space-between', alignItems: 'center', padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: '10px', background: '#f7fafc' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--azul-oscuro)' }}>{TIPO[c.tipo] ?? c.tipo}</div>
                      <div style={{ fontSize: '0.82rem', color: '#4a5568', overflowWrap: 'anywhere' }}>{c.detalle}</div>
                      {(c.personaNombre || c.otraPersonaNombre) && (
                        <div style={{ fontSize: '0.76rem', color: '#718096', marginTop: '2px' }}>
                          {[c.personaNombre, c.otraPersonaNombre].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                    {puedeEscribir && (
                      <button type="button" className="btn-secondary" disabled={marcando === c.id} onClick={() => marcar(c.id)} style={{ whiteSpace: 'nowrap', fontSize: '0.78rem', padding: '6px 10px' }}>
                        {marcando === c.id ? 'Marcando…' : 'Marcar revisado'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setAbierto(false)}>Cerrar</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
