import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AiVentasQueries, textoParam } from './ai-ventas.queries';
import { AiVentasInvestigacionQueries } from './ai-ventas-investigacion.queries';
import { AiVentasPlanQueries } from './ai-ventas-plan.queries';
import { AiCacaoQueries } from './ai-cacao.queries';
import { AiCustodiasQueries } from './ai-custodias.queries';
import { AiOperacionesQueries } from './ai-operaciones.queries';

// Qué sección de permisos es dueña de cada intención — AiService la consulta
// antes de ejecutar cualquier intención aquí abajo (ver canUseIntent en
// ai.service.ts). `null` = sin dueño de sección, se ejecuta igual que hoy sin
// verificar nada (las 5 intenciones originales de Proyectos/Tareas/Usuario:
// PROJECTS es siempre visible para cualquier usuario de todos modos, y esto
// es una continuación deliberada del comportamiento previo, no un hueco
// nuevo introducido por este cambio).
export const INTENT_SECTION: Record<string, string | null> = {
  list_projects: null,
  count_tasks_by_status: null,
  user_info: null,
  project_summary: null,
  list_my_tasks: null,
  // Cacao: las consultas las hace el Agente de Cacao (ai-cacao.queries.ts); los nombres deben
  // coincidir con INTENCIONES_CACAO (agent-profiles.util.ts) y con CACAO_AYUDA.
  cacao_resumen: 'CACAO',
  cacao_proveedor: 'CACAO',
  // El dinero de Cacao (2026-12-18) va con su propio permiso: cacao_resumen y cacao_proveedor son mixtas
  // (acopio + dinero), así que corren con CACAO pero sin cifras de dinero salvo que se tenga CACAO_PAGOS.
  cacao_por_pagar: 'CACAO_PAGOS',
  cacao_liquidaciones: 'CACAO_PAGOS',
  cacao_recepciones: 'CACAO',
  cacao_lotes: 'CACAO',
  cacao_precios: 'CACAO_PAGOS',
  cacao_anticipos: 'CACAO_PAGOS',
  cacao_proveedores_incompletos: 'CACAO',
  cacao_reglas: 'CACAO_PAGOS',
  // Custodias (2026-11-16): las consultas en vivo son del Agente de Custodia, sin dinero.
  custodias_resumen: 'CUSTODIAS',
  custodia_viajes: 'CUSTODIAS',
  custodia_lista: 'CUSTODIAS',
  custodia_antiguedad: 'CUSTODIAS',
  custodia_placas_puerto: 'CUSTODIAS',
  custodia_top_hacienda: 'CUSTODIAS',
  // Operaciones (2026-11-19): el Agente de Operaciones solo LEE, sin dinero.
  operaciones_resumen: 'OPERACIONES',
  operaciones_hoy: 'OPERACIONES',
  operaciones_faltas: 'OPERACIONES',
  operaciones_bitacoras: 'OPERACIONES',
  operaciones_supervision: 'OPERACIONES',
  operaciones_armas: 'OPERACIONES',
  operaciones_stock: 'OPERACIONES',
  operaciones_contratos: 'OPERACIONES',
  rrhh_resumen_personal: 'RRHH',
  // Ventas: todas leen Clientes/Contratos (ver ai-ventas.queries.ts). Los
  // nombres deben coincidir con los de capabilities-prompt.util.ts.
  ventas_resumen: 'VENTAS',
  ventas_clientes_hoy: 'VENTAS',
  ventas_cliente: 'VENTAS',
  ventas_clientes_lista: 'VENTAS',
  ventas_estancados: 'VENTAS',
  ventas_por_responsable: 'VENTAS',
  ventas_periodo: 'VENTAS',
  ventas_contratos: 'VENTAS',
  ventas_documentos: 'VENTAS',
  ventas_expediente: 'VENTAS',
  ventas_cartera: 'VENTAS',
  ventas_perdidos: 'VENTAS',
  ventas_embudo: 'VENTAS',
  ventas_prioridades: 'VENTAS',
  ventas_inactivos: 'VENTAS',
};

