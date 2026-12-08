import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as path from 'path';
import { PrismaService } from '../../../prisma/prisma.service';
import { saveStoredFile } from '../../../common/utils/stored-file.util';
import { NotificationsService } from '../../notifications/notifications.service';
import { PermissionsService } from '../../permissions/permissions.service';
import { BitacorasService } from '../bitacoras/bitacoras.service';
import { LlegadasService, horaEcuador, horaRazonable, type TurnoHorario } from '../llegadas/llegadas.service';
import { distanciaMetros, estadoDeLlegada, hoyEcuador, motivoNoPuedeMarcar, ventanaDelTurno } from '../llegadas/llegadas.util';
import { mismoArticulo } from '../bitacoras/bitacora-dotacion.util';
import type { CelularGuardia, SesionGuardia } from './guardia-auth.service';
import {
  checklistGuardado,
  conTextoLibre,
  diferenciasRecepcion,
  leerChecklist,
  listaDeRelevo,
  type ItemChecklist,
  type ItemRelevo as ItemRelevoTipo,
  resumenChecklist,
  resumenRecepcion,
} from './guardia-entrega.util';
import {
  ETIQUETA_PANICO,
  MAX_FOTO_BYTES,
  MOTIVOS_SIN_UBICACION,
  TEXTO_CONSENTIMIENTO_GUARDIA,
  VERSION_CONSENTIMIENTO_GUARDIA,
  claveFotoGuardia,
  coordenada,
  esCategoriaApp,
  esClientUuid,
  esJpeg,
  esPng,
  esTipoPanico,
  esTipoRegistro,
  fechaDe,
  normalizarCodigoPunto,
  precision,
  resumenRegistro,
  texto,
  textoOpcional,
  type TipoRegistro,
} from './guardia-seguridad.util';

const aFecha = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const aISO = (d: Date) => d.toISOString().slice(0, 10);
const restarDia = (iso: string) => aISO(new Date(aFecha(iso).getTime() - 86_400_000));
/** Tras el fin del turno todavía se aceptan registros de ese turno (entregar, salir, lo que quedó en la cola). */
const GRACIA_FIN_TURNO_MS = 3 * 3600_000;

export interface FilaRegistro {
  id: number;
  companyId: number;
  puestoId: number;
  fecha: Date;
  cedula: string;
  guardiaNombre: string;
  tipo: string;
  categoria: string | null;
  texto: string | null;
  datos: Record<string, unknown> | null;
  refId: number | null;
  urgente: boolean;
  fotoKey: string | null;
  latitud: number | null;
  longitud: number | null;
  distanciaM: number | null;
  horaCelular: Date;
  recibidoEn: Date;
  clientUuid: string;
  dispositivoId: number | null;
}

/** Vista de un registro para la lista de la app (y base de la de la oficina). */
export function vistaRegistro(r: FilaRegistro) {
  return {
    id: r.id,
    clientUuid: r.clientUuid,
    tipo: r.tipo,
    categoria: r.categoria,
    texto: r.texto,
    resumen: resumenRegistro(r),
    hora: horaEcuador(r.horaCelular),
    fecha: aISO(r.fecha),
    guardiaNombre: r.guardiaNombre,
    conFoto: !!r.fotoKey,
    urgente: r.urgente,
  };
}

interface EntradaRegistro {
  clientUuid: string;
  tipo: TipoRegistro;
  puestoId: number;
  hora: Date;
  latitud: number | null;
  longitud: number | null;
  precisionM: number | null;
  motivoSinUbicacion: string | null;
  categoria: string | null;
  texto: string | null;
  datos: Record<string, unknown>;
  origenFoto: string | null;
}

/**
 * Lo que hace el guardia en su app (`/guardia`): la pantalla de su turno y cada registro (llegada, salida, novedades,
 * rondas, visitas, vehículos, entrega/recepción de turno, consignas, pánico). Todo valida el celular, la sesión, la
 * empresa y que el guardia tenga turno en ese puesto según el horario. Cada registro rearma la bitácora del día.
 */
@Injectable()
export class GuardiaAppService {
  private readonly logger = new Logger(GuardiaAppService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly llegadas: LlegadasService,
    private readonly bitacoras: BitacorasService,
    private readonly notifications: NotificationsService,
    private readonly permissions: PermissionsService,
  ) {}

  // ───────────────────────────── Estado y consentimiento ─────────────────────────────

  async estado(celular: CelularGuardia, sesion: SesionGuardia | null) {
    let puestoNombre: string | null = null;
    if (celular.puestoId) {
      const p = await this.prisma.cPPuestoServicio.findFirst({ where: { id: celular.puestoId, companyId: celular.companyId }, select: { nombre: true } });
      puestoNombre = p?.nombre ?? null;
    }
    let aceptado = false;
    if (sesion) {
      const f = await this.prisma.$queryRaw<{ aceptadoAt: Date }[]>`
        SELECT "aceptadoAt" FROM "GuardiaConsentimiento"
        WHERE "companyId" = ${celular.companyId} AND "cedula" = ${sesion.cedula} AND "version" = ${VERSION_CONSENTIMIENTO_GUARDIA}`;
      aceptado = f.length > 0;
    }
    return {
      celular: { nombre: celular.nombre, puestoNombre },
      sesion: sesion ? { nombre: sesion.nombre, cedula: sesion.cedula } : null,
      consentimiento: {
        version: VERSION_CONSENTIMIENTO_GUARDIA,
        texto: TEXTO_CONSENTIMIENTO_GUARDIA,
        aceptado,
        pendienteRevisionLegal: VERSION_CONSENTIMIENTO_GUARDIA.endsWith('-borrador'),
      },
    };
  }

  async aceptarConsentimiento(sesion: SesionGuardia, version: unknown) {
    if (version !== VERSION_CONSENTIMIENTO_GUARDIA) throw new BadRequestException('El aviso cambió. Cierra y vuelve a abrir la app para leerlo de nuevo.');
    await this.prisma.$executeRaw`
      INSERT INTO "GuardiaConsentimiento" ("companyId", "cedula", "version", "dispositivoId")
      VALUES (${sesion.companyId}, ${sesion.cedula}, ${VERSION_CONSENTIMIENTO_GUARDIA}, ${sesion.dispositivoId})
      ON CONFLICT DO NOTHING`;
    return { ok: true };
  }

  // ───────────────────────────── Turnos ─────────────────────────────

