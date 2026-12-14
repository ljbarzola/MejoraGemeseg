import { BadRequestException } from '@nestjs/common';
import { empresaHeredada, empresaSugerida, numeroSri, pilarUnico, proximoNumero, type SerieEmisor } from './emisores.util';

const serie = (o: Partial<SerieEmisor> = {}): SerieEmisor => ({
  establecimiento: '001', puntoEmision: '900', retEstablecimiento: '001', retPuntoEmision: '900',
  siguienteSecuencial: 1, siguienteNotaCredito: 1, siguienteRetencion: 1, ...o,
});

describe('Numeración por empresa emisora', () => {
  it('da formato EEE-PPP-SSSSSSSSS', () => {
    expect(numeroSri('001', '900', 7)).toBe('001-900-000000007');
  });

  it('dos empresas distintas pueden tener ambas la factura 001-900-000000001 sin chocar', () => {
    const gemeseg = proximoNumero(serie(), 'FACTURA');
    const megamont = proximoNumero(serie(), 'FACTURA');
    expect(gemeseg.numero).toBe('001-900-000000001');
    expect(megamont.numero).toBe('001-900-000000001');
    // El contador de una empresa avanza sin tocar el de la otra.
    const gemesegSerie = serie({ siguienteSecuencial: gemeseg.siguiente });
    expect(proximoNumero(gemesegSerie, 'FACTURA').numero).toBe('001-900-000000002');
    expect(proximoNumero(serie(), 'FACTURA').numero).toBe('001-900-000000001');
  });

  it('cada tipo de documento lleva su propio contador', () => {
    const s = serie({ siguienteSecuencial: 10, siguienteNotaCredito: 3, siguienteRetencion: 5, retEstablecimiento: '002', retPuntoEmision: '001' });
    expect(proximoNumero(s, 'FACTURA')).toMatchObject({ secuencial: 10, siguiente: 11, numero: '001-900-000000010' });
    expect(proximoNumero(s, 'NOTA_CREDITO')).toMatchObject({ secuencial: 3, siguiente: 4, numero: '001-900-000000003' });
    expect(proximoNumero(s, 'RETENCION')).toMatchObject({ secuencial: 5, siguiente: 6, numero: '002-001-000000005' });
  });

  it('rechaza cuando se agota la serie', () => {
    expect(() => proximoNumero(serie({ siguienteSecuencial: 1_000_000_000 }), 'FACTURA')).toThrow(BadRequestException);
    expect(() => proximoNumero(serie({ siguienteNotaCredito: 1_000_000_000 }), 'NOTA_CREDITO')).toThrow(BadRequestException);
  });
});

describe('Herencia de empresa en documentos ligados', () => {
  it('la nota de crédito, retención o cobro toman la empresa de su factura', () => {
    expect(empresaHeredada(7)).toBe(7);
    expect(empresaHeredada(7, 7)).toBe(7);
    expect(empresaHeredada(7, '7')).toBe(7);
    expect(empresaHeredada(7, undefined)).toBe(7);
    expect(empresaHeredada(7, null)).toBe(7);
  });

  it('no deja cruzar empresas', () => {
    expect(() => empresaHeredada(7, 8)).toThrow(BadRequestException);
  });

  it('un origen sin empresa no se acepta', () => {
    expect(() => empresaHeredada(null)).toThrow(BadRequestException);
    expect(() => empresaHeredada(undefined)).toThrow(BadRequestException);
  });
});

describe('Pilar y empresa sugerida', () => {
  const lista = [
    { id: 1, pilar: 'GEMESEG', activo: true },
    { id: 2, pilar: 'MEGAMONT', activo: true },
    { id: 3, pilar: 'ADASMEG', activo: false },
  ];

  it('pilarUnico devuelve el pilar solo si todos coinciden', () => {
    expect(pilarUnico(['MEGAMONT', 'MEGAMONT', null])).toBe('MEGAMONT');
    expect(pilarUnico(['MEGAMONT', 'GEMESEG'])).toBeNull();
    expect(pilarUnico([])).toBeNull();
  });

  it('con una sola empresa marcada en el filtro, esa', () => {
    expect(empresaSugerida(lista, [2], 'GEMESEG')).toBe(2);
  });

  it('con varias marcadas, la del pilar', () => {
    expect(empresaSugerida(lista, [1, 2], 'MEGAMONT')).toBe(2);
  });

  it('sin pilar y con varias marcadas, ninguna (se pide elegir)', () => {
    expect(empresaSugerida(lista, [1, 2], null)).toBeNull();
  });

  it('una empresa desactivada no se sugiere', () => {
    expect(empresaSugerida(lista, [1, 2, 3], 'ADASMEG')).toBeNull();
  });

  it('si solo hay una empresa activa, esa', () => {
    expect(empresaSugerida([{ id: 9, pilar: null, activo: true }], [], null)).toBe(9);
  });
});
