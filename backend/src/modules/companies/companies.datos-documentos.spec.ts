import { BadRequestException } from '@nestjs/common';
import { CompaniesService, normalizarRuc } from './companies.service';
import { PrismaService } from '../../prisma/prisma.service';

// RUC y representante legal de la empresa: salen en los documentos de RRHH (EMPRESA_RUC y
// EMPRESA_REPRESENTANTE). Se guardan desde «Mi Empresa» con validación suave.
describe('normalizarRuc', () => {
  it('acepta 13 dígitos y recorta espacios', () => {
    expect(normalizarRuc(' 0991234567001 ')).toBe('0991234567001');
  });

  it('vacío significa borrar el RUC', () => {
    expect(normalizarRuc('')).toBeNull();
    expect(normalizarRuc('   ')).toBeNull();
  });

  it.each(['099123456700', '09912345670011', '0991234567OO1', '0991-234567-001'])(
    'rechaza %s con un mensaje en español',
    (valor) => {
      expect(() => normalizarRuc(valor)).toThrow(BadRequestException);
      expect(() => normalizarRuc(valor)).toThrow(/13 dígitos/);
    },
  );
});

describe('CompaniesService.update: RUC y representante legal', () => {
  let findUnique: jest.Mock;
  let update: jest.Mock;
  let service: CompaniesService;

  beforeEach(() => {
    findUnique = jest.fn().mockResolvedValue({ id: 3, name: 'Empresa' });
    update = jest.fn().mockResolvedValue({ id: 3 });
    const mockPrisma = { company: { findUnique, update } };
    service = new CompaniesService(mockPrisma as unknown as PrismaService);
  });

  it('guarda el RUC y el representante recortados', async () => {
    await service.update(3, { ruc: ' 0991234567001 ', representanteLegal: '  Ana Pérez ' });

    expect(update).toHaveBeenCalledWith({
      where: { id: 3 },
      data: { ruc: '0991234567001', representanteLegal: 'Ana Pérez' },
    });
  });

  it('vacíos los borran (null)', async () => {
    await service.update(3, { ruc: '', representanteLegal: '  ' });

    expect(update).toHaveBeenCalledWith({
      where: { id: 3 },
      data: { ruc: null, representanteLegal: null },
    });
  });

  it('si no llegan, no los toca ni toca otros campos', async () => {
    await service.update(3, { name: 'Nuevo nombre' });

    const data = (update.mock.calls[0] as [{ data: Record<string, unknown> }])[0].data;
    expect(data).toEqual({ name: 'Nuevo nombre' });
    expect(data).not.toHaveProperty('ruc');
    expect(data).not.toHaveProperty('representanteLegal');
  });

  it('un RUC mal escrito no guarda nada y avisa', async () => {
    await expect(service.update(3, { ruc: '123' })).rejects.toBeInstanceOf(BadRequestException);
    expect(update).not.toHaveBeenCalled();
  });
});

describe('CompaniesService: búsquedas sin sesión', () => {
  it('findBySlug no publica el RUC ni el representante legal', async () => {
    const findUnique = jest.fn().mockResolvedValue({ id: 3 });
    const service = new CompaniesService({ company: { findUnique } } as unknown as PrismaService);

    await service.findBySlug('mi-empresa');

    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ omit: { ruc: true, representanteLegal: true } }),
    );
  });

  it('findByDomain tampoco', async () => {
    const findFirst = jest.fn().mockResolvedValue({ id: 3 });
    const service = new CompaniesService({ company: { findFirst } } as unknown as PrismaService);

    await service.findByDomain('gemeseg.com');

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ omit: { ruc: true, representanteLegal: true } }),
    );
  });
});
