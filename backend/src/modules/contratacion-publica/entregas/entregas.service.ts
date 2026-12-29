import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import * as path from 'path';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { DriveService } from '../../personal/services/drive.service';
import {
  convertirOfficeAPdf,
  extensionOffice,
} from '../../../common/utils/office-to-pdf.util';
import {
  leerLibroExcel,
  type LibroVista,
} from '../../../common/utils/excel-hojas.util';
import { CPEntidadesService } from '../entidades/entidades.service';
import {
  DRIVE_FOLDER_TYPE_ENTREGAS,
  NOMBRE_CARPETA_PEDIDOS,
  nombreCarpeta,
} from '../entidades/entidad-folder.util';
import { NotificationsService } from '../../notifications/notifications.service';
import { GmailMailService } from '../../mail/gmail-mail.service';
import {
  AVISOS_CLAVES,
  personasConCorreo,
} from '../../../common/utils/avisos-correo.util';
import { PermissionsService } from '../../permissions/permissions.service';
import { cajaDeEntrega } from '../dashboard/cp-dashboard.util';
import { DocumentosService } from '../../documentos/documentos.service';
import { MAX_ARCHIVO_BYTES } from '../../documentos/documentos.util';
import {
  AprobarEntregaDto,
  CreateEntregaDto,
  CreatePedidoDto,
  CreateSolicitudDto,
  CreateSolicitudSinRegistrarDto,
  EntregarDto,
  RechazarEntregaDto,
  UpdateEntregaDto,
} from './dto/entregas.dto';
import {
  enlaceDeSolicitud,
  idsDeEntidades,
  MIN_MOTIVO_RECHAZO,
  nombreAreaCarpeta,
  nombreDeSolicitud,
  SIN_AREA,
  puedeGestionarPedido,
  RUTA_MIS_DOCUMENTOS,
  RUTA_PEDIDOS_MIOS,
  textoPara,
  tipoDeSolicitud,
  nombresParecidos,
  diasEntre,
  estaVencida,
  extraerIdArchivoDrive,
  fechaDesdeTexto,
  formatoFecha,
  hoyEcuador,
  nombreMes,
  trasladarFechaAMes,
  esDriveSinCredenciales,
  MENSAJE_SIN_DRIVE,
} from './entregas.util';
import { cicloDelMes, cicloTextoCorto, corteDeEntidad, type CicloMensual } from '../shared/ciclo.util';
import { correosPruebaPermitidos, filtrarCorreosPorEntorno } from '../../custodias/custodias-documentos.util';
import { urlFrontend } from '../../../common/utils/frontend-url.util';

/**
 * Remitente de los correos de Contratación Pública (2026-12-09): la casilla que la empresa configuró en Contratación
 * pública → Configuración → «Correo de envío»; si no hay, la general de Mi Empresa. Antes era una casilla fija de Sistemas
 * (sistemas@gemeseg.com). Aquí solo queda el nombre que se ve cuando la casilla no trae uno propio.
 */
export const NOMBRE_REMITENTE_CP = 'Contratación Pública GEMESEG';

/** Tope para LEER un archivo ya guardado (vista previa de enlaces); el de SUBIR es MAX_ARCHIVO_BYTES, 10 MB. */
const TAMANO_MAXIMO_ARCHIVO = 15 * 1024 * 1024;

const EXTENSIONES_PERMITIDAS = [
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.jpg',
  '.jpeg',
  '.png',
  '.zip',
];

export interface Actor {
  userId: number;
  companyId: number;
  /** Tiene permiso de escritura en Contratación Pública (el personal de CP). */
  puedeEscribir: boolean;
}

@Injectable()
export class EntregasService {
  private readonly logger = new Logger(EntregasService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly driveService: DriveService,
    private readonly entidades: CPEntidadesService,
    private readonly notifications: NotificationsService,
    private readonly mail: GmailMailService,
    private readonly permissions: PermissionsService,
    private readonly documentos: DocumentosService,
  ) {}

  // ------------------------------------------------------------ ciclo mensual

  /**
   * Día de corte de cada entidad según sus contratos activos (ver `corteDeEntidad`). La solicitud sigue
   * siendo del MES (la carpeta de Drive y la clave no cambian); el ciclo solo dice qué fechas cubre.
   */
  async cortesPorEntidad(companyId: number, entidadIds: number[]): Promise<Map<number, number | null>> {
    const ids = [...new Set(entidadIds)];
    const out = new Map<number, number | null>(ids.map((id) => [id, null]));
    if (!ids.length) return out;
    const contratos = await this.prisma.cPContrato.findMany({
      where: { companyId, estado: 'ACTIVO', entidadId: { in: ids } },
      select: { entidadId: true, diaCorte: true },
    });
    for (const id of ids) {
      out.set(id, corteDeEntidad(contratos.filter((c) => c.entidadId === id).map((c) => c.diaCorte)).dia);
    }
    return out;
  }

  /** El ciclo de una solicitud: las fechas que realmente cubre («24 ago – 23 sep» y no «septiembre»). */
  async cicloDeSolicitud(companyId: number, entidadId: number | null, anio: number, mes: number): Promise<CicloMensual> {
    const corte = entidadId === null ? null : ((await this.cortesPorEntidad(companyId, [entidadId])).get(entidadId) ?? null);
    return cicloDelMes(anio, mes, corte);
  }

  /** Texto corto del ciclo si no es el mes calendario; null si lo es. */
  private textoCiclo(anio: number, mes: number, corte: number | null | undefined): string | null {
    const c = cicloDelMes(anio, mes, corte);
    return c.esCiclo ? cicloTextoCorto(c) : null;
  }

  /** «septiembre de 2026» o, con ciclo, «septiembre de 2026, ciclo 24 ago – 23 sep» (para los avisos). */
  private async periodoLegible(companyId: number, entidadId: number | null, anio: number, mes: number): Promise<string> {
    const corte = entidadId === null ? null : ((await this.cortesPorEntidad(companyId, [entidadId])).get(entidadId) ?? null);
    const ciclo = this.textoCiclo(anio, mes, corte);
    return `${nombreMes(mes)} de ${anio}${ciclo ? `, ciclo ${ciclo}` : ''}`;
  }

  // ---------------------------------------------------------------- consulta

  async listarSolicitudes(entidadId: number, actor: Actor) {
    const entidad = await this.getEntidad(entidadId, actor.companyId);
    const solicitudes = await this.prisma.cPSolicitudMensual.findMany({
      where: {
        entidadId,
        companyId: actor.companyId,
        ...(actor.puedeEscribir ? {} : { estado: 'ENVIADA' }),
      },
      include: {
        entregas: {
          select: {
            estado: true,
            fechaLimite: true,
            responsables: { select: { userId: true } },
          },
        },
      },
      orderBy: [{ anio: 'desc' }, { mes: 'desc' }],
    });

    const hoy = hoyEcuador();
    const corte = (await this.cortesPorEntidad(actor.companyId, [entidadId])).get(entidadId) ?? null;
    const filas = solicitudes
      .map((s) => {
        const visibles = actor.puedeEscribir
          ? s.entregas
          : s.entregas.filter((e) =>
              e.responsables.some((r) => r.userId === actor.userId),
            );
        return {
          id: s.id,
          anio: s.anio,
          mes: s.mes,
          periodoCiclo: this.textoCiclo(s.anio, s.mes, corte),
          estado: s.estado,
          total: visibles.length,
          pendientes: visibles.filter((e) => e.estado === 'PENDIENTE').length,
          entregadas: visibles.filter((e) => e.estado === 'ENTREGADO').length,
          aprobadas: visibles.filter((e) => e.estado === 'APROBADO').length,
          rechazadas: visibles.filter((e) => e.estado === 'RECHAZADO').length,
          vencidas: visibles.filter((e) =>
            estaVencida(e.estado, e.fechaLimite, hoy),
          ).length,
        };
      })
      .filter((s) => actor.puedeEscribir || s.total > 0);

    return {
      entidad: {
        id: entidad.id,
        nombre: entidad.nombre,
        driveFolderId: entidad.driveFolderId,
      },
      solicitudes: filas,
    };
  }

  async obtenerSolicitud(id: number, actor: Actor) {
    const s = await this.cargarSolicitud(id, actor.companyId);
    if (!actor.puedeEscribir && s.estado !== 'ENVIADA') {
      throw new NotFoundException('Solicitud no encontrada');
    }
    const hoy = hoyEcuador();
    const extras = await this.extrasDeEntregas(s.entregas.map((x) => x.id));
    const entregas = s.entregas
      .filter(
        (e) =>
          actor.puedeEscribir ||
          e.responsables.some((r) => r.userId === actor.userId),
      )
      .map((e) => {
        const esMia = e.responsables.some((r) => r.userId === actor.userId);
        return {
          id: e.id,
          nombre: e.nombre,
          descripcion: e.descripcion,
          departmentId: e.departmentId,
          departmentName: e.department?.name ?? null,
          fechaLimite: e.fechaLimite.toISOString().slice(0, 10),
          estado: e.estado,
          vencida: estaVencida(e.estado, e.fechaLimite, hoy),
          origen: e.origen,
          url: e.url,
          ...extras.get(e.id),
          motivoRechazo: e.motivoRechazo,
          entregadoPorNombre: e.entregadoPorNombre,
          entregadoAt: e.entregadoAt,
          revisadoPorNombre: e.revisadoPorNombre,
          revisadoAt: e.revisadoAt,
          responsables: e.responsables.map((r) => ({
            id: r.user.id,
            nombre: r.user.fullName,
          })),
          esMia,
          puedeEntregar:
            s.estado === 'ENVIADA' &&
            (esMia || actor.puedeEscribir) &&
            e.estado !== 'APROBADO',
        };
      });
    const corteEntidad = s.entidadId === null ? null : ((await this.cortesPorEntidad(actor.companyId, [s.entidadId])).get(s.entidadId) ?? null);
    const sinRegistrar = s.entidadId === null;
    return {
      id: s.id,
      entidadId: s.entidadId,
      entidadNombre: nombreDeSolicitud(s),
      sinRegistrar,
      tipoPedido: tipoDeSolicitud(s),
      // «¿Es la entidad X?»: solo lo ve el personal de CP, y solo si después se registró una entidad parecida.
      entidadSugerida: tipoDeSolicitud(s) === 'PROCESO' && actor.puedeEscribir ? await this.entidadParecida(s, actor.companyId) : null,
      anio: s.anio,
      mes: s.mes,
      periodoCiclo: this.textoCiclo(s.anio, s.mes, corteEntidad),
      estado: s.estado,
      enviadaAt: s.enviadaAt,
      entregas,
    };
  }

  // ------------------------------------------- pedidos sin entidad registrada

  /**
   * Pedidos hechos a nombre de una entidad que no está registrada (p. ej. una subasta en la que se quiere participar).
   * El nombre vive solo en la solicitud: no crea entidad, ni carpeta de Drive, ni cuenta en el dashboard de entidades.
   * Solo para el personal de CP (arma pedidos); resumen igual al de una entidad registrada.
   */
  async listarSolicitudesSinRegistrar(actor: Actor) {
    const solicitudes = await this.prisma.cPSolicitudMensual.findMany({
      where: { companyId: actor.companyId, entidadId: null, areaPide: null },
      include: {
        entregas: { select: { estado: true, fechaLimite: true } },
      },
      orderBy: [{ anio: 'desc' }, { mes: 'desc' }, { id: 'desc' }],
    });
    const hoy = hoyEcuador();
    return solicitudes.map((s) => ({
      id: s.id,
      entidadNombre: nombreDeSolicitud(s),
      tipoPedido: tipoDeSolicitud(s),
      anio: s.anio,
      mes: s.mes,
      periodoCiclo: null as string | null,
      estado: s.estado,
      total: s.entregas.length,
      pendientes: s.entregas.filter((e) => e.estado === 'PENDIENTE').length,
      entregadas: s.entregas.filter((e) => e.estado === 'ENTREGADO').length,
      aprobadas: s.entregas.filter((e) => e.estado === 'APROBADO').length,
      rechazadas: s.entregas.filter((e) => e.estado === 'RECHAZADO').length,
      vencidas: s.entregas.filter((e) => estaVencida(e.estado, e.fechaLimite, hoy)).length,
    }));
  }

  /**
   * Busca (o crea) el pedido de ese mes sin entidad registrada: «general» (sin nombre) o de un «proceso por participar»
   * (con el nombre escrito). El mismo nombre, sin importar mayúsculas ni espacios, en el mismo mes, es el mismo pedido:
   * los documentos se agregan ahí. Nace ENVIADA: no hay ficha de entidad desde donde enviar un borrador, así que los
   * responsables reciben el aviso apenas se agrega cada documento.
   */
  async crearSolicitudSinRegistrar(dto: CreateSolicitudSinRegistrarDto, actor: Actor) {
    const s = await this.solicitudSinEntidad(dto.entidadNombre, null, dto.anio, dto.mes, actor);
    return this.obtenerSolicitud(s.id, actor);
  }

