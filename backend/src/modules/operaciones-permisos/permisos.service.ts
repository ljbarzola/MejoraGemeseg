import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { hoyEcuador } from '../bitacora/bitacora-fecha.util';
import { nombreOriginalLimpio, tipoRealDeArchivo } from '../custodias/custodias-procedimientos.util';
import type { ActualizarPermisoDto, CrearPermisoDto, TipoPermisoDto } from './dto/permisos.dto';
import {
  type Ambito,
  type EstadoPermiso,
  TIPOS_ESENCIALES,
  TIPOS_INICIALES,
  TIPO_AGENCIA,
  TIPO_SUCURSAL,
  UMBRAL_PUESTOS_POR_DEFECTO,
  clavePermiso,
  diasAvisoATexto,
  diasHasta,
  estadoDePermiso,
  leerDiasAviso,
  sumarMeses,
} from './permisos.util';

export interface ActorPermisos {
  userId: number;
  companyId: number;
  nombre: string;
}

export interface ArchivoSubido {
  buffer: Buffer;
  originalname?: string;
}

export interface ArchivoDescargable {
  buffer: Buffer;
  mime: string;
  nombre: string;
}

interface FilaTipo {
  id: number;
  codigo: string;
  nombre: string;
  ambito: string;
  vence: boolean;
  vigenciaMeses: number | null;
  diasAviso: string;
  checklist: unknown;
  informaSercop: boolean;
  dependeDeCodigo: string | null;
  descripcion: string | null;
  orden: number;
  activo: boolean;
  enUso?: number;
}

export interface FilaPermiso {
  id: number;
  tipoId: number;
  titulo: string | null;
  provincia: string | null;
  ubicacion: string | null;
  emisor: string | null;
  numero: string | null;
  emitidoEl: string | null;
  venceEl: string | null;
  responsableId: number | null;
  responsableNombre: string | null;
  notas: string | null;
  archivoNombre: string | null;
  archivoMime: string | null;
  archivado: boolean;
  createdAt: Date;
  updatedAt: Date;
  tipoCodigo: string;
  tipoNombre: string;
  ambito: string;
  vence: boolean;
  diasAviso: string;
  informaSercop: boolean;
  dependeDeCodigo: string | null;
}

export const SELECT_PERMISO = `
  p."id", p."tipoId", p."titulo", p."provincia", p."ubicacion", p."emisor", p."numero",
  p."emitidoEl"::text AS "emitidoEl", p."venceEl"::text AS "venceEl",
  p."responsableId", u."fullName" AS "responsableNombre",
  p."notas", p."archivoNombre", p."archivoMime", p."archivado", p."createdAt", p."updatedAt",
  t."codigo" AS "tipoCodigo", t."nombre" AS "tipoNombre", t."ambito", t."vence", t."diasAviso",
  t."informaSercop", t."dependeDeCodigo"`;

export const FROM_PERMISO = `
  FROM "OpPermiso" p
  JOIN "OpPermisoTipo" t ON t."id" = p."tipoId"
  LEFT JOIN "User" u ON u."id" = p."responsableId"`;

/** Nombre que se ve en listas y avisos: el título si lo hay; si no, el tipo y, si aplica, la provincia. */
export function nombreDePermiso(f: { titulo: string | null; tipoNombre: string; provincia: string | null }): string {
  if (f.titulo) return f.titulo;
  return f.provincia ? `${f.tipoNombre} · ${f.provincia}` : f.tipoNombre;
}

type TipoFila = ReturnType<PermisosService['tipoAFila']>;

@Injectable()
export class PermisosService {
  private readonly catalogoListo = new Set<number>();

  constructor(private readonly prisma: PrismaService) {}

  // ───────────────────────────── Catálogo de tipos ─────────────────────────────