@Injectable()
export class AiProcessor {
  constructor(
    private prisma: PrismaService,
    private ventas: AiVentasQueries,
    private investigacion: AiVentasInvestigacionQueries,
    private plan: AiVentasPlanQueries,
    private cacao: AiCacaoQueries,
    private custodias: AiCustodiasQueries,
    private operaciones: AiOperacionesQueries,
  ) {}

  // Expediente de un cliente conocido por su id: lo usa AiService cuando el chat se abre desde la
  // ficha de ese cliente (el permiso de Ventas ya se comprobó antes de llegar aquí).
  expedienteDeCliente(companyId: number, clienteId: number): Promise<string> {
    return this.investigacion.expedientePorId(companyId, clienteId);
  }

  async executeQuery(
    intent: string,
    params: any,
    userId: number,
    companyId?: number | null,
    /** Solo para las consultas mixtas de Cacao: ¿quien pregunta tiene el permiso de dinero (CACAO_PAGOS)? Sin decirlo, no. */
    conDineroCacao = false,
  ): Promise<string> {
    switch (intent) {
      case 'list_projects':
        return this.listProjects(userId);
      case 'count_tasks_by_status':
        return this.countTasksByStatus(params.projectId);
      case 'user_info':
        return this.userInfo(userId);
      case 'project_summary':
        return this.projectSummary(params.projectId);
      case 'list_my_tasks':
        return this.listMyTasks(userId);
      case 'cacao_resumen':
      case 'cacao_proveedor':
      case 'cacao_por_pagar':
      case 'cacao_liquidaciones':
      case 'cacao_recepciones':
      case 'cacao_lotes':
      case 'cacao_precios':
      case 'cacao_anticipos':
      case 'cacao_proveedores_incompletos':
      case 'cacao_reglas':
        return this.cacaoQuery(intent, params, userId, companyId, conDineroCacao);
      case 'custodias_resumen':
      case 'custodia_viajes':
      case 'custodia_lista':
      case 'custodia_antiguedad':
      case 'custodia_placas_puerto':
      case 'custodia_top_hacienda':
        return this.custodiasQuery(intent, params, companyId);
      case 'operaciones_resumen':
      case 'operaciones_hoy':
      case 'operaciones_faltas':
      case 'operaciones_bitacoras':
      case 'operaciones_supervision':
      case 'operaciones_armas':
      case 'operaciones_stock':
      case 'operaciones_contratos':
        return this.operacionesQuery(intent, params, companyId);
      case 'rrhh_resumen_personal':
        return this.rrhhResumenPersonal(companyId);
      case 'ventas_resumen':
      case 'ventas_clientes_hoy':
      case 'ventas_cliente':
      case 'ventas_clientes_lista':
      case 'ventas_estancados':
      case 'ventas_por_responsable':
      case 'ventas_periodo':
      case 'ventas_contratos':
      case 'ventas_documentos':
      case 'ventas_expediente':
      case 'ventas_cartera':
      case 'ventas_perdidos':
      case 'ventas_embudo':
      case 'ventas_prioridades':
      case 'ventas_inactivos':
        return this.ventasQuery(intent, params, userId, companyId);
      default:
        return '';
    }
  }

  // Cacao: todas las consultas leen solo la empresa de quien pregunta (ver ai-cacao.queries.ts).
  private async cacaoQuery(
    intent: string,
    params: any,
    userId: number,
    companyId: number | null | undefined,
    conDinero: boolean,
  ): Promise<string> {
    if (!companyId) return 'No hay empresa asociada para consultar Cacao.';
    switch (intent) {
      case 'cacao_proveedor':
        return this.cacao.proveedor(companyId, textoParam(params?.nombre), conDinero);
      case 'cacao_por_pagar':
        return this.cacao.porPagar(companyId, textoParam(params?.estado));
      case 'cacao_liquidaciones':
        return this.cacao.liquidaciones(companyId, userId, textoParam(params?.estado));
      case 'cacao_recepciones':
        return this.cacao.recepciones(companyId, textoParam(params?.rango), conDinero);
      case 'cacao_lotes':
        return this.cacao.lotes(companyId, textoParam(params?.estado), conDinero);
      case 'cacao_precios':
        return this.cacao.precios(companyId, textoParam(params?.rango));
      case 'cacao_anticipos':
        return this.cacao.anticipos(companyId);
      case 'cacao_proveedores_incompletos':
        return this.cacao.proveedoresIncompletos(companyId);
      case 'cacao_reglas':
        return this.cacao.reglas(companyId, userId);
      default:
        return this.cacao.resumen(companyId, conDinero);
    }
  }

