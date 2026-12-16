import { claveSinIniciar, enteroEn, esperaCalculadaHoras, horaInicioPorFoto } from './custodias-inicio.util';

describe('custodias-inicio.util', () => {
  const prog = new Date('2026-12-15T13:00:00Z');
  it('no avisa antes de programada + N minutos', () => {
    expect(claveSinIniciar(prog, new Date('2026-12-15T13:09:59Z'), 10)).toBeNull();
  });
  it('avisa a los N minutos y repite cada N', () => {
    const base = Math.floor(prog.getTime() / 1000);
    expect(claveSinIniciar(prog, new Date('2026-12-15T13:10:00Z'), 10)).toBe(`${base}:1`);
    expect(claveSinIniciar(prog, new Date('2026-12-15T13:19:59Z'), 10)).toBe(`${base}:1`);
    expect(claveSinIniciar(prog, new Date('2026-12-15T13:20:00Z'), 10)).toBe(`${base}:2`);
  });
  it('deja de avisar pasada la ventana', () => {
    expect(claveSinIniciar(prog, new Date('2026-12-16T02:00:00Z'), 10)).toBeNull();
  });
  it('la hora por foto no es antes de la programada ni futura', () => {
    const ahora = new Date('2026-12-15T13:30:00Z');
    expect(horaInicioPorFoto(prog, new Date('2026-12-15T12:50:00Z'), ahora)).toEqual(prog);
    expect(horaInicioPorFoto(prog, new Date('2026-12-15T13:07:00Z'), ahora)).toEqual(new Date('2026-12-15T13:07:00Z'));
    expect(horaInicioPorFoto(prog, new Date('2026-12-15T14:00:00Z'), ahora)).toEqual(ahora);
  });
  it('calcula la espera solo si hubo retraso', () => {
    expect(esperaCalculadaHoras(prog, new Date('2026-12-15T14:30:00Z'))).toBe(1.5);
    expect(esperaCalculadaHoras(prog, new Date('2026-12-15T12:55:00Z'))).toBeNull();
    expect(esperaCalculadaHoras(null, prog)).toBeNull();
  });
  it('valida enteros en rango', () => {
    expect(enteroEn('10', 1, 120)).toBe(10);
    expect(enteroEn(0, 1, 120)).toBeNull();
    expect(enteroEn(1.5, 1, 120)).toBeNull();
  });
});
