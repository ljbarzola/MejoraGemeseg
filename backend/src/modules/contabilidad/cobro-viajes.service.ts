import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PrismaService } from '../../prisma/prisma.service';
import { diaEcuador, dondeFechaViaje, fechaDeViaje, rangoDiasEcuador } from '../../common/utils/viaje-fechas.util';
import { esperaCalculadaHoras } from '../custodias/custodias-inicio.util';
import { leerNovedades, sumaDe, textoNovedades, type NovedadCobro } from '../custodias/custodias-cobro-hechos.util';
import { VentasClientesService } from '../ventas/ventas-clientes.service';
import { inferirTipoId, problemaIdentificacionFiscal } from './facturacion.service';
import { EmisoresService } from './emisores.service';
import { avisosDeCobro, motivoValido, redondear, textoMonto, totalCobro, type AvisoCobro } from './cobro-viajes.util';

const esDia = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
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
        ciudadSalida: true, ciudadLlegada: true, contenedores: true, guia: true, fechaHoraSalida: true, fechaHoraLlegada: true, createdAt: true,
      },
      orderBy: { id: 'asc' },
    });
    if (viajes.length === 0) return [];
    const ids = viajes.map((v) => v.id);
    const [extra, clientes, sugeridas, emisores] = await Promise.all([
      this.prisma.$queryRaw<Fila[]>`
        SELECT c."id", c."horaProgramadaSalida" AS "programada",
               h."esperaHoras"::text AS "esperaHoras", h."kmExtra"::text AS "kmExtra", h."novedades", h."guiaFirmadaManual",
               h."observacionesConta",
               (SELECT COUNT(*)::int FROM "CustodiaFirma" f WHERE f."custodiaId" = c."id" AND f."momento" IN ('SALIDA', 'LLEGADA')) AS "firmas",
               p."precioBase"::text AS "precioBase", p."precioExtras"::text AS "precioExtras", p."extrasDetalle", p."notaConta",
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
    ]);
    const nombreEmisor = new Map(emisores.map((x) => [x.id, x.nombre]));
    const porId = new Map(extra.map((e) => [e.id, e]));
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
      };
    });
    // Filtro de empresas de la cabecera de Contabilidad: «Por asignar» se ve siempre.
    return filas.filter((f) => !emisorIds || f.emisorSugeridoId === null || emisorIds.includes(f.emisorSugeridoId));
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
    body: { custodiaIds?: unknown; precioBase?: unknown; precioExtras?: unknown; extrasDetalle?: unknown; notaConta?: unknown; motivo?: unknown },
  ) {
    const ids = this.idsDe(body?.custodiaIds);
    const base = this.numeroOpcional(body?.precioBase, 'El valor base');
    const extras = this.numeroOpcional(body?.precioExtras, 'El valor de los adicionales');
    const detalle = body?.extrasDetalle === undefined ? undefined : String(body.extrasDetalle ?? '').trim().slice(0, 300);
    const nota = body?.notaConta === undefined ? undefined : String(body.notaConta ?? '').trim().slice(0, 500);
    if (base === undefined && extras === undefined && detalle === undefined && nota === undefined) throw new BadRequestException('No hay nada que guardar.');
    if ((extras ?? 0) > 0 && detalle !== undefined && !detalle) throw new BadRequestException('Escribe qué se cobra en los adicionales (sale en la factura).');
    const cambiaPrecio = base !== undefined || extras !== undefined || detalle !== undefined;
    const motivo = motivoValido(body?.motivo);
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
        AND ("id" = ANY(${ids}::int[]) OR ("clienteId" IS NULL AND lower(regexp_replace(btrim("cliente"), '\\s+', ' ', 'g')) = ANY(${nombres}::text[])))`;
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
