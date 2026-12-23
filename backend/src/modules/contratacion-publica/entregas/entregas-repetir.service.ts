import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { EntregasService } from './entregas.service';
import { fechaDesdeTexto, hoyEcuador, textoDesdeFecha } from './entregas.util';

interface Regla {
  id: number;
  companyId: number;
  cadaMeses: number;
  diaCreacion: number;
  fechaLimiteBase: string | null;
  ultimaFechaLimite: string | null;
  documentoId: number | null;
  nombre: string;
  descripcion: string | null;
  tipoId: number | null;
  alcance: string | null;
  provincia: string | null;
  armaId: number | null;
  armaSerie: string | null;
  entidadId: number | null;
  entidadNombre: string | null;
  areaPide: string | null;
  responsableIds: number[];
  pedidoPorId: number;
  pedidoPorNombre: string | null;
}

export interface ResultadoRepetir {
  revisadas: number;
  creados: { reglaId: number; pedidoId: number; fechaLimite: string }[];
  saltados: { reglaId: number; fechaLimite: string; motivo: string }[];
  errores: number;
}

const ULTIMO_DIA = (anio: number, mes0: number) => new Date(Date.UTC(anio, mes0 + 1, 0)).getUTCDate();

/** 'YYYY-MM-DD' + N meses, con el día de la fecha base (31 → último día del mes si no existe). */
export function sumarMesesIso(base: string, meses: number): string {
  const [y, m, d] = base.split('-').map(Number);
  const total = y * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12);
  const mes0 = total % 12;
  const dia = Math.min(d, ULTIMO_DIA(anio, mes0));
  return `${anio}-${String(mes0 + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/** Día en que se crea el pedido de un período: el «día X» del mes de su fecha límite (o del mes anterior si X va después). */
export function creacionDelPeriodo(fechaLimite: string, diaCreacion: number): string {
  const [y, m, d] = fechaLimite.split('-').map(Number);
  if (diaCreacion <= d) return `${y}-${String(m).padStart(2, '0')}-${String(diaCreacion).padStart(2, '0')}`;
  return sumarMesesIso(`${y}-${String(m).padStart(2, '0')}-${String(diaCreacion).padStart(2, '0')}`, -1);
}

/**
 * La fecha límite del período que toca crear hoy (la más reciente cuyo día de creación ya llegó y que todavía no se creó),
 * o null. Si la tarea no corrió algunos meses, se crea solo el último período: no se llenan bandejas de pedidos viejos.
 */
export function periodoQueToca(r: { fechaLimiteBase: string; ultimaFechaLimite: string | null; cadaMeses: number; diaCreacion: number }, hoy: string): string | null {
  const ultima = r.ultimaFechaLimite ?? r.fechaLimiteBase;
  let toca: string | null = null;
  for (let k = 1; k <= 600; k++) {
    const fl = sumarMesesIso(r.fechaLimiteBase, k * r.cadaMeses);
    if (fl <= ultima) continue;
    if (creacionDelPeriodo(fl, r.diaCreacion) > hoy) break;
    toca = fl;
  }
  return toca;
}

/**
 * «Repetir» de Documentos (2026-12-18). Una vez al día (endpoint con clave, ver EntregasCronController):
 *  - Regla de un pedido: crea el pedido del período siguiente cuando llega su día de creación. Es idempotente: primero
 *    «reserva» el período en la regla (UPDATE condicional) y además salta el período si ya existe un documento igual para
 *    esa entidad en ese mes (por ejemplo, porque alguien usó «Copiar el mes anterior»).
 *  - Regla de un documento guardado: cuando llega su «Renovar desde» le pide la renovación al responsable (una vez por
 *    vencimiento y solo si no hay ya un pedido de renovación abierto).
 */
@Injectable()
export class EntregasRepetirService {
  private readonly logger = new Logger(EntregasRepetirService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly entregas: EntregasService,
  ) {}

  async procesar(opciones: { hoy?: string; dryRun?: boolean } = {}): Promise<ResultadoRepetir> {
    const hoy = opciones.hoy ?? textoDesdeFecha(hoyEcuador());
    const reglas = await this.prisma.$queryRaw<Regla[]>`
      SELECT "id", "companyId", "cadaMeses", "diaCreacion", "fechaLimiteBase"::text AS "fechaLimiteBase",
             "ultimaFechaLimite"::text AS "ultimaFechaLimite", "documentoId", "nombre", "descripcion", "tipoId", "alcance", "provincia",
             "armaId", "armaSerie", "entidadId", "entidadNombre", "areaPide", "responsableIds", "pedidoPorId", "pedidoPorNombre"
      FROM "CPPedidoRegla" WHERE "activa" = true ORDER BY "id"`;
    const res: ResultadoRepetir = { revisadas: reglas.length, creados: [], saltados: [], errores: 0 };
    for (const r of reglas) {
      try {
        if (r.fechaLimiteBase) await this.periodoDePedido(r as Regla & { fechaLimiteBase: string }, hoy, !!opciones.dryRun, res);
        else if (r.documentoId) await this.renovacionDeDocumento(r, hoy, !!opciones.dryRun, res);
      } catch (err) {
        res.errores++;
        this.logger.warn(`No se pudo repetir la regla ${r.id}: ${(err as Error).message}`);
      }
    }
    this.logger.log(`Repetir: ${res.creados.length} pedido(s) creado(s), ${res.saltados.length} saltado(s), ${res.errores} error(es).`);
    return res;
  }

  /** Reserva el período en la regla; si otra ejecución ya lo tomó, devuelve false (así dos llamadas no duplican). */
  private async reservar(reglaId: number, fechaLimite: string): Promise<boolean> {
    const filas = await this.prisma.$queryRaw<{ id: number }[]>`
      UPDATE "CPPedidoRegla" SET "ultimaFechaLimite" = ${fechaLimite}::date, "updatedAt" = now()
      WHERE "id" = ${reglaId} AND ("ultimaFechaLimite" IS NULL OR "ultimaFechaLimite" < ${fechaLimite}::date)
      RETURNING "id"`;
    return filas.length > 0;
  }

  private async responsablesActivos(r: Regla, ids: number[]): Promise<number[]> {
    if (ids.length === 0) return [];
    const activos = await this.prisma.user.findMany({
      where: { id: { in: ids }, companyId: r.companyId, isActive: true },
      select: { id: true },
    });
    return activos.map((u) => u.id);
  }

  private async periodoDePedido(r: Regla & { fechaLimiteBase: string }, hoy: string, dryRun: boolean, res: ResultadoRepetir) {
    const fl = periodoQueToca(r, hoy);
    if (!fl) return;
    // ¿Ya existe? El pedido de esta regla en esa fecha, o un documento con el mismo nombre para la misma entidad en ese mes.
    const iguales = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT e."id" FROM "CPEntregaDocumento" e JOIN "CPSolicitudMensual" s ON s."id" = e."solicitudId"
      WHERE s."companyId" = ${r.companyId} AND (
        (e."reglaId" = ${r.id} AND e."fechaLimite" = ${fl}::date)
        OR (${r.entidadId}::int IS NOT NULL AND s."entidadId" = ${r.entidadId}::int AND lower(trim(e."nombre")) = lower(trim(${r.nombre}))
            AND date_trunc('month', e."fechaLimite") = date_trunc('month', ${fl}::date))
      ) LIMIT 1`;
    if (dryRun) {
      if (iguales.length) res.saltados.push({ reglaId: r.id, fechaLimite: fl, motivo: 'ya existe' });
      else res.creados.push({ reglaId: r.id, pedidoId: 0, fechaLimite: fl });
      return;
    }
    if (!(await this.reservar(r.id, fl))) {
      res.saltados.push({ reglaId: r.id, fechaLimite: fl, motivo: 'ya se creó' });
      return;
    }
    if (iguales.length > 0) {
      res.saltados.push({ reglaId: r.id, fechaLimite: fl, motivo: 'ya existe en ese mes' });
      return;
    }
    const responsables = await this.responsablesActivos(r, r.responsableIds ?? []);
    if (responsables.length === 0) {
      res.saltados.push({ reglaId: r.id, fechaLimite: fl, motivo: 'sin responsables activos' });
      return;
    }
    const creado = await this.entregas.insertarPedido({
      companyId: r.companyId,
      pedidoPorId: r.pedidoPorId,
      pedidoPorNombre: r.pedidoPorNombre,
      areaPide: r.areaPide,
      entidadId: r.entidadId,
      proceso: r.entidadNombre,
      nombre: r.nombre,
      descripcion: r.descripcion,
      departmentId: null,
      fecha: fechaDesdeTexto(fl),
      responsableIds: responsables,
      tipoId: r.tipoId,
      documentoId: r.documentoId,
      alcance: r.alcance,
      provincia: r.provincia,
      armaId: r.armaId,
      armaSerie: r.armaSerie,
      reglaId: r.id,
    });
    res.creados.push({ reglaId: r.id, pedidoId: creado.id, fechaLimite: fl });
  }

  private async renovacionDeDocumento(r: Regla, hoy: string, dryRun: boolean, res: ResultadoRepetir) {
    const docs = await this.prisma.$queryRaw<
      { id: number; tipoId: number; nombre: string | null; tipoNombre: string; alcance: string; provincia: string | null; entidadId: number | null;
        armaId: number | null; armaSerie: string | null; venceEl: string | null; desde: string | null; responsableId: number | null; abierto: boolean }[]
    >`
      SELECT d."id", d."tipoId", d."nombre", t."nombre" AS "tipoNombre", d."alcance", d."provincia", d."entidadId", d."armaId", d."armaSerie",
             d."venceEl"::text AS "venceEl",
             COALESCE(d."renovarDesde", d."venceEl" - t."diasRenovar")::text AS "desde",
             d."responsableId",
             EXISTS (SELECT 1 FROM "CPEntregaDocumento" e WHERE e."documentoId" = d."id" AND e."versionId" IS NULL AND e."estado" <> 'APROBADO') AS "abierto"
      FROM "DocDocumento" d JOIN "DocTipo" t ON t."id" = d."tipoId"
      WHERE d."id" = ${r.documentoId} AND d."companyId" = ${r.companyId} AND d."archivado" = false`;
    const d = docs[0];
    if (!d || !d.venceEl || !d.desde || d.desde > hoy || d.abierto || !d.responsableId) return;
    if (r.ultimaFechaLimite === d.venceEl) return;
    if (dryRun) {
      res.creados.push({ reglaId: r.id, pedidoId: 0, fechaLimite: d.venceEl });
      return;
    }
    if (!(await this.reservar(r.id, d.venceEl))) return;
    const responsables = await this.responsablesActivos(r, [d.responsableId]);
    if (responsables.length === 0) {
      res.saltados.push({ reglaId: r.id, fechaLimite: d.venceEl, motivo: 'sin responsable activo' });
      return;
    }
    const enUnaSemana = hoy < d.venceEl ? d.venceEl : textoDesdeFecha(new Date(fechaDesdeTexto(hoy).getTime() + 7 * 86_400_000));
    const nombre = `Renovación: ${d.nombre?.trim() || d.tipoNombre}`;
    const creado = await this.entregas.insertarPedido({
      companyId: r.companyId,
      pedidoPorId: r.pedidoPorId,
      pedidoPorNombre: r.pedidoPorNombre,
      areaPide: r.areaPide,
      entidadId: null,
      proceso: null,
      nombre,
      descripcion: 'Pedido automático: llegó la fecha de «Renovar desde».',
      departmentId: null,
      fecha: fechaDesdeTexto(enUnaSemana),
      responsableIds: responsables,
      tipoId: d.tipoId,
      documentoId: d.id,
      alcance: d.alcance,
      provincia: d.provincia,
      armaId: d.armaId,
      armaSerie: d.armaSerie,
      reglaId: r.id,
    });
    res.creados.push({ reglaId: r.id, pedidoId: creado.id, fechaLimite: enUnaSemana });
  }
}
