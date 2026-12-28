import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import * as path from 'path';
import { PrismaService } from '../../../prisma/prisma.service';
import { PermissionsService } from '../../permissions/permissions.service';
import { SupervisoresService } from './supervisores.service';
import { deleteStoredFile, readStoredFile, saveStoredFile } from '../../../common/utils/stored-file.util';
import {
  CrearCronogramaDto,
  EditarPuntoDto,
  ListarVisitasQueryDto,
  RegistrarVisitaDto,
} from './dto/supervision.dto';
import {
  JORNADA_POR_DEFECTO,
  MAX_DIAS_CRONOGRAMA,
  diasDelRango,
  diasSinVisita,
  estadoDelDia,
  fechaDeVisitaNoPermitida,
  horaValida,
  resumirCumplimiento,
  coordenadasValidas,
  estadoDeUbicacion,
  RADIO_VISITA_DEFECTO_M,
  RADIO_VISITA_MIN_M,
  RADIO_VISITA_MAX_M,
  DIAS_AVISO_DEFECTO,
  DIAS_AVISO_MIN,
  DIAS_AVISO_MAX,
  type EstadoDia,
  type EstadoUbicacion,
} from './supervision.util';

export interface ActorSupervision {
  userId: number;
  role: string;
  companyId: number;
  nombre: string;
}

const SECCION = 'OPERACIONES';
const TIPOS_FOTO: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_FOTO_BYTES = 8 * 1024 * 1024;
const DIR_FOTOS = path.resolve(process.cwd(), 'uploads', 'contratacion-publica', 'supervision');

const aFecha = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const aIso = (d: Date) => d.toISOString().slice(0, 10);
/** Ecuador es UTC-5 todo el año. */
const ahoraEcuador = () => new Date(Date.now() - 5 * 3_600_000);
const hoyEcuador = () => ahoraEcuador().toISOString().slice(0, 10);
const horaEcuador = () => ahoraEcuador().toISOString().slice(11, 16);
const rutaLocalFoto = (key: string) => path.join(DIR_FOTOS, path.basename(key));

