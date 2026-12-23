import { horasEnPuesto } from './horas-turno.util';

const D = { horaInicio: '07:00', horaFin: '19:00' };
const N = { horaInicio: '19:00', horaFin: '07:00' };

describe('horasEnPuesto', () => {
  it('un puesto de 8 a 8 da día 08-20 y noche 20-08', () => {
    const turnos = [{ nombre: 'Día', horaInicio: '08:00', horaFin: '20:00' }, { nombre: 'Noche', horaInicio: '20:00', horaFin: '08:00' }];
    expect(horasEnPuesto(D, turnos)).toEqual({ horaInicio: '08:00', horaFin: '20:00' });
    expect(horasEnPuesto(N, turnos)).toEqual({ horaInicio: '20:00', horaFin: '08:00' });
  });
  it('si el puesto solo define el día, la noche es el resto de las 24 h', () => {
    const turnos = [{ horaInicio: '08:00', horaFin: '20:00' }];
    expect(horasEnPuesto(N, turnos)).toEqual({ horaInicio: '20:00', horaFin: '08:00' });
  });
  it('sin turnos con hora (o en blanco) queda la hora del código', () => {
    expect(horasEnPuesto(D, null)).toEqual(D);
    expect(horasEnPuesto(D, [])).toEqual(D);
    expect(horasEnPuesto(D, [{ nombre: 'Día', horaInicio: null, horaFin: null }])).toEqual(D);
    expect(horasEnPuesto(D, 'basura')).toEqual(D);
    expect(horasEnPuesto(D, [{ horaInicio: '8', horaFin: 'x' }])).toEqual(D);
  });
  it('un código sin horas (descanso, por duración) no se inventa horas', () => {
    expect(horasEnPuesto({ horaInicio: null, horaFin: null }, [{ horaInicio: '08:00', horaFin: '20:00' }])).toEqual({ horaInicio: null, horaFin: null });
    expect(horasEnPuesto(undefined, [])).toEqual({ horaInicio: null, horaFin: null });
  });
  it('con varios turnos de la misma clase elige el de duración más parecida', () => {
    const turnos = [{ horaInicio: '06:00', horaFin: '10:00' }, { horaInicio: '08:00', horaFin: '20:00' }];
    expect(horasEnPuesto(D, turnos)).toEqual({ horaInicio: '08:00', horaFin: '20:00' });
  });
});

describe('puesto de 24 h con un solo turno de 24 horas', () => {
  const { horasEnPuesto: h, turnosConDiaYNoche: t24, guardiasRequeridosPuesto: req } = require('./horas-turno.util');
  const puesto = [{ nombre: '24 horas', horaInicio: '08:00', horaFin: '08:00' }];
  it('da día 08-20 y noche 20-08', () => {
    expect(h({ horaInicio: '07:00', horaFin: '19:00' }, puesto)).toEqual({ horaInicio: '08:00', horaFin: '20:00' });
    expect(h({ horaInicio: '19:00', horaFin: '07:00' }, puesto)).toEqual({ horaInicio: '20:00', horaFin: '08:00' });
    expect(t24(puesto)).toHaveLength(2);
  });
  it('un puesto de 24 h pide al menos dos guardias (día y noche)', () => {
    expect(req({ tipoTurno: '24H', guardiasSimultaneosRequeridos: 1 })).toBe(2);
    expect(req({ tipoTurno: '12H', guardiasSimultaneosRequeridos: 1 })).toBe(1);
    expect(req({ tipoTurno: '24H', guardiasSimultaneosRequeridos: 3 })).toBe(3);
  });
});
