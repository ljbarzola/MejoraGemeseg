import { BadRequestException } from '@nestjs/common';
import { EmisoresService, type EmisorFila } from './emisores.service';

/** Sin base de datos: se sustituyen `ids` y `fila`, que son lo único que tocan `resolver` y `exigir`. */
function servicio(filas: Partial<EmisorFila>[]) {
  const s = new EmisoresService({} as never);
  jest.spyOn(s, 'ids').mockResolvedValue(filas.map((f) => f.id as number));
  jest.spyOn(s, 'fila').mockImplementation(async (_c, id) => {
    const f = filas.find((x) => x.id === id);
    if (!f) throw new Error('no existe');
    return f as EmisorFila;
  });
  return s;
}

describe('EmisoresService.resolver (filtro «Empresas» de las pantallas)', () => {
  const s = servicio([{ id: 1 }, { id: 2 }, { id: 3 }]);

  it('sin nada marcado o vacío = todas las de la cuenta', async () => {
    expect(await s.resolver(10)).toEqual([1, 2, 3]);
    expect(await s.resolver(10, '')).toEqual([1, 2, 3]);
  });

  it('solo deja pasar las marcadas', async () => {
    expect(await s.resolver(10, '2')).toEqual([2]);
    expect(await s.resolver(10, '1, 3')).toEqual([1, 3]);
  });

  it('ids de otra cuenta o basura se ignoran (y si no queda ninguno válido, todas)', async () => {
    expect(await s.resolver(10, '2,99')).toEqual([2]);
    expect(await s.resolver(10, '99,abc')).toEqual([1, 2, 3]);
  });
});

describe('EmisoresService.exigir (empresa obligatoria al crear)', () => {
  const s = servicio([{ id: 1, nombre: 'Gemeseg', activo: true }, { id: 2, nombre: 'Megamont', activo: false }]);

  it('sin empresa, pide elegirla', async () => {
    await expect(s.exigir(10, undefined)).rejects.toBeInstanceOf(BadRequestException);
    await expect(s.exigir(10, '')).rejects.toBeInstanceOf(BadRequestException);
    await expect(s.exigir(10, 'x')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('una empresa que no es de la cuenta se rechaza', async () => {
    await expect(s.exigir(10, 55)).rejects.toThrow('no existe en tu cuenta');
  });

  it('una empresa desactivada no puede emitir documentos nuevos', async () => {
    await expect(s.exigir(10, 2)).rejects.toThrow('desactivada');
  });

  it('una empresa activa de la cuenta se acepta', async () => {
    await expect(s.exigir(10, '1')).resolves.toMatchObject({ id: 1 });
  });
});
