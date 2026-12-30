import pdfParse from 'pdf-parse';
import { PdfService } from './pdf.service';
import { CustodiasEnvioService } from './custodias-envio.service';
import { identificacionDelCliente, lineaIdentificacion } from './custodias-cliente-id.util';
import { generarPdfTrazabilidad, type DatosTrazabilidad } from './custodias-trazabilidad.pdf';
import { PrismaService } from '../../prisma/prisma.service';

const prismaCon = (cliente: unknown, porNombre: unknown[] = []) =>
  ({ salesClient: { findFirst: jest.fn().mockResolvedValue(cliente), findMany: jest.fn().mockResolvedValue(porNombre) } }) as unknown as PrismaService;

const viaje = {
  numeroGuia: 'GEM-0001',
  tipoCustodia: 'VIP',
  estado: 'LLEGO',
  cliente: 'EJEMPLO Cliente',
  choferName: 'EJEMPLO Chofer',
  createdAt: new Date('2026-12-01T12:00:00Z'),
  fechaHoraSalida: new Date('2026-12-01T13:00:00Z'),
};

const texto = async (pdf: Buffer) => (await pdfParse(pdf)).text;

describe('RUC del cliente en los PDF de Custodias', () => {
  it('distingue RUC, cédula y sin identificación', () => {
    expect(lineaIdentificacion('0992345678001')).toBe('RUC: 0992345678001');
    expect(lineaIdentificacion('0912345678')).toBe('Cédula: 0912345678');
    expect(lineaIdentificacion('AB123', 'PASAPORTE')).toBe('Identificación: AB123');
    expect(lineaIdentificacion('  ')).toBe('RUC: no registrado');
  });

  it('toma la identificación del cliente de la misma empresa', async () => {
    const prisma = prismaCon({ ruc: '0992345678001', tipoIdentificacion: 'RUC' });
    await expect(identificacionDelCliente(prisma, 7, { clienteId: 3 })).resolves.toBe('RUC: 0992345678001');
    expect((prisma.salesClient.findFirst as jest.Mock).mock.calls[0][0].where).toEqual({ id: 3, companyId: 7 });
  });

  it('viaje antiguo sin cliente enlazado: por nombre solo si no hay duda', async () => {
    const unico = prismaCon(null, [{ ruc: '0992345678001', tipoIdentificacion: null }]);
    await expect(identificacionDelCliente(unico, 1, { cliente: 'EJEMPLO Cliente' })).resolves.toBe('RUC: 0992345678001');
    const dos = prismaCon(null, [{ ruc: '0992345678001' }, { ruc: '0912345678' }]);
    await expect(identificacionDelCliente(dos, 1, { cliente: 'EJEMPLO Cliente' })).resolves.toBe('RUC: no registrado');
  });

  it('la guía que se descarga, se envía y ve el portal lleva el RUC', async () => {
    const contextoPdf = { campos: [], ruta: null, firmaMomento: 'LLEGADA', clienteIdentificacion: 'RUC: 0992345678001' };
    const envio = Object.assign(Object.create(CustodiasEnvioService.prototype), {
      custodias: { findOne: jest.fn().mockResolvedValue(viaje) },
      guias: { contextoPdf: jest.fn().mockResolvedValue(contextoPdf) },
      campoOficina: { datosParaPdf: jest.fn().mockResolvedValue(null) },
      pdf: new PdfService(),
      logger: { warn: jest.fn() },
    }) as CustodiasEnvioService;
    const { buffer } = await envio.pdfDeViaje(1, 1);
    const t = await texto(buffer);
    expect(t).toContain('EJEMPLO Cliente');
    expect(t).toContain('RUC: 0992345678001');
  });

  it('el reporte de trazabilidad lleva el RUC', async () => {
    const datos: DatosTrazabilidad = {
      empresa: { nombre: 'EJEMPLO', logo: null, colorPrimario: '', colorAcento: '' },
      control: null,
      codigoDocumento: null,
      generadoEn: new Date(),
      viaje: {
        numeroGuia: 'GEM-0001', cliente: 'EJEMPLO Cliente', clienteIdentificacion: 'Cédula: 0912345678', numeroPedido: '',
        estado: 'LLEGO', creadoEn: new Date(), salidaEn: null, llegadaEn: null, iniciadoPor: '', finalizadoPor: '',
        patrulla: '', aCargo: '', placa: '', custodios: [],
      },
      duracionMs: 0,
      enCurso: false,
      marcacionesCumplidas: 0,
      marcacionesEsperadas: null,
      incluirNoRealizadas: false,
      filas: [],
      fotos: [],
      totalFotos: 0,
      mapa: { puntos: [] },
    };
    expect(await texto(await generarPdfTrazabilidad(datos))).toContain('Cédula: 0912345678');
  });
});
