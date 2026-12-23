import { PrismaService } from '../../../prisma/prisma.service';
import { datosPadronPorClave } from './padron-por-clave.util';

describe('datosPadronPorClave', () => {
  it('devuelve la cédula real y si sigue activo; una cédula «ID-…» no cuenta como real', async () => {
    const prisma = {
      $queryRaw: jest.fn().mockResolvedValue([
        { clave: 'ID-aaa', cedula: '0957868508', activo: true },
        { clave: 'ID-bbb', cedula: 'ID-bbb', activo: false },
      ]),
    };
    const mapa = await datosPadronPorClave(prisma as unknown as PrismaService, 1, ['ID-aaa', 'ID-bbb', 'ID-aaa']);
    expect(mapa.get('ID-aaa')).toEqual({ cedulaReal: '0957868508', activo: true });
    expect(mapa.get('ID-bbb')).toEqual({ cedulaReal: null, activo: false });
  });

  it('sin claves no consulta, y si la base falla devuelve vacío', async () => {
    const prisma = { $queryRaw: jest.fn().mockRejectedValue(new Error('boom')) };
    expect((await datosPadronPorClave(prisma as unknown as PrismaService, 1, [])).size).toBe(0);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
    expect((await datosPadronPorClave(prisma as unknown as PrismaService, 1, ['ID-x'])).size).toBe(0);
  });
});