  /** La primera vez que una empresa abre Permisos se le precarga el catálogo (idempotente). */
  async asegurarCatalogo(companyId: number): Promise<void> {
    if (this.catalogoListo.has(companyId)) return;
    // Idempotente: agrega los tipos que falten (ON CONFLICT) sin tocar los que la empresa ya editó.
    {
      let orden = 0;
      for (const t of TIPOS_INICIALES) {
        orden++;
        await this.prisma.$executeRaw`
          INSERT INTO "OpPermisoTipo"
            ("companyId", "codigo", "nombre", "ambito", "vence", "vigenciaMeses", "diasAviso", "checklist",
             "informaSercop", "dependeDeCodigo", "descripcion", "orden")
          VALUES (${companyId}, ${t.codigo}, ${t.nombre}, ${t.ambito}, ${t.vence}, ${t.vigenciaMeses}::int,
                  ${diasAvisoATexto(t.diasAviso)}, ${JSON.stringify(t.checklist)}::jsonb,
                  ${t.informaSercop}, ${t.dependeDeCodigo}::text, ${t.descripcion}, ${orden})
          ON CONFLICT ("companyId", "codigo") DO NOTHING`;
      }
    }
    await this.prisma.$executeRaw`
      UPDATE "OpPermisoTipo" SET "nombre" = 'Permiso de agencia (por provincia)', "updatedAt" = now()
      WHERE "companyId" = ${companyId} AND "codigo" = 'SUCURSAL' AND "nombre" = 'Autorización de sucursal o agencia'`;
    this.catalogoListo.add(companyId);
  }

  tipoAFila(t: FilaTipo) {
    return {
      id: t.id,
      codigo: t.codigo,
      nombre: t.nombre,
      ambito: t.ambito as Ambito,
      vence: t.vence,
      vigenciaMeses: t.vigenciaMeses,
      diasAviso: leerDiasAviso(t.diasAviso),
      checklist: Array.isArray(t.checklist) ? (t.checklist as unknown[]).map(String) : [],
      informaSercop: t.informaSercop,
      dependeDeCodigo: t.dependeDeCodigo,
      descripcion: t.descripcion,
      orden: t.orden,
      activo: t.activo,
      enUso: t.enUso ?? 0,
    };
  }

  async listarTipos(companyId: number) {
    await this.asegurarCatalogo(companyId);
    const filas = await this.prisma.$queryRaw<FilaTipo[]>`
      SELECT t."id", t."codigo", t."nombre", t."ambito", t."vence", t."vigenciaMeses", t."diasAviso", t."checklist",
             t."informaSercop", t."dependeDeCodigo", t."descripcion", t."orden", t."activo",
             (SELECT count(*)::int FROM "OpPermiso" p WHERE p."tipoId" = t."id" AND p."archivado" = false) AS "enUso"
      FROM "OpPermisoTipo" t WHERE t."companyId" = ${companyId}
      ORDER BY t."orden", t."id"`;
    return filas.map((f) => this.tipoAFila(f));
  }

  private validarTipo(dto: TipoPermisoDto) {
    if (dto.vence && dto.diasAviso.length === 0) {
      throw new BadRequestException('Escribe al menos un día de aviso (por ejemplo 90, 60 y 30).');
    }
    if (dto.dependeDeCodigo && !/^[A-Z0-9_]{2,40}$/.test(dto.dependeDeCodigo)) {
      throw new BadRequestException('El permiso del que depende no es válido.');
    }
  }