@Injectable()
export class SupervisionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly supervisores: SupervisoresService,
  ) {}

  // ------------------------------------------------------------------ quién puede registrar

  /**
   * Permiso propio del supervisor (2026-12-15): quien tiene ESCRITURA en Operaciones registra visitas a cualquier puesto; un
   * supervisor del padrón con su usuario enlazado solo necesita VER Operaciones y registra visitas únicamente de SUS puestos
   * (los fijos o los de un cronograma donde figura). Así no se le da escritura en contratos, horarios ni el resto de Operaciones.
   */
  async puedeEscribir(actor: ActorSupervision): Promise<boolean> {
    return this.permissions.hasSectionAccess({ userId: actor.userId, role: actor.role, companyId: actor.companyId }, SECCION, 'write');
  }

  /** La ficha de supervisor enlazada a este usuario (o null). */
  supervisorDe(actor: ActorSupervision) {
    return this.supervisores.deUsuario(actor.companyId, actor.userId);
  }

  async exigirRegistrar(actor: ActorSupervision): Promise<{ escribe: boolean; guardiaId: number | null }> {
    const mio = await this.supervisorDe(actor);
    if (await this.puedeEscribir(actor)) return { escribe: true, guardiaId: mio?.id ?? null };
    if (!mio) {
      throw new ForbiddenException('Para registrar visitas tu usuario debe estar enlazado a tu ficha de supervisor (Supervisión → Supervisores).');
    }
    return { escribe: false, guardiaId: mio.id };
  }

  /** Puestos que un supervisor atiende: los fijos, o los puntos de un cronograma de estos días donde figura. */
  private async puestosDelSupervisor(actor: ActorSupervision, guardiaId: number | null): Promise<Set<number>> {
    const fijos = guardiaId
      ? await this.prisma.$queryRaw<{ puestoId: number }[]>`
          SELECT "puestoId" FROM "CPSupervisorPuesto" WHERE "companyId" = ${actor.companyId} AND "opGuardiaId" = ${guardiaId}`
      : [];
    const hoy = hoyEcuador();
    const desde = aIso(new Date(aFecha(hoy).getTime() - 5 * 86_400_000));
    const puntos = await this.prisma.$queryRaw<{ puestoId: number }[]>`
      SELECT p."puestoId" FROM "CPSupervisionPunto" p JOIN "CPSupervisionCronograma" c ON c."id" = p."cronogramaId"
       WHERE c."companyId" = ${actor.companyId} AND c."fechaFin" >= ${desde}::date AND c."fechaInicio" <= ${hoy}::date
         AND (p."supervisorUserId" = ${actor.userId} OR (${guardiaId}::int IS NOT NULL AND p."supervisorGuardiaId" = ${guardiaId}::int))`;
    return new Set([...fijos, ...puntos].map((x) => x.puestoId));
  }

  // ------------------------------------------------------------------ ajustes

  async config(companyId: number) {
    const f = await this.prisma.$queryRaw<{ radioM: number; diasSinVisita: number; avisosActivos: boolean }[]>`
      SELECT "radioM", "diasSinVisita", "avisosActivos" FROM "CPSupervisionConfig" WHERE "companyId" = ${companyId}`;
    return {
      radioM: f[0]?.radioM ?? RADIO_VISITA_DEFECTO_M,
      diasSinVisita: f[0]?.diasSinVisita ?? DIAS_AVISO_DEFECTO,
      avisosActivos: f[0]?.avisosActivos ?? true,
      radioPorDefecto: RADIO_VISITA_DEFECTO_M,
      radioMin: RADIO_VISITA_MIN_M,
      radioMax: RADIO_VISITA_MAX_M,
      diasMin: DIAS_AVISO_MIN,
      diasMax: DIAS_AVISO_MAX,
    };
  }

  async guardarConfig(companyId: number, dto: { radioM?: number; diasSinVisita?: number; avisosActivos?: boolean }) {
    const actual = await this.config(companyId);
    const radioM = dto.radioM ?? actual.radioM;
    const dias = dto.diasSinVisita ?? actual.diasSinVisita;
    if (!Number.isInteger(radioM) || radioM < RADIO_VISITA_MIN_M || radioM > RADIO_VISITA_MAX_M) {
      throw new BadRequestException(`El radio debe estar entre ${RADIO_VISITA_MIN_M} y ${RADIO_VISITA_MAX_M} metros.`);
    }
    if (!Number.isInteger(dias) || dias < DIAS_AVISO_MIN || dias > DIAS_AVISO_MAX) {
      throw new BadRequestException(`Los días sin visita deben estar entre ${DIAS_AVISO_MIN} y ${DIAS_AVISO_MAX}.`);
    }
    const avisos = dto.avisosActivos ?? actual.avisosActivos;
    await this.prisma.$executeRaw`
      INSERT INTO "CPSupervisionConfig" ("companyId", "radioM", "diasSinVisita", "avisosActivos", "updatedAt") VALUES (${companyId}, ${radioM}, ${dias}, ${avisos}, NOW())
      ON CONFLICT ("companyId") DO UPDATE SET "radioM" = EXCLUDED."radioM", "diasSinVisita" = EXCLUDED."diasSinVisita",
        "avisosActivos" = EXCLUDED."avisosActivos", "updatedAt" = NOW()`;
    return this.config(companyId);
  }

  // ------------------------------------------------------------------ cronogramas

  async listarCronogramas(companyId: number, contratoId?: number) {
    const crons = await this.prisma.cPSupervisionCronograma.findMany({
      where: { companyId, ...(contratoId ? { contratoId } : {}) },
      orderBy: [{ fechaInicio: 'desc' }, { id: 'desc' }],
      include: { puntos: { select: { id: true, supervisorUserId: true, supervisorNombre: true } } },
      take: 200,
    });
    const contratos = await this.contratosPorId(companyId, crons.map((c) => c.contratoId));
    return crons.map((c) => ({
      id: c.id,
      contratoId: c.contratoId,
      contratoNumero: contratos.get(c.contratoId)?.numero ?? `#${c.contratoId}`,
      entidadNombre: contratos.get(c.contratoId)?.entidad ?? '',
      fechaInicio: aIso(c.fechaInicio),
      fechaFin: aIso(c.fechaFin),
      puntos: c.puntos.length,
      sinSupervisor: c.puntos.filter((p) => !p.supervisorUserId && !p.supervisorNombre?.trim()).length,
    }));
  }

  async crearCronograma(actor: ActorSupervision, dto: CrearCronogramaDto) {
    const contrato = await this.prisma.cPContrato.findFirst({
      where: { id: dto.contratoId, companyId: actor.companyId },
      include: { puestos: { orderBy: { nombre: 'asc' } } },
    });
    if (!contrato) throw new NotFoundException('Contrato no encontrado');
    const inicio = dto.fechaInicio.slice(0, 10);
    const fin = dto.fechaFin.slice(0, 10);
    if (fin < inicio) throw new BadRequestException('La fecha de fin no puede ser anterior a la de inicio.');
    const dias = diasDelRango(inicio, fin);
    if (dias.length > MAX_DIAS_CRONOGRAMA) {
      throw new BadRequestException(`Un cronograma cubre como máximo ${MAX_DIAS_CRONOGRAMA} días.`);
    }
    if (contrato.puestos.length === 0) {
      throw new BadRequestException('Este contrato no tiene puestos: crea primero los puestos de servicio.');
    }
    const solapado = await this.prisma.cPSupervisionCronograma.findFirst({
      where: { companyId: actor.companyId, contratoId: dto.contratoId, fechaInicio: { lte: aFecha(fin) }, fechaFin: { gte: aFecha(inicio) } },
    });
    if (solapado) {
      throw new BadRequestException(
        `Ya hay un cronograma de este contrato que se cruza con esas fechas (del ${aIso(solapado.fechaInicio)} al ${aIso(solapado.fechaFin)}).`,
      );
    }

    // El supervisor y la jornada de cada punto se heredan del cronograma anterior del contrato.
    const anterior = await this.prisma.cPSupervisionCronograma.findFirst({
      where: { companyId: actor.companyId, contratoId: dto.contratoId },
      orderBy: { fechaFin: 'desc' },
      include: { puntos: true },
    });
    const previos = new Map((anterior?.puntos ?? []).map((p) => [p.puestoId, p]));
    // La asignación fija (Supervisión → Supervisores) manda; donde no hay, se hereda del cronograma anterior.
    const propuestos = await this.supervisores.supervisoresDeContrato(actor.companyId, dto.contratoId);
    const guardiaPrevio = anterior
      ? new Map(
          (await this.prisma.$queryRaw<{ puestoId: number; g: number | null }[]>`
            SELECT "puestoId", "supervisorGuardiaId" AS g FROM "CPSupervisionPunto" WHERE "cronogramaId" = ${anterior.id}`).map((r) => [r.puestoId, r.g]),
        )
      : new Map<number, number | null>();

    const creado = await this.prisma.cPSupervisionCronograma.create({
      data: {
        companyId: actor.companyId,
        contratoId: dto.contratoId,
        fechaInicio: aFecha(inicio),
        fechaFin: aFecha(fin),
        creadoPorId: actor.userId,
        creadoPorNombre: actor.nombre,
        puntos: {
          create: contrato.puestos.map((p, i) => {
            const prev = previos.get(p.id);
            const fijo = propuestos.get(p.id);
            return {
              puestoId: p.id,
              puestoNombre: p.nombre,
              supervisorUserId: fijo ? fijo.userId : (prev?.supervisorUserId ?? null),
              supervisorNombre: fijo ? fijo.nombre : (prev?.supervisorNombre ?? null),
              jornada: prev?.jornada ?? JORNADA_POR_DEFECTO,
              orden: i,
              // Por defecto se planea visitar todos los días (como el cronograma que ya usan); se ajusta después.
              dias: { create: dias.map((f) => ({ fecha: aFecha(f) })) },
            };
          }),
        },
      },
    });
    for (const p of contrato.puestos) {
      const g = propuestos.get(p.id)?.guardiaId ?? (propuestos.has(p.id) ? null : (guardiaPrevio.get(p.id) ?? null));
      if (g) {
        await this.prisma.$executeRaw`
          UPDATE "CPSupervisionPunto" SET "supervisorGuardiaId" = ${g} WHERE "cronogramaId" = ${creado.id} AND "puestoId" = ${p.id}`;
      }
    }
    return this.obtener(creado.id, actor.companyId);
  }

  /** Vista previa para «Nuevo cronograma»: cuántos puestos del contrato ya traen supervisor fijo. */
  async propuestaDeContrato(companyId: number, contratoId: number) {
    const contrato = await this.prisma.cPContrato.findFirst({ where: { id: contratoId, companyId }, select: { id: true, puestos: { select: { id: true } } } });
    if (!contrato) throw new NotFoundException('Contrato no encontrado');
    const propuestos = await this.supervisores.supervisoresDeContrato(companyId, contratoId);
    const porSupervisor = new Map<number, { nombre: string; puestos: number }>();
    for (const p of contrato.puestos) {
      const t = propuestos.get(p.id);
      if (!t) continue;
      const x = porSupervisor.get(t.guardiaId) ?? { nombre: t.nombre, puestos: 0 };
      x.puestos++;
      porSupervisor.set(t.guardiaId, x);
    }
    return {
      puestos: contrato.puestos.length,
      conSupervisorFijo: contrato.puestos.filter((p) => propuestos.has(p.id)).length,
      supervisores: [...porSupervisor.values()].sort((a, b) => a.nombre.localeCompare(b.nombre)),
    };
  }

  async obtener(id: number, companyId: number) {
    const c = await this.prisma.cPSupervisionCronograma.findFirst({
      where: { id, companyId },
      include: { puntos: { orderBy: [{ orden: 'asc' }, { id: 'asc' }], include: { dias: true } } },
    });
    if (!c) throw new NotFoundException('Cronograma no encontrado');
    const [contrato] = [await this.contratoDetalle(companyId, c.contratoId)];
    const inicio = aIso(c.fechaInicio);
    const fin = aIso(c.fechaFin);
    const hoy = hoyEcuador();

    const visitas = await this.prisma.cPSupervisionVisita.findMany({
      where: { companyId, contratoId: c.contratoId, fecha: { gte: c.fechaInicio, lte: c.fechaFin } },
      orderBy: [{ fecha: 'asc' }, { hora: 'asc' }],
    });
    const nombres = await this.nombresDeUsuarios(c.puntos.map((p) => p.supervisorUserId));
    const dias = diasDelRango(inicio, fin);
    const guardiaDe = new Map(
      (await this.prisma.$queryRaw<{ id: number; g: number | null }[]>`
        SELECT "id", "supervisorGuardiaId" AS g FROM "CPSupervisionPunto" WHERE "cronogramaId" = ${c.id}`).map((r) => [r.id, r.g]),
    );
    // Un supervisor sigue siendo guardia: si ese día tiene turno en Horarios y visitas planeadas, se avisa (no se bloquea).
    const fichas = await this.supervisores.deIds(companyId, [...new Set([...guardiaDe.values()].filter((x): x is number => !!x))]);
    const claves = [...fichas.values()].flatMap((f) => [f.cedula, f.claveRrhh].filter((x): x is string => !!x));
    const turnos = await this.supervisores.turnosEnRango(companyId, claves, inicio, fin);
    const conflictosGlobal = new Map<string, { supervisorNombre: string; fecha: string; detalle: string }>();

    const puntos = c.puntos.map((p) => {
      const planificados = new Set(p.dias.map((d) => aIso(d.fecha)));
      const visitasPunto = visitas.filter((v) => v.puestoId === p.puestoId);
      const porDia: Record<string, number> = {};
      for (const v of visitasPunto) porDia[aIso(v.fecha)] = (porDia[aIso(v.fecha)] ?? 0) + 1;
      const estados: Record<string, EstadoDia> = {};
      for (const f of dias) {
        estados[f] = estadoDelDia({ planificado: planificados.has(f), visitas: porDia[f] ?? 0, fecha: f, hoy });
      }
      const gid = guardiaDe.get(p.id) ?? null;
      const ficha = gid ? fichas.get(gid) : undefined;
      const conflictos: Record<string, string> = {};
      if (ficha) {
        const misTurnos = [ficha.cedula, ficha.claveRrhh].map((k) => (k ? turnos.get(k) : undefined)).find((m) => !!m);
        for (const f of planificados) {
          const t = misTurnos?.get(f);
          if (!t) continue;
          conflictos[f] = t;
          conflictosGlobal.set(`${gid}|${f}`, { supervisorNombre: ficha.nombre, fecha: f, detalle: t });
        }
      }
      return {
        id: p.id,
        puestoId: p.puestoId,
        puestoNombre: p.puestoNombre,
        supervisorGuardiaId: gid,
        conflictos,
        supervisorUserId: p.supervisorUserId,
        supervisorNombre: (p.supervisorUserId ? nombres.get(p.supervisorUserId) : null) ?? p.supervisorNombre ?? null,
        jornada: p.jornada,
        planificados: [...planificados].sort(),
        visitasPorDia: porDia,
        estados,
        resumen: resumirCumplimiento(Object.values(estados)),
      };
    });

    return {
      id: c.id,
      contratoId: c.contratoId,
      contratoNumero: contrato?.numero ?? `#${c.contratoId}`,
      entidadNombre: contrato?.entidad ?? '',
      administradorNombre: contrato?.administradorNombre ?? null,
      administradorCargo: contrato?.administradorCargo ?? null,
      fechaInicio: inicio,
      fechaFin: fin,
      hoy,
      dias,
      puntos,
      conflictos: [...conflictosGlobal.values()].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.supervisorNombre.localeCompare(b.supervisorNombre)),
      resumen: resumirCumplimiento(puntos.flatMap((p) => Object.values(p.estados))),
    };
  }

  async eliminarCronograma(id: number, companyId: number) {
    await this.cargarCronograma(id, companyId);
    await this.prisma.cPSupervisionCronograma.delete({ where: { id } });
    return { ok: true };
  }

  async editarPunto(id: number, puntoId: number, companyId: number, dto: EditarPuntoDto) {
    await this.cargarCronograma(id, companyId);
    const punto = await this.prisma.cPSupervisionPunto.findFirst({ where: { id: puntoId, cronogramaId: id } });
    if (!punto) throw new NotFoundException('Punto de servicio no encontrado en este cronograma');
    const data: { supervisorUserId?: number | null; supervisorNombre?: string | null; jornada?: string } = {};
    let guardia: number | null | undefined;
    if (dto.supervisorGuardiaId !== undefined) {
      if (dto.supervisorGuardiaId === null) {
        data.supervisorUserId = null;
        data.supervisorNombre = null;
        guardia = null;
      } else {
        const ficha = (await this.supervisores.deIds(companyId, [dto.supervisorGuardiaId])).get(dto.supervisorGuardiaId);
        if (!ficha) throw new BadRequestException('Esa persona ya no está activa en el padrón de seguridad.');
        data.supervisorUserId = ficha.userId;
        data.supervisorNombre = ficha.nombre;
        guardia = ficha.id;
      }
    } else if (dto.supervisorUserId !== undefined) {
      guardia = null;
      if (dto.supervisorUserId === null) {
        data.supervisorUserId = null;
      } else {
        const candidatos = await this.candidatos(companyId);
        const elegido = candidatos.find((u) => u.id === dto.supervisorUserId);
        if (!elegido) throw new BadRequestException('Esa persona no tiene acceso de escritura a Operaciones.');
        data.supervisorUserId = elegido.id;
        data.supervisorNombre = elegido.nombre;
      }
    }
    if (dto.supervisorGuardiaId === undefined && dto.supervisorNombre !== undefined && dto.supervisorUserId == null) {
      data.supervisorNombre = dto.supervisorNombre.trim() || null;
      guardia = null;
    }
    if (dto.jornada) data.jornada = dto.jornada;
    await this.prisma.cPSupervisionPunto.update({ where: { id: puntoId }, data });
    if (guardia !== undefined) {
      await this.prisma.$executeRaw`UPDATE "CPSupervisionPunto" SET "supervisorGuardiaId" = ${guardia} WHERE "id" = ${puntoId}`;
    }
    return this.obtener(id, companyId);
  }

  async reemplazarDias(id: number, puntoId: number, companyId: number, fechas: string[]) {
    const c = await this.cargarCronograma(id, companyId);
    const punto = await this.prisma.cPSupervisionPunto.findFirst({ where: { id: puntoId, cronogramaId: id } });
    if (!punto) throw new NotFoundException('Punto de servicio no encontrado en este cronograma');
    const validas = new Set(diasDelRango(aIso(c.fechaInicio), aIso(c.fechaFin)));
    const unicas = [...new Set(fechas)];
    const fuera = unicas.find((f) => !validas.has(f));
    if (fuera) throw new BadRequestException(`El día ${fuera} no está dentro del cronograma.`);
    await this.prisma.$transaction([
      this.prisma.cPSupervisionPlanDia.deleteMany({ where: { puntoId } }),
      this.prisma.cPSupervisionPlanDia.createMany({ data: unicas.map((f) => ({ puntoId, fecha: aFecha(f) })) }),
    ]);
    return this.obtener(id, companyId);
  }

  /** Personas que pueden supervisar: las que tienen acceso de escritura a Operaciones. */
  async candidatos(companyId: number): Promise<{ id: number; nombre: string }[]> {
    const ids = await this.permissions.getCompanyUserIdsWithWriteAccess(companyId, SECCION);
    if (!ids.length) return [];
    const usuarios = await this.prisma.user.findMany({
      where: { id: { in: ids }, companyId },
      select: { id: true, fullName: true },
      orderBy: { fullName: 'asc' },
    });
    return usuarios.map((u) => ({ id: u.id, nombre: u.fullName }));
  }

  // ------------------------------------------------------------------ visitas

  /** GPS y estado de ubicación de varias visitas. */
  private async geoDeVisitas(ids: number[]) {
    if (!ids.length) return new Map<number, { estado: EstadoUbicacion; distanciaM: number | null; radioM: number | null; lat: number | null; lng: number | null }>();
    const f = await this.prisma.$queryRaw<{ visitaId: number; estado: string; distanciaM: number | null; radioM: number | null; lat: number | null; lng: number | null }[]>`
      SELECT "visitaId", "estado", "distanciaM", "radioM", "lat", "lng" FROM "CPSupervisionVisitaGeo" WHERE "visitaId" = ANY(${ids})`;
    return new Map(f.map((g) => [g.visitaId, { estado: g.estado as EstadoUbicacion, distanciaM: g.distanciaM, radioM: g.radioM, lat: g.lat, lng: g.lng }]));
  }

  /**
   * Lo que ve el supervisor al empezar: sus puntos de hoy (de los cronogramas donde figura y sus puestos fijos), si hoy está
   * planeada la visita y si ya hubo.
   */
  async misVisitasHoy(actor: ActorSupervision) {
    const hoy = hoyEcuador();
    const mio = await this.supervisorDe(actor);
    const gid = mio?.id ?? null;
    const idsPunto = (
      await this.prisma.$queryRaw<{ id: number }[]>`
        SELECT p."id" FROM "CPSupervisionPunto" p JOIN "CPSupervisionCronograma" c ON c."id" = p."cronogramaId"
         WHERE c."companyId" = ${actor.companyId} AND c."fechaInicio" <= ${hoy}::date AND c."fechaFin" >= ${hoy}::date
           AND (p."supervisorUserId" = ${actor.userId} OR (${gid}::int IS NOT NULL AND p."supervisorGuardiaId" = ${gid}::int))`
    ).map((r) => r.id);
    const crons = idsPunto.length
      ? await this.prisma.cPSupervisionCronograma.findMany({
          where: { companyId: actor.companyId, fechaInicio: { lte: aFecha(hoy) }, fechaFin: { gte: aFecha(hoy) } },
          include: { puntos: { where: { id: { in: idsPunto } }, include: { dias: true } } },
        })
      : [];
    const puntos = crons.flatMap((c) => c.puntos.map((p) => ({ c, p })));
    const enCronograma = new Set(puntos.map(({ p }) => p.puestoId));
    const fijos = gid ? (await this.supervisores.puestos(actor.companyId)).filter((p) => p.asignados.some((a) => a.guardiaId === gid) && !enCronograma.has(p.puestoId)) : [];
    // Visitas que esta persona registró hoy en puestos que no son suyos (de otro supervisor o sin cronograma): también deben verse aquí
    // (2026-12-22); si no, «registré una visita y no aparece».
    const yaListados = new Set([...enCronograma, ...fijos.map((f) => f.puestoId)]);
    const propiasHoy = await this.prisma.cPSupervisionVisita.findMany({
      where: { companyId: actor.companyId, supervisorUserId: actor.userId, fecha: aFecha(hoy) },
      select: { puestoId: true },
    });
    const otrosIds = [...new Set(propiasHoy.map((v) => v.puestoId))].filter((id) => !yaListados.has(id));
    const otrosPuestos = otrosIds.length
      ? await this.prisma.cPPuestoServicio.findMany({ where: { id: { in: otrosIds }, companyId: actor.companyId }, select: { id: true, nombre: true, contratoId: true } })
      : [];
    if (!puntos.length && !fijos.length && !otrosPuestos.length) return { fecha: hoy, supervisor: mio, puntos: [] };

    const contratos = await this.contratosPorId(actor.companyId, [...crons.map((c) => c.contratoId), ...otrosPuestos.map((o) => o.contratoId)]);
    const puestoIds = [...puntos.map(({ p }) => p.puestoId), ...fijos.map((f) => f.puestoId), ...otrosPuestos.map((o) => o.id)];
    const desde = aIso(new Date(aFecha(hoy).getTime() - 3 * 86_400_000));
    const visitas = await this.prisma.cPSupervisionVisita.findMany({
      where: { companyId: actor.companyId, puestoId: { in: puestoIds }, fecha: { gte: aFecha(desde), lte: aFecha(hoy) } },
      orderBy: { hora: 'asc' },
    });
    const geo = await this.geoDeVisitas(visitas.map((v) => v.id));
    const visitasHoy = (puestoId: number) =>
      visitas
        .filter((v) => v.puestoId === puestoId && aIso(v.fecha) === hoy)
        .map((v) => ({
          id: v.id,
          hora: v.hora,
          guardiaPresente: v.guardiaPresente,
          supervisorNombre: v.supervisorNombre,
          ubicacion: geo.get(v.id)?.estado ?? 'SIN_UBICACION',
          distanciaM: geo.get(v.id)?.distanciaM ?? null,
        }));

    return {
      fecha: hoy,
      supervisor: mio,
      puntos: [
        ...puntos.map(({ c, p }) => {
          const planeados = p.dias.map((d) => aIso(d.fecha));
          const conVisita = new Set(visitas.filter((v) => v.puestoId === p.puestoId).map((v) => aIso(v.fecha)));
          return {
            puntoId: p.id as number | null,
            cronogramaId: c.id as number | null,
            puestoId: p.puestoId,
            puestoNombre: p.puestoNombre,
            contratoId: c.contratoId,
            contratoNumero: contratos.get(c.contratoId)?.numero ?? `#${c.contratoId}`,
            entidadNombre: contratos.get(c.contratoId)?.entidad ?? '',
            jornada: p.jornada,
            fijo: false,
            planificadaHoy: planeados.includes(hoy),
            visitasHoy: visitasHoy(p.puestoId),
            // Días planeados de los últimos 3 sin visita: todavía se pueden registrar.
            diasSinVisita: diasSinVisita({ planeados, conVisita, hoy, n: 3 }),
          };
        }),
        // Puestos fijos que todavía no están en ningún cronograma: se pueden visitar igual.
        ...fijos.map((f) => ({
          puntoId: null as number | null,
          cronogramaId: null as number | null,
          puestoId: f.puestoId,
          puestoNombre: f.puesto,
          contratoId: f.contratoId,
          contratoNumero: f.contrato,
          entidadNombre: f.entidad,
          jornada: '',
          fijo: true,
          planificadaHoy: false,
          visitasHoy: visitasHoy(f.puestoId),
          diasSinVisita: [] as string[],
        })),
        // Visitas de hoy en puestos que no estaban en su lista.
        ...otrosPuestos.map((o) => ({
          puntoId: null as number | null,
          cronogramaId: null as number | null,
          puestoId: o.id,
          puestoNombre: o.nombre,
          contratoId: o.contratoId,
          contratoNumero: contratos.get(o.contratoId)?.numero ?? `#${o.contratoId}`,
          entidadNombre: contratos.get(o.contratoId)?.entidad ?? '',
          jornada: '',
          fijo: false,
          planificadaHoy: false,
          visitasHoy: visitasHoy(o.id),
          diasSinVisita: [] as string[],
        })),
      ],
    };
  }

  async registrarVisita(
    actor: ActorSupervision,
    dto: RegistrarVisitaDto,
    foto?: { buffer: Buffer; mimetype: string; originalname: string },
  ) {
    const permiso = await this.exigirRegistrar(actor);
    const puesto = await this.prisma.cPPuestoServicio.findFirst({
      where: { id: dto.puestoId, companyId: actor.companyId },
      select: { id: true, nombre: true, contratoId: true },
    });
    if (!puesto) throw new NotFoundException('Puesto no encontrado');
    if (!permiso.escribe && !(await this.puestosDelSupervisor(actor, permiso.guardiaId)).has(puesto.id)) {
      throw new ForbiddenException('Ese puesto no está entre los tuyos. Pide a Operaciones que te lo asigne en Supervisión.');
    }
    const hoy = hoyEcuador();
    const fecha = (dto.fecha ?? hoy).slice(0, 10);
    const fuera = fechaDeVisitaNoPermitida(fecha, hoy);
    if (fuera) throw new BadRequestException(fuera);
    const hora = dto.hora?.trim() ? dto.hora.trim() : horaEcuador();
    if (!horaValida(hora)) throw new BadRequestException('La hora debe tener el formato HH:mm.');
    if (foto) {
      if (!TIPOS_FOTO[foto.mimetype]) throw new BadRequestException('La foto tiene que ser JPG, PNG o WEBP.');
      if (foto.buffer.length > MAX_FOTO_BYTES) throw new BadRequestException('La foto pesa más de 8 MB.');
    }

    const creada = await this.prisma.cPSupervisionVisita.create({
      data: {
        companyId: actor.companyId,
        contratoId: puesto.contratoId,
        puestoId: puesto.id,
        puestoNombre: puesto.nombre,
        fecha: aFecha(fecha),
        hora: hora.padStart(5, '0'),
        supervisorUserId: actor.userId,
        supervisorNombre: actor.nombre,
        guardiaPresente: dto.guardiaPresente,
        observacion: dto.observacion?.trim() || null,
      },
    });
    // Ubicación: solo la de este momento (el celular la toma al tocar «Registrar visita»). Si no la dio, se registra igual «sin ubicación».
    const tiene = coordenadasValidas(dto.lat, dto.lng);
    const radioM = (await this.config(actor.companyId)).radioM;
    const ref = await this.supervisores.ubicacionDePuesto(actor.companyId, puesto.id);
    const { estado, distanciaM } = estadoDeUbicacion({ visita: tiene ? { lat: dto.lat as number, lng: dto.lng as number } : null, puesto: ref, radioM });
    await this.prisma.$executeRaw`
      INSERT INTO "CPSupervisionVisitaGeo" ("visitaId", "lat", "lng", "precisionM", "estado", "distanciaM", "radioM")
      VALUES (${creada.id}, ${tiene ? dto.lat : null}, ${tiene ? dto.lng : null}, ${tiene && Number.isFinite(dto.precisionM) ? dto.precisionM : null}, ${estado}, ${distanciaM}, ${radioM})
      ON CONFLICT ("visitaId") DO NOTHING`;
    if (foto) {
      const key = `cp/supervision/visita-${creada.id}.${TIPOS_FOTO[foto.mimetype]}`;
      await saveStoredFile(this.prisma, key, rutaLocalFoto(key), foto.buffer, foto.mimetype);
      return this.vistaVisita(
        await this.prisma.cPSupervisionVisita.update({
          where: { id: creada.id },
          data: { fotoKey: key, fotoNombre: foto.originalname.slice(0, 120), fotoTipo: foto.mimetype },
        }),
        { estado, distanciaM, radioM, lat: tiene ? (dto.lat as number) : null, lng: tiene ? (dto.lng as number) : null },
      );
    }
    return this.vistaVisita(creada, { estado, distanciaM, radioM, lat: tiene ? (dto.lat as number) : null, lng: tiene ? (dto.lng as number) : null });
  }

  async listarVisitas(companyId: number, q: ListarVisitasQueryDto) {
    const hasta = (q.hasta ?? hoyEcuador()).slice(0, 10);
    const desde = (q.desde ?? aIso(new Date(aFecha(hasta).getTime() - 29 * 86_400_000))).slice(0, 10);
    const filas = await this.prisma.cPSupervisionVisita.findMany({
      where: { companyId, ...(q.puestoId ? { puestoId: q.puestoId } : {}), fecha: { gte: aFecha(desde), lte: aFecha(hasta) } },
      orderBy: [{ fecha: 'desc' }, { hora: 'desc' }],
      take: 3000,
    });
    const geo = await this.geoDeVisitas(filas.map((v) => v.id));
    return filas.map((v) => this.vistaVisita(v, geo.get(v.id)));
  }

  async fotoDeVisita(id: number, companyId: number): Promise<{ buffer: Buffer; tipo: string }> {
    const v = await this.prisma.cPSupervisionVisita.findFirst({ where: { id, companyId } });
    if (!v?.fotoKey || !v.fotoTipo) throw new NotFoundException('Esta visita no tiene foto');
    const buffer = await readStoredFile(this.prisma, v.fotoKey, rutaLocalFoto(v.fotoKey), v.fotoTipo);
    if (!buffer) throw new NotFoundException('No se encontró la foto');
    return { buffer, tipo: v.fotoTipo };
  }

  /** Quien la registró puede borrarla el mismo día (por un error de dedo); después queda como evidencia. */
  async eliminarVisita(actor: ActorSupervision, id: number) {
    await this.exigirRegistrar(actor);
    const v = await this.prisma.cPSupervisionVisita.findFirst({ where: { id, companyId: actor.companyId } });
    if (!v) throw new NotFoundException('Visita no encontrada');
    if (v.supervisorUserId !== actor.userId) throw new ForbiddenException('Solo quien registró la visita puede borrarla.');
    if (aIso(new Date(v.createdAt.getTime() - 5 * 3_600_000)) !== hoyEcuador()) {
      throw new BadRequestException('Una visita solo se puede borrar el mismo día en que se registró.');
    }
    if (v.fotoKey) await deleteStoredFile(this.prisma, v.fotoKey, rutaLocalFoto(v.fotoKey));
    await this.prisma.$executeRaw`DELETE FROM "CPSupervisionVisitaGeo" WHERE "visitaId" = ${id}`;
    await this.prisma.cPSupervisionVisita.delete({ where: { id } });
    return { ok: true };
  }

  /** Para el jefe de supervisores: puntos con días planeados de la última semana sin visita. */
  async sinVisita(companyId: number, dias = 7) {
    const n = Math.min(Math.max(Math.trunc(dias) || 7, 1), 31);
    const hoy = hoyEcuador();
    const desde = aIso(new Date(aFecha(hoy).getTime() - n * 86_400_000));
    const crons = await this.prisma.cPSupervisionCronograma.findMany({
      where: { companyId, fechaInicio: { lte: aFecha(hoy) }, fechaFin: { gte: aFecha(desde) } },
      include: { puntos: { include: { dias: { where: { fecha: { gte: aFecha(desde), lt: aFecha(hoy) } } } } } },
    });
    const puestoIds = crons.flatMap((c) => c.puntos.map((p) => p.puestoId));
    const visitas = puestoIds.length
      ? await this.prisma.cPSupervisionVisita.findMany({
          where: { companyId, puestoId: { in: puestoIds }, fecha: { gte: aFecha(desde), lt: aFecha(hoy) } },
          select: { puestoId: true, fecha: true },
        })
      : [];
    const contratos = await this.contratosPorId(companyId, crons.map((c) => c.contratoId));
    const nombres = await this.nombresDeUsuarios(crons.flatMap((c) => c.puntos.map((p) => p.supervisorUserId)));

    const filas = crons.flatMap((c) =>
      c.puntos.map((p) => {
        const conVisita = new Set(visitas.filter((v) => v.puestoId === p.puestoId).map((v) => aIso(v.fecha)));
        const faltan = diasSinVisita({ planeados: p.dias.map((d) => aIso(d.fecha)), conVisita, hoy, n });
        return {
          cronogramaId: c.id,
          contratoNumero: contratos.get(c.contratoId)?.numero ?? `#${c.contratoId}`,
          entidadNombre: contratos.get(c.contratoId)?.entidad ?? '',
          puestoId: p.puestoId,
          puestoNombre: p.puestoNombre,
          supervisorNombre: (p.supervisorUserId ? nombres.get(p.supervisorUserId) : null) ?? p.supervisorNombre ?? null,
          dias: faltan,
        };
      }),
    );
    return { fecha: hoy, ventanaDias: n, puntos: filas.filter((f) => f.dias.length > 0).sort((a, b) => b.dias.length - a.dias.length) };
  }

  // ------------------------------------------------------------------ ayudas

  private async cargarCronograma(id: number, companyId: number) {
    const c = await this.prisma.cPSupervisionCronograma.findFirst({ where: { id, companyId } });
    if (!c) throw new NotFoundException('Cronograma no encontrado');
    return c;
  }

  private async contratosPorId(companyId: number, ids: number[]) {
    const unicos = [...new Set(ids)];
    const filas = unicos.length
      ? await this.prisma.cPContrato.findMany({
          where: { companyId, id: { in: unicos } },
          select: { id: true, numero: true, entidad: { select: { nombre: true } } },
        })
      : [];
    return new Map(filas.map((c) => [c.id, { numero: c.numero, entidad: c.entidad.nombre }]));
  }

  async contratoDetalle(companyId: number, id: number) {
    const c = await this.prisma.cPContrato.findFirst({
      where: { id, companyId },
      select: { numero: true, administradorNombre: true, administradorCargo: true, entidad: { select: { nombre: true } } },
    });
    return c
      ? { numero: c.numero, entidad: c.entidad.nombre, administradorNombre: c.administradorNombre, administradorCargo: c.administradorCargo }
      : null;
  }

  private async nombresDeUsuarios(ids: (number | null)[]) {
    const unicos = [...new Set(ids.filter((x): x is number => !!x))];
    const filas = unicos.length
      ? await this.prisma.user.findMany({ where: { id: { in: unicos } }, select: { id: true, fullName: true } })
      : [];
    return new Map(filas.map((u) => [u.id, u.fullName]));
  }

  private vistaVisita(
    v: {
      id: number;
      contratoId: number;
      puestoId: number;
      puestoNombre: string;
      fecha: Date;
      hora: string;
      supervisorUserId: number;
      supervisorNombre: string;
      guardiaPresente: string;
      observacion: string | null;
      fotoKey: string | null;
      createdAt: Date;
    },
    geo?: { estado: EstadoUbicacion; distanciaM: number | null; radioM: number | null; lat: number | null; lng: number | null },
  ) {
    return {
      id: v.id,
      contratoId: v.contratoId,
      puestoId: v.puestoId,
      puestoNombre: v.puestoNombre,
      fecha: aIso(v.fecha),
      hora: v.hora,
      supervisorUserId: v.supervisorUserId,
      supervisorNombre: v.supervisorNombre,
      guardiaPresente: v.guardiaPresente,
      observacion: v.observacion,
      conFoto: !!v.fotoKey,
      createdAt: v.createdAt,
      // Visitas viejas (antes del GPS) quedan «sin ubicación».
      ubicacion: geo?.estado ?? ('SIN_UBICACION' as EstadoUbicacion),
      distanciaM: geo?.distanciaM ?? null,
      radioM: geo?.radioM ?? null,
      lat: geo?.lat ?? null,
      lng: geo?.lng ?? null,
    };
  }
}