  /** Busca o crea el pedido del mes sin entidad registrada: de un proceso (con nombre), general (sin nombre) o de un área. */
  private async solicitudSinEntidad(
    entidadNombre: string | null | undefined,
    areaPide: string | null,
    anio: number,
    mes: number,
    actor: Actor,
  ) {
    const nombre = (entidadNombre ?? '').trim().replace(/\s+/g, ' ') || null;
    const existente = await this.prisma.cPSolicitudMensual.findFirst({
      where: {
        companyId: actor.companyId,
        entidadId: null,
        anio,
        mes,
        // Un borrador sin entidad es aparte (ronda 11): lo enviado no se mezcla con lo que aún no se envía.
        NOT: { estado: 'BORRADOR' },
        areaPide: areaPide === null ? null : { equals: areaPide, mode: 'insensitive' },
        entidadNombre: nombre === null ? null : { equals: nombre, mode: 'insensitive' },
      },
    });
    if (existente) return existente;
    return this.prisma.cPSolicitudMensual.create({
      data: {
        entidadId: null,
        entidadNombre: nombre,
        areaPide,
        anio,
        mes,
        estado: 'ENVIADA',
        enviadaAt: new Date(),
        companyId: actor.companyId,
        createdBy: actor.userId,
      },
    });
  }

  /**
   * Pedir un documento (cualquier área): crea el pedido ya enviado y avisa a quien debe entregarlo. Para el personal de
   * Contratación Pública puede ser de un proceso por participar; para el resto es general y queda a nombre del área de
   * quien pide. Quien pide es quien lo aprueba o rechaza.
   */
  /**
   * «Pedir documento» (2026-12-21, Leidy): uno o varios documentos en el mismo pedido («+ Agregar otro documento»), cada uno
   * con sus responsables; la entidad, el mes (el de la fecha límite del pedido) y a qué aplica se comparten. Con `borrador`
   * (cualquier «A qué aplica», solo Contratación Pública; sin entidad cada borrador es un pedido aparte que al enviarse se une al del mismo mes) se guarda sin avisar a nadie; sin él se envía: si el mes de la entidad estaba en borrador
   * (p. ej. armado desde la ficha), se envía entero y cada persona recibe un solo aviso con lo suyo.
   */
  async crearPedido(dto: CreatePedidoDto, actor: Actor) {
    const items = [
      { nombre: dto.nombre, descripcion: dto.descripcion, tipoId: dto.tipoId, responsableIds: dto.responsableIds, fechaLimite: dto.fechaLimite },
      ...(dto.otros ?? []).map((o) => ({ ...o, fechaLimite: o.fechaLimite || dto.fechaLimite })),
    ];
    const varios = items.length > 1;
    if (varios && (dto.adjuntarVersionId || dto.documentoId)) {
      throw new BadRequestException('Para renovar o adjuntar el vigente se pide un solo documento. Quita los demás.');
    }
    const alcance = dto.alcance ?? (dto.entidadId ? 'ENTIDAD' : null);
    const entidadId = alcance === 'ENTIDAD' ? dto.entidadId ?? null : null;
    if (dto.borrador) {
      if (!actor.puedeEscribir) throw new BadRequestException('Solo Contratación Pública guarda pedidos como borrador. Pulsa «Enviar».');
      if (dto.repetirCadaMeses) throw new BadRequestException('Un borrador no se repite. Envíalo o quita «Repetir».');
    }
    // Todo se revisa ANTES de guardar nada, para no dejar el pedido a medias.
    const hoy = hoyEcuador().getTime();
    for (const it of items) {
      const ids = await this.validarResponsables(it.responsableIds, actor.companyId);
      if (ids.length === 0 && !dto.adjuntarVersionId) throw new BadRequestException(`Elige a quién se le pide «${it.nombre.trim()}».`);
      if (ids.includes(actor.userId)) throw new BadRequestException('No puedes pedirte un documento a ti mismo. Quita tu nombre de la lista.');
      if (fechaDesdeTexto(it.fechaLimite).getTime() < hoy) throw new BadRequestException(`La fecha límite de «${it.nombre.trim()}» ya pasó. Elige hoy o una fecha posterior.`);
      if (it.tipoId) await this.documentos.tipoDePedido(actor.companyId, it.tipoId);
    }
    const mesDe = fechaDesdeTexto(dto.fechaLimite);
    let previa: { id: number; estado: string } | null = null;
    if (entidadId) {
      const anio = mesDe.getUTCFullYear();
      const mes = mesDe.getUTCMonth() + 1;
      const s = await this.prisma.cPSolicitudMensual.findFirst({
        where: { entidadId, anio, mes, companyId: actor.companyId },
        select: { id: true, estado: true, entregas: { select: { nombre: true, _count: { select: { responsables: true } } } } },
      });
      if (s && dto.borrador && s.estado !== 'BORRADOR') {
        throw new BadRequestException(`El pedido de ${nombreMes(mes)} de ${anio} para esta entidad ya se envió: lo que agregues se envía al guardar. Pulsa «Enviar».`);
      }
      const sinResponsable = s && !dto.borrador && s.estado === 'BORRADOR' ? s.entregas.filter((e) => e._count.responsables === 0) : [];
      if (sinResponsable.length > 0) {
        throw new BadRequestException(`El borrador de ${nombreMes(mes)} de esta entidad tiene documentos sin responsable: ${sinResponsable.map((e) => `«${e.nombre}»`).join(', ')}. Ábrelo en «Por aprobar» y complétalo.`);
      }
      previa = s ? { id: s.id, estado: s.estado } : null;
    }

    const creados: Awaited<ReturnType<EntregasService['crearUnPedido']>>[] = [];
    for (const it of items) {
      // Sin entidad, el borrador nace con el primer documento y los demás van a ese mismo borrador.
      const enBorrador = dto.borrador && !entidadId && creados[0] ? creados[0].solicitudId : undefined;
      creados.push(await this.crearUnPedido({ ...dto, ...it, otros: undefined }, actor, { borrador: !!dto.borrador, mesDe, solicitudId: enBorrador }));
    }
    const primero = creados[0];
    let enviada = primero.enviada;
    if (entidadId && !dto.borrador && (previa?.estado === 'BORRADOR' || !primero.enviada)) {
      await this.enviarSolicitud(primero.solicitudId, actor);
      enviada = true;
    }
    return { ...primero, ids: creados.map((c) => c.id), enviada };
  }

  private async crearUnPedido(dto: CreatePedidoDto, actor: Actor, extra: { borrador: boolean; mesDe: Date; solicitudId?: number }) {
    const responsableIds = await this.validarResponsables(dto.responsableIds, actor.companyId);
    // «Adjuntar el vigente»: el documento ya existe y se entrega con el pedido, así que no hace falta pedírselo a nadie.
    if (responsableIds.length === 0 && !dto.adjuntarVersionId) throw new BadRequestException('Elige a quién se le pide el documento.');
    if (responsableIds.includes(actor.userId)) {
      throw new BadRequestException('No puedes pedirte un documento a ti mismo. Quita tu nombre de la lista.');
    }
    if (fechaDesdeTexto(dto.fechaLimite).getTime() < hoyEcuador().getTime()) {
      throw new BadRequestException('La fecha límite ya pasó. Elige hoy o una fecha posterior.');
    }
    if (dto.departmentId) await this.validarDepartamento(dto.departmentId);
    // Tipo de documento y, en una renovación, el documento que se renueva (su tipo manda).
    let tipoId: number | null = null;
    if (dto.documentoId) {
      const doc = await this.documentos.documentoParaRenovar(actor.companyId, dto.documentoId);
      tipoId = doc.tipoId;
    } else if (dto.tipoId) {
      tipoId = (await this.documentos.tipoDePedido(actor.companyId, dto.tipoId)).id;
    }
    if (dto.adjuntarVersionId && !tipoId) throw new BadRequestException('Elige el tipo de documento para adjuntar el vigente.');
    const fecha = fechaDesdeTexto(dto.fechaLimite);

    // A qué aplica (Nuevo unificado). Una entidad registrada solo la elige el personal de Contratación Pública.
    const alcance = (['GENERAL', 'PROVINCIA', 'ENTIDAD', 'ARMA'] as const).find((a) => a === dto.alcance) ?? (dto.entidadId ? 'ENTIDAD' : null);
    if (alcance === 'ENTIDAD' && !actor.puedeEscribir) {
      throw new BadRequestException('Solo Contratación Pública pide documentos para una entidad. Elige «General».');
    }
    const destino = alcance ? await this.documentos.destinoDePedido(actor.companyId, alcance, dto) : null;

    const persona = await this.prisma.user.findFirst({
      where: { id: actor.userId, companyId: actor.companyId },
      select: { fullName: true, department: { select: { name: true } } },
    });
    const areaPide = actor.puedeEscribir ? null : persona?.department?.name?.trim() || SIN_AREA;
    const proceso = actor.puedeEscribir && alcance !== 'ENTIDAD' ? dto.entidadNombre ?? null : null;
    const nombre = dto.nombre.trim();

    // Con tipo, el pedido queda unido a su documento de la biblioteca (lo crea sin versión si no existe).
    let documentoId = dto.documentoId ?? null;
    if (!documentoId && tipoId && !dto.adjuntarVersionId) {
      documentoId = await this.documentos.documentoParaPedido(
        actor.companyId, tipoId, alcance ?? 'GENERAL',
        destino ?? { provincia: null, entidadId: null, entidadNombre: null, armaId: null, armaSerie: null },
        nombre, persona?.fullName ?? null,
      );
    }

    const creado = await this.insertarPedido({
      companyId: actor.companyId,
      pedidoPorId: actor.userId,
      pedidoPorNombre: persona?.fullName ?? null,
      areaPide,
      entidadId: destino?.entidadId ?? null,
      proceso,
      nombre,
      descripcion: dto.descripcion?.trim() || null,
      departmentId: dto.departmentId ?? null,
      fecha,
      responsableIds,
      tipoId,
      documentoId,
      alcance,
      provincia: destino?.provincia ?? null,
      armaId: destino?.armaId ?? null,
      armaSerie: destino?.armaSerie ?? null,
      reglaId: null,
      borrador: extra.borrador,
      mesDe: extra.mesDe,
      solicitudId: extra.solicitudId,
    });
    if (dto.adjuntarVersionId) {
      await this.entregarConVigente(creado.id, { solicitud: creado.solicitud, nombre }, dto.adjuntarVersionId, actor);
    }
    if (dto.repetirCadaMeses) {
      const reglaId = await this.crearRegla({
        companyId: actor.companyId,
        cadaMeses: dto.repetirCadaMeses,
        diaCreacion: dto.repetirDia ?? 1,
        fechaLimiteBase: dto.fechaLimite,
        documentoId,
        nombre,
        descripcion: dto.descripcion?.trim() || null,
        tipoId,
        alcance,
        provincia: destino?.provincia ?? null,
        armaId: destino?.armaId ?? null,
        armaSerie: destino?.armaSerie ?? null,
        entidadId: destino?.entidadId ?? null,
        entidadNombre: proceso,
        areaPide,
        responsableIds,
        pedidoPorId: actor.userId,
        pedidoPorNombre: persona?.fullName ?? null,
      });
      await this.prisma.$executeRaw`UPDATE "CPEntregaDocumento" SET "reglaId" = ${reglaId} WHERE "id" = ${creado.id}`;
    }
    return { id: creado.id, solicitudId: creado.solicitud.id, enviada: creado.solicitud.estado === 'ENVIADA', entidadId: creado.solicitud.entidadId };
  }