  async crearTipo(companyId: number, dto: TipoPermisoDto) {
    await this.asegurarCatalogo(companyId);
    this.validarTipo(dto);
    const base =
      dto.nombre
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 30) || 'TIPO';
    let codigo = base;
    for (let i = 2; i < 50; i++) {
      const ya = await this.prisma.$queryRaw<{ id: number }[]>`
        SELECT "id" FROM "OpPermisoTipo" WHERE "companyId" = ${companyId} AND "codigo" = ${codigo}`;
      if (!ya[0]) break;
      codigo = `${base}_${i}`;
    }
    const orden = await this.prisma.$queryRaw<{ m: number }[]>`
      SELECT COALESCE(max("orden"), 0)::int AS "m" FROM "OpPermisoTipo" WHERE "companyId" = ${companyId}`;
    const creada = await this.prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO "OpPermisoTipo"
        ("companyId", "codigo", "nombre", "ambito", "vence", "vigenciaMeses", "diasAviso", "checklist",
         "informaSercop", "dependeDeCodigo", "descripcion", "orden", "activo")
      VALUES (${companyId}, ${codigo}, ${dto.nombre}, ${dto.ambito}, ${dto.vence}, ${dto.vigenciaMeses ?? null}::int,
              ${diasAvisoATexto(dto.diasAviso)}, ${JSON.stringify(this.limpiarLista(dto.checklist))}::jsonb,
              ${dto.informaSercop}, ${dto.dependeDeCodigo ?? null}::text, ${dto.descripcion ?? null}::text,
              ${(orden[0]?.m ?? 0) + 1}, ${dto.activo ?? true})
      RETURNING "id"`;
    return { id: creada[0]?.id };
  }

  async actualizarTipo(companyId: number, id: number, dto: TipoPermisoDto) {
    this.validarTipo(dto);
    const n = await this.prisma.$executeRaw`
      UPDATE "OpPermisoTipo" SET
        "nombre" = ${dto.nombre}, "ambito" = ${dto.ambito}, "vence" = ${dto.vence},
        "vigenciaMeses" = ${dto.vigenciaMeses ?? null}::int, "diasAviso" = ${diasAvisoATexto(dto.diasAviso)},
        "checklist" = ${JSON.stringify(this.limpiarLista(dto.checklist))}::jsonb,
        "informaSercop" = ${dto.informaSercop}, "dependeDeCodigo" = ${dto.dependeDeCodigo ?? null}::text,
        "descripcion" = ${dto.descripcion ?? null}::text, "activo" = ${dto.activo ?? true}, "updatedAt" = now()
      WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (n === 0) throw new NotFoundException('Ese tipo de permiso ya no existe.');
    return { ok: true };
  }

  private limpiarLista(lista: string[]): string[] {
    return lista.map((x) => String(x).trim()).filter((x) => x.length > 0);
  }

  private async tipoDeEmpresa(companyId: number, id: number): Promise<TipoFila> {
    const filas = await this.prisma.$queryRaw<FilaTipo[]>`
      SELECT "id", "codigo", "nombre", "ambito", "vence", "vigenciaMeses", "diasAviso", "checklist",
             "informaSercop", "dependeDeCodigo", "descripcion", "orden", "activo"
      FROM "OpPermisoTipo" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    const f = filas[0];
    if (!f) throw new BadRequestException('Ese tipo de permiso no existe. Elige otro.');
    return this.tipoAFila(f);
  }

  // ───────────────────────────── Responsables ─────────────────────────────

  async responsables(companyId: number) {
    return this.prisma.user.findMany({
      where: { companyId, isActive: true },
      select: { id: true, fullName: true, email: true },
      orderBy: { fullName: 'asc' },
    });
  }

  private async validarResponsable(companyId: number, userId: number | null | undefined) {
    if (userId === null || userId === undefined) return;
    const u = await this.prisma.user.findFirst({ where: { id: userId, companyId, isActive: true }, select: { id: true } });
    if (!u) throw new BadRequestException('Esa persona no está disponible como responsable. Elige otra.');
  }

  // ───────────────────────────── Permisos ─────────────────────────────

  aFila(f: FilaPermiso, hoy: string) {
    const dias = diasHasta(f.venceEl, hoy);
    const estado: EstadoPermiso = estadoDePermiso({ vence: f.vence, venceEl: f.venceEl, dias });
    return {
      id: f.id,
      tipoId: f.tipoId,
      tipoCodigo: f.tipoCodigo,
      tipoNombre: f.tipoNombre,
      nombre: nombreDePermiso(f),
      titulo: f.titulo,
      ambito: f.ambito as Ambito,
      provincia: f.provincia,
      ubicacion: f.ubicacion,
      emisor: f.emisor,
      numero: f.numero,
      emitidoEl: f.emitidoEl,
      venceEl: f.venceEl,
      dias,
      estado,
      vence: f.vence,
      responsableId: f.responsableId,
      responsableNombre: f.responsableNombre,
      notas: f.notas,
      archivoNombre: f.archivoNombre,
      tieneArchivo: !!f.archivoNombre,
      archivado: f.archivado,
      createdAt: f.createdAt,
      updatedAt: f.updatedAt,
    };
  }

  private async filasActivas(companyId: number, hoy: string) {
    const filas = await this.prisma.$queryRawUnsafe<FilaPermiso[]>(
      `SELECT ${SELECT_PERMISO} ${FROM_PERMISO}
       WHERE p."companyId" = $1 AND p."archivado" = false
       ORDER BY p."venceEl" ASC NULLS LAST, p."id" ASC`,
      companyId,
    );
    return filas.map((f) => this.aFila(f, hoy));
  }

  /** Tipos que CP espera ver cargados y todavía no tienen ningún permiso (cifra «Faltan»). */
  private async tiposFaltantes(companyId: number, activos: { tipoCodigo: string }[]) {
    const cargados = new Set(activos.map((a) => a.tipoCodigo));
    const tipos = await this.prisma.$queryRaw<{ id: number; codigo: string; nombre: string; ambito: string }[]>`
      SELECT "id", "codigo", "nombre", "ambito" FROM "OpPermisoTipo"
      WHERE "companyId" = ${companyId} AND "activo" = true AND "codigo" = ANY(${TIPOS_ESENCIALES}::text[])
      ORDER BY "orden", "id"`;
    return tipos
      .filter((t) => !cargados.has(t.codigo))
      .map((t) => ({ tipoId: t.id, tipoCodigo: t.codigo, tipoNombre: t.nombre, ambito: t.ambito as Ambito }));
  }

  /** La lista de la pantalla: una fila por permiso, más los tipos esenciales que aún no se han cargado (solo en la lista de activos). */
  async listar(companyId: number, archivados: boolean) {
    await this.asegurarCatalogo(companyId);
    const hoy = hoyEcuador();
    if (archivados) {
      const filas = await this.prisma.$queryRawUnsafe<FilaPermiso[]>(
        `SELECT ${SELECT_PERMISO} ${FROM_PERMISO}
         WHERE p."companyId" = $1 AND p."archivado" = true
         ORDER BY p."venceEl" ASC NULLS LAST, p."id" ASC`,
        companyId,
      );
      return { permisos: filas.map((f) => this.aFila(f, hoy)), faltan: [] };
    }
    const permisos = await this.filasActivas(companyId, hoy);
    return { permisos, faltan: await this.tiposFaltantes(companyId, permisos) };
  }

  private async filaPermiso(companyId: number, id: number): Promise<FilaPermiso> {
    const filas = await this.prisma.$queryRawUnsafe<FilaPermiso[]>(
      `SELECT ${SELECT_PERMISO} ${FROM_PERMISO} WHERE p."id" = $1 AND p."companyId" = $2`,
      id,
      companyId,
    );
    const f = filas[0];
    if (!f) throw new NotFoundException('Ese permiso ya no existe.');
    return f;
  }

  async detalle(companyId: number, id: number) {
    return this.aFila(await this.filaPermiso(companyId, id), hoyEcuador());
  }

  private validarFechas(emitidoEl?: string | null, venceEl?: string | null) {
    if (emitidoEl && venceEl && venceEl < emitidoEl) {
      throw new BadRequestException('El vencimiento no puede ser anterior a la fecha de emisión.');
    }
  }

  /** Los permisos de agencia o sucursal se piden por provincia: sin ella no se sabe qué puestos cubren. */
  private validarProvincia(tipo: { ambito: string; nombre: string }, provincia: string | null | undefined) {
    if ((tipo.ambito === 'PROVINCIA' || tipo.ambito === 'SUCURSAL') && !provincia) {
      throw new BadRequestException('Indica la provincia de este permiso.');
    }
  }

  async crear(actor: ActorPermisos, dto: CrearPermisoDto) {
    const tipo = await this.tipoDeEmpresa(actor.companyId, dto.tipoId);
    if (!tipo.activo) throw new BadRequestException('Ese tipo de permiso está desactivado. Elige otro.');
    await this.validarResponsable(actor.companyId, dto.responsableId);
    this.validarFechas(dto.emitidoEl, dto.venceEl);
    this.validarProvincia(tipo, dto.provincia);
    // Si llega solo la emisión, el vencimiento se calcula con la vigencia típica del tipo (se puede corregir después).
    let venceEl = dto.venceEl ?? null;
    if (!venceEl && dto.emitidoEl && tipo.vence && tipo.vigenciaMeses) venceEl = sumarMeses(dto.emitidoEl, tipo.vigenciaMeses);
    const creada = await this.prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO "OpPermiso"
        ("companyId", "tipoId", "titulo", "provincia", "ubicacion", "emisor", "numero", "emitidoEl", "venceEl",
         "responsableId", "notas", "creadoPorNombre")
      VALUES (${actor.companyId}, ${tipo.id}, ${dto.titulo ?? null}::text, ${dto.provincia ?? null}::text,
              ${dto.ubicacion ?? null}::text, ${dto.emisor ?? null}::text, ${dto.numero ?? null}::text,
              ${dto.emitidoEl ?? null}::date, ${venceEl}::date, ${dto.responsableId ?? null}::int,
              ${dto.notas ?? null}::text, ${actor.nombre})
      RETURNING "id"`;
    const id = creada[0]?.id;
    if (!id) throw new BadRequestException('No se pudo crear el permiso. Inténtalo de nuevo.');
    return this.detalle(actor.companyId, id);
  }

  async actualizar(actor: ActorPermisos, id: number, dto: ActualizarPermisoDto) {
    const f = await this.filaPermiso(actor.companyId, id);
    await this.validarResponsable(actor.companyId, dto.responsableId);
    const pick = <T>(nuevo: T | null | undefined, actual: T | null): T | null => (nuevo === undefined ? actual : nuevo);
    const emitidoEl = pick(dto.emitidoEl, f.emitidoEl);
    const venceEl = pick(dto.venceEl, f.venceEl);
    const provincia = pick(dto.provincia, f.provincia);
    this.validarFechas(emitidoEl, venceEl);
    this.validarProvincia(await this.tipoDeEmpresa(actor.companyId, f.tipoId), provincia);
    // Si cambia la fecha de vencimiento (renovación), los avisos vuelven a empezar para la fecha nueva.
    const cambiaFecha = venceEl !== f.venceEl;
    await this.prisma.$executeRaw`
      UPDATE "OpPermiso" SET
        "titulo" = ${pick(dto.titulo, f.titulo)}::text, "provincia" = ${provincia}::text,
        "ubicacion" = ${pick(dto.ubicacion, f.ubicacion)}::text, "emisor" = ${pick(dto.emisor, f.emisor)}::text,
        "numero" = ${pick(dto.numero, f.numero)}::text, "emitidoEl" = ${emitidoEl}::date, "venceEl" = ${venceEl}::date,
        "responsableId" = ${pick(dto.responsableId, f.responsableId)}::int, "notas" = ${pick(dto.notas, f.notas)}::text,
        "hitosAvisados" = CASE WHEN ${cambiaFecha}::boolean THEN ARRAY[]::text[] ELSE "hitosAvisados" END,
        "updatedAt" = now()
      WHERE "id" = ${id} AND "companyId" = ${actor.companyId}`;
    return this.detalle(actor.companyId, id);
  }

  async archivar(actor: ActorPermisos, id: number, archivar: boolean) {
    await this.filaPermiso(actor.companyId, id);
    await this.prisma.$executeRaw`
      UPDATE "OpPermiso" SET "archivado" = ${archivar}, "updatedAt" = now() WHERE "id" = ${id} AND "companyId" = ${actor.companyId}`;
    return { ok: true };
  }

  // ───────────────────────────── Por provincia ─────────────────────────────

  async umbralPuestos(companyId: number): Promise<number> {
    const f = await this.prisma.$queryRaw<{ umbral: number }[]>`
      SELECT "umbralPuestos" AS "umbral" FROM "OpPermisoConfig" WHERE "companyId" = ${companyId}`;
    return f[0]?.umbral ?? UMBRAL_PUESTOS_POR_DEFECTO;
  }

  async guardarUmbral(companyId: number, umbral: number) {
    await this.prisma.$executeRaw`
      INSERT INTO "OpPermisoConfig" ("companyId", "umbralPuestos") VALUES (${companyId}, ${umbral})
      ON CONFLICT ("companyId") DO UPDATE SET "umbralPuestos" = ${umbral}, "updatedAt" = now()`;
    return { umbral };
  }

  /**
   * Una fila por provincia con puestos activos (contratos activos, públicos y privados: decisión de Leidy). Rojo: hay puestos
   * y no hay permiso vigente de la provincia (agencia o sucursal). Amarillo: la provincia llegó al límite de puestos y falta
   * el permiso de sucursal. Gris: hay puestos cuya entidad no tiene provincia.
   */
  async porProvincia(companyId: number) {
    await this.asegurarCatalogo(companyId);
    const hoy = hoyEcuador();
    const umbral = await this.umbralPuestos(companyId);
    const puestos = await this.prisma.$queryRaw<{ provincia: string | null; puestos: number }[]>`
      SELECT e."provincia" AS "provincia", count(*)::int AS "puestos"
      FROM "CPPuestoServicio" ps
      JOIN "CPContrato" c ON c."id" = ps."contratoId" AND c."companyId" = ${companyId}
      JOIN "CPEntidadPublica" e ON e."id" = c."entidadId"
      WHERE ps."companyId" = ${companyId} AND c."estado" = 'ACTIVO'
      GROUP BY e."provincia"`;
    const permisos = (await this.filasActivas(companyId, hoy)).filter((p) => p.tipoCodigo === TIPO_AGENCIA || p.tipoCodigo === TIPO_SUCURSAL);
    const vigente = (e: EstadoPermiso) => e === 'VIGENTE' || e === 'POR_VENCER' || e === 'SIN_VENCIMIENTO';
    const resumen = (p: (typeof permisos)[number] | undefined) =>
      p ? { id: p.id, estado: p.estado, venceEl: p.venceEl, dias: p.dias } : null;
    // De cada tipo, el permiso de esa provincia que vence más tarde (el que está al día si hay varios).
    const mejor = (lista: typeof permisos) =>
      [...lista].sort((a, b) => (vigente(b.estado) ? 1 : 0) - (vigente(a.estado) ? 1 : 0) || (b.venceEl ?? '').localeCompare(a.venceEl ?? ''))[0];

    // Se juntan por provincia sin distinguir mayúsculas ni tildes («Manabí» = «MANABI»).
    const grupos = new Map<string, { provincia: string; puestos: number }>();
    for (const f of puestos) {
      const nombre = f.provincia?.trim() ?? '';
      const clave = nombre ? normalizarProvincia(nombre) : '';
      const actual = grupos.get(clave);
      if (actual) actual.puestos += f.puestos;
      else grupos.set(clave, { provincia: nombre, puestos: f.puestos });
    }

    const orden = { ROJO: 0, AMARILLO: 1, GRIS: 2, VERDE: 3 } as const;
    const filas = [...grupos.entries()].map(([clave, g]) => {
      if (!clave) {
        return {
          provincia: 'Sin provincia', puestos: g.puestos, nivel: 'GRIS' as const,
          mensaje: 'Falta indicar la provincia de la entidad de estos contratos.', agencia: null, sucursal: null,
        };
      }
      const delaProvincia = permisos.filter((p) => p.provincia && normalizarProvincia(p.provincia) === clave);
      const agencia = mejor(delaProvincia.filter((p) => p.tipoCodigo === TIPO_AGENCIA));
      const sucursal = mejor(delaProvincia.filter((p) => p.tipoCodigo === TIPO_SUCURSAL));
      const agenciaOk = !!agencia && vigente(agencia.estado);
      const sucursalOk = !!sucursal && vigente(sucursal.estado);
      let nivel: 'ROJO' | 'AMARILLO' | 'VERDE' = 'VERDE';
      let mensaje = 'Permiso al día.';
      if (!agenciaOk && !sucursalOk) {
        nivel = 'ROJO';
        mensaje = agencia || sucursal ? 'El permiso de la provincia está vencido o sin fecha.' : 'No hay un permiso de agencia cargado.';
      } else if (g.puestos >= umbral && !sucursalOk) {
        nivel = 'AMARILLO';
        mensaje = `Llegó al límite de ${umbral} puestos y falta el permiso de sucursal.`;
      }
      return { provincia: g.provincia, puestos: g.puestos, nivel, mensaje, agencia: resumen(agencia), sucursal: resumen(sucursal) };
    });
    filas.sort((a, b) => orden[a.nivel] - orden[b.nivel] || b.puestos - a.puestos || a.provincia.localeCompare(b.provincia));
    return { umbral, filas };
  }

  // ───────────────────────────── Resumen (tarjeta del Dashboard de CP) ─────────────────────────────

  async resumen(companyId: number) {
    await this.asegurarCatalogo(companyId);
    const hoy = hoyEcuador();
    const permisos = await this.filasActivas(companyId, hoy);
    const faltantes = await this.tiposFaltantes(companyId, permisos);
    const provincias = await this.porProvincia(companyId);
    const urgentes = permisos
      .filter((p) => p.estado === 'VENCIDO' || p.estado === 'POR_VENCER')
      .sort((a, b) => (a.dias ?? 0) - (b.dias ?? 0))
      .slice(0, 5)
      .map((p) => ({ id: p.id, nombre: p.nombre, estado: p.estado, dias: p.dias, venceEl: p.venceEl }));
    return {
      vencidos: permisos.filter((p) => p.estado === 'VENCIDO').length,
      porVencer: permisos.filter((p) => p.estado === 'POR_VENCER').length,
      faltan: faltantes.length + permisos.filter((p) => p.estado === 'SIN_FECHA').length,
      provinciasEnRojo: provincias.filas.filter((f) => f.nivel === 'ROJO').length,
      provinciasEnAmarillo: provincias.filas.filter((f) => f.nivel === 'AMARILLO').length,
      urgentes,
    };
  }

  // ───────────────────────────── Archivo ─────────────────────────────

  private async guardarArchivo(companyId: number, archivo: ArchivoSubido) {
    const tipo = tipoRealDeArchivo(archivo.buffer);
    if (!tipo) throw new BadRequestException('Sube el permiso en PDF, JPG o PNG.');
    const clave = clavePermiso(companyId, randomUUID(), tipo.ext);
    const data = new Uint8Array(archivo.buffer);
    await this.prisma.storedFile.upsert({
      where: { key: clave },
      create: { key: clave, data, contentType: tipo.mime, size: archivo.buffer.length },
      update: { data, contentType: tipo.mime, size: archivo.buffer.length },
    });
    return { clave, mime: tipo.mime, nombre: nombreOriginalLimpio(archivo.originalname, tipo.ext) };
  }

  /** Pone el PDF nuevo en el permiso (renovar = fecha nueva + PDF nuevo). */
  async subirArchivo(actor: ActorPermisos, id: number, archivo: ArchivoSubido) {
    await this.filaPermiso(actor.companyId, id);
    const nuevo = await this.guardarArchivo(actor.companyId, archivo);
    await this.prisma.$executeRaw`
      UPDATE "OpPermiso" SET "archivoKey" = ${nuevo.clave}, "archivoNombre" = ${nuevo.nombre}, "archivoMime" = ${nuevo.mime}, "updatedAt" = now()
      WHERE "id" = ${id} AND "companyId" = ${actor.companyId}`;
    return this.detalle(actor.companyId, id);
  }

  async archivo(companyId: number, id: number): Promise<ArchivoDescargable> {
    const filas = await this.prisma.$queryRaw<{ archivoKey: string | null; archivoNombre: string | null; archivoMime: string | null }[]>`
      SELECT "archivoKey", "archivoNombre", "archivoMime" FROM "OpPermiso" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    const f = filas[0];
    if (!f?.archivoKey) throw new NotFoundException('Este permiso no tiene archivo adjunto.');
    const guardado = await this.prisma.storedFile.findUnique({ where: { key: f.archivoKey } });
    if (!guardado) throw new NotFoundException('No se encontró el archivo. Vuelve a adjuntarlo.');
    return {
      buffer: Buffer.from(guardado.data),
      mime: f.archivoMime ?? guardado.contentType,
      nombre: f.archivoNombre ?? 'permiso',
    };
  }
}

/** «Manabí», «MANABI» y «manabi » son la misma provincia. */
function normalizarProvincia(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
}
