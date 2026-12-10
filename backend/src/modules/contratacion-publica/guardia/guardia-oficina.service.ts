import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as path from 'path';
import { PrismaService } from '../../../prisma/prisma.service';
import { readStoredFile } from '../../../common/utils/stored-file.util';
import { CODIGO_VIGENCIA_MS, generarCodigo, hashear, normalizarCodigo } from '../../bitacora/bitacora-extension.util';
import { LlegadasService, horaEcuador } from '../llegadas/llegadas.service';
import { estadoDeLlegada, hoyEcuador } from '../llegadas/llegadas.util';
import { GuardiaAppService, vistaRegistro, type FilaRegistro } from './guardia-app.service';
import {
  coordenada,
  esCedulaConPin,
  generarCodigoPunto,
  generarPinSeguro,
  hashearPin,
  motivoPinDebil,
  normalizarCedula,
  texto,
} from './guardia-seguridad.util';

export interface ActorOficina {
  userId: number;
  companyId: number;
  nombre: string;
}

interface FilaAlerta {
  id: number;
  tipo: string;
  estado: string;
  puestoId: number;
  cedula: string;
  guardiaNombre: string;
  creadaEn: Date;
  recibidaEn: Date;
  latitud: number | null;
  longitud: number | null;
  texto: string | null;
  atendidaPorNombre: string | null;
  atendidaEn: Date | null;
  cerradaPorNombre: string | null;
  cerradaEn: Date | null;
  notaCierre: string | null;
}

const aISO = (d: Date) => d.toISOString().slice(0, 10);
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * La app del guardia vista desde la oficina (sección OPERACIONES): celulares y PIN, módulos por puesto, puntos de
 * ronda con su QR, consignas, «Puestos hoy», la bitácora digital del día y las alertas de pánico (atender/cerrar).
 * Toda consulta filtra por companyId.
 */
@Injectable()
export class GuardiaOficinaService {
  private readonly logger = new Logger(GuardiaOficinaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly llegadas: LlegadasService,
    private readonly app: GuardiaAppService,
  ) {}

  private async puestoDeLaEmpresa(companyId: number, puestoId: number) {
    const p = await this.prisma.cPPuestoServicio.findFirst({
      where: { id: puestoId, companyId },
      select: { id: true, nombre: true, contrato: { select: { numero: true, entidad: { select: { nombre: true } } } } },
    });
    if (!p) throw new NotFoundException('Puesto no encontrado.');
    return p;
  }

  // ───────────────────────────── Celulares ─────────────────────────────

  async celulares(companyId: number) {
    const filas = await this.prisma.$queryRaw<{ id: number; nombre: string; puestoId: number | null; creadoEn: Date; ultimoUso: Date | null; revocadoEn: Date | null; sesionDe: string | null }[]>`
      SELECT d."id", d."nombre", d."puestoId", d."creadoEn", d."ultimoUso", d."revocadoEn",
        (SELECT s."nombre" FROM "GuardiaSesion" s WHERE s."dispositivoId" = d."id" AND s."cerradaEn" IS NULL
           AND s."creadaEn" > now() - interval '26 hours' ORDER BY s."creadaEn" DESC LIMIT 1) AS "sesionDe"
      FROM "GuardiaDispositivo" d WHERE d."companyId" = ${companyId} AND d."archivadoEn" IS NULL
      ORDER BY (d."revocadoEn" IS NOT NULL), d."creadoEn" DESC`;
    const ids = [...new Set(filas.map((f) => f.puestoId).filter((x): x is number => !!x))];
    const puestos = ids.length ? await this.prisma.cPPuestoServicio.findMany({ where: { id: { in: ids }, companyId }, select: { id: true, nombre: true } }) : [];
    const nombre = new Map(puestos.map((p) => [p.id, p.nombre]));
    return filas.map((f) => ({
      id: f.id, nombre: f.nombre, puestoId: f.puestoId, puestoNombre: f.puestoId ? (nombre.get(f.puestoId) ?? null) : null,
      creadoEn: f.creadoEn, ultimoUso: f.ultimoUso, revocado: !!f.revocadoEn, sesionDe: f.revocadoEn ? null : f.sesionDe,
    }));
  }

  private async guardarCodigo(companyId: number, userId: number, nombre: string, puestoId: number | null, dispositivoId: number | null) {
    await this.prisma.$executeRaw`DELETE FROM "GuardiaDispositivoCodigo" WHERE "companyId" = ${companyId} AND "expiraEn" < now()`;
    const expiraEn = new Date(Date.now() + CODIGO_VIGENCIA_MS);
    for (let intento = 0; intento < 5; intento++) {
      const codigo = generarCodigo();
      try {
        await this.prisma.$executeRaw`
          INSERT INTO "GuardiaDispositivoCodigo" ("companyId", "nombre", "puestoId", "codigoHash", "expiraEn", "creadoPor", "dispositivoId")
          VALUES (${companyId}, ${nombre}, ${puestoId}, ${hashear(normalizarCodigo(codigo) as string)}, ${expiraEn}, ${userId}, ${dispositivoId})`;
        return { codigo, expiraEn: expiraEn.toISOString() };
      } catch (err) {
        this.logger.warn(`No se pudo guardar el código de vinculación de guardia (intento ${intento + 1}): ${(err as Error).message}`);
      }
    }
    throw new BadRequestException('No se pudo generar el código. Inténtalo de nuevo.');
  }

