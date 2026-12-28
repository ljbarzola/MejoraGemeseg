import { useState } from 'react';

/**
 * Selectores de entidad: por defecto sin las «solo históricas» (todas sus órdenes terminadas); con la casilla se ven todas. La ya
 * elegida se ve siempre, y la casilla solo sale si hay algo que ocultar.
 */
export function useSinHistoricas<T extends { id: number; soloHistorica?: boolean }>(entidades: T[], elegida?: string | number | null) {
  const [todas, setTodas] = useState(false);
  const visibles = todas ? entidades : entidades.filter((e) => !e.soloHistorica || String(e.id) === String(elegida ?? ''));
  const casilla = entidades.some((e) => e.soloHistorica) ? (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: '0.8rem', fontWeight: 400, cursor: 'pointer' }}>
      <input type="checkbox" checked={todas} onChange={(e) => setTodas(e.target.checked)} />
      Mostrar también las inactivas
    </label>
  ) : null;
  return { visibles, casilla };
}