  // Custodias: solo viajes y personal, nunca dinero (ver ai-custodias.queries.ts).
  private async custodiasQuery(
    intent: string,
    params: any,
    companyId?: number | null,
  ): Promise<string> {
    if (!companyId) return 'No hay empresa asociada para consultar Custodias.';
    switch (intent) {
      case 'custodia_lista':
        return this.custodias.lista(companyId, textoParam(params?.estado), textoParam(params?.dias));
      case 'custodia_viajes':
        return this.custodias.viajes(companyId, textoParam(params?.nombre));
      case 'custodia_antiguedad':
        return this.custodias.antiguedad(companyId, textoParam(params?.nombre));
      case 'custodia_placas_puerto':
        return this.custodias.placasPuerto(companyId);
      case 'custodia_top_hacienda':
        return this.custodias.topHacienda(companyId);
      default:
        return this.custodias.resumen(companyId);
    }
  }

  // Operaciones: solo lectura de lo que ya muestran sus pantallas (ver ai-operaciones.queries.ts).
  private async operacionesQuery(
    intent: string,
    params: any,
    companyId?: number | null,
  ): Promise<string> {
    if (!companyId) return 'No hay empresa asociada para consultar Operaciones.';
    switch (intent) {
      case 'operaciones_hoy':
        return this.operaciones.hoy(companyId, textoParam(params?.puesto));
      case 'operaciones_faltas':
        return this.operaciones.faltas(companyId, textoParam(params?.dias));
      case 'operaciones_bitacoras':
        return this.operaciones.bitacoras(companyId, textoParam(params?.dias));
      case 'operaciones_supervision':
        return this.operaciones.supervision(companyId);
      case 'operaciones_armas':
        return this.operaciones.armas(companyId);
      case 'operaciones_stock':
        return this.operaciones.stock(companyId);
      case 'operaciones_contratos':
        return this.operaciones.contratos(companyId);
      default:
        return this.operaciones.resumen(companyId);
    }
  }

  private async rrhhResumenPersonal(companyId?: number | null): Promise<string> {
    if (!companyId) return 'No hay empresa asociada para consultar RRHH.';
    const [totalPersonal, vacantesAbiertas] = await Promise.all([
      this.prisma.guardiaFichaPersonal.count({ where: { companyId } }),
      this.prisma.jobPosition.count({
        where: { companyId, estado: 'ABIERTA' },
      }),
    ]);
    return [
      `Personal con ficha registrada: ${totalPersonal}`,
      `Vacantes abiertas: ${vacantesAbiertas}`,
    ].join('\n');
  }

  // Ventas: todas las consultas leen Clientes y Contratos (ver
  // ai-ventas.queries.ts). A propósito NO leen Leads/Visitas: esos submódulos
  // están "Próximamente" y el asistente no debe saber que existen.
  private async ventasQuery(
    intent: string,
    params: any,
    userId: number,
    companyId?: number | null,
  ): Promise<string> {
    if (!companyId) return 'No hay empresa asociada para consultar Ventas.';
    switch (intent) {
      case 'ventas_clientes_hoy':
        return this.ventas.clientesHoy(companyId, userId);
      case 'ventas_cliente':
        return this.ventas.cliente(companyId, textoParam(params?.nombre));
      case 'ventas_clientes_lista':
        return this.ventas.lista(companyId, userId, {
          etapa: textoParam(params?.etapa),
          responsable: textoParam(params?.responsable),
          seguimiento: textoParam(params?.seguimiento),
        });
      case 'ventas_estancados':
        return this.ventas.estancados(companyId, userId);
      case 'ventas_por_responsable':
        return this.ventas.porResponsable(companyId, userId);
      case 'ventas_periodo':
        return this.ventas.periodo(companyId, userId, textoParam(params?.rango));
      case 'ventas_contratos':
        return this.investigacion.contratos(companyId, textoParam(params?.estado));
      case 'ventas_documentos':
        return this.ventas.documentos(companyId, textoParam(params?.estado));
      case 'ventas_expediente':
        return this.investigacion.expediente(companyId, textoParam(params?.cliente));
      case 'ventas_cartera':
        return this.investigacion.cartera(companyId, userId);
      case 'ventas_perdidos':
        return this.investigacion.perdidos(companyId, userId, textoParam(params?.rango));
      case 'ventas_embudo':
        return this.investigacion.embudo(companyId, userId, textoParam(params?.rango));
      case 'ventas_prioridades':
        return this.plan.prioridades(companyId, userId, textoParam(params?.alcance));
      case 'ventas_inactivos':
        return this.plan.inactivos(companyId);
      default:
        return this.ventas.resumen(companyId, userId);
    }
  }

