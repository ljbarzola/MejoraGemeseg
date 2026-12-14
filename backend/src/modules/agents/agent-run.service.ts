import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AGENT_RUN_DDL } from './agent-run.schema';
import { MetaLlamada, metaDeAgente } from '../ai/ia-llamadas/ia-llamadas.service';
import {
  INSTRUCCIONES_BITACORA_RESUMEN_POR_DEFECTO,
  INSTRUCCIONES_BITACORAS_POR_DEFECTO,
  INSTRUCCIONES_ENTREGAS_POR_DEFECTO,
  INSTRUCCIONES_MARKETING_ESTRATEGA_POR_DEFECTO,
  INSTRUCCIONES_MARKETING_REVISOR_POR_DEFECTO,
  INSTRUCCIONES_VENTAS_PLANIFICADOR_POR_DEFECTO,
  NOMBRE_AGENTE_BITACORA_RESUMEN,
  NOMBRE_AGENTE_BITACORAS,
  NOMBRE_AGENTE_ENTREGAS,
  NOMBRE_AGENTE_MARKETING_ESTRATEGA,
  NOMBRE_AGENTE_MARKETING_REVISOR,
  NOMBRE_AGENTE_VENTAS_PLANIFICADOR,
  SCOPE_BITACORA_RESUMEN,
  SCOPE_BITACORAS,
  SCOPE_ENTREGAS,
  SCOPE_MARKETING_ESTRATEGA,
  SCOPE_MARKETING_REVISOR,
  SCOPE_VENTAS_PLANIFICADOR,
} from './agent-trabajadores.const';

export interface RegistroDeAgente {
  agentId: number | null;
  agentNombre: string;
  agentScope: string | null;
  companyId: number | null;
  userId: number | null;
  userNombre: string | null;
  accion: string;
  resumen?: string | null;
  entidadTipo?: string | null;
  entidadId?: number | null;
  modelo?: string | null;
  tokensEntrada?: number | null;
  tokensSalida?: number | null;
  duracionMs?: number | null;
  exito: boolean;
  error?: string | null;
  detalle?: Record<string, unknown> | null;
}

export interface AgenteTrabajador {
  id: number;
  name: string;
  isActive: boolean;
  instructions: string;
  scope: string;
}

/**
 * Registro de actividad de los agentes que trabajan solos (tabla AgentRun) y
 * siembra de esos agentes en el catálogo. Un fallo al registrar nunca debe
 * deshacer el trabajo del agente: solo se deja constancia en el log.
 */