  /**
   * Turnos del guardia que importan ahora: los de hoy y el de ayer si es de noche y sigue abierto (o terminó hace poco).
   * En un celular fijo, solo los de su puesto.
   */
  private async turnosVigentes(celular: CelularGuardia, cedula: string, ahora = new Date()): Promise<TurnoHorario[]> {
    const hoy = hoyEcuador(ahora);
    const ayer = restarDia(hoy);
    const todos = await this.llegadas.turnosDelHorario(celular.companyId, ayer, hoy, cedula);
    return todos.filter((t) => {
      if (celular.puestoId && t.puestoId !== celular.puestoId) return false;
      if (t.fecha === hoy) return true;
      const v = ventanaDelTurno(t.fecha, t.horaInicio, t.horaFin);
      return !!v && v.cierra.getTime() + GRACIA_FIN_TURNO_MS > ahora.getTime();
    });
  }

  /** El turno al que pertenece un registro hecho a la hora `hora` en el puesto (el de esa hora; si no, el de hoy). */
  private async turnoDelRegistro(celular: CelularGuardia, cedula: string, puestoId: number, hora: Date): Promise<TurnoHorario | null> {
    const candidatos = (await this.turnosVigentes(celular, cedula, hora)).filter((t) => t.puestoId === puestoId);
    if (candidatos.length === 0) return null;
    const enVentana = candidatos.find((t) => {
      const v = ventanaDelTurno(t.fecha, t.horaInicio, t.horaFin);
      return v && hora >= v.abre && hora.getTime() <= v.cierra.getTime() + GRACIA_FIN_TURNO_MS;
    });
    return enVentana ?? candidatos.find((t) => t.fecha === hoyEcuador(hora)) ?? candidatos[0];
  }

  private async configPuestos(companyId: number, puestoIds: number[]) {
    if (puestoIds.length === 0) return new Map<number, { visitas: boolean; vehiculos: boolean; rondasCadaMin: number | null }>();
    const filas = await this.prisma.$queryRaw<{ puestoId: number; visitas: boolean; vehiculos: boolean; rondasCadaMin: number | null }[]>`
      SELECT "puestoId", "visitas", "vehiculos", "rondasCadaMin" FROM "GuardiaPuestoConfig"
      WHERE "companyId" = ${companyId} AND "puestoId" IN (${Prisma.join(puestoIds)})`;
    return new Map(filas.map((f) => [f.puestoId, f]));
  }

  async registrosDe(companyId: number, where: Prisma.Sql): Promise<FilaRegistro[]> {
    return this.prisma.$queryRaw<FilaRegistro[]>`
      SELECT "id", "companyId", "puestoId", "fecha", "cedula", "guardiaNombre", "tipo", "categoria", "texto", "datos", "refId",
             "urgente", "fotoKey", "latitud", "longitud", "distanciaM", "horaCelular", "recibidoEn", "clientUuid", "dispositivoId"
      FROM "GuardiaRegistro" WHERE "companyId" = ${companyId} AND ${where}`;
  }

  // ───────────────────────────── Pantalla ─────────────────────────────

  async pantalla(celular: CelularGuardia, sesion: SesionGuardia) {
    const ahora = new Date();
    const hoy = hoyEcuador(ahora);
    const companyId = celular.companyId;
    const turnos = await this.turnosVigentes(celular, sesion.cedula, ahora);
    const puestoIds = [...new Set(turnos.map((t) => t.puestoId))];
    const fechas = [...new Set(turnos.map((t) => t.fecha))];
    const [llegadasPorFecha, faltas, tolerancia, ubic, config, entrantes] = await Promise.all([
      Promise.all(fechas.map((f) => this.llegadas.llegadasDe(companyId, f, f, sesion.cedula))),
      this.llegadas.faltasDe(companyId, fechas.length ? fechas.sort()[0] : hoy, hoy),
      this.llegadas.tolerancia(companyId),
      this.llegadas.ubicaciones(companyId, puestoIds),
      this.configPuestos(companyId, puestoIds),
      this.entrantesDe(companyId, turnos, sesion.cedula),
    ]);
    const llegadas = new Map<string, (typeof llegadasPorFecha)[number] extends Map<string, infer V> ? V : never>();
    for (const m of llegadasPorFecha) for (const [k, v] of m) llegadas.set(k, v);

    const salida = [];
    for (const t of turnos) {
      const k = `${t.puestoId}|${t.cedula}|${t.fecha}`;
      const l = llegadas.get(k);
      const u = ubic.get(t.puestoId);
      const { estado, minutosRespectoEntrada } = estadoDeLlegada({
        fecha: t.fecha, horaInicio: t.horaInicio, horaFin: t.horaFin, marcadaEn: l?.marcadaEn ?? null, conFalta: faltas.has(k), toleranciaMin: tolerancia, ahora,
      });
      const motivo = l ? 'Ya marcaste tu llegada.' : t.fecha !== hoy ? 'Este turno empezó ayer.' : motivoNoPuedeMarcar(t.fecha, t.horaInicio, t.horaFin, ahora);
      const cfg = config.get(t.puestoId);
      const [consignas, puntos, recientes, abiertos, entregado, entregaItems] = await Promise.all([
        this.consignasPara(companyId, t.puestoId, sesion.cedula, ahora),
        this.prisma.$queryRaw<{ id: number; nombre: string }[]>`
          SELECT "id", "nombre" FROM "GuardiaPuntoRonda" WHERE "companyId" = ${companyId} AND "puestoId" = ${t.puestoId} AND "activo" ORDER BY "orden", "id"`,
        this.registrosDe(companyId, Prisma.sql`"puestoId" = ${t.puestoId} AND "horaCelular" > ${new Date(ahora.getTime() - 24 * 3600_000)} ORDER BY "horaCelular" DESC, "id" DESC LIMIT 120`),
        this.abiertosDelPuesto(companyId, t.puestoId),
        this.prisma.$queryRaw<{ id: number }[]>`
          SELECT "id" FROM "GuardiaRegistro" WHERE "companyId" = ${companyId} AND "puestoId" = ${t.puestoId} AND "cedula" = ${sesion.cedula}
            AND "fecha" = ${t.fecha}::date AND "tipo" = 'ENTREGA_TURNO' LIMIT 1`,
        this.listaDeRelevoDelPuesto(companyId, t.puestoId),
      ]);
      const ultimaRonda = new Map<number, Date>();
      for (const r of recientes) {
        if (r.tipo === 'RONDA' && r.refId && aISO(r.fecha) === t.fecha && !ultimaRonda.has(r.refId)) ultimaRonda.set(r.refId, r.horaCelular);
      }
      salida.push({
        puestoId: t.puestoId,
        puestoNombre: t.puestoNombre,
        entidadNombre: t.entidadNombre,
        fecha: t.fecha,
        codigo: t.codigo,
        horaInicio: t.horaInicio,
        horaFin: t.horaFin,
        puestoConUbicacion: !!u,
        estadoLlegada: estado,
        puedeMarcarLlegada: !motivo,
        motivoNoLlegada: motivo,
        llegada: l
          ? {
              hora: horaEcuador(l.marcadaEn),
              minutosRespectoEntrada,
              dentroDelRadio: l.distanciaM != null && u ? l.distanciaM <= u.radioM : null,
              distanciaM: l.distanciaM != null ? Math.round(l.distanciaM) : null,
              sinUbicacion: l.sinUbicacion,
            }
          : null,
        salida: l?.salidaEn ? { hora: horaEcuador(l.salidaEn) } : null,
        entregado: entregado.length > 0,
        entregaItems,
        entrante: entrantes.get(`${t.puestoId}|${t.fecha}`) ?? null,
        modulos: { rondas: puntos.length > 0, visitas: !!cfg?.visitas, vehiculos: !!cfg?.vehiculos },
        consignas,
        recibirTurno: await this.turnoPorRecibir(companyId, t.puestoId, sesion.cedula, ahora),
        puntosRonda: puntos.map((p) => ({ id: p.id, nombre: p.nombre, ultimaHora: ultimaRonda.has(p.id) ? horaEcuador(ultimaRonda.get(p.id)!) : null })),
        visitasAbiertas: abiertos.visitas,
        vehiculosAdentro: abiertos.vehiculos,
        bitacora: recientes.map(vistaRegistro),
      });
    }
    return { fecha: hoy, ahora: ahora.toISOString(), guardia: { nombre: sesion.nombre, cedula: sesion.cedula }, turnos: salida };
  }

