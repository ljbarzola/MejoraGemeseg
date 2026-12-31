import { esFechaReal } from '../../common/utils/fecha-real';
import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import { diaEcuador, dondeFechaViaje, fechaDeViaje, rangoDiasEcuador } from '../../common/utils/viaje-fechas.util';
import { esperaCalculadaHoras } from '../custodias/custodias-inicio.util';
import { ETIQUETA_NOVEDAD, leerNovedades, sumaDe, textoNovedades, type NovedadCobro } from '../custodias/custodias-cobro-hechos.util';
import { VentasClientesService } from '../ventas/ventas-clientes.service';
import { inferirTipoId, problemaIdentificacionFiscal } from './facturacion.service';
import { EmisoresService } from './emisores.service';
import { avisosDeCobro, motivoValido, redondear, textoMonto, totalCobro, type AvisoCobro } from './cobro-viajes.util';
import { calcularCotizacionVenta } from '../ventas/cotizador-precios.util';
import { sanitizeLines } from '../ventas/cotizador.util';
import { esDeCustodia, sugerenciasDe, type LineaCotizada, type PrecioFacturado, type Sugerencia } from './sugerencia-precio.util';
import { motivoBloqueo } from '../custodias/custodias-bloqueo.util';
import { claveCarretera, extremosDeViaje, kmDeViaje, kmRecta, sinKmPorque, type KmViaje, type PuntoGps } from './recorrido-viaje.util';
import { sugerenciaAutomatica } from './borrador-cotizador.util';
import { VentasUbicacionesService } from '../ventas/ventas-ubicaciones.service';
import { CotizadorCustodiaService } from '../ventas/cotizador-custodia.service';

/** Salida del viaje para el cotizador: nombre corto, texto completo, de dónde sale y su punto del mapa (si lo hay). */
interface SalidaViaje { nombre: string; texto: string; fuente: string; punto: { lat: number; lng: number } | null }
import { limpiarEntrada, type EntradaCustodia } from '../ventas/cotizador-custodia.util';

const esDia = (s: unknown): s is string => esFechaReal(s) && s.length === 10;
const normal = (s: string | null | undefined) => (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** El cliente del Directorio al que se le factura el viaje (null = el viaje tiene un nombre suelto, sin vincular). */
export interface ClienteFacturable { id: number; nombre: string; identificacion: string }

export interface FilaCobro {
  id: number;
  numeroGuia: string;
  tipo: string;
  cliente: string;
  clienteFacturable: ClienteFacturable | null;
  fecha: string;
  origen: string;
  destino: string;
  contenedores: string;
  lotes: string;
  horaProgramada: string | null;
  salida: string | null;
  llegada: string | null;
  esperaHoras: number | null;
  esperaOrigen: 'ANOTADA' | 'CALCULADA' | null;
  kmExtra: number | null;
  novedades: NovedadCobro[];
  novedadesTexto: string;
  /** Novedades registradas después del último cambio de precio (o sin precio todavía): Contabilidad aún no las revisó. */
  novedadesNuevas: number;
  /** Lo que el custodio avisó desde el celular (solo para leer; no cambia el precio). */
  delCampo: { tipo: string; texto: string; ocurridoEn: string }[];
  observacionesOperaciones: string;
  firmada: boolean;
  firmaOrigen: 'DIGITAL' | 'OPERACIONES' | null;
  precioBase: number | null;
  precioExtras: number;
  extrasDetalle: string;
  total: number | null;
  notaConta: string;
  precioActualizadoEn: string | null;
  facturaId: number | null;
  facturaNumero: string | null;
  facturaEstado: string | null;
  /** Empresa que factura sugerida por la línea de servicio del cliente (null = «Por asignar»). */
  emisorSugeridoId: number | null;
  emisorSugeridoNombre: string | null;
  avisos: AvisoCobro[];
  datosViaje: { ciudadSalida: string; ciudadLlegada: string; custodios: number; chofer: boolean; placa: string; dias: number };
  sugerencias: Sugerencia[];
  /** Sin borrador del cotizador: lo que falta para calcularlo solo (vacío si se calculó o si el viaje ya tiene precio). */
  faltanCotizador: string[];
  cotizadorGuardado: { entrada: unknown; extrasLibres: ExtraLibre[]; precioSinIva: number | null } | null;
}

interface Fila {
  id: number;
  programada: Date | null;
  esperaHoras: string | null;
  kmExtra: string | null;
  novedades: unknown;
  guiaFirmadaManual: boolean | null;
  observacionesConta: string | null;
  firmas: number;
  precioBase: string | null;
  precioExtras: string | null;
  extrasDetalle: string | null;
  notaConta: string | null;
  cotizador: unknown;
  precioEn: Date | null;
  facturaId: number | null;
  facturaNumero: string | null;
  facturaEstado: string | null;
}

const num = (v: string | null | undefined): number | null => (v === null || v === undefined ? null : Number(v));

/**
 * Cobro de custodias, en UN solo lugar (Contabilidad → Facturas → «Viajes por cobrar»). Junta las novedades para cobrar que
 * registra Operaciones con el precio que Contabilidad pone o ajusta (siempre con motivo y bitácora: quién, cuándo, de
 * cuánto a cuánto) y de ahí sale la factura de la app. Un viaje ya facturado no cambia de precio.
 */
/** Días calendario (Ecuador) que duró el viaje; 1 si no hay las dos fechas. */
function diasDeViaje(v: { fechaHoraSalida: Date | null; fechaHoraLlegada: Date | null }): number {
  if (!v.fechaHoraSalida || !v.fechaHoraLlegada) return 1;
  const dia = (d: Date) => Date.parse(diaEcuador(d));
  return Math.max(1, Math.round((dia(v.fechaHoraLlegada) - dia(v.fechaHoraSalida)) / 86_400_000) + 1);
}

/**
 * Orden de las fuentes del borrador (2026-12-30): la cotización del mismo tipo, luego el cálculo automático del cotizador,
 * luego las cotizaciones sin tipo (a revisar), el último precio al cliente y la referencia de la ruta.
 */
/** Extra por viaje que Contabilidad agrega en el cotizador (concepto libre + valor); su suma entra como «otros gastos». */
export interface ExtraLibre { concepto: string; valor: number }

export function extrasLibresDe(raw: unknown): ExtraLibre[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 20).flatMap((x) => {
    const concepto = typeof x?.concepto === 'string' ? x.concepto.trim().slice(0, 80) : '';
    const valor = Number(x?.valor);
    return concepto && Number.isFinite(valor) && valor >= 0 && valor <= 1_000_000 ? [{ concepto, valor: Math.round(valor * 100) / 100 }] : [];
  });
}

/** Lo guardado en ContabCobroViaje.cotizador, leído sin confiar en su forma. */
function guardadoDe(raw: unknown): { entrada: unknown; extrasLibres: ExtraLibre[]; precioSinIva: number | null } | null {
  if (!raw || typeof raw !== 'object' || !(raw as { entrada?: unknown }).entrada) return null;
  const r = raw as { entrada: unknown; extrasLibres?: unknown; precioSinIva?: unknown };
  const precio = Number(r.precioSinIva);
  return { entrada: r.entrada, extrasLibres: extrasLibresDe(r.extrasLibres), precioSinIva: Number.isFinite(precio) ? precio : null };
}

