import {
  archivoSriEjemplo, claveEjemplo, facturaEjemplo, notaCreditoEjemplo, respuestaSoapEjemplo, respuestaSoapVacia, retencionEjemplo, RUC_CLIENTE, RUC_EMPRESA,
} from '../../../test/fixtures/lote-ejemplo';
import { descomponerClave, leerArchivoSri, leerNotaCreditoXml, leerRetencionXml, tipoDeXml } from './comprobantes-recibidos.util';
import { sugerirDesdeHistorial } from './gastos-historial.util';
import { ConsultaSriError, consultarComprobanteRecibido, urlConsulta, URL_CONSULTA_SRI, type HttpConsulta } from './sri/sri-consulta.util';
import { GastosLoteService } from './gastos-lote.service';
import type { PrismaService } from '../../prisma/prisma.service';
import type { GastosService } from './gastos.service';
import type { FacturacionFase3Service } from './facturacion-fase3.service';
import type { EmisoresService } from './emisores.service';
import { leerFacturaXml } from './gastos.util';

describe('Carga en lote: archivo del SRI', () => {
  const f1 = facturaEjemplo({ fecha: '2026-12-02', secuencial: 101 });
  const f2 = facturaEjemplo({ fecha: '2026-12-03', secuencial: 102, base: 50 });
  const ret = retencionEjemplo({ fecha: '2026-12-10', secuencial: 7, facturaNumero: '001-001-000000555', facturaFecha: '2026-11-20', baseRenta: 1000, pctRenta: 1 });

  it('lee las claves de un TXT con tabulaciones y encabezado', () => {
    const txt = archivoSriEjemplo([
      { clave: f1.clave, serie: '001-001-000000101', razon: 'EJEMPLO PROVEEDOR S.A.', fecha: '2026-12-02', total: f1.total },
      { clave: f2.clave, serie: '001-001-000000102', razon: 'EJEMPLO PROVEEDOR S.A.', fecha: '2026-12-03', total: f2.total },
      { clave: ret.clave, serie: ret.numero, razon: 'EJEMPLO CLIENTE S.A.', fecha: '2026-12-10', total: 10, tipo: 'Comprobante de Retención' },
    ]);
    const r = leerArchivoSri(txt);
    expect(r.claves.map((c) => c.clave)).toEqual([f1.clave, f2.clave, ret.clave]);
    expect(r.claves.map((c) => c.tipo)).toEqual(['01', '01', '07']);
    expect(r.claves[0]).toMatchObject({ fecha: '2026-12-02', rucEmisor: '0990000000001', numero: '001-001-000000101', razonSocial: 'EJEMPLO PROVEEDOR S.A.', total: f1.total });
    expect(r.repetidas).toBe(0);
    expect(r.invalidas).toHaveLength(0);
  });

  it('cuenta repetidas, ignora filas sin clave y marca las claves con verificador malo', () => {
    const mala = f1.clave.slice(0, 48) + ((Number(f1.clave[48]) + 1) % 10);
    const txt = `${f1.clave}\n${f1.clave}\n\nTOTAL\t3\nfila sin nada\n${mala}\n${f2.clave}`;
    const r = leerArchivoSri(txt);
    expect(r.claves.map((c) => c.clave)).toEqual([f1.clave, f2.clave]);
    expect(r.repetidas).toBe(1);
    expect(r.sinClave).toBe(2);
    expect(r.invalidas).toHaveLength(1);
  });

  it('descompone la clave', () => {
    expect(descomponerClave(f1.clave)).toEqual({ tipo: '01', fecha: '2026-12-02', rucEmisor: '0990000000001', numero: '001-001-000000101' });
  });
});

