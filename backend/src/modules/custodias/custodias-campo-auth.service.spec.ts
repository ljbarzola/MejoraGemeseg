import { BadRequestException } from '@nestjs/common';
import { CustodiasCampoAuthService } from './custodias-campo-auth.service';
import { hashearPin } from './custodias-campo-seguridad.util';
import type { PrismaService } from '../../prisma/prisma.service';

const ahora = Date.now();
const viaje = (over: Record<string, unknown>) => ({
  id: 1, companyId: 1, numeroGuia: 'GEM-0001', tipoCustodia: 'HACIENDA', estado: 'LISTO_PARA_CUSTODIAR', cliente: 'Cliente X',
  fechaHoraSalida: null, fechaHoraLlegada: null, updatedAt: new Date(ahora), createdAt: new Date(ahora - 86_400_000),
  choferName: '', choferCedula: '', custodio1Name: 'Ana', custodio1Cedula: '1111111111', custodio2Name: '', custodio2Cedula: '',
  custodio3Name: '', custodio3Cedula: '', custodio4Name: '', custodio4Cedula: '', ...over,
});

describe('CustodiasCampoAuthService (sin celulares registrados)', () => {
  let prisma: { $queryRaw: jest.Mock; $executeRaw: jest.Mock };
  let service: CustodiasCampoAuthService;

  beforeEach(() => {
    prisma = { $queryRaw: jest.fn(), $executeRaw: jest.fn().mockResolvedValue(1) };
    service = new CustodiasCampoAuthService(prisma as unknown as PrismaService);
  });

  describe('viajeDePersona', () => {
    it('sin cédula no hay viaje', async () => {
      expect(await service.viajeDePersona(1, '')).toBeNull();
      expect(prisma.$queryRaw).not.toHaveBeenCalled();
    });

    it('prefiere el que va en camino; luego el recién llegado; luego el programado más próximo', async () => {
      prisma.$queryRaw.mockResolvedValue([
        viaje({ id: 1, estado: 'LISTO_PARA_CUSTODIAR', fechaHoraSalida: new Date(ahora + 3_600_000) }),
        viaje({ id: 2, estado: 'LISTO_PARA_CUSTODIAR', fechaHoraSalida: new Date(ahora + 1_800_000) }),
        viaje({ id: 3, estado: 'EN_CAMINO', fechaHoraSalida: new Date(ahora - 600_000) }),
        viaje({ id: 4, estado: 'LLEGO', fechaHoraLlegada: new Date(ahora - 60_000) }),
      ]);
      expect((await service.viajeDePersona(1, '1111111111'))?.id).toBe(3);

      prisma.$queryRaw.mockResolvedValue([
        viaje({ id: 1, estado: 'LISTO_PARA_CUSTODIAR', fechaHoraSalida: new Date(ahora + 3_600_000) }),
        viaje({ id: 2, estado: 'LISTO_PARA_CUSTODIAR', fechaHoraSalida: new Date(ahora + 1_800_000) }),
        viaje({ id: 4, estado: 'LLEGO', fechaHoraLlegada: new Date(ahora - 60_000) }),
      ]);
      expect((await service.viajeDePersona(1, '1111111111'))?.id).toBe(4);

      prisma.$queryRaw.mockResolvedValue([
        viaje({ id: 1, estado: 'LISTO_PARA_CUSTODIAR', fechaHoraSalida: new Date(ahora + 3_600_000) }),
        viaje({ id: 2, estado: 'LISTO_PARA_CUSTODIAR', fechaHoraSalida: new Date(ahora + 1_800_000) }),
        viaje({ id: 5, estado: 'LLEGO', fechaHoraLlegada: new Date(ahora - 3 * 3_600_000) }),
      ]);
      expect((await service.viajeDePersona(1, '1111111111'))?.id).toBe(2);
    });

    it('si solo hay uno terminado hace unas horas, lo muestra (solo lectura)', async () => {
      prisma.$queryRaw.mockResolvedValue([viaje({ id: 5, estado: 'LLEGO', fechaHoraLlegada: new Date(ahora - 3 * 3_600_000) })]);
      expect((await service.viajeDePersona(1, '1111111111'))?.id).toBe(5);
    });

    it('solo quien va a cargo ve el viaje: ni los otros custodios ni el chofer si no va a cargo', async () => {
      const dosCustodios = viaje({
        id: 8, choferName: 'Beto', choferCedula: '3333333333', custodio2Name: 'Carla', custodio2Cedula: '2222222222', custodioACargo: 'custodio2',
      });
      prisma.$queryRaw.mockResolvedValue([dosCustodios]);
      expect((await service.viajeDePersona(1, '2222222222'))?.id).toBe(8); // el custodio a cargo
      expect(await service.viajeDePersona(1, '1111111111')).toBeNull(); // otro custodio del viaje
      expect(await service.viajeDePersona(1, '3333333333')).toBeNull(); // el chofer, que no va a cargo
    });

    it('el chofer puede ir a cargo: él ve el viaje y los custodios dejan de verlo', async () => {
      prisma.$queryRaw.mockResolvedValue([viaje({ id: 11, choferName: 'Beto', choferCedula: '3333333333', custodioACargo: 'chofer' })]);
      expect((await service.viajeDePersona(1, '3333333333'))?.id).toBe(11);
      expect(await service.viajeDePersona(1, '1111111111')).toBeNull();
    });

    it('sin quien va a cargo elegido, entra el primer custodio; si no hay custodios, el chofer', async () => {
      prisma.$queryRaw.mockResolvedValue([viaje({ id: 9, custodioACargo: null, choferName: 'Beto', choferCedula: '3333333333' })]);
      expect((await service.viajeDePersona(1, '1111111111'))?.id).toBe(9);
      expect(await service.viajeDePersona(1, '3333333333')).toBeNull();
      prisma.$queryRaw.mockResolvedValue([viaje({ id: 10, custodio1Name: '', custodio1Cedula: '', choferName: 'Beto', choferCedula: '3333333333', custodioACargo: null })]);
      expect((await service.viajeDePersona(1, '3333333333'))?.id).toBe(10);
    });

    it('un viaje donde esa cédula no está en ningún puesto no cuenta', async () => {
      prisma.$queryRaw.mockResolvedValue([viaje({ id: 1 })]);
      expect(await service.viajeDePersona(1, '9999999999')).toBeNull();
    });
  });

  describe('iniciarSesion', () => {
    it('cédula o PIN malos: mismo mensaje, y se cuenta el fallo', async () => {
      const pinHash = await hashearPin('4821');
      prisma.$queryRaw.mockResolvedValueOnce([{ id: 7, companyId: 1, pinHash, bloqueadoHasta: null }]); // PIN de la cédula
      prisma.$queryRaw.mockResolvedValueOnce([{ bloqueadoHasta: null }]); // anotarFallo
      await expect(service.iniciarSesion('1111111111', '0000')).rejects.toThrow('Cédula o PIN incorrectos');
      // Cédula que no existe: igual mensaje.
      prisma.$queryRaw.mockResolvedValueOnce([]);
      await expect(service.iniciarSesion('2222222222', '4821')).rejects.toBeInstanceOf(BadRequestException);
    });

    it('PIN bueno pero sin viaje asignado: lo dice claro y no abre sesión', async () => {
      const pinHash = await hashearPin('4821');
      prisma.$queryRaw.mockResolvedValueOnce([{ id: 7, companyId: 1, pinHash, bloqueadoHasta: null }]);
      prisma.$queryRaw.mockResolvedValueOnce([]); // viajeDePersona
      await expect(service.iniciarSesion('1111111111', '4821')).rejects.toThrow('No tienes un viaje asignado');
      expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });

    it('cédula y PIN buenos desde cualquier celular: abre sesión sobre su viaje, sin celular registrado', async () => {
      const pinHash = await hashearPin('4821');
      prisma.$queryRaw.mockResolvedValueOnce([{ id: 7, companyId: 1, pinHash, bloqueadoHasta: null }]);
      prisma.$queryRaw.mockResolvedValueOnce([viaje({ id: 2 })]); // viajeDePersona
      prisma.$queryRaw.mockResolvedValueOnce([viaje({ id: 2 })]); // personalDe
      const r = await service.iniciarSesion('1111111111', '4821');
      expect(r).toMatchObject({ nombre: 'Ana', rol: 'custodio1', custodiaId: 2 });
      expect(r.sesion.startsWith('cs_')).toBe(true);
    });

    it('una cédula bloqueada no entra aunque el PIN sea bueno', async () => {
      const pinHash = await hashearPin('4821');
      prisma.$queryRaw.mockResolvedValueOnce([{ id: 7, companyId: 1, pinHash, bloqueadoHasta: new Date(ahora + 600_000) }]);
      await expect(service.iniciarSesion('1111111111', '4821')).rejects.toThrow('Demasiados intentos');
    });
  });
});