export function conAutomatica(lista: Sugerencia[], auto: Sugerencia | null): Sugerencia[] {
  if (!auto) return lista;
  const i = lista.findIndex((s) => s.origen !== 'COTIZACION' || !!s.cotizacion?.aviso);
  const pos = i === -1 ? lista.length : i;
  return [...lista.slice(0, pos), auto, ...lista.slice(pos)];
}

@Injectable()
export class CobroViajesService {
  private readonly logger = new Logger(CobroViajesService.name);

  constructor(
    private readonly prisma: PrismaService,
    // Para crear el cliente en el Directorio con el servicio de Ventas SIN importar su módulo (Ventas ya importa Contabilidad).
    private readonly moduleRef: ModuleRef,
    private readonly emisores: EmisoresService,
  ) {}

  /** Cliente del Directorio de cada viaje: el vinculado (`clienteId`) o, si no tiene, uno cuyo nombre o razón social coincide. */
  async clientesDe(companyId: number, viajes: { id: number; clienteId: number | null; cliente: string }[]): Promise<Map<number, ClienteFacturable>> {
    const res = new Map<number, ClienteFacturable>();
    if (viajes.length === 0) return res;
    const ids = [...new Set(viajes.map((v) => v.clienteId).filter((n): n is number => !!n))];
    const nombres = [...new Set(viajes.filter((v) => !v.clienteId).map((v) => normal(v.cliente)).filter(Boolean))];
    if (!ids.length && !nombres.length) return res;
    const clientes = await this.prisma.salesClient.findMany({
      where: {
        companyId,
        OR: [
          ...(ids.length ? [{ id: { in: ids } }] : []),
          ...nombres.flatMap((n) => [{ name: { equals: n, mode: 'insensitive' as const } }, { razonSocial: { equals: n, mode: 'insensitive' as const } }]),
        ],
      },
      select: { id: true, name: true, razonSocial: true, ruc: true },
    });
    const porId = new Map(clientes.map((c) => [c.id, c]));
    for (const v of viajes) {
      const c = v.clienteId
        ? porId.get(v.clienteId)
        : clientes.find((x) => normal(x.name) === normal(v.cliente) || normal(x.razonSocial) === normal(v.cliente));
      if (c) res.set(v.id, { id: c.id, nombre: (c.razonSocial || c.name).trim(), identificacion: (c.ruc ?? '').trim() });
    }
    return res;
  }

  /**
   * Facturado (factura no anulada, borrador incluido): no cambia de cliente. Con pagos al personal tampoco se le CAMBIA el
   * cliente; ponérselo a un viaje que no tenía ninguno sí se permite (si no, un viaje ya pagado no se podría facturar).
   */
  private async exigirClienteCambiable(companyId: number, ids: number[], nuevoClienteId: number | null) {
    const filas = await this.prisma.$queryRaw<{ clienteId: number | null; conFactura: boolean; numero: string | null; pagado: boolean }[]>`
      SELECT c."clienteId", f."id" IS NOT NULL AS "conFactura", f."numero",
             EXISTS (SELECT 1 FROM "ContabPagoCustodia" p WHERE p."custodiaId" = c."id") AS "pagado"
      FROM "Custodia" c
      LEFT JOIN "ContabFacturaViaje" fv ON fv."custodiaId" = c."id"
      LEFT JOIN "ContabFactura" f ON f."id" = fv."facturaId" AND f."estado" <> 'ANULADA'
      WHERE c."companyId" = ${companyId} AND c."id" = ANY(${ids}::int[])`;
    for (const v of filas) {
      const cambia = v.clienteId !== null && v.clienteId !== nuevoClienteId;
      const motivo = motivoBloqueo(v.conFactura ? { numero: v.numero } : null, v.pagado && cambia);
      if (motivo && (cambia || v.conFactura)) throw new BadRequestException(motivo);
    }
  }

