import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateCustodiaDto } from '../../modules/custodias/dto/create-custodia.dto';
import { UpdateEstadoDto } from '../../modules/custodias/dto/update-estado.dto';
import { fechaValida } from '../../modules/contabilidad/facturacion.service';
import { esFechaReal } from './fecha-real';

const imposibles = ['2026-02-31', '2026-02-30', '2027-02-29', '2026-01-00', '2026-01-32', '2026-13-01', '31/02/2026', '2026-12', ''];

describe('fechas que no existen', () => {
  it.each(imposibles)('rechaza «%s» (pago, cobro, factura, nota de crédito, retención y rol)', (f) => {
    expect(esFechaReal(f)).toBe(false);
    expect(fechaValida(f)).toBe(false);
  });

  it('acepta días reales, incluido el 29 de febrero bisiesto, con y sin hora', () => {
    for (const f of ['2028-02-29', '2026-12-31', '2026-02-28T23:30:00.000Z', '2026-12-29T08:00:00-05:00']) {
      expect(esFechaReal(f)).toBe(true);
    }
    expect(esFechaReal('2026-02-31T10:00:00-05:00')).toBe(false);
  });

  it('el viaje rechaza la fecha con un mensaje en español y no la corre a marzo', async () => {
    const errores = await validate(plainToInstance(CreateCustodiaDto, { fechaHoraSalida: '2026-02-31T13:00:00.000Z', fechaHoraLlegada: '2027-02-29T13:00:00.000Z' }));
    const mensajes = errores.flatMap((e) => (e.property.startsWith('fechaHora') ? Object.values(e.constraints ?? {}) : []));
    expect(mensajes).toEqual([
      'La fecha de salida no es válida: no existe en el calendario o está incompleta.',
      'La fecha de llegada no es válida: no existe en el calendario o está incompleta.',
    ]);
    const estado = await validate(plainToInstance(UpdateEstadoDto, { estado: 'LLEGO', fecha: '2026-04-31T13:00:00.000Z' }));
    expect(estado.map((e) => e.property)).toEqual(['fecha']);
    expect(await validate(plainToInstance(UpdateEstadoDto, { estado: 'LLEGO', fecha: '2026-04-30T13:00:00.000Z' }))).toEqual([]);
  });
});
