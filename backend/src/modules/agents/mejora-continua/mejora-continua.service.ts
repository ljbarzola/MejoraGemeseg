import axios from 'axios';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleInit,
  ServiceUnavailableException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { GmailMailService } from '../../mail/gmail-mail.service';
import { PermissionsService } from '../../permissions/permissions.service';
import { AgentRunService } from '../agent-run.service';
import { IaLlamadasService } from '../../ai/ia-llamadas/ia-llamadas.service';
import { MEJORA_CONTINUA_DDL } from './mejora-continua.schema';
import { FilaFoto, FotoDatos, SQL_FOTO, armarFoto, compararFotos } from './mejora-continua.datos.util';
import {
  ACCIONES_DECISION,
  AccionDecision,
  ESTADOS_DECIDIBLES,
  ESTADOS_PROPUESTA,
  ESTADOS_QUE_OCUPAN_CUPO,
  Ejecucion,
  EstadoPropuesta,
  LIMITE_APROBADAS_A_LA_VEZ,
  armarBrief,
  armarBriefAutomatico,
  esSemanaValida,
  listaDeTextos,
  normalizarPropuesta,
  normalizarReporte,
  semanaEcuador,
  transicionReporte,
} from './mejora-continua.util';
import { urlFrontend } from '../../../common/utils/frontend-url.util';

export const NOMBRE_AGENTE_MEJORA = 'Agente de Mejora Continua';
export const SCOPE_MEJORA = 'MEJORA_CONTINUA';
const RUTA_PANTALLA = '/sistemas/mejora-continua';
const PREFIJO_ASUNTO = '[Mejora continua]';
// Casilla desde la que sale el correo (misma que usan los recordatorios de tareas): sin ella el servicio
// de correo responde «No hay una casilla de envío configurada».
const CORREO_REMITENTE = 'sistemas@gemeseg.com';
const NOMBRE_REMITENTE = 'Mejora continua GEMESEG';

export interface FilaPropuesta {
  id: number;
  semana: string;
  tipo: string;
  titulo: string;
  queSeAutomatiza: string | null;
  decisionHumana: string | null;
  plan: string[];
  impacto: string | null;
  esfuerzo: string | null;
  riesgo: string | null;
  lineaBlanca: boolean;
  evidencia: string | null;
  dependeDe: string | null;
  porQueAhora: string | null;
  comoProbarBarato: string | null;
  horasAhorradasMes: number | null;
  estado: EstadoPropuesta;
  motivo: string | null;
  comentarioCambios: string | null;
  revision: number;
  historial: unknown[];
  ejecucion: Ejecucion | null;
  companyId: number | null;
  decididoPorId: number | null;
  decididoPorNombre: string | null;
  decididoEn: Date | null;
  hechaEn: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FilaInforme {
  id: number;
  semana: string;
  tipo: string;
  companyId: number | null;
  contenido: Record<string, unknown>;
  createdAt: Date;
}

/** Quién toma la decisión: una persona de la app, o la persona a través de una sesión de Claude. */
export interface Decisor {
  id: number | null;
  nombre: string;
}

export interface UsuarioSolicitante {
  userId: number;
  companyId: number | null;
}

/**
 * Libro de propuestas del Agente de Mejora Continua. El «cerebro» (las rutinas del
 * lunes y del viernes) vive FUERA de la app, en Claude: aquí solo se guarda lo que
 * proponen, lo que Leidy decide y lo que se hizo, y se avisa. «El agente lee, el
 * sistema juzga, la persona decide» (PLAN_AGENTES_IA.md, decisiones).
 */
@Injectable()
export class MejoraContinuaService implements OnModuleInit {
  private readonly logger = new Logger(MejoraContinuaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly runs: AgentRunService,
    private readonly notificaciones: NotificationsService,
    private readonly mail: GmailMailService,
    private readonly permisos: PermissionsService,
    // Anota las rutinas en la Oficina de agentes (opcional: el registro nunca frena nada).
    @Optional() private readonly ia?: IaLlamadasService,
  ) {}

  /**
   * Las rutinas corren fuera de la app (en Claude) y solo avisan al terminar: se anota una fila ya cerrada
   * en la Oficina de agentes, con inicio = ahora − duración si la rutina la manda (`duracionSegundos` o `duracionMs`).
   */
  private anotarEnOficina(accion: string, companyId: number | null, body: Record<string, unknown>, modelo: string | null) {
    const seg = typeof body.duracionSegundos === 'number' ? body.duracionSegundos * 1000 : null;
    const ms = typeof body.duracionMs === 'number' ? body.duracionMs : seg;
    void this.ia
      ?.registrarTerminada(
        { agenteClave: 'mejora-continua', agenteNombre: 'Mejora continua', area: 'Sistemas', accion, companyId, modelo },
        { ok: true },
        ms,
      )
      .catch(() => undefined);
  }

  async onModuleInit() {
    try {
      for (const sql of MEJORA_CONTINUA_DDL) await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(
        `No se pudieron asegurar las tablas de Mejora continua: ${(err as Error).message}`,
      );
    }
  }

  private empresaResuelta: { id: number | null; en: number } | null = null;

  /**
   * Empresa a la que pertenecen las propuestas que llegan de las rutinas. Manda la variable
   * MEJORA_CONTINUA_COMPANY_ID; si no existe, se usa la única empresa que tiene equipo de Sistemas
   * (personas con «Escribir» marcado de forma explícita). Con varias empresas no se adivina: queda
   * sin empresa (solo la ve el super administrador) y se avisa en el log.
   */
  async empresaDeLasRutinas(): Promise<number | null> {
    const n = parseInt(process.env.MEJORA_CONTINUA_COMPANY_ID ?? '', 10);
    if (Number.isFinite(n) && n > 0) return n;
    const guardada = this.empresaResuelta;
    if (guardada && Date.now() - guardada.en < 10 * 60 * 1000) return guardada.id;
    let id: number | null = null;
    try {
      const equipo = await this.permisos.getUsersWithExplicitSectionWrite('SISTEMAS');
      const empresas = [...new Set(equipo.map((u) => u.companyId))];
      if (empresas.length === 1) id = empresas[0];
      else if (empresas.length > 1) {
        this.logger.warn('Varias empresas tienen equipo de Sistemas: define MEJORA_CONTINUA_COMPANY_ID.');
      }
    } catch (err) {
      this.logger.warn(`No se pudo deducir la empresa de Mejora continua: ${(err as Error).message}`);
    }
    this.empresaResuelta = { id, en: Date.now() };
    return id;
  }

