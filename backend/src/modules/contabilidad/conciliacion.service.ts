import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CONCILIACION_DDL } from './conciliacion.schema';
import { normalizarLecturaExtracto } from './extracto-lector.util';
import {
  TIPOS_PAREJA, aTexto, esEntrada, extraerMovimientos, huellaMovimiento, leerMatriz, montoIgual, normalizarMapeo,
  proponerCoincidencias, sugerirMapeo, type Mapeo, type MovimientoLeido, type MovimientoParaPareja, type Propuesta, type TipoPareja, type UnidadPareja,
} from './conciliacion.util';
import { asegurarEsquemaContabilidad } from './emisores.schema';
import { EmisoresService } from './emisores.service';
import { GastosService } from './gastos.service';
import { TIPO_CARGO_BANCO } from './gastos.util';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const MARGEN_DIAS = 45;
const sumarDias = (dia: string, n: number) => {
  const d = new Date(`${dia}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

interface MovFila {
  id: number; extractoId: number; fila: number; fecha: string; descripcion: string; referencia: string; monto: number;
  estado: 'PENDIENTE' | 'CONCILIADO' | 'SIN_PAREJA'; nota: string; conciliadoAt: string | null;
  notaLibre: string | null; notaAutor: string | null; notaAt: string | null;
}

export const ETIQUETA_TIPO: Record<TipoPareja, string> = {
  COBRO: 'Cobro de factura', PAGO_GASTO: 'Pago a proveedor', PAGO_CUSTODIA: 'Pago de custodia', REPOSICION_CAJA: 'Reposición de caja chica',
};

/**
 * Conciliación bancaria (2026-12-09): se sube el estado de cuenta, se proponen coincidencias con los cobros (créditos) y con
 * los pagos (débitos: proveedores, personal de custodia y reposiciones de caja chica) y se confirman o corrigen a mano.
 * Contabilidad solo LEE esos cobros y pagos: la conciliación es un emparejamiento aparte que se puede deshacer.
 */
@Injectable()
export class ConciliacionService implements OnModuleInit {
  private readonly logger = new Logger(ConciliacionService.name);

  constructor(private readonly prisma: PrismaService, private readonly emisores: EmisoresService, private readonly gastos: GastosService) {}

  async onModuleInit() {
    try {
      await asegurarEsquemaContabilidad(this.prisma);
    } catch (err) {
      this.logger.warn(`No se pudieron asegurar las tablas de Conciliación: ${(err as Error).message}`);
    }
  }

  // ───────────── Subir el archivo ─────────────

  /** Lee el archivo sin guardar nada: devuelve las primeras filas y una sugerencia de qué columna es cada dato. */
  async vistaPrevia(buffer: Buffer | undefined) {
    const matriz = await leerMatriz(buffer as Buffer);
    const columnas = Math.max(...matriz.slice(0, 200).map((f) => f.length), 1);
    return {
      totalFilas: matriz.length,
      columnas,
      filas: matriz.slice(0, 14).map((f) => Array.from({ length: columnas }, (_, i) => aTexto(f[i] ?? null).slice(0, 80))),
      mapeoSugerido: sugerirMapeo(matriz),
    };
  }

  async importar(
    companyId: number, userId: number, buffer: Buffer | undefined,
    mapeoIn: Partial<Mapeo> | undefined, meta: { nombre?: string; banco?: string; cuenta?: string; emisorId?: unknown },
  ) {
    // Cada estado de cuenta es de UNA empresa (su cuenta bancaria): obligatoria y validada contra la cuenta de la sesión.
    const emisor = await this.emisores.exigir(companyId, meta.emisorId);
    const matriz = await leerMatriz(buffer as Buffer);
    const columnas = Math.max(...matriz.slice(0, 200).map((f) => f.length), 1);
    const mapeo = normalizarMapeo(mapeoIn, columnas);
    const { movimientos, ignoradas } = extraerMovimientos(matriz, mapeo);
    if (!movimientos.length) {
      throw new BadRequestException('No se encontró ningún movimiento con ese mapeo de columnas. Revisa la fila de títulos y las columnas de fecha y monto.');
    }
    return this.guardarMovimientos(companyId, userId, movimientos, meta, ignoradas, emisor.id);
  }

  /**
   * Importa lo que el usuario revisó en la vista previa (estado de cuenta leído con IA): se valida y se limpia todo en el servidor,
   * igual que un Excel. Nada se guarda antes de esta llamada.
   */
  async importarRevisado(
    companyId: number, userId: number,
    body: { movimientos?: unknown; nombre?: string; banco?: string; cuenta?: string; emisorId?: unknown },
  ) {
    const emisor = await this.emisores.exigir(companyId, body?.emisorId);
    const lectura = normalizarLecturaExtracto({ movimientos: body?.movimientos });
    if (!lectura.movimientos.length) throw new BadRequestException('No hay movimientos válidos para importar. Cada fila necesita fecha y un monto distinto de cero.');
    const movimientos: MovimientoLeido[] = lectura.movimientos.map((m, i) => ({ ...m, fila: i + 1 }));
    return this.guardarMovimientos(companyId, userId, movimientos, body, [], emisor.id);
  }

  private async guardarMovimientos(
    companyId: number, userId: number, movimientos: MovimientoLeido[],
    meta: { nombre?: string; banco?: string; cuenta?: string }, ignoradas: { fila: number; motivo: string }[], emisorId: number,
  ) {
    const fechas = movimientos.map((m) => m.fecha).sort();
    const nombre = (meta.nombre ?? '').trim().slice(0, 200);
    const banco = (meta.banco ?? '').trim().slice(0, 100);
    const cuenta = (meta.cuenta ?? '').trim().slice(0, 60);
    const repetidos = new Map<string, number>();
    const r = await this.prisma.$transaction(async (tx) => {
      const [{ id }] = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "ContabExtracto" ("companyId", "emisorId", "nombre", "banco", "cuenta", "desde", "hasta", "createdBy")
        VALUES (${companyId}, ${emisorId}, ${nombre}, ${banco}, ${cuenta}, ${fechas[0]}::date, ${fechas[fechas.length - 1]}::date, ${userId}) RETURNING "id"`;
      let nuevos = 0;
      for (const m of movimientos) {
        const base = `${m.fecha}|${m.monto}|${m.referencia}|${m.descripcion}`;
        const ordinal = repetidos.get(base) ?? 0;
        repetidos.set(base, ordinal + 1);
        const huella = huellaMovimiento(m, ordinal);
        const ins = await tx.$executeRaw`
          INSERT INTO "ContabExtractoMov" ("companyId", "emisorId", "extractoId", "fila", "fecha", "descripcion", "referencia", "monto", "huella")
          VALUES (${companyId}, ${emisorId}, ${id}, ${m.fila}, ${m.fecha}::date, ${m.descripcion}, ${m.referencia}, ${m.monto}, ${huella})
          ON CONFLICT ("companyId", "huella") DO NOTHING`;
        nuevos += ins;
      }
      if (nuevos === 0) throw new BadRequestException('Todos esos movimientos ya estaban importados. No se creó nada.');
      return { id, nuevos };
    });
    return {
      extractoId: r.id,
      importados: r.nuevos,
      yaExistian: movimientos.length - r.nuevos,
      ignoradas: ignoradas.length,
      ejemplosIgnoradas: ignoradas.slice(0, 5),
    };
  }

  // ───────────── Lista y detalle ─────────────

  async listarExtractos(companyId: number, emisorIds?: number[]) {
    return this.prisma.$queryRaw<unknown[]>`
      SELECT e."id", e."emisorId", COALESCE(em."nombre", '') AS "emisorNombre", e."nombre", e."banco", e."cuenta", e."desde"::text AS "desde", e."hasta"::text AS "hasta", e."createdAt"::text AS "createdAt",
        COUNT(m."id")::int AS "movimientos",
        COUNT(m."id") FILTER (WHERE m."estado" = 'CONCILIADO')::int AS "conciliados",
        COUNT(m."id") FILTER (WHERE m."estado" = 'PENDIENTE')::int AS "pendientes",
        COUNT(m."id") FILTER (WHERE m."estado" = 'SIN_PAREJA')::int AS "sinPareja"
      FROM "ContabExtracto" e LEFT JOIN "ContabExtractoMov" m ON m."extractoId" = e."id" LEFT JOIN "ContabEmisor" em ON em."id" = e."emisorId"
      WHERE e."companyId" = ${companyId} AND (${emisorIds ?? null}::int[] IS NULL OR e."emisorId" = ANY(${emisorIds ?? null}::int[]))
      GROUP BY e."id", em."nombre" ORDER BY e."createdAt" DESC, e."id" DESC`;
  }

  /** Cobros y pagos que todavía no están emparejados, en el rango de fechas (con margen). */
  private async unidadesLibres(companyId: number, emisorId: number | null, desde: string, hasta: string): Promise<UnidadPareja[]> {
    // Solo cobros y pagos de la MISMA empresa del estado de cuenta: las empresas no se cruzan.
    const d = sumarDias(desde, -MARGEN_DIAS);
    const h = sumarDias(hasta, MARGEN_DIAS);
    const libre = (tipo: TipoPareja, col: string) =>
      Prisma.sql`NOT EXISTS (SELECT 1 FROM "ContabConciliacion" k WHERE k."companyId" = ${companyId} AND k."tipo" = ${tipo} AND k."parejaId" = ${Prisma.raw(col)})`;
    const cobros = await this.prisma.$queryRaw<{ id: number; fecha: string; monto: number; referencia: string; numero: string | null; cliente: string }[]>`
      SELECT c."id", c."fecha"::text AS "fecha", c."monto"::float8 AS "monto", c."referencia", f."numero", f."clienteNombre" AS "cliente"
      FROM "ContabCobro" c JOIN "ContabFactura" f ON f."id" = c."facturaId"
      WHERE c."companyId" = ${companyId} AND c."emisorId" IS NOT DISTINCT FROM ${emisorId}::int AND c."forma" <> 'RETENCION' AND c."fecha" BETWEEN ${d}::date AND ${h}::date AND ${libre('COBRO', 'c."id"')}`;
    const gastos = await this.prisma.$queryRaw<{ id: number; fecha: string; monto: number; referencia: string; numero: string; proveedor: string; comercial: string }[]>`
      SELECT g."id", g."fecha"::text AS "fecha", g."monto"::float8 AS "monto", g."referencia", ga."numero", p."razonSocial" AS "proveedor", p."nombreComercial" AS "comercial"
      FROM "ContabPagoGasto" g JOIN "ContabGasto" ga ON ga."id" = g."gastoId" JOIN "ContabProveedor" p ON p."id" = ga."proveedorId"
      WHERE g."companyId" = ${companyId} AND g."emisorId" IS NOT DISTINCT FROM ${emisorId}::int AND g."medio" <> 'EFECTIVO' AND g."fecha" BETWEEN ${d}::date AND ${h}::date AND ${libre('PAGO_GASTO', 'g."id"')}`;
    const custodias = await this.prisma.$queryRaw<{ ids: number[]; monto: number; fecha: string; persona: string; referencia: string; viajes: number }[]>`
      SELECT array_agg(p."id" ORDER BY p."id") AS "ids", SUM(p."total")::float8 AS "monto", p."pagadoEn"::text AS "fecha", p."persona",
        COALESCE(p."referencia", '') AS "referencia", COUNT(*)::int AS "viajes"
      FROM "ContabPagoCustodia" p
      WHERE p."companyId" = ${companyId} AND p."emisorId" IS NOT DISTINCT FROM ${emisorId}::int AND p."total" > 0 AND p."pagadoEn" BETWEEN ${d}::date AND ${h}::date AND ${libre('PAGO_CUSTODIA', 'p."id"')}
      GROUP BY p."clave", p."persona", p."pagadoEn", COALESCE(p."referencia", '')`;
    const reposiciones = await this.prisma.$queryRaw<{ id: number; fecha: string; monto: number; referencia: string; numero: number; caja: string }[]>`
      SELECT r."id", r."fecha"::text AS "fecha", r."total"::float8 AS "monto", r."referencia", r."numero", c."nombre" AS "caja"
      FROM "ContabCajaChicaReposicion" r JOIN "ContabCajaChica" c ON c."id" = r."cajaId"
      WHERE r."companyId" = ${companyId} AND r."emisorId" IS NOT DISTINCT FROM ${emisorId}::int AND r."medio" <> 'EFECTIVO' AND r."fecha" BETWEEN ${d}::date AND ${h}::date AND ${libre('REPOSICION_CAJA', 'r."id"')}`;
    return [
      ...cobros.map<UnidadPareja>((c) => ({
        clave: `COBRO:${c.id}`, tipo: 'COBRO', ids: [c.id], monto: r2(c.monto), fecha: c.fecha, referencia: c.referencia,
        etiqueta: `Factura ${c.numero ?? 's/n'} · ${c.cliente}`, nombres: [c.cliente],
      })),
      ...gastos.map<UnidadPareja>((g) => ({
        clave: `PAGO_GASTO:${g.id}`, tipo: 'PAGO_GASTO', ids: [g.id], monto: r2(g.monto), fecha: g.fecha, referencia: g.referencia,
        etiqueta: `${g.proveedor} · comprobante ${g.numero}`, nombres: [g.proveedor, g.comercial],
      })),
      ...custodias.map<UnidadPareja>((c) => ({
        clave: `PAGO_CUSTODIA:${c.ids.join('+')}`, tipo: 'PAGO_CUSTODIA', ids: c.ids, monto: r2(c.monto), fecha: c.fecha, referencia: c.referencia,
        etiqueta: `${c.persona} · ${c.viajes} ${c.viajes === 1 ? 'viaje' : 'viajes'}`, nombres: [c.persona],
      })),
      ...reposiciones.map<UnidadPareja>((r) => ({
        clave: `REPOSICION_CAJA:${r.id}`, tipo: 'REPOSICION_CAJA', ids: [r.id], monto: r2(r.monto), fecha: r.fecha, referencia: r.referencia,
        etiqueta: `Reposición n.º ${r.numero} · ${r.caja}`, nombres: [r.caja],
      })),
    ];
  }

  private async movimientos(companyId: number, extractoId: number): Promise<MovFila[]> {
    return this.prisma.$queryRaw<MovFila[]>`
      SELECT m."id", m."extractoId", m."fila", m."fecha"::text AS "fecha", m."descripcion", m."referencia", m."monto"::float8 AS "monto",
        m."estado", m."nota", m."conciliadoAt"::text AS "conciliadoAt",
        m."notaLibre", u."fullName" AS "notaAutor", m."notaAt"::text AS "notaAt"
      FROM "ContabExtractoMov" m LEFT JOIN "User" u ON u."id" = m."notaPor"
      WHERE m."companyId" = ${companyId} AND m."extractoId" = ${extractoId}
      ORDER BY m."fecha", m."id"`;
  }

  /** Etiquetas de lo ya emparejado, para mostrarlo en la lista. */
  private async parejasDe(companyId: number, movIds: number[]) {
    if (!movIds.length) return new Map<number, { tipo: TipoPareja; etiqueta: string; ids: number[]; monto: number }[]>();
    const links = await this.prisma.$queryRaw<{ movId: number; tipo: TipoPareja; parejaId: number; monto: number }[]>`
      SELECT "movId", "tipo", "parejaId", "monto"::float8 AS "monto" FROM "ContabConciliacion"
      WHERE "companyId" = ${companyId} AND "movId" = ANY(${movIds}::int[]) ORDER BY "id"`;
    const idsDe = (t: TipoPareja) => links.filter((l) => l.tipo === t).map((l) => l.parejaId);
    const etq = new Map<string, string>();
    const cobros = idsDe('COBRO');
    if (cobros.length) {
      for (const c of await this.prisma.$queryRaw<{ id: number; numero: string | null; cliente: string }[]>`
        SELECT c."id", f."numero", f."clienteNombre" AS "cliente" FROM "ContabCobro" c JOIN "ContabFactura" f ON f."id" = c."facturaId" WHERE c."id" = ANY(${cobros}::int[])`) {
        etq.set(`COBRO:${c.id}`, `Factura ${c.numero ?? 's/n'} · ${c.cliente}`);
      }
    }
    const gastos = idsDe('PAGO_GASTO');
    if (gastos.length) {
      for (const g of await this.prisma.$queryRaw<{ id: number; numero: string; proveedor: string }[]>`
        SELECT g."id", ga."numero", p."razonSocial" AS "proveedor" FROM "ContabPagoGasto" g JOIN "ContabGasto" ga ON ga."id" = g."gastoId"
        JOIN "ContabProveedor" p ON p."id" = ga."proveedorId" WHERE g."id" = ANY(${gastos}::int[])`) {
        etq.set(`PAGO_GASTO:${g.id}`, `${g.proveedor} · comprobante ${g.numero}`);
      }
    }
    const custodias = idsDe('PAGO_CUSTODIA');
    if (custodias.length) {
      for (const c of await this.prisma.$queryRaw<{ id: number; persona: string }[]>`SELECT "id", "persona" FROM "ContabPagoCustodia" WHERE "id" = ANY(${custodias}::int[])`) {
        etq.set(`PAGO_CUSTODIA:${c.id}`, c.persona);
      }
    }
    const repos = idsDe('REPOSICION_CAJA');
    if (repos.length) {
      for (const r of await this.prisma.$queryRaw<{ id: number; numero: number; caja: string }[]>`
        SELECT r."id", r."numero", c."nombre" AS "caja" FROM "ContabCajaChicaReposicion" r JOIN "ContabCajaChica" c ON c."id" = r."cajaId" WHERE r."id" = ANY(${repos}::int[])`) {
        etq.set(`REPOSICION_CAJA:${r.id}`, `Reposición n.º ${r.numero} · ${r.caja}`);
      }
    }
    const salida = new Map<number, { tipo: TipoPareja; etiqueta: string; ids: number[]; monto: number }[]>();
    for (const l of links) {
      const lista = salida.get(l.movId) ?? [];
      const previo = l.tipo === 'PAGO_CUSTODIA' ? lista.find((x) => x.tipo === 'PAGO_CUSTODIA' && x.etiqueta === etq.get(`PAGO_CUSTODIA:${l.parejaId}`)) : undefined;
      if (previo) { previo.ids.push(l.parejaId); previo.monto = r2(previo.monto + l.monto); }
      else lista.push({ tipo: l.tipo, etiqueta: etq.get(`${l.tipo}:${l.parejaId}`) ?? `${ETIQUETA_TIPO[l.tipo]} (ya no existe)`, ids: [l.parejaId], monto: l.monto });
      salida.set(l.movId, lista);
    }
    return salida;
  }

  private propuestaPublica(p: Propuesta | null) {
    if (!p) return null;
    return { clave: p.unidad.clave, tipo: p.unidad.tipo, tipoEtiqueta: ETIQUETA_TIPO[p.unidad.tipo], ids: p.unidad.ids, etiqueta: p.unidad.etiqueta, monto: p.unidad.monto, fecha: p.unidad.fecha, referencia: p.unidad.referencia, puntos: p.puntos, confianza: p.confianza, razones: p.razones };
  }

  async detalle(companyId: number, extractoId: number) {
    const [e] = await this.prisma.$queryRaw<{ id: number; emisorId: number | null; emisorNombre: string; nombre: string; banco: string; cuenta: string; desde: string | null; hasta: string | null; createdAt: string }[]>`
      SELECT x."id", x."emisorId", COALESCE(em."nombre", '') AS "emisorNombre", x."nombre", x."banco", x."cuenta", x."desde"::text AS "desde", x."hasta"::text AS "hasta", x."createdAt"::text AS "createdAt"
      FROM "ContabExtracto" x LEFT JOIN "ContabEmisor" em ON em."id" = x."emisorId" WHERE x."id" = ${extractoId} AND x."companyId" = ${companyId}`;
    if (!e) throw new NotFoundException('Estado de cuenta no encontrado.');
    const movs = await this.movimientos(companyId, extractoId);
    const pendientes = movs.filter((m) => m.estado === 'PENDIENTE');
    let propuestas = new Map<number, { mejor: Propuesta | null; otras: Propuesta[] }>();
    if (pendientes.length && e.desde && e.hasta) {
      const unidades = await this.unidadesLibres(companyId, e.emisorId, e.desde, e.hasta);
      propuestas = proponerCoincidencias(pendientes, unidades);
    }
    const parejas = await this.parejasDe(companyId, movs.filter((m) => m.estado === 'CONCILIADO').map((m) => m.id));
    const abs = (m: MovFila) => Math.abs(m.monto);
    // Entró y salió por separado y el neto: sumar +1.000 y −115 como «$1.115» parecía dinero que entró (revisión 2026-12-22).
    const flujo = (f: (m: MovFila) => boolean) => {
      const lista = movs.filter(f);
      const entro = r2(lista.filter((m) => m.monto > 0).reduce((s, m) => s + m.monto, 0));
      const salio = r2(lista.filter((m) => m.monto < 0).reduce((s, m) => s + abs(m), 0));
      return { cantidad: lista.length, monto: r2(entro + salio), entro, salio, neto: r2(entro - salio) };
    };
    return {
      extracto: e,
      resumen: {
        movimientos: movs.length,
        creditos: r2(movs.filter((m) => m.monto > 0).reduce((s, m) => s + m.monto, 0)),
        debitos: r2(movs.filter((m) => m.monto < 0).reduce((s, m) => s + abs(m), 0)),
        conciliado: flujo((m) => m.estado === 'CONCILIADO'),
        pendiente: flujo((m) => m.estado === 'PENDIENTE'),
        sinPareja: flujo((m) => m.estado === 'SIN_PAREJA'),
        conPropuesta: pendientes.filter((m) => propuestas.get(m.id)?.mejor).length,
      },
      movimientos: movs.map((m) => {
        const pr = propuestas.get(m.id);
        return {
          ...m,
          parejas: parejas.get(m.id) ?? [],
          propuesta: this.propuestaPublica(pr?.mejor ?? null),
          otras: (pr?.otras ?? []).map((p) => this.propuestaPublica(p)),
        };
      }),
    };
  }

  // ───────────── Confirmar, deshacer, sin pareja ─────────────

  /** Carga cobros/pagos por id y devuelve sus datos. Falla si no existen, no son de la empresa o ya están emparejados. */
  private async resolverParejas(db: Prisma.TransactionClient, companyId: number, emisorId: number | null, parejas: { tipo: TipoPareja; ids: number[] }[]) {
    const salida: { tipo: TipoPareja; id: number; monto: number }[] = [];
    for (const p of parejas) {
      const ids = [...new Set(p.ids)];
      let filas: { id: number; monto: number }[] = [];
      if (p.tipo === 'COBRO') {
        filas = await db.$queryRaw<{ id: number; monto: number }[]>`SELECT "id", "monto"::float8 AS "monto" FROM "ContabCobro" WHERE "companyId" = ${companyId} AND "emisorId" IS NOT DISTINCT FROM ${emisorId}::int AND "forma" <> 'RETENCION' AND "id" = ANY(${ids}::int[])`;
      } else if (p.tipo === 'PAGO_GASTO') {
        filas = await db.$queryRaw<{ id: number; monto: number }[]>`SELECT "id", "monto"::float8 AS "monto" FROM "ContabPagoGasto" WHERE "companyId" = ${companyId} AND "emisorId" IS NOT DISTINCT FROM ${emisorId}::int AND "id" = ANY(${ids}::int[])`;
      } else if (p.tipo === 'PAGO_CUSTODIA') {
        filas = await db.$queryRaw<{ id: number; monto: number }[]>`SELECT "id", "total"::float8 AS "monto" FROM "ContabPagoCustodia" WHERE "companyId" = ${companyId} AND "emisorId" IS NOT DISTINCT FROM ${emisorId}::int AND "id" = ANY(${ids}::int[])`;
      } else {
        filas = await db.$queryRaw<{ id: number; monto: number }[]>`SELECT "id", "total"::float8 AS "monto" FROM "ContabCajaChicaReposicion" WHERE "companyId" = ${companyId} AND "emisorId" IS NOT DISTINCT FROM ${emisorId}::int AND "id" = ANY(${ids}::int[])`;
      }
      if (filas.length !== ids.length) {
        // ¿Existen pero son de otra empresa? (las empresas no se cruzan)
        const tabla = { COBRO: 'ContabCobro', PAGO_GASTO: 'ContabPagoGasto', PAGO_CUSTODIA: 'ContabPagoCustodia', REPOSICION_CAJA: 'ContabCajaChicaReposicion' }[p.tipo];
        const [{ n }] = await db.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS "n" FROM "${tabla}" WHERE "companyId" = $1 AND "id" = ANY($2::int[])`, companyId, ids);
        if (n === ids.length) throw new BadRequestException('Ese cobro o pago es de otra empresa. Un movimiento del banco solo se concilia con cobros y pagos de su misma empresa.');
        throw new BadRequestException('Alguno de los cobros o pagos elegidos ya no existe. Actualiza la pantalla.');
      }
      for (const f of filas) salida.push({ tipo: p.tipo, id: f.id, monto: r2(f.monto) });
    }
    return salida;
  }

  /** Empareja un movimiento con uno o varios cobros/pagos. La suma debe ser exactamente el monto del movimiento. */
  /**
   * Cargo del banco sin comprobante (comisión, mantenimiento de cuenta): crea el gasto de contado «sin comprobante» a nombre del
   * banco (el proveedor interno se crea solo) y lo concilia con este movimiento. No va al ATS (no tiene comprobante).
   */
  async registrarCargoBanco(companyId: number, userId: number, movId: number, descripcion?: string) {
    const [m] = await this.prisma.$queryRaw<{ id: number; monto: number; estado: string; fecha: string; referencia: string; descripcion: string; banco: string; emisorId: number | null }[]>`
      SELECT m."id", m."monto"::float8 AS "monto", m."estado", m."fecha"::text AS "fecha", m."referencia", m."descripcion", x."banco",
        COALESCE(m."emisorId", x."emisorId") AS "emisorId"
      FROM "ContabExtractoMov" m JOIN "ContabExtracto" x ON x."id" = m."extractoId"
      WHERE m."id" = ${movId} AND m."companyId" = ${companyId}`;
    if (!m) throw new NotFoundException('Movimiento no encontrado.');
    if (m.estado !== 'PENDIENTE') throw new BadRequestException('Este movimiento ya está conciliado o marcado. Deshazlo primero.');
    if (m.monto >= 0) throw new BadRequestException('Solo un débito (lo que salió del banco) se registra como gasto.');
    if (!m.emisorId) throw new BadRequestException('El estado de cuenta no tiene empresa: elige la empresa al importarlo.');
    const nombreBanco = (m.banco || '').trim().slice(0, 80) || 'Banco';
    const clave = `BANCO-${nombreBanco.replace(/^banco\s+/i, '').toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'GENERAL'}`;
    const [existente] = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "ContabProveedor" WHERE "companyId" = ${companyId} AND "identificacion" = ${clave}`;
    let proveedorId = existente?.id;
    if (!proveedorId) {
      const [nuevo] = await this.prisma.$queryRaw<{ id: number }[]>`
        INSERT INTO "ContabProveedor" ("companyId", "tipoIdentificacion", "identificacion", "razonSocial", "categoriaDefecto", "createdBy")
        VALUES (${companyId}, 'EXTERIOR', ${clave}, ${nombreBanco}, 'COMISIONES_BANCARIAS', ${userId}) RETURNING "id"`;
      proveedorId = nuevo.id;
    }
    const monto = Math.abs(m.monto);
    const texto = (descripcion ?? '').trim().slice(0, 200) || m.descripcion.trim().slice(0, 200) || 'Comisión bancaria';
    const gasto = await this.gastos.crearGasto(companyId, userId, {
      emisorId: m.emisorId, proveedorId, tipoComprobante: TIPO_CARGO_BANCO, numero: `CARGO-${m.fecha.slice(0, 10)}-${m.id}`,
      fechaEmision: m.fecha.slice(0, 10), categoria: 'COMISIONES_BANCARIAS', sustento: '02', descripcion: texto,
      subtotalExento: monto, formaPago: 'CONTADO', medioPago: 'TRANSFERENCIA', fechaPago: m.fecha.slice(0, 10), referenciaPago: (m.referencia || '').slice(0, 200),
    });
    const pago = gasto.pagos.find((p: { automatico: boolean }) => p.automatico) as { id: number } | undefined;
    if (!pago) throw new BadRequestException('No se pudo registrar el gasto. Inténtalo de nuevo.');
    await this.conciliar(companyId, userId, movId, [{ tipo: 'PAGO_GASTO', ids: [pago.id] }]);
    return { ok: true, gastoId: gasto.id };
  }

  async conciliar(companyId: number, userId: number, movId: number, parejasIn: { tipo?: string; ids?: number[] }[]) {
    if (!Array.isArray(parejasIn) || !parejasIn.length) throw new BadRequestException('Elige al menos un cobro o pago.');
    const parejas = parejasIn.map((p) => {
      if (!TIPOS_PAREJA.includes(p?.tipo as TipoPareja)) throw new BadRequestException('El tipo de cobro o pago no es válido.');
      const ids = (p.ids ?? []).filter((n) => Number.isInteger(n));
      if (!ids.length) throw new BadRequestException('Elige al menos un cobro o pago.');
      return { tipo: p.tipo as TipoPareja, ids };
    });
    try {
      await this.prisma.$transaction(async (tx) => {
        const [m] = await tx.$queryRaw<{ id: number; monto: number; estado: string; emisorId: number | null }[]>`
          SELECT m."id", m."monto"::float8 AS "monto", m."estado", COALESCE(m."emisorId", x."emisorId") AS "emisorId"
          FROM "ContabExtractoMov" m JOIN "ContabExtracto" x ON x."id" = m."extractoId"
          WHERE m."id" = ${movId} AND m."companyId" = ${companyId} FOR UPDATE OF m`;
        if (!m) throw new NotFoundException('Movimiento no encontrado.');
        if (m.estado === 'CONCILIADO') throw new BadRequestException('Ese movimiento ya está conciliado. Deshazlo primero para cambiarlo.');
        const filas = await this.resolverParejas(tx, companyId, m.emisorId, parejas);
        const entrada = m.monto > 0;
        if (parejas.some((p) => esEntrada(p.tipo) !== entrada)) {
          throw new BadRequestException(entrada ? 'Un crédito del banco solo se concilia con cobros.' : 'Un débito del banco solo se concilia con pagos.');
        }
        const total = r2(filas.reduce((s, f) => s + f.monto, 0));
        if (!montoIgual(total, Math.abs(m.monto))) {
          throw new BadRequestException(`Lo elegido suma $${total.toFixed(2)} y el movimiento es de $${Math.abs(m.monto).toFixed(2)}. Deben ser iguales.`);
        }
        for (const f of filas) {
          await tx.$executeRaw`INSERT INTO "ContabConciliacion" ("companyId", "movId", "tipo", "parejaId", "monto", "creadoPor") VALUES (${companyId}, ${movId}, ${f.tipo}, ${f.id}, ${f.monto}, ${userId})`;
        }
        await tx.$executeRaw`UPDATE "ContabExtractoMov" SET "estado" = 'CONCILIADO', "nota" = '', "conciliadoPor" = ${userId}, "conciliadoAt" = CURRENT_TIMESTAMP WHERE "id" = ${movId}`;
      });
    } catch (e) {
      if (e instanceof BadRequestException || e instanceof NotFoundException) throw e;
      if ((e as { code?: string })?.code === 'P2010' || /unique|duplicate/i.test((e as Error).message ?? '')) {
        throw new BadRequestException('Alguno de esos cobros o pagos ya fue conciliado con otro movimiento. Actualiza la pantalla.');
      }
      this.logger.error(`No se pudo conciliar el movimiento ${movId}: ${(e as Error).message}`);
      throw new BadRequestException('No se pudo conciliar. Inténtalo de nuevo.');
    }
    return { ok: true };
  }

  /** Confirma las propuestas que la persona vio. Se recalculan en el servidor y solo se aplican si siguen siendo válidas. */
  async confirmarPropuestas(companyId: number, userId: number, extractoId: number, items: { movId?: number; clave?: string }[]) {
    if (!Array.isArray(items) || !items.length) throw new BadRequestException('Elige al menos un movimiento.');
    if (items.length > 1000) throw new BadRequestException('Confirma hasta 1000 movimientos por vez.');
    const [e] = await this.prisma.$queryRaw<{ emisorId: number | null; desde: string | null; hasta: string | null }[]>`
      SELECT "emisorId", "desde"::text AS "desde", "hasta"::text AS "hasta" FROM "ContabExtracto" WHERE "id" = ${extractoId} AND "companyId" = ${companyId}`;
    if (!e) throw new NotFoundException('Estado de cuenta no encontrado.');
    const pendientes = (await this.movimientos(companyId, extractoId)).filter((m) => m.estado === 'PENDIENTE');
    const unidades = e.desde && e.hasta ? await this.unidadesLibres(companyId, e.emisorId, e.desde, e.hasta) : [];
    const propuestas = proponerCoincidencias(pendientes as MovimientoParaPareja[], unidades);
    let confirmados = 0;
    const omitidos: { movId: number; motivo: string }[] = [];
    const usadas = new Set<string>();
    for (const it of items) {
      const movId = Number(it?.movId);
      const pr = propuestas.get(movId);
      const elegida = [pr?.mejor, ...(pr?.otras ?? [])].find((p) => p && p.unidad.clave === it?.clave) ?? null;
      if (!elegida) { omitidos.push({ movId, motivo: 'La coincidencia ya no está disponible.' }); continue; }
      if (usadas.has(elegida.unidad.clave)) { omitidos.push({ movId, motivo: 'Ese cobro o pago ya se usó en otro movimiento.' }); continue; }
      try {
        await this.conciliar(companyId, userId, movId, [{ tipo: elegida.unidad.tipo, ids: elegida.unidad.ids }]);
        usadas.add(elegida.unidad.clave);
        confirmados++;
      } catch (err) {
        omitidos.push({ movId, motivo: err instanceof BadRequestException ? String(err.message) : 'No se pudo conciliar.' });
      }
    }
    return { confirmados, omitidos };
  }

  async deshacer(companyId: number, movId: number) {
    const r = await this.prisma.$executeRaw`
      UPDATE "ContabExtractoMov" SET "estado" = 'PENDIENTE', "nota" = '', "conciliadoPor" = NULL, "conciliadoAt" = NULL
      WHERE "id" = ${movId} AND "companyId" = ${companyId} AND "estado" <> 'PENDIENTE'`;
    if (!r) throw new NotFoundException('Ese movimiento no está conciliado ni marcado.');
    await this.prisma.$executeRaw`DELETE FROM "ContabConciliacion" WHERE "movId" = ${movId} AND "companyId" = ${companyId}`;
    return { ok: true };
  }

  async marcarSinPareja(companyId: number, userId: number, movId: number, nota?: string) {
    const texto = (nota ?? '').trim().slice(0, 300);
    // Una sola nota por movimiento (2026-12-22): lo que se escribe al marcar «sin pareja» queda como la nota libre, que no se borra al deshacer.
    const r = await this.prisma.$executeRaw`
      UPDATE "ContabExtractoMov" SET "estado" = 'SIN_PAREJA', "nota" = '', "conciliadoPor" = ${userId}, "conciliadoAt" = CURRENT_TIMESTAMP,
        "notaLibre" = CASE WHEN ${texto} <> '' THEN ${texto} ELSE "notaLibre" END,
        "notaPor" = CASE WHEN ${texto} <> '' THEN ${userId}::int ELSE "notaPor" END,
        "notaAt" = CASE WHEN ${texto} <> '' THEN CURRENT_TIMESTAMP ELSE "notaAt" END
      WHERE "id" = ${movId} AND "companyId" = ${companyId} AND "estado" = 'PENDIENTE'`;
    if (!r) throw new BadRequestException('Solo se marcan los movimientos pendientes.');
    return { ok: true };
  }

  /**
   * Nota libre del equipo en cualquier movimiento (pendiente, conciliado o sin pareja). Texto vacío = borrar la nota.
   * Se guarda aparte de la nota del «sin pareja»: no se borra al conciliar ni al deshacer, y queda quién y cuándo la escribió.
   */
  async guardarNota(companyId: number, userId: number, movId: number, texto?: string) {
    const t = (texto ?? '').trim().slice(0, 500);
    const r = t
      ? await this.prisma.$executeRaw`UPDATE "ContabExtractoMov" SET "nota" = '', "notaLibre" = ${t}, "notaPor" = ${userId}, "notaAt" = CURRENT_TIMESTAMP WHERE "id" = ${movId} AND "companyId" = ${companyId}`
      : await this.prisma.$executeRaw`UPDATE "ContabExtractoMov" SET "nota" = '', "notaLibre" = NULL, "notaPor" = NULL, "notaAt" = NULL WHERE "id" = ${movId} AND "companyId" = ${companyId}`;
    if (!r) throw new NotFoundException('No se encontró el movimiento.');
    return { ok: true };
  }

  async eliminarExtracto(companyId: number, extractoId: number) {
    const r = await this.prisma.$executeRaw`DELETE FROM "ContabExtracto" WHERE "id" = ${extractoId} AND "companyId" = ${companyId}`;
    if (!r) throw new NotFoundException('Estado de cuenta no encontrado.');
    return { ok: true };
  }

  // ───────────── Asignar a mano ─────────────

  /** Cobros o pagos libres del lado que corresponde al movimiento (crédito → cobros; débito → pagos), con buscador. */
  async candidatos(companyId: number, movId: number, q?: string) {
    const [m] = await this.prisma.$queryRaw<{ fecha: string; monto: number; emisorId: number | null }[]>`
      SELECT m."fecha"::text AS "fecha", m."monto"::float8 AS "monto", COALESCE(m."emisorId", x."emisorId") AS "emisorId"
      FROM "ContabExtractoMov" m JOIN "ContabExtracto" x ON x."id" = m."extractoId" WHERE m."id" = ${movId} AND m."companyId" = ${companyId}`;
    if (!m) throw new NotFoundException('Movimiento no encontrado.');
    const unidades = (await this.unidadesLibres(companyId, m.emisorId, sumarDias(m.fecha, -180), sumarDias(m.fecha, 180)))
      .filter((u) => esEntrada(u.tipo) === m.monto > 0);
    const texto = (q ?? '').trim().toLowerCase();
    const dist = (a: string) => Math.abs(new Date(`${a}T00:00:00Z`).getTime() - new Date(`${m.fecha}T00:00:00Z`).getTime());
    return unidades
      .filter((u) => !texto || `${u.etiqueta} ${u.referencia} ${u.monto.toFixed(2)}`.toLowerCase().includes(texto))
      .map((u) => ({ clave: u.clave, tipo: u.tipo, tipoEtiqueta: ETIQUETA_TIPO[u.tipo], ids: u.ids, etiqueta: u.etiqueta, monto: u.monto, fecha: u.fecha, referencia: u.referencia, exacto: montoIgual(u.monto, Math.abs(m.monto)) }))
      .sort((a, b) => Number(b.exacto) - Number(a.exacto) || dist(a.fecha) - dist(b.fecha))
      .slice(0, 80);
  }
}