@Injectable()
export class AgentRunService implements OnModuleInit {
  private readonly logger = new Logger(AgentRunService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      for (const sql of AGENT_RUN_DDL) await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(
        `No se pudo asegurar la tabla AgentRun: ${(err as Error).message}`,
      );
    }
    try {
      await this.sembrarRevisorDeBitacoras();
    } catch (err) {
      this.logger.warn(
        `No se pudo sembrar el Agente Revisor de Bitácoras: ${(err as Error).message}`,
      );
    }
    try {
      await this.sembrarRevisorDeEntregas();
    } catch (err) {
      this.logger.warn(
        `No se pudo sembrar el Agente Revisor de Entregas: ${(err as Error).message}`,
      );
    }
    try {
      await this.sembrarRedactorDeResumen();
    } catch (err) {
      this.logger.warn(
        `No se pudo sembrar el Agente Redactor del Resumen del Día: ${(err as Error).message}`,
      );
    }
    try {
      await this.sembrarAgenteMarketing();
    } catch (err) {
      this.logger.warn(
        `No se pudieron sembrar los agentes de Marketing: ${(err as Error).message}`,
      );
    }
    try {
      await this.sembrarPlanificadorDeVentas();
    } catch (err) {
      this.logger.warn(
        `No se pudo sembrar el Agente Planificador de Visitas: ${(err as Error).message}`,
      );
    }
  }

  private async sembrarPlanificadorDeVentas() {
    const existe = await this.prisma.agent.findFirst({
      where: { createdBy: null, scope: SCOPE_VENTAS_PLANIFICADOR },
      select: { id: true },
    });
    if (existe) return;
    await this.prisma.agent.create({
      data: {
        name: NOMBRE_AGENTE_VENTAS_PLANIFICADOR,
        instructions: INSTRUCCIONES_VENTAS_PLANIFICADOR_POR_DEFECTO,
        scope: SCOPE_VENTAS_PLANIFICADOR,
        isDefault: false,
      },
    });
  }

  private async sembrarAgenteMarketing() {
    const agentes = [
      {
        scope: SCOPE_MARKETING_ESTRATEGA,
        name: NOMBRE_AGENTE_MARKETING_ESTRATEGA,
        instructions: INSTRUCCIONES_MARKETING_ESTRATEGA_POR_DEFECTO,
      },
      {
        scope: SCOPE_MARKETING_REVISOR,
        name: NOMBRE_AGENTE_MARKETING_REVISOR,
        instructions: INSTRUCCIONES_MARKETING_REVISOR_POR_DEFECTO,
      },
    ];
    for (const agente of agentes) {
      const existe = await this.prisma.agent.findFirst({
        where: { createdBy: null, scope: agente.scope },
        select: { id: true },
      });
      if (existe) continue;
      await this.prisma.agent.create({
        data: {
          name: agente.name,
          instructions: agente.instructions,
          scope: agente.scope,
          isDefault: false,
        },
      });
    }
  }

  private async sembrarRedactorDeResumen() {
    const existe = await this.prisma.agent.findFirst({
      where: { createdBy: null, scope: SCOPE_BITACORA_RESUMEN },
      select: { id: true },
    });
    if (existe) return;
    await this.prisma.agent.create({
      data: {
        name: NOMBRE_AGENTE_BITACORA_RESUMEN,
        instructions: INSTRUCCIONES_BITACORA_RESUMEN_POR_DEFECTO,
        scope: SCOPE_BITACORA_RESUMEN,
        isDefault: false,
      },
    });
  }

  private async sembrarRevisorDeEntregas() {
    const existe = await this.prisma.agent.findFirst({
      where: { createdBy: null, scope: SCOPE_ENTREGAS },
      select: { id: true },
    });
    if (existe) return;
    await this.prisma.agent.create({
      data: {
        name: NOMBRE_AGENTE_ENTREGAS,
        instructions: INSTRUCCIONES_ENTREGAS_POR_DEFECTO,
        scope: SCOPE_ENTREGAS,
        isDefault: false,
      },
    });
  }

  // Nunca pisa uno que ya exista: su texto se edita desde Sistemas → Agentes.
  private async sembrarRevisorDeBitacoras() {
    const existe = await this.prisma.agent.findFirst({
      where: { createdBy: null, scope: SCOPE_BITACORAS },
      select: { id: true },
    });
    if (existe) return;
    await this.prisma.agent.create({
      data: {
        name: NOMBRE_AGENTE_BITACORAS,
        instructions: INSTRUCCIONES_BITACORAS_POR_DEFECTO,
        scope: SCOPE_BITACORAS,
        isDefault: false,
      },
    });
  }

  /** El agente trabajador de un scope (null si aún no existe). */
  async obtenerTrabajador(scope: string): Promise<AgenteTrabajador | null> {
    return this.prisma.agent.findFirst({
      where: { createdBy: null, scope },
      select: {
        id: true,
        name: true,
        isActive: true,
        instructions: true,
        scope: true,
      },
    });
  }

  /**
   * Meta para anotar en la Oficina de agentes una llamada de IA de un agente trabajador (clave `agente:<id>`).
   * Nunca falla: si no se puede leer el agente o la persona, se anota con lo que haya.
   */
  async metaTrabajador(
    scope: string,
    accion: string,
    extra: { companyId?: number | null; userId?: number | null; userNombre?: string | null; modelo?: string | null } = {},
    nombreSiFalta?: string,
  ): Promise<MetaLlamada> {
    let userNombre = extra.userNombre ?? null;
    let agente: AgenteTrabajador | null = null;
    try {
      agente = await this.obtenerTrabajador(scope);
      if (!userNombre && extra.userId) {
        const u = await this.prisma.user.findUnique({ where: { id: extra.userId }, select: { fullName: true } });
        userNombre = u?.fullName ?? null;
      }
    } catch (err) {
      this.logger.warn(`No se pudo leer el agente para anotar la llamada: ${(err as Error).message}`);
    }
    return metaDeAgente({ id: agente?.id, name: agente?.name ?? nombreSiFalta, scope }, accion, {
      ...extra,
      userNombre,
    });
  }

  async registrar(r: RegistroDeAgente): Promise<void> {
    try {
      await this.prisma.agentRun.create({
        data: {
          agentId: r.agentId,
          agentNombre: r.agentNombre,
          agentScope: r.agentScope,
          companyId: r.companyId,
          userId: r.userId,
          userNombre: r.userNombre,
          accion: r.accion,
          resumen: r.resumen ?? null,
          entidadTipo: r.entidadTipo ?? null,
          entidadId: r.entidadId ?? null,
          modelo: r.modelo ?? null,
          tokensEntrada: r.tokensEntrada ?? null,
          tokensSalida: r.tokensSalida ?? null,
          duracionMs: r.duracionMs ?? null,
          exito: r.exito,
          error: r.error ? r.error.slice(0, 1000) : null,
          detalle: r.detalle
            ? (r.detalle as Prisma.InputJsonObject)
            : undefined,
        },
      });
    } catch (err) {
      this.logger.warn(
        `No se pudo registrar la actividad del agente: ${(err as Error).message}`,
      );
    }
  }

  /** `companyId` null = super admin: ve todas las empresas. */
  async listar(
    companyId: number | null,
    filtros: {
      agentId?: number;
      agentNombre?: string;
      exito?: boolean;
      limit?: number;
      offset?: number;
    },
  ) {
    const where = {
      ...(companyId !== null ? { companyId } : {}),
      ...(filtros.agentId ? { agentId: filtros.agentId } : {}),
      ...(filtros.agentNombre ? { agentNombre: filtros.agentNombre } : {}),
      ...(filtros.exito !== undefined ? { exito: filtros.exito } : {}),
    };
    const limit = Math.min(Math.max(filtros.limit ?? 50, 1), 200);
    const [total, items] = await Promise.all([
      this.prisma.agentRun.count({ where }),
      this.prisma.agentRun.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: Math.max(filtros.offset ?? 0, 0),
      }),
    ]);
    return { total, items };
  }

  /** Por agente, lo ocurrido en los últimos `dias`. */
  async resumen(companyId: number | null, dias = 30) {
    const desde = new Date(Date.now() - Math.max(dias, 1) * 86400000);
    const runs = await this.prisma.agentRun.findMany({
      where: {
        ...(companyId !== null ? { companyId } : {}),
        createdAt: { gte: desde },
      },
      select: {
        agentId: true,
        agentNombre: true,
        exito: true,
        duracionMs: true,
        tokensEntrada: true,
        tokensSalida: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    const porAgente = new Map<
      string,
      {
        agentId: number | null;
        agentNombre: string;
        ejecuciones: number;
        errores: number;
        duraciones: number[];
        tokens: number;
        ultima: Date;
      }
    >();
    for (const r of runs) {
      const clave = `${r.agentId ?? 'x'}|${r.agentNombre}`;
      const a = porAgente.get(clave) ?? {
        agentId: r.agentId,
        agentNombre: r.agentNombre,
        ejecuciones: 0,
        errores: 0,
        duraciones: [],
        tokens: 0,
        ultima: r.createdAt,
      };
      a.ejecuciones++;
      if (!r.exito) a.errores++;
      if (r.duracionMs !== null) a.duraciones.push(r.duracionMs);
      a.tokens += (r.tokensEntrada ?? 0) + (r.tokensSalida ?? 0);
      porAgente.set(clave, a);
    }
    return {
      dias,
      agentes: [...porAgente.values()].map((a) => ({
        agentId: a.agentId,
        agentNombre: a.agentNombre,
        ejecuciones: a.ejecuciones,
        errores: a.errores,
        duracionPromedioMs: a.duraciones.length
          ? Math.round(
              a.duraciones.reduce((x, y) => x + y, 0) / a.duraciones.length,
            )
          : null,
        tokens: a.tokens,
        ultima: a.ultima,
      })),
    };
  }
}