  /** Viajes que llegaron en el rango (fecha de salida, hora de Ecuador), con sus novedades, su precio y su factura. */
  async hoja(companyId: number, desdeIn?: string, hastaIn?: string, cliente?: string, soloIds?: number[], emisorIds?: number[]): Promise<FilaCobro[]> {
    if (desdeIn && !esDia(desdeIn)) throw new BadRequestException('La fecha «desde» no es válida.');
    if (hastaIn && !esDia(hastaIn)) throw new BadRequestException('La fecha «hasta» no es válida.');
    const viajes = await this.prisma.custodia.findMany({
      where: {
        companyId, estado: 'LLEGO',
        ...(soloIds ? { id: { in: soloIds } } : {}),
        ...(cliente ? { cliente: { equals: cliente, mode: 'insensitive' as const } } : {}),
        ...(soloIds ? {} : dondeFechaViaje(rangoDiasEcuador(desdeIn, hastaIn))),
      },
      select: {
        id: true, numeroGuia: true, tipoCustodia: true, cliente: true, clienteId: true, direccionSalida: true, direccionLlegada: true,
        ciudadSalida: true, ciudadLlegada: true, contenedores: true, placa: true, choferName: true,
        custodio1Name: true, custodio2Name: true, custodio3Name: true, custodio4Name: true, guia: true, fechaHoraSalida: true, fechaHoraLlegada: true, createdAt: true, rutaId: true,
      },
      orderBy: { id: 'asc' },
    });
    if (viajes.length === 0) return [];
    const ids = viajes.map((v) => v.id);
    const [extra, clientes, sugeridas, emisores, campo] = await Promise.all([
      this.prisma.$queryRaw<Fila[]>`
        SELECT c."id", c."horaProgramadaSalida" AS "programada",
               h."esperaHoras"::text AS "esperaHoras", h."kmExtra"::text AS "kmExtra", h."novedades", h."guiaFirmadaManual",
               h."observacionesConta",
               (SELECT COUNT(*)::int FROM "CustodiaFirma" f WHERE f."custodiaId" = c."id" AND f."momento" IN ('SALIDA', 'LLEGADA')) AS "firmas",
               p."precioBase"::text AS "precioBase", p."precioExtras"::text AS "precioExtras", p."extrasDetalle", p."notaConta", p."cotizador",
               (SELECT MAX(l."creadaEn") FROM "ContabCobroViajeLog" l WHERE l."custodiaId" = c."id" AND l."campo" <> 'Nota de Contabilidad') AS "precioEn",
               fv."facturaId", fa."numero" AS "facturaNumero", fa."estado"::text AS "facturaEstado"
        FROM "Custodia" c
        LEFT JOIN "CustodiaCobroHechos" h ON h."custodiaId" = c."id"
        LEFT JOIN "ContabCobroViaje" p ON p."custodiaId" = c."id"
        LEFT JOIN "ContabFacturaViaje" fv ON fv."custodiaId" = c."id"
        LEFT JOIN "ContabFactura" fa ON fa."id" = fv."facturaId"
        WHERE c."companyId" = ${companyId} AND c."id" = ANY(${ids}::int[])`,
      this.clientesDe(companyId, viajes),
      this.emisores.sugeridasDeViajes(companyId, viajes),
      this.emisores.basicos(companyId),
      this.prisma.$queryRaw<{ custodiaId: number; tipo: string; novedadTipo: string | null; texto: string | null; ocurridoEn: Date }[]>`
        SELECT "custodiaId", "tipo", "novedadTipo", "texto", "ocurridoEn" FROM "CustodiaEvento"
        WHERE "companyId" = ${companyId} AND "custodiaId" = ANY(${ids}::int[]) AND "tipo" IN ('NOVEDAD', 'OBSERVACION')
          AND COALESCE("novedadTipo", '') <> 'PARADA'
        ORDER BY "ocurridoEn" ASC, "id" ASC`,
    ]);
    const nombreEmisor = new Map(emisores.map((x) => [x.id, x.nombre]));
    const porId = new Map(extra.map((e) => [e.id, e]));
    const sinPrecio = viajes.some((v) => { const e = porId.get(v.id); return !e?.facturaId && !e?.precioBase; });
    const referencias = sinPrecio ? await this.referenciasDePrecio(companyId, [...new Set([...clientes.values()].map((c) => c.id))]) : null;
    // Borrador con el cotizador para los viajes sin precio ni factura (2026-12-30): sin que Contabilidad pulse nada.
    const sinPrecioIds = new Set(viajes.filter((v) => { const e = porId.get(v.id); return !e?.facturaId && num(e?.precioBase) === null; }).map((v) => v.id));
    const automaticos = await this.borradoresDeCotizador(companyId, viajes.filter((v) => sinPrecioIds.has(v.id)),
      // Novedades para cobrar del viaje que mueven el borrador: km adicionales y horas de espera del cliente (2026-12-30).
      new Map(viajes.map((v) => {
        const e = porId.get(v.id);
        const nov = leerNovedades(e?.novedades);
        return [v.id, { kmExtra: sumaDe(nov, 'KM_ADICIONALES') ?? num(e?.kmExtra), espera: sumaDe(nov, 'ESPERA_CLIENTE') ?? num(e?.esperaHoras) }];
      })));
    const filas: FilaCobro[] = viajes.map((v) => {
      const e = porId.get(v.id);
      const sugerido = sugeridas.get(v.id) ?? null;
      const contenedores = Array.isArray((v.guia as any)?.contenedores) ? ((v.guia as any).contenedores as { numero?: string; lote?: string }[]) : [];
      const numeros = contenedores.map((c) => (c.numero ?? '').trim()).filter(Boolean);
      const lotes = [...new Set(contenedores.map((c) => (c.lote ?? '').trim()).filter(Boolean))];
      const calculada = esperaCalculadaHoras(e?.programada ?? null, v.fechaHoraSalida);
      const novedades = leerNovedades(e?.novedades);
      const anotada = sumaDe(novedades, 'ESPERA_CLIENTE') ?? num(e?.esperaHoras);
      const firmaDigital = (e?.firmas ?? 0) > 0;
      const firmada = firmaDigital || e?.guiaFirmadaManual === true;
      const precioBase = num(e?.precioBase);
      const precioExtras = num(e?.precioExtras) ?? 0;
      const horaProgramada = e?.programada?.toISOString() ?? null;
      const precioEn = e?.precioEn ? e.precioEn.getTime() : null;
      const novedadesNuevas = novedades.filter((n) => precioEn === null || !n.registradoEn || Date.parse(n.registradoEn) > precioEn).length;
      return {
        id: v.id,
        numeroGuia: v.numeroGuia,
        tipo: v.tipoCustodia as string,
        cliente: v.cliente.trim() || 'Sin cliente',
        clienteFacturable: clientes.get(v.id) ?? null,
        fecha: diaEcuador(fechaDeViaje(v)),
        origen: [v.ciudadSalida, v.direccionSalida].filter(Boolean).join(' · '),
        destino: [v.ciudadLlegada, v.direccionLlegada].filter(Boolean).join(' · '),
        contenedores: numeros.length ? numeros.join(', ') : (v.contenedores ?? []).join(', '),
        lotes: lotes.join(', '),
        horaProgramada,
        salida: v.fechaHoraSalida?.toISOString() ?? null,
        llegada: v.fechaHoraLlegada?.toISOString() ?? null,
        esperaHoras: anotada ?? calculada,
        esperaOrigen: anotada !== null ? 'ANOTADA' : calculada !== null ? 'CALCULADA' : null,
        kmExtra: sumaDe(novedades, 'KM_ADICIONALES') ?? num(e?.kmExtra),
        novedades,
        novedadesTexto: textoNovedades(novedades),
        novedadesNuevas: e?.facturaId ? 0 : novedadesNuevas,
        delCampo: campo.filter((x) => x.custodiaId === v.id).map((x) => ({
          tipo: x.tipo === 'OBSERVACION' ? 'Observación' : ETIQUETA_NOVEDAD[x.novedadTipo ?? ''] ?? 'Novedad',
          texto: (x.texto ?? '').trim(),
          ocurridoEn: x.ocurridoEn.toISOString(),
        })),
        observacionesOperaciones: e?.observacionesConta ?? '',
        firmada,
        firmaOrigen: firmaDigital ? 'DIGITAL' : e?.guiaFirmadaManual === true ? 'OPERACIONES' : null,
        precioBase,
        precioExtras,
        extrasDetalle: e?.extrasDetalle ?? '',
        total: totalCobro(precioBase, precioExtras),
        notaConta: e?.notaConta ?? '',
        precioActualizadoEn: e?.precioEn?.toISOString() ?? null,
        facturaId: e?.facturaId ?? null,
        facturaNumero: e?.facturaNumero ?? null,
        facturaEstado: e?.facturaEstado ?? null,
        emisorSugeridoId: sugerido,
        emisorSugeridoNombre: sugerido ? nombreEmisor.get(sugerido) ?? null : null,
        avisos: avisosDeCobro({ precioBase, firmada, horaProgramada }),
        datosViaje: {
          ciudadSalida: v.ciudadSalida ?? '',
          ciudadLlegada: v.ciudadLlegada ?? '',
          custodios: [v.custodio1Name, v.custodio2Name, v.custodio3Name, v.custodio4Name].filter((n) => n?.trim()).length,
          chofer: !!v.choferName?.trim(),
          placa: v.placa ?? '',
          dias: diasDeViaje(v),
        },
        // Borrador de precio: solo si aún no tiene precio ni factura.
        sugerencias: referencias && precioBase === null && !e?.facturaId
          ? conAutomatica(sugerenciasDe({ clienteId: clientes.get(v.id)?.id ?? null, tipo: v.tipoCustodia as string, ciudadSalida: v.ciudadSalida, ciudadLlegada: v.ciudadLlegada, dias: diasDeViaje(v) }, referencias.historial, referencias.cotizadas), automaticos.get(v.id)?.sugerencia ?? null)
          : [],
        faltanCotizador: precioBase === null && !e?.facturaId ? automaticos.get(v.id)?.faltan ?? [] : [],
        // Con qué datos del cotizador se calculó el precio guardado (para volver a abrirlo tal cual y ajustarlo).
        cotizadorGuardado: precioBase !== null ? guardadoDe(e?.cotizador) : null,
      };
    });
    // Filtro de empresas de la cabecera de Contabilidad: «Por asignar» se ve siempre.
    return filas.filter((f) => !emisorIds || f.emisorSugeridoId === null || emisorIds.includes(f.emisorSugeridoId));
  }

