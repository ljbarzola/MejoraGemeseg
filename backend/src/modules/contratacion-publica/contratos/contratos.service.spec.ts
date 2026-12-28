import * as fs from 'fs';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { CPContratosService } from './contratos.service';
import { PrismaService } from '../../../prisma/prisma.service';

jest.mock('fs');

function makeContrato(overrides: Partial<any> = {}) {
  return {
    id: 1,
    companyId: 1,
    entidadId: 1,
    numero: 'OC-001',
    objeto: 'Servicio de seguridad',
    referenciaProceso: 'SERCOP-123',
    fechaInicio: new Date('2026-01-01'),
    fechaFin: new Date('2026-12-31'),
    valorTotal: 100000,
    estado: 'ACTIVO',
    contratoOrigenId: null,
    createdBy: 1,
    ...overrides,
  };
}

describe('CPContratosService', () => {
  let service: CPContratosService;
  let ejecutados: { sql: string; valores: unknown[] }[];
  let prisma: {
    $executeRaw: jest.Mock;
    $transaction: jest.Mock;
    cPContrato: {
      findFirst: jest.Mock;
      findMany: jest.Mock;
      create: jest.Mock;
      update: jest.Mock;
      delete: jest.Mock;
    };
    cPEntidadPublica: { findFirst: jest.Mock };
    cPContratoAdenda: {
      create: jest.Mock;
      findFirst: jest.Mock;
      delete: jest.Mock;
    };
    cPContratoAdjunto: {
      create: jest.Mock;
      findFirst: jest.Mock;
      findMany: jest.Mock;
      delete: jest.Mock;
    };
    storedFile: { upsert: jest.Mock; findUnique: jest.Mock; create: jest.Mock; deleteMany: jest.Mock };
  };

  beforeEach(() => {
    (fs.existsSync as jest.Mock).mockReturnValue(true);
    (fs.mkdirSync as jest.Mock).mockReturnValue(undefined);
    (fs.writeFileSync as jest.Mock).mockReturnValue(undefined);
    (fs.unlinkSync as jest.Mock).mockReturnValue(undefined);

    ejecutados = [];
    prisma = {
      $executeRaw: jest.fn(async (strings: TemplateStringsArray, ...valores: unknown[]) => {
        ejecutados.push({ sql: strings.join('?').replace(/\s+/g, ' '), valores });
        return 1;
      }),
      $transaction: jest.fn((fn: (tx: unknown) => unknown) => fn(prisma)),
      cPContrato: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        delete: jest.fn(),
      },
      cPEntidadPublica: { findFirst: jest.fn() },
      cPContratoAdenda: {
        create: jest.fn(),
        findFirst: jest.fn(),
        delete: jest.fn(),
      },
      cPContratoAdjunto: {
        create: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        delete: jest.fn(),
      },
      storedFile: {
        upsert: jest.fn(),
        findUnique: jest.fn(),
        create: jest.fn(),
        deleteMany: jest.fn(),
      },
    };
    service = new CPContratosService(prisma as unknown as PrismaService);
  });

  describe('create', () => {
    it('rejects when the entidad does not belong to the company', async () => {
      prisma.cPEntidadPublica.findFirst.mockResolvedValue(null);

      await expect(
        service.create(
          {
            entidadId: 1,
            numero: 'OC-001',
            objeto: 'Objeto',
            fechaInicio: '2026-01-01',
            fechaFin: '2026-12-31',
          } as any,
          1,
          1,
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prisma.cPContrato.create).not.toHaveBeenCalled();
    });

    it('rejects when fechaFin is before fechaInicio', async () => {
      prisma.cPEntidadPublica.findFirst.mockResolvedValue({ id: 1 });

      await expect(
        service.create(
          {
            entidadId: 1,
            numero: 'OC-001',
            objeto: 'Objeto',
            fechaInicio: '2026-12-31',
            fechaFin: '2026-01-01',
          } as any,
          1,
          1,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.cPContrato.create).not.toHaveBeenCalled();
    });

    it('creates the contrato scoped to the company', async () => {
      prisma.cPEntidadPublica.findFirst.mockResolvedValue({ id: 1 });
      prisma.cPContrato.create.mockResolvedValue(makeContrato());

      await service.create(
        {
          entidadId: 1,
          numero: 'OC-001',
          objeto: 'Objeto',
          fechaInicio: '2026-01-01',
          fechaFin: '2026-12-31',
        },
        1,
        1,
      );

      expect(prisma.cPContrato.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ companyId: 1, createdBy: 1 }),
        }),
      );
    });
  });

  describe('número de contrato repetido', () => {
    it('rechaza crear un contrato con un número que ya existe en la empresa', async () => {
      prisma.cPEntidadPublica.findFirst.mockResolvedValue({ id: 1 });
      prisma.cPContrato.findFirst.mockResolvedValue({ id: 9, entidad: { nombre: 'Banco' } });

      await expect(
        service.create(
          { entidadId: 1, numero: ' oc-001 ', objeto: 'Objeto', fechaInicio: '2026-01-01', fechaFin: '2026-12-31' },
          1,
          1,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.cPContrato.create).not.toHaveBeenCalled();
    });
  });

  describe('addAdenda', () => {
    it('rechaza una fecha de fin anterior a la de inicio', async () => {
      prisma.cPContrato.findFirst.mockResolvedValue(makeContrato());
      await expect(
        service.addAdenda(1, { numero: 'A-1', fechaInicio: '2027-12-01', fechaFin: '2027-06-01' }, 1),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('renovar', () => {
    it('throws NotFoundException when the original contrato is not found', async () => {
      prisma.cPContrato.findFirst.mockResolvedValue(null);

      await expect(
        service.renovar(
          1,
          {
            numero: 'OC-002',
            fechaInicio: '2027-01-01',
            fechaFin: '2027-12-31',
          } as any,
          1,
          1,
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('creates a new contrato pointing at the original via contratoOrigenId', async () => {
      prisma.cPContrato.findFirst
        .mockResolvedValueOnce(makeContrato()) // el original
        .mockResolvedValueOnce(null); // el número nuevo está libre
      prisma.cPContrato.create.mockResolvedValue(makeContrato({ id: 2 }));

      await service.renovar(
        1,
        {
          numero: 'OC-002',
          fechaInicio: '2027-01-01',
          fechaFin: '2027-12-31',
        },
        1,
        1,
      );

      expect(prisma.cPContrato.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            contratoOrigenId: 1,
            numero: 'OC-002',
            objeto: 'Servicio de seguridad', // heredado del original
          }),
        }),
      );
    });
  });

  describe('remove', () => {
    it('throws NotFoundException instead of deleting when not found', async () => {
      prisma.cPContrato.findFirst.mockResolvedValue(null);

      await expect(service.remove(1, 1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(prisma.cPContrato.delete).not.toHaveBeenCalled();
    });

    const conConteos = (c: Partial<Record<string, number>>) => ({
      id: 1,
      numero: 'OC-001',
      estado: 'ACTIVO',
      _count: { puestos: 0, horarios: 0, adendas: 0, adjuntos: 0, informes: 0, renovaciones: 0, ...c },
    });

    it('no elimina un contrato con puestos: hay que finalizarlo', async () => {
      prisma.cPContrato.findFirst.mockResolvedValue(conConteos({ puestos: 3 }));
      await expect(service.remove(1, 1, 'OC-001')).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.cPContrato.delete).not.toHaveBeenCalled();
    });

    it('un contrato vacío pide escribir su número para eliminarse', async () => {
      prisma.cPContrato.findFirst.mockResolvedValue(conConteos({ adendas: 1 }));
      await expect(service.remove(1, 1, 'otro')).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.cPContrato.delete).not.toHaveBeenCalled();

      prisma.cPContrato.delete.mockResolvedValue({ id: 1 });
      await service.remove(1, 1, 'OC-001');
      expect(prisma.cPContrato.delete).toHaveBeenCalledWith({ where: { id: 1 } });
    });

    it('al eliminar suelta las armas y borra solo las filas de dotación sin arma de ese contrato, en la misma transacción', async () => {
      prisma.cPContrato.findFirst.mockResolvedValue(conConteos({}));
      prisma.cPContrato.delete.mockResolvedValue({ id: 1 });
      await service.remove(1, 1, 'OC-001');

      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(ejecutados).toHaveLength(2);
      const [suelta, borra] = ejecutados;
      expect(suelta.sql).toContain('UPDATE "InvDotacion" SET "armaId" = NULL');
      expect(borra.sql).toContain('DELETE FROM "InvDotacion" WHERE');
      expect(borra.sql).toContain('"armaId" IS NULL');
      // Por contrato, sin filtrar por puesto: entran las de «todo el contrato» y las de sus puestos.
      for (const e of ejecutados) {
        expect(e.valores).toEqual([1, 1]);
        expect(e.sql).not.toContain('puestoId');
      }
    });
  });

  describe('addAdjunto', () => {
    it('rejects when no file is provided', async () => {
      prisma.cPContrato.findFirst.mockResolvedValue(makeContrato());

      await expect(
        service.addAdjunto(1, 1, undefined as any, 'CONTRATO'),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.cPContratoAdjunto.create).not.toHaveBeenCalled();
    });

    it('guarda el contenido en StoredFile (no solo en disco)', async () => {
      prisma.cPContrato.findFirst.mockResolvedValue(makeContrato());
      prisma.cPContratoAdjunto.create.mockResolvedValue({ id: 5 });

      await service.addAdjunto(
        1,
        1,
        { originalname: 'contrato.pdf', buffer: Buffer.from('x') } as any,
        'CONTRATO',
      );

      expect(prisma.storedFile.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { key: expect.stringContaining('contratacion-publica/contratos/1/1_') },
        }),
      );
    });
  });

  describe('getAdjuntoFile', () => {
    it('avisa en claro que hay que volver a subirlo cuando el archivo ya no existe', async () => {
      prisma.cPContratoAdjunto.findFirst.mockResolvedValue({ nombre: 'a.pdf', filePath: '/api/x/a.pdf' });
      (fs.existsSync as jest.Mock).mockReturnValue(false);
      prisma.storedFile.findUnique.mockResolvedValue(null);

      await expect(service.getAdjuntoFile('a.pdf', 1)).rejects.toThrow('Vuelve a subirlo');
    });
  });
});
