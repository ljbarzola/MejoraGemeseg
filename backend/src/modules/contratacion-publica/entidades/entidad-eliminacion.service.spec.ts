import { InternalServerErrorException, NotFoundException } from '@nestjs/common';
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
      // ¿Existe la tabla de Documentos? Sí: sus documentos de la entidad se desenlazan (no se borran).
      $queryRaw: jest.fn().mockResolvedValue([{ existe: true }]),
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
    });

    it('con armas o equipo entregados en los puestos solo informa: no bloquea', async () => {
      inventario.entregadoEnPuestos.mockResolvedValue({
        armas: [{ serie: 'S-1', clase: 'PISTOLA', puestoId: 21 }],
        equipo: [{ articulo: 'Chaleco', variante: 'M', cantidad: 3, puestoId: 22 }],
      });
      const i = await service.impacto(7, 1);
      expect(i.inventario).toEqual({ armas: 1, equipo: 3 });
      expect(i).not.toHaveProperty('bloqueo');
    });

    it('una entidad de otra empresa o inexistente es 404', async () => {
      prisma.cPEntidadPublica.findFirst.mockResolvedValue(null);
      await expect(service.impacto(99, 1)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('eliminar', () => {
    it('con armas o equipo entregados borra igual y los deja sin puesto (no se pierde inventario)', async () => {
      inventario.entregadoEnPuestos.mockResolvedValue({ armas: [{ serie: 'S-1', clase: 'PISTOLA', puestoId: 21 }], equipo: [] });
      const r = await service.eliminar(7, 1, { userId: 5 });
      expect(r.ok).toBe(true);
      const desv = ejecutados.filter((x) => x.includes('UPDATE "InvArma"') || x.includes('UPDATE "InvMovimiento"'));
      expect(desv).toHaveLength(2);
      desv.forEach((x) => {
        expect(x).toContain('"puestoId" = NULL');
        expect(x).toContain('COALESCE');
      });
      expect(ejecutados.some((x) => /DELETE FROM "(InvArma|InvMovimiento|InvArticulo)"/.test(x))).toBe(false);
      // Las desvinculaciones van ANTES de borrar los puestos.
      const iDesv = ejecutados.findIndex((x) => x.includes('UPDATE "InvArma"'));
      expect(iDesv).toBeLessThan(ejecutados.findIndex((x) => x === 'DELETE CPPuestoServicio'));
    });

    it('borra todo en UNA transacción, hijo → padre, sin tocar a los guardias', async () => {
      const r = await service.eliminar(7, 1, { userId: 5, email: 'a@b.c' });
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
      // Inventario: armas, movimientos, artículos e historiales nunca se borran. La única excepción son las filas SIN arma de la
      // dotación de estos contratos (lo que exigía el contrato), y solo después de soltar las que tenían arma.
      const borradosInv = ejecutados.filter((s) => /DELETE FROM "Inv/.test(s));
      expect(borradosInv).toHaveLength(1);
      expect(borradosInv[0]).toContain('DELETE FROM "InvDotacion" WHERE');
      expect(borradosInv[0]).toContain('"contratoId" = ANY');
      expect(borradosInv[0]).toContain('"armaId" IS NULL');
      const iSuelta = ejecutados.findIndex((s) => s.includes('UPDATE "InvDotacion" SET "armaId" = NULL'));
      expect(iSuelta).toBeGreaterThanOrEqual(0);
      expect(iSuelta).toBeLessThan(ejecutados.indexOf(borradosInv[0]));
    });

    it('limpia en StoredFile los archivos de lo borrado (adjuntos, hojas de bitácora, fotos), no en Drive', async () => {
      await service.eliminar(7, 1, { userId: 5 });
      const claves: string[] = prisma.storedFile.deleteMany.mock.calls[0][0].where.key.in;
      expect(claves).toContain('bitacoras/hoja-1.jpg');
      expect(claves).toContain('contratacion-publica/contratos/1/acta.pdf');
      expect(claves).not.toContain(null);
    });

    it('si la transacción falla, responde un mensaje corto y no limpia archivos', async () => {
      prisma.$transaction.mockRejectedValue(new Error('violates foreign key constraint "X" detalle interno'));
      const err = await service.eliminar(7, 1, { userId: 5 }).catch((e) => e);
      expect(err).toBeInstanceOf(InternalServerErrorException);
      expect(String(err.message)).not.toMatch(/foreign key|constraint/i);
      expect(prisma.storedFile.deleteMany).not.toHaveBeenCalled();
    });
  });
});