  /** De dónde sale un borrador de precio: lo ya facturado (emitido) y las cotizaciones de esos clientes. */
  private async referenciasDePrecio(companyId: number, clienteIds: number[]) {
    const [historial, cotizadas] = await Promise.all([
      this.prisma.$queryRaw<PrecioFacturado[]>`
        SELECT f."salesClientId" AS "clienteId", c."tipoCustodia"::text AS "tipo", c."ciudadSalida", c."ciudadLlegada",
               p."precioBase"::float8 AS "precio", f."numero" AS "factura", to_char(f."fechaEmision", 'DD/MM/YYYY') AS "fecha",
               f."id" AS "facturaId", c."id" AS "custodiaId", c."numeroGuia", p."cotizador"->'entrada' AS "entrada"
        FROM "ContabCobroViaje" p
        JOIN "Custodia" c ON c."id" = p."custodiaId"
        JOIN "ContabFacturaViaje" fv ON fv."custodiaId" = c."id"
        JOIN "ContabFactura" f ON f."id" = fv."facturaId" AND f."estado" <> 'ANULADA' AND f."numero" IS NOT NULL
        WHERE p."companyId" = ${companyId} AND p."precioBase" > 0
        ORDER BY f."fechaEmision" DESC, f."id" DESC LIMIT 2000`,
      // Sin borrador de precio por cotización si algo de Ventas falla: la hoja de cobro no depende de eso.
      this.lineasCotizadas(companyId, clienteIds).catch((err) => {
        this.logger.warn(`No se pudieron leer las cotizaciones para sugerir precio: ${(err as Error).message}`);
        return [] as LineaCotizada[];
      }),
    ]);
    return { historial, cotizadas };
  }

  /**
   * Líneas de custodia de las cotizaciones de esos clientes: unidas a una venta ganada o aceptadas (por la venta o por el
   * RUC). El precio se calcula igual que en la pantalla y el PDF, con el descuento de la cotización.
   */
  private async lineasCotizadas(companyId: number, clienteIds: number[]): Promise<LineaCotizada[]> {
    if (clienteIds.length === 0) return [];
    const filas = await this.prisma.$queryRaw<{ clienteId: number; quoteId: number; fecha: string; cliente: string | null; opId: number | null; opTitulo: string | null }[]>`
      SELECT * FROM (
        SELECT DISTINCT ON (q."id", s."id") s."id" AS "clienteId", q."id" AS "quoteId", to_char(q."quoteDate", 'DD/MM/YYYY') AS "fecha",
               coalesce(nullif(btrim(q."client"->>'name'), ''), s."name") AS "cliente", o."id" AS "opId", o."title" AS "opTitulo", q."quoteDate" AS "orden"
        FROM "SalesClient" s
        JOIN "CotQuote" q ON q."companyId" = s."companyId"
        LEFT JOIN "CotQuoteOportunidad" u ON u."quoteId" = q."id"
        LEFT JOIN "SalesOpportunity" o ON o."id" = u."opportunityId" AND o."salesClientId" = s."id"
        WHERE s."companyId" = ${companyId} AND s."id" = ANY(${clienteIds}::int[])
          AND ((o."salesClientId" = s."id" AND (o."status" = 'ACEPTADO' OR q."status" = 'aceptada'))
            OR (q."status" = 'aceptada' AND btrim(coalesce(s."ruc", '')) <> '' AND btrim(q."client"->>'ruc') = btrim(s."ruc")))
        ORDER BY q."id", s."id", o."id" NULLS LAST
      ) x ORDER BY x."orden" DESC, x."quoteId" DESC LIMIT 200`;
    if (filas.length === 0) return [];
    const cotizaciones = await this.prisma.cotQuote.findMany({ where: { companyId, id: { in: filas.map((f) => f.quoteId) } } });
    const catalogo = new Map((await this.prisma.cotProduct.findMany({ where: { companyId } })).map((p) => [p.code, p]));
    const salida: LineaCotizada[] = [];
    for (const fila of filas) {
      const q = cotizaciones.find((x) => x.id === fila.quoteId);
      if (!q) continue;
      let calc: ReturnType<typeof calcularCotizacionVenta>;
      try {
        calc = calcularCotizacionVenta({
          items: sanitizeLines(q.items), catalogo,
          supplierMargins: (q.supplierMargins ?? {}) as Record<string, number>,
          installMargin: Number(q.installMargin), discountType: q.discountType, discountValue: Number(q.discountValue),
        });
      } catch {
        continue; // cotización vieja que ya no se puede calcular
      }
      const lineasCustodia = sanitizeLines(q.items).filter((l) => (l as { isCustodia?: boolean }).isCustodia) as { entrada?: unknown }[];
      const lineas: { d: string; p: number; entrada?: unknown }[] = [
        ...calc.bloques.flatMap((b) => (b.tipo === 'producto' ? [b.fila] : b.filas)).map((f) => ({ d: [f.nombre, f.modelo].filter(Boolean).join(' · '), p: f.precioUnitario })),
        // Las líneas del Cotizador de custodia llevan sus parámetros (km, personal, vehículo…): se heredan en Contabilidad.
        ...calc.custodias.map((c, i) => ({ d: c.descripcion, p: c.precioUnitario, entrada: lineasCustodia[i]?.entrada })),
      ];
      const { base, subtotal } = calc.totales;
      const factor = base > 0 ? subtotal / base : 1;
      for (const l of lineas) {
        if (esDeCustodia(l.d)) {
          salida.push({
            clienteId: fila.clienteId, cotizacion: q.quoteNumber, fecha: fila.fecha, descripcion: l.d, precio: Math.round(l.p * factor * 100) / 100,
            quoteId: q.id, cliente: fila.cliente ?? undefined, oportunidad: fila.opId ? { id: fila.opId, titulo: fila.opTitulo || `Oportunidad ${fila.opId}` } : null,
            ...(l.entrada ? { entrada: l.entrada } : {}),
          });
        }
      }
    }
    return salida;
  }

