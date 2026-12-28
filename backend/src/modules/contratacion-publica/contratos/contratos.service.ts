import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as path from 'path';
import { PrismaService } from '../../../prisma/prisma.service';
import { regionDeProvincia } from '../dashboard/economista/cp-region.util';
import {
  deleteStoredFile,
  readStoredFile,
  saveStoredFile,
} from '../../../common/utils/stored-file.util';
import { CreateContratoDto } from './dto/create-contrato.dto';
import { UpdateContratoDto } from './dto/update-contrato.dto';
import { CreateAdendaDto } from './dto/create-adenda.dto';
import { RenovarContratoDto } from './dto/renovar-contrato.dto';

export const CP_ADJUNTOS_DIR = path.resolve(
  process.cwd(),
  'uploads',
  'contratacion-publica',
);

const TIPOS_ARCHIVO: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.txt': 'text/plain',
};
const tipoDeArchivo = (nombre: string) =>
  TIPOS_ARCHIVO[path.extname(nombre).toLowerCase()] ?? 'application/octet-stream';

/**
 * Clave permanente (StoredFile) de un adjunto. Lleva la empresa para que dos empresas con un
 * archivo del mismo nombre no se pisen. Los adjuntos anteriores a StoredFile (solo en disco) usan
 * la misma clave: se respaldan en la base la primera vez que se descargan.
 */
export const claveAdjunto = (companyId: number, fileName: string) =>
  `contratacion-publica/contratos/${companyId}/${fileName}`;

export const MENSAJE_ADJUNTO_NO_DISPONIBLE =
  'Este archivo ya no está disponible en el sistema. Vuelve a subirlo.';

/** Solo un contrato SIN puestos, horarios, informes ni renovaciones se puede eliminar; los demás se finalizan. */
export const sePuedeEliminar = (c: { puestos: number; horarios: number; informes: number; renovaciones: number }) =>
  c.puestos + c.horarios + c.informes + c.renovaciones === 0;

/**
 * Orden cargada sin fechas reales (2026-12-17): número «POR COMPLETAR…» u objeto con «fechas provisionales». Sus fechas guardadas
 * son de relleno: la pantalla muestra «Sin fechas, por completar» y no cuenta en ningún mes (misma regla del Dashboard).
 */
export const esSinFechas = (c: { numero: string; objeto: string | null }) =>
  /^POR COMPLETAR/i.test(c.numero.trim()) || /fechas provisionales/i.test(c.objeto ?? '');

@Injectable()
export class CPContratosService {
  private readonly logger = new Logger(CPContratosService.name);

  constructor(private readonly prisma: PrismaService) {}

  /** Dos contratos de la misma empresa no pueden tener el mismo número (sin importar mayúsculas ni espacios). */
  private async assertNumeroLibre(companyId: number, numero: string, exceptoId?: number) {
    const limpio = (numero ?? '').trim();
    if (!limpio) throw new BadRequestException('El número del contrato es obligatorio.');
    const repetido = await this.prisma.cPContrato.findFirst({
      where: {
        companyId,
        numero: { equals: limpio, mode: 'insensitive' },
        ...(exceptoId ? { id: { not: exceptoId } } : {}),
      },
      select: { id: true, numero: true, entidad: { select: { nombre: true } } },
    });
    if (repetido) {
      throw new ConflictException(
        `Ya existe un contrato con el número «${repetido.numero}»${repetido.entidad?.nombre ? ` (${repetido.entidad.nombre})` : ''} en tu empresa. Usa otro número o abre el contrato existente.`,
      );
    }
    return limpio;
  }

