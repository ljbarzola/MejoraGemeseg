import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { IA_LLAMADAS_DDL } from './ia-llamadas.schema';

/** Quién llama a la IA y qué está haciendo: lo que la Oficina de agentes muestra en la ficha. */
export interface MetaLlamada {
  /** `agente:<Agent.id>` o una clave fija (`whatsapp-bot`, `contabilidad-extractos`…). */
  agenteClave: string;
  agenteNombre: string;
  area: string;
  /** Texto corto en español: «Leyendo extracto bancario». */
  accion: string;
  companyId?: number | null;
  userId?: number | null;
  userNombre?: string | null;
  modelo?: string | null;
}

export interface UsoLlamada {
  ok: boolean;
  tokensEntrada?: number | null;
  tokensSalida?: number | null;
  /** Imágenes o videos generados. */
  unidades?: number | null;
  error?: string | null;
}

/** Orden fijo de las salas de la oficina. */
export const AREAS_OFICINA = [
  'Ventas',
  'Operaciones',
  'Custodias',
  'Cacao',
  'RRHH',
  'Contabilidad',
  'Contratación pública',
  'Marketing',
  'Sistemas',
] as const;

const DIA_MS = 24 * 3600 * 1000;
const RETENCION_DIAS = 30;
const UNA_HORA_MS = 3600 * 1000;

/** Área de la oficina según el `scope` de un Agent (los desconocidos y el Agente Gemeseg van a Sistemas). */
export function areaDeScope(scope: string | null | undefined): string {
  const s = (scope ?? '').toUpperCase();
  if (s === 'VENTAS' || s === 'VENTAS_PLANIFICADOR') return 'Ventas';
  if (s === 'CACAO') return 'Cacao';
  if (s === 'OPERACIONES') return 'Operaciones';
  if (s === 'CUSTODIA' || s === 'CUSTODIAS') return 'Custodias';
  if (s === 'BITACORAS' || s === 'ENTREGAS') return 'Contratación pública';
  if (s.startsWith('MARKETING')) return 'Marketing';
  return 'Sistemas';
}

/**
 * Meta de una llamada hecha por un Agent de la tabla (clave `agente:<id>`). Si el agente aún no tiene
 * fila se usa el scope como clave, para que igual aparezca en la oficina.
 */
export function metaDeAgente(
  agente: { id?: number | null; name?: string | null; scope?: string | null },
  accion: string,
  extra: Pick<MetaLlamada, 'companyId' | 'userId' | 'userNombre' | 'modelo'> = {},
): MetaLlamada {
  const scope = agente.scope ?? null;
  return {
    agenteClave: agente.id ? `agente:${agente.id}` : `scope:${scope ?? 'GLOBAL'}`,
    agenteNombre: agente.name?.trim() || (scope ? `Agente ${scope}` : 'Agente'),
    area: areaDeScope(scope),
    accion,
    ...extra,
  };
}

/** Tokens de entrada y salida de una respuesta de Vertex (`usageMetadata`). */
export function usoDeVertex(data: unknown): { tokensEntrada?: number; tokensSalida?: number } {
  const u = (data as { usageMetadata?: { promptTokenCount?: unknown; candidatesTokenCount?: unknown } } | null)
    ?.usageMetadata;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined);
  return { tokensEntrada: num(u?.promptTokenCount), tokensSalida: num(u?.candidatesTokenCount) };
}

/**
 * Como `IaLlamadasService.medir`, pero si el servicio no está (pruebas que arman la clase a mano) solo
 * ejecuta la función. Así los servicios que lo reciben con `@Optional()` no repiten el `if`.
 */
export async function medirIa<T>(
  ia: IaLlamadasService | undefined | null,
  meta: MetaLlamada,
  fn: () => Promise<{ valor: T; tokensEntrada?: number; tokensSalida?: number; unidades?: number }>,
): Promise<T> {
  if (!ia) return (await fn()).valor;
  return ia.medir(meta, fn);
}

/**
 * Registro de cada llamada a la IA para la «Oficina de agentes». REGLA: registrar nunca rompe ni frena la
 * llamada de IA: todo error de aquí se atrapa y solo deja un aviso en el log.
 */
