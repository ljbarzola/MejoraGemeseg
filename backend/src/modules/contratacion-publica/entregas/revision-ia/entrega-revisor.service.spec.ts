import { ForbiddenException } from '@nestjs/common';
import { EntregaRevisorService } from './entrega-revisor.service';

/**
 * El agente revisor con pedidos de otras áreas (2026-12-17): quien pidió ve la nota; quien entrega solo el estado; el
 * periodo solo se compara en pedidos mensuales de una entidad.
 */
describe('EntregaRevisorService: pedidos de cualquier área', () => {
  let prisma: any;
  let entregas: any;
  let lector: any;
  let service: EntregaRevisorService;
  let guardada: any;

  const LECTURA = {
    legible: true,
    tipoDocumento: 'Informe',
    seFirma: false,
    firmaOSello: 'NO_APLICA',
    fechaVencimiento: null,
    periodoDesde: '2027-01-01',
    periodoHasta: '2027-01-31',
    observaciones: null,
  };

  const doc = (over: Record<string, unknown> = {}, solicitud: Record<string, unknown> = {}) => ({
    id: 5,
    estado: 'ENTREGADO',
    origen: 'ARCHIVO',
    entregadoAt: new Date('2026-12-17T10:00:00Z'),
    pedidoPorId: 8,
    responsables: [{ userId: 4 }],
    solicitud: { anio: 2026, mes: 12, entidadId: null, areaPide: 'RRHH', ...solicitud },
    ...over,
  });

  beforeEach(() => {
    guardada = null;
    prisma = {
      cPEntregaDocumento: { findFirst: jest.fn() },
      cPEntregaRevisionIA: {
        findUnique: jest.fn().mockResolvedValue(null),
        upsert: jest.fn().mockImplementation(async (a: any) => {
          guardada = { entregaId: 5, updatedAt: new Date(), ...a.create };
          return guardada;
        }),
      },
    };
    entregas = {
      obtenerArchivo: jest.fn().mockResolvedValue({ buffer: Buffer.from('x'), mimeType: 'application/pdf' }),
      cicloDeSolicitud: jest.fn().mockResolvedValue({ esCiclo: false, desde: null, hasta: null }),
    };
    lector = { estaConfigurado: () => true, leer: jest.fn().mockResolvedValue({ lectura: LECTURA, modelo: 'm', duracionMs: 1 }) };
    const agentRuns = { obtenerTrabajador: jest.fn().mockResolvedValue(null), registrar: jest.fn() };
    service = new EntregaRevisorService(prisma, entregas, lector, agentRuns as any);
  });

  const quienPidio = { userId: 8, companyId: 1, puedeEscribir: false };
  const quienEntrega = { userId: 4, companyId: 1, puedeEscribir: false };
  const personalCP = { userId: 1, companyId: 1, puedeEscribir: true };

  it('quien pidió el documento ve la nota; quien entrega solo recibe el estado', async () => {
    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(doc());
    const paraQuienPidio = await service.revisar(5, quienPidio);
    expect(paraQuienPidio.revision).not.toBeNull();
    prisma.cPEntregaRevisionIA.findUnique.mockResolvedValue(guardada);
    const paraQuienEntrega = await service.revisar(5, quienEntrega);
    expect(paraQuienEntrega.revision).toBeNull();
    expect(paraQuienEntrega.estado).toBe(paraQuienPidio.estado);
  });

  it('obtener: lo ve quien pidió; el personal de CP no ve la nota de un pedido de otra área', async () => {
    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(doc());
    prisma.cPEntregaRevisionIA.findUnique.mockResolvedValue({
      entregaId: 5, estado: 'PARECE_CORRECTO', entregadoAt: new Date('2026-12-17T10:00:00Z'),
      tipoDocumento: 'Informe', resumen: 'ok', motivos: [], mensajeRechazo: null, mensaje: null,
    });
    await expect(service.obtener(5, quienPidio)).resolves.not.toBeNull();
    await expect(service.obtener(5, personalCP)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.obtener(5, quienEntrega)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('en un documento general o de otra área NO compara el periodo con el mes de la fecha límite', async () => {
    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(doc()); // otra área, periodo de enero y pedido de diciembre
    const r = await service.revisar(5, quienPidio);
    expect(r.estado).toBe('PARECE_CORRECTO');
    expect(entregas.cicloDeSolicitud).not.toHaveBeenCalled();

    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(doc({ pedidoPorId: 1 }, { areaPide: null })); // general de CP
    prisma.cPEntregaRevisionIA.findUnique.mockResolvedValue(null);
    expect((await service.revisar(5, personalCP)).estado).toBe('PARECE_CORRECTO');
    expect(entregas.cicloDeSolicitud).not.toHaveBeenCalled();
  });

  it('en un pedido mensual de una entidad SÍ compara el periodo', async () => {
    prisma.cPEntregaDocumento.findFirst.mockResolvedValue(doc({ pedidoPorId: 1 }, { areaPide: null, entidadId: 7 }));
    const r = await service.revisar(5, personalCP);
    expect(r.estado).toBe('REVISAR');
    expect(entregas.cicloDeSolicitud).toHaveBeenCalled();
  });
});