  private async consignasPara(companyId: number, puestoId: number, cedula: string, ahora: Date) {
    const filas = await this.prisma.$queryRaw<{ id: number; titulo: string; texto: string; tipo: string; desde: Date | null; hasta: Date | null; leidaEn: Date | null }[]>`
      SELECT c."id", c."titulo", c."texto", c."tipo", c."desde", c."hasta", l."leidaEn"
      FROM "GuardiaConsigna" c
      LEFT JOIN "GuardiaConsignaLectura" l ON l."consignaId" = c."id" AND l."cedula" = ${cedula}
      WHERE c."companyId" = ${companyId} AND c."puestoId" = ${puestoId} AND c."activa"
        AND (c."tipo" = 'FIJA' OR ((c."desde" IS NULL OR c."desde" <= ${ahora}) AND (c."hasta" IS NULL OR c."hasta" >= ${ahora})))
      ORDER BY (c."tipo" = 'EVENTUAL') DESC, c."creadoEn" DESC`;
    return filas.map((c) => ({
      id: c.id, titulo: c.titulo, texto: c.texto, tipo: c.tipo, desde: c.desde?.toISOString() ?? null, hasta: c.hasta?.toISOString() ?? null,
      leidaEn: c.leidaEn?.toISOString() ?? null,
    }));
  }

  /**
   * La lista de relevo del puesto: su «Dotación del puesto» (Inventario + lo cargado en el contrato). Si no se puede
   * leer, la hoja de entrega queda como texto libre (nunca se rompe la pantalla del guardia por esto).
   */
  private async listaDeRelevoDelPuesto(companyId: number, puestoId: number): Promise<ItemRelevoTipo[]> {
    try {
      const [dotacion, pendientes] = await Promise.all([
        this.bitacoras.dotacionDelPuesto(companyId, puestoId),
        this.prisma.$queryRaw<{ item: string; cantidad: number | null; ambito: string }[]>`
          SELECT "item", "cantidad", "ambito" FROM "GuardiaItemPropuesto"
          WHERE "companyId" = ${companyId} AND "puestoId" = ${puestoId} AND "estado" = 'PENDIENTE' ORDER BY "id"`,
      ]);
      return listaDeRelevo(dotacion, pendientes.map((x) => ({ item: x.item, cantidad: x.cantidad, ambito: x.ambito === 'CLIENTE' ? 'CLIENTE' : 'GEMESEG' })));
    } catch (err) {
      this.logger.warn(`No se pudo leer la dotación del puesto ${puestoId}: ${(err as Error).message}`);
      return [];
    }
  }

  /** Quién recibe el puesto después de cada turno (el que empieza al terminar este), si el horario lo dice. */
  private async entrantesDe(companyId: number, turnos: TurnoHorario[], cedula: string): Promise<Map<string, string>> {
    const salida = new Map<string, string>();
    if (turnos.length === 0) return salida;
    try {
      const fechas = turnos.map((t) => t.fecha).sort();
      const hasta = aISO(new Date(aFecha(fechas[fechas.length - 1]).getTime() + 86_400_000));
      const puestoIds = new Set(turnos.map((t) => t.puestoId));
      const todos = (await this.llegadas.turnosDelHorario(companyId, fechas[0], hasta)).filter((x) => puestoIds.has(x.puestoId) && x.cedula !== cedula);
      for (const t of turnos) {
        const v = ventanaDelTurno(t.fecha, t.horaInicio, t.horaFin);
        if (!v) continue;
        let mejor: { nombre: string; dif: number } | null = null;
        for (const x of todos) {
          if (x.puestoId !== t.puestoId) continue;
          const w = ventanaDelTurno(x.fecha, x.horaInicio, x.horaFin);
          if (!w) continue;
          const dif = Math.abs(w.inicio.getTime() - v.cierra.getTime());
          if (dif <= 2 * 3600_000 && (!mejor || dif < mejor.dif)) mejor = { nombre: x.nombre, dif };
        }
        if (mejor) salida.set(`${t.puestoId}|${t.fecha}`, mejor.nombre);
      }
    } catch (err) {
      this.logger.warn(`No se pudo saber quién recibe el puesto: ${(err as Error).message}`);
    }
    return salida;
  }