  async crearCodigo(actor: ActorOficina, nombreCrudo: unknown, puestoIdCrudo: unknown) {
    const nombre = texto(nombreCrudo, 60);
    if (!nombre) throw new BadRequestException('Escribe un nombre para el celular.');
    const puestoId = puestoIdCrudo == null || puestoIdCrudo === '' ? null : Number(puestoIdCrudo);
    if (puestoId != null) {
      if (!Number.isInteger(puestoId)) throw new BadRequestException('Puesto no válido.');
      await this.puestoDeLaEmpresa(actor.companyId, puestoId);
    }
    return this.guardarCodigo(actor.companyId, actor.userId, nombre, puestoId, null);
  }

  async vincularDeNuevo(actor: ActorOficina, id: number) {
    const f = (await this.prisma.$queryRaw<{ nombre: string; puestoId: number | null; revocadoEn: Date | null }[]>`
      SELECT "nombre", "puestoId", "revocadoEn" FROM "GuardiaDispositivo" WHERE "id" = ${id} AND "companyId" = ${actor.companyId}`)[0];
    if (!f) throw new NotFoundException('Celular no encontrado.');
    // Si seguía vinculado (se reinició el celular o se borró la app), se desvincula aquí mismo: el token viejo deja de
    // servir y las sesiones se cierran; así «Vincular de nuevo» es un solo paso.
    if (!f.revocadoEn) await this.desvincular(actor.companyId, id);
    await this.prisma.$executeRaw`DELETE FROM "GuardiaDispositivoCodigo" WHERE "companyId" = ${actor.companyId} AND "dispositivoId" = ${id}`;
    return { ...(await this.guardarCodigo(actor.companyId, actor.userId, f.nombre, f.puestoId, id)), nombre: f.nombre };
  }

  async desvincular(companyId: number, id: number) {
    const filas = await this.prisma.$queryRaw<{ id: number }[]>`
      UPDATE "GuardiaDispositivo" SET "revocadoEn" = COALESCE("revocadoEn", now()) WHERE "id" = ${id} AND "companyId" = ${companyId} RETURNING "id"`;
    if (filas.length === 0) throw new NotFoundException('Celular no encontrado.');
    await this.prisma.$executeRaw`UPDATE "GuardiaSesion" SET "cerradaEn" = now() WHERE "dispositivoId" = ${id} AND "cerradaEn" IS NULL`;
    return { ok: true };
  }

  /**
   * «Eliminar»: saca el celular de la lista (archivadoEn). Si seguía vinculado, revoca el token y cierra las sesiones
   * en el mismo paso. Los registros que hizo siguen mostrando su nombre.
   */
  async eliminarCelular(companyId: number, id: number) {
    const hecho = await this.prisma.$transaction(async (tx) => {
      const filas = await tx.$queryRaw<{ id: number }[]>`
        UPDATE "GuardiaDispositivo"
        SET "revocadoEn" = COALESCE("revocadoEn", now()), "archivadoEn" = COALESCE("archivadoEn", now())
        WHERE "id" = ${id} AND "companyId" = ${companyId} RETURNING "id"`;
      if (filas.length === 0) return false;
      await tx.$executeRaw`UPDATE "GuardiaSesion" SET "cerradaEn" = now() WHERE "dispositivoId" = ${id} AND "cerradaEn" IS NULL`;
      await tx.$executeRaw`DELETE FROM "GuardiaDispositivoCodigo" WHERE "companyId" = ${companyId} AND "dispositivoId" = ${id}`;
      return true;
    });
    if (!hecho) throw new NotFoundException('Celular no encontrado.');
    return { ok: true };
  }

  // ───────────────────────────── PIN ─────────────────────────────

  async pines(companyId: number) {
    return this.prisma.$queryRaw<{ cedula: string; nombre: string; creadoEn: Date; actualizadoEn: Date }[]>`
      SELECT "cedula", "nombre", "creadoEn", "actualizadoEn" FROM "GuardiaPin" WHERE "companyId" = ${companyId} ORDER BY lower("nombre")`;
  }

