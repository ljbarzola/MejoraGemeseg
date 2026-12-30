import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CustodiasDireccionesService } from './custodias-direcciones.service';
import { anotarSalidaDeCampo, coordenadas, exigirCoordenadas, guardarPuntoSalida, lineasSalida } from './custodias-direcciones.util';

const sqlDe = (llamada: unknown[]) => (llamada[0] as readonly string[]).join('?');

describe('coordenadas de la salida', () => {
  it('van las dos o ninguna, y dentro de rango', () => {
    expect(coordenadas(-2.1, -79.9)).toEqual({ lat: -2.1, lng: -79.9 });
    expect(coordenadas(-2.1, null)).toBeNull();
    expect(coordenadas(120, 10)).toBeNull();
    expect(exigirCoordenadas(null, undefined)).toBeNull();
    expect(() => exigirCoordenadas(-2.1, null)).toThrow(BadRequestException);
  });

  it('el reporte pone el punto fijado y, aparte, dónde marcó el celular', () => {
    const lineas = lineasSalida('Av. Uno', { lat: -2.1, lng: -79.9 }, { lat: -2.2, lng: -79.8 });
    expect(lineas.map((l) => l.texto)).toEqual([
      'Punto de salida: -2.100000, -79.900000',
      'Salida marcada en: -2.200000, -79.800000',
    ]);
  });

  it('sin dirección ni punto no agrega nada, aunque el celular haya marcado', () => {
    expect(lineasSalida('', null, { lat: -2.2, lng: -79.8 })).toEqual([]);
  });
});

describe('punto de salida del viaje', () => {
  const db = () => ({ $queryRaw: jest.fn().mockResolvedValue([]), $executeRaw: jest.fn().mockResolvedValue(1) });

  it('sin datos y con el mismo cliente no toca nada', async () => {
    const d = db();
    await guardarPuntoSalida(d as never, { companyId: 1, custodiaId: 5, clienteId: 3, entrada: {} });
    expect(d.$executeRaw).not.toHaveBeenCalled();
  });

  it('si cambia el cliente, se limpia el punto del anterior', async () => {
    const d = db();
    await guardarPuntoSalida(d as never, { companyId: 1, custodiaId: 5, clienteId: 4, entrada: {}, cambioCliente: true });
    expect(d.$executeRaw.mock.calls[0].slice(1)).toEqual([null, null, null, 5, 1]);
  });

  it('una dirección que no es de ese cliente no se anota', async () => {
    const d = db();
    await guardarPuntoSalida(d as never, {
      companyId: 1, custodiaId: 5, clienteId: 3, entrada: { salidaDireccionId: 99, salidaLat: -2.1, salidaLng: -79.9 },
    });
    expect(d.$executeRaw.mock.calls[0].slice(1)).toEqual([null, -2.1, -79.9, 5, 1]);
  });
});

describe('CustodiasDireccionesService', () => {
  const armar = (cliente: unknown, filas: unknown[] = []) => {
    const prisma = {
      salesClient: { findFirst: jest.fn().mockResolvedValue(cliente) },
      $queryRaw: jest.fn().mockResolvedValue(filas),
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    return { prisma, service: new CustodiasDireccionesService(prisma as never) };
  };

  it('no lista las direcciones de un cliente de otra empresa', async () => {
    const { prisma, service } = armar(null);
    await expect(service.listar(1, 7)).rejects.toThrow(NotFoundException);
    expect(prisma.salesClient.findFirst.mock.calls[0][0].where).toEqual({ id: 7, companyId: 1 });
  });

  it('no edita una dirección que no es de la empresa', async () => {
    const { service } = armar({ id: 7 }, []);
    await expect(service.editar(1, 2, 50, { nombre: 'A', direccion: 'B' })).rejects.toThrow(NotFoundException);
  });

  it('exige nombre y dirección', async () => {
    const { service } = armar({ id: 7 });
    await expect(service.crear(1, 2, 7, { nombre: ' ', direccion: 'x' })).rejects.toThrow(BadRequestException);
    await expect(service.crear(1, 2, 7, { nombre: 'x', direccion: ' ' })).rejects.toThrow(BadRequestException);
  });

  it('deja por defecto la primera cuando ninguna lo está (p. ej. al quitar la que lo era)', async () => {
    const { prisma, service } = armar({ id: 7 });
    prisma.$queryRaw
      .mockResolvedValueOnce([{ id: 10, clienteId: 7 }])
      .mockResolvedValue([{ id: 11, porDefecto: false }, { id: 12, porDefecto: false }]);
    await service.quitar(1, 2, 10);
    const marca = prisma.$executeRaw.mock.calls.find((c) => sqlDe(c).includes('"porDefecto" = ('));
    expect(marca?.[1]).toBe(11);
  });
});

describe('Lugar de salida elegido en el celular', () => {
  const base = { companyId: 1, custodiaId: 9 };
  const db = (...respuestas: unknown[][]) => {
    const $queryRaw = jest.fn();
    for (const r of respuestas) $queryRaw.mockResolvedValueOnce(r);
    return { $queryRaw, $executeRaw: jest.fn().mockResolvedValue(1) } as any;
  };

  it('no pisa la salida que ya puso la oficina', async () => {
    const d = db([{ clienteId: 5, direccionSalida: 'Bodega' }]);
    await anotarSalidaDeCampo(d, { ...base, direccionId: 3, direccion: 'otra' });
    expect(d.$executeRaw).not.toHaveBeenCalled();
  });

  it('rechaza una dirección que no es del cliente del viaje', async () => {
    const d = db([{ clienteId: 5, direccionSalida: '' }], []);
    await expect(anotarSalidaDeCampo(d, { ...base, direccionId: 3, direccion: '' })).rejects.toThrow('no es del cliente');
    expect(d.$executeRaw).not.toHaveBeenCalled();
  });

  it('guarda el texto escrito', async () => {
    const d = db([{ clienteId: null, direccionSalida: '' }]);
    await anotarSalidaDeCampo(d, { ...base, direccionId: null, direccion: 'Km 5' });
    expect(d.$executeRaw).toHaveBeenCalled();
  });
});