@Injectable()
export class IaLlamadasService implements OnModuleInit {
  private readonly logger = new Logger(IaLlamadasService.name);
  private ultimaLimpieza = 0;

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      for (const sql of IA_LLAMADAS_DDL) await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(`No se pudieron asegurar las tablas de la Oficina de agentes: ${(err as Error).message}`);
      return;
    }
    await this.limpiarViejas(true);
  }

  /** Borra lo de más de 30 días; fuera del arranque, como mucho una vez por hora. */
  private async limpiarViejas(forzar = false) {
    const ahora = Date.now();
    if (!forzar && ahora - this.ultimaLimpieza < UNA_HORA_MS) return;
    this.ultimaLimpieza = ahora;
    try {
      const limite = new Date(ahora - RETENCION_DIAS * DIA_MS).toISOString();
      await this.prisma.$executeRaw`DELETE FROM "IaLlamada" WHERE "inicio" < ${limite}::timestamp`;
    } catch (err) {
      this.logger.warn(`No se pudo limpiar el historial de llamadas de IA: ${(err as Error).message}`);
    }
  }

  /** Anota que una llamada empezó. Devuelve su id, o null si no se pudo anotar (la llamada sigue igual). */
  async iniciar(meta: MetaLlamada, inicio: Date = new Date()): Promise<number | null> {
    try {
      void this.limpiarViejas();
      const filas = await this.prisma.$queryRaw<{ id: number }[]>`
        INSERT INTO "IaLlamada"
          ("agenteClave", "agenteNombre", "area", "accion", "companyId", "userId", "userNombre", "modelo", "estado", "inicio")
        VALUES (
          ${meta.agenteClave.slice(0, 120)}, ${meta.agenteNombre.slice(0, 200)}, ${meta.area},
          ${meta.accion.slice(0, 200)}, ${meta.companyId ?? null}::int, ${meta.userId ?? null}::int,
          ${meta.userNombre ? meta.userNombre.slice(0, 200) : null}::text,
          ${meta.modelo ?? null}::text, 'EN_CURSO', ${inicio.toISOString()}::timestamp
        )
        RETURNING "id"`;
      return filas[0]?.id ?? null;
    } catch (err) {
      this.logger.warn(`No se pudo anotar el inicio de una llamada de IA: ${(err as Error).message}`);
      return null;
    }
  }

  /** Cierra una llamada anotada con `iniciar`. Sin id (no se pudo anotar) no hace nada. */
  async terminar(id: number | null, uso: UsoLlamada, modelo?: string | null, fin: Date = new Date()): Promise<void> {
    if (id === null || id === undefined) return;
    try {
      const entero = (v: number | null | undefined) =>
        typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : null;
      const finIso = fin.toISOString();
      const error = uso.ok ? null : this.sanear(uso.error);
      await this.prisma.$executeRaw`
        UPDATE "IaLlamada"
           SET "estado" = ${uso.ok ? 'OK' : 'ERROR'},
               "error" = ${error}::text,
               "tokensEntrada" = ${entero(uso.tokensEntrada)}::int,
               "tokensSalida" = ${entero(uso.tokensSalida)}::int,
               "unidades" = ${entero(uso.unidades)}::int,
               "modelo" = COALESCE(${modelo ?? null}::text, "modelo"),
               "fin" = ${finIso}::timestamp,
               "duracionMs" = GREATEST(0, (EXTRACT(EPOCH FROM (${finIso}::timestamp - "inicio")) * 1000))::int
         WHERE "id" = ${id}`;
    } catch (err) {
      this.logger.warn(`No se pudo anotar el cierre de una llamada de IA: ${(err as Error).message}`);
    }
  }

  /**
   * Para lo que corre fuera de la app y solo avisa al terminar (rutinas de Mejora continua): una fila ya
   * cerrada, con inicio = ahora − duración si se conoce.
   */
  async registrarTerminada(
    meta: MetaLlamada,
    uso: UsoLlamada,
    duracionMs?: number | null,
  ): Promise<void> {
    try {
      const fin = new Date();
      const dur = typeof duracionMs === 'number' && Number.isFinite(duracionMs) && duracionMs > 0 ? duracionMs : 0;
      const id = await this.iniciar(meta, new Date(fin.getTime() - dur));
      await this.terminar(id, uso, meta.modelo ?? null, fin);
    } catch (err) {
      this.logger.warn(`No se pudo anotar una llamada de IA: ${(err as Error).message}`);
    }
  }

  /**
   * Inicia, ejecuta, termina y relanza el error de `fn` (el llamador lo maneja como antes). `fn` devuelve
   * el valor y, si los conoce, los tokens y unidades.
   */
  async medir<T>(
    meta: MetaLlamada,
    fn: () => Promise<{ valor: T; tokensEntrada?: number; tokensSalida?: number; unidades?: number }>,
  ): Promise<T> {
    const id = await this.iniciar(meta);
    try {
      const r = await fn();
      await this.terminar(id, {
        ok: true,
        tokensEntrada: r.tokensEntrada,
        tokensSalida: r.tokensSalida,
        unidades: r.unidades,
      });
      return r.valor;
    } catch (e) {
      await this.terminar(id, { ok: false, error: this.errorCorto(e) });
      throw e;
    }
  }

  /** Mensaje corto y clasificado; nunca el cuerpo crudo del proveedor ni un stack. */
  errorCorto(e: unknown): string {
    const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : '';
    const nombre = e instanceof Error ? e.name : '';
    const estado =
      msg.match(/respondi[óo][^0-9]{0,30}(\d{3})\b/i) ?? msg.match(/\b(?:Vertex|Veo)\b[^0-9]{0,24}(\d{3})\b/i);
    if (estado) return `Vertex respondió ${estado[1]}`;
    if (/respondi[óo] con un error|no respondi[óo] bien/i.test(msg)) return 'Vertex respondió con un error';
    if (nombre === 'AbortError' || nombre === 'TimeoutError' || /timeout|timed out|tiempo|abort|ETIMEDOUT/i.test(msg)) {
      return 'Tiempo agotado';
    }
    if (/json|formato|parse|inesperad|unexpected token|entender la respuesta/i.test(msg)) {
      return 'Respuesta con formato inesperado';
    }
    if (/fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|network|socket|no se pudo conectar/i.test(msg)) {
      return 'Sin conexión con Vertex';
    }
    if (/vac[ií]a|empty|sin contenido|no devolvi/i.test(msg)) return 'Respuesta vacía';
    return 'Error inesperado';
  }

  /** Lo que llega como `error` se guarda corto y en una sola línea. */
  private sanear(error: string | null | undefined): string {
    const t = (error ?? '').replace(/\s+/g, ' ').trim();
    return (t || 'Error inesperado').slice(0, 200);
  }

  /**
   * Meta para el agente del sistema (sin dueño) de un `scope` (los trabajadores: lector de bitácoras, de
   * entregas…). Si no existe la fila igual devuelve una meta usable con `nombreSiFalta`.
   */
  async metaPorScope(
    scope: string,
    accion: string,
    extra: { companyId?: number | null; userId?: number | null; userNombre?: string | null; modelo?: string | null } = {},
    nombreSiFalta?: string,
  ): Promise<MetaLlamada> {
    let agente: { id: number; name: string } | null = null;
    let userNombre = extra.userNombre ?? null;
    try {
      agente = await this.prisma.agent.findFirst({ where: { createdBy: null, scope }, select: { id: true, name: true } });
      if (!userNombre && extra.userId) {
        const u = await this.prisma.user.findUnique({ where: { id: extra.userId }, select: { fullName: true } });
        userNombre = u?.fullName ?? null;
      }
    } catch (err) {
      this.logger.warn(`No se pudo leer el agente para anotar la llamada: ${(err as Error).message}`);
    }
    return metaDeAgente({ id: agente?.id, name: agente?.name ?? nombreSiFalta, scope }, accion, { ...extra, userNombre });
  }

  /**
   * Meta para un Agent de la tabla conocido solo por su id (nombre y scope salen de la base) y, si se da
   * `userId`, el nombre de quien pregunta. Si la consulta falla igual devuelve una meta usable.
   */
  async metaAgentePorId(
    agentId: number,
    accion: string,
    extra: { companyId?: number | null; userId?: number | null; userNombre?: string | null; modelo?: string | null } = {},
  ): Promise<MetaLlamada> {
    let agente: { id: number; name: string; scope: string } | null = null;
    let userNombre = extra.userNombre ?? null;
    try {
      agente = await this.prisma.agent.findUnique({
        where: { id: agentId },
        select: { id: true, name: true, scope: true },
      });
      if (!userNombre && extra.userId) {
        const u = await this.prisma.user.findUnique({ where: { id: extra.userId }, select: { fullName: true } });
        userNombre = u?.fullName ?? null;
      }
    } catch (err) {
      this.logger.warn(`No se pudo leer el agente para anotar la llamada: ${(err as Error).message}`);
    }
    return metaDeAgente(agente ?? { id: agentId }, accion, { ...extra, userNombre });
  }
}