describe('Carga en lote: retenciones y notas de crédito', () => {
  it('lee una retención de renta e IVA y suma por factura', () => {
    const r = retencionEjemplo({ fecha: '2026-12-10', secuencial: 8, facturaNumero: '001-001-000000555', facturaFecha: '2026-11-20', baseRenta: 1000, pctRenta: 1, baseIva: 150, pctIva: 30 });
    const d = leerRetencionXml(r.xml);
    expect(d.numero).toBe('001-001-000000008');
    expect(d.agente.identificacion).toBe(RUC_CLIENTE);
    expect(d.sujeto.identificacion).toBe(RUC_EMPRESA);
    expect(d.docs).toHaveLength(1);
    expect(d.docs[0]).toMatchObject({ numeroFactura: '001-001-000000555', fechaFactura: '2026-11-20', renta: { base: 1000, valor: 10 }, iva: { base: 150, valor: 45 }, total: 55 });
    expect(tipoDeXml(r.xml)).toBe('07');
  });

  it('lee una nota de crédito de proveedor', () => {
    const n = notaCreditoEjemplo({ fecha: '2026-12-11', secuencial: 3, facturaNumero: '001-001-000000101' });
    const d = leerNotaCreditoXml(n.xml);
    expect(d).toMatchObject({ numero: '001-001-000000003', numeroFacturaModificada: '001-001-000000101', subtotal: 20, iva: 3, total: 23 });
    expect(tipoDeXml(n.xml)).toBe('04');
  });

  it('reconoce el XML envuelto en la respuesta de autorización', () => {
    const f = facturaEjemplo({ fecha: '2026-12-02', secuencial: 5 });
    const envuelto = `<autorizacion><estado>AUTORIZADO</estado><numeroAutorizacion>${f.clave}</numeroAutorizacion><comprobante><![CDATA[${f.xml}]]></comprobante></autorizacion>`;
    expect(tipoDeXml(envuelto)).toBe('01');
    expect(leerFacturaXml(envuelto).total ?? leerFacturaXml(envuelto).importeTotal).toBe(f.total);
  });
});

describe('Consulta de solo lectura al SRI', () => {
  const f = facturaEjemplo({ fecha: '2026-12-02', secuencial: 11 });
  const respuesta = (texto: string, status = 200): ReturnType<HttpConsulta> => Promise.resolve({ status, text: async () => texto });

  it('trae el comprobante autorizado y manda el sobre SOAP correcto', async () => {
    const http = jest.fn<ReturnType<HttpConsulta>, Parameters<HttpConsulta>>().mockImplementation(() => respuesta(respuestaSoapEjemplo(f.clave, f.xml)));
    const r = await consultarComprobanteRecibido(f.clave, { http, url: 'http://localhost:1/x' });
    expect(r?.estado).toBe('AUTORIZADO');
    expect(r?.xml).toContain('<factura');
    const [url, init] = http.mock.calls[0]!;
    expect(url).toBe('http://localhost:1/x');
    expect(init.body).toContain(`<claveAccesoComprobante>${f.clave}</claveAccesoComprobante>`);
    expect(init.body).toContain('autorizacionComprobante');
  });

  it('devuelve null si el SRI no tiene la clave', async () => {
    const http: HttpConsulta = () => respuesta(respuestaSoapVacia(f.clave));
    expect(await consultarComprobanteRecibido(f.clave, { http })).toBeNull();
  });

  it('reintenta ante un error del servidor y luego lo logra', async () => {
    const http = jest.fn<ReturnType<HttpConsulta>, Parameters<HttpConsulta>>()
      .mockImplementationOnce(() => respuesta('error', 503))
      .mockImplementationOnce(() => respuesta(respuestaSoapEjemplo(f.clave, f.xml)));
    const r = await consultarComprobanteRecibido(f.clave, { http, esperaMs: 1 });
    expect(r?.estado).toBe('AUTORIZADO');
    expect(http).toHaveBeenCalledTimes(2);
  });

  it('si siempre falla, avisa con un error corto y deja el detalle aparte', async () => {
    const http: HttpConsulta = () => Promise.reject(new Error('ECONNRESET'));
    await expect(consultarComprobanteRecibido(f.clave, { http, reintentos: 1, esperaMs: 1 })).rejects.toBeInstanceOf(ConsultaSriError);
    await expect(consultarComprobanteRecibido(f.clave, { http, reintentos: 0 })).rejects.toMatchObject({ detalle: expect.stringContaining('ECONNRESET') });
  });

  it('rechaza una clave que no tiene 49 dígitos sin llamar al SRI', async () => {
    const http = jest.fn();
    await expect(consultarComprobanteRecibido('123', { http })).rejects.toBeInstanceOf(ConsultaSriError);
    expect(http).not.toHaveBeenCalled();
  });

  it('solo acepta una dirección alterna si es de esta misma computadora', () => {
    expect(urlConsulta({ SRI_CONSULTA_URL: 'http://localhost:3999/soap' } as unknown as NodeJS.ProcessEnv)).toBe('http://localhost:3999/soap');
    expect(urlConsulta({ SRI_CONSULTA_URL: 'https://otro-sitio.com/soap' } as unknown as NodeJS.ProcessEnv)).toBe(URL_CONSULTA_SRI);
    expect(urlConsulta({} as NodeJS.ProcessEnv)).toBe(URL_CONSULTA_SRI);
    expect(URL_CONSULTA_SRI).toContain('cel.sri.gob.ec');
    expect(URL_CONSULTA_SRI).not.toMatch(/recepcion/i);
  });
});

