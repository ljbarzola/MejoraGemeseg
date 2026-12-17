/**
 * Carga inicial del plan de cuentas desde un archivo (script backend/scripts/cargar-plan-cuentas.ts, 2026-12-17).
 * Reglas puras, sin base de datos (se prueban en plan-cuentas-carga.util.spec.ts). Reutiliza la misma lectura y las mismas
 * reglas de la importación de la pantalla, pero SOLO CREA: una cuenta que ya existe (mismo código) no se toca, aunque la hoja
 * diga otra cosa; lo distinto se informa y nada más.
 */
import { filasDePlan, leerMatrizPlan, planificarImportacion, type AltaPlan, type CambioPlan, type CuentaExistente, type ErrorPlan } from './plan-cuentas.util';

export interface AltaCarga extends AltaPlan {
  /** Profundidad en el árbol (1 = cuenta raíz), calculada con las cuentas que ya había y las que se crean. */
  nivel: number;
}

export interface PlanCarga {
  /** Solo cuentas nuevas, en orden de creación (el padre siempre antes que sus hijas). */
  altas: AltaCarga[];
  /** Cuentas de la hoja que ya existían con los mismos datos. */
  iguales: number;
  /** Cuentas que ya existían con otro nombre, tipo o lugar: NO se tocan, solo se informan. */
  distintas: CambioPlan[];
  errores: ErrorPlan[];
  filas: number;
}

export async function planDeCarga(buffer: Buffer, existentes: CuentaExistente[]): Promise<PlanCarga> {
  const matriz = await leerMatrizPlan(buffer);
  const { filas, ilegibles, hayPadre } = filasDePlan(matriz);
  const plan = planificarImportacion(existentes, filas, { hayPadre, ilegibles });

  const porId = new Map(existentes.map((c) => [c.id, c]));
  const nivelExistente = (c: CuentaExistente): number => {
    let n = 1;
    let p = c.padreId ? porId.get(c.padreId) : undefined;
    for (let i = 0; p && i < 100; i++) { n++; p = p.padreId ? porId.get(p.padreId) : undefined; }
    return n;
  };
  const nivelDe = new Map(existentes.map((c) => [c.codigo, nivelExistente(c)]));
  const altas: AltaCarga[] = plan.altas.map((a) => {
    const nivel = a.padre ? (nivelDe.get(a.padre) ?? 0) + 1 : 1;
    nivelDe.set(a.codigo, nivel);
    return { ...a, nivel };
  });
  return { altas, iguales: plan.sinCambios, distintas: plan.cambios, errores: plan.errores, filas: plan.filas };
}