  /** Guardias con turno (7 días atrás a 31 adelante) en los puestos que usan la app, con si ya tienen PIN. */
  async guardiasParaPin(companyId: number) {
    const hoy = hoyEcuador();
    const desde = aISO(new Date(new Date(`${hoy}T00:00:00Z`).getTime() - 7 * 86_400_000));
    const hasta = aISO(new Date(new Date(`${hoy}T00:00:00Z`).getTime() + 31 * 86_400_000));
    const [turnos, pines] = await Promise.all([this.llegadas.turnosDelHorario(companyId, desde, hasta), this.pines(companyId)]);
    const conPin = new Set(pines.map((p) => p.cedula));
    const porCedula = new Map<string, { cedula: string; nombre: string; puestos: Set<string> }>();
    for (const t of turnos) {
      const c = normalizarCedula(t.cedula);
      const g = porCedula.get(c) ?? { cedula: c, nombre: t.nombre, puestos: new Set<string>() };
      g.puestos.add(t.puestoNombre);
      porCedula.set(c, g);
    }
    // Los guardias activos del listado propio de Operaciones (2026-12-08) también salen, aunque aún no tengan turno, para
    // poder darles su PIN antes del primer día. Si la tabla no existe todavía, se sigue sin ellos.
    try {
      const listado = await this.prisma.$queryRaw<{ cedula: string; nombre: string }[]>`
        SELECT "cedula", "nombre" FROM "OpGuardia" WHERE "companyId" = ${companyId} AND "activo" = true AND "areaOrg" = 'SEGURIDAD' AND "cedula" IS NOT NULL`;
      for (const g of listado) {
        const c = normalizarCedula(g.cedula);
        if (esCedulaConPin(c) && !porCedula.has(c)) porCedula.set(c, { cedula: c, nombre: g.nombre, puestos: new Set() });
      }
    } catch (err) {
      this.logger.warn(`No se pudo leer el listado de guardias para los PIN: ${(err as Error).message}`);
    }
    // Quien tiene PIN pero ya no tiene turno también sale (para poder quitárselo).
    for (const p of pines) if (!porCedula.has(p.cedula)) porCedula.set(p.cedula, { cedula: p.cedula, nombre: p.nombre, puestos: new Set() });
    return [...porCedula.values()]
      .map((g) => ({ cedula: g.cedula, nombre: g.nombre, puestos: [...g.puestos].sort((a, b) => a.localeCompare(b, 'es')), tienePin: conPin.has(g.cedula) }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }

  async crearPin(actor: ActorOficina, cedulaCruda: unknown, nombreCrudo: unknown, pinCrudo?: unknown) {
    const cedula = normalizarCedula(cedulaCruda);
    if (!esCedulaConPin(cedula)) throw new BadRequestException('Este guardia no tiene una cédula válida; corrígela en Personal antes de darle un PIN.');
    const nombre = texto(nombreCrudo, 150);
    if (!nombre) throw new BadRequestException('Falta el nombre del guardia.');
    const escrito = typeof pinCrudo === 'string' ? pinCrudo.trim() : '';
    if (escrito) {
      const motivo = motivoPinDebil(escrito);
      if (motivo) throw new BadRequestException(motivo);
    }
    const pin = escrito || generarPinSeguro();
    const pinHash = await hashearPin(pin);
    await this.prisma.$executeRaw`
      INSERT INTO "GuardiaPin" ("companyId", "cedula", "nombre", "pinHash", "creadoPor")
      VALUES (${actor.companyId}, ${cedula}, ${nombre}, ${pinHash}, ${actor.userId})
      ON CONFLICT ("companyId", "cedula") DO UPDATE SET "nombre" = EXCLUDED."nombre", "pinHash" = EXCLUDED."pinHash",
        "creadoPor" = EXCLUDED."creadoPor", "actualizadoEn" = now()`;
    await this.cerrarSesionesDe(actor.companyId, cedula);
    return { cedula, nombre, pin };
  }

  async quitarPin(companyId: number, cedulaCruda: string) {
    const cedula = normalizarCedula(cedulaCruda);
    const n = await this.prisma.$executeRaw`DELETE FROM "GuardiaPin" WHERE "companyId" = ${companyId} AND "cedula" = ${cedula}`;
    if (n === 0) throw new NotFoundException('Ese guardia no tiene PIN.');
    await this.cerrarSesionesDe(companyId, cedula);
    return { ok: true };
  }

  private async cerrarSesionesDe(companyId: number, cedula: string) {
    await this.prisma.$executeRaw`
      UPDATE "GuardiaSesion" SET "cerradaEn" = now() WHERE "companyId" = ${companyId} AND "cedula" = ${cedula} AND "cerradaEn" IS NULL`;
  }

  // ───────────────────────────── Puestos, rondas y consignas ─────────────────────────────

  async puestos(companyId: number) {
    const base = await this.llegadas.puestosConUbicacion(companyId);
    const [config, puntos, consignas] = await Promise.all([
      this.prisma.$queryRaw<{ puestoId: number; visitas: boolean; vehiculos: boolean; rondasCadaMin: number | null }[]>`
        SELECT "puestoId", "visitas", "vehiculos", "rondasCadaMin" FROM "GuardiaPuestoConfig" WHERE "companyId" = ${companyId}`,
      this.prisma.$queryRaw<{ puestoId: number; n: number }[]>`
        SELECT "puestoId", COUNT(*)::int AS "n" FROM "GuardiaPuntoRonda" WHERE "companyId" = ${companyId} AND "activo" GROUP BY "puestoId"`,
      this.prisma.$queryRaw<{ puestoId: number; n: number }[]>`
        SELECT "puestoId", COUNT(*)::int AS "n" FROM "GuardiaConsigna" WHERE "companyId" = ${companyId} AND "activa" GROUP BY "puestoId"`,
    ]);
    const cfg = new Map(config.map((c) => [c.puestoId, c]));
    const np = new Map(puntos.map((p) => [p.puestoId, p.n]));
    const nc = new Map(consignas.map((p) => [p.puestoId, p.n]));
    return base
      .map((p) => ({
        puestoId: p.puestoId, puestoNombre: p.puestoNombre, entidadNombre: p.entidadNombre, contratoNumero: p.contratoNumero,
        controlActivoDesde: p.controlActivoDesde, visitas: !!cfg.get(p.puestoId)?.visitas, vehiculos: !!cfg.get(p.puestoId)?.vehiculos,
        rondasCadaMin: cfg.get(p.puestoId)?.rondasCadaMin ?? null, puntos: np.get(p.puestoId) ?? 0, consignasActivas: nc.get(p.puestoId) ?? 0,
      }))
      .sort((a, b) => Number(!a.controlActivoDesde) - Number(!b.controlActivoDesde) || a.puestoNombre.localeCompare(b.puestoNombre, 'es'));
  }

  async guardarModulos(companyId: number, puestoId: number, dto: { visitas?: unknown; vehiculos?: unknown; rondasCadaMin?: unknown }) {
    await this.puestoDeLaEmpresa(companyId, puestoId);
    const cada = dto.rondasCadaMin == null || dto.rondasCadaMin === '' ? null : Number(dto.rondasCadaMin);
    if (cada != null && (!Number.isInteger(cada) || cada < 5 || cada > 1440)) throw new BadRequestException('La frecuencia de ronda va de 5 a 1440 minutos.');
    await this.prisma.$executeRaw`
      INSERT INTO "GuardiaPuestoConfig" ("puestoId", "companyId", "visitas", "vehiculos", "rondasCadaMin", "actualizadoEn")
      VALUES (${puestoId}, ${companyId}, ${dto.visitas === true}, ${dto.vehiculos === true}, ${cada}, now())
      ON CONFLICT ("puestoId") DO UPDATE SET "visitas" = EXCLUDED."visitas", "vehiculos" = EXCLUDED."vehiculos",
        "rondasCadaMin" = EXCLUDED."rondasCadaMin", "actualizadoEn" = now()
      WHERE "GuardiaPuestoConfig"."companyId" = ${companyId}`;
    return (await this.puestos(companyId)).find((p) => p.puestoId === puestoId);
  }

  async puntos(companyId: number, puestoId: number) {
    await this.puestoDeLaEmpresa(companyId, puestoId);
    return this.prisma.$queryRaw`
      SELECT "id", "puestoId", "nombre", "codigo", "latitud", "longitud", "radioM", "orden", "activo" FROM "GuardiaPuntoRonda"
      WHERE "companyId" = ${companyId} AND "puestoId" = ${puestoId} AND "activo" ORDER BY "orden", "id"`;
  }

  private datosPunto(dto: { nombre?: unknown; latitud?: unknown; longitud?: unknown; radioM?: unknown }) {
    const lat = dto.latitud == null || dto.latitud === '' ? null : coordenada(Number(dto.latitud), 90);
    const lon = dto.longitud == null || dto.longitud === '' ? null : coordenada(Number(dto.longitud), 180);
    if ((lat == null) !== (lon == null)) throw new BadRequestException('Escribe la latitud y la longitud, o deja las dos vacías.');
    const radio = dto.radioM == null || dto.radioM === '' ? 50 : Number(dto.radioM);
    if (!Number.isInteger(radio) || radio < 5 || radio > 2000) throw new BadRequestException('El radio va de 5 a 2000 metros.');
    return { lat, lon, radio };
  }

  async crearPunto(companyId: number, puestoId: number, dto: { nombre?: unknown; latitud?: unknown; longitud?: unknown; radioM?: unknown }) {
    await this.puestoDeLaEmpresa(companyId, puestoId);
    const nombre = texto(dto.nombre, 80);
    if (!nombre) throw new BadRequestException('Escribe el nombre del punto.');
    const { lat, lon, radio } = this.datosPunto(dto);
    for (let i = 0; i < 6; i++) {
      try {
        const filas = await this.prisma.$queryRaw<{ id: number }[]>`
          INSERT INTO "GuardiaPuntoRonda" ("companyId", "puestoId", "nombre", "codigo", "latitud", "longitud", "radioM", "orden")
          VALUES (${companyId}, ${puestoId}, ${nombre}, ${generarCodigoPunto()}, ${lat}, ${lon}, ${radio},
            (SELECT COALESCE(MAX("orden"), 0) + 1 FROM "GuardiaPuntoRonda" WHERE "companyId" = ${companyId} AND "puestoId" = ${puestoId}))
          RETURNING "id"`;
        return this.punto(companyId, filas[0].id);
      } catch (err) {
        this.logger.warn(`Código de punto repetido, se genera otro: ${(err as Error).message}`);
      }
    }
    throw new BadRequestException('No se pudo crear el punto. Inténtalo de nuevo.');
  }

  private async punto(companyId: number, id: number) {
    const f = (await this.prisma.$queryRaw<Record<string, unknown>[]>`
      SELECT "id", "puestoId", "nombre", "codigo", "latitud", "longitud", "radioM", "orden", "activo" FROM "GuardiaPuntoRonda"
      WHERE "id" = ${id} AND "companyId" = ${companyId}`)[0];
    if (!f) throw new NotFoundException('Punto no encontrado.');
    return f;
  }

  async editarPunto(companyId: number, id: number, dto: { nombre?: unknown; latitud?: unknown; longitud?: unknown; radioM?: unknown; activo?: unknown }) {
    const actual = await this.punto(companyId, id);
    const nombre = dto.nombre !== undefined ? texto(dto.nombre, 80) : (actual.nombre as string);
    if (!nombre) throw new BadRequestException('Escribe el nombre del punto.');
    const { lat, lon, radio } = this.datosPunto({
      latitud: dto.latitud !== undefined ? dto.latitud : actual.latitud,
      longitud: dto.longitud !== undefined ? dto.longitud : actual.longitud,
      radioM: dto.radioM !== undefined ? dto.radioM : actual.radioM,
    });
    const activo = dto.activo !== undefined ? dto.activo === true : (actual.activo as boolean);
    await this.prisma.$executeRaw`
      UPDATE "GuardiaPuntoRonda" SET "nombre" = ${nombre}, "latitud" = ${lat}, "longitud" = ${lon}, "radioM" = ${radio}, "activo" = ${activo}
      WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return this.punto(companyId, id);
  }

  /** Quitar = desactivar (las rondas ya marcadas siguen mostrando el nombre del punto). */
  async quitarPunto(companyId: number, id: number) {
    await this.punto(companyId, id);
    await this.prisma.$executeRaw`UPDATE "GuardiaPuntoRonda" SET "activo" = false WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    return { ok: true };
  }

  async consignas(companyId: number, puestoId?: number) {
    const filas = await this.prisma.$queryRaw<{ id: number; puestoId: number; titulo: string; texto: string; tipo: string; desde: Date | null; hasta: Date | null; activa: boolean; creadoPorNombre: string; creadoEn: Date }[]>`
      SELECT "id", "puestoId", "titulo", "texto", "tipo", "desde", "hasta", "activa", "creadoPorNombre", "creadoEn" FROM "GuardiaConsigna"
      WHERE "companyId" = ${companyId} ${puestoId ? Prisma.sql`AND "puestoId" = ${puestoId}` : Prisma.empty}
      ORDER BY "activa" DESC, "creadoEn" DESC`;
    const ids = filas.map((f) => f.id);
    const lect = ids.length
      ? await this.prisma.$queryRaw<{ consignaId: number; cedula: string; nombre: string; leidaEn: Date }[]>`
          SELECT "consignaId", "cedula", "nombre", "leidaEn" FROM "GuardiaConsignaLectura" WHERE "companyId" = ${companyId} AND "consignaId" IN (${Prisma.join(ids)})
          ORDER BY "leidaEn"`
      : [];
    return filas.map((f) => ({
      ...f, desde: iso(f.desde), hasta: iso(f.hasta), creadoEn: f.creadoEn.toISOString(),
      lecturas: lect.filter((l) => l.consignaId === f.id).map((l) => ({ cedula: l.cedula, nombre: l.nombre, leidaEn: l.leidaEn.toISOString() })),
    }));
  }

  private datosConsigna(dto: { titulo?: unknown; texto?: unknown; tipo?: unknown; desde?: unknown; hasta?: unknown }) {
    const titulo = texto(dto.titulo, 120);
    const cuerpo = texto(dto.texto, 3000);
    if (!titulo) throw new BadRequestException('Escribe el título de la consigna.');
    if (!cuerpo) throw new BadRequestException('Escribe el texto de la consigna.');
    const tipo = dto.tipo === 'EVENTUAL' ? 'EVENTUAL' : 'FIJA';
    const fecha = (v: unknown) => {
      if (v == null || v === '') return null;
      const d = new Date(String(v));
      if (Number.isNaN(d.getTime())) throw new BadRequestException('Revisa las fechas de la consigna.');
      return d;
    };
    const desde = tipo === 'EVENTUAL' ? fecha(dto.desde) : null;
    const hasta = tipo === 'EVENTUAL' ? fecha(dto.hasta) : null;
    if (tipo === 'EVENTUAL' && !hasta) throw new BadRequestException('Una consigna eventual necesita fecha «hasta».');
    if (desde && hasta && desde > hasta) throw new BadRequestException('La fecha «desde» no puede ser posterior a «hasta».');
    return { titulo, cuerpo, tipo, desde, hasta };
  }

  async crearConsigna(actor: ActorOficina, dto: { puestoId?: unknown; titulo?: unknown; texto?: unknown; tipo?: unknown; desde?: unknown; hasta?: unknown }) {
    const puestoId = Number(dto.puestoId);
    if (!Number.isInteger(puestoId)) throw new BadRequestException('Elige el puesto.');
    await this.puestoDeLaEmpresa(actor.companyId, puestoId);
    const c = this.datosConsigna(dto);
    const filas = await this.prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO "GuardiaConsigna" ("companyId", "puestoId", "titulo", "texto", "tipo", "desde", "hasta", "creadoPorId", "creadoPorNombre")
      VALUES (${actor.companyId}, ${puestoId}, ${c.titulo}, ${c.cuerpo}, ${c.tipo}, ${c.desde}, ${c.hasta}, ${actor.userId}, ${actor.nombre})
      RETURNING "id"`;
    return (await this.consignas(actor.companyId)).find((x) => x.id === filas[0].id);
  }

  async editarConsigna(actor: ActorOficina, id: number, dto: { puestoId?: unknown; titulo?: unknown; texto?: unknown; tipo?: unknown; desde?: unknown; hasta?: unknown; activa?: unknown }) {
    const actual = (await this.consignas(actor.companyId)).find((x) => x.id === id);
    if (!actual) throw new NotFoundException('Consigna no encontrada.');
    const c = this.datosConsigna({
      titulo: dto.titulo ?? actual.titulo, texto: dto.texto ?? actual.texto, tipo: dto.tipo ?? actual.tipo,
      desde: dto.desde !== undefined ? dto.desde : actual.desde, hasta: dto.hasta !== undefined ? dto.hasta : actual.hasta,
    });
    const activa = dto.activa !== undefined ? dto.activa === true : actual.activa;
    const cambioTexto = c.titulo !== actual.titulo || c.cuerpo !== actual.texto;
    await this.prisma.$executeRaw`
      UPDATE "GuardiaConsigna" SET "titulo" = ${c.titulo}, "texto" = ${c.cuerpo}, "tipo" = ${c.tipo}, "desde" = ${c.desde}, "hasta" = ${c.hasta},
        "activa" = ${activa}, "actualizadoEn" = now() WHERE "id" = ${id} AND "companyId" = ${actor.companyId}`;
    // Si cambió lo que dice, todos la vuelven a leer.
    if (cambioTexto) await this.prisma.$executeRaw`DELETE FROM "GuardiaConsignaLectura" WHERE "consignaId" = ${id} AND "companyId" = ${actor.companyId}`;
    return (await this.consignas(actor.companyId)).find((x) => x.id === id);
  }

  async archivarConsigna(companyId: number, id: number) {
    const n = await this.prisma.$executeRaw`UPDATE "GuardiaConsigna" SET "activa" = false, "actualizadoEn" = now() WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (n === 0) throw new NotFoundException('Consigna no encontrada.');
    return { ok: true };
  }

  // ───────────────────────────── Hoy ─────────────────────────────

  async hoy(companyId: number, fechaQ?: string) {
    const fecha = fechaQ ?? hoyEcuador();
    const ahora = new Date();
    const esHoy = fecha === hoyEcuador();
    const [turnos, llegadas, faltas, tolerancia, activos] = await Promise.all([
      this.llegadas.turnosDelHorario(companyId, fecha, fecha),
      this.llegadas.llegadasDe(companyId, fecha, fecha),
      this.llegadas.faltasDe(companyId, fecha, fecha),
      this.llegadas.tolerancia(companyId),
      this.llegadas.puestosActivos(companyId),
    ]);
    const puestoIds = [...activos.keys()];
    if (puestoIds.length === 0) return { fecha, puestos: [] };
    const [ubic, regs, alertas, config, consignas, lecturas] = await Promise.all([
      this.llegadas.ubicaciones(companyId, puestoIds),
      this.app.registrosDe(companyId, Prisma.sql`"puestoId" IN (${Prisma.join(puestoIds)}) AND "fecha" = ${fecha}::date ORDER BY "horaCelular" DESC, "id" DESC`),
      this.prisma.$queryRaw<{ puestoId: number; n: number }[]>`
        SELECT "puestoId", COUNT(*)::int AS "n" FROM "GuardiaAlerta" WHERE "companyId" = ${companyId} AND "estado" <> 'CERRADA' GROUP BY "puestoId"`,
      this.prisma.$queryRaw<{ puestoId: number; rondasCadaMin: number | null }[]>`
        SELECT "puestoId", "rondasCadaMin" FROM "GuardiaPuestoConfig" WHERE "companyId" = ${companyId}`,
      this.prisma.$queryRaw<{ id: number; puestoId: number }[]>`
        SELECT "id", "puestoId" FROM "GuardiaConsigna" WHERE "companyId" = ${companyId} AND "activa"
          AND ("tipo" = 'FIJA' OR "hasta" IS NULL OR "hasta" >= ${ahora})`,
      this.prisma.$queryRaw<{ consignaId: number; cedula: string }[]>`
        SELECT "consignaId", "cedula" FROM "GuardiaConsignaLectura" WHERE "companyId" = ${companyId}`,
    ]);
    const nAlertas = new Map(alertas.map((a) => [a.puestoId, a.n]));
    const cadaMin = new Map(config.map((c) => [c.puestoId, c.rondasCadaMin]));
    const leidas = new Set(lecturas.map((l) => `${l.consignaId}|${l.cedula}`));
    const entregas = new Set(regs.filter((r) => r.tipo === 'ENTREGA_TURNO').map((r) => `${r.puestoId}|${r.cedula}`));

    const puestos = puestoIds.map((puestoId) => {
      const u = ubic.get(puestoId);
      const guardias = turnos
        .filter((t) => t.puestoId === puestoId)
        .map((t) => {
          const k = `${t.puestoId}|${t.cedula}|${t.fecha}`;
          const l = llegadas.get(k);
          const { estado } = estadoDeLlegada({
            fecha: t.fecha, horaInicio: t.horaInicio, horaFin: t.horaFin, marcadaEn: l?.marcadaEn ?? null, conFalta: faltas.has(k), toleranciaMin: tolerancia, ahora,
          });
          return {
            cedula: t.cedula, nombre: t.nombre, horaInicio: t.horaInicio, horaFin: t.horaFin, estadoLlegada: estado,
            llegadaHora: l ? horaEcuador(l.marcadaEn) : null, salidaHora: l?.salidaEn ? horaEcuador(l.salidaEn) : null,
            dentroDelRadio: l && l.distanciaM != null && u ? l.distanciaM <= u.radioM : null, sinUbicacion: !!l?.sinUbicacion,
            entregoTurno: entregas.has(`${puestoId}|${t.cedula}`),
            _enTurno: !!l && !l.salidaEn, _llegada: l?.marcadaEn ?? null,
          };
        });
      const delPuesto = regs.filter((r) => r.puestoId === puestoId);
      const visibles = delPuesto.filter((r) => r.tipo !== 'CONSIGNA_LEIDA');
      const u0 = visibles[0];
      const rondas = delPuesto.filter((r) => r.tipo === 'RONDA');
      const minutosDesdeRonda = esHoy && rondas[0] ? Math.round((ahora.getTime() - rondas[0].horaCelular.getTime()) / 60000) : null;
      const cada = cadaMin.get(puestoId) ?? null;
      const enTurno = guardias.filter((g) => g._enTurno);
      const desdeLlegada = enTurno.length ? Math.round((ahora.getTime() - Math.min(...enTurno.map((g) => g._llegada!.getTime()))) / 60000) : null;
      const rondaAtrasada = esHoy && !!cada && enTurno.length > 0 && (minutosDesdeRonda != null ? minutosDesdeRonda > cada : (desdeLlegada ?? 0) > cada);
      const cons = consignas.filter((c) => c.puestoId === puestoId);
      const llegaron = guardias.filter((g) => g.llegadaHora);
      const consignasSinLeer = cons.filter((c) => llegaron.some((g) => !leidas.has(`${c.id}|${normalizarCedula(g.cedula)}`) && !leidas.has(`${c.id}|${g.cedula}`))).length;
      return {
        puestoId,
        guardias: guardias.map(({ _enTurno, _llegada, ...g }) => g),
        ultimo: u0 ? { tipo: u0.tipo, resumen: vistaRegistro(u0).resumen, hora: horaEcuador(u0.horaCelular), urgente: u0.urgente } : null,
        novedadesHoy: delPuesto.filter((r) => r.tipo === 'NOVEDAD').length,
        rondasHoy: rondas.length,
        minutosDesdeRonda,
        rondaAtrasada,
        alertasAbiertas: nAlertas.get(puestoId) ?? 0,
        consignasSinLeer,
      };
    });
    return { fecha, puestos };
  }

  // ───────────────────────────── Bitácora digital y fotos ─────────────────────────────

  async bitacora(companyId: number, puestoId: number, fecha: string) {
    const p = await this.puestoDeLaEmpresa(companyId, puestoId);
    const [regs, alertas, celulares] = await Promise.all([
      this.app.registrosDe(companyId, Prisma.sql`"puestoId" = ${puestoId} AND "fecha" = ${fecha}::date ORDER BY "horaCelular", "id"`),
      this.alertasDe(companyId, Prisma.sql`a."puestoId" = ${puestoId} AND r."fecha" = ${fecha}::date`),
      this.prisma.$queryRaw<{ id: number; nombre: string }[]>`SELECT "id", "nombre" FROM "GuardiaDispositivo" WHERE "companyId" = ${companyId}`,
    ]);
    const cel = new Map(celulares.map((c) => [c.id, c.nombre]));
    return {
      puestoId, puestoNombre: p.nombre, entidadNombre: p.contrato.entidad.nombre, fecha,
      registros: regs.map((r: FilaRegistro) => ({
        ...vistaRegistro(r), cedula: r.cedula, horaCelular: r.horaCelular.toISOString(), recibidoEn: r.recibidoEn.toISOString(),
        latitud: r.latitud, longitud: r.longitud, distanciaM: r.distanciaM != null ? Math.round(r.distanciaM) : null, datos: r.datos,
        celularNombre: r.dispositivoId ? (cel.get(r.dispositivoId) ?? null) : null,
      })),
      alertas,
    };
  }

  async foto(companyId: number, id: number) {
    const f = (await this.prisma.$queryRaw<{ fotoKey: string | null }[]>`
      SELECT "fotoKey" FROM "GuardiaRegistro" WHERE "id" = ${id} AND "companyId" = ${companyId}`)[0];
    if (!f?.fotoKey) throw new NotFoundException('Este registro no tiene foto.');
    const tipo = f.fotoKey.endsWith('.png') ? 'image/png' : 'image/jpeg';
    const buffer = await readStoredFile(this.prisma, f.fotoKey, path.join(process.cwd(), 'uploads', ...f.fotoKey.split('/')), tipo);
    if (!buffer) throw new NotFoundException('No se encontró la foto.');
    return { buffer, tipo };
  }

  // ───────────────────────────── Alertas ─────────────────────────────

  private async alertasDe(companyId: number, where: Prisma.Sql) {
    const filas = await this.prisma.$queryRaw<(FilaAlerta & { puestoNombre: string; entidadNombre: string })[]>`
      SELECT a."id", a."tipo", a."estado", a."puestoId", a."cedula", a."guardiaNombre", a."creadaEn", a."recibidaEn", a."latitud", a."longitud",
             a."texto", a."atendidaPorNombre", a."atendidaEn", a."cerradaPorNombre", a."cerradaEn", a."notaCierre",
             p."nombre" AS "puestoNombre", e."nombre" AS "entidadNombre"
      FROM "GuardiaAlerta" a
      JOIN "GuardiaRegistro" r ON r."id" = a."registroId"
      JOIN "CPPuestoServicio" p ON p."id" = a."puestoId"
      JOIN "CPContrato" c ON c."id" = p."contratoId"
      JOIN "CPEntidadPublica" e ON e."id" = c."entidadId"
      WHERE a."companyId" = ${companyId} AND ${where}
      ORDER BY a."creadaEn" DESC`;
    return filas.map((a) => ({
      ...a, creadaEn: a.creadaEn.toISOString(), recibidaEn: a.recibidaEn.toISOString(), atendidaEn: iso(a.atendidaEn), cerradaEn: iso(a.cerradaEn),
    }));
  }

  alertasAbiertas(companyId: number) {
    return this.alertasDe(companyId, Prisma.sql`a."estado" <> 'CERRADA'`);
  }

  async atender(actor: ActorOficina, id: number) {
    const n = await this.prisma.$executeRaw`
      UPDATE "GuardiaAlerta" SET "estado" = 'ATENDIENDO', "atendidaPorId" = ${actor.userId}, "atendidaPorNombre" = ${actor.nombre}, "atendidaEn" = now()
      WHERE "id" = ${id} AND "companyId" = ${actor.companyId} AND "estado" = 'ABIERTA'`;
    const a = (await this.alertasDe(actor.companyId, Prisma.sql`a."id" = ${id}`))[0];
    if (!a) throw new NotFoundException('Alerta no encontrada.');
    if (n === 0 && a.estado === 'CERRADA') throw new ConflictException('Esta alerta ya fue cerrada.');
    return a;
  }

  async cerrar(actor: ActorOficina, id: number, notaCruda: unknown) {
    const nota = texto(notaCruda, 1000);
    if (nota.length < 3) throw new BadRequestException('Escribe qué se hizo con la alerta antes de cerrarla.');
    const n = await this.prisma.$executeRaw`
      UPDATE "GuardiaAlerta" SET "estado" = 'CERRADA', "cerradaPorId" = ${actor.userId}, "cerradaPorNombre" = ${actor.nombre}, "cerradaEn" = now(),
        "notaCierre" = ${nota},
        "atendidaPorId" = COALESCE("atendidaPorId", ${actor.userId}), "atendidaPorNombre" = COALESCE("atendidaPorNombre", ${actor.nombre}),
        "atendidaEn" = COALESCE("atendidaEn", now())
      WHERE "id" = ${id} AND "companyId" = ${actor.companyId} AND "estado" <> 'CERRADA'`;
    const a = (await this.alertasDe(actor.companyId, Prisma.sql`a."id" = ${id}`))[0];
    if (!a) throw new NotFoundException('Alerta no encontrada.');
    if (n === 0) throw new ConflictException('Esta alerta ya estaba cerrada.');
    return a;
  }
}