  async findAll(
    companyId: number,
    filters?: { estado?: string; entidadId?: number },
  ) {
    const where: any = { companyId };
    if (filters?.estado) where.estado = filters.estado;
    if (filters?.entidadId) where.entidadId = filters.entidadId;
    const contratos = await this.prisma.cPContrato.findMany({
      where,
      include: {
        entidad: true,
        _count: { select: { puestos: true, horarios: true, informes: true, renovaciones: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    // Provincia y región donde se presta el servicio (de «Datos de la orden»; si no, la de la entidad): la lista las filtra y el
    // Dashboard enlaza a ella con esos filtros (2026-12-16). Tabla aditiva sin modelo Prisma: si aún no existe, se usa la entidad.
    const servicio = new Map<number, { provincia: string | null; region: string | null; baja: boolean }>();
    if (contratos.length > 0) {
      try {
        const filas = await this.prisma.$queryRawUnsafe<{ contratoId: number; provincia: string | null; region: string | null; baja: boolean | null }[]>(
          `SELECT "contratoId", provincia, region, baja FROM "CPContratoEconomia" WHERE "contratoId" = ANY($1::int[])`,
          contratos.map((c) => c.id),
        );
        for (const f of filas) servicio.set(f.contratoId, { provincia: f.provincia, region: f.region, baja: !!f.baja });
      } catch {
        // sin datos de la orden: se usa la provincia de la entidad
      }
    }
    // La lista decide qué acción ofrecer en cada fila: papelera solo si el contrato está vacío.
    return contratos.map((c) => {
      const s = servicio.get(c.id);
      const provinciaServicio = s?.provincia ?? c.entidad?.provincia ?? null;
      // «Baja por mutuo acuerdo» (de «Datos de la orden»): la misma fuente y palabra que el Dashboard (2026-12-21).
      return { ...c, puedeEliminar: sePuedeEliminar(c._count), sinFechas: esSinFechas(c), baja: !!s?.baja, provinciaServicio, regionServicio: s?.region ?? regionDeProvincia(provinciaServicio) };
    });
  }

  async findOne(id: number, companyId: number) {
    const contrato = await this.prisma.cPContrato.findFirst({
      where: { id, companyId },
      include: {
        entidad: true,
        adendas: { orderBy: { createdAt: 'desc' } },
        adjuntos: { orderBy: { createdAt: 'desc' } },
        puestos: { include: { guardias: true } },
        contratoOrigen: true,
        renovaciones: true,
        _count: { select: { puestos: true, horarios: true, informes: true, renovaciones: true } },
      },
    });
    if (!contrato) throw new NotFoundException('Contrato no encontrado');
    return { ...contrato, puedeEliminar: sePuedeEliminar(contrato._count), sinFechas: esSinFechas(contrato), baja: await this.esBaja(contrato.id) };
  }

  /** Dado de baja por mutuo acuerdo en «Datos de la orden» (tabla aditiva: si no existe, no hay baja). */
  private async esBaja(contratoId: number): Promise<boolean> {
    try {
      const f = await this.prisma.$queryRawUnsafe<{ baja: boolean | null }[]>(`SELECT baja FROM "CPContratoEconomia" WHERE "contratoId" = $1`, contratoId);
      return !!f[0]?.baja;
    } catch {
      return false;
    }
  }

  async create(dto: CreateContratoDto, companyId: number, createdBy: number) {
    const entidad = await this.prisma.cPEntidadPublica.findFirst({
      where: { id: dto.entidadId, companyId },
    });
    if (!entidad) throw new NotFoundException('Entidad pública no encontrada');

    if (new Date(dto.fechaFin) < new Date(dto.fechaInicio)) {
      throw new BadRequestException(
        'La fecha de fin no puede ser anterior a la fecha de inicio',
      );
    }

    const numero = await this.assertNumeroLibre(companyId, dto.numero);

    return this.prisma.cPContrato.create({
      data: {
        entidadId: dto.entidadId,
        numero,
        objeto: dto.objeto,
        referenciaProceso: dto.referenciaProceso,
        fechaInicio: new Date(dto.fechaInicio),
        fechaFin: new Date(dto.fechaFin),
        valorTotal: dto.valorTotal,
        administradorNombre: dto.administradorNombre,
        administradorCargo: dto.administradorCargo,
        tipoCompra: dto.tipoCompra,
        diaCorte: dto.diaCorte,
        fechaEmisionOrden: dto.fechaEmisionOrden ? new Date(dto.fechaEmisionOrden) : undefined,
        fechaAceptacionOrden: dto.fechaAceptacionOrden ? new Date(dto.fechaAceptacionOrden) : undefined,
        fechaSuscripcionOrden: dto.fechaSuscripcionOrden ? new Date(dto.fechaSuscripcionOrden) : undefined,
        plazoDias: dto.plazoDias,
        companyId,
        createdBy,
      },
      include: { entidad: true },
    });
  }

  async update(id: number, dto: UpdateContratoDto, companyId: number) {
    const contrato = await this.prisma.cPContrato.findFirst({
      where: { id, companyId },
    });
    if (!contrato) throw new NotFoundException('Contrato no encontrado');

    if (dto.entidadId) {
      const entidad = await this.prisma.cPEntidadPublica.findFirst({
        where: { id: dto.entidadId, companyId },
      });
      if (!entidad)
        throw new NotFoundException('Entidad pública no encontrada');
    }

    const data: any = { ...dto };
    if (dto.numero !== undefined && dto.numero.trim() !== contrato.numero.trim()) {
      data.numero = await this.assertNumeroLibre(companyId, dto.numero, id);
    }
    if (dto.fechaInicio || dto.fechaFin) {
      const ini = new Date(dto.fechaInicio ?? contrato.fechaInicio);
      const fin = new Date(dto.fechaFin ?? contrato.fechaFin);
      if (fin < ini) {
        throw new BadRequestException('La fecha de fin no puede ser anterior a la fecha de inicio');
      }
    }
    if (dto.fechaInicio) data.fechaInicio = new Date(dto.fechaInicio);
    if (dto.fechaFin) data.fechaFin = new Date(dto.fechaFin);
    for (const campo of ['fechaEmisionOrden', 'fechaAceptacionOrden', 'fechaSuscripcionOrden'] as const) {
      if (campo in dto) data[campo] = dto[campo] ? new Date(dto[campo] as string) : null;
    }

    return this.prisma.cPContrato.update({
      where: { id },
      data,
      include: { entidad: true },
    });
  }

  /**
   * Qué se perdería al eliminar el contrato (la base borra en cascada puestos, horarios, adendas,
   * adjuntos e informes). La pantalla lo muestra antes de pedir confirmación.
   * `puedeEliminar`: solo un contrato SIN puestos, horarios, informes ni renovaciones; si tiene
   * alguno de esos, lo seguro es marcarlo como Finalizado (estado), que no borra nada.
   */
  async impactoEliminacion(id: number, companyId: number) {
    const contrato = await this.prisma.cPContrato.findFirst({
      where: { id, companyId },
      select: {
        id: true,
        numero: true,
        estado: true,
        _count: {
          select: {
            puestos: true,
            horarios: true,
            adendas: true,
            adjuntos: true,
            informes: true,
            renovaciones: true,
          },
        },
      },
    });
    if (!contrato) throw new NotFoundException('Contrato no encontrado');
    const c = contrato._count;
    return {
      id: contrato.id,
      numero: contrato.numero,
      estado: contrato.estado,
      puestos: c.puestos,
      horarios: c.horarios,
      adendas: c.adendas,
      adjuntos: c.adjuntos,
      informes: c.informes,
      renovaciones: c.renovaciones,
      puedeEliminar: sePuedeEliminar(c),
    };
  }

  /**
   * «Finalizar contrato»: lo marca FINALIZADO sin borrar nada (puestos, horarios e informes siguen).
   * No hay historial de cambios del contrato en el sistema: queda anotado en el registro del servidor.
   */
  async finalizar(id: number, companyId: number, userId: number) {
    const contrato = await this.cambiarEstado(id, companyId, 'ACTIVO', 'FINALIZADO');
    this.logger.log(`Contrato ${contrato.numero} (id ${id}, empresa ${companyId}) FINALIZADO por el usuario ${userId}`);
    return contrato;
  }

  /** «Reactivar contrato»: un contrato FINALIZADO vuelve a ACTIVO. Misma nota de historial que finalizar. */
  async reactivar(id: number, companyId: number, userId: number) {
    const contrato = await this.cambiarEstado(id, companyId, 'FINALIZADO', 'ACTIVO');
    this.logger.log(`Contrato ${contrato.numero} (id ${id}, empresa ${companyId}) REACTIVADO por el usuario ${userId}`);
    return contrato;
  }

  private async cambiarEstado(id: number, companyId: number, desde: string, hacia: string) {
    const contrato = await this.prisma.cPContrato.findFirst({ where: { id, companyId } });
    if (!contrato) throw new NotFoundException('Contrato no encontrado');
    if (contrato.estado !== desde) {
      throw new ConflictException(
        desde === 'ACTIVO' ? 'Este contrato ya está finalizado.' : 'Este contrato no está finalizado, no hace falta reactivarlo.',
      );
    }
    return this.prisma.cPContrato.update({ where: { id }, data: { estado: hacia }, include: { entidad: true } });
  }

  /**
   * Elimina un contrato VACÍO. `confirmar` es el número del contrato escrito por la persona: sin
   * él (o distinto) no se borra. Un contrato con puestos, horarios, informes o renovaciones no se
   * puede eliminar: se finaliza.
   */
  async remove(id: number, companyId: number, confirmar?: string) {
    const impacto = await this.impactoEliminacion(id, companyId);
    if (!impacto.puedeEliminar) {
      const partes = [
        impacto.puestos && `${impacto.puestos} puesto(s)`,
        impacto.horarios && `${impacto.horarios} horario(s)`,
        impacto.informes && `${impacto.informes} informe(s)`,
        impacto.renovaciones && `${impacto.renovaciones} renovación(es)`,
      ].filter(Boolean);
      throw new ConflictException(
        `Este contrato tiene ${partes.join(', ')} y no se puede eliminar. Márcalo como Finalizado para conservar todo su historial.`,
      );
    }
    if ((confirmar ?? '').trim() !== impacto.numero.trim()) {
      throw new BadRequestException('Escribe el número del contrato para confirmar que quieres eliminarlo.');
    }
    // Los archivos adjuntos viven aparte (StoredFile): se limpian junto con el contrato.
    const adjuntos = await this.prisma.cPContratoAdjunto.findMany({
      where: { contratoId: id },
      select: { filePath: true },
    });
    // Dotación del contrato (igual que al eliminar la entidad): se suelta el arma (sigue en Inventario) y solo se borran filas
    // sin arma. El historial (InvDotacionEvento) se conserva. Todo o nada con el borrado del contrato.
    const borrado = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE "InvDotacion" SET "armaId" = NULL, "updatedAt" = now()
        WHERE "companyId" = ${companyId} AND "contratoId" = ${id} AND "armaId" IS NOT NULL`;
      await tx.$executeRaw`DELETE FROM "InvDotacion" WHERE "companyId" = ${companyId} AND "contratoId" = ${id} AND "armaId" IS NULL`;
      return tx.cPContrato.delete({ where: { id } });
    });
    for (const a of adjuntos) {
      const fileName = path.basename(a.filePath);
      await deleteStoredFile(
        this.prisma,
        claveAdjunto(companyId, fileName),
        path.join(CP_ADJUNTOS_DIR, fileName),
      ).catch((err) => this.logger.warn(`No se pudo limpiar el adjunto ${fileName}: ${err?.message}`));
    }
    return borrado;
  }

  // ==================== RENOVACIÓN / ADENDAS ====================

  /**
   * Renueva el contrato como uno nuevo (contratoOrigenId apunta al actual),
   * heredando entidad/objeto/referencia salvo que se sobreescriban. La
   * adenda (extender el mismo contrato) es el otro camino, ver addAdenda —
   * ambos quedan disponibles sin forzar uno (ver plan).
   */
  async renovar(
    id: number,
    dto: RenovarContratoDto,
    companyId: number,
    createdBy: number,
  ) {
    const original = await this.prisma.cPContrato.findFirst({
      where: { id, companyId },
    });
    if (!original) throw new NotFoundException('Contrato no encontrado');

    if (new Date(dto.fechaFin) < new Date(dto.fechaInicio)) {
      throw new BadRequestException(
        'La fecha de fin no puede ser anterior a la fecha de inicio',
      );
    }

    const numero = await this.assertNumeroLibre(companyId, dto.numero);

    return this.prisma.cPContrato.create({
      data: {
        entidadId: original.entidadId,
        numero,
        objeto: dto.objeto ?? original.objeto,
        referenciaProceso: dto.referenciaProceso ?? original.referenciaProceso,
        fechaInicio: new Date(dto.fechaInicio),
        fechaFin: new Date(dto.fechaFin),
        valorTotal: dto.valorTotal,
        // Una renovación sigue con la misma entidad: hereda quién la administra y cómo se compró.
        administradorNombre: original.administradorNombre,
        administradorCargo: original.administradorCargo,
        tipoCompra: original.tipoCompra,
        diaCorte: original.diaCorte,
        contratoOrigenId: original.id,
        companyId,
        createdBy,
      },
      include: { entidad: true },
    });
  }

  async addAdenda(contratoId: number, dto: CreateAdendaDto, companyId: number) {
    await this.findOneRaw(contratoId, companyId);
    if (dto.fechaInicio && dto.fechaFin && new Date(dto.fechaFin) < new Date(dto.fechaInicio)) {
      throw new BadRequestException('La fecha de fin de la adenda no puede ser anterior a la fecha de inicio');
    }
    return this.prisma.cPContratoAdenda.create({
      data: {
        contratoId,
        numero: dto.numero,
        descripcion: dto.descripcion,
        fechaInicio: dto.fechaInicio ? new Date(dto.fechaInicio) : null,
        fechaFin: dto.fechaFin ? new Date(dto.fechaFin) : null,
        archivoUrl: dto.archivoUrl,
      },
    });
  }

  async removeAdenda(contratoId: number, adendaId: number, companyId: number) {
    await this.findOneRaw(contratoId, companyId);
    const adenda = await this.prisma.cPContratoAdenda.findFirst({
      where: { id: adendaId, contratoId },
    });
    if (!adenda) throw new NotFoundException('Adenda no encontrada');
    return this.prisma.cPContratoAdenda.delete({ where: { id: adendaId } });
  }

  // ==================== ADJUNTOS ====================

  async addAdjunto(
    contratoId: number,
    companyId: number,
    file: Express.Multer.File,
    tipo?: string,
  ) {
    await this.findOneRaw(contratoId, companyId);
    if (!file) throw new BadRequestException('No se recibió ningún archivo');

    const fileName = `${contratoId}_${Date.now()}_${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    // El contenido va a la base (StoredFile) para sobrevivir al reciclaje del disco de Cloud Run;
    // el disco queda solo como caché.
    await saveStoredFile(
      this.prisma,
      claveAdjunto(companyId, fileName),
      path.join(CP_ADJUNTOS_DIR, fileName),
      file.buffer,
      tipoDeArchivo(file.originalname),
    );

    const publicPath = `/api/contratacion-publica/contratos/file/${fileName}`;
    return this.prisma.cPContratoAdjunto.create({
      data: {
        contratoId,
        nombre: file.originalname,
        tipo: tipo || null,
        filePath: publicPath,
      },
    });
  }

  async removeAdjunto(
    contratoId: number,
    adjuntoId: number,
    companyId: number,
  ) {
    await this.findOneRaw(contratoId, companyId);
    const adjunto = await this.prisma.cPContratoAdjunto.findFirst({
      where: { id: adjuntoId, contratoId },
    });
    if (!adjunto) throw new NotFoundException('Adjunto no encontrado');

    const fileName = path.basename(adjunto.filePath);
    await deleteStoredFile(
      this.prisma,
      claveAdjunto(companyId, fileName),
      path.join(CP_ADJUNTOS_DIR, fileName),
    );

    return this.prisma.cPContratoAdjunto.delete({ where: { id: adjuntoId } });
  }

  /**
   * Contenido de un adjunto: caché de disco → copia en la base (StoredFile). Los adjuntos anteriores
   * a StoredFile (solo en disco) se siguen sirviendo si el archivo existe y se respaldan en ese
   * momento; si ya no existe en ningún lado, avisa en claro que hay que volver a subirlo.
   */
  async getAdjuntoFile(fileName: string, companyId: number) {
    const safeName = path.basename(fileName);
    const adjunto = await this.prisma.cPContratoAdjunto.findFirst({
      where: {
        filePath: { endsWith: `/${safeName}` },
        contrato: { companyId },
      },
    });
    if (!adjunto) throw new NotFoundException('Archivo no encontrado');
    const buffer = await readStoredFile(
      this.prisma,
      claveAdjunto(companyId, safeName),
      path.join(CP_ADJUNTOS_DIR, safeName),
      tipoDeArchivo(adjunto.nombre),
    ).catch((err) => {
      this.logger.error(`No se pudo leer el adjunto ${safeName}: ${err?.message}`);
      return null;
    });
    if (!buffer) throw new NotFoundException(MENSAJE_ADJUNTO_NO_DISPONIBLE);
    return { buffer, nombre: adjunto.nombre, contentType: tipoDeArchivo(adjunto.nombre) };
  }

  private async findOneRaw(id: number, companyId: number) {
    const contrato = await this.prisma.cPContrato.findFirst({
      where: { id, companyId },
    });
    if (!contrato) throw new NotFoundException('Contrato no encontrado');
    return contrato;
  }
}
