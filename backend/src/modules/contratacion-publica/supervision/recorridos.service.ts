import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as path from 'path';
import { PrismaService } from '../../../prisma/prisma.service';
import { readStoredFile, saveStoredFile } from '../../../common/utils/stored-file.util';
import { LlegadaRecorridoDto, SalidaRecorridoDto, UsoIndebidoDto } from './dto/supervision.dto';
import { ActorSupervision, SupervisionService } from './supervision.service';
import { aIsoFecha, coordenadasValidas, hoyEcuador, horaEcuador } from './supervision.util';

const TIPOS_FOTO: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_FOTO_BYTES = 8 * 1024 * 1024;
const KM_MAX = 2_000_000;
const DIR_FOTOS = path.resolve(process.cwd(), 'uploads', 'contratacion-publica', 'supervision');
const rutaLocalFoto = (key: string) => path.join(DIR_FOTOS, path.basename(key));

type Foto = { buffer: Buffer; mimetype: string; originalname: string };

interface FilaRecorrido {
  id: number;
  supervisorUserId: number;
  supervisorNombre: string;
  vehiculo: string | null;
  fecha: Date;
  salidaHora: string;
  salidaKm: number;
  salidaLat: number | null;
  salidaLng: number | null;
  salidaFotoKey: string | null;
  salidaFotoTipo: string | null;
  llegadaFecha: Date | null;
  llegadaHora: string | null;
  llegadaKm: number | null;
  llegadaLat: number | null;
  llegadaLng: number | null;
  llegadaFotoKey: string | null;
  llegadaFotoTipo: string | null;
  usoIndebido: boolean;
  usoIndebidoNota: string | null;
  usoIndebidoPor: string | null;
  usoIndebidoEn: Date | null;
}

/**
 * Camioneta del supervisor (2026-12-15): al salir y al llegar anota el kilometraje, toma la foto del tablero y el celular
 * guarda la hora y la ubicación de ESE momento (sin rastreo). Operaciones ve los recorridos del día y puede marcar «uso
 * indebido» con una nota. Es solo registro: no calcula rutas ni vigila la camioneta.
 */
