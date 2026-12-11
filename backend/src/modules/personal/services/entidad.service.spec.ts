import { EntidadService } from './entidad.service';
import { PrismaService } from '../../../prisma/prisma.service';
import type { EntidadCatalogoService } from './entidad-catalogo.service';

describe('EntidadService.update', () => {
  let service: EntidadService;
  let cpIdDe: jest.Mock;
  let prisma: {
    entidad: { findFirst: jest.Mock; update: jest.Mock };
  };

  const entidad = {
    id: 1,
    companyId: 1,
    nombre: 'Banco Pichincha',
    tipo: 'PRIVADA',
  };

  beforeEach(() => {
    prisma = {
      entidad: {
        findFirst: jest.fn().mockResolvedValue(entidad),
        update: jest.fn().mockResolvedValue(entidad),
      },
    };
    // Entidad suelta (sin enlazar con Contratación Pública): se puede editar a mano como siempre.
    cpIdDe = jest.fn().mockResolvedValue(null);
    service = new EntidadService(prisma as unknown as PrismaService, { cpIdDe } as unknown as EntidadCatalogoService);
  });

  it('permite editar "tipo" a mano (desde 2026-09-10) — el sync solo avisa si no coincide, nunca lo sobreescribe', async () => {
    await service.update(1, 1, { nombre: 'Nuevo nombre', tipo: 'PUBLICA' });

    expect(prisma.entidad.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { nombre: 'Nuevo nombre', tipo: 'PUBLICA' },
    });
  });

  it('sigue permitiendo actualizar nombre/activo normalmente', async () => {
    await service.update(1, 1, { activo: false });

    expect(prisma.entidad.update).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { activo: false },
    });
  });

  it('si la entidad es del catálogo de Contratación Pública, nombre/tipo/estado no se cambian desde RRHH', async () => {
    cpIdDe.mockResolvedValue(7);
    await expect(service.update(1, 1, { nombre: 'Otro nombre' })).rejects.toThrow('Contratación Pública');
    expect(prisma.entidad.update).not.toHaveBeenCalled();
  });

  it('crear desde RRHH ya no crea nada: las entidades nacen en Contratación Pública', async () => {
    await expect(service.create(1, { nombre: 'X', tipo: 'PRIVADA' })).rejects.toThrow('Contratación Pública');
  });
});