describe('Sugerencia de categoría por historial', () => {
  const g = (categoria: string, centroCosto = '', sustento = '') => ({ categoria, centroCosto, sustento });

  it('con los últimos 5 iguales sugiere categoría, centro y sustento y dice por qué', () => {
    const s = sugerirDesdeHistorial(Array.from({ length: 5 }, () => g('MANTENIMIENTO', 'OPERACIONES', '01')), '');
    expect(s).toMatchObject({ categoria: 'MANTENIMIENTO', centroCosto: 'OPERACIONES', sustento: '01', n: 5, origen: 'HISTORIAL' });
    expect(s.motivo).toBe('Así se registraron sus últimos 5 gastos de este proveedor (categoría, centro de costo y sustento).');
  });

  it('con mayoría clara sugiere solo la categoría; el sustento solo si coincide en todos los de esa categoría', () => {
    const s = sugerirDesdeHistorial([g('A', '', '01'), g('A', '', '02'), g('A', '', '01'), g('B', '', '01'), g('A', '', '01')], '');
    expect(s.categoria).toBe('A');
    expect(s.sustento).toBe('');
    expect(s.motivo).toContain('Así se registraron 4 de sus últimos 5 gastos de este proveedor.');
    expect(s.motivo).toContain('El sustento no se sugiere porque no fue siempre el mismo');
  });

  it('con un solo gasto previo sugiere la categoría pero no el sustento', () => {
    const s = sugerirDesdeHistorial([g('A', 'X', '01')], '');
    expect(s).toMatchObject({ categoria: 'A', sustento: '', centroCosto: '', n: 1 });
    expect(s.motivo).toContain('gasto anterior');
  });

  it('sin mayoría usa la categoría habitual del proveedor; sin nada, no sugiere', () => {
    const dividido = [g('A'), g('B'), g('C'), g('D')];
    expect(sugerirDesdeHistorial(dividido, 'SERVICIOS_BASICOS')).toMatchObject({ categoria: 'SERVICIOS_BASICOS', origen: 'HABITUAL', motivo: 'Es la categoría habitual de este proveedor.' });
    expect(sugerirDesdeHistorial([], '')).toMatchObject({ categoria: '', motivo: '', origen: 'NINGUNA', n: 0 });
    expect(sugerirDesdeHistorial([], 'PASAJES').origen).toBe('HABITUAL');
  });

  it('solo mira los 5 más recientes', () => {
    const s = sugerirDesdeHistorial([...Array.from({ length: 5 }, () => g('A')), ...Array.from({ length: 20 }, () => g('B'))], '');
    expect(s.categoria).toBe('A');
    expect(s.n).toBe(5);
  });
});