  /** La última entrega de turno de OTRO guardia en el puesto (últimas 18 h) que nadie ha recibido. */
  private async turnoPorRecibir(companyId: number, puestoId: number, cedula: string, ahora: Date) {
    const filas = await this.prisma.$queryRaw<{ id: number; guardiaNombre: string; horaCelular: Date; texto: string | null; datos: Record<string, unknown> | null }[]>`
      SELECT e."id", e."guardiaNombre", e."horaCelular", e."texto", e."datos" FROM "GuardiaRegistro" e
      WHERE e."companyId" = ${companyId} AND e."puestoId" = ${puestoId} AND e."tipo" = 'ENTREGA_TURNO' AND e."cedula" <> ${cedula}
        AND e."horaCelular" > ${new Date(ahora.getTime() - 18 * 3600_000)}
        AND NOT EXISTS (SELECT 1 FROM "GuardiaRegistro" r WHERE r."companyId" = ${companyId} AND r."tipo" = 'RECEPCION_TURNO' AND r."refId" = e."id")
      ORDER BY e."horaCelular" DESC LIMIT 1`;
    const e = filas[0];
    return e
      ? { entregaId: e.id, deNombre: e.guardiaNombre, hora: horaEcuador(e.horaCelular), texto: e.texto, checklist: checklistGuardado(e.datos) }
      : null;
  }

  /** Visitas y vehículos que entraron y no han salido (visitas: 24 h; vehículos: 72 h). */
  async abiertosDelPuesto(companyId: number, puestoId: number) {
    const ahora = Date.now();
    const filas = await this.registrosDe(
      companyId,
      Prisma.sql`"puestoId" = ${puestoId} AND (
        ("tipo" = 'VISITA_ENTRADA' AND "horaCelular" > ${new Date(ahora - 24 * 3600_000)}) OR
        ("tipo" = 'VEHICULO_ENTRADA' AND "horaCelular" > ${new Date(ahora - 72 * 3600_000)}))
        AND NOT EXISTS (SELECT 1 FROM "GuardiaRegistro" s WHERE s."companyId" = ${companyId} AND s."refId" = "GuardiaRegistro"."id"
                        AND s."tipo" IN ('VISITA_SALIDA', 'VEHICULO_SALIDA'))
        ORDER BY "horaCelular" DESC`,
    );
    const d = (r: FilaRegistro, k: string) => (typeof r.datos?.[k] === 'string' ? (r.datos[k] as string) : null);
    return {
      visitas: filas.filter((r) => r.tipo === 'VISITA_ENTRADA').map((r) => ({
        registroId: r.id, clientUuid: r.clientUuid, nombre: d(r, 'nombre') ?? '', documento: d(r, 'documento'), destino: d(r, 'destino'), hora: horaEcuador(r.horaCelular),
      })),
      vehiculos: filas.filter((r) => r.tipo === 'VEHICULO_ENTRADA').map((r) => ({
        registroId: r.id, clientUuid: r.clientUuid, placa: d(r, 'placa') ?? '', conductor: d(r, 'conductor'), hora: horaEcuador(r.horaCelular),
      })),
    };
  }

  // ───────────────────────────── Registrar ─────────────────────────────

  private leerEntrada(crudo: unknown): EntradaRegistro {
    let o: Record<string, unknown>;
    try {
      o = typeof crudo === 'string' ? (JSON.parse(crudo) as Record<string, unknown>) : (crudo as Record<string, unknown>);
    } catch {
      throw new BadRequestException('No se pudo leer el registro. Vuelve a intentarlo.');
    }
    if (!o || typeof o !== 'object') throw new BadRequestException('No se pudo leer el registro. Vuelve a intentarlo.');
    if (!esClientUuid(o.clientUuid)) throw new BadRequestException('Registro sin identificador. Vuelve a intentarlo.');
    if (!esTipoRegistro(o.tipo)) throw new BadRequestException('Tipo de registro no válido.');
    const puestoId = Number(o.puestoId);
    // El pánico puede llegar sin puesto (guardia sin turno hoy): se resuelve en registrar().
    if (!Number.isInteger(puestoId) || (puestoId <= 0 && o.tipo !== 'PANICO')) throw new BadRequestException('Falta el puesto.');
    const latitud = coordenada(o.latitud, 90);
    const longitud = coordenada(o.longitud, 180);
    const conUbic = latitud != null && longitud != null;
    const motivo = typeof o.motivoSinUbicacion === 'string' && (MOTIVOS_SIN_UBICACION as readonly string[]).includes(o.motivoSinUbicacion) ? o.motivoSinUbicacion : null;
    return {
      clientUuid: o.clientUuid,
      tipo: o.tipo,
      puestoId,
      hora: horaRazonable(fechaDe(o.horaCelular)),
      latitud: conUbic ? latitud : null,
      longitud: conUbic ? longitud : null,
      precisionM: conUbic ? precision(o.precisionM) : null,
      motivoSinUbicacion: conUbic ? null : (motivo ?? (['LLEGADA', 'SALIDA', 'RONDA', 'PANICO'].includes(o.tipo) ? 'NO_DISPONIBLE' : null)),
      categoria: typeof o.categoria === 'string' ? o.categoria : null,
      texto: textoOpcional(o.texto, 2000),
      datos: o.datos && typeof o.datos === 'object' && !Array.isArray(o.datos) ? (o.datos as Record<string, unknown>) : {},
      origenFoto: o.origenFoto === 'CAMARA' || o.origenFoto === 'GALERIA' ? o.origenFoto : null,
    };
  }

