import { describe, expect, it } from 'vitest';
import { usadosDeTipo } from './listasDelViaje';

const llena = (h: { nombre: string }) => !!h.nombre.trim();

describe('usadosDeTipo', () => {
  it('crear con una hacienda: queda esa hacienda', () => {
    expect(usadosDeTipo('HACIENDA', 'HACIENDA', [{ nombre: 'La Esperanza' }], llena)).toHaveLength(1);
  });

  it('editar quitando la última: la lista queda vacía y no falla', () => {
    expect(usadosDeTipo('HACIENDA', 'HACIENDA', [], llena)).toEqual([]);
  });

  it('tarjetas vacías se ignoran (el custodio las completa en campo)', () => {
    expect(usadosDeTipo('HACIENDA', 'HACIENDA', [{ nombre: '  ' }], llena)).toEqual([]);
  });

  it('lista ausente (viaje viejo) no falla', () => {
    expect(usadosDeTipo('PUERTO', 'PUERTO', undefined, llena)).toEqual([]);
    expect(usadosDeTipo('PUERTO', 'PUERTO', null, llena)).toEqual([]);
  });

  it('otro tipo de viaje no lleva esa lista', () => {
    expect(usadosDeTipo('PUERTO', 'HACIENDA', [{ nombre: 'X' }], llena)).toEqual([]);
  });
});
