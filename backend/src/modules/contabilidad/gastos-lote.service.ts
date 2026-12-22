import { BadRequestException, ConflictException, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { diaEcuador } from '../../common/utils/viaje-fechas.util';
import { r2 } from '../ventas/cotizador-precios.util';
import { EmisoresService } from './emisores.service';
import { FacturacionFase3Service } from './facturacion-fase3.service';
import { GastosService } from './gastos.service';
import { leerFacturaXml, type FacturaXml } from './gastos.util';
import {
  MAX_FILAS_ARCHIVO, MAX_POR_LOTE, TIPOS_RECIBIDOS, descomponerClave, desenvolverComprobante, leerArchivoSri, leerNotaCreditoXml, leerRetencionXml, tipoDeXml,
  type RetencionXml, type NotaCreditoXml,
} from './comprobantes-recibidos.util';
import { ConsultaSriError, consultarComprobanteRecibido, type ComprobanteAutorizado } from './sri/sri-consulta.util';

export type EstadoFila = 'NUEVO' | 'DUPLICADO' | 'ERROR' | 'RETENCION' | 'NOTA_CREDITO' | 'IGNORADO' | 'OTRO_RUC';

export interface FilaLote {
  clave: string;
  /** Nombre del archivo XML, si vino de «subir varios XML». */
  archivo?: string;
  estado: EstadoFila;
  tipo: string;
  tipoNombre: string;
  /** Qué pasó o qué hay que revisar (frase corta para mostrar). */
  mensaje: string;
  numero: string;
  fechaEmision: string;
  contraparteIdentificacion: string;
  contraparteNombre: string;
  total: number;
  avisos: string[];
  gastoId?: number;
  /** Solo facturas nuevas. */
  factura?: {
    subtotales: FacturaXml['subtotales'];
    iva: number;
    descripcion: string;
    proveedorExistente: { id: number; razonSocial: string } | null;
    proveedor: FacturaXml['proveedor'];
    formaPago: 'CONTADO' | 'CREDITO';
    fechaVencimiento: string | null;
    sugerencia: { categoria: string; centroCosto: string; sustento: string; motivo: string; n: number };
    posiblesDuplicados: { id: number; numero: string; fechaEmision: string; total: number }[];
    emisorId: number | null;
    emisorNombre: string;
    /** Sin uso desde 2026-12-22: una factura a otro RUC ya no llega como NUEVO (estado OTRO_RUC). */
    ajena: boolean;
  };
  retencion?: {
    agente: RetencionXml['agente'];
    facturas: { numero: string; renta: number; iva: number }[];
    totalRenta: number;
    totalIva: number;
    coincidencia: { id: number; numero: string; clienteNombre: string; total: number } | null;
  };
  notaCredito?: { numeroFacturaModificada: string; motivo: string; subtotal: number; iva: number; gastoRelacionado: { id: number } | null };
}

export interface DecisionFila {
  clave: string;
  categoria?: string;
  sustento?: string;
  centroCosto?: string;
  emisorId?: number;
  formaPago?: string;
  descripcion?: string;
}

export interface ResultadoFila {
  clave: string;
  numero: string;
  estado: 'GUARDADO' | 'DUPLICADO' | 'ERROR' | 'ASOCIADA' | 'PENDIENTE';
  mensaje: string;
  gastoId?: number;
}

type Contexto = { empresas: { id: number; nombre: string; ruc: string }[]; elegida: { id: number; nombre: string; ruc: string } | null };

const VIDA_CACHE_MS = 60 * 60 * 1000;
const MAX_CACHE = 600;
const CONCURRENCIA = 4;
/** Un solo texto para «el SRI no respondió» y «el SRI no devolvió el comprobante»: en los dos casos se reintenta más tarde. */
/** Texto con el que se anota en «Por revisar» una factura emitida a otro RUC (también sirve para reconocerla al volver a cargarla). */
const PREFIJO_OTRO_RUC = 'Emitida a otro RUC';
const MSG_SRI = 'El SRI no respondió o todavía no autoriza este comprobante. Usa «Reintentar» en unos minutos.';

async function conLimite<T, R>(items: T[], limite: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let siguiente = 0;
  const trabajadores = Array.from({ length: Math.min(limite, items.length) }, async () => {
    while (siguiente < items.length) {
      const i = siguiente++;
      out[i] = await fn(items[i] as T, i);
    }
  });
  await Promise.all(trabajadores);
  return out;
}

/**
 * Carga en lote de comprobantes recibidos (2026-12-22): el archivo del SRI («Comprobantes electrónicos recibidos») o varios XML.
 * Dos pasos: ANALIZAR (trae y lee cada comprobante, no guarda nada) y CONFIRMAR (guarda lo que la persona dejó marcado).
 * Un comprobante con problema no detiene a los demás. Todo por companyId; los montos salen siempre del XML, nunca de la pantalla.
 */
@Injectable()
export class GastosLoteService {
  private readonly logger = new Logger(GastosLoteService.name);
  /** XML ya traídos en el análisis, para no volver a pedirlos al SRI al confirmar. Clave: empresa + clave de acceso. */
  private readonly cache = new Map<string, { xml: string; autorizacion: string; vence: number }>();
  /** Consulta al SRI (solo lectura): se puede cambiar en las pruebas. */
  consultar: (clave: string) => Promise<ComprobanteAutorizado | null> = (clave) => consultarComprobanteRecibido(clave);

  constructor(
    private readonly prisma: PrismaService,
    private readonly gastos: GastosService,
    private readonly retenciones: FacturacionFase3Service,
    private readonly emisores: EmisoresService,
  ) {}

  // ───────────── Cache ─────────────

  private guardarCache(companyId: number, clave: string, xml: string, autorizacion: string) {
    const ahora = Date.now();
    for (const [k, v] of this.cache) if (v.vence < ahora) this.cache.delete(k);
    while (this.cache.size >= MAX_CACHE) {
      const primera = this.cache.keys().next().value;
      if (primera === undefined) break;
      this.cache.delete(primera);
    }
    this.cache.set(`${companyId}:${clave}`, { xml, autorizacion, vence: ahora + VIDA_CACHE_MS });
  }

  private async obtenerXml(companyId: number, clave: string): Promise<{ xml: string; autorizacion: string } | null> {
    const hit = this.cache.get(`${companyId}:${clave}`);
    if (hit && hit.vence > Date.now()) return hit;
    const r = await this.consultar(clave);
    if (!r || !r.xml) return null;
    this.guardarCache(companyId, clave, r.xml, r.numeroAutorizacion || clave);
    return { xml: r.xml, autorizacion: r.numeroAutorizacion || clave };
  }

  // ───────────── Paso 0: leer el archivo del SRI ─────────────

  async leerArchivo(companyId: number, buffer?: Buffer) {
    if (!buffer?.length) throw new BadRequestException('Elige el archivo de texto que descargaste del SRI.');
    if (buffer.length > 8 * 1024 * 1024) throw new BadRequestException('El archivo pesa más de 8 MB: divídelo por meses.');
    const leido = leerArchivoSri(buffer.toString('utf8'));
    if (leido.claves.length > MAX_FILAS_ARCHIVO) {
      throw new BadRequestException(`El archivo trae ${leido.claves.length} comprobantes: carga hasta ${MAX_FILAS_ARCHIVO} por vez (por ejemplo, un mes o un trimestre).`);
    }
    if (!leido.claves.length) {
      throw new BadRequestException('No se encontró ninguna clave de acceso en el archivo. Usa el de «Comprobantes electrónicos recibidos» del portal del SRI (formato texto).');
    }
    const claves = leido.claves.map((c) => c.clave);
    const conocidas = await this.clavesConocidas(companyId, claves);
    const porTipo: Record<string, number> = {};
    for (const c of leido.claves) porTipo[c.tipo] = (porTipo[c.tipo] ?? 0) + 1;
    const cargables = leido.claves.filter((c) => ['01', '04', '07'].includes(c.tipo)).length;
    return {
      total: leido.claves.length,
      porTipo,
      cargables,
      ignorados: leido.claves.length - cargables,
      repetidas: leido.repetidas,
      invalidas: leido.invalidas.slice(0, 20),
      cantidadInvalidas: leido.invalidas.length,
      sinClave: leido.sinClave,
      yaRegistradas: claves.filter((c) => conocidas.has(c)).length,
      claves: leido.claves,
      tamanoLote: MAX_POR_LOTE,
    };
  }

  /** Claves que ya están guardadas: como gasto (la autorización de un comprobante electrónico es su clave) o como retención/nota recibida. */
  /** Claves que ya están en el sistema (como gasto o en «Por revisar»), con lo que se sabe de cada una para mostrarlas en la lista. */
  private async clavesConocidas(companyId: number, claves: string[]): Promise<Map<string, Partial<FilaLote>>> {
    const mapa = new Map<string, Partial<FilaLote>>();
    if (!claves.length) return mapa;
    const a = await this.prisma.$queryRaw<{ c: string; id: number; numero: string; fecha: string; total: number; ident: string; nombre: string }[]>`
      SELECT g."autorizacion" AS "c", g."id", g."numero", g."fechaEmision"::text AS "fecha", g."total"::float8 AS "total", COALESCE(p."identificacion", '') AS "ident", COALESCE(p."razonSocial", '') AS "nombre"
      FROM "ContabGasto" g LEFT JOIN "ContabProveedor" p ON p."id" = g."proveedorId"
      WHERE g."companyId" = ${companyId} AND g."estado" <> 'ANULADO' AND g."autorizacion" = ANY(${claves}::text[])`;
    for (const x of a) mapa.set(x.c, { gastoId: x.id, numero: x.numero, fechaEmision: x.fecha, total: x.total, contraparteIdentificacion: x.ident, contraparteNombre: x.nombre });
    const b = await this.prisma.$queryRaw<{ c: string; numero: string; fecha: string | null; total: number; ident: string; nombre: string; motivo: string | null }[]>`
      SELECT "claveAcceso" AS "c", "numero", "fechaEmision"::text AS "fecha", "total"::float8 AS "total", "contraparteIdentificacion" AS "ident", "contraparteNombre" AS "nombre", "motivo"
      FROM "ContabComprobanteRecibido" WHERE "companyId" = ${companyId} AND "claveAcceso" = ANY(${claves}::text[])`;
    for (const x of b) if (!mapa.has(x.c)) mapa.set(x.c, { numero: x.numero, fechaEmision: x.fecha ?? '', total: x.total, contraparteIdentificacion: x.ident, contraparteNombre: x.nombre, mensaje: x.motivo && x.motivo.startsWith(PREFIJO_OTRO_RUC) ? `${x.motivo}. Ya está en «Por revisar».` : 'Ya se cargó antes: búscala en «Por revisar».' });
    return mapa;
  }

  /** Nombre del proveedor (si ya existe) para las filas que solo traen el RUC de la clave. */
  private async completarNombres(companyId: number, filas: FilaLote[]): Promise<FilaLote[]> {
    const rucs = [...new Set(filas.filter((f) => !f.contraparteNombre && f.contraparteIdentificacion).map((f) => f.contraparteIdentificacion))];
    if (!rucs.length) return filas;
    const provs = await this.prisma.$queryRaw<{ identificacion: string; razonSocial: string }[]>`
      SELECT "identificacion", "razonSocial" FROM "ContabProveedor" WHERE "companyId" = ${companyId} AND "identificacion" = ANY(${rucs}::text[])`;
    const nombre = new Map(provs.map((p) => [p.identificacion, p.razonSocial]));
    return filas.map((f) => (!f.contraparteNombre && nombre.has(f.contraparteIdentificacion) ? { ...f, contraparteNombre: nombre.get(f.contraparteIdentificacion) ?? '' } : f));
  }

  // ───────────── Paso 1: analizar ─────────────

  async analizarClaves(companyId: number, claves: string[], emisorId?: number, userId?: number): Promise<FilaLote[]> {
    const lista = [...new Set((claves ?? []).map((c) => String(c ?? '').trim()))].filter(Boolean);
    if (!lista.length) throw new BadRequestException('No hay comprobantes para analizar.');
    if (lista.length > MAX_POR_LOTE) throw new BadRequestException(`Se analizan hasta ${MAX_POR_LOTE} comprobantes por vez.`);
    const ctx = await this.contexto(companyId, emisorId);
    const conocidas = await this.clavesConocidas(companyId, lista.filter((c) => /^\d{49}$/.test(c)));
    const filas = await conLimite(lista, CONCURRENCIA, async (clave): Promise<FilaLote> => {
      const base = this.filaBase(clave);
      try {
        if (!/^\d{49}$/.test(clave)) return { ...base, estado: 'ERROR', mensaje: 'La clave de acceso debe tener 49 dígitos.' };
        const sabida = conocidas.get(clave);
        if (sabida) return { ...base, ...sabida, estado: 'DUPLICADO', mensaje: sabida.mensaje ?? 'Ya está registrada en el sistema.' };
        let r: ComprobanteAutorizado | null;
        try {
          r = await this.consultar(clave);
        } catch (err) {
          if (err instanceof ConsultaSriError) this.logger.warn(`Consulta al SRI fallida (${clave.slice(0, 10)}…): ${err.detalle}`);
          else this.logger.warn(`Consulta al SRI fallida: ${(err as Error).message}`);
          return { ...base, estado: 'ERROR', mensaje: MSG_SRI };
        }
        if (!r || !r.xml) return { ...base, estado: 'ERROR', mensaje: MSG_SRI };
        if (r.estado && r.estado !== 'AUTORIZADO') return { ...base, estado: 'ERROR', mensaje: `El SRI lo tiene como «${r.estado.toLowerCase().replace(/_/g, ' ')}»: no se carga.` };
        return await this.analizarXml(companyId, { xml: r.xml, claveEsperada: clave, autorizacion: r.numeroAutorizacion || clave }, ctx, userId);
      } catch (err) {
        this.logger.error(`No se pudo analizar el comprobante ${clave.slice(0, 10)}…: ${(err as Error).message}`);
        return { ...base, estado: 'ERROR', mensaje: 'No se pudo leer este comprobante.' };
      }
    });
    return this.completarNombres(companyId, filas);
  }

  async analizarArchivos(companyId: number, archivos: { nombre: string; buffer: Buffer }[], emisorId?: number, userId?: number): Promise<FilaLote[]> {
    if (!archivos?.length) throw new BadRequestException('Elige al menos un archivo XML.');
    if (archivos.length > MAX_POR_LOTE) throw new BadRequestException(`Se cargan hasta ${MAX_POR_LOTE} archivos por vez.`);
    const ctx = await this.contexto(companyId, emisorId);
    const filas = await conLimite(archivos, CONCURRENCIA, async (a): Promise<FilaLote> => {
      const base = { ...this.filaBase(''), archivo: a.nombre };
      try {
        if (!/\.xml$/i.test(a.nombre)) return { ...base, estado: 'ERROR', mensaje: 'No es un archivo .xml.' };
        if (!a.buffer?.length) return { ...base, estado: 'ERROR', mensaje: 'El archivo está vacío.' };
        if (a.buffer.length > 2 * 1024 * 1024) return { ...base, estado: 'ERROR', mensaje: 'Pesa más de 2 MB: no parece un comprobante.' };
        const f = await this.analizarXml(companyId, { xml: a.buffer.toString('utf8') }, ctx, userId);
        return { ...f, archivo: a.nombre };
      } catch (err) {
        this.logger.error(`No se pudo analizar el archivo ${a.nombre}: ${(err as Error).message}`);
        return { ...base, estado: 'ERROR', mensaje: 'No se pudo leer este archivo.' };
      }
    });
    // Dos archivos con el mismo comprobante: se carga uno solo.
    const vistas = new Set<string>();
    return filas.map((f) => {
      if (!f.clave || f.estado === 'ERROR') return f;
      if (vistas.has(f.clave)) return { ...f, estado: 'DUPLICADO' as const, mensaje: 'Está repetido en los archivos elegidos.' };
      vistas.add(f.clave);
      return f;
    });
  }

  private filaBase(clave: string): FilaLote {
    // Lo que dice la propia clave (tipo, fecha, RUC de quien emitió y número) sirve para identificar una fila aunque no se pueda traer su XML.
    const d = /^\d{49}$/.test(clave) ? descomponerClave(clave) : null;
    const tipo = d?.tipo ?? '';
    return {
      clave, estado: 'ERROR', tipo, tipoNombre: TIPOS_RECIBIDOS[tipo] ?? '', mensaje: '', numero: d?.numero ?? '', fechaEmision: d?.fecha ?? '',
      contraparteIdentificacion: d?.rucEmisor ?? '', contraparteNombre: '', total: 0, avisos: [],
    };
  }

  private async contexto(companyId: number, emisorId?: number): Promise<Contexto> {
    const empresas = await this.prisma.$queryRaw<{ id: number; nombre: string; ruc: string }[]>`
      SELECT "id", "nombre", "ruc" FROM "ContabEmisor" WHERE "companyId" = ${companyId} AND "activo" = TRUE ORDER BY "esPrincipal" DESC, "id"`;
    const elegida = emisorId ? empresas.find((e) => e.id === Number(emisorId)) ?? null : null;
    return { empresas, elegida };
  }

  private async analizarXml(companyId: number, entrada: { xml: string; claveEsperada?: string; autorizacion?: string }, ctx: Contexto, userId?: number): Promise<FilaLote> {
    const tipo = tipoDeXml(entrada.xml);
    const { xml: interno, autorizacion: autWrapper } = desenvolverComprobante(entrada.xml);
    const sinTipo: FilaLote = { ...this.filaBase(entrada.claveEsperada ?? ''), tipo, tipoNombre: TIPOS_RECIBIDOS[tipo] ?? '' };
    if (!tipo) return { ...sinTipo, estado: 'ERROR', mensaje: 'No parece un comprobante electrónico del SRI.' };
    if (!['01', '04', '07'].includes(tipo)) {
      return { ...sinTipo, estado: 'IGNORADO', mensaje: `${TIPOS_RECIBIDOS[tipo] ?? 'Este comprobante'}: se omite, no es un gasto.` };
    }
    const aut = entrada.autorizacion || autWrapper;
    if (tipo === '01') return this.analizarFactura(companyId, entrada, interno, aut, sinTipo, ctx, userId);
    if (tipo === '07') return this.analizarRetencion(companyId, entrada, interno, aut, sinTipo, ctx);
    return this.analizarNota(companyId, entrada, interno, aut, sinTipo);
  }

  private revisarClave(entrada: { claveEsperada?: string }, clave: string): string {
    if (!/^\d{49}$/.test(clave)) return 'El comprobante no trae su clave de acceso.';
    if (entrada.claveEsperada && entrada.claveEsperada !== clave) return 'El comprobante que devolvió el SRI no corresponde a la clave pedida.';
    return '';
  }

  private async analizarFactura(
    companyId: number, entrada: { xml: string; claveEsperada?: string }, interno: string, aut: string, base: FilaLote, ctx: Contexto, userId?: number,
  ): Promise<FilaLote> {
    let datos: FacturaXml;
    try { datos = leerFacturaXml(interno); } catch (err) { return { ...base, estado: 'ERROR', mensaje: (err as Error).message }; }
    const clave = datos.claveAcceso;
    const malaClave = this.revisarClave(entrada, clave);
    if (malaClave) return { ...base, estado: 'ERROR', mensaje: malaClave };
    this.guardarCache(companyId, clave, interno, datos.autorizacion || aut || clave);
    const fila: FilaLote = {
      ...base, clave, numero: datos.numero, fechaEmision: datos.fechaEmision, contraparteIdentificacion: datos.proveedor.identificacion,
      contraparteNombre: datos.proveedor.razonSocial, total: datos.importeTotal, avisos: [],
    };
    const vista = await this.gastos.vistaPreviaDatos(companyId, datos, ctx.elegida?.id);
    if (vista.duplicado) {
      return { ...fila, estado: 'DUPLICADO', mensaje: 'Ya está registrada como gasto.', gastoId: vista.duplicado.id };
    }
    // Empresa: la del RUC del comprador; si no hay coincidencia, se usa la elegida arriba y la factura llega SIN marcar.
    const delComprador = vista.emisorSugeridoId ? ctx.empresas.find((e) => e.id === vista.emisorSugeridoId) ?? null : null;
    const empresa = delComprador ?? ctx.elegida;
    const ajena = !!datos.compradorIdentificacion && ctx.empresas.some((e) => e.ruc) && !delComprador;
    if (ajena) {
      // Emitida a otro RUC: no se crea el gasto. Nada se guarda aquí: al confirmar la carga queda en «Por revisar» con este motivo.
      const motivo = `${PREFIJO_OTRO_RUC} (${datos.compradorIdentificacion}), no a esta empresa`;
      return { ...fila, estado: 'OTRO_RUC', mensaje: `${motivo}. Al guardar la carga quedará en «Por revisar».` };
    }
    return {
      ...fila, estado: 'NUEVO', mensaje: '', avisos: [...vista.avisos],
      factura: {
        subtotales: datos.subtotales, iva: datos.iva, descripcion: datos.descripcion, proveedorExistente: vista.proveedorExistente, proveedor: datos.proveedor,
        formaPago: vista.formaPagoSugerida as 'CONTADO' | 'CREDITO', fechaVencimiento: vista.fechaVencimientoSugerida,
        sugerencia: vista.sugerencia, posiblesDuplicados: vista.posiblesDuplicados,
        emisorId: empresa?.id ?? null, emisorNombre: empresa?.nombre ?? '', ajena: false,
      },
    };
  }

  private async analizarRetencion(
    companyId: number, entrada: { xml: string; claveEsperada?: string }, interno: string, aut: string, base: FilaLote, ctx: Contexto,
  ): Promise<FilaLote> {
    let datos: RetencionXml;
    try { datos = leerRetencionXml(interno); } catch (err) { return { ...base, estado: 'ERROR', mensaje: (err as Error).message }; }
    const malaClave = this.revisarClave(entrada, datos.claveAcceso);
    if (malaClave) return { ...base, estado: 'ERROR', mensaje: malaClave };
    this.guardarCache(companyId, datos.claveAcceso, interno, datos.autorizacion || aut);
    const [ya] = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "ContabComprobanteRecibido" WHERE "companyId" = ${companyId} AND "claveAcceso" = ${datos.claveAcceso}`;
    const totalRenta = r2(datos.docs.reduce((s, d) => s + d.renta.valor, 0));
    const totalIva = r2(datos.docs.reduce((s, d) => s + d.iva.valor, 0));
    const fila: FilaLote = {
      ...base, clave: datos.claveAcceso, numero: datos.numero, fechaEmision: datos.fechaEmision, contraparteIdentificacion: datos.agente.identificacion,
      contraparteNombre: datos.agente.razonSocial, total: r2(totalRenta + totalIva), avisos: [...datos.avisos],
    };
    if (ya) return { ...fila, estado: 'DUPLICADO', mensaje: 'Esta retención ya estaba cargada.' };
    const empresaDe = ctx.empresas.find((e) => e.ruc && e.ruc === datos.sujeto.identificacion);
    if (ctx.empresas.some((e) => e.ruc) && !empresaDe) fila.avisos.push('La retención no está a nombre de ninguna de tus empresas.');
    const primero = datos.docs[0];
    const coincidencia = datos.docs.length === 1 && primero ? await this.buscarFactura(companyId, primero.numeroFactura, datos.agente.identificacion) : null;
    return {
      ...fila, estado: 'RETENCION',
      mensaje: coincidencia ? `Se registrará como retención recibida de la factura ${coincidencia.numero}.`
        : datos.docs.length > 1 ? 'Cubre varias facturas: queda en la lista de pendientes para registrarla a mano.'
          : `No se encontró la factura ${primero?.numeroFactura ?? ''} de este cliente: queda en la lista de pendientes.`,
      retencion: {
        agente: datos.agente, facturas: datos.docs.map((d) => ({ numero: d.numeroFactura, renta: d.renta.valor, iva: d.iva.valor })), totalRenta, totalIva, coincidencia,
      },
    };
  }

  private async buscarFactura(companyId: number, numero: string, clienteIdentificacion: string) {
    const [f] = await this.prisma.$queryRaw<{ id: number; numero: string; clienteNombre: string; total: number }[]>`
      SELECT "id", "numero", "clienteNombre", "total"::float8 AS "total" FROM "ContabFactura"
      WHERE "companyId" = ${companyId} AND "numero" = ${numero} AND "estado" = 'EMITIDA' AND "clienteIdentificacion" = ${clienteIdentificacion}
      ORDER BY "id" DESC LIMIT 1`;
    return f ?? null;
  }

  private async analizarNota(companyId: number, entrada: { xml: string; claveEsperada?: string }, interno: string, aut: string, base: FilaLote): Promise<FilaLote> {
    let datos: NotaCreditoXml;
    try { datos = leerNotaCreditoXml(interno); } catch (err) { return { ...base, estado: 'ERROR', mensaje: (err as Error).message }; }
    const malaClave = this.revisarClave(entrada, datos.claveAcceso);
    if (malaClave) return { ...base, estado: 'ERROR', mensaje: malaClave };
    this.guardarCache(companyId, datos.claveAcceso, interno, datos.autorizacion || aut);
    const fila: FilaLote = {
      ...base, clave: datos.claveAcceso, numero: datos.numero, fechaEmision: datos.fechaEmision, contraparteIdentificacion: datos.proveedor.identificacion,
      contraparteNombre: datos.proveedor.razonSocial, total: datos.total, avisos: [],
    };
    const [ya] = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "ContabComprobanteRecibido" WHERE "companyId" = ${companyId} AND "claveAcceso" = ${datos.claveAcceso}`;
    if (ya) return { ...fila, estado: 'DUPLICADO', mensaje: 'Esta nota de crédito ya estaba cargada.' };
    const gasto = await this.gastoDeNota(companyId, datos.proveedor.identificacion, datos.numeroFacturaModificada);
    return {
      ...fila, estado: 'NOTA_CREDITO',
      mensaje: 'Se guarda en «Por revisar»: no cambia ningún gasto por sí sola.',
      notaCredito: { numeroFacturaModificada: datos.numeroFacturaModificada, motivo: datos.motivo, subtotal: datos.subtotal, iva: datos.iva, gastoRelacionado: gasto },
    };
  }

  private async gastoDeNota(companyId: number, proveedorIdentificacion: string, numero: string) {
    const [g] = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT g."id" FROM "ContabGasto" g JOIN "ContabProveedor" p ON p."id" = g."proveedorId"
      WHERE g."companyId" = ${companyId} AND p."identificacion" = ${proveedorIdentificacion} AND g."numero" = ${numero} AND g."estado" <> 'ANULADO'
      ORDER BY g."id" DESC LIMIT 1`;
    return g ?? null;
  }

  // ───────────── Paso 2: confirmar ─────────────

  async confirmar(companyId: number, userId: number, decisiones: DecisionFila[]): Promise<ResultadoFila[]> {
    if (!Array.isArray(decisiones) || !decisiones.length) throw new BadRequestException('No hay nada marcado para guardar.');
    if (decisiones.length > MAX_POR_LOTE) throw new BadRequestException(`Se guardan hasta ${MAX_POR_LOTE} comprobantes por vez.`);
    const vistas = new Set<string>();
    const resultados: ResultadoFila[] = [];
    for (const d of decisiones) {
      const clave = String(d?.clave ?? '').trim();
      if (vistas.has(clave)) { resultados.push({ clave, numero: '', estado: 'DUPLICADO', mensaje: 'Estaba repetido en el lote.' }); continue; }
      vistas.add(clave);
      try {
        resultados.push(await this.confirmarUno(companyId, userId, { ...d, clave }));
      } catch (err) {
        // Un comprobante con problema no detiene a los demás.
        this.logger.error(`No se pudo guardar el comprobante ${clave.slice(0, 10)}…: ${(err as Error).message}`);
        const conocido = err instanceof BadRequestException;
        resultados.push({ clave, numero: '', estado: 'ERROR', mensaje: conocido ? err.message : 'No se pudo guardar este comprobante. Inténtalo de nuevo.' });
      }
    }
    return resultados;
  }

  private async confirmarUno(companyId: number, userId: number, d: DecisionFila): Promise<ResultadoFila> {
    if (!/^\d{49}$/.test(d.clave)) return { clave: d.clave, numero: '', estado: 'ERROR', mensaje: 'La clave de acceso no es válida.' };
    let obtenido: { xml: string; autorizacion: string } | null;
    try {
      obtenido = await this.obtenerXml(companyId, d.clave);
    } catch {
      return { clave: d.clave, numero: '', estado: 'ERROR', mensaje: 'No se pudo consultar al SRI ahora. Vuelve a cargar el archivo e inténtalo de nuevo.' };
    }
    if (!obtenido) return { clave: d.clave, numero: '', estado: 'ERROR', mensaje: 'La vista previa venció. Vuelve a cargar el archivo.' };
    const tipo = tipoDeXml(obtenido.xml);
    if (tipo === '01') return this.guardarFactura(companyId, userId, d, obtenido);
    if (tipo === '07') return this.guardarRetencion(companyId, userId, d, obtenido);
    if (tipo === '04') return this.guardarNota(companyId, userId, d, obtenido);
    return { clave: d.clave, numero: '', estado: 'ERROR', mensaje: 'Este tipo de comprobante no se carga.' };
  }

  private async guardarFactura(companyId: number, userId: number, d: DecisionFila, o: { xml: string; autorizacion: string }): Promise<ResultadoFila> {
    const datos = leerFacturaXml(o.xml);
    const res = (estado: ResultadoFila['estado'], mensaje: string, gastoId?: number): ResultadoFila => ({ clave: d.clave, numero: datos.numero, estado, mensaje, gastoId });
    if (datos.claveAcceso !== d.clave) return res('ERROR', 'El comprobante no corresponde a la clave indicada.');
    const rucs = (await this.prisma.$queryRaw<{ ruc: string }[]>`SELECT "ruc" FROM "ContabEmisor" WHERE "companyId" = ${companyId} AND "activo" = TRUE AND COALESCE("ruc", '') <> ''`).map((r) => r.ruc);
    if (datos.compradorIdentificacion && rucs.length && !rucs.includes(datos.compradorIdentificacion)) {
      // Emitida a otro RUC: no es gasto de esta empresa; se anota en «Por revisar» con el motivo (solo ahora, al confirmar la carga).
      const motivo = `${PREFIJO_OTRO_RUC} (${datos.compradorIdentificacion}), no a esta empresa`;
      const id = await this.anotar(companyId, userId, {
        clave: d.clave, tipo: '01', numero: datos.numero, fecha: datos.fechaEmision, contraparte: { identificacion: datos.proveedor.identificacion, razonSocial: datos.proveedor.razonSocial },
        relacionado: '', subtotal: datos.subtotales.subtotal15 + datos.subtotales.subtotal5 + datos.subtotales.subtotal0 + datos.subtotales.subtotalNoObjeto + datos.subtotales.subtotalExento,
        iva: datos.iva, total: datos.importeTotal, estado: 'PENDIENTE', motivo, xml: o.xml,
      });
      return id ? res('PENDIENTE', `${motivo}. Guardada en «Por revisar».`) : res('DUPLICADO', 'Esta factura ya estaba en «Por revisar».');
    }
    if (!d.categoria) return res('ERROR', 'Falta elegir la categoría.');
    if (!d.sustento) return res('ERROR', 'Falta elegir el sustento tributario.');
    const emisor = await this.emisores.exigir(companyId, d.emisorId);
    // Proveedor: el que ya existe por su RUC; si no existe, se crea con los datos del XML.
    const [existente] = await this.prisma.$queryRaw<{ id: number; diasCredito: number | null }[]>`
      SELECT "id", "diasCredito" FROM "ContabProveedor" WHERE "companyId" = ${companyId} AND "identificacion" = ${datos.proveedor.identificacion}`;
    let proveedorId = existente?.id;
    if (!proveedorId) {
      try {
        const p = (await this.gastos.crearProveedor(companyId, userId, {
          tipoIdentificacion: 'RUC', identificacion: datos.proveedor.identificacion, razonSocial: datos.proveedor.razonSocial,
          nombreComercial: datos.proveedor.nombreComercial, direccion: datos.proveedor.direccion,
        })) as { id: number };
        proveedorId = p.id;
      } catch (err) {
        if (err instanceof ConflictException) {
          const [otro] = await this.prisma.$queryRaw<{ id: number }[]>`
            SELECT "id" FROM "ContabProveedor" WHERE "companyId" = ${companyId} AND "identificacion" = ${datos.proveedor.identificacion}`;
          proveedorId = otro?.id;
        } else if (err instanceof BadRequestException) {
          return res('ERROR', `No se pudo crear el proveedor: ${err.message}`);
        } else throw err;
      }
    }
    if (!proveedorId) return res('ERROR', 'No se pudo crear el proveedor.');
    const dias = datos.plazoDias ?? existente?.diasCredito ?? null;
    const pedida = (d.formaPago ?? '').toUpperCase();
    const formaPago = pedida === 'CREDITO' || pedida === 'CONTADO' ? pedida : dias && dias > 0 ? 'CREDITO' : 'CONTADO';
    let fechaVencimiento: string | null = null;
    if (formaPago === 'CREDITO') {
      const v = new Date(`${datos.fechaEmision}T00:00:00Z`);
      v.setUTCDate(v.getUTCDate() + (dias && dias > 0 ? dias : 30));
      fechaVencimiento = v.toISOString().slice(0, 10);
    }
    try {
      const g = (await this.gastos.crearGasto(companyId, userId, {
        emisorId: emisor.id, proveedorId, tipoComprobante: datos.tipoComprobante, numero: datos.numero, autorizacion: datos.autorizacion || o.autorizacion,
        fechaEmision: datos.fechaEmision, sustento: d.sustento, categoria: d.categoria, centroCosto: d.centroCosto ?? '',
        descripcion: (d.descripcion ?? datos.descripcion ?? '').slice(0, 500),
        subtotal15: datos.subtotales.subtotal15, subtotal5: datos.subtotales.subtotal5, subtotal0: datos.subtotales.subtotal0,
        subtotalNoObjeto: datos.subtotales.subtotalNoObjeto, subtotalExento: datos.subtotales.subtotalExento, iva: datos.iva,
        formaPago, fechaVencimiento, medioPago: formaPago === 'CONTADO' ? 'TRANSFERENCIA' : undefined, fechaPago: formaPago === 'CONTADO' ? datos.fechaEmision : undefined,
        origen: 'XML',
      })) as { id: number };
      let aviso = '';
      try {
        const buffer = Buffer.from(o.xml, 'utf8');
        await this.gastos.guardarAdjunto(companyId, g.id, { buffer, mimetype: 'application/xml', originalname: `${datos.numero}.xml`, size: buffer.length });
      } catch (err) {
        this.logger.warn(`El gasto ${g.id} se guardó pero no se pudo adjuntar su XML: ${(err as Error).message}`);
        aviso = ' (el XML no se pudo adjuntar)';
      }
      return res('GUARDADO', `Gasto registrado${aviso}.`, g.id);
    } catch (err) {
      if (err instanceof ConflictException) return res('DUPLICADO', err.message);
      if (err instanceof BadRequestException) return res('ERROR', err.message);
      throw err;
    }
  }

  private async anotar(
    companyId: number, userId: number | null, p: {
      clave: string; tipo: string; numero: string; fecha: string; contraparte: { identificacion: string; razonSocial: string }; relacionado: string;
      subtotal: number; iva: number; total: number; estado: string; motivo: string; facturaId?: number | null; gastoId?: number | null; xml: string; emisorId?: number | null;
    },
  ): Promise<number | null> {
    const [fila] = await this.prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO "ContabComprobanteRecibido" ("companyId", "emisorId", "claveAcceso", "tipo", "numero", "fechaEmision", "contraparteIdentificacion", "contraparteNombre",
        "documentoRelacionado", "subtotal", "iva", "total", "estado", "motivo", "facturaId", "gastoId", "xml", "createdBy")
      VALUES (${companyId}, ${p.emisorId ?? null}, ${p.clave}, ${p.tipo}, ${p.numero}, ${p.fecha || null}::date, ${p.contraparte.identificacion}, ${p.contraparte.razonSocial},
        ${p.relacionado}, ${p.subtotal}, ${p.iva}, ${p.total}, ${p.estado}, ${p.motivo.slice(0, 400)}, ${p.facturaId ?? null}, ${p.gastoId ?? null}, ${p.xml}, ${userId})
      ON CONFLICT ("companyId", "claveAcceso") DO NOTHING
      RETURNING "id"`;
    return fila?.id ?? null;
  }

  private async guardarNota(companyId: number, userId: number, d: DecisionFila, o: { xml: string; autorizacion: string }): Promise<ResultadoFila> {
    const n = leerNotaCreditoXml(o.xml);
    const gasto = await this.gastoDeNota(companyId, n.proveedor.identificacion, n.numeroFacturaModificada);
    const id = await this.anotar(companyId, userId, {
      clave: d.clave, tipo: '04', numero: n.numero, fecha: n.fechaEmision, contraparte: n.proveedor, relacionado: n.numeroFacturaModificada,
      subtotal: n.subtotal, iva: n.iva, total: n.total, estado: 'PENDIENTE', motivo: n.motivo, gastoId: gasto?.id ?? null, xml: o.xml,
    });
    if (!id) return { clave: d.clave, numero: n.numero, estado: 'DUPLICADO', mensaje: 'Esta nota de crédito ya estaba cargada.' };
    return { clave: d.clave, numero: n.numero, estado: 'PENDIENTE', mensaje: 'Guardada en «Por revisar».' };
  }

  private async guardarRetencion(companyId: number, userId: number, d: DecisionFila, o: { xml: string; autorizacion: string }): Promise<ResultadoFila> {
    const r = leerRetencionXml(o.xml);
    const [ya] = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "ContabComprobanteRecibido" WHERE "companyId" = ${companyId} AND "claveAcceso" = ${d.clave}`;
    if (ya) return { clave: d.clave, numero: r.numero, estado: 'DUPLICADO', mensaje: 'Esta retención ya estaba cargada.' };
    const totalRenta = r2(r.docs.reduce((s, x) => s + x.renta.valor, 0));
    const totalIva = r2(r.docs.reduce((s, x) => s + x.iva.valor, 0));
    const emisor = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "ContabEmisor" WHERE "companyId" = ${companyId} AND "ruc" = ${r.sujeto.identificacion} LIMIT 1`;
    const intento = await this.asociarRetencion(companyId, userId, r, o.autorizacion);
    const id = await this.anotar(companyId, userId, {
      clave: d.clave, tipo: '07', numero: r.numero, fecha: r.fechaEmision, contraparte: r.agente,
      relacionado: r.docs.map((x) => x.numeroFactura).join(', '), subtotal: 0, iva: totalIva, total: r2(totalRenta + totalIva),
      estado: intento.ok ? 'ASOCIADA' : 'PENDIENTE', motivo: intento.ok ? '' : intento.motivo, facturaId: intento.facturaId ?? null, xml: o.xml, emisorId: emisor[0]?.id ?? null,
    });
    if (!id) return { clave: d.clave, numero: r.numero, estado: 'DUPLICADO', mensaje: 'Esta retención ya estaba cargada.' };
    return intento.ok
      ? { clave: d.clave, numero: r.numero, estado: 'ASOCIADA', mensaje: `Registrada como retención recibida de la factura ${intento.facturaNumero}.` }
      : { clave: d.clave, numero: r.numero, estado: 'PENDIENTE', mensaje: intento.motivo };
  }

  /** Busca la factura y registra la retención con el mismo procedimiento de siempre (así se validan saldo, fechas y repetidos). */
  async asociarRetencion(companyId: number, userId: number, r: RetencionXml, autorizacion: string):
    Promise<{ ok: true; facturaId: number; facturaNumero: string } | { ok: false; motivo: string; facturaId?: number }> {
    const doc = r.docs[0];
    if (r.docs.length !== 1 || !doc) return { ok: false, motivo: 'Cubre varias facturas: regístrala a mano desde cada factura.' };
    const f = await this.buscarFactura(companyId, doc.numeroFactura, r.agente.identificacion);
    if (!f) return { ok: false, motivo: `No se encontró la factura ${doc.numeroFactura} emitida a este cliente.` };
    const bases = await this.retenciones.basesRetencion(companyId, f.id);
    const pct = (valor: number, baseXml: number, baseFactura: number, nombre: string): { pct: number; error?: string } => {
      if (valor <= 0) return { pct: 0 };
      if (!(baseXml > 0)) return { pct: 0, error: `La retención de ${nombre} no trae su base.` };
      if (Math.abs(baseXml - baseFactura) > 0.05) return { pct: 0, error: `La base de ${nombre} de la retención ($${baseXml.toFixed(2)}) no coincide con la de la factura ($${baseFactura.toFixed(2)}).` };
      const p = Math.round((valor / baseXml) * 10000) / 100;
      if (Math.abs(r2((baseFactura * p) / 100) - valor) > 0.02) return { pct: 0, error: `El valor retenido de ${nombre} no cuadra con la factura.` };
      return { pct: p };
    };
    const renta = pct(doc.renta.valor, doc.renta.base, bases.rentaBase, 'renta');
    const iva = pct(doc.iva.valor, doc.iva.base, bases.ivaBase, 'IVA');
    const error = renta.error ?? iva.error;
    if (error) return { ok: false, motivo: error, facturaId: f.id };
    const hoy = diaEcuador(new Date());
    try {
      await this.retenciones.registrarRetencion(companyId, userId, f.id, {
        fecha: r.fechaEmision > hoy ? hoy : r.fechaEmision, numeroComprobante: r.numero, autorizacion: /^\d{10,49}$/.test(autorizacion) ? autorizacion : r.claveAcceso,
        ivaPct: iva.pct, rentaPct: renta.pct,
      });
      return { ok: true, facturaId: f.id, facturaNumero: f.numero };
    } catch (err) {
      if (err instanceof BadRequestException) return { ok: false, motivo: err.message, facturaId: f.id };
      throw err;
    }
  }

  // ───────────── Lista «Por revisar» ─────────────

  async listarRecibidos(companyId: number, estado?: string) {
    const e = (estado ?? '').toUpperCase();
    return this.prisma.$queryRaw<unknown[]>`
      SELECT c."id", c."tipo", c."numero", c."fechaEmision"::text AS "fechaEmision", c."contraparteIdentificacion", c."contraparteNombre",
        c."documentoRelacionado", c."subtotal"::float8 AS "subtotal", c."iva"::float8 AS "iva", c."total"::float8 AS "total", c."estado", c."motivo",
        c."facturaId", f."numero" AS "facturaNumero", c."gastoId", g."numero" AS "gastoNumero", c."createdAt"::text AS "createdAt"
      FROM "ContabComprobanteRecibido" c
      LEFT JOIN "ContabFactura" f ON f."id" = c."facturaId"
      LEFT JOIN "ContabGasto" g ON g."id" = c."gastoId"
      WHERE c."companyId" = ${companyId} AND (${e}::text = '' OR c."estado" = ${e})
      ORDER BY c."fechaEmision" DESC NULLS LAST, c."id" DESC LIMIT 500`;
  }

  /** Vuelve a intentar asociar una retención pendiente (por ejemplo, cuando ya se emitió la factura). */
  async reintentar(companyId: number, userId: number, id: number) {
    const [c] = await this.prisma.$queryRaw<{ tipo: string; estado: string; xml: string | null }[]>`
      SELECT "tipo", "estado", "xml" FROM "ContabComprobanteRecibido" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (!c) throw new BadRequestException('No se encontró ese comprobante.');
    if (c.tipo !== '07' || c.estado !== 'PENDIENTE' || !c.xml) throw new BadRequestException('Solo se vuelve a intentar con retenciones pendientes.');
    const r = leerRetencionXml(c.xml);
    const intento = await this.asociarRetencion(companyId, userId, r, r.autorizacion);
    if (intento.ok) {
      await this.prisma.$executeRaw`
        UPDATE "ContabComprobanteRecibido" SET "estado" = 'ASOCIADA', "facturaId" = ${intento.facturaId}, "motivo" = '', "updatedAt" = NOW() WHERE "id" = ${id}`;
      return { ok: true, mensaje: `Registrada como retención recibida de la factura ${intento.facturaNumero}.` };
    }
    await this.prisma.$executeRaw`UPDATE "ContabComprobanteRecibido" SET "motivo" = ${intento.motivo.slice(0, 400)}, "updatedAt" = NOW() WHERE "id" = ${id}`;
    return { ok: false, mensaje: intento.motivo };
  }

  /** Deshace «Marcar como revisada». */
  async reabrir(companyId: number, id: number) {
    const n = await this.prisma.$executeRaw`
      UPDATE "ContabComprobanteRecibido" SET "estado" = 'PENDIENTE', "updatedAt" = NOW()
      WHERE "id" = ${id} AND "companyId" = ${companyId} AND "estado" = 'REVISADA'`;
    if (!n) throw new BadRequestException('Ese comprobante no estaba marcado como revisado.');
    return { ok: true };
  }

  async marcarRevisada(companyId: number, id: number) {
    const n = await this.prisma.$executeRaw`
      UPDATE "ContabComprobanteRecibido" SET "estado" = 'REVISADA', "updatedAt" = NOW()
      WHERE "id" = ${id} AND "companyId" = ${companyId} AND "estado" = 'PENDIENTE'`;
    if (!n) throw new BadRequestException('Ese comprobante ya no está pendiente.');
    return { ok: true };
  }
}