  async registrar(celular: CelularGuardia, sesion: SesionGuardia, crudo: unknown, foto?: { buffer: Buffer; size: number }) {
    const e = this.leerEntrada(crudo);
    const companyId = celular.companyId;
    if (e.puestoId <= 0) {
      // Pánico sin puesto: el del celular fijo o el de su último turno con app.
      const ultimo = (await this.prisma.$queryRaw<{ puestoId: number }[]>`
        SELECT "puestoId" FROM "GuardiaRegistro" WHERE "companyId" = ${companyId} AND "cedula" = ${sesion.cedula}
        ORDER BY "horaCelular" DESC LIMIT 1`)[0];
      const puestoId = celular.puestoId ?? ultimo?.puestoId ?? (await this.turnosVigentes(celular, sesion.cedula))[0]?.puestoId;
      if (!puestoId) throw new BadRequestException('No se sabe en qué puesto estás. Usa la radio o llama al 911.');
      e.puestoId = puestoId;
    }

    // Reenvío de la cola: si ya llegó, se responde lo mismo sin duplicar.
    const previo = await this.prisma.$queryRaw<{ id: number; cedula: string }[]>`
      SELECT "id", "cedula" FROM "GuardiaRegistro" WHERE "companyId" = ${companyId} AND "clientUuid" = ${e.clientUuid}`;
    if (previo[0]) {
      if (previo[0].cedula !== sesion.cedula) throw new ConflictException('Este registro ya existe.');
      return { ok: true as const, id: previo[0].id, duplicado: true };
    }

    if (celular.puestoId && celular.puestoId !== e.puestoId) throw new BadRequestException('Este celular es solo para su puesto.');
    const puesto = await this.prisma.cPPuestoServicio.findFirst({
      where: { id: e.puestoId, companyId },
      select: { id: true, nombre: true, contrato: { select: { entidad: { select: { nombre: true } } } } },
    });
    if (!puesto) throw new NotFoundException('Puesto no encontrado.');

    // El pánico nunca se rechaza por el horario. Todo lo demás exige turno en ese puesto.
    const turno = await this.turnoDelRegistro(celular, sesion.cedula, e.puestoId, e.hora);
    if (!turno && e.tipo !== 'PANICO') throw new BadRequestException('No tienes turno en este puesto según el horario. Avisa a tu supervisor.');
    const fechaTurno = turno?.fecha ?? hoyEcuador(e.hora);

    let fotoKey: string | null = null;
    if (foto?.buffer?.length) {
      if (foto.buffer.length > MAX_FOTO_BYTES) throw new BadRequestException('La foto pesa demasiado. Tómala de nuevo.');
      const png = esPng(foto.buffer);
      if (!esJpeg(foto.buffer) && !png) throw new BadRequestException('La foto no es una imagen válida.');
      fotoKey = claveFotoGuardia(companyId, e.puestoId, e.clientUuid, png);
      await saveStoredFile(this.prisma, fotoKey, path.join(process.cwd(), 'uploads', ...fotoKey.split('/')), foto.buffer, png ? 'image/png' : 'image/jpeg');
    }

    const datos: Record<string, unknown> = {};
    let categoria: string | null = null;
    let refId: number | null = null;
    let urgente = false;
    let distanciaM: number | null = null;
    let resultado: Record<string, unknown> = {};
    let t = e.texto;
    const d = e.datos;
    const yaVenianEnLaEntrega = new Set<string>();

    switch (e.tipo) {
      case 'LLEGADA': {
        const r = await this.llegadas
          .marcar(
            { userId: 0, companyId, nombre: `App del guardia · ${celular.nombre}`.slice(0, 120) },
            { puestoId: e.puestoId, cedula: sesion.cedula, latitud: e.latitud, longitud: e.longitud, precisionM: e.precisionM, motivoSinUbicacion: e.motivoSinUbicacion },
            { marcadaEn: e.hora, origen: 'APP' },
          );
        distanciaM = r.distanciaM;
        Object.assign(datos, { estado: r.estado, minutos: r.minutosRespectoEntrada, dentroDelRadio: r.dentroDelRadio, sinUbicacion: r.sinUbicacion });
        resultado = { llegada: { hora: r.hora, estado: r.estado, minutosRespectoEntrada: r.minutosRespectoEntrada, dentroDelRadio: r.dentroDelRadio, distanciaM: r.distanciaM, sinUbicacion: r.sinUbicacion } };
        break;
      }
      case 'SALIDA': {
        const r = await this.llegadas.marcarSalida(companyId, {
          puestoId: e.puestoId, cedula: sesion.cedula, fechaTurno, en: e.hora, latitud: e.latitud, longitud: e.longitud, precisionM: e.precisionM, nombre: sesion.nombre,
        });
        distanciaM = r.distanciaM;
        Object.assign(datos, { dentroDelRadio: r.dentroDelRadio, sinLlegada: !r.actualizada });
        break;
      }
      case 'NOVEDAD': {
        if (!esCategoriaApp(e.categoria)) throw new BadRequestException('Elige el tipo de novedad.');
        categoria = e.categoria;
        if (!t && !fotoKey && categoria !== 'SIN_NOVEDAD') throw new BadRequestException('Escribe o dicta la novedad, o toma una foto.');
        urgente = categoria === 'INCIDENTE';
        break;
      }
      case 'RONDA': {
        const codigo = normalizarCodigoPunto(d.codigoPunto);
        if (!codigo) throw new BadRequestException('Escanea el QR del punto o escribe su código.');
        const punto = (await this.prisma.$queryRaw<{ id: number; puestoId: number; nombre: string; latitud: number | null; longitud: number | null; radioM: number; activo: boolean }[]>`
          SELECT "id", "puestoId", "nombre", "latitud", "longitud", "radioM", "activo" FROM "GuardiaPuntoRonda"
          WHERE "companyId" = ${companyId} AND "codigo" = ${codigo}`)[0];
        if (!punto || !punto.activo) throw new BadRequestException('Ese código no es de ningún punto de ronda. Revisa el QR.');
        if (punto.puestoId !== e.puestoId) throw new BadRequestException('Ese QR es de otro puesto.');
        refId = punto.id;
        const dentro = punto.latitud != null && punto.longitud != null && e.latitud != null && e.longitud != null
          ? (distanciaM = distanciaMetros(e.latitud, e.longitud, punto.latitud, punto.longitud)) <= punto.radioM
          : null;
        Object.assign(datos, { codigoPunto: codigo, puntoId: punto.id, puntoNombre: punto.nombre, dentroDelRadio: dentro });
        resultado = { ronda: { puntoNombre: punto.nombre, dentroDelRadio: dentro } };
        break;
      }
      case 'VISITA_ENTRADA':
      case 'VEHICULO_ENTRADA': {
        const cfg = (await this.configPuestos(companyId, [e.puestoId])).get(e.puestoId);
        if (e.tipo === 'VISITA_ENTRADA') {
          if (!cfg?.visitas) throw new BadRequestException('Este puesto no registra visitas.');
          const nombre = texto(d.nombre, 120);
          if (!nombre) throw new BadRequestException('Escribe el nombre de la visita.');
          Object.assign(datos, { nombre, documento: textoOpcional(d.documento, 30), destino: textoOpcional(d.destino, 120), autorizadoPor: textoOpcional(d.autorizadoPor, 120) });
        } else {
          if (!cfg?.vehiculos) throw new BadRequestException('Este puesto no registra vehículos.');
          const placa = texto(d.placa, 15).toUpperCase().replace(/\s+/g, '');
          if (!placa) throw new BadRequestException('Escribe la placa.');
          Object.assign(datos, { placa, conductor: textoOpcional(d.conductor, 120), motivo: textoOpcional(d.motivo, 160) });
        }
        break;
      }
      case 'VISITA_SALIDA':
      case 'VEHICULO_SALIDA': {
        const tipoEntrada = e.tipo === 'VISITA_SALIDA' ? 'VISITA_ENTRADA' : 'VEHICULO_ENTRADA';
        const entrada = await this.buscarRef(companyId, e.puestoId, tipoEntrada, d.entradaUuid, d.entradaId);
        if (!entrada) throw new BadRequestException('No se encontró la entrada. Actualiza la pantalla.');
        const ya = await this.prisma.$queryRaw<{ id: number }[]>`
          SELECT "id" FROM "GuardiaRegistro" WHERE "companyId" = ${companyId} AND "refId" = ${entrada.id} AND "tipo" = ${e.tipo} LIMIT 1`;
        if (ya[0]) throw new ConflictException('Esa salida ya estaba registrada.');
        refId = entrada.id;
        const de = entrada.datos ?? {};
        Object.assign(datos, e.tipo === 'VISITA_SALIDA' ? { nombre: de.nombre ?? '' } : { placa: de.placa ?? '' });
        break;
      }
      case 'ENTREGA_TURNO': {
        // Con lista de relevo: el servidor arma el resumen legible («12/12 en orden», «11/12 · falta: linterna (sin pilas)»)
        // y le suma el «Algo más» que escribió el guardia.
        const lista = leerChecklist(d.checklist);
        if (lista) {
          datos.checklist = lista;
          t = conTextoLibre(resumenChecklist(lista), e.texto);
        }
        break;
      }
      case 'RECEPCION_TURNO': {
        const entrega = await this.buscarRef(companyId, e.puestoId, 'ENTREGA_TURNO', d.entregaUuid, d.entregaId);
        if (!entrega) throw new BadRequestException('No se encontró la entrega de turno. Actualiza la pantalla.');
        if (entrega.cedula === sesion.cedula) throw new BadRequestException('No puedes recibir tu propio turno.');
        const ya = await this.prisma.$queryRaw<{ id: number }[]>`
          SELECT "id" FROM "GuardiaRegistro" WHERE "companyId" = ${companyId} AND "refId" = ${entrega.id} AND "tipo" = 'RECEPCION_TURNO' LIMIT 1`;
        if (ya[0]) throw new ConflictException('Ese turno ya fue recibido.');
        refId = entrega.id;
        let conObservacion = d.conObservacion === true;
        const lista = leerChecklist(d.checklist);
        if (lista) {
          // Con lista: hay observación si quien recibe marcó distinto a quien entregó, puso una nota o escribió algo más.
          const deEntrega = checklistGuardado(entrega.datos);
          const hayDiferencia = deEntrega ? diferenciasRecepcion(deEntrega, lista).length > 0 : lista.some((f) => f.estado !== 'OK' || f.nota);
          conObservacion = hayDiferencia || !!e.texto;
          datos.checklist = lista;
          // Un ítem que ya venía en la entrega (aunque la oficina lo descartara) no se vuelve a proponer.
          for (const f of deEntrega ?? []) yaVenianEnLaEntrega.add(f.item.toLowerCase());
          t = conTextoLibre(resumenRecepcion(lista, deEntrega), e.texto);
        } else if (conObservacion && !t) {
          throw new BadRequestException('Escribe la observación.');
        }
        Object.assign(datos, { conObservacion, deNombre: entrega.guardiaNombre });
        break;
      }
      case 'CONSIGNA_LEIDA': {
        const consignaId = Number(d.consignaId);
        const c = Number.isInteger(consignaId)
          ? (await this.prisma.$queryRaw<{ id: number; titulo: string }[]>`
              SELECT "id", "titulo" FROM "GuardiaConsigna" WHERE "id" = ${consignaId} AND "companyId" = ${companyId} AND "puestoId" = ${e.puestoId}`)[0]
          : undefined;
        if (!c) throw new BadRequestException('Esa consigna ya no existe.');
        refId = c.id;
        Object.assign(datos, { consignaId: c.id, consignaTitulo: c.titulo });
        await this.prisma.$executeRaw`
          INSERT INTO "GuardiaConsignaLectura" ("consignaId", "companyId", "cedula", "nombre", "leidaEn")
          VALUES (${c.id}, ${companyId}, ${sesion.cedula}, ${sesion.nombre}, ${e.hora}) ON CONFLICT DO NOTHING`;
        break;
      }
      case 'PANICO': {
        const tipoPanico = esTipoPanico(d.tipoPanico) ? d.tipoPanico : 'PANICO';
        Object.assign(datos, { tipoPanico });
        urgente = true;
        break;
      }
    }

    let id: number;
    try {
      const filas = await this.prisma.$queryRaw<{ id: number }[]>`
        INSERT INTO "GuardiaRegistro" ("companyId", "puestoId", "fecha", "cedula", "guardiaNombre", "tipo", "categoria", "texto", "datos", "refId",
          "urgente", "fotoKey", "origenFoto", "latitud", "longitud", "precisionM", "distanciaM", "motivoSinUbicacion", "horaCelular",
          "clientUuid", "dispositivoId", "sesionId")
        VALUES (${companyId}, ${e.puestoId}, ${fechaTurno}::date, ${sesion.cedula}, ${sesion.nombre}, ${e.tipo}, ${categoria}, ${t},
          ${JSON.stringify(datos)}::jsonb, ${refId}, ${urgente}, ${fotoKey}, ${fotoKey ? e.origenFoto : null}, ${e.latitud}, ${e.longitud},
          ${e.precisionM}, ${distanciaM}, ${e.motivoSinUbicacion}, ${e.hora}, ${e.clientUuid}, ${celular.id}, ${sesion.id})
        RETURNING "id"`;
      id = filas[0].id;
    } catch (err) {
      // Dos envíos del mismo registro a la vez: el segundo choca con el índice único y se responde como duplicado.
      const ya = await this.prisma.$queryRaw<{ id: number }[]>`
        SELECT "id" FROM "GuardiaRegistro" WHERE "companyId" = ${companyId} AND "clientUuid" = ${e.clientUuid}`;
      if (ya[0]) return { ok: true as const, id: ya[0].id, duplicado: true };
      throw err;
    }

    const puestoTxt = `${puesto.nombre} (${puesto.contrato.entidad.nombre})`;
    const agregados = ((datos.checklist as ItemChecklist[] | undefined) ?? []).filter((f) => f.agregado && !yaVenianEnLaEntrega.has(f.item.toLowerCase()));
    if (agregados.length) await this.proponerItems(companyId, e.puestoId, id, sesion, agregados, puestoTxt);
    if (e.tipo === 'PANICO') {
      const tipoPanico = datos.tipoPanico as keyof typeof ETIQUETA_PANICO;
      const alerta = await this.prisma.$queryRaw<{ id: number }[]>`
        INSERT INTO "GuardiaAlerta" ("companyId", "puestoId", "registroId", "tipo", "cedula", "guardiaNombre", "texto", "latitud", "longitud", "creadaEn")
        VALUES (${companyId}, ${e.puestoId}, ${id}, ${tipoPanico}, ${sesion.cedula}, ${sesion.nombre}, ${t}, ${e.latitud}, ${e.longitud}, ${e.hora})
        RETURNING "id"`;
      resultado = { alertaId: alerta[0].id };
      void this.avisar(companyId, `ALERTA: ${ETIQUETA_PANICO[tipoPanico]} en ${puesto.nombre}`,
        `${sesion.nombre} activó «${ETIQUETA_PANICO[tipoPanico]}» en ${puestoTxt} a las ${horaEcuador(e.hora)}.${t ? ` ${t.slice(0, 200)}` : ''}`);
    } else if (e.tipo === 'NOVEDAD' && urgente) {
      void this.avisar(companyId, `Incidente en ${puesto.nombre}`, `${sesion.nombre} registró un incidente en ${puestoTxt} a las ${horaEcuador(e.hora)}: ${(t ?? 'ver foto').slice(0, 200)}`);
    } else if (e.tipo === 'RECEPCION_TURNO' && datos.conObservacion) {
      void this.avisar(companyId, 'Turno recibido con observación', `${sesion.nombre} recibió el turno de ${String(datos.deNombre)} en ${puestoTxt}: ${(t ?? '').slice(0, 200)}`);
    } else if (e.tipo === 'LLEGADA' && datos.dentroDelRadio === false) {
      void this.avisar(companyId, 'Llegada fuera del puesto', `${sesion.nombre} marcó su llegada a ${puestoTxt} a ${distanciaM ?? '?'} m del puesto.`);
    }

    // La bitácora del día se rearma sola (no hace esperar al guardia; si falla, el registro ya quedó).
    void this.rearmarBitacora(companyId, e.puestoId, fechaTurno).catch((err) =>
      this.logger.warn(`No se pudo rearmar la bitácora del puesto ${e.puestoId} (${fechaTurno}): ${(err as Error).message}`),
    );

    return { ok: true as const, id, duplicado: false, ...resultado };
  }