  /**
   * Km reales del viaje para precargar el cotizador (lo que dejó el celular del custodio; si no, la ruta planificada).
   * Sin datos = null y Contabilidad los escribe. Si algo de esas tablas falla, tampoco se bloquea el cotizador.
   */
  async kmDeViaje(companyId: number, custodiaId: number): Promise<KmViaje | null> {
    const v = await this.prisma.custodia.findFirst({
      where: { id: custodiaId, companyId },
      select: { id: true, rutaId: true, fechaHoraSalida: true, fechaHoraLlegada: true },
    });
    if (!v) throw new NotFoundException('Ese viaje ya no existe.');
    const datos = await this.datosDeRecorrido(companyId, [v], true);
    return datos.get(v.id)?.km ?? null;
  }

  /**
   * Km y punto de salida de varios viajes a la vez (hoja de cobro y cotizador). Orden de los km: el recorrido automático del
   * celular; si no, la distancia POR CARRETERA (servicio de rutas que ya usa el Cotizador de Ventas) entre la salida fija
   * del viaje o del cliente y el último punto marcado en campo o el final de la ruta planificada.
   * La lista (esperar = false) NUNCA espera al servicio de rutas: usa la distancia ya guardada en «ContabDistanciaCarretera»
   * y, si no está, la línea recta marcada como «se afinará» y la pide en segundo plano para la próxima vez. Al abrir un
   * viaje (esperar = true) sí se espera hasta 8 s y se guarda.
   */
  private async datosDeRecorrido(
    companyId: number,
    viajes: { id: number; rutaId: number | null; fechaHoraSalida: Date | null; fechaHoraLlegada: Date | null }[],
    esperar = false,
  ): Promise<Map<number, { km: KmViaje | null; salida: SalidaViaje | null; sinKm?: string }>> {
    const res = new Map<number, { km: KmViaje | null; salida: SalidaViaje | null; sinKm?: string }>();
    if (viajes.length === 0) return res;
    const ids = viajes.map((v) => v.id);
    const rutaIds = [...new Set(viajes.map((v) => v.rutaId).filter((x): x is number => !!x))];
    let puntos: (PuntoGps & { custodiaId: number })[] = [];
    let rutas: { rutaId: number; lat: number; lng: number }[] = [];
    try {
      [puntos, rutas] = await Promise.all([
        this.prisma.$queryRaw<(PuntoGps & { custodiaId: number })[]>`
          SELECT "custodiaId", "lat", "lng", "tomadaEn" AS "en", "precisionM", CASE WHEN "origen" = 'AUTO' THEN 'UBICACION' ELSE 'MARCA' END AS "clase" FROM "CustodiaUbicacion" WHERE "custodiaId" = ANY(${ids}::int[])
          UNION ALL
          SELECT "custodiaId", "lat", "lng", "ocurridoEn", "precisionM", 'MARCA' FROM "CustodiaEvento" WHERE "custodiaId" = ANY(${ids}::int[]) AND "lat" IS NOT NULL AND "lng" IS NOT NULL
          UNION ALL
          SELECT "custodiaId", "lat", "lng", "tomadaEn", "precisionM", 'MARCA' FROM "CustodiaFoto" WHERE "custodiaId" = ANY(${ids}::int[]) AND "borradaEn" IS NULL AND "lat" IS NOT NULL AND "lng" IS NOT NULL
          LIMIT 200000`,
        rutaIds.length
          ? this.prisma.$queryRaw<{ rutaId: number; lat: number; lng: number }[]>`
              SELECT "rutaId", "lat", "lng" FROM "CustodiaRutaPunto" WHERE "rutaId" = ANY(${rutaIds}::int[]) AND "lat" IS NOT NULL AND "lng" IS NOT NULL ORDER BY "rutaId", "orden"`
          : Promise.resolve([]),
      ]);
    } catch (err) {
      this.logger.warn(`No se pudieron leer los recorridos de los viajes: ${(err as Error).message}`);
    }
    const salidas = await this.salidasDe(companyId, ids);
    // Primero lo propio de cada viaje; luego, de una vez, las distancias por carretera ya guardadas.
    const pasos = viajes.map((v) => {
      const suyos = puntos.filter((p) => p.custodiaId === v.id);
      const ruta = v.rutaId ? rutas.filter((r) => r.rutaId === v.rutaId) : [];
      const salida = salidas.get(v.id) ?? null;
      const km = kmDeViaje(suyos, ruta, v.fechaHoraSalida, v.fechaHoraLlegada);
      const ext = km?.fuente === 'RECORRIDO' ? null : extremosDeViaje(suyos, ruta, salida?.punto ?? null);
      return { v, salida, km, ext, clave: ext ? claveCarretera(ext.a, ext.b) : null, sinKm: sinKmPorque(suyos) };
    });
    const claves = [...new Set(pasos.map((x) => x.clave).filter((c): c is string => !!c))];
    const guardadas = new Map<string, number>();
    if (claves.length) {
      try {
        const filas = await this.prisma.$queryRaw<{ clave: string; km: number }[]>`
          SELECT "clave", "km" FROM "ContabDistanciaCarretera" WHERE "clave" = ANY(${claves}::text[])`;
        for (const f of filas) guardadas.set(f.clave, f.km);
      } catch (err) {
        this.logger.warn(`No se pudieron leer las distancias guardadas: ${(err as Error).message}`);
      }
    }
    const faltan: { a: { lat: number; lng: number }; b: { lat: number; lng: number }; clave: string }[] = [];
    for (const x of pasos) {
      let km = x.km;
      if (x.ext && x.clave) {
        const desde = x.salida?.punto ? { desde: x.salida.nombre } : {};
        let carretera = guardadas.get(x.clave) ?? null;
        if (carretera === null && esperar) carretera = await this.kmPorCarretera(x.ext.a, x.ext.b, x.clave, 8000);
        if (carretera !== null) km = { km: carretera, fuente: 'CARRETERA', puntos: 2, ...desde };
        else {
          if (!faltan.some((f) => f.clave === x.clave)) faltan.push({ ...x.ext, clave: x.clave });
          km = km ? { ...km, pendiente: true } : { km: kmRecta(x.ext.a, x.ext.b), fuente: 'MARCAS', puntos: 2, pendiente: true };
        }
      }
      res.set(x.v.id, { km, salida: x.salida, ...(km ? {} : { sinKm: x.sinKm }) });
    }
    // Sin esperar: lo que falte se pide en segundo plano y queda guardado para la próxima vez que se abra la lista.
    if (faltan.length && !esperar) void this.pedirEnSegundoPlano(faltan);
    return res;
  }

  private readonly pidiendo = new Set<string>();

  private async pedirEnSegundoPlano(lista: { a: { lat: number; lng: number }; b: { lat: number; lng: number }; clave: string }[]) {
    for (const x of lista.slice(0, 30)) {
      if (this.pidiendo.has(x.clave)) continue;
      this.pidiendo.add(x.clave);
      try {
        await this.kmPorCarretera(x.a, x.b, x.clave, 20_000);
      } finally {
        this.pidiendo.delete(x.clave);
      }
    }
  }