  private async listProjects(userId: number): Promise<string> {
    const projects = await this.prisma.project.findMany({
      where: {
        OR: [{ createdById: userId }, { members: { some: { userId } } }],
      },
      include: {
        _count: { select: { tasks: true, members: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (projects.length === 0)
      return 'No participas en ningún proyecto actualmente.';

    const list = projects
      .map(
        (p) =>
          `- ${p.name} [${p.status}] (${p._count.tasks} tareas, ${p._count.members} miembros)`,
      )
      .join('\n');

    return `Tus proyectos:\n${list}`;
  }

  private async countTasksByStatus(projectId?: number): Promise<string> {
    const where = projectId ? { projectId } : {};
    const tasks = await this.prisma.task.groupBy({
      by: ['status'],
      where,
      _count: { id: true },
    });

    if (tasks.length === 0) return 'No hay tareas registradas.';

    const counts = tasks.map((t) => `${t.status}: ${t._count.id}`).join(', ');
    return `Tareas por estado: ${counts}`;
  }

  private async userInfo(userId: number): Promise<string> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      include: {
        department: true,
        roleRelation: true,
        _count: {
          select: {
            createdProjects: true,
            projectMemberships: true,
            taskAssignees: true,
          },
        },
      },
    });

    if (!user) return 'No se encontró información del usuario.';

    return [
      `Nombre: ${user.fullName}`,
      `Correo: ${user.email}`,
      `Rol sistema: ${user.role}`,
      `Cargo: ${user.position || 'No definido'}`,
      `Departamento: ${user.departmentId ? 'Asignado' : 'No asignado'}`,
      `Proyectos creados: ${user._count.createdProjects}`,
      `Proyectos como miembro: ${user._count.projectMemberships}`,
      `Tareas asignadas: ${user._count.taskAssignees}`,
    ].join('\n');
  }

  private async projectSummary(projectId?: number): Promise<string> {
    if (!projectId) return 'Necesito el ID del proyecto para darte un resumen.';

    const project = await this.prisma.project.findUnique({
      where: { id: projectId },
      include: {
        _count: { select: { tasks: true, members: true } },
        members: { include: { user: { select: { fullName: true } } } },
      },
    });

    if (!project) return 'Proyecto no encontrado.';

    const members = project.members.map((m) => m.user.fullName).join(', ');
    return [
      `Proyecto: ${project.name}`,
      `Estado: ${project.status}`,
      `Descripción: ${project.description || 'Sin descripción'}`,
      `Tareas: ${project._count.tasks}`,
      `Miembros: ${members}`,
    ].join('\n');
  }

  private async listMyTasks(userId: number): Promise<string> {
    const taskAssignees = await this.prisma.taskAssignee.findMany({
      where: { userId, role: 'RESPONSABLE' },
      include: {
        task: {
          include: { project: { select: { name: true } } },
        },
      },
      orderBy: { task: { createdAt: 'desc' } },
      take: 10,
    });

    if (taskAssignees.length === 0)
      return 'No tienes tareas asignadas actualmente.';

    const list = taskAssignees
      .map(
        (ta) =>
          `- ${ta.task.title} [${ta.task.status}] (${ta.task.project?.name ?? 'Sin proyecto'})${ta.task.endDate ? ` - hasta ${ta.task.endDate.toLocaleDateString('es-EC')}` : ''}`,
      )
      .join('\n');

    return `Tus tareas:\n${list}`;
  }
}