  // ───────────────────────────── Ítems que el guardia agrega al relevo ─────────────────────────────

  /**
   * Los ítems que un guardia agregó en un relevo quedan PENDIENTE para que la oficina decida. Si el ítem ya está en la
   * Dotación o ya hay uno parecido pendiente, no se repite. Si algo falla, el relevo ya quedó guardado.
   */
  private async proponerItems(companyId: number, puestoId: number, registroId: number, sesion: SesionGuardia, items: ItemChecklist[], puestoTxt: string) {
    try {
      const [dotacion, pendientes] = await Promise.all([
        this.bitacoras.dotacionDelPuesto(companyId, puestoId),
        this.prisma.$queryRaw<{ item: string }[]>`
          SELECT "item" FROM "GuardiaItemPropuesto" WHERE "companyId" = ${companyId} AND "puestoId" = ${puestoId} AND "estado" = 'PENDIENTE'`,
      ]);
      const existentes = [...listaDeRelevo(dotacion).map((x) => x.item), ...pendientes.map((x) => x.item)];
      const nuevos: ItemChecklist[] = [];
      for (const f of items) {
        if (existentes.some((x) => mismoArticulo(x, f.item))) continue;
        existentes.push(f.item);
        nuevos.push(f);
        await this.prisma.$executeRaw`
          INSERT INTO "GuardiaItemPropuesto" ("companyId", "puestoId", "item", "cantidad", "ambito", "registroId", "propuestoPorCedula", "propuestoPorNombre")
          VALUES (${companyId}, ${puestoId}, ${f.item}, ${f.cantidad ?? null}, ${f.ambito === 'CLIENTE' ? 'CLIENTE' : 'GEMESEG'}, ${registroId}, ${sesion.cedula}, ${sesion.nombre})`;
      }
      if (nuevos.length) {
        const lista = nuevos.map((f) => `«${f.item}»`).join(', ');
        void this.avisar(companyId, 'Ítem nuevo en la lista de relevo',
          `${sesion.nombre} agregó ${lista} al relevo de ${puestoTxt}. Acéptalo en la Dotación del puesto o descártalo desde la bitácora del puesto.`);
      }
    } catch (err) {
      this.logger.warn(`No se pudieron guardar los ítems agregados del puesto ${puestoId}: ${(err as Error).message}`);
    }
  }