  /** Distancia por carretera con el servicio de rutas del Cotizador de Ventas, guardada para no repetirla; null si no responde a tiempo. */
  private async kmPorCarretera(a: { lat: number; lng: number }, b: { lat: number; lng: number }, clave: string, esperaMs: number): Promise<number | null> {
    try {
      const rutas = this.moduleRef.get(VentasUbicacionesService, { strict: false });
      const r = await Promise.race([
        rutas.ruta(String(a.lat), String(a.lng), String(b.lat), String(b.lng)),
        new Promise<null>((ok) => setTimeout(() => ok(null), esperaMs)),
      ]);
      if (!r || !(r.km > 0)) return null;
      await this.prisma.$executeRaw`
        INSERT INTO "ContabDistanciaCarretera" ("clave", "km") VALUES (${clave}, ${r.km})
        ON CONFLICT ("clave") DO UPDATE SET "km" = EXCLUDED."km", "calculadaEn" = now()`.catch((err) => this.logger.warn(`No se pudo guardar la distancia: ${(err as Error).message}`));
      return r.km;
    } catch (err) {
      this.logger.warn(`Sin distancia por carretera para el cotizador: ${(err as Error).message}`);
      return null;
    }
  }

  /**
   * Salida de cada viaje: la dirección fija elegida en el viaje o, si no eligió, la dirección por defecto de su cliente
   * (Custodias → Clientes → «Direcciones de salida»); si no, la dirección escrita. Si esas tablas aún no existen, nada.
   */
  private async salidasDe(companyId: number, ids: number[]): Promise<Map<number, SalidaViaje>> {
    const m = new Map<number, SalidaViaje>();
    try {
      const filas = await this.prisma.$queryRaw<{
        id: number; direccionSalida: string; salidaLat: number | null; salidaLng: number | null;
        dNombre: string | null; dDireccion: string | null; dLat: number | null; dLng: number | null;
        pNombre: string | null; pDireccion: string | null; pLat: number | null; pLng: number | null;
      }[]>`
        SELECT c."id", c."direccionSalida", c."salidaLat", c."salidaLng",
               d."nombre" AS "dNombre", d."direccion" AS "dDireccion", d."lat" AS "dLat", d."lng" AS "dLng",
               p."nombre" AS "pNombre", p."direccion" AS "pDireccion", p."lat" AS "pLat", p."lng" AS "pLng"
        FROM "Custodia" c
        LEFT JOIN "CustodiaClienteDireccion" d ON d."id" = c."salidaDireccionId" AND d."companyId" = c."companyId"
        LEFT JOIN LATERAL (
          SELECT x."nombre", x."direccion", x."lat", x."lng" FROM "CustodiaClienteDireccion" x
          WHERE x."companyId" = c."companyId" AND x."clienteId" = c."clienteId" AND x."porDefecto" AND x."quitadaEn" IS NULL
          ORDER BY x."orden" LIMIT 1
        ) p ON c."salidaDireccionId" IS NULL AND COALESCE(c."direccionSalida", '') = ''
        WHERE c."companyId" = ${companyId} AND c."id" = ANY(${ids}::int[])`;
      const punto = (lat: number | null, lng: number | null) => (lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null);
      for (const f of filas) {
        if (f.dNombre) {
          m.set(f.id, { nombre: f.dNombre, texto: `${f.dNombre} (${f.dDireccion})`, fuente: 'salida fija del cliente elegida en el viaje', punto: punto(f.salidaLat, f.salidaLng) ?? punto(f.dLat, f.dLng) });
        } else if (f.pNombre) {
          m.set(f.id, { nombre: f.pNombre, texto: `${f.pNombre} (${f.pDireccion})`, fuente: 'salida por defecto del cliente', punto: punto(f.pLat, f.pLng) });
        } else if (f.direccionSalida?.trim() || punto(f.salidaLat, f.salidaLng)) {
          m.set(f.id, { nombre: f.direccionSalida.trim() || 'la salida', texto: f.direccionSalida.trim(), fuente: 'dirección de salida escrita en el viaje', punto: punto(f.salidaLat, f.salidaLng) });
        }
      }
    } catch (err) {
      this.logger.warn(`No se pudieron leer las direcciones de salida: ${(err as Error).message}`);
    }
    return m;
  }

  /** Borrador «Calculado con el cotizador» de los viajes sin precio (o lo que falta para calcularlo). */
  private async borradoresDeCotizador(
    companyId: number,
    viajes: { id: number; rutaId: number | null; tipoCustodia: unknown; ciudadSalida: string | null; ciudadLlegada: string | null;
      choferName: string | null; custodio1Name: string | null; custodio2Name: string | null; custodio3Name: string | null; custodio4Name: string | null;
      fechaHoraSalida: Date | null; fechaHoraLlegada: Date | null; createdAt: Date }[],
    novedades: Map<number, { kmExtra: number | null; espera: number | null }>,
  ): Promise<Map<number, { sugerencia: Sugerencia | null; faltan: string[] }>> {
    const res = new Map<number, { sugerencia: Sugerencia | null; faltan: string[] }>();
    if (viajes.length === 0) return res;
    try {
      const tarifas = await this.moduleRef.get(CotizadorCustodiaService, { strict: false }).tarifas(companyId);
      const recorridos = await this.datosDeRecorrido(companyId, viajes);
      for (const v of viajes) {
        const r = recorridos.get(v.id);
        const horas = v.fechaHoraSalida && v.fechaHoraLlegada ? Math.max(0, Math.round((v.fechaHoraLlegada.getTime() - v.fechaHoraSalida.getTime()) / 360_000) / 10) : 0;
        res.set(v.id, sugerenciaAutomatica({
          tipo: String(v.tipoCustodia),
          // La tarifa de pago que regía el día del viaje.
          fecha: diaEcuador(fechaDeViaje(v)),
          ciudadSalida: v.ciudadSalida,
          ciudadLlegada: v.ciudadLlegada,
          origenTexto: r?.salida?.texto || v.ciudadSalida || '',
          origenFuente: r?.salida?.fuente ?? '',
          custodios: [v.custodio1Name, v.custodio2Name, v.custodio3Name, v.custodio4Name].filter((n) => n?.trim()).length,
          chofer: !!v.choferName?.trim(),
          dias: diasDeViaje(v),
          horas,
          kmExtra: novedades.get(v.id)?.kmExtra ?? null,
          horasEspera: novedades.get(v.id)?.espera ?? null,
          km: r?.km ?? null,
          sinKm: r?.sinKm,
        }, tarifas));
      }
    } catch (err) {
      this.logger.warn(`No se pudo calcular el borrador con el cotizador: ${(err as Error).message}`);
    }
    return res;
  }

