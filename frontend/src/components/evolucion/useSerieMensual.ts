import { useCallback, useEffect, useState } from 'react';
import { getSerieEvolucion, type IndicadorEvolucion } from '../../services/evolucion.service';

/** Pide `GET /evolucion/<modulo>/<clave>/serie?meses=` y conserva el último gráfico mientras llega el del nuevo periodo. */
export function useSerieMensual(modulo: string, clave: string, meses: number) {
  const [datos, setDatos] = useState<IndicadorEvolucion | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let vigente = true;
    setCargando(true);
    setError('');
    getSerieEvolucion(modulo, clave, meses)
      .then((d) => { if (vigente) setDatos(d); })
      .catch(() => { if (vigente) setError('No se pudo cargar este gráfico. Inténtalo de nuevo.'); })
      .finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; };
  }, [modulo, clave, meses, version]);

  const reintentar = useCallback(() => setVersion((v) => v + 1), []);
  return { datos, cargando, error, reintentar };
}