@Injectable()
export class RecorridosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly supervision: SupervisionService,
  ) {}

  private vista(r: FilaRecorrido) {
    const punto = (lat: number | null, lng: number | null) => (lat !== null && lng !== null ? { lat: Number(lat), lng: Number(lng) } : null);
    return {
      id: r.id,
      supervisorUserId: r.supervisorUserId,
      supervisorNombre: r.supervisorNombre,
      vehiculo: r.vehiculo,
      fecha: aIsoFecha(r.fecha),
      abierto: !r.llegadaHora,
      salida: { hora: r.salidaHora, km: r.salidaKm, ubicacion: punto(r.salidaLat, r.salidaLng), conFoto: !!r.salidaFotoKey },
      llegada: r.llegadaHora
        ? {
            fecha: r.llegadaFecha ? aIsoFecha(r.llegadaFecha) : aIsoFecha(r.fecha),
            hora: r.llegadaHora,
            km: r.llegadaKm,
            ubicacion: punto(r.llegadaLat, r.llegadaLng),
            conFoto: !!r.llegadaFotoKey,
          }
        : null,
      kmRecorridos: r.llegadaKm !== null ? r.llegadaKm - r.salidaKm : null,
      usoIndebido: r.usoIndebido,
      usoIndebidoNota: r.usoIndebidoNota,
      usoIndebidoPor: r.usoIndebidoPor,
    };
  }

  private validarFoto(foto?: Foto) {
    if (!foto) throw new BadRequestException('Falta la foto del tablero (kilometraje).');
    if (!TIPOS_FOTO[foto.mimetype]) throw new BadRequestException('La foto tiene que ser JPG, PNG o WEBP.');
    if (foto.buffer.length > MAX_FOTO_BYTES) throw new BadRequestException('La foto pesa más de 8 MB.');
  }

  private validarKm(km: number) {
    if (!Number.isInteger(km) || km < 0 || km > KM_MAX) throw new BadRequestException('El kilometraje debe ser un número entero válido.');
  }

  private async buscar(actor: ActorSupervision, id: number): Promise<FilaRecorrido> {
    const f = await this.prisma.$queryRaw<FilaRecorrido[]>`
      SELECT * FROM "CPSupervisionRecorrido" WHERE "id" = ${id} AND "companyId" = ${actor.companyId}`;
    if (!f[0]) throw new NotFoundException('Recorrido no encontrado');
    return f[0];
  }

  async salida(actor: ActorSupervision, dto: SalidaRecorridoDto, foto?: Foto) {
    await this.supervision.exigirRegistrar(actor);
    this.validarKm(dto.km);
    this.validarFoto(foto);
    const abierto = await this.prisma.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "CPSupervisionRecorrido"
       WHERE "companyId" = ${actor.companyId} AND "supervisorUserId" = ${actor.userId} AND "llegadaHora" IS NULL LIMIT 1`;
    if (abierto[0]) throw new BadRequestException('Ya tienes una salida sin llegada. Registra la llegada antes de salir otra vez.');
    const tiene = coordenadasValidas(dto.lat, dto.lng);
    const hoy = hoyEcuador();
    const creado = await this.prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO "CPSupervisionRecorrido" ("companyId", "supervisorUserId", "supervisorNombre", "vehiculo", "fecha", "salidaHora", "salidaKm", "salidaLat", "salidaLng")
      VALUES (${actor.companyId}, ${actor.userId}, ${actor.nombre}, ${dto.vehiculo?.trim() || null}, ${hoy}::date, ${horaEcuador()}, ${dto.km},
              ${tiene ? dto.lat : null}, ${tiene ? dto.lng : null})
      RETURNING "id"`;
    const id = creado[0].id;
    const key = `cp/supervision/recorrido-${id}-salida.${TIPOS_FOTO[foto!.mimetype]}`;
    await saveStoredFile(this.prisma, key, rutaLocalFoto(key), foto!.buffer, foto!.mimetype);
    await this.prisma.$executeRaw`UPDATE "CPSupervisionRecorrido" SET "salidaFotoKey" = ${key}, "salidaFotoTipo" = ${foto!.mimetype} WHERE "id" = ${id}`;
    return this.vista(await this.buscar(actor, id));
  }

  async llegada(actor: ActorSupervision, id: number, dto: LlegadaRecorridoDto, foto?: Foto) {
    await this.supervision.exigirRegistrar(actor);
    const r = await this.buscar(actor, id);
    if (r.supervisorUserId !== actor.userId) throw new ForbiddenException('Solo quien salió puede registrar la llegada.');
    if (r.llegadaHora) throw new BadRequestException('Este recorrido ya tiene su llegada registrada.');
    this.validarKm(dto.km);
    if (dto.km < r.salidaKm) throw new BadRequestException(`El kilometraje de llegada no puede ser menor que el de salida (${r.salidaKm}).`);
    this.validarFoto(foto);
    const tiene = coordenadasValidas(dto.lat, dto.lng);
    const key = `cp/supervision/recorrido-${id}-llegada.${TIPOS_FOTO[foto!.mimetype]}`;
    await saveStoredFile(this.prisma, key, rutaLocalFoto(key), foto!.buffer, foto!.mimetype);
    await this.prisma.$executeRaw`
      UPDATE "CPSupervisionRecorrido"
         SET "llegadaFecha" = ${hoyEcuador()}::date, "llegadaHora" = ${horaEcuador()}, "llegadaKm" = ${dto.km},
             "llegadaLat" = ${tiene ? dto.lat : null}, "llegadaLng" = ${tiene ? dto.lng : null},
             "llegadaFotoKey" = ${key}, "llegadaFotoTipo" = ${foto!.mimetype}
       WHERE "id" = ${id}`;
    return this.vista(await this.buscar(actor, id));
  }

  /** Lo del supervisor que entró: su salida abierta (si la hay) y sus recorridos de hoy. */
  async mio(actor: ActorSupervision) {
    const mio = await this.supervision.supervisorDe(actor);
    const filas = await this.prisma.$queryRaw<FilaRecorrido[]>`
      SELECT * FROM "CPSupervisionRecorrido"
       WHERE "companyId" = ${actor.companyId} AND "supervisorUserId" = ${actor.userId}
         AND ("llegadaHora" IS NULL OR "fecha" = ${hoyEcuador()}::date)
       ORDER BY "id" DESC`;
    const ultimo = await this.prisma.$queryRaw<{ km: number | null }[]>`
      SELECT "llegadaKm" AS km FROM "CPSupervisionRecorrido"
       WHERE "companyId" = ${actor.companyId} AND "supervisorUserId" = ${actor.userId} AND "llegadaKm" IS NOT NULL ORDER BY COALESCE("llegadaFecha", "fecha") DESC, "llegadaHora" DESC, "id" DESC LIMIT 1`;
    return {
      puedeRegistrar: !!mio || (await this.supervision.puedeEscribir(actor)),
      abierto: filas.filter((f) => !f.llegadaHora).map((f) => this.vista(f))[0] ?? null,
      hoy: filas.filter((f) => !!f.llegadaHora).map((f) => this.vista(f)),
      ultimoKm: ultimo[0]?.km ?? null,
    };
  }

  /** Operaciones (escritura) ve los recorridos de todos los supervisores; un supervisor, solo los suyos. */
  async listar(actor: ActorSupervision, q: { fecha?: string }) {
    const escribe = await this.supervision.puedeEscribir(actor);
    const fecha = (q.fecha ?? hoyEcuador()).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new BadRequestException('La fecha debe ser AAAA-MM-DD.');
    const filas = await this.prisma.$queryRaw<FilaRecorrido[]>`
      SELECT * FROM "CPSupervisionRecorrido"
       WHERE "companyId" = ${actor.companyId} AND ("fecha" = ${fecha}::date OR "llegadaFecha" = ${fecha}::date)
         AND (${escribe}::boolean OR "supervisorUserId" = ${actor.userId})
       ORDER BY "salidaHora" ASC, "id" ASC`;
    return { fecha, verTodos: escribe, recorridos: filas.map((f) => this.vista(f)) };
  }

  async foto(actor: ActorSupervision, id: number, tipo: string): Promise<{ buffer: Buffer; tipo: string }> {
    const r = await this.buscar(actor, id);
    if (r.supervisorUserId !== actor.userId && !(await this.supervision.puedeEscribir(actor))) {
      throw new ForbiddenException('No tienes acceso a esta foto.');
    }
    const llegada = tipo === 'llegada';
    const key = llegada ? r.llegadaFotoKey : r.salidaFotoKey;
    const mime = llegada ? r.llegadaFotoTipo : r.salidaFotoTipo;
    if (!key || !mime) throw new NotFoundException('Este recorrido no tiene esa foto');
    const buffer = await readStoredFile(this.prisma, key, rutaLocalFoto(key), mime);
    if (!buffer) throw new NotFoundException('No se encontró la foto');
    return { buffer, tipo: mime };
  }

  async marcarUsoIndebido(actor: ActorSupervision, id: number, dto: UsoIndebidoDto) {
    if (!(await this.supervision.puedeEscribir(actor))) throw new ForbiddenException('Solo Operaciones puede marcar el uso indebido.');
    await this.buscar(actor, id);
    const nota = dto.nota?.trim() || null;
    if (dto.usoIndebido && !nota) throw new BadRequestException('Escribe una nota que explique el uso indebido.');
    await this.prisma.$executeRaw`
      UPDATE "CPSupervisionRecorrido"
         SET "usoIndebido" = ${dto.usoIndebido}, "usoIndebidoNota" = ${dto.usoIndebido ? nota : null},
             "usoIndebidoPor" = ${dto.usoIndebido ? actor.nombre : null}, "usoIndebidoEn" = ${dto.usoIndebido ? new Date() : null}
       WHERE "id" = ${id}`;
    return this.vista(await this.buscar(actor, id));
  }
}