  /** { entrada } del cotizador, limpia con la misma regla de Ventas; null si no vino o no es válida (no impide guardar). */
  private cotizadorDe(raw: unknown): { entrada: EntradaCustodia; precioSinIva: number | null; extrasLibres: ExtraLibre[]; calculadoEn: string } | null {
    if (!raw || typeof raw !== 'object') return null;
    const r = raw as { entrada?: unknown; precioSinIva?: unknown; extrasLibres?: unknown };
    try {
      const precio = Number(r.precioSinIva);
      return { entrada: limpiarEntrada(r.entrada), precioSinIva: Number.isFinite(precio) ? precio : null, extrasLibres: extrasLibresDe(r.extrasLibres), calculadoEn: new Date().toISOString() };
    } catch {
      return null;
    }
  }

  private async quien(userId: number): Promise<string> {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } });
    return u?.fullName ?? 'Usuario';
  }

  private numeroOpcional(v: unknown, que: string): number | null | undefined {
    if (v === undefined) return undefined;
    if (v === null || v === '') return null;
    const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > 1_000_000) throw new BadRequestException(`${que} debe ser un monto entre 0 y 1.000.000.`);
    return redondear(n);
  }

  private idsDe(v: unknown): number[] {
    const ids = [...new Set((Array.isArray(v) ? v : []).filter((n): n is number => Number.isInteger(n)))];
    if (ids.length === 0) throw new BadRequestException('Elige al menos un viaje.');
    if (ids.length > 300) throw new BadRequestException('Son demasiados viajes a la vez (máximo 300).');
    return ids;
  }

  /**
   * Pone o ajusta el precio de uno o varios viajes (un lote). Con cambios de precio el motivo es obligatorio y queda en la
   * bitácora de cada viaje. `precioBase` null borra el precio. Un viaje ya facturado no se puede cambiar.
   */
  async guardarPrecios(
    companyId: number, userId: number,
    body: { custodiaIds?: unknown; precioBase?: unknown; precioExtras?: unknown; extrasDetalle?: unknown; notaConta?: unknown; motivo?: unknown; cotizador?: unknown },
  ) {
    const ids = this.idsDe(body?.custodiaIds);
    const base = this.numeroOpcional(body?.precioBase, 'El valor base');
    const extras = this.numeroOpcional(body?.precioExtras, 'El valor de los adicionales');
    if (base !== undefined && base !== null && !(base > 0)) throw new BadRequestException('El precio debe ser mayor que $0.');
    const detalle = body?.extrasDetalle === undefined ? undefined : String(body.extrasDetalle ?? '').trim().slice(0, 300);
    const nota = body?.notaConta === undefined ? undefined : String(body.notaConta ?? '').trim().slice(0, 500);
    if (base === undefined && extras === undefined && detalle === undefined && nota === undefined) throw new BadRequestException('No hay nada que guardar.');
    if ((extras ?? 0) > 0 && detalle !== undefined && !detalle) throw new BadRequestException('Escribe qué se cobra en los adicionales (sale en la factura).');
    const cambiaPrecio = base !== undefined || extras !== undefined || detalle !== undefined;
    const motivo = motivoValido(body?.motivo);
    // Parámetros del cotizador con que se calculó el valor base (limpios como en Ventas); se guardan con el precio para que
    // el siguiente viaje parecido los herede. Un valor base escrito a mano los borra: ya no describen ese precio.
    const cotizador = this.cotizadorDe(body?.cotizador);
    if (cambiaPrecio && !motivo) throw new BadRequestException('Escribe el motivo del precio o del ajuste (mínimo 3 letras).');

    const actuales = await this.prisma.$queryRaw<{ id: number; facturaId: number | null; precioBase: string | null; precioExtras: string | null; extrasDetalle: string | null; notaConta: string | null }[]>`
      SELECT c."id", fv."facturaId", p."precioBase"::text AS "precioBase", p."precioExtras"::text AS "precioExtras", p."extrasDetalle", p."notaConta"
      FROM "Custodia" c LEFT JOIN "ContabCobroViaje" p ON p."custodiaId" = c."id" LEFT JOIN "ContabFacturaViaje" fv ON fv."custodiaId" = c."id"
      WHERE c."companyId" = ${companyId} AND c."estado"::text = 'LLEGO' AND c."id" = ANY(${ids}::int[])`;
    if (actuales.length !== ids.length) throw new BadRequestException('Algún viaje no existe o todavía no llegó. Actualiza la lista.');
    if (cambiaPrecio && actuales.some((a) => a.facturaId)) throw new BadRequestException('Algún viaje ya está facturado: su precio no se cambia. Quítalo de la selección.');

    const nombre = await this.quien(userId);
    await this.prisma.$transaction(async (tx) => {
      for (const a of actuales) {
        const nuevaBase = base === undefined ? num(a.precioBase) : base;
        const nuevosExtras = extras === undefined ? num(a.precioExtras) ?? 0 : extras ?? 0;
        const nuevoDetalle = detalle === undefined ? a.extrasDetalle ?? '' : detalle;
        const nuevaNota = nota === undefined ? a.notaConta ?? '' : nota;
        await tx.$executeRaw`
          INSERT INTO "ContabCobroViaje" ("custodiaId", "companyId", "precioBase", "precioExtras", "extrasDetalle", "notaConta", "actualizadoPor", "actualizadoEn")
          VALUES (${a.id}, ${companyId}, ${nuevaBase}, ${nuevosExtras}, ${nuevoDetalle}, ${nuevaNota}, ${userId}, now())
          ON CONFLICT ("custodiaId") DO UPDATE SET "precioBase" = ${nuevaBase}, "precioExtras" = ${nuevosExtras},
            "extrasDetalle" = ${nuevoDetalle}, "notaConta" = ${nuevaNota}, "actualizadoPor" = ${userId}, "actualizadoEn" = now()`;
        if (base !== undefined) {
          const json = cotizador ? JSON.stringify(cotizador) : null;
          await tx.$executeRaw`UPDATE "ContabCobroViaje" SET "cotizador" = ${json}::jsonb WHERE "custodiaId" = ${a.id}`;
        }
        const cambios: { campo: string; antes: string; despues: string }[] = [];
        if (base !== undefined && nuevaBase !== num(a.precioBase)) cambios.push({ campo: 'Valor base', antes: textoMonto(num(a.precioBase)), despues: textoMonto(nuevaBase) });
        if (extras !== undefined && nuevosExtras !== (num(a.precioExtras) ?? 0)) cambios.push({ campo: 'Adicionales', antes: textoMonto(num(a.precioExtras) ?? 0), despues: textoMonto(nuevosExtras) });
        if (detalle !== undefined && nuevoDetalle !== (a.extrasDetalle ?? '')) cambios.push({ campo: 'Detalle de adicionales', antes: a.extrasDetalle ?? '', despues: nuevoDetalle });
        if (nota !== undefined && nuevaNota !== (a.notaConta ?? '')) cambios.push({ campo: 'Nota de Contabilidad', antes: a.notaConta ?? '', despues: nuevaNota });
        // Se revisó el viaje aunque el precio quede igual (p. ej. «la espera ya estaba incluida»): queda anotado con su motivo.
        if (!cambios.length && cambiaPrecio) cambios.push({ campo: 'Precio revisado (sin cambios)', antes: textoMonto(nuevaBase), despues: textoMonto(nuevaBase) });
        for (const c of cambios) {
          await tx.$executeRaw`
            INSERT INTO "ContabCobroViajeLog" ("companyId", "custodiaId", "userId", "userNombre", "campo", "anterior", "nuevo", "motivo")
            VALUES (${companyId}, ${a.id}, ${userId}, ${nombre}, ${c.campo}, ${c.antes}, ${c.despues}, ${motivo ?? ''})`;
        }
      }
    });
    return { ok: true, viajes: actuales.length };
  }

  /**
   * Vincula los viajes elegidos (y los demás sin vincular con el mismo nombre suelto) a un cliente del Directorio: uno que ya
   * existe (`salesClientId`) o uno nuevo con sus datos de facturación. El cliente nuevo se crea con el servicio de Ventas
   * («solo datos»: sin oportunidad de venta) y, si ya hay uno con esa identificación, se usa ese.
   */
  async vincularCliente(
    companyId: number, userId: number,
    body: { custodiaIds?: unknown; salesClientId?: unknown; nuevo?: { razonSocial?: unknown; identificacion?: unknown; tipoIdentificacion?: unknown; correo?: unknown; direccion?: unknown; telefono?: unknown } },
  ) {
    const ids = this.idsDe(body?.custodiaIds);
    const viajes = await this.prisma.custodia.findMany({ where: { companyId, id: { in: ids } }, select: { id: true, cliente: true } });
    if (viajes.length !== ids.length) throw new BadRequestException('Algún viaje no existe. Actualiza la lista.');
    // Antes de crear nada: un viaje facturado no cambia de cliente (mismo bloqueo y mensaje que en Custodias).
    await this.exigirClienteCambiable(companyId, ids, Number.isInteger(body?.salesClientId) ? (body.salesClientId as number) : null);

    let cliente: { id: number; name: string } | null = null;
    let yaExistia = false;
    if (Number.isInteger(body?.salesClientId)) {
      cliente = await this.prisma.salesClient.findFirst({ where: { id: body.salesClientId as number, companyId }, select: { id: true, name: true } });
      if (!cliente) throw new NotFoundException('Ese cliente ya no está en el Directorio. Búscalo de nuevo.');
    } else {
      const n = body?.nuevo ?? {};
      const texto = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
      const razon = texto(n.razonSocial, 160);
      const ident = texto(n.identificacion, 20).replace(/\s+/g, '');
      if (razon.length < 3) throw new BadRequestException('Escribe la razón social del cliente.');
      if (!ident) throw new BadRequestException('Escribe el RUC o la cédula del cliente.');
      const tipo = ['RUC', 'CEDULA', 'PASAPORTE', 'EXTERIOR'].includes(String(n.tipoIdentificacion)) ? String(n.tipoIdentificacion) : inferirTipoId(ident);
      const problema = problemaIdentificacionFiscal(tipo, ident);
      if (problema) throw new BadRequestException(problema);
      const correo = texto(n.correo, 254);
      if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) throw new BadRequestException('El correo de facturación no es válido.');
      const repetido = await this.prisma.salesClient.findFirst({ where: { companyId, ruc: ident }, select: { id: true, name: true } });
      if (repetido) {
        // Ese RUC ya está en el Directorio: se usa ese cliente (no se duplica) y la pantalla lo avisa.
        cliente = repetido;
        yaExistia = true;
      } else {
        const ventas = this.moduleRef.get(VentasClientesService, { strict: false });
        const creado = await ventas.createClient(companyId, userId, {
          name: razon, razonSocial: razon, ruc: ident, tipoIdentificacion: tipo,
          email: correo || undefined, emailFacturacion: correo || undefined,
          address: texto(n.direccion, 300) || undefined, phone: texto(n.telefono, 40) || undefined,
          soloDatos: true,
        });
        cliente = { id: creado.id, name: creado.name };
      }
    }

    // Los elegidos y los demás viajes sin vincular que tienen el mismo nombre suelto (así no hay que vincularlos uno por uno).
    const nombres = [...new Set(viajes.map((v) => normal(v.cliente)).filter(Boolean))];
    const hechos = await this.prisma.$executeRaw`
      UPDATE "Custodia" SET "clienteId" = ${cliente.id}, "cliente" = ${cliente.name}
      WHERE "companyId" = ${companyId}
        AND ("id" = ANY(${ids}::int[]) OR ("clienteId" IS NULL AND lower(regexp_replace(btrim("cliente"), '\\s+', ' ', 'g')) = ANY(${nombres}::text[])
          AND NOT EXISTS (SELECT 1 FROM "ContabFacturaViaje" fv JOIN "ContabFactura" f ON f."id" = fv."facturaId"
                          WHERE fv."custodiaId" = "Custodia"."id" AND f."estado" <> 'ANULADA')))`;
    // Que también se vea en Custodias → Clientes (si la tabla existe; si ya estaba, no se toca).
    await this.prisma.$executeRaw`
      INSERT INTO "CustodiaCliente" ("companyId", "salesClientId", "origen", "quitado", "agregadoPor", "agregadoEn")
      VALUES (${companyId}, ${cliente.id}, 'MANUAL', false, ${userId}, now())
      ON CONFLICT ("companyId", "salesClientId") DO NOTHING`.catch((err) => {
      this.logger.warn(`No se pudo agregar el cliente ${cliente?.id} a la lista de Custodias: ${(err as Error).message}`);
      return 0;
    });
    return { salesClientId: cliente.id, nombre: cliente.name, viajes: hechos, yaExistia };
  }

  async bitacora(companyId: number, custodiaId: number) {
    return this.prisma.$queryRaw<{ id: number; userNombre: string; campo: string; anterior: string; nuevo: string; motivo: string; creadaEn: Date }[]>`
      SELECT "id", "userNombre", "campo", "anterior", "nuevo", "motivo", "creadaEn" FROM "ContabCobroViajeLog"
      WHERE "companyId" = ${companyId} AND "custodiaId" = ${custodiaId} AND "campo" <> 'N.º de factura Isyplus'
      ORDER BY "id" DESC LIMIT 200`;
  }

  /** Valor base, adicionales y su detalle de los viajes dados (los usa la factura de viajes). */
  async preciosDe(companyId: number, ids: number[]): Promise<Map<number, { base: number | null; extras: number; detalle: string }>> {
    if (ids.length === 0) return new Map();
    const f = await this.prisma.$queryRaw<{ custodiaId: number; precioBase: string | null; precioExtras: string | null; extrasDetalle: string | null }[]>`
      SELECT "custodiaId", "precioBase"::text AS "precioBase", "precioExtras"::text AS "precioExtras", "extrasDetalle"
      FROM "ContabCobroViaje" WHERE "companyId" = ${companyId} AND "custodiaId" = ANY(${ids}::int[])`;
    return new Map(f.map((x) => [x.custodiaId, { base: num(x.precioBase), extras: num(x.precioExtras) ?? 0, detalle: x.extrasDetalle ?? '' }]));
  }
}
