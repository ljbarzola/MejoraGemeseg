import { horarioDesdeTurno, puestoDesdeCargo, puestoYHorarioDelContrato } from './contrato-puesto-horario.util';

describe('PUESTO y HORARIO del contrato de trabajo', () => {
  it('el puesto sale del cargo', () => {
    expect(puestoDesdeCargo('Guardia')).toBe('Guardia de seguridad');
    expect(puestoDesdeCargo(' supervisor ')).toBe('Supervisor de seguridad');
    expect(puestoDesdeCargo('Custodio')).toBeNull();
    expect(puestoDesdeCargo(null)).toBeNull();
  });

  it('el horario sale del turno del puesto', () => {
    expect(horarioDesdeTurno('12H')).toBe('turnos rotativos de 12 horas');
    expect(horarioDesdeTurno('8h')).toBe('turnos rotativos de 8 horas');
    expect(horarioDesdeTurno('')).toBeNull();
  });

  it('lo deducido manda y el texto viejo solo es respaldo; sin nada queda vacío', () => {
    expect(puestoYHorarioDelContrato('Guardia', '12H', { puesto: 'Vigilante', horario: 'Lunes a viernes' }))
      .toEqual({ puesto: 'Guardia de seguridad', horario: 'turnos rotativos de 12 horas' });
    expect(puestoYHorarioDelContrato('Custodio', null, { puesto: ' Vigilante ', horario: 'Lunes a viernes' }))
      .toEqual({ puesto: 'Vigilante', horario: 'Lunes a viernes' });
    expect(puestoYHorarioDelContrato(null, null, {})).toEqual({ puesto: '', horario: '' });
  });
});
