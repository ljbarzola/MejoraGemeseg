import { BadRequestException, ConflictException } from '@nestjs/common';
import { CustodiasPersonalService } from './custodias-personal.service';
import { PrismaService } from '../../prisma/prisma.service';

// Desde 2026-12-08 el servicio solo recibe PrismaService y escribe en el listado propio ("OpGuardia") con SQL crudo.
// Aquí los $queryRaw / $executeRaw son mocks de plantilla etiquetada: el primer argumento son los trozos de la consulta y
// el resto los valores. 1710034065 es una cédula ecuatoriana con dígito verificador válido.
const sqlDe = (llamada: unknown[]) => (llamada[0] as readonly string[]).join('?');

describe('CustodiasPersonalService', () => {
  let service: CustodiasPersonalService;
  let prisma: { $queryRaw: jest.Mock; $executeRaw: jest.Mock };

  beforeEach(() => {
    prisma = {
      $queryRaw: jest.fn().mockResolvedValue([]), // el listado de la empresa: vacío
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    service = new CustodiasPersonalService(prisma as unknown as PrismaService);
  });

  it('crea a la persona en el listado propio de Guardias (OpGuardia) con su cédula', async () => {
    const r = await service.crear(1, 5, { nombre: '  Pérez   Gómez Juan ', cedula: '1710034065' });

    expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
    const llamada = prisma.$executeRaw.mock.calls[0];
    expect(sqlDe(llamada)).toContain('INSERT INTO "OpGuardia"');
    expect(llamada.slice(1)).toEqual(expect.arrayContaining([1, '1710034065', 5]));
    expect(r).toEqual({ name: 'Pérez Gómez Juan', cedula: '1710034065', sinCedula: false, status: 'Inscrito', yaExistia: false });
  });

  it('la cédula es opcional: sin ella la persona queda sin cédula y se devuelve vacía', async () => {
    const r = await service.crear(1, 5, { nombre: 'Ana Mora' });

    expect(prisma.$executeRaw.mock.calls[0].slice(1)).toContain(null); // cédula NULL
    expect(r).toEqual({ name: 'Ana Mora', cedula: '', sinCedula: true, status: 'Inscrito', yaExistia: false });
  });

  it('sin cédula no duplica a un guardia que ya existe con ese nombre (sin importar mayúsculas)', async () => {
    prisma.$queryRaw.mockResolvedValue([{ nombre: 'ANA MORA', cedula: null, activo: true }]);
    const r = await service.crear(1, 5, { nombre: 'ana mora' });
    expect(r).toEqual({ name: 'ANA MORA', cedula: '', sinCedula: true, status: 'Inscrito', yaExistia: true });
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('si la cédula ya es de un guardia, lo devuelve sin duplicar', async () => {
    prisma.$queryRaw.mockResolvedValue([{ nombre: 'Ana Mora', cedula: '1710034065', activo: true }]);
    const r = await service.crear(1, 5, { nombre: 'Otro Nombre', cedula: '1710034065' });
    expect(r).toMatchObject({ name: 'Ana Mora', cedula: '1710034065', yaExistia: true });
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('si el guardia existente está de baja, no lo devuelve: pide reactivarlo', async () => {
    prisma.$queryRaw.mockResolvedValue([{ nombre: 'Ana Mora', cedula: '1710034065', activo: false }]);
    await expect(service.crear(1, 5, { nombre: 'Ana Mora', cedula: '1710034065' })).rejects.toBeInstanceOf(ConflictException);
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('acepta un documento que no es una cédula de 10 dígitos (pasaporte, otro país) y lo normaliza', async () => {
    const r = await service.crear(1, 5, { nombre: 'John Smith', cedula: ' ab-123456 ' });
    expect(prisma.$executeRaw.mock.calls[0].slice(1)).toContain('AB-123456');
    expect(r).toMatchObject({ cedula: 'AB-123456', yaExistia: false });
  });

  it('rechaza un documento corto, una cédula con mal dígito verificador y un nombre vacío', async () => {
    await expect(service.crear(1, 5, { nombre: 'Ana Mora', cedula: '123' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.crear(1, 5, { nombre: 'Ana Mora', cedula: '0912345678' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.crear(1, 5, { nombre: ' ', cedula: '1710034065' })).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });

  it('si la cédula se repite justo al guardar (índice único), avisa con un mensaje corto', async () => {
    prisma.$executeRaw.mockRejectedValue(new Error('duplicate key value violates unique constraint "OpGuardia_company_cedula_idx"'));
    await expect(service.crear(1, 5, { nombre: 'Ana Mora', cedula: '1710034065' })).rejects.toBeInstanceOf(ConflictException);
  });
});