  /** Una persona de empresa solo ve lo de su empresa; el super administrador (sin empresa) ve todo. */
  private async cargarPropuesta(id: number, quien?: UsuarioSolicitante): Promise<FilaPropuesta> {
    const filas = await this.prisma.$queryRawUnsafe<FilaPropuesta[]>(
      `SELECT * FROM "AgentPropuesta" WHERE "id" = $1`,
      id,
    );
    const p = filas[0];
    if (!p) throw new NotFoundException('Propuesta no encontrada');
    if (quien && quien.companyId !== null && p.companyId !== quien.companyId) {
      throw new NotFoundException('Propuesta no encontrada');
    }
    return p;
  }

  /** Quién decide cuando es una persona de la app. */
  async decisorDe(userId: number): Promise<Decisor> {
    const u = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true },
    });
    return { id: userId, nombre: u?.fullName ?? 'Usuario' };
  }

  // ─────────────────────────── Pantalla de Sistemas ───────────────────────────

  async panel(quien: UsuarioSolicitante) {
    const filtro = quien.companyId !== null ? `WHERE "companyId" = ${Number(quien.companyId)}` : '';
    const propuestas = await this.prisma.$queryRawUnsafe<FilaPropuesta[]>(
      `SELECT * FROM "AgentPropuesta" ${filtro} ORDER BY "createdAt" DESC, "id" DESC LIMIT 300`,
    );
    const informes = await this.prisma.$queryRawUnsafe<FilaInforme[]>(
      `SELECT * FROM "AgentMejoraInforme" ${filtro} ORDER BY "createdAt" DESC LIMIT 12`,
    );
    const porEstado: Record<string, number> = {};
    for (const e of ESTADOS_PROPUESTA) porEstado[e] = 0;
    let horasMes = 0;
    for (const p of propuestas) {
      porEstado[p.estado] = (porEstado[p.estado] ?? 0) + 1;
      if (p.estado === 'HECHA' && p.horasAhorradasMes) horasMes += p.horasAhorradasMes;
    }
    const ocupan = propuestas.filter((p) => ESTADOS_QUE_OCUPAN_CUPO.includes(p.estado)).length;
    return {
      semanaActual: semanaEcuador(),
      // La pantalla cambia el botón a «Aprobar y ejecutar» solo si la rutina en la nube está conectada.
      ejecucionAutomatica: this.rutinaConfigurada(),
      propuestas,
      informes,
      resumen: {
        porEstado,
        horasAhorradasMes: Math.round(horasMes * 10) / 10,
        cupo: {
          limite: LIMITE_APROBADAS_A_LA_VEZ,
          ocupados: ocupan,
        },
      },
    };
  }

  /** Cifras para la tarjeta del Dashboard de Sistemas. */
  async tarjetaDashboard(quien: UsuarioSolicitante) {
    const p = await this.panel(quien);
    return {
      pendientes: p.resumen.porEstado.PENDIENTE + p.resumen.porEstado.CAMBIOS_PEDIDOS,
      necesitanAyuda: p.resumen.porEstado.NECESITA_AYUDA,
      enCurso:
        p.resumen.porEstado.PLAN_APROBADO +
        p.resumen.porEstado.EN_CURSO +
        p.resumen.porEstado.EN_CURSO_AUTO,
      hechas: p.resumen.porEstado.HECHA,
      horasAhorradasMes: p.resumen.horasAhorradasMes,
      semanaActual: p.semanaActual,
    };
  }

  async decidir(
    id: number,
    accion: string,
    datos: { motivo?: unknown; comentario?: unknown },
    decisor: Decisor,
    quien?: UsuarioSolicitante,
    opciones: { ejecutar?: boolean } = {},
  ) {
    if (!(ACCIONES_DECISION as string[]).includes(accion)) {
      throw new BadRequestException('Acción no válida');
    }
    const p = await this.cargarPropuesta(id, quien);
    if (!ESTADOS_DECIDIBLES.includes(p.estado)) {
      throw new BadRequestException('Esta propuesta ya no admite esa decisión');
    }
    const motivo = typeof datos.motivo === 'string' ? datos.motivo.trim().slice(0, 1500) : '';
    const comentario =
      typeof datos.comentario === 'string' ? datos.comentario.trim().slice(0, 2000) : '';

    // Solo la pantalla (una persona con «Escribir» en Sistemas) pide ejecutar; una decisión hecha desde
    // una sesión de Claude con la clave de decisiones sigue siendo solo «plan aprobado».
    const automatico = opciones.ejecutar === true && this.rutinaConfigurada();

    let estado: EstadoPropuesta;
    switch (accion as AccionDecision) {
      case 'APROBAR': {
        // Repetirla volvería a aplicar un cambio que ya está en main.
        if (p.ejecucion?.fusionadaEn) {
          throw new BadRequestException('Este cambio ya se fusionó. Revisa producción; para corregirlo hace falta un cambio nuevo.');
        }
        if (p.estado === 'PLAN_APROBADO' && !automatico) {
          throw new BadRequestException('El plan ya está aprobado');
        }
        const ocupan = await this.contarCupoOcupado(p.companyId);
        // Una propuesta que ya ocupaba un lugar (plan aprobado) no cuenta dos veces.
        const yaOcupaba = ESTADOS_QUE_OCUPAN_CUPO.includes(p.estado) ? 1 : 0;
        if (ocupan - yaOcupaba >= LIMITE_APROBADAS_A_LA_VEZ) {
          throw new BadRequestException(
            `Ya hay ${ocupan - yaOcupaba} propuestas aprobadas o en curso (el máximo a la vez es ${LIMITE_APROBADAS_A_LA_VEZ}). Termina o rechaza una antes de aprobar otra.`,
          );
        }
        estado = automatico ? 'EN_CURSO_AUTO' : 'PLAN_APROBADO';
        break;
      }
      case 'PEDIR_CAMBIOS':
        if (!comentario) throw new BadRequestException('Escribe qué quieres que cambie en el plan');
        estado = 'CAMBIOS_PEDIDOS';
        break;
      case 'RECHAZAR':
        if (!motivo) throw new BadRequestException('Escribe el motivo del rechazo: así el agente aprende');
        estado = 'RECHAZADA';
        break;
      default:
        estado = 'MAS_TARDE';
    }

    const historial = this.agregarAlHistorial(p.historial, {
      en: new Date().toISOString(),
      por: decisor.nombre,
      accion,
      ...(motivo ? { motivo } : {}),
      ...(comentario ? { comentario } : {}),
      ...(estado === 'EN_CURSO_AUTO' ? { ejecucionAutomatica: true } : {}),
    });
    // Cada intento parte de cero: sin PR ni compuertas ni fallo del intento anterior.
    const ejecucion: Ejecucion =
      estado === 'EN_CURSO_AUTO'
        ? { intentos: (p.ejecucion?.intentos ?? 0) + 1, disparadoEn: new Date().toISOString() }
        : (p.ejecucion ?? {});
    // El UPDATE solo vale si nadie cambió el estado entretanto: dos clics (o dos pestañas) no disparan dos veces.
    const cambiadas = await this.prisma.$executeRawUnsafe(
      `UPDATE "AgentPropuesta"
         SET "estado" = $2, "motivo" = $3, "comentarioCambios" = $4, "historial" = $5::jsonb,
             "decididoPorId" = $6, "decididoPorNombre" = $7, "decididoEn" = NOW(), "updatedAt" = NOW(),
             "ejecucion" = $9::jsonb
       WHERE "id" = $1 AND "estado" = $8`,
      id,
      estado,
      accion === 'RECHAZAR' ? motivo : p.motivo,
      accion === 'PEDIR_CAMBIOS' ? comentario : p.comentarioCambios,
      JSON.stringify(historial),
      decisor.id,
      decisor.nombre,
      p.estado,
      JSON.stringify(ejecucion),
    );
    if (cambiadas === 0) {
      throw new BadRequestException('Esta propuesta cambió mientras decidías. Recarga la pantalla.');
    }
    if (estado === 'EN_CURSO_AUTO') {
      await this.lanzarRutina({ ...p, estado, ejecucion }, historial);
    }
    return this.cargarPropuesta(id, quien);
  }

  /** La ejecución automática solo existe si la rutina en la nube está conectada (id y token en el servidor). */
  private rutinaConfigurada(): boolean {
    return !!process.env.MEJORA_CONTINUA_RUTINA_ID && !!process.env.MEJORA_CONTINUA_RUTINA_TOKEN;
  }

  /**
   * Dispara la rutina de Claude en la nube con el brief de la propuesta. El disparador no tiene clave de
   * idempotencia (cada llamada crea una sesión): por eso solo se llama aquí, tras ganar el UPDATE de arriba.
   * Si falla, la propuesta queda en NECESITA_AYUDA con un motivo corto; el detalle va al log (nunca el token).
   */
  private async lanzarRutina(p: FilaPropuesta, historial: unknown[]) {
    const ejecucion: Ejecucion = { ...(p.ejecucion ?? {}) };
    let motivoFallo: string | null = null;
    try {
      const { data } = await axios.post(
        // MEJORA_CONTINUA_RUTINA_URL solo se usa en pruebas locales (un servidor falso); en producción no se define.
        `${(process.env.MEJORA_CONTINUA_RUTINA_URL || 'https://api.anthropic.com').replace(/\/$/, '')}/v1/claude_code/routines/${encodeURIComponent(
          process.env.MEJORA_CONTINUA_RUTINA_ID ?? '',
        )}/fire`,
        { text: armarBriefAutomatico(p) },
        {
          headers: {
            Authorization: `Bearer ${process.env.MEJORA_CONTINUA_RUTINA_TOKEN ?? ''}`,
            'anthropic-version': '2023-06-01',
            'anthropic-beta': 'experimental-cc-routine-2026-04-01',
            'Content-Type': 'application/json',
          },
          timeout: 20000,
        },
      );
      ejecucion.sesionId =
        typeof data?.claude_code_session_id === 'string' ? data.claude_code_session_id : null;
      const url = typeof data?.claude_code_session_url === 'string' ? data.claude_code_session_url : '';
      ejecucion.sesionUrl = url.startsWith('https://claude.ai/') ? url : null;
    } catch (err) {
      const status = axios.isAxiosError(err) ? err.response?.status : undefined;
      this.logger.warn(`No se pudo disparar la rutina de la propuesta #${p.id} (HTTP ${status ?? 'sin respuesta'})`);
      if (status === 429) {
        motivoFallo = 'Se alcanzó el límite de ejecuciones por hora. Vuelve a intentarlo más tarde.';
      } else if (status === 401 || status === 403) {
        motivoFallo = 'La conexión con la rutina de Claude no está autorizada. Hay que revisar su token.';
      } else {
        motivoFallo = 'No se pudo iniciar la ejecución automática. Vuelve a intentarlo en unos minutos.';
      }
    }

    if (motivoFallo) {
      ejecucion.motivoFallo = motivoFallo;
      const h = this.agregarAlHistorial(historial, {
        en: new Date().toISOString(),
        por: NOMBRE_AGENTE_MEJORA,
        accion: 'FALLO',
        motivo: motivoFallo,
      });
      await this.prisma.$executeRawUnsafe(
        `UPDATE "AgentPropuesta" SET "estado" = 'NECESITA_AYUDA', "ejecucion" = $2::jsonb,
                "historial" = $3::jsonb, "updatedAt" = NOW() WHERE "id" = $1`,
        p.id,
        JSON.stringify(ejecucion),
        JSON.stringify(h),
      );
      return;
    }
    await this.prisma.$executeRawUnsafe(
      `UPDATE "AgentPropuesta" SET "ejecucion" = $2::jsonb, "updatedAt" = NOW() WHERE "id" = $1`,
      p.id,
      JSON.stringify(ejecucion),
    );
  }

  /** De PLAN_APROBADO a EN_CURSO, y de ahí a HECHA (con las horas ahorradas reales, si se conocen). */
  async cambiarProgreso(
    id: number,
    estado: string,
    datos: { horasAhorradasMes?: unknown },
    decisor: Decisor,
    quien?: UsuarioSolicitante,
  ) {
    if (estado !== 'EN_CURSO' && estado !== 'HECHA' && estado !== 'NECESITA_AYUDA') {
      throw new BadRequestException('Solo se puede pasar a «En curso», «Hecha» o «Necesita ayuda»');
    }
    const p = await this.cargarPropuesta(id, quien);
    const permitido =
      (estado === 'EN_CURSO' && p.estado === 'PLAN_APROBADO') ||
      (estado === 'HECHA' &&
        (p.estado === 'EN_CURSO' || p.estado === 'PLAN_APROBADO' || p.estado === 'NECESITA_AYUDA')) ||
      // Salida de emergencia si la sesión automática murió sin avisar.
      (estado === 'NECESITA_AYUDA' && p.estado === 'EN_CURSO_AUTO');
    if (!permitido) throw new BadRequestException('Ese cambio de estado no corresponde ahora');
    let horas: number | null = p.horasAhorradasMes;
    if (estado === 'HECHA' && typeof datos.horasAhorradasMes === 'number' && Number.isFinite(datos.horasAhorradasMes)) {
      horas = Math.min(Math.max(datos.horasAhorradasMes, 0), 1000);
    }
    const historial = this.agregarAlHistorial(p.historial, {
      en: new Date().toISOString(),
      por: decisor.nombre,
      accion: estado,
    });
    await this.prisma.$executeRawUnsafe(
      `UPDATE "AgentPropuesta"
         SET "estado" = $2, "horasAhorradasMes" = $3, "historial" = $4::jsonb,
             "hechaEn" = CASE WHEN $2 = 'HECHA' THEN NOW() ELSE "hechaEn" END, "updatedAt" = NOW()
       WHERE "id" = $1`,
      id,
      estado,
      horas,
      JSON.stringify(historial),
    );
    return this.cargarPropuesta(id, quien);
  }

  /** Brief para abrir una sesión de Claude con el plan aprobado. Solo si el plan está aprobado o en curso. */
  async brief(id: number, quien?: UsuarioSolicitante) {
    const p = await this.cargarPropuesta(id, quien);
    if (!['PLAN_APROBADO', 'EN_CURSO', 'NECESITA_AYUDA'].includes(p.estado)) {
      throw new ForbiddenException('El brief solo se arma cuando el plan está aprobado');
    }
    return { id: p.id, titulo: p.titulo, brief: armarBrief(p) };
  }

  private async contarCupoOcupado(companyId: number | null): Promise<number> {
    const filas = await this.prisma.$queryRawUnsafe<{ n: number }[]>(
      `SELECT COUNT(*)::int AS n FROM "AgentPropuesta"
        WHERE "estado" = ANY($2::text[])
          AND "companyId" IS NOT DISTINCT FROM $1::int`,
      companyId,
      ESTADOS_QUE_OCUPAN_CUPO,
    );
    return filas[0]?.n ?? 0;
  }

  private agregarAlHistorial(actual: unknown[], evento: Record<string, unknown>): unknown[] {
    const base = Array.isArray(actual) ? actual : [];
    return [...base, evento].slice(-30);
  }

  // ─────────────────────────── Puerta de las rutinas ───────────────────────────

  /**
   * Lo que el agente necesita leer antes de proponer: su memoria de decisiones, el cupo
   * libre y datos AGREGADOS de uso real (nunca nombres ni contenido de personas).
   */
  async memoria() {
    const companyId = await this.empresaDeLasRutinas();
    const filtro = companyId !== null ? `WHERE "companyId" = ${companyId}` : '';
    const propuestas = await this.prisma.$queryRawUnsafe<FilaPropuesta[]>(
      `SELECT "id","semana","tipo","titulo","estado","motivo","comentarioCambios","plan","revision",
              "horasAhorradasMes","decididoEn","hechaEn","createdAt"
         FROM "AgentPropuesta" ${filtro} ORDER BY "createdAt" DESC LIMIT 120`,
    );
    const informes = await this.prisma.$queryRawUnsafe<FilaInforme[]>(
      `SELECT * FROM "AgentMejoraInforme" ${filtro} ORDER BY "createdAt" DESC LIMIT 6`,
    );
    const ocupan = propuestas.filter((p) => ESTADOS_QUE_OCUPAN_CUPO.includes(p.estado)).length;
    return {
      semanaActual: semanaEcuador(),
      cupo: {
        limite: LIMITE_APROBADAS_A_LA_VEZ,
        ocupados: ocupan,
        libres: Math.max(LIMITE_APROBADAS_A_LA_VEZ - ocupan, 0),
      },
      propuestas,
      informes,
      uso: await this.usoReal(companyId),
    };
  }

  /** Cifras de uso de los últimos 30 días. Cada bloque es opcional: si falla, se omite. */
  private async usoReal(companyId: number | null) {
    const desde = new Date(Date.now() - 30 * 86400000);
    const uso: Record<string, unknown> = { dias: 30 };
    try {
      uso.agentes = await this.runs.resumen(companyId, 30);
    } catch (err) {
      this.logger.warn(`Uso real (agentes): ${(err as Error).message}`);
    }
    try {
      const tickets = await this.prisma.ticketSoporte.groupBy({
        by: ['tipo', 'estado'],
        where: { ...(companyId !== null ? { companyId } : {}), createdAt: { gte: desde } },
        _count: { _all: true },
      });
      const mejorasAbiertas = await this.prisma.ticketSoporte.findMany({
        where: {
          ...(companyId !== null ? { companyId } : {}),
          tipo: 'MEJORA',
          estado: { not: 'RESUELTO' },
        },
        select: { titulo: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      });
      uso.soporte = {
        ultimos30Dias: tickets.map((t) => ({ tipo: t.tipo, estado: t.estado, total: t._count._all })),
        mejorasSolicitadasSinResolver: mejorasAbiertas.map((t) => t.titulo),
      };
    } catch (err) {
      this.logger.warn(`Uso real (soporte): ${(err as Error).message}`);
    }
    try {
      const eventos = await this.prisma.bitacoraEvento.groupBy({
        by: ['modulo'],
        where: {
          fuente: 'APP',
          ocurridoEn: { gte: desde },
          ...(companyId !== null ? { companyId } : {}),
        },
        _count: { _all: true },
      });
      uso.actividadPorModulo = eventos
        .map((e) => ({ modulo: e.modulo, acciones: e._count._all }))
        .sort((a, b) => b.acciones - a.acciones);
    } catch (err) {
      this.logger.warn(`Uso real (bitácora): ${(err as Error).message}`);
    }
    return uso;
  }

  /** Lunes: guarda las propuestas del agente, el informe de la semana y avisa. */
  async recibirPropuestas(body: Record<string, unknown>, opciones: { dryRun: boolean }) {
    const semana = esSemanaValida(body.semana) ? body.semana : semanaEcuador();
    const lista = Array.isArray(body.propuestas) ? body.propuestas : [];
    if (lista.length === 0) throw new BadRequestException('No llegó ninguna propuesta');
    if (lista.length > 8) throw new BadRequestException('Demasiadas propuestas (máximo 8 por semana)');

    const validas: ReturnType<typeof normalizarPropuesta>[] = lista.map(normalizarPropuesta);
    const errores = validas.flatMap((v) => (v.ok ? [] : [v.error]));
    // El filtro global de errores solo deja pasar `message`: el detalle va dentro del texto.
    if (errores.length) {
      throw new BadRequestException(`Propuestas no válidas: ${errores.join(' | ')}`);
    }
    const propuestas = validas.flatMap((v) => (v.ok ? [v.value] : []));

    const informe = {
      alertasRiesgo: listaDeTextos(body.alertasRiesgo),
      aprendizaje: typeof body.aprendizaje === 'string' ? body.aprendizaje.trim().slice(0, 3000) : null,
      mdDesactualizados: listaDeTextos(body.mdDesactualizados),
      modelosUsados: this.objetoPlano(body.modelosUsados),
    };

    if (opciones.dryRun) {
      return { dryRun: true, semana, propuestas: propuestas.length, informe };
    }

    const companyId = await this.empresaDeLasRutinas();
    const creadas: number[] = [];
    const omitidas: string[] = [];
    for (const p of propuestas) {
      const repetida = await this.prisma.$queryRawUnsafe<{ id: number }[]>(
        `SELECT "id" FROM "AgentPropuesta"
          WHERE "semana" = $1 AND LOWER("titulo") = LOWER($2) AND "companyId" IS NOT DISTINCT FROM $3::int`,
        semana,
        p.titulo,
        companyId,
      );
      if (repetida.length) {
        omitidas.push(p.titulo);
        continue;
      }
      const fila = await this.prisma.$queryRawUnsafe<{ id: number }[]>(
        `INSERT INTO "AgentPropuesta"
           ("semana","tipo","titulo","queSeAutomatiza","decisionHumana","plan","impacto","esfuerzo","riesgo",
            "lineaBlanca","evidencia","dependeDe","porQueAhora","comoProbarBarato","horasAhorradasMes","companyId")
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::int)
         RETURNING "id"`,
        semana,
        p.tipo,
        p.titulo,
        p.queSeAutomatiza,
        p.decisionHumana,
        JSON.stringify(p.plan),
        p.impacto,
        p.esfuerzo,
        p.riesgo,
        p.lineaBlanca,
        p.evidencia,
        p.dependeDe,
        p.porQueAhora,
        p.comoProbarBarato,
        p.horasAhorradasMes,
        companyId,
      );
      creadas.push(fila[0].id);
    }
    await this.guardarInforme(semana, 'LUNES', companyId, informe);

    const titulos = propuestas.filter((p) => !omitidas.includes(p.titulo)).map((p) => p.titulo);
    if (creadas.length > 0) {
      await this.avisar(
        companyId,
        `Mejora continua: ${creadas.length} propuesta${creadas.length === 1 ? '' : 's'} para la semana ${semana}`,
        `El agente dejó propuestas para revisar: ${titulos.join(' · ')}`,
        `Propuestas de la semana ${semana} para revisar:\n\n${titulos.map((t) => `• ${t}`).join('\n')}`,
        `${PREFIJO_ASUNTO} Propuestas de la semana ${semana}`,
      );
    }
    await this.runs.registrar({
      agentId: null,
      agentNombre: NOMBRE_AGENTE_MEJORA,
      agentScope: SCOPE_MEJORA,
      companyId,
      userId: null,
      userNombre: null,
      accion: 'PROPONER_MEJORAS',
      resumen: `${creadas.length} propuestas guardadas (${omitidas.length} repetidas omitidas)`,
      modelo: this.modeloPrincipal(informe.modelosUsados),
      exito: true,
      detalle: { semana, ids: creadas, modelosUsados: informe.modelosUsados },
    });
    this.anotarEnOficina('Proponiendo las mejoras de la semana', companyId, body, this.modeloPrincipal(informe.modelosUsados));
    return { semana, creadas, omitidas };
  }

  /** Viernes: guarda el resumen de la semana y avisa. */
  async recibirCierre(body: Record<string, unknown>, opciones: { dryRun: boolean }) {
    const semana = esSemanaValida(body.semana) ? body.semana : semanaEcuador();
    const companyId = await this.empresaDeLasRutinas();
    const horas =
      typeof body.horasAhorradasEstimadas === 'number' && Number.isFinite(body.horasAhorradasEstimadas)
        ? Math.min(Math.max(body.horasAhorradasEstimadas, 0), 10000)
        : null;
    const contenido = {
      mejorado: listaDeTextos(body.mejorado),
      falto: listaDeTextos(body.falto),
      rechazado: listaDeTextos(body.rechazado),
      aprendizaje: typeof body.aprendizaje === 'string' ? body.aprendizaje.trim().slice(0, 3000) : null,
      focoSugerido: typeof body.focoSugerido === 'string' ? body.focoSugerido.trim().slice(0, 1500) : null,
      horasAhorradasEstimadas: horas,
      mdDesactualizados: listaDeTextos(body.mdDesactualizados),
      modelosUsados: this.objetoPlano(body.modelosUsados),
    };
    if (opciones.dryRun) return { dryRun: true, semana, contenido };

    await this.guardarInforme(semana, 'VIERNES', companyId, contenido);
    const lineas = (t: string, l: string[]) => (l.length ? `${t}:\n${l.map((x) => `• ${x}`).join('\n')}\n` : '');
    await this.avisar(
      companyId,
      `Mejora continua: resumen de la semana ${semana}`,
      `Mejorado: ${contenido.mejorado.length} · Faltó: ${contenido.falto.length} · Rechazado: ${contenido.rechazado.length}`,
      [
        `Resumen de la semana ${semana}\n`,
        lineas('Mejorado', contenido.mejorado),
        lineas('Faltó', contenido.falto),
        lineas('Rechazado', contenido.rechazado),
        contenido.aprendizaje ? `Lo que aprendí: ${contenido.aprendizaje}\n` : '',
        horas !== null ? `Horas humanas ahorradas (estimadas): ${horas}\n` : '',
        contenido.focoSugerido ? `Foco sugerido para el lunes: ${contenido.focoSugerido}` : '',
      ].join('\n'),
      `${PREFIJO_ASUNTO} Resumen de la semana ${semana}`,
    );
    await this.runs.registrar({
      agentId: null,
      agentNombre: NOMBRE_AGENTE_MEJORA,
      agentScope: SCOPE_MEJORA,
      companyId,
      userId: null,
      userNombre: null,
      accion: 'CIERRE_SEMANAL',
      resumen: `Resumen de ${semana}: ${contenido.mejorado.length} mejoradas, ${contenido.falto.length} pendientes`,
      modelo: this.modeloPrincipal(contenido.modelosUsados),
      exito: true,
      detalle: { semana, modelosUsados: contenido.modelosUsados },
    });
    this.anotarEnOficina('Resumiendo la semana', companyId, body, this.modeloPrincipal(contenido.modelosUsados));
    return { semana, guardado: true };
  }

  /** El agente reescribe el plan que Leidy pidió cambiar: vuelve a PENDIENTE para que lo revise otra vez. */
  async revisarPlan(id: number, body: Record<string, unknown>) {
    const p = await this.cargarPropuesta(id);
    if (p.estado !== 'CAMBIOS_PEDIDOS') {
      throw new BadRequestException('Solo se reescribe el plan de una propuesta con cambios pedidos');
    }
    const plan = Array.isArray(body.plan)
      ? body.plan
          .map((x) => (typeof x === 'string' ? x.trim().slice(0, 400) : ''))
          .filter(Boolean)
          .slice(0, 10)
      : [];
    if (plan.length === 0) throw new BadRequestException('Falta el plan nuevo');
    const queSeAutomatiza =
      typeof body.queSeAutomatiza === 'string' && body.queSeAutomatiza.trim()
        ? body.queSeAutomatiza.trim().slice(0, 2000)
        : p.queSeAutomatiza;
    const historial = this.agregarAlHistorial(p.historial, {
      en: new Date().toISOString(),
      por: NOMBRE_AGENTE_MEJORA,
      accion: 'REESCRIBIO_PLAN',
      planAnterior: p.plan,
      comentarioAtendido: p.comentarioCambios,
    });
    await this.prisma.$executeRawUnsafe(
      `UPDATE "AgentPropuesta"
         SET "plan" = $2::jsonb, "queSeAutomatiza" = $3, "estado" = 'PENDIENTE',
             "revision" = "revision" + 1, "historial" = $4::jsonb, "updatedAt" = NOW()
       WHERE "id" = $1`,
      id,
      JSON.stringify(plan),
      queSeAutomatiza,
      JSON.stringify(historial),
    );
    const actualizada = await this.cargarPropuesta(id);
    await this.avisar(
      p.companyId,
      `Mejora continua: plan corregido de «${p.titulo}»`,
      'El agente reescribió el plan con tus cambios. Revísalo y apruébalo o pide más cambios.',
      `El plan de «${p.titulo}» se reescribió con los cambios que pediste. Revísalo en la pantalla.`,
      `${PREFIJO_ASUNTO} Plan corregido: ${p.titulo}`,
    );
    return actualizada;
  }

  /**
   * Lo que la acción de GitHub y la rutina cuentan de una ejecución automática. Solo se acepta si la
   * propuesta está en EN_CURSO_AUTO (la aprobó una persona con el botón): `LISTA_PARA_FUSIONAR` es el
   * permiso que la acción consulta justo antes de fusionar, y responde 403 si no hay aprobación detrás.
   */
  async reportar(id: number, body: Record<string, unknown>) {
    const r = normalizarReporte(body);
    if (!r.ok) throw new BadRequestException(r.error);
    const { prUrl, riesgoAlto, motivosRiesgo } = r.value;
    let { evento, motivo } = r.value;
    const p = await this.cargarPropuesta(id);
    if (!transicionReporte(p.estado, evento).permitido) {
      throw new ForbiddenException('Esta propuesta no está en ejecución automática');
    }
    if (evento === 'VERIFICADA') {
      if (!p.ejecucion?.fusionadaEn) throw new BadRequestException('Esta propuesta todavía no se ha fusionado');
      const problemas = await this.revisarDatosPublicados(id);
      if (problemas.length > 0) {
        evento = 'FALLO';
        motivo = `En producción parece faltar información: ${problemas.slice(0, 5).join('; ')}.`;
      }
    }
    // Sin foto previa no se podría saber después si se perdió algo: si falla, no hay permiso de fusionar.
    if (evento === 'LISTA_PARA_FUSIONAR') await this.guardarFotoDatos(id);
    const t = transicionReporte(p.estado, evento);
    const yaFusionada = !!p.ejecucion?.fusionadaEn;

    const ejecucion: Ejecucion = { ...(p.ejecucion ?? {}) };
    if (prUrl) ejecucion.prUrl = prUrl;
    if (riesgoAlto || evento === 'LISTA_PARA_FUSIONAR') {
      ejecucion.riesgoAlto = riesgoAlto;
      ejecucion.motivosRiesgo = motivosRiesgo;
    }
    if (evento === 'LISTA_PARA_FUSIONAR') ejecucion.compuertasOk = true;
    if (evento === 'FUSIONADA') ejecucion.fusionadaEn = new Date().toISOString();
    if (evento === 'FALLO') ejecucion.motivoFallo = motivo;

    const siguiente: EstadoPropuesta = t.siguiente ?? p.estado;
    const historial = this.agregarAlHistorial(p.historial, {
      en: new Date().toISOString(),
      por: NOMBRE_AGENTE_MEJORA,
      accion: evento,
      ...(motivo ? { motivo } : {}),
      ...(prUrl ? { prUrl } : {}),
    });
    const cambiadas = await this.prisma.$executeRawUnsafe(
      `UPDATE "AgentPropuesta"
         SET "estado" = $2, "ejecucion" = $3::jsonb, "historial" = $4::jsonb,
             "hechaEn" = CASE WHEN $2 = 'HECHA' THEN NOW() ELSE "hechaEn" END, "updatedAt" = NOW()
       WHERE "id" = $1 AND "estado" = 'EN_CURSO_AUTO'`,
      id,
      siguiente,
      JSON.stringify(ejecucion),
      JSON.stringify(historial),
    );
    if (cambiadas === 0) throw new ForbiddenException('Esta propuesta no está en ejecución automática');

    const riesgo = riesgoAlto
      ? `\n\nRevisa con calma (riesgo alto): ${motivosRiesgo.join(' · ') || 'cambio sensible'}.`
      : '';
    const enlace = ejecucion.prUrl ? `\n\nPR: ${ejecucion.prUrl}` : '';
    if (evento === 'VERIFICADA') {
      await this.avisar(
        p.companyId,
        `Mejora continua: «${p.titulo}» ya está publicada`,
        `Se publicó y se revisó en producción: la app responde y no falta información.${riesgoAlto ? ' Es de riesgo alto: revísala.' : ''}`,
        `La propuesta «${p.titulo}» ya está publicada. Después de publicar se comprobó que la app responde y que no falta información.${riesgo}${enlace}`,
        `${PREFIJO_ASUNTO} Publicada: ${p.titulo}`,
      );
    } else if (evento === 'FALLO') {
      await this.avisar(
        p.companyId,
        `Mejora continua: «${p.titulo}» necesita tu ayuda (intento ${ejecucion.intentos ?? 1})`,
        yaFusionada ? `YA ESTÁ FUSIONADA y algo salió mal: ${motivo}` : `No se fusionó: ${motivo}`,
        yaFusionada
          ? `La propuesta «${p.titulo}» ya se fusionó, pero la revisión de producción encontró un problema. Revísala cuanto antes.\n\nMotivo: ${motivo}${enlace}`
          : `La propuesta «${p.titulo}» no se fusionó y necesita tu ayuda.\n\nMotivo: ${motivo}${enlace}`,
        `${PREFIJO_ASUNTO} ${yaFusionada ? 'URGENTE, revisar producción' : 'Necesita ayuda'}: ${p.titulo}`,
      );
    } else if (evento === 'LISTA_PARA_FUSIONAR' && riesgoAlto) {
      await this.avisar(
        p.companyId,
        `Mejora continua: «${p.titulo}» se va a fusionar con riesgo alto`,
        `Pasó las compuertas y se fusiona ahora. Revisa: ${motivosRiesgo.join(' · ') || 'cambio sensible'}`,
        `«${p.titulo}» pasó las compuertas y se fusiona ahora.${riesgo}${enlace}`,
        `${PREFIJO_ASUNTO} Riesgo alto: ${p.titulo}`,
      );
    }
    if (evento === 'VERIFICADA' || evento === 'FALLO') {
      await this.runs.registrar({
        agentId: null,
        agentNombre: NOMBRE_AGENTE_MEJORA,
        agentScope: SCOPE_MEJORA,
        companyId: p.companyId,
        userId: null,
        userNombre: null,
        accion: 'EJECUTAR_MEJORA',
        resumen:
          evento === 'VERIFICADA'
            ? `«${p.titulo}» se publicó y se revisó en producción`
            : `«${p.titulo}» necesita ayuda: ${motivo}`,
        modelo: null,
        exito: evento === 'VERIFICADA',
        detalle: { propuestaId: id, prUrl: ejecucion.prUrl ?? null, riesgoAlto },
      });
    }
    return { id, estado: siguiente, puedeFusionar: evento === 'LISTA_PARA_FUSIONAR' };
  }

  /** Tablas, columnas y cantidad de filas (nunca contenido). Se compara tras publicar. */
  private async fotoDatos(): Promise<FotoDatos> {
    return armarFoto(await this.prisma.$queryRawUnsafe<FilaFoto[]>(SQL_FOTO));
  }

  private async guardarFotoDatos(propuestaId: number) {
    try {
      const foto = await this.fotoDatos();
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO "AgentMejoraFoto" ("propuestaId", "foto") VALUES ($1, $2::jsonb)
         ON CONFLICT ("propuestaId") DO UPDATE SET "foto" = EXCLUDED."foto", "createdAt" = NOW()`,
        propuestaId,
        JSON.stringify(foto),
      );
    } catch (err) {
      this.logger.error(`No se pudo guardar la foto de datos de la propuesta #${propuestaId}: ${(err as Error).message}`);
      throw new ServiceUnavailableException('No se pudo preparar la revisión de datos; no se puede fusionar ahora');
    }
  }

  private async revisarDatosPublicados(propuestaId: number): Promise<string[]> {
    try {
      const filas = await this.prisma.$queryRawUnsafe<{ foto: FotoDatos }[]>(
        `SELECT "foto" FROM "AgentMejoraFoto" WHERE "propuestaId" = $1`,
        propuestaId,
      );
      if (!filas[0]) return ['no hay foto previa con la que comparar'];
      return compararFotos(filas[0].foto, await this.fotoDatos());
    } catch (err) {
      this.logger.error(`No se pudieron revisar los datos tras publicar #${propuestaId}: ${(err as Error).message}`);
      throw new ServiceUnavailableException('No se pudieron revisar los datos en este momento');
    }
  }

  private async guardarInforme(
    semana: string,
    tipo: 'LUNES' | 'VIERNES',
    companyId: number | null,
    contenido: unknown,
  ) {
    const existente = await this.prisma.$queryRawUnsafe<{ id: number }[]>(
      `SELECT "id" FROM "AgentMejoraInforme"
        WHERE "semana" = $1 AND "tipo" = $2 AND "companyId" IS NOT DISTINCT FROM $3::int`,
      semana,
      tipo,
      companyId,
    );
    if (existente.length) {
      await this.prisma.$executeRawUnsafe(
        `UPDATE "AgentMejoraInforme" SET "contenido" = $2::jsonb, "createdAt" = NOW() WHERE "id" = $1`,
        existente[0].id,
        JSON.stringify(contenido),
      );
      return;
    }
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO "AgentMejoraInforme" ("semana","tipo","companyId","contenido") VALUES ($1,$2,$3::int,$4::jsonb)`,
      semana,
      tipo,
      companyId,
      JSON.stringify(contenido),
    );
  }

  private objetoPlano(v: unknown): Record<string, string> {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    const salida: Record<string, string> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>).slice(0, 12)) {
      if (typeof val === 'string') salida[k.slice(0, 60)] = val.slice(0, 120);
    }
    return salida;
  }

  private modeloPrincipal(modelos: Record<string, string>): string | null {
    return modelos.director ?? Object.values(modelos)[0] ?? null;
  }

  // ─────────────────────────── Avisos ───────────────────────────

  /**
   * Campana para el equipo de Sistemas de la empresa de las rutinas (personas con «Escribir»
   * marcado de forma explícita en Sistemas) y correo SOLO a las direcciones de
   * MEJORA_CONTINUA_CORREO. Sin empresa configurada no hay campana (las notificaciones la exigen);
   * sin esa variable no sale ningún correo (regla de Leidy: correos reales solo a cuentas que ella designe).
   */
  private async avisar(
    companyId: number | null,
    titulo: string,
    mensaje: string,
    cuerpoCorreo: string,
    asunto: string,
  ) {
    if (companyId !== null) {
      try {
        const equipo = await this.permisos.getUsersWithExplicitSectionWrite('SISTEMAS');
        for (const u of equipo.filter((x) => x.companyId === companyId)) {
          const ya = await this.prisma.notification.findFirst({
            where: { userId: u.id, title: titulo, createdAt: { gte: new Date(Date.now() - 86400000) } },
            select: { id: true },
          });
          if (ya) continue;
          await this.notificaciones.create({
            userId: u.id,
            companyId,
            title: titulo,
            message: mensaje.slice(0, 500),
            link: RUTA_PANTALLA,
          });
        }
      } catch (err) {
        this.logger.warn(`No se pudo crear el aviso en la campana: ${(err as Error).message}`);
      }
    }
    const destinos = (process.env.MEJORA_CONTINUA_CORREO ?? '')
      .split(',')
      .map((d) => d.trim())
      .filter(Boolean);
    const base = urlFrontend();
    for (const to of destinos) {
      try {
        await this.mail.sendMail({
          to,
          subject: asunto,
          from: CORREO_REMITENTE,
          fromName: NOMBRE_REMITENTE,
          bodyText: `${cuerpoCorreo}\n\nVer y decidir: ${base}${RUTA_PANTALLA}\n\nEste es un aviso automático del Agente de Mejora Continua.`,
        });
      } catch (err) {
        this.logger.warn(`No se pudo enviar el correo a ${to}: ${(err as Error).message}`);
      }
    }
  }
}
