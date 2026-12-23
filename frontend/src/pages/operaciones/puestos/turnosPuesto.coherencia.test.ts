import { describe, expect, it } from 'vitest';
import { horasDeTurno, revisarCoherenciaPuesto } from './turnosPuesto';

describe('horasDeTurno', () => {
  it('cuenta las horas, también cuando el turno pasa de medianoche', () => {
    expect(horasDeTurno('07:00', '19:00')).toBe(12);
    expect(horasDeTurno('19:00', '07:00')).toBe(12);
    expect(horasDeTurno('08:00', '16:00')).toBe(8);
  });
  it('sin una de las horas devuelve null y no inventa nada', () => {
    expect(horasDeTurno(null, '19:00')).toBeNull();
    expect(horasDeTurno('07:00', undefined)).toBeNull();
    expect(horasDeTurno('7', '19')).toBeNull();
  });
});

describe('revisarCoherenciaPuesto', () => {
  const dia = { nombre: 'Día', horaInicio: '07:00', horaFin: '19:00', guardias: 1 };
  const noche = { nombre: 'Noche', horaInicio: '19:00', horaFin: '07:00', guardias: 1 };

  it('puesto de 12 h con turnos de 12 h y plantilla suficiente: sin avisos', () => {
    expect(revisarCoherenciaPuesto({ tipoTurno: '12H', plantilla: 4, turnos: [dia, noche] })).toEqual([]);
  });
  it('avisa si la jornada es de 8 h y los turnos duran 12 h', () => {
    const r = revisarCoherenciaPuesto({ tipoTurno: '8H', plantilla: 4, turnos: [dia, noche] });
    expect(r).toHaveLength(2);
    expect(r[0]).toContain('dura 12 h');
  });
  it('avisa si la plantilla es menor que los guardias por día', () => {
    const r = revisarCoherenciaPuesto({ tipoTurno: '12H', plantilla: 1, turnos: [dia, noche] });
    expect(r).toHaveLength(1);
    expect(r[0]).toContain('plantilla (1)');
  });
  it('sin turnos definidos no avisa de nada (lista vacía)', () => {
    expect(revisarCoherenciaPuesto({ tipoTurno: '12H', plantilla: 0, turnos: [] })).toEqual([]);
  });
});
