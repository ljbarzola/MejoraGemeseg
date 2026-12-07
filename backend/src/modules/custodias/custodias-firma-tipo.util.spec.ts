import { BadRequestException } from '@nestjs/common';
import {
  FIRMA_POR_TIPO_DEFECTO,
  firmaDelTipo,
  normalizarFirmaPorTipo,
  resolverFirmaPorTipo,
} from './custodias-firma-tipo.util';

describe('firma del cliente por tipo de servicio', () => {
  it('sin nada guardado usa lo de por defecto: Hacienda al llegar, Contenedores sin firma, VIP como el general', () => {
    expect(resolverFirmaPorTipo(null)).toEqual(FIRMA_POR_TIPO_DEFECTO);
    expect(FIRMA_POR_TIPO_DEFECTO).toEqual({ HACIENDA: 'LLEGADA', PUERTO: 'NINGUNA', VIP: 'GENERAL' });
  });

  it('lo guardado manda sobre lo de por defecto y lo inválido se ignora', () => {
    expect(resolverFirmaPorTipo({ HACIENDA: 'AMBOS', PUERTO: 'basura' })).toEqual({
      HACIENDA: 'AMBOS',
      PUERTO: 'NINGUNA',
      VIP: 'GENERAL',
    });
    expect(resolverFirmaPorTipo('{"VIP":"SALIDA"}').VIP).toBe('SALIDA');
    expect(resolverFirmaPorTipo('no es json')).toEqual(FIRMA_POR_TIPO_DEFECTO);
  });

  it('al guardar solo cambian los tipos que llegan', () => {
    const actual = resolverFirmaPorTipo(null);
    expect(normalizarFirmaPorTipo({ PUERTO: 'AMBOS' }, actual)).toEqual({
      HACIENDA: 'LLEGADA',
      PUERTO: 'AMBOS',
      VIP: 'GENERAL',
    });
  });

  it('rechaza tipos o valores que no existen', () => {
    const actual = resolverFirmaPorTipo(null);
    expect(() => normalizarFirmaPorTipo({ OTRO: 'SALIDA' }, actual)).toThrow(BadRequestException);
    expect(() => normalizarFirmaPorTipo({ VIP: 'MAÑANA' }, actual)).toThrow(BadRequestException);
    expect(() => normalizarFirmaPorTipo('x', actual)).toThrow(BadRequestException);
  });

  it('«GENERAL» y los tipos desconocidos dejan decidir al acuerdo general', () => {
    const porTipo = resolverFirmaPorTipo(null);
    expect(firmaDelTipo(porTipo, 'HACIENDA')).toBe('LLEGADA');
    expect(firmaDelTipo(porTipo, 'PUERTO')).toBe('NINGUNA');
    expect(firmaDelTipo(porTipo, 'VIP')).toBeNull();
    expect(firmaDelTipo(porTipo, 'OTRO')).toBeNull();
    expect(firmaDelTipo(porTipo, undefined)).toBeNull();
  });
});