  /** Lo que los guardias agregaron al relevo de un puesto (lo más nuevo primero): para la bitácora de la oficina. */
  async itemsPropuestos(companyId: number, puestoId: number) {
    const puesto = await this.prisma.cPPuestoServicio.findFirst({ where: { id: puestoId, companyId }, select: { id: true } });
    if (!puesto) throw new NotFoundException('Puesto no encontrado.');
    const filas = await this.prisma.$queryRaw<{
      id: number; item: string; cantidad: number | null; ambito: string; estado: string; registroId: number | null;
      propuestoPorNombre: string; propuestoEn: Date; resueltoPorNombre: string | null; resueltoEn: Date | null;
    }[]>`
      SELECT "id", "item", "cantidad", "ambito", "estado", "registroId", "propuestoPorNombre", "propuestoEn", "resueltoPorNombre", "resueltoEn"
      FROM "GuardiaItemPropuesto" WHERE "companyId" = ${companyId} AND "puestoId" = ${puestoId} ORDER BY "id" DESC LIMIT 100`;
    return filas.map((f) => ({
      id: f.id, item: f.item, cantidad: f.cantidad, ambito: f.ambito, estado: f.estado, registroId: f.registroId,
      propuestoPorNombre: f.propuestoPorNombre, propuestoEn: f.propuestoEn.toISOString(),
      resueltoPorNombre: f.resueltoPorNombre, resueltoEn: f.resueltoEn?.toISOString() ?? null,
    }));
  }

