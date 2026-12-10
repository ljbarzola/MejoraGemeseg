import type { DashboardRrhh } from '../../../services/padron.service';

/**
 * Capacitación por persona (inducción, Nivel I y II, entrenamientos vencidos y por vencer). La da el backend en
 * `capacitacionPorPersona` (una fila por guardia activo). Mientras no exista (`disponible: false` o sin filas), cada
 * cifra queda en null y la pantalla dice «Sin datos aún»: no se inventa nada.
 */
export interface FilaCapacitacion {
  personaId: number;
  induccion: boolean | null;
  nivelI: boolean | null;
  nivelII: boolean | null;
  entrenamientosVencidos: number | null;
  entrenamientosPorVencer: number | null;
}

export interface ResumenCapacitacion {
  /** Personas con al menos un dato de capacitación. */
  personas: number;
  induccion: { si: number; total: number } | null;
  nivelI: { si: number; total: number } | null;
  nivelII: { si: number; total: number } | null;
  /** Personas con algún entrenamiento vencido / por vencer. */
  vencidos: { si: number; total: number } | null;
  porVencer: { si: number; total: number } | null;
}

export function resumenCapacitacion(data: DashboardRrhh): ResumenCapacitacion {
  const cap = (data as DashboardRrhh & { capacitacionPorPersona?: { disponible: boolean; filas: unknown[] } }).capacitacionPorPersona;
  const filas = cap?.disponible ? ((cap.filas ?? []) as FilaCapacitacion[]) : [];
  const contar = (f: (x: FilaCapacitacion) => boolean | null) => {
    const conDato = filas.filter((x) => f(x) !== null);
    return conDato.length ? { si: conDato.filter((x) => f(x) === true).length, total: conDato.length } : null;
  };
  return {
    personas: filas.length,
    induccion: contar((x) => x.induccion),
    nivelI: contar((x) => x.nivelI),
    nivelII: contar((x) => x.nivelII),
    vencidos: contar((x) => (x.entrenamientosVencidos === null ? null : x.entrenamientosVencidos > 0)),
    porVencer: contar((x) => (x.entrenamientosPorVencer === null ? null : x.entrenamientosPorVencer > 0)),
  };
}

export const pctDe = (v: { si: number; total: number } | null): number | null => (v && v.total ? Math.round((v.si / v.total) * 1000) / 10 : null);
