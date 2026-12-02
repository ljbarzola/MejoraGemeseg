import { NotFoundException } from '@nestjs/common';
import { CompaniesService } from './companies.service';
import { CompaniesController } from './companies.controller';
import { PrismaService } from '../../prisma/prisma.service';

// La marca (logo y colores) de la empresa de quien tiene la sesión la ve CUALQUIER persona de esa
// empresa, sin permiso de «Mi Empresa». Por eso solo puede devolver campos de marca: nada de conteos
// ni datos internos.
describe('CompaniesService.findBranding', () => {
  const marca = {
    id: 9,
    name: 'Empresa S-A.',
    slug: 'empresa-s-a',
    logoUrl: '/uploads/logos/company-9.png',
    primaryColor: '#190500',
    secondaryColor: '#844001',
    accentColor: '#064115',
    bgColor: '#ffffff',
    textColor: '#1e293b',
    domain: null,
    createdAt: new Date('2026-11-01T00:00:00Z'),
    updatedAt: new Date('2026-11-02T00:00:00Z'),
  };

  let findUnique: jest.Mock;
  let service: CompaniesService;

  beforeEach(() => {
    findUnique = jest.fn();
    const mockPrisma = { company: { findUnique } };
    service = new CompaniesService(mockPrisma as unknown as PrismaService);
  });

  it('busca la empresa por id y devuelve su marca', async () => {
    findUnique.mockResolvedValue(marca);

    await expect(service.findBranding(9)).resolves.toEqual(marca);
    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 9 } }),
    );
  });

  it('pide solo campos de marca: sin include ni conteos de usuarios', async () => {
    findUnique.mockResolvedValue(marca);

    await service.findBranding(9);

    const args = (findUnique.mock.calls as unknown[][])[0][0] as {
      include?: unknown;
      select: Record<string, boolean>;
    };
    expect(args.include).toBeUndefined();
    expect(Object.keys(args.select).sort()).toEqual(
      [
        'accentColor',
        'bgColor',
        'createdAt',
        'domain',
        'id',
        'logoUrl',
        'name',
        'primaryColor',
        'secondaryColor',
        'slug',
        'textColor',
        'updatedAt',
      ].sort(),
    );
    expect(args.select).not.toHaveProperty('_count');
  });

  it('responde 404 si la empresa ya no existe', async () => {
    findUnique.mockResolvedValue(null);

    await expect(service.findBranding(404)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('CompaniesController.findMyTheme', () => {
  let findBranding: jest.Mock;
  let controller: CompaniesController;

  beforeEach(() => {
    findBranding = jest.fn().mockResolvedValue({ id: 9, name: 'Empresa' });
    controller = new CompaniesController({
      findBranding,
    } as unknown as CompaniesService);
  });

  it('devuelve la marca de la empresa de la sesión', async () => {
    await expect(
      controller.findMyTheme({ user: { companyId: 9 } }),
    ).resolves.toEqual({ id: 9, name: 'Empresa' });
    expect(findBranding).toHaveBeenCalledWith(9);
  });

  it('devuelve null al super administrador (companyId null) sin consultar nada', () => {
    expect(controller.findMyTheme({ user: { companyId: null } })).toBeNull();
    expect(findBranding).not.toHaveBeenCalled();
  });
});
