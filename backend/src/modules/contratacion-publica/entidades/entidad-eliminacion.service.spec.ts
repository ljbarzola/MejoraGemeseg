import { BadRequestException, ConflictException, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { InventarioService } from '../../operaciones-inventario/inventario.service';
import { EntidadEliminacionService } from './entidad-eliminacion.service';

const sqlDe = (strings: TemplateStringsArray) => strings.join('?').replace(/\s+/g, ' ');

describe('EntidadEliminacionService', () => {
  let ejecutados: string[];
  let prisma: any;
  let tx: any;
  let inventario: { entregadoEnPuestos: jest.Mock };
  let service: EntidadEliminacionService;
  let guardias: { cedula: string; nombre: string }[];

  const conteo = (n: number) => [{ n }];

  beforeEach(() => {
    ejecutados = [];
    guardias = [];
    const consulta = jest.fn(async (strings: TemplateStringsArray) => {
      const sql = sqlDe(strings);
      if (sql.includes('FROM "CPHorarioMensual"')) return [{ id: 31 }, { id: 32 }];
      if (sql.includes('FROM "CPBitacora"') && sql.includes('SELECT "id"')) return [{ id: 41 }];
      if (sql.includes('FROM "CPSolicitudMensual"')) return [{ id: 51 }];
      if (sql.includes('FROM "CPEntregaDocumento"') && sql.includes('SELECT "id"')) return [{ id: 61 }, { id: 62 }];
      if (sql.includes('FROM "CPPuestoGuardia"')) return guardias;
      if (sql.includes('UNION ALL')) return [{ k: 'bitacoras/hoja-1.jpg' }, { k: null }];
      if (sql.includes('count(*)')) return conteo(3);
      return [];
    });
    prisma = {
      $queryRaw: consulta,
      cPEntidadPublica: {
        findFirst: jest.fn().mockResolvedValue({ id: 7, nombre: 'Municipio de Quito', archivada: false, driveFolderId: 'F1' }),
      },
      cPContrato: { findMany: jest.fn().mockResolvedValue([{ id: 11, numero: 'C-1' }, { id: 12, numero: 'C-2' }]) },
      cPPuestoServicio: { findMany: jest.fn().mockResolvedValue([{ id: 21, nombre: 'Garita norte' }, { id: 22, nombre: 'Bodega' }]) },
      cPContratoAdenda: { count: jest.fn().mockResolvedValue(1) },
      cPContratoAdjunto: {
        count: jest.fn().mockResolvedValue(2),
        findMany: jest.fn().mockResolvedValue([{ filePath: '/api/contratacion-publica/contratos/file/acta.pdf' }]),
      },
      cPInformeMensual: { count: jest.fn().mockResolvedValue(4) },
      storedFile: { deleteMany: jest.fn().mockResolvedValue({ count: 2 }) },
      $transaction: jest.fn(async (fn: (t: unknown) => unknown) => fn(tx)),
    };
    const borra = (tabla: string) => ({
      deleteMany: jest.fn(async () => {
        ejecutados.push(`DELETE ${tabla}`);
        return { count: 1 };
      }),
    });
    tx = {
      $executeRaw: jest.fn(async (strings: TemplateStringsArray) => {
        const sql = sqlDe(strings);
        ejecutados.push(sql);
        return 1;
      }),
      cPEntregaResponsable: borra('CPEntregaResponsable'),
      cPEntregaHistorial: borra('CPEntregaHistorial'),
      cPEntregaDocumento: borra('CPEntregaDocumento'),
      cPSolicitudMensual: borra('CPSolicitudMensual'),
      cPHorarioCelda: borra('CPHorarioCelda'),
      cPInformeMensual: borra('CPInformeMensual'),
      cPHorarioMensual: borra('CPHorarioMensual'),
      cPPatronRotacion: borra('CPPatronRotacion'),
      cPPuestoGuardia: borra('CPPuestoGuardia'),
      cPPuestoServicio: borra('CPPuestoServicio'),
      cPContratoAdjunto: borra('CPContratoAdjunto'),
      cPContratoAdenda: borra('CPContratoAdenda'),
      cPContrato: borra('CPContrato'),
      cPEntidadPublica: borra('CPEntidadPublica'),
    };
    inventario = { entregadoEnPuestos: jest.fn().mockResolvedValue({ armas: [], equipo: [] }) };
    service = new EntidadEliminacionService(prisma as unknown as PrismaService, inventario as unknown as InventarioService);
  });

  const ejecutadoCon = (texto: string) => ejecutados.filter((s) => s.includes(texto));

  describe('impacto', () => {
    it('da las cifras y lista hasta 5 guardias por nombre con «y N más»', async () => {
      guardias = ['Zoila', 'Ana', 'Luis', 'Marta', 'Pedro', 'Rosa', 'Beto'].map((n, i) => ({ cedula: `c${i}`, nombre: n }));
      const i = await service.impacto(7, 1);
      expect(i.contratos).toEqual({ total: 2, numeros: ['C-1', 'C-2'], mas: 0 });
      expect(i.puestos).toBe(2);
      expect(i.guardias.total).toBe(7);
      expect(i.guardias.nombres).toEqual(['Ana', 'Beto', 'Luis', 'Marta', 'Pedro']);
      expect(i.guardias.mas).toBe(2);
      expect(i.horarios).toBe(2);
      expect(i.bitacoras).toBe(1);
      expect(i.solicitudes).toBe(1);
      expect(i.documentos).toBe(2);
      expect(i.informes).toBe(4);
      expect(i.adjuntos).toBe(2);
      expect(i.entidad.tieneCarpetaDrive).toBe(true);
      expect(i.puedeEliminar).toBe(true);
      expect(i.bloqueo).toBeNull();
    });

    it('con armas o equipo entregados en los puestos bloquea y explica qué hay', async () => {
      inventario.entregadoEnPuestos.mockResolvedValue({
        armas: [{ serie: 'S-1', clase: 'PISTOLA', puestoId: 21 }],
        equipo: [{ articulo: 'Chaleco', variante: 'M', cantidad: 3, puestoId: 22 }],
      });
      const i = await service.impacto(7, 1);
      expect(i.puedeEliminar).toBe(false);
      expect(i.bloqueo).toContain('1 arma(s)');
      expect(i.bloqueo).toContain('3 unidad(es)');
      expect(i.inventario.armasLista[0]).toEqual({ serie: 'S-1', clase: 'PISTOLA', puesto: 'Garita norte' });
      expect(i.inventario.equipoLista[0]).toEqual({ articulo: 'Chaleco (M)', cantidad: 3, puesto: 'Bodega' });
    });

    it('una entidad de otra empresa o inexistente es 404', async () => {
      prisma.cPEntidadPublica.findFirst.mockResolvedValue(null);
      await expect(service.impacto(99, 1)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('eliminar', () => {
    it('sin escribir bien el nombre no borra nada', async () => {
      await expect(service.eliminar(7, 1, 'otra', { userId: 5 })).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.eliminar(7, 1, undefined, { userId: 5 })).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('con inventario entregado no borra nada (no se pierden armas)', async () => {
      inventario.entregadoEnPuestos.mockResolvedValue({ armas: [{ serie: 'S-1', clase: 'PISTOLA', puestoId: 21 }], equipo: [] });
      await expect(service.eliminar(7, 1, 'Municipio de Quito', { userId: 5 })).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('borra todo en UNA transacción, hijo → padre, sin tocar a los guardias', async () => {
      const r = await service.eliminar(7, 1, '  municipio DE quito ', { userId: 5, email: 'a@b.c' });
      expect(r.ok).toBe(true);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);

      // Los guardias (OpGuardia) y Drive no se tocan jamás.
      expect(ejecutados.some((s) => s.includes('OpGuardia'))).toBe(false);
      expect(JSON.stringify(ejecutados)).not.toMatch(/drive/i);

      const orden = (t: string) => ejecutados.findIndex((s) => s === `DELETE ${t}` || s.includes(`DELETE FROM "${t}"`));
      // Hojas de la app del guardia y bitácoras antes que los puestos; puestos antes que contratos; la entidad, la última.
      expect(orden('GuardiaRegistro')).toBeGreaterThanOrEqual(0);
      expect(orden('CPBitacora')).toBeGreaterThanOrEqual(0);
      expect(orden('CPLlegada')).toBeGreaterThanOrEqual(0);
      expect(orden('CPAusencia')).toBeGreaterThanOrEqual(0);
      expect(orden('CPContratoEconomia')).toBeGreaterThanOrEqual(0);
      expect(orden('GuardiaRegistro')).toBeLessThan(orden('CPPuestoServicio'));
      expect(orden('CPLlegada')).toBeLessThan(orden('CPPuestoServicio'));
      expect(orden('CPHorarioCelda')).toBeLessThan(orden('CPHorarioMensual'));
      expect(orden('CPPuestoGuardia')).toBeLessThan(orden('CPPuestoServicio'));
      expect(orden('CPPuestoServicio')).toBeLessThan(orden('CPContrato'));
      expect(orden('CPContratoAdjunto')).toBeLessThan(orden('CPContrato'));
      expect(orden('CPEntregaDocumento')).toBeLessThan(orden('CPSolicitudMensual'));
      expect(orden('CPContrato')).toBeLessThan(orden('CPEntidadPublica'));
      expect(orden('CPEntidadPublica')).toBe(ejecutados.length - 1);

      // Avisos y notificaciones con enlace a lo borrado.
      expect(ejecutadoCon('DELETE FROM "DatoPendiente"')).toHaveLength(1);
      expect(ejecutadoCon('DELETE FROM "Notification"')).toHaveLength(1);
      // El historial laboral se cierra (no se borra) por cada contrato.
      expect(ejecutadoCon('UPDATE "PersonaPuestoHistorial"')).toHaveLength(2);
      expect(ejecutadoCon('DELETE FROM "PersonaPuestoHistorial"')).toHaveLength(0);
      // Inventario: ni se toca.
      expect(ejecutados.some((s) => s.includes('"InvArma"') || s.includes('"InvMovimiento"'))).toBe(false);
    });

    it('limpia en StoredFile los archivos de lo borrado (adjuntos, hojas de bitácora, fotos), no en Drive', async () => {
      await service.eliminar(7, 1, 'Municipio de Quito', { userId: 5 });
      const claves: string[] = prisma.storedFile.deleteMany.mock.calls[0][0].where.key.in;
      expect(claves).toContain('bitacoras/hoja-1.jpg');
      expect(claves).toContain('contratacion-publica/contratos/1/acta.pdf');
      expect(claves).not.toContain(null);
    });

    it('si la transacción falla, responde un mensaje corto y no limpia archivos', async () => {
      prisma.$transaction.mockRejectedValue(new Error('violates foreign key constraint "X" detalle interno'));
      const err = await service.eliminar(7, 1, 'Municipio de Quito', { userId: 5 }).catch((e) => e);
      expect(err).toBeInstanceOf(InternalServerErrorException);
      expect(String(err.message)).not.toMatch(/foreign key|constraint/i);
      expect(prisma.storedFile.deleteMany).not.toHaveBeenCalled();
    });
  });
});
