import { horasDeTurno } from '../pages/operaciones/puestos/turnosPuesto';

/**
 * Duración en horas de un código de turno (2026-12-22): los códigos se piensan por cuántas horas dura el turno, no por la hora exacta
 * (de 24 h puede ser de 7 a 7 u de 8 a 8: la hora de entrada es del puesto, no del código).
 * Sale de las horas del código si las tiene; si no, de su nombre o clave («Día 8 h», «D8», «D/10»). Null si no se puede saber
 * (descansos, custodias o códigos sin dato).
 */
export function duracionDeCodigo(c: { codigo: string; nombre: string; horaInicio?: string | null; horaFin?: string | null; esDescanso?: boolean; esCustodia?: boolean }): number | null {
  if (c.esDescanso || c.esCustodia) return null;
  const porHoras = horasDeTurno(c.horaInicio, c.horaFin);
  if (porHoras != null) return porHoras;
  const nombre = /(\d{1,2})\s*h\b/i.exec(c.nombre);
  if (nombre) return Number(nombre[1]);
  const clave = /^D\/?(\d{1,2})$/i.exec(c.codigo.trim());
  return clave ? Number(clave[1]) : null;
}

/** ¿Falta la hora de este código? No cuando ya se sabe su duración: la hora de entrada la pone el puesto. */
export function faltaHoraDeCodigo(c: Parameters<typeof duracionDeCodigo>[0]): boolean {
  if (c.esDescanso || c.esCustodia) return false;
  if (c.horaInicio && c.horaFin) return false;
  return duracionDeCodigo(c) == null;
}