  private async propuestoPendiente(companyId: number, id: number) {
    const f = (await this.prisma.$queryRaw<{ id: number; puestoId: number; item: string; cantidad: number | null; ambito: string; estado: string }[]>`
      SELECT "id", "puestoId", "item", "cantidad", "ambito", "estado" FROM "GuardiaItemPropuesto" WHERE "id" = ${id} AND "companyId" = ${companyId}`)[0];
    if (!f) throw new NotFoundException('Ese ítem no existe.');
    if (f.estado !== 'PENDIENTE') throw new ConflictException('Ese ítem ya fue resuelto.');
    return f;
  }

  private async resolverPropuesto(actor: { userId: number; companyId: number; nombre: string }, id: number, estado: 'ACEPTADO' | 'DESCARTADO') {
    const n = await this.prisma.$executeRaw`
      UPDATE "GuardiaItemPropuesto" SET "estado" = ${estado}, "resueltoPorId" = ${actor.userId}, "resueltoPorNombre" = ${actor.nombre}, "resueltoEn" = now()
      WHERE "id" = ${id} AND "companyId" = ${actor.companyId} AND "estado" = 'PENDIENTE'`;
    if (n === 0) throw new ConflictException('Ese ítem ya fue resuelto.');
  }

  /** Pasa el ítem a la Dotación del puesto (con su ámbito); desde ahí sale en todos los relevos y en la hoja impresa. */
  async aceptarItemPropuesto(actor: { userId: number; companyId: number; nombre: string }, id: number) {
    const f = await this.propuestoPendiente(actor.companyId, id);
    await this.bitacoras.agregarADotacionDelPuesto(actor.companyId, f.puestoId, {
      ambito: f.ambito === 'CLIENTE' ? 'CLIENTE' : 'GEMESEG', articulo: f.item, cantidad: f.cantidad,
    });
    await this.resolverPropuesto(actor, id, 'ACEPTADO');
    return (await this.itemsPropuestos(actor.companyId, f.puestoId)).find((x) => x.id === id);
  }

  async descartarItemPropuesto(actor: { userId: number; companyId: number; nombre: string }, id: number) {
    const f = await this.propuestoPendiente(actor.companyId, id);
    await this.resolverPropuesto(actor, id, 'DESCARTADO');
    return (await this.itemsPropuestos(actor.companyId, f.puestoId)).find((x) => x.id === id);
  }

  /** Un registro anterior del mismo puesto por su clientUuid (puede venir de la misma cola) o su id. */
  private async buscarRef(companyId: number, puestoId: number, tipo: string, uuid: unknown, idCrudo: unknown) {
    const id = Number(idCrudo);
    const where = esClientUuid(uuid)
      ? Prisma.sql`"clientUuid" = ${uuid}`
      : Number.isInteger(id) && id > 0
        ? Prisma.sql`"id" = ${id}`
        : null;
    if (!where) return null;
    const filas = await this.registrosDe(companyId, Prisma.sql`"puestoId" = ${puestoId} AND "tipo" = ${tipo} AND ${where} LIMIT 1`);
    return filas[0] ?? null;
  }

  private async avisar(companyId: number, title: string, message: string) {
    try {
      const ids = await this.permissions.getCompanyUserIdsWithWriteAccess(companyId, 'OPERACIONES');
      for (const userId of ids) await this.notifications.create({ userId, companyId, title, message, link: '/operaciones' });
    } catch (err) {
      this.logger.warn(`No se pudo avisar «${title}»: ${(err as Error).message}`);
    }
  }

  // ───────────────────────────── Bitácora del día ─────────────────────────────

  /** Arma la bitácora del puesto y día con lo registrado en la app (líneas de turno + novedades) y la manda al revisor. */
  async rearmarBitacora(companyId: number, puestoId: number, fecha: string) {
    const [regs, lleg] = await Promise.all([
      this.registrosDe(companyId, Prisma.sql`"puestoId" = ${puestoId} AND "fecha" = ${fecha}::date ORDER BY "horaCelular", "id"`),
      this.prisma.$queryRaw<{ guardiaNombre: string; marcadaEn: Date; salidaEn: Date | null }[]>`
        SELECT "guardiaNombre", "marcadaEn", "salidaEn" FROM "CPLlegada"
        WHERE "companyId" = ${companyId} AND "puestoId" = ${puestoId} AND "fecha" = ${fecha}::date ORDER BY "marcadaEn"`,
    ]);
    if (regs.length === 0 && lleg.length === 0) return;
    const categoriaDe = (r: FilaRegistro): string => {
      switch (r.tipo) {
        case 'NOVEDAD': return r.categoria ?? 'OTRO';
        case 'RONDA': return 'RONDA';
        case 'VISITA_ENTRADA': case 'VISITA_SALIDA': return 'ACCESO';
        case 'VEHICULO_ENTRADA': case 'VEHICULO_SALIDA': return 'VEHICULOS';
        case 'ENTREGA_TURNO': case 'RECEPCION_TURNO': return 'ENTREGA_TURNO';
        case 'PANICO': return 'INCIDENTE';
        default: return 'OTRO';
      }
    };
    const novedades = regs
      .filter((r) => !['LLEGADA', 'SALIDA', 'CONSIGNA_LEIDA'].includes(r.tipo))
      .map((r) => ({ hora: horaEcuador(r.horaCelular), guardia: r.guardiaNombre, texto: resumenRegistro(r) + (r.fotoKey ? ' (con foto)' : ''), categoria: categoriaDe(r) }));
    const entrega = [...regs].reverse().find((r) => r.tipo === 'ENTREGA_TURNO');
    const recepcion = entrega ? regs.find((r) => r.tipo === 'RECEPCION_TURNO' && r.refId === entrega.id) : undefined;
    await this.bitacoras.armarDesdeApp(companyId, puestoId, fecha, {
      registros: lleg.map((l) => ({ guardia: l.guardiaNombre, horaEntrada: horaEcuador(l.marcadaEn), horaSalida: l.salidaEn ? horaEcuador(l.salidaEn) : null })),
      novedades,
      guardiaSaliente: entrega?.guardiaNombre ?? null,
      guardiaEntrante: recepcion?.guardiaNombre ?? null,
    });
  }
}