describe('GastosLoteService (con la base simulada)', () => {
  function armar() {
    const queries: string[] = [];
    const prisma = {
      $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
        const sql = strings.join('?');
        queries.push(sql);
        if (/FROM "ContabEmisor"/.test(sql)) return [{ id: 1, nombre: 'EJEMPLO EMPRESA', ruc: RUC_EMPRESA }];
        return [];
      }),
    };
    const gastos = {
      vistaPreviaDatos: jest.fn(async (_c: number, datos: { numero: string; fechaEmision: string; importeTotal: number }) => ({
        avisos: [], duplicado: null, proveedorExistente: null, emisorSugeridoId: 1, formaPagoSugerida: 'CONTADO', fechaVencimientoSugerida: null,
        sugerencia: { categoria: '', centroCosto: '', sustento: '', motivo: '', n: 0 }, posiblesDuplicados: [],
        numero: datos.numero,
      })),
    };
    const servicio = new GastosLoteService(prisma as unknown as PrismaService, gastos as unknown as GastosService, {} as FacturacionFase3Service, {} as EmisoresService);
    return { servicio, prisma, gastos, queries };
  }

  it('analiza un lote: una factura buena, una clave que el SRI no tiene y una que falla; ninguna detiene a las demás', async () => {
    const { servicio } = armar();
    const buena = facturaEjemplo({ fecha: '2026-12-02', secuencial: 21 });
    const noExiste = claveEjemplo({ fecha: '2026-12-03', tipo: '01', ruc: '0990000000001', secuencial: 22 });
    const falla = claveEjemplo({ fecha: '2026-12-04', tipo: '01', ruc: '0990000000001', secuencial: 23 });
    servicio.consultar = async (clave) => {
      if (clave === buena.clave) return { estado: 'AUTORIZADO', numeroAutorizacion: clave, fechaAutorizacion: '', xml: buena.xml };
      if (clave === falla) throw new ConsultaSriError('x', 'HTTP 500');
      return null;
    };
    const filas = await servicio.analizarClaves(1, [buena.clave, noExiste, falla, 'abc'], 1);
    expect(filas.map((f) => f.estado)).toEqual(['NUEVO', 'ERROR', 'ERROR', 'ERROR']);
    expect(filas[0]).toMatchObject({ numero: buena.numero, total: buena.total, contraparteIdentificacion: '0990000000001', clave: buena.clave });
    expect(filas[0]!.factura).toMatchObject({ emisorId: 1, ajena: false, formaPago: 'CONTADO' });
    expect(filas[1]!.mensaje).toContain('Reintentar');
    expect(filas[1]!.mensaje).toBe(filas[2]!.mensaje); // un solo texto para «el SRI no respondió» y «no lo devolvió»
    expect(filas[2]!.mensaje).toContain('El SRI no respondió');
    expect(filas[2]!.mensaje).not.toContain('500');
    expect(filas[3]!.mensaje).toContain('49 dígitos');
  });

  it('una factura emitida a otro RUC no se crea como gasto: queda OTRO_RUC y anotada en «Por revisar»', async () => {
    const { servicio, gastos, prisma } = armar();
    const f = facturaEjemplo({ fecha: '2026-12-02', secuencial: 31, comprador: '0999999999001' });
    gastos.vistaPreviaDatos.mockResolvedValueOnce({
      avisos: [], duplicado: null, proveedorExistente: null, emisorSugeridoId: null as never,
      formaPagoSugerida: 'CONTADO', fechaVencimientoSugerida: null, sugerencia: { categoria: '', centroCosto: '', sustento: '', motivo: '', n: 0 }, posiblesDuplicados: [], numero: f.numero,
    });
    servicio.consultar = async () => ({ estado: 'AUTORIZADO', numeroAutorizacion: f.clave, fechaAutorizacion: '', xml: f.xml });
    const [fila] = await servicio.analizarClaves(1, [f.clave], 1, 9);
    expect(fila!.estado).toBe('OTRO_RUC');
    expect(fila!.mensaje).toContain('Emitida a otro RUC (0999999999001), no a esta empresa');
    expect(fila!.factura).toBeUndefined();
    const insertos = () => (prisma.$queryRaw.mock.calls as unknown[][]).filter((c) => (c[0] as string[]).join('?').includes('INSERT INTO "ContabComprobanteRecibido"')).length;
    // Previsualizar NO guarda nada: «Por revisar» solo se llena al confirmar la carga.
    expect(insertos()).toBe(0);
    expect(fila!.mensaje).toContain('quedará en «Por revisar»');
    prisma.$queryRaw.mockImplementationOnce(async () => [{ ruc: RUC_EMPRESA }]);
    prisma.$queryRaw.mockImplementationOnce(async () => [{ id: 5 }]);
    const [res] = await servicio.confirmar(1, 9, [{ clave: f.clave }]);
    expect(res!.estado).toBe('PENDIENTE');
    expect(res!.mensaje).toContain('Guardada en «Por revisar»');
    expect(insertos()).toBe(1);
  });

  it('una clave ya registrada muestra proveedor, número, fecha y total; las que fallan muestran el nombre del proveedor si ya existe', async () => {
    const { servicio, prisma } = armar();
    const conocida = claveEjemplo({ fecha: '2026-12-05', tipo: '01', ruc: '0990000000001', secuencial: 51 });
    const rota = claveEjemplo({ fecha: '2026-12-06', tipo: '01', ruc: '0990000000001', secuencial: 52 });
    const base = prisma.$queryRaw.getMockImplementation()!;
    prisma.$queryRaw.mockImplementation(async (strings: TemplateStringsArray, ...v: unknown[]) => {
      const sql = strings.join('?');
      if (/FROM "ContabGasto" g LEFT JOIN "ContabProveedor"/.test(sql)) return [{ c: conocida, id: 7, numero: '001-001-000000051', fecha: '2026-12-05', total: 115, ident: '0990000000001', nombre: 'EJEMPLO PROVEEDOR S.A.' }];
      if (/FROM "ContabProveedor" WHERE "companyId"/.test(sql)) return [{ identificacion: '0990000000001', razonSocial: 'EJEMPLO PROVEEDOR S.A.' }];
      return base(strings, ...v);
    });
    servicio.consultar = async () => { throw new ConsultaSriError('x', 'HTTP 500'); };
    const filas = await servicio.analizarClaves(1, [conocida, rota], 1);
    expect(filas[0]).toMatchObject({ estado: 'DUPLICADO', numero: '001-001-000000051', total: 115, contraparteNombre: 'EJEMPLO PROVEEDOR S.A.', gastoId: 7 });
    expect(filas[1]).toMatchObject({ estado: 'ERROR', contraparteNombre: 'EJEMPLO PROVEEDOR S.A.', numero: '001-001-000000052' });
  });

  it('rechaza más de 50 claves por vez', async () => {
    const { servicio } = armar();
    const claves = Array.from({ length: 51 }, (_, i) => claveEjemplo({ fecha: '2026-12-02', tipo: '01', ruc: '0990000000001', secuencial: i + 1 }));
    await expect(servicio.analizarClaves(1, claves)).rejects.toThrow(/hasta 50/);
  });

  it('subir varios XML: lee facturas, avisa de los que no son XML y no repite el mismo comprobante', async () => {
    const { servicio } = armar();
    const a = facturaEjemplo({ fecha: '2026-12-02', secuencial: 41 });
    const b = facturaEjemplo({ fecha: '2026-12-03', secuencial: 42 });
    const filas = await servicio.analizarArchivos(1, [
      { nombre: 'a.xml', buffer: Buffer.from(a.xml) },
      { nombre: 'b.xml', buffer: Buffer.from(b.xml) },
      { nombre: 'a-copia.xml', buffer: Buffer.from(a.xml) },
      { nombre: 'nota.txt', buffer: Buffer.from('hola') },
      { nombre: 'roto.xml', buffer: Buffer.from('<hola>') },
    ], 1);
    expect(filas.map((f) => f.estado)).toEqual(['NUEVO', 'NUEVO', 'DUPLICADO', 'ERROR', 'ERROR']);
    expect(filas[2]!.mensaje).toContain('repetido');
    expect(filas[0]!.archivo).toBe('a.xml');
  });

  it('confirmar sin categoría o sin sustento no guarda y lo dice (el sustento nunca se elige solo)', async () => {
    const { servicio } = armar();
    const f = facturaEjemplo({ fecha: '2026-12-02', secuencial: 51 });
    servicio.consultar = async () => ({ estado: 'AUTORIZADO', numeroAutorizacion: f.clave, fechaAutorizacion: '', xml: f.xml });
    const r1 = await servicio.confirmar(1, 9, [{ clave: f.clave, emisorId: 1, categoria: '', sustento: '01' }]);
    expect(r1[0]).toMatchObject({ estado: 'ERROR', mensaje: 'Falta elegir la categoría.' });
    const r2 = await servicio.confirmar(1, 9, [{ clave: f.clave, emisorId: 1, categoria: 'MANTENIMIENTO', sustento: '' }]);
    expect(r2[0]).toMatchObject({ estado: 'ERROR', mensaje: 'Falta elegir el sustento tributario.' });
  });

  it('un error al guardar una fila no detiene a las otras', async () => {
    const { servicio } = armar();
    const f = facturaEjemplo({ fecha: '2026-12-02', secuencial: 61 });
    servicio.consultar = async (c) => { if (c === f.clave) throw new Error('caída'); return null; };
    const rotas = claveEjemplo({ fecha: '2026-12-02', tipo: '01', ruc: '0990000000001', secuencial: 62 });
    const r = await servicio.confirmar(1, 9, [{ clave: f.clave }, { clave: rotas }, { clave: 'mala' }]);
    expect(r).toHaveLength(3);
    expect(r.every((x) => x.estado === 'ERROR')).toBe(true);
  });
});

describe('sugerencia por el nombre del proveedor nuevo', () => {
  const cats = { COMBUSTIBLE: 'Combustible y peajes', COMUNICACIONES: 'Telefonía e internet', OTROS: 'Otros' };
  it('solo sugiere cuando el nombre es inequívoco y lo explica', () => {
    const s = sugerirDesdeHistorial([], '', 'PRIMAX COMERCIAL DEL ECUADOR S.A.', cats);
    expect(s).toMatchObject({ categoria: 'COMBUSTIBLE', origen: 'NOMBRE', sustento: '' });
    expect(s.motivo).toContain('nombre del proveedor');
    expect(sugerirDesdeHistorial([], '', 'COMERCIAL JUAN PEREZ', cats).categoria).toBe('');
  });
  it('con un solo gasto previo dice por qué no sugiere el sustento', () => {
    const s = sugerirDesdeHistorial([{ categoria: 'COMBUSTIBLE', centroCosto: '', sustento: '01' }], '');
    expect(s.categoria).toBe('COMBUSTIBLE');
    expect(s.sustento).toBe('');
    expect(s.motivo).toContain('Con un solo gasto previo no se sugiere el sustento');
  });
});
