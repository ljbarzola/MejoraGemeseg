import { describe, expect, it } from 'vitest';
import { horasEnPuesto, masDoceHoras, turnosConDiaYNoche } from './horasTurno';
import { turnosSugeridos, textoTurnos, revisarCoherenciaPuesto } from '../pages/operaciones/puestos/turnosPuesto';

describe('horas del puesto (24 h = Día y Noche)', () => {
  const puesto24 = [{ nombre: '24 horas', horaInicio: '08:00', horaFin: '08:00' }];
  it('un puesto de 8 a 8 da Día 08-20 y Noche 20-08 aunque el código diga 07-19', () => {
    expect(horasEnPuesto({ horaInicio: '07:00', horaFin: '19:00' }, puesto24)).toEqual({ horaInicio: '08:00', horaFin: '20:00' });
    expect(horasEnPuesto({ horaInicio: '19:00', horaFin: '07:00' }, puesto24)).toEqual({ horaInicio: '20:00', horaFin: '08:00' });
  });
  it('sin turnos con hora, queda la del código', () => {
    expect(horasEnPuesto({ horaInicio: '07:00', horaFin: '19:00' }, [])).toEqual({ horaInicio: '07:00', horaFin: '19:00' });
    expect(horasEnPuesto({ horaInicio: '07:00', horaFin: '19:00' }, undefined)).toEqual({ horaInicio: '07:00', horaFin: '19:00' });
  });
  it('suma 12 horas y rechaza horas incompletas', () => {
    expect(masDoceHoras('08:00')).toBe('20:00');
    expect(masDoceHoras('19:30')).toBe('07:30');
    expect(masDoceHoras('8:0')).toBeNull();
  });
  it('un turno de 24 horas se lee como Día y Noche', () => {
    expect(turnosConDiaYNoche(puesto24).map((t) => `${t.nombre} ${t.horaInicio}-${t.horaFin}`)).toEqual(['Día 08:00-20:00', 'Noche 20:00-08:00']);
    expect(textoTurnos([{ nombre: '24 horas', horaInicio: '08:00', horaFin: '08:00', guardias: 1 }])).toBe('Día 08:00–20:00 · 1, Noche 20:00–08:00 · 1');
  });
  it('los turnos sugeridos de 24 h son Día y Noche desde la hora que se escribe', () => {
    expect(turnosSugeridos('24H', '08:00').map((t) => `${t.nombre} ${t.horaInicio}-${t.horaFin}`)).toEqual(['Día 08:00-20:00', 'Noche 20:00-08:00']);
    expect(turnosSugeridos('12H')[0].horaInicio).toBe('07:00');
    expect(turnosSugeridos('12H')).toHaveLength(1);
  });
  it('en un puesto de 24 h no avisa por turnos de 12 h; avisa si no suman 24', () => {
    const ok = revisarCoherenciaPuesto({ tipoTurno: '24H', plantilla: 4, turnos: turnosSugeridos('24H', '08:00') });
    expect(ok.filter((a) => /24 horas/.test(a))).toEqual([]);
    const mal = revisarCoherenciaPuesto({ tipoTurno: '24H', plantilla: 4, turnos: [{ nombre: 'Día', horaInicio: '08:00', horaFin: '16:00', guardias: 1 }] });
    expect(mal.some((a) => /suman 8 h/.test(a))).toBe(true);
  });
});
