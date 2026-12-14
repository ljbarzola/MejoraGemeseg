import { abrirHistorialPuesto, cerrarHistorialDePuestos, cerrarHistorialPuesto, listarHistorialPuestos, renombrarClaveHistorial } from './persona-puesto-historial.util';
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
});
