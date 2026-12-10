import { useEffect, useState } from 'react';
import { getDashboardRrhh, type DashboardRrhh } from '../../../services/padron.service';
import { mesMenos } from './util';

export interface PuntoMes {
  mes: string;
  /** null = no se pudo cargar ese mes (no se inventa un cero). */
  resumen: DashboardRrhh['resumen'] | null;
}

/**
 * Los últimos `n` meses hasta el elegido (el más viejo primero), para comparar con el mes anterior y pintar la
 * tendencia. El mes elegido ya viene cargado; los anteriores se piden en paralelo al mismo endpoint del Dashboard.
 * Si alguno falla, ese mes queda sin dato y el resto se pinta igual.
 */
export function useHistorialMeses(data: DashboardRrhh, n = 6): { puntos: PuntoMes[]; cargando: boolean } {
  const [previos, setPrevios] = useState<Record<string, DashboardRrhh['resumen'] | null>>({});
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let vivo = true;
    const meses = Array.from({ length: n - 1 }, (_, i) => mesMenos(data.mes, n - 1 - i));
    setCargando(true);
    void Promise.allSettled(meses.map((m) => getDashboardRrhh(m))).then((res) => {
      if (!vivo) return;
      const mapa: Record<string, DashboardRrhh['resumen'] | null> = {};
      res.forEach((r, i) => { mapa[meses[i]] = r.status === 'fulfilled' ? r.value.resumen : null; });
      setPrevios(mapa);
      setCargando(false);
    });
    return () => { vivo = false; };
  }, [data.mes, n]);

  const puntos: PuntoMes[] = [
    ...Array.from({ length: n - 1 }, (_, i) => {
      const m = mesMenos(data.mes, n - 1 - i);
      return { mes: m, resumen: previos[m] ?? null };
    }),
    { mes: data.mes, resumen: data.resumen },
  ];
  return { puntos, cargando };
}
