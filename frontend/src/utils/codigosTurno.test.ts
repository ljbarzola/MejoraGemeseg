import { describe, expect, it } from 'vitest';
import { duracionDeCodigo, faltaHoraDeCodigo } from './codigosTurno';

// Los códigos se piensan por duración (2026-12-22): la hora de entrada la pone el puesto.
describe('duracionDeCodigo', () => {
  it('sale de las horas del código, también si cruza la medianoche', () => {
    expect(duracionDeCodigo({ codigo: 'D', nombre: 'Día', horaInicio: '07:00', horaFin: '19:00' })).toBe(12);
    expect(duracionDeCodigo({ codigo: 'N', nombre: 'Noche', horaInicio: '19:00', horaFin: '07:00' })).toBe(12);
  });
  it('sin horas sale del nombre o de la clave', () => {
    expect(duracionDeCodigo({ codigo: 'D8', nombre: 'Día 8 h' })).toBe(8);
    expect(duracionDeCodigo({ codigo: 'D/10', nombre: 'Algo' })).toBe(10);
  });
  it('descansos, custodias y códigos sin dato no tienen duración', () => {
    expect(duracionDeCodigo({ codigo: 'L', nombre: 'Libre', esDescanso: true })).toBeNull();
    expect(duracionDeCodigo({ codigo: 'C', nombre: 'Custodia', esCustodia: true })).toBeNull();
    expect(duracionDeCodigo({ codigo: 'XX', nombre: 'Raro' })).toBeNull();
  });
});

describe('faltaHoraDeCodigo', () => {
  it('no avisa cuando ya se sabe la duración', () => {
    expect(faltaHoraDeCodigo({ codigo: 'D8', nombre: 'Día 8 h' })).toBe(false);
    expect(faltaHoraDeCodigo({ codigo: 'D', nombre: 'Día', horaInicio: '07:00', horaFin: '19:00' })).toBe(false);
  });
  it('avisa si no hay horas ni duración, salvo descansos y custodias', () => {
    expect(faltaHoraDeCodigo({ codigo: 'XX', nombre: 'Raro' })).toBe(true);
    expect(faltaHoraDeCodigo({ codigo: 'L', nombre: 'Libre', esDescanso: true })).toBe(false);
  });
});
