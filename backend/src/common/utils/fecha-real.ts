import { IsDateString } from 'class-validator';

/**
 * ¿Existe en el calendario? Acepta «AAAA-MM-DD» o una fecha con hora que empiece así. No basta `Date.parse`: corrige
 * «2026-02-31» a marzo y se guardaba otra fecha sin avisar.
 */
export function esFechaReal(valor: unknown): valor is string {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}($|T)/.test(valor)) return false;
  const dia = valor.slice(0, 10);
  const d = new Date(`${dia}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === dia && !Number.isNaN(Date.parse(valor));
}

/** Para DTOs: fecha ISO que además exista en el calendario, con el mensaje en español. */
export const EsFechaReal = (nombre: string) =>
  IsDateString({ strict: true }, { message: `La fecha ${nombre} no es válida: no existe en el calendario o está incompleta.` });
