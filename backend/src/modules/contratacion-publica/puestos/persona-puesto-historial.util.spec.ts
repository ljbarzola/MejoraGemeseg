import {
  abrirHistorialPuesto, borrarFilaManual, cerrarHistorialDePuestos, cerrarHistorialPuesto, listarHistorialPuestos, renombrarClaveHistorial,
  validarCierre, validarDesdeIngreso, validarDiaHistorial, validarHastaDesde, validarSinSuperponer,
} from './persona-puesto-historial.util';
import { BadRequestException } from '@nestjs/common';
import { hoyEcuador } from '../../bitacora/bitacora-fecha.util';
import { PERSONA_PUESTO_HISTORIAL_CARGA_INICIAL } from '../../../prisma/persona-puesto-historial.schema';

describe('historial de puestos por persona', () => {
  const db = () => ({ $executeRaw: jest.fn().mockResolvedValue(1), $queryRaw: jest.fn().mockResolvedValue([]) });
  const sql = (llamada: unknown[]) => (llamada[0] as string[]).join('?');

  it('abre una fila por clave (sin repetir ni vacías) y solo si no hay ya una abierta', async () => {
    const d = db();
    await abrirHistorialPuesto(d as never, { companyId: 1, puestoId: 5, claves: ['A1', ' A1 ', '', 'B2'], origen: 'IMPORTACION', userId: 9 });
    expect(d.$executeRaw).toHaveBeenCalledTimes(2);
    expect(sql(d.$executeRaw.mock.calls[0])).toContain('NOT EXISTS');
    expect(sql(d.$executeRaw.mock.calls[0])).toContain('"companyId"');
  });

  it('cerrar sin claves no escribe; con claves pone «hasta» sin pasar de la fecha «desde»', async () => {
    const d = db();
    await cerrarHistorialPuesto(d as never, { companyId: 1, puestoId: 5, claves: [], origen: 'EDITAR_ASIGNAR' });
    expect(d.$executeRaw).not.toHaveBeenCalled();
    await cerrarHistorialPuesto(d as never, { companyId: 1, puestoId: 5, claves: ['A1'], origen: 'EDITAR_ASIGNAR' });
    expect(sql(d.$executeRaw.mock.calls[0])).toContain('GREATEST');
  });

  it('cerrar por puesto eliminado, renombrar clave y listar usan siempre la empresa', async () => {
    const d = db();
    await cerrarHistorialDePuestos(d as never, { companyId: 1, puestoId: 5 });
    await renombrarClaveHistorial(d as never, 1, ['TEMP-X', '1700000001'], '1700000001');
    await listarHistorialPuestos(d as never, { companyId: 1, personaId: 3, claves: ['A1'] });
    for (const c of [...d.$executeRaw.mock.calls, ...d.$queryRaw.mock.calls]) expect(sql(c)).toContain('"companyId"');
    // «TEMP-X» cambia; la clave que ya es la nueva no se vuelve a tocar.
    expect(d.$executeRaw.mock.calls[1]).toContainEqual(['TEMP-X']);
  });

  it('la carga inicial es idempotente y marca todo como aproximado', () => {
    expect(PERSONA_PUESTO_HISTORIAL_CARGA_INICIAL).toContain('NOT EXISTS');
    expect(PERSONA_PUESTO_HISTORIAL_CARGA_INICIAL).toContain('min(cel."fecha")');
    expect(PERSONA_PUESTO_HISTORIAL_CARGA_INICIAL).toMatch(/true,\s+'CARGA_INICIAL'/);
  });

  describe('fechas del pasado', () => {
    it('acepta un día pasado real y rechaza futuro, anterior a 1950 y fechas inventadas', () => {
      expect(validarDiaHistorial('2024-03-15', 'Desde')).toBe('2024-03-15');
      expect(() => validarDiaHistorial('2999-01-01', 'Hasta')).toThrow('no puede ser futura');
      expect(() => validarDiaHistorial('1949-12-31', 'Desde')).toThrow('anterior a 1950');
      expect(() => validarDiaHistorial('2024-02-31', 'Desde')).toThrow('no es válida');
      expect(() => validarDiaHistorial('', 'Desde')).toThrow(BadRequestException);
      expect(validarDiaHistorial(hoyEcuador(), 'Hasta')).toBe(hoyEcuador());
    });

    it('«Desde» no puede ser anterior al ingreso a la empresa y «Hasta» no puede ser anterior a «Desde»', () => {
      expect(() => validarDesdeIngreso('2023-01-01', '2024-05-10')).toThrow('es anterior a su ingreso a la empresa (10/05/2024)');
      expect(() => validarDesdeIngreso('2024-05-10', '2024-05-10')).not.toThrow();
      expect(() => validarDesdeIngreso('1999-01-01', null)).not.toThrow();
      expect(() => validarHastaDesde('2024-05-10', '2024-05-09')).toThrow('no puede ser anterior a la fecha «Desde»');
    });

    it('un período que se cruza con otro del mismo puesto se rechaza con las fechas del otro; sin cruce pasa', async () => {
      const d = db();
      d.$queryRaw.mockResolvedValueOnce([{ desde: '01/01/2024', hasta: '30/06/2024' }]);
      await expect(
        validarSinSuperponer(d as never, { companyId: 1, personaId: 3, claves: ['A1'], desde: '2024-03-01', hasta: null, puesto: { puestoId: 5, entidad: 'E', contrato: 'C', puesto: 'P' } }),
      ).rejects.toThrow('del 01/01/2024 al 30/06/2024');
      d.$queryRaw.mockResolvedValueOnce([]);
      await expect(
        validarSinSuperponer(d as never, { companyId: 1, personaId: 3, claves: ['A1'], desde: '2024-07-01', hasta: '2024-08-01', puesto: { puestoId: null, entidad: 'E', contrato: '', puesto: 'P' } }),
      ).resolves.toBeUndefined();
      // La consulta siempre es de la empresa y los extremos que solo se tocan no cuentan.
      expect(sql(d.$queryRaw.mock.calls[0])).toContain('"companyId"');
      expect(sql(d.$queryRaw.mock.calls[0])).toContain('"desde" < COALESCE');
    });

    it('cerrar con una fecha anterior al «Desde» de ese puesto se rechaza antes de tocar nada', async () => {
      const d = db();
      d.$queryRaw.mockResolvedValueOnce([{ desde: '2024-05-10' }]);
      await expect(validarCierre(d as never, { companyId: 1, puestoId: 5, claves: ['A1'], hasta: '2024-05-01' })).rejects.toThrow('no puede ser anterior');
      expect(d.$executeRaw).not.toHaveBeenCalled();
    });

    it('cerrar con una fecha pasada usa esa fecha, y solo se borran las filas anotadas a mano', async () => {
      const d = db();
      await cerrarHistorialPuesto(d as never, { companyId: 1, puestoId: 5, claves: ['A1'], origen: 'FICHA_RRHH', hasta: '2025-01-31' });
      expect(d.$executeRaw.mock.calls[0]).toContain('2025-01-31');
      await borrarFilaManual(d as never, { companyId: 1, filaId: 9 });
      expect(sql(d.$executeRaw.mock.calls[1])).toContain("\"origen\" = 'MANUAL'");
    });
  });
});
