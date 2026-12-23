import { BadRequestException } from '@nestjs/common';
import { agruparSellosPorContenedor, normalizarSellosOficina, sellosEfectivos } from './custodias-sellos.util';
import type { GuiaCustodia } from './custodia-guia.types';

const cont = (n: string) => ({ numero: n, choferNombre: '', choferCedula: '', placaCabezal: '', guia: '', lote: '' });
const sello = (id: string, contenedor: number | null, extra: Record<string, unknown> = {}) => ({
  id, tipo: 'Perno', numero: id, contenedor, fotoUuid: null, ...extra,
});

describe('sellos dentro de cada contenedor', () => {
  it('un sello viejo sin contenedor pasa al único contenedor del viaje, solo al leer', () => {
    const guia = { contenedores: [cont('A')], sellos: [sello('viejo-0001', null)] } as unknown as GuiaCustodia;
    const antes = JSON.stringify(guia);
    expect(sellosEfectivos(guia)[0].contenedor).toBe(0);
    expect(JSON.stringify(guia)).toBe(antes); // no se reescribe lo guardado
  });

  it('con varios contenedores el sello viejo sin contenedor queda sin asignar', () => {
    const guia = { contenedores: [cont('A'), cont('B')], sellos: [sello('viejo-0001', null), sello('nuevo-0002', 1)] } as unknown as GuiaCustodia;
    const efectivos = sellosEfectivos(guia);
    const g = agruparSellosPorContenedor(efectivos, 2);
    expect(g.sinAsignar.map((s) => s.id)).toEqual(['viejo-0001']);
    expect(g.porContenedor[0]).toHaveLength(0);
    expect(g.porContenedor[1].map((s) => s.id)).toEqual(['nuevo-0002']);
  });

  it('un contenedor que ya no existe deja el sello sin asignar y no se pierde', () => {
    const g = agruparSellosPorContenedor([{ contenedor: 5 }, { contenedor: 0 }], 2);
    expect(g.sinAsignar).toHaveLength(1);
    expect(g.porContenedor[0]).toHaveLength(1);
  });

  it('la oficina: con un contenedor asigna solo; con varios exige elegirlo', () => {
    expect(normalizarSellosOficina([{ id: 'nuevo-0001', tipo: 'Perno', numero: '1' }], null, 1)[0].contenedor).toBe(0);
    expect(() => normalizarSellosOficina([{ id: 'nuevo-0001', tipo: 'Perno', numero: '1' }], null, 2)).toThrow(BadRequestException);
    expect(normalizarSellosOficina([{ id: 'nuevo-0001', tipo: 'Perno', numero: '1', contenedor: 1 }], null, 2)[0].contenedor).toBe(1);
  });

  it('la oficina conserva un sello viejo sin contenedor aunque haya varios contenedores', () => {
    const previa = { contenedores: [cont('A'), cont('B')], sellos: [sello('viejo-0001', null)] } as unknown as GuiaCustodia;
    const salida = normalizarSellosOficina([{ id: 'viejo-0001', tipo: 'Perno', numero: 'viejo-0001', contenedor: null }], previa, 2);
    expect(salida[0].contenedor).toBeNull();
  });
});