  /**
   * «Repetir» (Nuevo unificado): guarda la regla. Con `fechaLimiteBase` la tarea diaria crea el pedido de cada período;
   * sin ella (documento guardado) pide la renovación al responsable cuando llega su «Renovar desde».
   */
  async crearRegla(r: {
    companyId: number;
    cadaMeses: number;
    diaCreacion: number;
    fechaLimiteBase: string | null;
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
  }): Promise<number> {
    const filas = await this.prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO "CPPedidoRegla"
        ("companyId", "cadaMeses", "diaCreacion", "fechaLimiteBase", "documentoId", "nombre", "descripcion", "tipoId", "alcance",
         "provincia", "armaId", "armaSerie", "entidadId", "entidadNombre", "areaPide", "responsableIds", "pedidoPorId", "pedidoPorNombre",
         "ultimaFechaLimite")
      VALUES (${r.companyId}, ${r.cadaMeses}, ${Math.min(28, Math.max(1, r.diaCreacion))}, ${r.fechaLimiteBase}::date, ${r.documentoId}::int,
              ${r.nombre}, ${r.descripcion}::text, ${r.tipoId}::int, ${r.alcance}::text, ${r.provincia}::text, ${r.armaId}::int,
              ${r.armaSerie}::text, ${r.entidadId}::int, ${r.entidadNombre}::text, ${r.areaPide}::text, ${r.responsableIds}::int[],
              ${r.pedidoPorId}, ${r.pedidoPorNombre}::text, ${r.fechaLimiteBase}::date)
      RETURNING "id"`;
    const id = filas[0]?.id;
    if (!id) throw new BadRequestException('No se pudo guardar la repetición. Inténtalo de nuevo.');
    return id;
  }

  /**
   * Crea un documento pedido y avisa a quien debe entregarlo (si la solicitud ya está enviada). Lo usan «Nuevo → se lo pido
   * a alguien» y la tarea que repite pedidos. Una entidad registrada usa la solicitud del mes de la fecha límite (la misma
   * que arma «Copiar el mes anterior»); si no existe se crea ya enviada.
   */
  async insertarPedido(p: {
    companyId: number;
    pedidoPorId: number;
    pedidoPorNombre: string | null;
    areaPide: string | null;
    entidadId: number | null;
    proceso: string | null;
    nombre: string;
    descripcion: string | null;
    departmentId: number | null;
    fecha: Date;
    responsableIds: number[];
    tipoId: number | null;
    documentoId: number | null;
    alcance: string | null;
    provincia: string | null;
    armaId: number | null;
    armaSerie: string | null;
    reglaId: number | null;
    /** Si la solicitud del mes de la entidad no existe, se crea en borrador (sin avisar). */
    borrador?: boolean;
    /** Fecha que fija el mes de la solicitud (varios documentos en un pedido comparten mes). Vacía = la fecha límite. */
    mesDe?: Date;
    /** Borrador sin entidad ya creado por el primer documento del mismo pedido. */
    solicitudId?: number;
  }) {
    const anio = (p.mesDe ?? p.fecha).getUTCFullYear();
    const mes = (p.mesDe ?? p.fecha).getUTCMonth() + 1;
    const actorPide: Actor = { userId: p.pedidoPorId, companyId: p.companyId, puedeEscribir: p.areaPide === null };
    const s = p.entidadId
      ? (await this.prisma.cPSolicitudMensual.findUnique({ where: { entidadId_anio_mes: { entidadId: p.entidadId, anio, mes } } }))
        ?? (await this.prisma.cPSolicitudMensual.create({
          data: p.borrador
            ? { entidadId: p.entidadId, anio, mes, estado: 'BORRADOR', companyId: p.companyId, createdBy: p.pedidoPorId }
            : { entidadId: p.entidadId, anio, mes, estado: 'ENVIADA', enviadaAt: new Date(), companyId: p.companyId, createdBy: p.pedidoPorId },
        }))
      : p.solicitudId
        ? await this.prisma.cPSolicitudMensual.findFirstOrThrow({ where: { id: p.solicitudId, companyId: p.companyId, estado: 'BORRADOR' } })
        : p.borrador
          ? await this.prisma.cPSolicitudMensual.create({
            data: { entidadId: null, entidadNombre: p.proceso?.trim().replace(/\s+/g, ' ') || null, areaPide: p.areaPide, anio, mes, estado: 'BORRADOR', companyId: p.companyId, createdBy: p.pedidoPorId },
          })
          : await this.solicitudSinEntidad(p.proceso, p.areaPide, anio, mes, actorPide);
    if (s.companyId !== p.companyId) throw new BadRequestException('Esa entidad ya no existe. Elige otra.');

    const total = await this.prisma.cPEntregaDocumento.count({ where: { solicitudId: s.id } });
    const creada = await this.prisma.cPEntregaDocumento.create({
      data: {
        solicitudId: s.id,
        nombre: p.nombre,
        descripcion: p.descripcion,
        departmentId: p.departmentId,
        fechaLimite: p.fecha,
        orden: total,
        pedidoPorId: p.pedidoPorId,
        pedidoPorNombre: p.pedidoPorNombre,
        responsables: { create: p.responsableIds.map((userId) => ({ userId })) },
      },
    });
    await this.anotarTipo(creada.id, p.tipoId, p.documentoId);
    await this.prisma.$executeRaw`
      UPDATE "CPEntregaDocumento" SET "alcance" = ${p.alcance}::text, "provincia" = ${p.provincia}::text, "armaId" = ${p.armaId}::int,
        "armaSerie" = ${p.armaSerie}::text, "reglaId" = ${p.reglaId}::int
      WHERE "id" = ${creada.id}`;
    const solicitud = await this.prisma.cPSolicitudMensual.findUniqueOrThrow({
      where: { id: s.id },
      include: { entidad: { select: { id: true, nombre: true } } },
    });
    if (p.responsableIds.length > 0 && solicitud.estado === 'ENVIADA') {
      const quien = p.pedidoPorNombre ?? 'Alguien';
      const paraQue = p.areaPide ? (p.areaPide === SIN_AREA ? '' : `(${p.areaPide})`) : `para ${textoPara(solicitud)}`;
      await this.avisar(p.responsableIds, p.companyId, {
        titulo: 'Nuevo documento por entregar',
        mensaje: `${quien} te pide "${creada.nombre}"${paraQue ? ` ${paraQue}` : ''}. Fecha límite: ${formatoFecha(creada.fechaLimite)}.`,
        link: this.linkResponsable(),
        correo: true,
      });
    }
    return { id: creada.id, solicitud };
  }

  /** «Vincular a una entidad»: el pedido pasa a apuntar a una entidad ya registrada. Opcional; nada lo pide. */
  async vincularSolicitud(id: number, entidadId: number, actor: Actor) {
    const s = await this.cargarSolicitud(id, actor.companyId);
    if (s.entidadId !== null) {
      throw new BadRequestException('Esta solicitud ya pertenece a una entidad registrada.');
    }
    if (tipoDeSolicitud(s) === 'GENERAL') {
      throw new BadRequestException('Los documentos generales de la empresa no pertenecen a una entidad.');
    }
    const entidad = await this.getEntidad(entidadId, actor.companyId);
    const choque = await this.prisma.cPSolicitudMensual.findUnique({
      where: { entidadId_anio_mes: { entidadId, anio: s.anio, mes: s.mes } },
    });
    if (choque) {
      throw new ConflictException(
        `${entidad.nombre} ya tiene una solicitud de ${nombreMes(s.mes)} de ${s.anio}. Pasa ahí los documentos y elimina este pedido.`,
      );
    }
    await this.prisma.cPSolicitudMensual.update({
      where: { id },
      data: { entidadId, entidadNombre: null },
    });
    return this.obtenerSolicitud(id, actor);
  }

  /** Una entidad registrada cuyo nombre se parece al escrito en el pedido (para ofrecer «¿Es esta?»), o null. */
  private async entidadParecida(
    s: { id: number; anio: number; mes: number; entidadNombre: string | null },
    companyId: number,
  ): Promise<{ id: number; nombre: string } | null> {
    if (!s.entidadNombre) return null;
    const candidatas = (
      await this.prisma.cPEntidadPublica.findMany({
        where: { companyId, archivada: false },
        select: { id: true, nombre: true },
      })
    ).filter((e) => nombresParecidos(s.entidadNombre as string, e.nombre));
    if (candidatas.length === 0) return null;
    // Las que ya tienen solicitud de ese mes no sirven: vincular chocaría.
    const ocupadas = await this.prisma.cPSolicitudMensual.findMany({
      where: { entidadId: { in: candidatas.map((e) => e.id) }, anio: s.anio, mes: s.mes },
      select: { entidadId: true },
    });
    const ocupadasIds = new Set(idsDeEntidades(ocupadas.map((o) => o.entidadId)));
    return candidatas.find((e) => !ocupadasIds.has(e.id)) ?? null;
  }

  // --------------------------------------------------------------- solicitud

  async crearSolicitud(
    entidadId: number,
    dto: CreateSolicitudDto,
    actor: Actor,
  ) {
    const entidad = await this.getEntidad(entidadId, actor.companyId);
    const existente = await this.prisma.cPSolicitudMensual.findUnique({
      where: {
        entidadId_anio_mes: { entidadId, anio: dto.anio, mes: dto.mes },
      },
    });
    if (existente) {
      throw new ConflictException(
        `Ya existe una solicitud de ${nombreMes(dto.mes)} de ${dto.anio} para ${entidad.nombre}.`,
      );
    }

    let origen: Awaited<
      ReturnType<EntregasService['buscarSolicitudAnterior']>
    > = null;
    if (dto.copiarMesAnterior) {
      origen = await this.buscarSolicitudAnterior(entidadId, dto.anio, dto.mes);
      if (!origen) {
        throw new BadRequestException(
          'Esta entidad no tiene una solicitud anterior para copiar. Crea la solicitud en blanco.',
        );
      }
    }

    const creada = await this.prisma.$transaction(async (tx) => {
      const sol = await tx.cPSolicitudMensual.create({
        data: {
          entidadId,
          anio: dto.anio,
          mes: dto.mes,
          companyId: actor.companyId,
          createdBy: actor.userId,
        },
      });
      for (const e of origen?.entregas ?? []) {
        // Se copian solo las personas que siguen activas en la empresa.
        const responsables = e.responsables
          .filter(
            (r) => r.user.isActive && r.user.companyId === actor.companyId,
          )
          .map((r) => ({ userId: r.userId }));
        await tx.cPEntregaDocumento.create({
          data: {
            solicitudId: sol.id,
            nombre: e.nombre,
            descripcion: e.descripcion,
            departmentId: e.departmentId,
            orden: e.orden,
            fechaLimite: trasladarFechaAMes(e.fechaLimite, dto.anio, dto.mes),
            responsables: { create: responsables },
          },
        });
      }
      return sol;
    });
    return this.obtenerSolicitud(creada.id, actor);
  }

  async eliminarSolicitud(id: number, actor: Actor) {
    await this.cargarSolicitud(id, actor.companyId);
    const documentos = await this.documentosLigados(id);
    await this.prisma.cPSolicitudMensual.delete({ where: { id } });
    await this.archivarDocumentosSinNada(actor.companyId, documentos);
    return { ok: true };
  }

  /** Documentos de la biblioteca ligados a los pedidos de una solicitud (o a un solo pedido). */
  private async documentosLigados(solicitudId: number, entregaId?: number): Promise<number[]> {
    const filas = entregaId
      ? await this.prisma.$queryRaw<{ id: number }[]>`SELECT "documentoId" AS "id" FROM "CPEntregaDocumento" WHERE "id" = ${entregaId} AND "documentoId" IS NOT NULL`
      : await this.prisma.$queryRaw<{ id: number }[]>`SELECT DISTINCT "documentoId" AS "id" FROM "CPEntregaDocumento" WHERE "solicitudId" = ${solicitudId} AND "documentoId" IS NOT NULL`;
    return (filas ?? []).map((f) => f.id);
  }

  /** Al borrar un pedido, el documento «esperando entrega» que se creó para él (sin ningún archivo y sin otro pedido) sale de la lista. */
  private async archivarDocumentosSinNada(companyId: number, documentoIds: number[]) {
    if (documentoIds.length === 0) return;
    await this.prisma.$executeRaw`
      UPDATE "DocDocumento" d SET "archivado" = true, "updatedAt" = now()
      WHERE d."companyId" = ${companyId} AND d."id" = ANY(${documentoIds}::int[])
        AND NOT EXISTS (SELECT 1 FROM "DocVersion" v WHERE v."documentoId" = d."id")
        AND NOT EXISTS (SELECT 1 FROM "CPEntregaDocumento" e WHERE e."documentoId" = d."id")`;
  }

  /**
   * «Eliminar» un pedido desde Documentos (2026-12-24): quien lo pidió o, en los de Contratación Pública, su personal. Si la
   * solicitud queda vacía se quita también. `detenerRepeticion` apaga su «Repetir» para que no vuelva el mes siguiente.
   */
  async eliminarPedido(id: number, actor: Actor, detenerRepeticion: boolean) {
    const e = await this.cargarEntrega(id, actor.companyId);
    this.assertPuedeGestionar(e, actor);
    if (detenerRepeticion) await this.apagarRepeticion(id, actor.companyId);
    const documentos = await this.documentosLigados(e.solicitudId, id);
    await this.prisma.cPEntregaDocumento.delete({ where: { id } });
    const quedan = await this.prisma.cPEntregaDocumento.count({ where: { solicitudId: e.solicitudId } });
    if (quedan === 0) await this.prisma.cPSolicitudMensual.deleteMany({ where: { id: e.solicitudId, companyId: actor.companyId } });
    await this.archivarDocumentosSinNada(actor.companyId, documentos);
    return { ok: true };
  }

  async dejarDeRepetir(id: number, actor: Actor) {
    const e = await this.cargarEntrega(id, actor.companyId);
    this.assertPuedeGestionar(e, actor);
    await this.apagarRepeticion(id, actor.companyId);
    return { ok: true };
  }

  private async apagarRepeticion(entregaId: number, companyId: number) {
    await this.prisma.$executeRaw`
      UPDATE "CPPedidoRegla" r SET "activa" = false, "updatedAt" = now()
      FROM "CPEntregaDocumento" e WHERE e."id" = ${entregaId} AND r."id" = e."reglaId" AND r."companyId" = ${companyId}`;
  }

  async enviarSolicitud(id: number, actor: Actor) {
    const s = await this.cargarSolicitud(id, actor.companyId);
    if (s.estado !== 'BORRADOR') {
      throw new BadRequestException('Esta solicitud ya fue enviada.');
    }
    if (s.entregas.length === 0) {
      throw new BadRequestException(
        'Agrega al menos un documento antes de enviar la solicitud.',
      );
    }
    const sinResponsable = s.entregas.filter(
      (e) => e.responsables.length === 0,
    );
    if (sinResponsable.length > 0) {
      throw new BadRequestException(
        `Falta asignar responsables a: ${sinResponsable.map((e) => `"${e.nombre}"`).join(', ')}.`,
      );
    }

    let destinoId = id;
    if (s.entidadId === null) {
      const enviado = await this.prisma.cPSolicitudMensual.findFirst({
        where: {
          companyId: actor.companyId, entidadId: null, anio: s.anio, mes: s.mes, id: { not: id }, NOT: { estado: 'BORRADOR' },
          areaPide: s.areaPide === null ? null : { equals: s.areaPide, mode: 'insensitive' },
          entidadNombre: s.entidadNombre === null ? null : { equals: s.entidadNombre, mode: 'insensitive' },
        },
        select: { id: true, _count: { select: { entregas: true } } },
      });
      if (enviado) destinoId = enviado.id;
      if (enviado) {
        // Mismo nombre y mismo mes = mismo pedido (como al pedir sin borrador): se unen y el borrador vacío se elimina.
        const base = enviado._count.entregas;
        await this.prisma.$transaction([
          ...s.entregas.map((e, i) => this.prisma.cPEntregaDocumento.update({ where: { id: e.id }, data: { solicitudId: enviado.id, orden: base + i } })),
          this.prisma.cPSolicitudMensual.delete({ where: { id } }),
        ]);
      }
    }
    if (destinoId === id) {
      await this.prisma.cPSolicitudMensual.update({
        where: { id },
        data: { estado: 'ENVIADA', enviadaAt: new Date() },
      });
    }

    // Un solo aviso por persona, con todos sus documentos de esta solicitud.
    const porPersona = new Map<number, typeof s.entregas>();
    for (const e of s.entregas) {
      for (const r of e.responsables) {
        porPersona.set(r.userId, [...(porPersona.get(r.userId) ?? []), e]);
      }
    }
    const periodo = await this.periodoLegible(actor.companyId, s.entidadId, s.anio, s.mes);
    for (const [userId, docs] of porPersona) {
      const proxima = docs
        .map((d) => d.fechaLimite)
        .sort((a, b) => a.getTime() - b.getTime())[0];
      const nombres = docs.map((d) => `«${d.nombre}»`).join(', ');
      await this.avisar([userId], actor.companyId, {
        titulo: 'Documentos por entregar',
        mensaje: docs.length === 1
          ? `Tienes que entregar ${nombres} a Contratación Pública para ${textoPara(s)} (${periodo}). Fecha límite: ${formatoFecha(proxima)}.`
          : `Tienes ${docs.length} documentos por entregar a Contratación Pública para ${textoPara(s)} (${periodo}): ${nombres}. ` +
            `La fecha límite más próxima es el ${formatoFecha(proxima)}.`,
        link: this.linkResponsable(),
        correo: true,
      });
    }
    return this.obtenerSolicitud(destinoId, actor);
  }

  // --------------------------------------------------------------- documento

  async agregarEntrega(
    solicitudId: number,
    dto: CreateEntregaDto,
    actor: Actor,
  ) {
    const s = await this.cargarSolicitud(solicitudId, actor.companyId);
    const responsableIds = await this.validarResponsables(
      dto.responsableIds,
      actor.companyId,
    );
    if (dto.departmentId) await this.validarDepartamento(dto.departmentId);
    const tipoId = dto.tipoId ? (await this.documentos.tipoDePedido(actor.companyId, dto.tipoId)).id : null;
    if (dto.adjuntarVersionId && !tipoId) throw new BadRequestException('Elige el tipo de documento para adjuntar el vigente.');

    const creada = await this.prisma.cPEntregaDocumento.create({
      data: {
        solicitudId,
        nombre: dto.nombre.trim(),
        descripcion: dto.descripcion?.trim() || null,
        departmentId: dto.departmentId ?? null,
        fechaLimite: fechaDesdeTexto(dto.fechaLimite),
        orden: s.entregas.length,
        pedidoPorId: actor.userId,
        pedidoPorNombre: await this.nombreDe(actor),
        responsables: { create: responsableIds.map((userId) => ({ userId })) },
      },
    });
    await this.anotarTipo(creada.id, tipoId, null);
    // Borrador sin entidad (ronda 11): lo agregado aplica a lo mismo que el resto del pedido (provincia, arma…).
    const hermano = s.entidadId === null && s.estado === 'BORRADOR' ? s.entregas[0] : undefined;
    if (hermano) {
      await this.prisma.$executeRaw`
        UPDATE "CPEntregaDocumento" d SET "alcance" = h."alcance", "provincia" = h."provincia", "armaId" = h."armaId", "armaSerie" = h."armaSerie"
        FROM "CPEntregaDocumento" h WHERE d."id" = ${creada.id} AND h."id" = ${hermano.id}`;
    }
    if (dto.adjuntarVersionId) await this.entregarConVigente(creada.id, { solicitud: s, nombre: creada.nombre }, dto.adjuntarVersionId, actor);
    if (s.estado === 'ENVIADA' && !dto.adjuntarVersionId) {
      await this.avisar(responsableIds, actor.companyId, {
        titulo: 'Nuevo documento por entregar',
        mensaje: `Se te asignó "${creada.nombre}" para ${textoPara(s)} (${await this.periodoLegible(actor.companyId, s.entidadId, s.anio, s.mes)}). Fecha límite: ${formatoFecha(creada.fechaLimite)}.`,
        link: this.linkResponsable(),
        correo: true,
      });
    }
    return this.obtenerSolicitud(solicitudId, actor);
  }

  async actualizarEntrega(id: number, dto: UpdateEntregaDto, actor: Actor) {
    const e = await this.cargarEntrega(id, actor.companyId);
    this.assertEsDeCP(e);
    const s = e.solicitud;

    const antes = e.responsables.map((r) => r.userId);
    const despues = dto.responsableIds
      ? await this.validarResponsables(dto.responsableIds, actor.companyId)
      : antes;
    const agregados = despues.filter((u) => !antes.includes(u));
    const quitados = antes.filter((u) => !despues.includes(u));
    if (dto.departmentId) await this.validarDepartamento(dto.departmentId);

    const nuevaFecha = dto.fechaLimite
      ? fechaDesdeTexto(dto.fechaLimite)
      : null;
    const cambioFecha =
      !!nuevaFecha && nuevaFecha.getTime() !== e.fechaLimite.getTime();

    await this.prisma.$transaction(async (tx) => {
      await tx.cPEntregaDocumento.update({
        where: { id },
        data: {
          ...(dto.nombre !== undefined ? { nombre: dto.nombre.trim() } : {}),
          ...(dto.descripcion !== undefined
            ? { descripcion: dto.descripcion.trim() || null }
            : {}),
          ...(dto.departmentId !== undefined
            ? { departmentId: dto.departmentId }
            : {}),
          ...(nuevaFecha ? { fechaLimite: nuevaFecha } : {}),
          // Con otra fecha, el recordatorio de la fecha anterior ya no cuenta.
          ...(cambioFecha ? { ultimoRecordatorioAt: null } : {}),
        },
      });
      if (quitados.length > 0) {
        await tx.cPEntregaResponsable.deleteMany({
          where: { entregaId: id, userId: { in: quitados } },
        });
      }
      if (agregados.length > 0) {
        await tx.cPEntregaResponsable.createMany({
          data: agregados.map((userId) => ({ entregaId: id, userId })),
          skipDuplicates: true,
        });
      }
    });

    if (s.estado === 'ENVIADA') {
      const nombre = dto.nombre?.trim() || e.nombre;
      const fecha = nuevaFecha ?? e.fechaLimite;
      const ctx = `${textoPara(s)} (${await this.periodoLegible(actor.companyId, s.entidadId, s.anio, s.mes)})`;
      await this.avisar(agregados, actor.companyId, {
        titulo: 'Nuevo documento por entregar',
        mensaje: `Se te asignó "${nombre}" para ${ctx}. Fecha límite: ${formatoFecha(fecha)}.`,
        link: this.linkResponsable(),
        correo: true,
      });
      if (cambioFecha) {
        await this.avisar(
          despues.filter((u) => !agregados.includes(u)),
          actor.companyId,
          {
            titulo: 'Cambió una fecha de entrega',
            mensaje: `"${nombre}" para ${ctx} ahora vence el ${formatoFecha(fecha)}.`,
            link: this.linkResponsable(),
            correo: true,
          },
        );
      }
    }
    return this.obtenerSolicitud(s.id, actor);
  }

  async eliminarEntrega(id: number, actor: Actor) {
    const e = await this.cargarEntrega(id, actor.companyId);
    this.assertEsDeCP(e);
    const documentos = await this.documentosLigados(e.solicitudId, id);
    await this.prisma.cPEntregaDocumento.delete({ where: { id } });
    await this.archivarDocumentosSinNada(actor.companyId, documentos);
    return this.obtenerSolicitud(e.solicitudId, actor);
  }

  /**
   * "Recordar al responsable": el personal de CP vuelve a avisar, a mano, de un
   * documento que sigue pendiente o rechazado. Sale por campana y por correo a
   * quienes lo deben. No toca `ultimoRecordatorioAt`: el recordatorio diario
   * automático sigue su propio calendario.
   */
  async recordarEntrega(id: number, actor: Actor) {
    const e = await this.cargarEntrega(id, actor.companyId);
    this.assertPuedeGestionar(e, actor);
    if (e.solicitud.estado !== 'ENVIADA') {
      throw new BadRequestException(
        'La solicitud todavía es un borrador: envíala primero y los responsables recibirán el aviso.',
      );
    }
    if (e.estado !== 'PENDIENTE' && e.estado !== 'RECHAZADO') {
      throw new BadRequestException(
        'Este documento ya fue entregado: no hace falta recordarlo.',
      );
    }
    const destinatarios = e.responsables.map((r) => r.userId);
    if (destinatarios.length === 0) {
      throw new BadRequestException('Este documento no tiene responsables a quienes avisar.');
    }

    const dias = diasEntre(hoyEcuador(), e.fechaLimite);
    const cuando =
      dias < 0
        ? `venció el ${formatoFecha(e.fechaLimite)}`
        : dias === 0
          ? 'vence HOY'
          : `vence el ${formatoFecha(e.fechaLimite)}`;
    const rechazado =
      e.estado === 'RECHAZADO' ? ' Fue rechazado: hay que entregarlo de nuevo.' : '';
    await this.avisar(destinatarios, actor.companyId, {
      titulo: 'Recordatorio de documento',
      mensaje: `Recuerda entregar "${e.nombre}" para ${textoPara(e.solicitud)} (${await this.periodoLegible(actor.companyId, e.solicitud.entidadId, e.solicitud.anio, e.solicitud.mes)}): ${cuando}.${rechazado}`,
      link: this.linkResponsable(),
      correo: false, // «Recordar» avisa solo en la app (regla de Leidy, 2026-12-18).
    });
    // «Recordado el…»: quien pidió ve en la lista cuándo avisó por última vez (2026-12-18).
    const ahora = new Date();
    await this.prisma.$executeRaw`UPDATE "CPEntregaDocumento" SET "recordadoAt" = ${ahora} WHERE "id" = ${id}`;
    return { avisados: destinatarios.length, recordadoAt: ahora.toISOString() };
  }

  // ----------------------------------------------------------------- entrega

  /** Sube el archivo a Drive y devuelve su enlace; la entrega se registra aparte con `entregar`. */
  async subirArchivo(
    id: number,
    file: Express.Multer.File,
    actor: Actor,
  ): Promise<{ url: string }> {
    const e = await this.cargarEntrega(id, actor.companyId);
    this.assertPuedeEntregar(e, actor);
    this.assertNoEntregadoYa(e);
    if (file && file.size > MAX_ARCHIVO_BYTES) throw new BadRequestException('El archivo pesa más de 10 MB. Reduce su tamaño e inténtalo de nuevo.');

    const ext = path.extname(file.originalname).toLowerCase();
    if (!EXTENSIONES_PERMITIDAS.includes(ext)) {
      throw new BadRequestException(
        `Ese tipo de archivo no se puede subir (${ext || 'sin extensión'}). Permitidos: ${EXTENSIONES_PERMITIDAS.join(', ')}.`,
      );
    }

    try {
      // Carpeta de la entidad: la enlazada por id (no se busca por nombre, así
      // un cambio de nombre no crea otra). Los pedidos generales y de proceso van a «Documentos solicitados», dentro
      // de la carpeta de Contratación Pública. Si falta la carpeta raíz, avisa con un mensaje claro en vez de
      // fallar con el error genérico de Drive.
      const baseFolder = await this.carpetaBaseParaSubir(e.solicitud, actor.companyId);
      const mesFolder = await this.asegurarSubcarpeta(
        baseFolder,
        `${e.solicitud.anio}-${String(e.solicitud.mes).padStart(2, '0')}`,
      );
      // En un proceso el nombre del proceso va delante, para distinguir archivos que comparten carpeta.
      const prefijo = tipoDeSolicitud(e.solicitud) === 'PROCESO' ? `${nombreCarpeta(nombreDeSolicitud(e.solicitud))} - ` : '';
      const nombreArchivo = `${prefijo}${nombreCarpeta(e.nombre)} - ${file.originalname}`;
      const { url } = await this.driveService.uploadFile(
        mesFolder,
        file.buffer,
        nombreArchivo,
        file.mimetype,
      );
      return { url };
    } catch (err) {
      // Sin credenciales de Drive (equipo de pruebas): mensaje corto en vez del técnico.
      if (esDriveSinCredenciales(err)) throw new ServiceUnavailableException(MENSAJE_SIN_DRIVE);
      // Mensajes ya pensados para la persona (p. ej. falta la carpeta raíz).
      if (err instanceof BadRequestException) throw err;
      this.logger.error(
        `No se pudo subir la entrega ${id} a Drive: ${(err as Error).message}`,
      );
      throw new ServiceUnavailableException(
        'No se pudo guardar el archivo en Google Drive. Intenta de nuevo, o pega un enlace.',
      );
    }
  }

  /** Lo ya entregado o aprobado no se vuelve a entregar (pisaba la nota anterior); solo lo devuelto (2026-12-21). */
  private assertNoEntregadoYa(e: { estado: string }) {
    if (e.estado === 'ENTREGADO') throw new BadRequestException('Este documento ya se entregó y está por revisar. Si te equivocaste, pide que te lo devuelvan.');
    if (e.estado === 'APROBADO') throw new BadRequestException('Este documento ya está aprobado: no hace falta entregarlo otra vez.');
  }

  async entregar(id: number, dto: EntregarDto, actor: Actor) {
    const e = await this.cargarEntrega(id, actor.companyId);
    this.assertPuedeEntregar(e, actor);
    this.assertNoEntregadoYa(e);
    const extra = (await this.extrasDeEntregas([id])).get(id);
    let origen: 'ARCHIVO' | 'ENLACE' | 'NOTA' = dto.origen;
    let url: string | null = (dto.url ?? '').trim();
    let notaEntrega: string | null = null;
    let versionUsada: number | null = null;
    if (dto.usarVersionId) {
      // «Usar el vigente»: lo entregado es el documento vigente de la empresa (no vale en una renovación: ahí hay que traer uno nuevo).
      if (extra?.documentoId) throw new BadRequestException('Este pedido es una renovación: entrega el documento nuevo, no el vigente.');
      const r = await this.resolverVigente(e, dto.usarVersionId, actor.companyId);
      origen = r.origen;
      url = r.url;
      notaEntrega = r.nota;
      versionUsada = dto.usarVersionId;
    } else if (origen === 'NOTA') {
      // Sin archivo: solo si el tipo de documento no lo exige.
      if (extra?.tipoExigeArchivo) {
        throw new BadRequestException('Este documento exige un archivo o un enlace. Sube el archivo o pega el enlace.');
      }
      notaEntrega = (dto.nota ?? '').trim();
      if (notaEntrega.length < 3) throw new BadRequestException('Escribe una nota que diga qué entregas (por ejemplo «Carpeta lista en la oficina»).');
      url = null;
    } else if (!/^https?:\/\/\S+$/i.test(url)) {
      throw new BadRequestException(
        'El enlace no es válido. Debe empezar con http:// o https://.',
      );
    }

    // "Reemplazar el anterior": se borra ANTES de registrar. Si Drive falla, no se
    // registra nada y la persona puede reintentar (o elegir conservar ambos).
    if (dto.reemplazarAnterior) {
      await this.borrarArchivoAnterior(e, url ?? '', actor.companyId);
    }

    const persona = await this.prisma.user.findUnique({
      where: { id: actor.userId },
      select: { fullName: true },
    });
    await this.prisma.$transaction([
      this.prisma.cPEntregaDocumento.update({
        where: { id },
        data: {
          estado: 'ENTREGADO',
          origen,
          url,
          motivoRechazo: null,
          entregadoPorId: actor.userId,
          entregadoPorNombre: persona?.fullName ?? null,
          entregadoAt: new Date(),
          revisadoPorId: null,
          revisadoPorNombre: null,
          revisadoAt: null,
        },
      }),
      this.prisma.cPEntregaHistorial.create({
        data: {
          entregaId: id,
          accion: 'ENTREGADO',
          origen,
          usuarioId: actor.userId,
          usuarioNombre: persona?.fullName ?? null,
        },
      }),
    ]);
    await this.prisma.$executeRaw`UPDATE "CPEntregaDocumento" SET "notaEntrega" = ${notaEntrega}::text, "versionId" = ${versionUsada}::int WHERE "id" = ${id}`;
    const s = e.solicitud;
    // A todo el personal de Contratación Pública que revisa (no solo a quien
    // creó la solicitud, que podía estar ausente) y solo por campana.
    // En un pedido de otra área solo avisa a quien lo pidió.
    const deCP = !s.areaPide;
    const equipo = deCP ? await this.equipoQueRevisa(actor.companyId) : [];
    const destinatarios = [
      ...new Set([...(deCP ? [s.createdBy] : []), ...(e.pedidoPorId ? [e.pedidoPorId] : []), ...equipo]),
    ].filter((u) => u !== actor.userId);
    const quien = persona?.fullName ?? 'Alguien';
    const periodoTxt = await this.periodoLegible(actor.companyId, s.entidadId, s.anio, s.mes);
    const deNuevo = e.estado === 'RECHAZADO';
    await this.avisar(destinatarios, actor.companyId, {
      titulo: deNuevo ? 'Documento entregado de nuevo' : 'Documento entregado',
      mensaje: deNuevo
        ? `«${e.nombre}» para ${textoPara(s)} (${periodoTxt}): ${quien} lo entregó de nuevo. Falta revisarlo.`
        : `${quien} entregó «${e.nombre}» para ${textoPara(s)} (${periodoTxt}). Falta revisarlo.`,
      link: deCP ? this.link(s.entidadId, s.id) : RUTA_PEDIDOS_MIOS,
      correo: false,
    });
    // Dos o más responsables (ronda 12): los demás saben que ya se entregó y su aviso de «por entregar» de este documento queda leído.
    const otros = e.responsables.map((r) => r.userId).filter((u) => u !== actor.userId);
    if (otros.length > 0) {
      await this.prisma.$executeRaw`
        UPDATE "Notification" SET "leida" = true
        WHERE "companyId" = ${actor.companyId} AND "userId" = ANY(${otros}::int[]) AND "leida" = false
          AND "title" IN ('Documentos por entregar', 'Nuevo documento por entregar', 'Recordatorio de documento', 'Recordatorio de entregas', 'Cambió una fecha de entrega', 'Documento rechazado')
          AND position(${e.nombre} in "message") > 0`;
      await this.avisar(otros, actor.companyId, {
        titulo: 'Documento ya entregado',
        mensaje: `${quien} ya entregó «${e.nombre}» para ${textoPara(s)} (${periodoTxt}); no tienes que hacer nada.`,
        link: this.linkResponsable(),
        correo: false,
      });
    }
    // Quien entrega desde otra área no ve la solicitud (es de Contratación Pública): solo la confirmación.
    return s.areaPide ? { ok: true } : this.obtenerSolicitud(s.id, actor);
  }

  /**
   * Borra de Drive el archivo que se había entregado antes (la persona eligió
   * "reemplazar" al entregar de nuevo), para no dejar dos copias del mismo documento.
   *
   * La URL guardada la mandó el navegador al entregar, así que solo se borra si el
   * archivo cuelga de la carpeta del mes de ESTA entidad y no está en la papelera
   * (misma comprobación que la vista previa). Tampoco se borra si es el mismo
   * archivo que se está entregando ahora, ni si otra entrega usa el mismo enlace.
   * Un archivo que ya no existe en Drive no es un error: no hay nada que borrar.
   */
  private async borrarArchivoAnterior(
    e: Awaited<ReturnType<EntregasService['cargarEntrega']>>,
    nuevaUrl: string,
    companyId: number,
  ): Promise<void> {
    if (e.origen !== 'ARCHIVO' || !e.url) return;
    const fileId = extraerIdArchivoDrive(e.url);
    if (!fileId || fileId === extraerIdArchivoDrive(nuevaUrl)) return;

    const compartido = await this.prisma.cPEntregaDocumento.count({
      where: { url: e.url, id: { not: e.id } },
    });
    if (compartido > 0) return;

    try {
      const baseId = await this.carpetaBaseExistente(e.solicitud, companyId);
      if (!baseId) return;
      const periodo = `${e.solicitud.anio}-${String(e.solicitud.mes).padStart(2, '0')}`;
      const mes = await this.driveService.findChildFolderByName(
        baseId,
        periodo,
      );
      if (!mes) return;
      const meta = await this.driveService.getFileMetadata(fileId);
      if (meta.trashed || !meta.parents.includes(mes.id)) return;
      await this.driveService.deleteFileById(fileId);
    } catch (err) {
      if (err instanceof HttpException) throw err;
      const status =
        (err as { code?: number; response?: { status?: number } })?.code ??
        (err as { response?: { status?: number } })?.response?.status;
      if (status === 404) return;
      this.logger.error(
        `No se pudo borrar el archivo anterior de la entrega ${e.id} en Drive: ${(err as Error).message}`,
      );
      throw new ServiceUnavailableException(
        'No se pudo borrar el archivo anterior de Google Drive, así que la entrega no se registró. Intenta de nuevo, o elige conservar ambos.',
      );
    }
  }

  async aprobar(id: number, actor: Actor, datos: AprobarEntregaDto = {}) {
    const e = await this.cargarEntrega(id, actor.companyId);
    this.assertPuedeGestionar(e, actor);
    if (e.estado !== 'ENTREGADO') {
      throw new BadRequestException(
        'Solo se puede aprobar un documento que ya fue entregado.',
      );
    }
    // Un pedido ligado a un documento («Renovar»): lo entregado pasa a ser la versión vigente. Se comprueba ANTES de aprobar
    // (hace falta la fecha de vencimiento nueva) para no dejar el pedido aprobado y el documento sin actualizar.
    const plan = await this.documentos.planDeAprobacion(actor.companyId, id, datos);
    const revisor = await this.marcarRevision(id, actor, {
      estado: 'APROBADO',
      motivoRechazo: null,
    });
    let falloDocumento = false;
    if (plan) {
      try {
        await this.documentos.aplicarAprobacion(plan, revisor);
      } catch (err) {
        falloDocumento = true;
        this.logger.error(`Se aprobó el pedido ${id} pero no se pudo actualizar el documento ${plan.documentoId}: ${(err as Error).message}`);
      }
    }
    await this.avisar(
      e.responsables.map((r) => r.userId),
      actor.companyId,
      {
        titulo: 'Documento aprobado',
        mensaje: `"${e.nombre}" para ${textoPara(e.solicitud)} fue aprobado${revisor ? ` por ${revisor}` : ''}.`,
        link: this.linkResponsable(),
        correo: false,
      },
    );
    if (falloDocumento) {
      throw new ServiceUnavailableException('Se aprobó el pedido, pero no se pudo actualizar el documento. Actualízalo desde la pestaña «Documentos».');
    }
    return this.respuestaDeRevision(e, actor);
  }

  async rechazar(id: number, dto: RechazarEntregaDto, actor: Actor) {
    const e = await this.cargarEntrega(id, actor.companyId);
    this.assertPuedeGestionar(e, actor);
    if (e.estado === 'APROBADO') throw new BadRequestException('Este documento ya está aprobado: no se puede devolver.');
    if (e.estado !== 'ENTREGADO') {
      throw new BadRequestException(
        'Solo se puede rechazar un documento que ya fue entregado.',
      );
    }
    const motivo = dto.motivo.trim();
    if (motivo.length < MIN_MOTIVO_RECHAZO) {
      throw new BadRequestException(`El motivo del rechazo debe tener al menos ${MIN_MOTIVO_RECHAZO} caracteres.`);
    }
    await this.marcarRevision(id, actor, {
      estado: 'RECHAZADO',
      motivoRechazo: motivo,
    });
    await this.avisar(
      e.responsables.map((r) => r.userId),
      actor.companyId,
      {
        titulo: 'Documento rechazado',
        mensaje: `"${e.nombre}" para ${textoPara(e.solicitud)} fue rechazado. Motivo: ${motivo.replace(/[.\s]+$/, '')}. Entrégalo de nuevo antes del ${formatoFecha(e.fechaLimite)}.`,
        link: this.linkResponsable(),
        correo: true,
      },
    );
    return this.respuestaDeRevision(e, actor);
  }

  /** Tras revisar: el personal de CP recibe la solicitud actualizada; quien pidió desde otra área, solo la confirmación. */
  private async respuestaDeRevision(
    e: Awaited<ReturnType<EntregasService['cargarEntrega']>>,
    actor: Actor,
  ) {
    return e.solicitud.areaPide ? { ok: true } : this.obtenerSolicitud(e.solicitud.id, actor);
  }

  // ------------------------------------------- historial, vista previa, bandejas

  /** Línea de tiempo del documento. La ve el personal de CP y los responsables de ese documento. */
  async historial(id: number, actor: Actor) {
    const e = await this.cargarEntrega(id, actor.companyId);
    this.assertPuedeVer(e, actor);
    const filas = await this.prisma.cPEntregaHistorial.findMany({
      where: { entregaId: id },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return filas.map((h) => ({
      id: h.id,
      accion: h.accion,
      motivo: h.motivo,
      origen: h.origen,
      usuarioNombre: h.usuarioNombre,
      createdAt: h.createdAt,
    }));
  }

  /**
   * El archivo entregado, listo para mostrarlo en pantalla. Pasa por el
   * servidor porque los archivos subidos son de la cuenta de servicio de Drive
   * y el visor de Drive pediría iniciar sesión. Solo sirve archivos que el
   * sistema mismo subió (`origen = ARCHIVO`) y que de verdad están en la
   * carpeta del mes de esa entidad: el enlace lo manda el navegador, así que
   * sin esa comprobación este endpoint leería cualquier archivo de Drive.
   */
  async obtenerArchivo(
    id: number,
    actor: Actor,
    paraVistaPrevia = false,
    forzarPdf = false,
  ): Promise<{ buffer: Buffer; mimeType: string; nombre: string }> {
    // Tiempo de cada paso, en una sola línea de registro: "Preparando vista previa..."
    // tarda según el paso (Drive, descarga o LibreOffice) y así se ve cuál es.
    const inicio = Date.now();
    let marca = inicio;
    const tiempos: string[] = [];
    const lap = (paso: string) => {
      const ahora = Date.now();
      tiempos.push(`${paso} ${ahora - marca} ms`);
      marca = ahora;
    };
    const terminar = <T>(resultado: T): T => {
      if (paraVistaPrevia) {
        this.logger.log(
          `Vista previa de la entrega ${id}: ${tiempos.join(' · ')} · total ${Date.now() - inicio} ms`,
        );
      }
      return resultado;
    };

    const e = await this.cargarEntrega(id, actor.companyId);
    this.assertPuedeVer(e, actor);
    const noDisponible = new NotFoundException(
      'Este documento no tiene un archivo que se pueda mostrar aquí. Usa "Abrir enlace".',
    );
    const fileId =
      e.origen === 'ARCHIVO' && e.url ? extraerIdArchivoDrive(e.url) : null;
    if (!fileId) throw noDisponible;

    try {
      const baseId = await this.carpetaBaseExistente(e.solicitud, actor.companyId);
      if (!baseId) throw noDisponible;
      lap('base de datos');
      const periodo = `${e.solicitud.anio}-${String(e.solicitud.mes).padStart(2, '0')}`;
      // Las dos comprobaciones a Drive no dependen una de otra: van a la vez.
      const [mes, meta] = await Promise.all([
        this.carpetaDelMes(baseId, periodo),
        this.driveService.getFileMetadata(fileId),
      ]);
      lap('Drive (carpeta y datos del archivo)');
      if (!mes || meta.trashed || !meta.parents.includes(mes.id)) throw noDisponible;
      if (meta.size !== null && meta.size > TAMANO_MAXIMO_ARCHIVO) {
        throw new BadRequestException('El archivo es demasiado grande para mostrarlo aquí.');
      }
      const nombre = meta.name || `documento-${id}`;
      const ext = extensionOffice(nombre);
      const comoCuadricula = paraVistaPrevia && ext === '.xlsx' && !forzarPdf;

      // Si el PDF de este archivo ya se convirtió antes, no hace falta ni descargarlo.
      if (paraVistaPrevia && ext && !comoCuadricula) {
        const guardado = this.pdfsConvertidos.get(fileId);
        if (guardado) {
          lap('PDF en memoria');
          return terminar({
            buffer: guardado,
            mimeType: 'application/pdf',
            nombre: nombre.slice(0, -ext.length) + '.pdf',
          });
        }
      }

      const buffer = await this.driveService.downloadFileBuffer(fileId);
      lap('descarga de Drive');
      // Un .xlsx se muestra como cuadrícula de hojas (como la vista de Drive), no
      // como PDF: al imprimirlo, una hoja ancha se parte en páginas. Si no se puede
      // leer (dañado, con contraseña) o se pide el PDF, sigue la conversión de siempre.
      if (comoCuadricula) {
        const libro = await this.leerLibroParaVista(buffer, id);
        if (libro) {
          lap('lectura de hojas');
          return terminar({
            buffer: Buffer.from(JSON.stringify(libro), 'utf-8'),
            mimeType: 'application/json',
            nombre,
          });
        }
      }
      if (paraVistaPrevia && ext) {
        const pdf = await this.convertirParaVistaPrevia(buffer, ext, id, fileId);
        lap('conversión a PDF');
        return terminar({
          buffer: pdf,
          mimeType: 'application/pdf',
          nombre: nombre.slice(0, -ext.length) + '.pdf',
        });
      }
      return terminar({
        buffer,
        mimeType: meta.mimeType || 'application/octet-stream',
        nombre,
      });
    } catch (err) {
      if (err instanceof HttpException) throw err;
      this.logger.error(
        `No se pudo leer el archivo de la entrega ${id} desde Drive: ${(err as Error).message}`,
      );
      throw new ServiceUnavailableException(
        'No se pudo abrir el archivo desde Google Drive. Intenta de nuevo.',
      );
    }
  }

  // Carpeta del mes de una entidad: su id no cambia, pero buscarla es una consulta a
  // Drive en cada vista previa. Se recuerda 5 minutos (solo si existe; en memoria,
  // se pierde al reciclarse la instancia). Solo la vista previa la usa: el borrado
  // de archivos sigue buscándola de nuevo.
  private readonly carpetasDelMes = new Map<string, { id: string; hasta: number }>();
  private static readonly CACHE_CARPETA_MS = 5 * 60 * 1000;

  private async carpetaDelMes(entidadFolderId: string, periodo: string) {
    const clave = `${entidadFolderId}|${periodo}`;
    const guardada = this.carpetasDelMes.get(clave);
    if (guardada && guardada.hasta > Date.now()) return { id: guardada.id };
    const mes = await this.driveService.findChildFolderByName(entidadFolderId, periodo);
    if (mes) {
      this.carpetasDelMes.set(clave, {
        id: mes.id,
        hasta: Date.now() + EntregasService.CACHE_CARPETA_MS,
      });
    }
    return mes;
  }

  /** El libro de Excel como datos para dibujarlo, o null si no se puede leer (entonces se usa el PDF). */
  private async leerLibroParaVista(buffer: Buffer, entregaId: number): Promise<LibroVista | null> {
    try {
      return await leerLibroExcel(buffer);
    } catch (err) {
      this.logger.warn(
        `No se pudo leer como cuadrícula el Excel de la entrega ${entregaId}; se muestra como PDF: ${(err as Error).message}`,
      );
      return null;
    }
  }

  // PDFs ya convertidos de esta instancia, para que ir y volver entre documentos
  // con "Anterior/Siguiente" no vuelva a esperar a LibreOffice (varios segundos).
  // En memoria y acotado: se pierde al reciclarse la instancia, y no escribe nada
  // en Drive. La clave es el id del archivo de Drive (re-entregar sube otro archivo).
  private readonly pdfsConvertidos = new Map<string, Buffer>();
  private static readonly CACHE_PDF_MAX_BYTES = 40 * 1024 * 1024;

  private recordarPdf(clave: string, pdf: Buffer) {
    if (pdf.length > EntregasService.CACHE_PDF_MAX_BYTES) return;
    this.pdfsConvertidos.set(clave, pdf);
    let total = 0;
    for (const p of this.pdfsConvertidos.values()) total += p.length;
    // Se descartan los más antiguos (orden de inserción del Map) hasta entrar en el tope.
    for (const k of this.pdfsConvertidos.keys()) {
      if (total <= EntregasService.CACHE_PDF_MAX_BYTES) break;
      total -= this.pdfsConvertidos.get(k)?.length ?? 0;
      this.pdfsConvertidos.delete(k);
    }
  }

  /** Word/Excel → PDF solo para mostrarlo; la descarga sigue entregando el original. */
  private async convertirParaVistaPrevia(
    buffer: Buffer,
    extension: string,
    entregaId: number,
    fileId: string,
  ): Promise<Buffer> {
    const guardado = this.pdfsConvertidos.get(fileId);
    if (guardado) return guardado;
    try {
      const pdf = await convertirOfficeAPdf(buffer, extension);
      this.recordarPdf(fileId, pdf);
      return pdf;
    } catch (err) {
      this.logger.error(
        `No se pudo convertir a PDF el archivo de la entrega ${entregaId}: ${(err as Error).message}`,
      );
      throw new ServiceUnavailableException(
        'No se pudo preparar la vista previa de este archivo. Puedes descargarlo para verlo.',
      );
    }
  }

  /** Bandeja de quien entrega: sus documentos pendientes o rechazados, de todas las entidades. */
  /**
   * «Para mí» → «Entregados (esperando revisión)» (ronda 12): lo que la persona ya entregó (o entregó alguien más del mismo
   * documento), para que vea si está por revisar o ya aprobado. Lo aprobado sale solo 60 días.
   */
  async misEntregados(actor: Actor) {
    return this.misDocumentos(actor, 'ENTREGADOS');
  }

  async misDocumentos(actor: Actor, vista: 'PENDIENTES' | 'ENTREGADOS' = 'PENDIENTES') {
    const hoy = hoyEcuador();
    const hace60 = new Date(Date.now() - 60 * 86_400_000);
    const filas = await this.prisma.cPEntregaDocumento.findMany({
      where: {
        ...(vista === 'ENTREGADOS'
          ? { OR: [{ estado: 'ENTREGADO' }, { estado: 'APROBADO', revisadoAt: { gte: hace60 } }] }
          : { estado: { in: ['PENDIENTE', 'RECHAZADO'] } }),
        solicitud: { companyId: actor.companyId, estado: 'ENVIADA' },
        responsables: { some: { userId: actor.userId } },
      },
      include: {
        solicitud: {
          select: {
            id: true,
            createdBy: true,
            anio: true,
            mes: true,
            entidadId: true,
            entidadNombre: true,
            areaPide: true,
            entidad: { select: { id: true, nombre: true } },
          },
        },
      },
    });
    const cortes = await this.cortesPorEntidad(actor.companyId, idsDeEntidades(filas.map((f) => f.solicitud.entidadId)));
    const quienPidio = await this.quienPidio(filas);
    const extras = await this.extrasDeEntregas(filas.map((f) => f.id));
    const orden = (f: (typeof filas)[number]) =>
      f.estado === 'RECHAZADO' ? 0 : estaVencida(f.estado, f.fechaLimite, hoy) ? 1 : 2;
    const cuando = (f: (typeof filas)[number]) => (f.revisadoAt ?? f.entregadoAt ?? f.createdAt).getTime();
    return filas
      .sort(
        (a, b) =>
          vista === 'ENTREGADOS'
            ? cuando(b) - cuando(a) || b.id - a.id
            : orden(a) - orden(b) ||
              a.fechaLimite.getTime() - b.fechaLimite.getTime() ||
              a.id - b.id,
      )
      .map((f) => ({
        id: f.id,
        nombre: f.nombre,
        descripcion: f.descripcion,
        estado: f.estado,
        fechaLimite: f.fechaLimite.toISOString().slice(0, 10),
        vencida: estaVencida(f.estado, f.fechaLimite, hoy),
        motivoRechazo: f.motivoRechazo,
        // Para que "Entregar de nuevo" sepa si hay un archivo anterior en Drive
        // y pregunte si se reemplaza o se conservan ambos.
        origen: f.origen,
        url: f.url,
        ...extras.get(f.id),
        entregadoPorNombre: f.entregadoPorNombre,
        entregadoAt: f.entregadoAt,
        revisadoPorNombre: f.revisadoPorNombre,
        revisadoAt: f.revisadoAt,
        pedidoAt: f.createdAt,
        areaPide: f.solicitud.areaPide,
        pedidoPorNombre: quienPidio(f),
        solicitudId: f.solicitud.id,
        anio: f.solicitud.anio,
        mes: f.solicitud.mes,
        periodoCiclo: this.textoCiclo(f.solicitud.anio, f.solicitud.mes, f.solicitud.entidadId === null ? null : cortes.get(f.solicitud.entidadId)),
        entidadId: f.solicitud.entidadId,
        entidadNombre: nombreDeSolicitud(f.solicitud),
        sinRegistrar: f.solicitud.entidadId === null,
        tipoPedido: tipoDeSolicitud(f.solicitud),
      }));
  }

  /**
   * Quién pidió cada documento. Los pedidos hechos antes de que se guardara ese dato (`pedidoPorNombre` vacío) salen
   * con quien creó la solicitud, que en Contratación Pública es quien los pidió. Una sola consulta para toda la lista.
   */
  private async quienPidio(
    filas: { pedidoPorId: number | null; pedidoPorNombre: string | null; solicitud: { createdBy: number } }[],
  ): Promise<(f: { pedidoPorId: number | null; pedidoPorNombre: string | null; solicitud: { createdBy: number } }) => string | null> {
    const idDe = (f: { pedidoPorId: number | null; solicitud: { createdBy: number } }) => f.pedidoPorId ?? f.solicitud.createdBy;
    const faltan = [...new Set(filas.filter((f) => !f.pedidoPorNombre?.trim()).map(idDe))];
    const nombres = new Map<number, string>();
    if (faltan.length > 0) {
      const usuarios = await this.prisma.user.findMany({
        where: { id: { in: faltan } },
        select: { id: true, fullName: true },
      });
      for (const u of usuarios) nombres.set(u.id, u.fullName);
    }
    return (f) => f.pedidoPorNombre?.trim() || nombres.get(idDe(f)) || null;
  }

  /**
   * Vista de Contratación Pública de TODOS los pedidos en curso (sin aprobar): pendientes, entregados, rechazados,
   * atrasados y borradores sin enviar, de cualquier entidad, proceso o general, con quién debe entregar cada uno.
   */
  async listarPedidos(actor: Actor) {
    return this.filasDePedidos(actor, {
      estado: { in: ['PENDIENTE', 'ENTREGADO', 'RECHAZADO'] },
      OR: [
        { solicitud: { companyId: actor.companyId, estado: 'ENVIADA', areaPide: null } },
        // Borradores sin enviar: los ve todo el personal de CP (igual que en la ficha de la entidad, 2026-12-24). Antes solo
        // quien los creó, y a los demás «no les aparecía» lo que se había pedido.
        { solicitud: { companyId: actor.companyId, estado: 'BORRADOR', areaPide: null } },
      ],
    });
  }

  /**
   * Lo atrasado de todos los pedidos enviados de CP en el periodo, para que la cifra del Dashboard tenga su lista. Misma
   * regla que el tablero (`cajaDeEntrega`, cuenta también lo que se entregó tarde) y mismos pedidos (sin entidades
   * archivadas; `tipo` filtra las entidades, no lo general).
   */
  async listarAtrasados(actor: Actor, q: { desde: string; hasta: string; tipo?: 'PUBLICA' | 'PRIVADA' }) {
    const hoy = hoyEcuador().toISOString().slice(0, 10);
    const filas = await this.filasDePedidos(actor, {
      fechaLimite: { gte: new Date(`${q.desde}T00:00:00Z`), lte: new Date(`${q.hasta}T00:00:00Z`) },
      solicitud: {
        companyId: actor.companyId,
        estado: 'ENVIADA',
        areaPide: null,
        OR: [{ entidadId: null }, { entidad: { archivada: false, ...(q.tipo ? { tipo: q.tipo } : {}) } }],
      },
    });
    return filas.flatMap((f) => {
      const entregadoDia = f.entregadoAt ? hoyEcuador(f.entregadoAt).toISOString().slice(0, 10) : null;
      if (cajaDeEntrega({ entidadId: f.entidadId, estado: f.estado, fechaLimite: f.fechaLimite, entregadoDia }, hoy) !== 'atrasadas') return [];
      return [{ ...f, llegoTarde: f.estado === 'ENTREGADO' || f.estado === 'APROBADO' }];
    });
  }

  /**
   * Los documentos que pedí (de cualquier área): lo pendiente, lo entregado por revisar, lo rechazado y lo aprobado,
   * para aprobarlos o rechazarlos y recordar a quien debe entregarlos.
   */
  async listarPedidosMios(actor: Actor) {
    // Los pedidos viejos no guardaron quién pidió cada documento (`pedidoPorId` vacío): son de quien creó la solicitud.
    const mio = {
      OR: [
        { pedidoPorId: actor.userId },
        { pedidoPorId: null, solicitud: { createdBy: actor.userId } },
      ],
    };
    return this.filasDePedidos(actor, {
      AND: [
        mio,
        {
          OR: [
            { solicitud: { companyId: actor.companyId, estado: 'ENVIADA' } },
            { solicitud: { companyId: actor.companyId, estado: 'BORRADOR' } },
          ],
        },
      ],
    });
  }

  private async filasDePedidos(actor: Actor, where: Prisma.CPEntregaDocumentoWhereInput) {
    const hoy = hoyEcuador();
    const filas = await this.prisma.cPEntregaDocumento.findMany({
      where,
      include: {
        responsables: { include: { user: { select: { id: true, fullName: true } } } },
        solicitud: {
          select: {
            id: true,
            createdBy: true,
            estado: true,
            anio: true,
            mes: true,
            entidadId: true,
            entidadNombre: true,
            areaPide: true,
            entidad: { select: { id: true, nombre: true } },
          },
        },
      },
    });
    const cortes = await this.cortesPorEntidad(actor.companyId, idsDeEntidades(filas.map((f) => f.solicitud.entidadId)));
    const quienPidio = await this.quienPidio(filas);
    const extras = await this.extrasDeEntregas(filas.map((f) => f.id));
    const orden = (f: (typeof filas)[number]) =>
      f.solicitud.estado === 'BORRADOR' ? -1 : f.estado === 'RECHAZADO' ? 0 : estaVencida(f.estado, f.fechaLimite, hoy) ? 1 : f.estado === 'ENTREGADO' ? 2 : f.estado === 'PENDIENTE' ? 3 : 4;
    return filas
      .sort((a, b) => orden(a) - orden(b) || a.fechaLimite.getTime() - b.fechaLimite.getTime() || a.id - b.id)
      .map((f) => ({
        id: f.id,
        nombre: f.nombre,
        descripcion: f.descripcion,
        estado: f.estado,
        fechaLimite: f.fechaLimite.toISOString().slice(0, 10),
        vencida: estaVencida(f.estado, f.fechaLimite, hoy),
        motivoRechazo: f.motivoRechazo,
        origen: f.origen,
        url: f.url,
        ...extras.get(f.id),
        entregadoPorNombre: f.entregadoPorNombre,
        entregadoAt: f.entregadoAt,
        revisadoPorNombre: f.revisadoPorNombre,
        revisadoAt: f.revisadoAt,
        pedidoAt: f.createdAt,
        responsablesNombres: f.responsables.map((r) => r.user.fullName),
        areaPide: f.solicitud.areaPide,
        pedidoPorNombre: quienPidio(f),
        // Un borrador no se revisa: primero hay que enviarlo.
        borrador: f.solicitud.estado === 'BORRADOR',
        puedeEliminar: puedeGestionarPedido({ pedidoPorId: f.pedidoPorId ?? f.solicitud.createdBy, solicitud: f.solicitud }, actor),
        puedeRevisar:
          f.solicitud.estado === 'ENVIADA' &&
          puedeGestionarPedido({ pedidoPorId: f.pedidoPorId ?? f.solicitud.createdBy, solicitud: f.solicitud }, actor),
        solicitudId: f.solicitud.id,
        anio: f.solicitud.anio,
        mes: f.solicitud.mes,
        periodoCiclo: this.textoCiclo(f.solicitud.anio, f.solicitud.mes, f.solicitud.entidadId === null ? null : cortes.get(f.solicitud.entidadId)),
        entidadId: f.solicitud.entidadId,
        entidadNombre: nombreDeSolicitud(f.solicitud),
        sinRegistrar: f.solicitud.entidadId === null,
        tipoPedido: tipoDeSolicitud(f.solicitud),
      }));
  }

  /** Ficha de la entidad (bloque «Documentos de esta entidad»): todo lo pedido para ella, de cualquier mes y estado. */
  async pedidosDeEntidad(entidadId: number, actor: Actor) {
    await this.getEntidad(entidadId, actor.companyId);
    return this.filasDePedidos(actor, { solicitud: { companyId: actor.companyId, entidadId } });
  }

  /** Bandeja de Contratación Pública: lo entregado y sin revisar, de todas las entidades (lo más antiguo primero). */
  async porRevisar(actor: Actor) {
    const hoy = hoyEcuador();
    const filas = await this.prisma.cPEntregaDocumento.findMany({
      where: {
        estado: 'ENTREGADO',
        solicitud: { companyId: actor.companyId, estado: 'ENVIADA', areaPide: null },
      },
      orderBy: [{ entregadoAt: 'asc' }, { id: 'asc' }],
      include: {
        department: { select: { name: true } },
        solicitud: {
          select: {
            id: true,
            createdBy: true,
            anio: true,
            mes: true,
            entidadId: true,
            entidadNombre: true,
            entidad: { select: { id: true, nombre: true } },
          },
        },
      },
    });
    const cortes = await this.cortesPorEntidad(actor.companyId, idsDeEntidades(filas.map((f) => f.solicitud.entidadId)));
    const quienPidio = await this.quienPidio(filas);
    const extras = await this.extrasDeEntregas(filas.map((f) => f.id));
    return filas.map((f) => ({
      id: f.id,
      nombre: f.nombre,
      descripcion: f.descripcion,
      ...extras.get(f.id),
      pedidoPorNombre: quienPidio(f),
      departmentName: f.department?.name ?? null,
      estado: f.estado,
      fechaLimite: f.fechaLimite.toISOString().slice(0, 10),
      vencida: estaVencida(f.estado, f.fechaLimite, hoy),
      origen: f.origen,
      url: f.url,
      motivoRechazo: f.motivoRechazo,
      entregadoPorNombre: f.entregadoPorNombre,
      entregadoAt: f.entregadoAt,
      revisadoPorNombre: f.revisadoPorNombre,
      revisadoAt: f.revisadoAt,
      solicitudId: f.solicitud.id,
      anio: f.solicitud.anio,
      mes: f.solicitud.mes,
      periodoCiclo: this.textoCiclo(f.solicitud.anio, f.solicitud.mes, f.solicitud.entidadId === null ? null : cortes.get(f.solicitud.entidadId)),
      entidadId: f.solicitud.entidadId,
      entidadNombre: nombreDeSolicitud(f.solicitud),
      sinRegistrar: f.solicitud.entidadId === null,
      tipoPedido: tipoDeSolicitud(f.solicitud),
    }));
  }

  // ------------------------------------------------- unión con «Documentos»

  /** Guarda de qué tipo es lo pedido y, en una renovación, a qué documento se refiere (columnas aditivas, sin modelo Prisma). */
  private async anotarTipo(entregaId: number, tipoId: number | null, documentoId: number | null) {
    if (tipoId === null && documentoId === null) return;
    await this.prisma.$executeRaw`UPDATE "CPEntregaDocumento" SET "tipoId" = ${tipoId}::int, "documentoId" = ${documentoId}::int WHERE "id" = ${entregaId}`;
  }

  /**
   * Lo que cada documento pedido sabe de «Documentos»: su tipo (y si exige archivo), el documento que renueva y la nota de entrega.
   * Si la tabla de tipos no está disponible, los pedidos siguen funcionando sin estos datos.
   */
  private async extrasDeEntregas(ids: number[]) {
    const out = new Map<
      number,
      {
        tipoId: number | null; tipoNombre: string | null; tipoExigeArchivo: boolean; tipoVence: boolean; documentoId: number | null; renovacion: boolean; notaEntrega: string | null;
        alcance: string | null; provincia: string | null; armaSerie: string | null; repiteCadaMeses: number | null; recordadoAt: Date | null;
        /** El documento ligado aún no tiene ninguna versión: es la primera vez que se pide (no una renovación). */
        primeraVez: boolean;
      }
    >();
    if (ids.length === 0) return out;
    try {
      const filas = await this.prisma.$queryRaw<
        {
          id: number; tipoId: number | null; tipoNombre: string | null; exigeArchivo: boolean | null; tipoVence: boolean | null; documentoId: number | null; versionId: number | null; notaEntrega: string | null;
          alcance: string | null; provincia: string | null; armaSerie: string | null; cadaMeses: number | null; recordadoAt: Date | null; primeraVez: boolean;
        }[]
      >`
        SELECT e."id", e."tipoId", t."nombre" AS "tipoNombre", t."exigeArchivo", t."vence" AS "tipoVence", e."documentoId", e."versionId", e."notaEntrega",
               e."alcance", e."provincia", e."armaSerie", r."cadaMeses", e."recordadoAt",
               (e."documentoId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "DocVersion" v WHERE v."documentoId" = e."documentoId")) AS "primeraVez"
        FROM "CPEntregaDocumento" e LEFT JOIN "DocTipo" t ON t."id" = e."tipoId"
        LEFT JOIN "CPPedidoRegla" r ON r."id" = e."reglaId" AND r."activa"
        WHERE e."id" = ANY(${ids}::int[])`;
      for (const f of filas) {
        out.set(f.id, {
          tipoId: f.tipoId,
          tipoNombre: f.tipoNombre,
          tipoExigeArchivo: !!f.exigeArchivo,
          tipoVence: !!f.tipoVence,
          documentoId: f.documentoId,
          renovacion: f.documentoId !== null && f.versionId === null,
          notaEntrega: f.notaEntrega,
          alcance: f.alcance,
          provincia: f.provincia,
          armaSerie: f.armaSerie,
          repiteCadaMeses: f.cadaMeses,
          recordadoAt: f.recordadoAt,
          primeraVez: !!f.primeraVez,
        });
      }
    } catch (err) {
      this.logger.warn(`No se pudieron leer los datos de tipo de los pedidos: ${(err as Error).message}`);
    }
    return out;
  }

  /**
   * «Usar el vigente»: lo que se entrega es la versión vigente de un documento de la empresa. Archivo → se copia a la carpeta
   * del mes del pedido si todavía no está ahí (así la vista previa y el borrado de archivos funcionan igual que con un archivo
   * subido); enlace → el mismo enlace; nota → la misma nota. Sin credenciales de Drive, falla con un mensaje corto.
   */
  private async resolverVigente(
    e: { solicitud: { entidadId: number | null; areaPide?: string | null; anio: number; mes: number; entidadNombre: string | null; entidad?: { nombre: string } | null }; nombre: string },
    versionId: number,
    companyId: number,
  ): Promise<{ origen: 'ARCHIVO' | 'ENLACE' | 'NOTA'; url: string | null; nota: string | null }> {
    const v = await this.documentos.versionDeEmpresa(companyId, versionId);
    if (v.driveFileId) {
      try {
        const baseFolder = await this.carpetaBaseParaSubir(e.solicitud, companyId);
        const mesFolder = await this.asegurarSubcarpeta(baseFolder, `${e.solicitud.anio}-${String(e.solicitud.mes).padStart(2, '0')}`);
        const meta = await this.driveService.getFileMetadata(v.driveFileId);
        if (!meta.trashed && meta.parents.includes(mesFolder)) {
          return { origen: 'ARCHIVO', url: `https://drive.google.com/file/d/${v.driveFileId}/view`, nota: null };
        }
        const bytes = await this.documentos.bytesDeDrive(v.driveFileId);
        const { url } = await this.driveService.uploadFile(
          mesFolder,
          bytes,
          `${nombreCarpeta(e.nombre)} - ${v.archivoNombre ?? 'documento'}`,
          v.archivoMime ?? 'application/octet-stream',
        );
        return { origen: 'ARCHIVO', url, nota: null };
      } catch (err) {
        if (esDriveSinCredenciales(err)) throw new ServiceUnavailableException(MENSAJE_SIN_DRIVE);
        if (err instanceof HttpException) throw err;
        this.logger.error(`No se pudo copiar el documento vigente ${versionId} a la carpeta del mes: ${(err as Error).message}`);
        throw new ServiceUnavailableException('No se pudo copiar el archivo en Google Drive. Intenta de nuevo.');
      }
    }
    if (v.enlace) return { origen: 'ENLACE', url: v.enlace, nota: null };
    return { origen: 'NOTA', url: null, nota: v.nota ?? 'Documento vigente de la empresa.' };
  }

  /**
   * «Adjuntar el vigente» al pedir: el pedido nace ya entregado con el documento vigente de la empresa (queda por aprobar
   * por quien lo pidió, que es quien lo adjuntó). Si algo falla el pedido queda pendiente y se avisa del motivo.
   */
  private async entregarConVigente(
    entregaId: number,
    e: { solicitud: { entidadId: number | null; areaPide?: string | null; anio: number; mes: number; entidadNombre: string | null; entidad?: { nombre: string } | null }; nombre: string },
    versionId: number,
    actor: Actor,
  ) {
    const r = await this.resolverVigente(e, versionId, actor.companyId);
    const persona = await this.nombreDe(actor);
    await this.prisma.$transaction([
      this.prisma.cPEntregaDocumento.update({
        where: { id: entregaId },
        data: {
          estado: 'ENTREGADO',
          origen: r.origen,
          url: r.url,
          entregadoPorId: actor.userId,
          entregadoPorNombre: persona,
          entregadoAt: new Date(),
        },
      }),
      this.prisma.cPEntregaHistorial.create({
        data: { entregaId, accion: 'ENTREGADO', origen: r.origen, usuarioId: actor.userId, usuarioNombre: persona },
      }),
    ]);
    await this.prisma.$executeRaw`UPDATE "CPEntregaDocumento" SET "notaEntrega" = ${r.nota}::text, "versionId" = ${versionId}::int WHERE "id" = ${entregaId}`;
  }

  // ------------------------------------------------------------------ carpeta

  async obtenerCarpeta(companyId: number) {
    const config = await this.driveService.getConfig(
      companyId,
      DRIVE_FOLDER_TYPE_ENTREGAS,
    );
    if (!config) return null;
    return {
      driveFolderId: config.driveFolderId,
      driveFolderName: config.driveFolderName,
      driveFolderLink: config.driveFolderLink,
    };
  }

  async guardarCarpeta(companyId: number, driveFolderId: string) {
    const guardada = await this.driveService.saveConfig(
      companyId,
      driveFolderId,
      DRIVE_FOLDER_TYPE_ENTREGAS,
    );
    return {
      driveFolderId: guardada.driveFolderId,
      driveFolderName: guardada.driveFolderName,
      driveFolderLink: guardada.driveFolderLink,
    };
  }

  // ------------------------------------------------------------------- ayudas

  /** Avisa dentro del sistema y, si se pide, también por correo. Nunca interrumpe la acción principal. */
  async avisar(
    userIds: number[],
    companyId: number,
    aviso: { titulo: string; mensaje: string; link: string; correo: boolean },
  ) {
    const ids = [...new Set(userIds)];
    if (ids.length === 0) return;
    for (const userId of ids) {
      try {
        await this.notifications.create({
          userId,
          companyId,
          title: aviso.titulo,
          message: aviso.mensaje,
          link: aviso.link,
        });
      } catch (err) {
        this.logger.warn(
          `No se pudo crear la notificación para el usuario ${userId}: ${(err as Error).message}`,
        );
      }
    }
    if (aviso.correo)
      await this.enviarCorreos(
        ids,
        companyId,
        aviso.titulo,
        aviso.mensaje,
        aviso.link,
      );
  }

  private async enviarCorreos(
    userIds: number[],
    companyId: number,
    asunto: string,
    mensaje: string,
    link: string,
  ) {
    try {
      // Correo solo a quien lo pidió en su Perfil (por defecto, solo la notificación en la app).
      const quieren = await personasConCorreo(
        this.prisma,
        userIds,
        AVISOS_CLAVES.CONTRATACION_PUBLICA,
      );
      if (quieren.size === 0) return;
      const candidatos = await this.prisma.user.findMany({
        where: { id: { in: [...quieren] }, companyId, isActive: true },
        select: { email: true, fullName: true },
      });
      // Fuera de producción el correo solo sale a las cuentas de prueba (CORREO_PRUEBA_PERMITIDOS).
      const { enviar, omitidos } = filtrarCorreosPorEntorno(candidatos.map((u) => u.email), {
        produccion: process.env.NODE_ENV === 'production',
        permitidos: correosPruebaPermitidos(process.env.CORREO_PRUEBA_PERMITIDOS),
      });
      if (omitidos.length > 0) this.logger.log(`Fuera de producción: ${omitidos.length} correo(s) omitido(s) por no ser cuentas de prueba.`);
      const permitidos = new Set(enviar);
      const usuarios = candidatos.filter((u) => permitidos.has(u.email));
      const base = urlFrontend();
      for (const u of usuarios) {
        try {
          await this.mail.sendMail({
            to: u.email,
            subject: `${asunto} — Contratación Pública`,
            bodyText: `Hola ${u.fullName},\n\n${mensaje}\n\nPuedes verlo aquí: ${base}${link}\n\nEste es un aviso automático del sistema de Gemeseg.`,
            fromName: NOMBRE_REMITENTE_CP,
            companyId,
            modulo: 'CONTRATACION_PUBLICA',
          });
        } catch (err) {
          this.logger.warn(
            `No se pudo enviar el correo a ${u.email}: ${(err as Error).message}`,
          );
        }
      }
    } catch (err) {
      this.logger.warn(
        `No se pudieron enviar los correos: ${(err as Error).message}`,
      );
    }
  }

  /** Personal de CP con permiso de escribir; si no se puede consultar, no se avisa a nadie más (no se interrumpe la entrega). */
  private async equipoQueRevisa(companyId: number): Promise<number[]> {
    try {
      return await this.permissions.getCompanyUserIdsWithWriteAccess(
        companyId,
        'CONTRATACION_PUBLICA',
      );
    } catch (err) {
      this.logger.warn(
        `No se pudo consultar al equipo de Contratación Pública: ${(err as Error).message}`,
      );
      return [];
    }
  }

  /** Aviso para quien debe revisar: la entidad (o, en un pedido general o de proceso, la lista de pedidos de CP). */
  private link(entidadId: number | null, solicitudId: number): string {
    return enlaceDeSolicitud(entidadId, solicitudId);
  }

  /** Aviso para quien debe entregar: su página «Mis documentos por entregar», que no pide permiso de CP. */
  private linkResponsable(): string {
    return RUTA_MIS_DOCUMENTOS;
  }

  /** Aprobar, rechazar y recordar: quien pidió el documento o, si es de Contratación Pública, su personal. */
  private assertPuedeGestionar(e: Awaited<ReturnType<EntregasService['cargarEntrega']>>, actor: Actor) {
    if (!puedeGestionarPedido(e, actor)) throw new ForbiddenException('No pediste este documento.');
  }

  /** Armar o editar la solicitud: solo pedidos de Contratación Pública. */
  private assertEsDeCP(e: Awaited<ReturnType<EntregasService['cargarEntrega']>>) {
    if (e.solicitud.areaPide) throw new NotFoundException('Documento no encontrado');
  }

  private async nombreDe(actor: Actor): Promise<string | null> {
    const p = await this.prisma.user.findUnique({ where: { id: actor.userId }, select: { fullName: true } });
    return p?.fullName ?? null;
  }

  /** Ver el historial o el archivo: quien lo pidió, el personal de CP (en pedidos de CP) o quien es responsable. */
  private assertPuedeVer(
    e: Awaited<ReturnType<EntregasService['cargarEntrega']>>,
    actor: Actor,
  ) {
    const esResponsable = e.responsables.some((r) => r.userId === actor.userId);
    if (!esResponsable && !puedeGestionarPedido(e, actor)) {
      throw new ForbiddenException('Este documento no te fue asignado.');
    }
  }

  private assertPuedeEntregar(
    e: Awaited<ReturnType<EntregasService['cargarEntrega']>>,
    actor: Actor,
  ) {
    const esResponsable = e.responsables.some((r) => r.userId === actor.userId);
    if (!esResponsable && !puedeGestionarPedido(e, actor)) {
      throw new ForbiddenException('Este documento no te fue asignado.');
    }
    if (e.solicitud.estado !== 'ENVIADA') {
      throw new BadRequestException('Esta solicitud todavía no fue enviada.');
    }
    if (e.estado === 'APROBADO') {
      throw new BadRequestException('Este documento ya fue aprobado.');
    }
  }

  private async marcarRevision(
    id: number,
    actor: Actor,
    data: { estado: 'APROBADO' | 'RECHAZADO'; motivoRechazo: string | null },
  ): Promise<string | null> {
    const persona = await this.prisma.user.findUnique({
      where: { id: actor.userId },
      select: { fullName: true },
    });
    await this.prisma.$transaction([
      this.prisma.cPEntregaDocumento.update({
        where: { id },
        data: {
          ...data,
          revisadoPorId: actor.userId,
          revisadoPorNombre: persona?.fullName ?? null,
          revisadoAt: new Date(),
          // Tras un rechazo vuelve a recordarse desde cero.
          ...(data.estado === 'RECHAZADO' ? { ultimoRecordatorioAt: null } : {}),
        },
      }),
      this.prisma.cPEntregaHistorial.create({
        data: {
          entregaId: id,
          accion: data.estado,
          motivo: data.motivoRechazo,
          usuarioId: actor.userId,
          usuarioNombre: persona?.fullName ?? null,
        },
      }),
    ]);
    return persona?.fullName ?? null;
  }

  /**
   * Carpeta de Drive donde cuelga el mes de un pedido, creándola si falta (al subir un archivo): la de la entidad o,
   * si el pedido es general o de un proceso, «Documentos solicitados» dentro de la carpeta de Contratación Pública.
   */
  private async carpetaBaseParaSubir(
    s: { entidadId: number | null; areaPide?: string | null },
    companyId: number,
  ): Promise<string> {
    if (s.entidadId !== null) return this.entidades.carpetaDeEntidad(s.entidadId, companyId);
    const raiz = await this.driveService.getConfig(companyId, DRIVE_FOLDER_TYPE_ENTREGAS);
    if (!raiz?.driveFolderId) {
      throw new BadRequestException(
        'Aún no se configuró la carpeta de Google Drive de Contratación Pública. Pide a Contratación Pública que la configure, o pega un enlace.',
      );
    }
    const pedidos = await this.asegurarSubcarpeta(raiz.driveFolderId, NOMBRE_CARPETA_PEDIDOS);
    // Pedidos de otras áreas: una carpeta por área dentro de «Documentos solicitados».
    return s.areaPide ? this.asegurarSubcarpeta(pedidos, nombreAreaCarpeta(s.areaPide)) : pedidos;
  }

  /** Lo mismo, sin crear nada: null si todavía no existe (vista previa y borrado de archivos). */
  private async carpetaBaseExistente(
    s: { entidadId: number | null; areaPide?: string | null },
    companyId: number,
  ): Promise<string | null> {
    if (s.entidadId !== null) {
      const entidad = await this.getEntidad(s.entidadId, companyId);
      return entidad.driveFolderId ?? null;
    }
    const raiz = await this.driveService.getConfig(companyId, DRIVE_FOLDER_TYPE_ENTREGAS);
    if (!raiz?.driveFolderId) return null;
    const carpeta = await this.driveService.findChildFolderByName(raiz.driveFolderId, NOMBRE_CARPETA_PEDIDOS);
    if (!carpeta || !s.areaPide) return carpeta?.id ?? null;
    const delArea = await this.driveService.findChildFolderByName(carpeta.id, nombreAreaCarpeta(s.areaPide));
    return delArea?.id ?? null;
  }

  private async getEntidad(entidadId: number, companyId: number) {
    const entidad = await this.prisma.cPEntidadPublica.findFirst({
      where: { id: entidadId, companyId },
    });
    if (!entidad) throw new NotFoundException('Entidad pública no encontrada');
    return entidad;
  }

  private async cargarSolicitud(id: number, companyId: number, soloCP = true) {
    const s = await this.prisma.cPSolicitudMensual.findFirst({
      where: { id, companyId },
      include: {
        entidad: { select: { id: true, nombre: true } },
        entregas: {
          orderBy: [{ orden: 'asc' }, { id: 'asc' }],
          include: {
            department: { select: { id: true, name: true } },
            responsables: {
              include: { user: { select: { id: true, fullName: true } } },
            },
          },
        },
      },
    });
    // Los pedidos de otras áreas no son de Contratación Pública: su personal no los ve ni los arma.
    if (!s || (soloCP && s.areaPide)) throw new NotFoundException('Solicitud no encontrada');
    return s;
  }

  private async cargarEntrega(id: number, companyId: number) {
    const e = await this.prisma.cPEntregaDocumento.findFirst({
      where: { id, solicitud: { companyId } },
      include: {
        solicitud: {
          include: { entidad: { select: { id: true, nombre: true } } },
        },
        responsables: true,
      },
    });
    if (!e) throw new NotFoundException('Documento no encontrado');
    return e;
  }

  private async buscarSolicitudAnterior(
    entidadId: number,
    anio: number,
    mes: number,
  ) {
    return this.prisma.cPSolicitudMensual.findFirst({
      where: {
        entidadId,
        OR: [{ anio: { lt: anio } }, { anio, mes: { lt: mes } }],
      },
      orderBy: [{ anio: 'desc' }, { mes: 'desc' }],
      include: {
        entregas: {
          orderBy: [{ orden: 'asc' }, { id: 'asc' }],
          include: {
            responsables: {
              include: {
                user: { select: { isActive: true, companyId: true } },
              },
            },
          },
        },
      },
    });
  }

  private async validarResponsables(
    ids: number[],
    companyId: number,
  ): Promise<number[]> {
    const unicos = [...new Set(ids)];
    if (unicos.length === 0) return [];
    const validos = await this.prisma.user.findMany({
      where: { id: { in: unicos }, companyId, isActive: true },
      select: { id: true },
    });
    if (validos.length !== unicos.length) {
      throw new BadRequestException(
        'Alguna de las personas elegidas ya no está disponible. Revisa la lista.',
      );
    }
    return unicos;
  }

  private async validarDepartamento(id: number) {
    const dep = await this.prisma.department.findUnique({ where: { id } });
    if (!dep) throw new BadRequestException('El área elegida ya no existe.');
  }

  private async asegurarSubcarpeta(
    parentId: string,
    nombre: string,
  ): Promise<string> {
    const existente = await this.driveService.findChildFolderByName(
      parentId,
      nombre,
    );
    return existente?.id ?? this.driveService.createSubfolder(parentId, nombre);
  }
}
