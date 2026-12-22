import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PermissionsService } from '../permissions/permissions.service';
import type { SesionAutenticada } from './custodias-campo-auth.service';
import {
  errorDeHora,
  esClientUuid,
  fechaDe,
  latitud,
  longitud,
  precision,
} from './custodias-campo-seguridad.util';
import { leerJson } from './custodias-campo.util';
import { personaACargo, personasDelViaje } from './custodias-dispositivos.service';
import {
  CONFIG_SEGUIMIENTO_DEFECTO,
  MARGEN_UBICACION_TRAS_LLEGADA_MS,
  MAX_UBICACIONES_POR_ENVIO,
  PERMISOS_UBICACION,
  RETENCION_UBICACION_AUTO_DIAS,
  SEVERIDAD_ALERTA,
  TITULO_ALERTA,
  calcularProxima,
  cercaDePuntoRuta,
  cierraAlertaAtrasada,
  claveParada,
  construirMapa,
  enVentanaPurga,
  estaAtrasada,
  evaluarQuietud,
  resolverMotivosParada,
  segundosHasta,
  textoAlerta,
  type ConfigSeguimiento,
  type TipoAlerta,
} from './custodias-seguimiento.util';

const ENLACE_MONITOREO = '/custodias/monitoreo';
const LOTE_PURGA = 5000;
const MAX_LOTES_PURGA = 20;

/** Lo que hace falta para ejecutar SQL dentro o fuera de una transacción. */
type Ejecutor = {
  $queryRaw: PrismaService['$queryRaw'];
  $executeRaw: PrismaService['$executeRaw'];
};

export interface AlertaNueva {
  id: number;
  companyId: number;
  custodiaId: number;
  tipo: TipoAlerta;
  venceEn: Date | null;
}

interface ConfigFila {
  intervaloMarcacionMin: number;
  ubicacionAutoMin: number;
  toleranciaMarcacionMin: number;
  paradaMinutos: number;
  paradaRadioM: number;
  puntoRutaRadioM: number;
  paradaMotivos: unknown;
}

interface SeguimientoFila {
  custodiaId: number;
  companyId: number;
  intervaloMin: number;
  toleranciaMin: number;
  ubicacionAutoMin: number;
  iniciadoEn: Date;
  proximaMarcacionEn: Date;
  ultimaMarcacionEn: Date | null;
  ultimaLat: number | null;
  ultimaLng: number | null;
  ultimaPrecisionM: number | null;
  ultimaUbicacionEn: Date | null;
  ultimaSenalEn: Date | null;
  permisoUbicacion: string | null;
  bateria: number | null;
  paradaDesde: Date | null;
  paradaLat: number | null;
  paradaLng: number | null;
  cerradoEn: Date | null;
}

interface AlertaFila {
  id: number;
  custodiaId: number;
  numeroGuia: string;
  tipo: string;
  severidad: string;
  venceEn: Date | null;
  creadaEn: Date;
  atendidaEn: Date | null;
  atendidaNombre: string | null;
  nota: string | null;
  resueltaAuto: boolean;
  lat: number | null;
  lng: number | null;
  eventoUuid?: string | null;
}

type ViajePersonal = Parameters<typeof personasDelViaje>[0] & {
  id: number;
  custodioACargo?: string | null;
};

const esObjeto = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/**
 * Marcaciones periódicas, alarmas y monitoreo (2026-12-03, Fase C). El estado vivo de cada viaje en camino está en
 * `CustodiaSeguimiento`; `detectar` convierte «no marcó a tiempo» en alertas, y lo llaman la consola de Monitoreo
 * (cada 15 s) y Cloud Scheduler (cada minuto). Este servicio NO depende de CustodiasService (lo usa él).
 */
@Injectable()
export class CustodiasSeguimientoService {
  private readonly logger = new Logger(CustodiasSeguimientoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly permissions: PermissionsService,
    private readonly notificaciones: NotificationsService,
  ) {}

  /**
   * Revisiones extra que corren junto con `detectar` (Fase 2: «Custodia sin iniciar», ver custodias-inicio.service.ts).
   * Se registran desde su propio servicio para no acoplar este con el de inicio.
   */
  private readonly revisores: Array<(o: { companyId?: number; ahora: Date }) => Promise<void>> = [];
  registrarRevisor(fn: (o: { companyId?: number; ahora: Date }) => Promise<void>) {
    this.revisores.push(fn);
  }

  // ───────────────────────────── Configuración ─────────────────────────────

  /** Lo de seguimiento de la configuración de la empresa; sin fila usa lo de por defecto (no siembra nada). */
  async leerConfig(
    ejecutor: Ejecutor,
    companyId: number,
  ): Promise<ConfigSeguimiento> {
    const filas = await ejecutor.$queryRaw<ConfigFila[]>`
      SELECT "intervaloMarcacionMin", "ubicacionAutoMin", "toleranciaMarcacionMin", "paradaMinutos", "paradaRadioM",
             "puntoRutaRadioM", "paradaMotivos"
      FROM "CustodiaConfig" WHERE "companyId" = ${companyId}`;
    const f = filas[0];
    return {
      intervaloMarcacionMin:
        f?.intervaloMarcacionMin ??
        CONFIG_SEGUIMIENTO_DEFECTO.intervaloMarcacionMin,
      ubicacionAutoMin:
        f?.ubicacionAutoMin ?? CONFIG_SEGUIMIENTO_DEFECTO.ubicacionAutoMin,
      toleranciaMarcacionMin:
        f?.toleranciaMarcacionMin ??
        CONFIG_SEGUIMIENTO_DEFECTO.toleranciaMarcacionMin,
      paradaMinutos:
        f?.paradaMinutos ?? CONFIG_SEGUIMIENTO_DEFECTO.paradaMinutos,
      paradaRadioM: f?.paradaRadioM ?? CONFIG_SEGUIMIENTO_DEFECTO.paradaRadioM,
      puntoRutaRadioM:
        f?.puntoRutaRadioM ?? CONFIG_SEGUIMIENTO_DEFECTO.puntoRutaRadioM,
      paradaMotivos: resolverMotivosParada(f?.paradaMotivos),
    };
  }

  // ───────────────────────────── Ciclo de vida ─────────────────────────────

  /**
   * Arranca (o reinicia, si el viaje vuelve a salir) el seguimiento al marcar la salida. Copia los valores de la
   * empresa y del viaje: cambiar la configuración después no mueve un viaje que ya va en camino.
   */
  async iniciar(
    ejecutor: Ejecutor,
    viaje: {
      id: number;
      companyId: number;
      intervaloMarcacionMin?: number | null;
    },
    salidaEn: Date,
  ): Promise<void> {
    const cfg = await this.leerConfig(ejecutor, viaje.companyId);
    const intervalo = viaje.intervaloMarcacionMin ?? cfg.intervaloMarcacionMin;
    const proxima = calcularProxima(salidaEn, intervalo);
    await ejecutor.$executeRaw`
      INSERT INTO "CustodiaSeguimiento"
        ("custodiaId", "companyId", "intervaloMin", "toleranciaMin", "ubicacionAutoMin", "iniciadoEn", "proximaMarcacionEn")
      VALUES (${viaje.id}, ${viaje.companyId}, ${intervalo}, ${cfg.toleranciaMarcacionMin}, ${cfg.ubicacionAutoMin},
              ${salidaEn}, ${proxima})
      ON CONFLICT ("custodiaId") DO UPDATE SET
        "companyId" = EXCLUDED."companyId", "intervaloMin" = EXCLUDED."intervaloMin",
        "toleranciaMin" = EXCLUDED."toleranciaMin", "ubicacionAutoMin" = EXCLUDED."ubicacionAutoMin",
        "iniciadoEn" = EXCLUDED."iniciadoEn", "proximaMarcacionEn" = EXCLUDED."proximaMarcacionEn",
        "ultimaMarcacionEn" = NULL, "ultimaLat" = NULL, "ultimaLng" = NULL, "ultimaPrecisionM" = NULL,
        "ultimaUbicacionEn" = NULL, "ultimaSenalEn" = NULL, "permisoUbicacion" = NULL, "bateria" = NULL,
        "paradaDesde" = NULL, "paradaLat" = NULL, "paradaLng" = NULL, "cerradoEn" = NULL`;
  }

  /** Si el viaje en camino aún no tiene seguimiento (iba en camino antes de esta función), lo abre desde `desde`. */
  async asegurarAbierto(
    ejecutor: Ejecutor,
    viaje: { id: number; companyId: number; intervaloMarcacionMin?: number | null },
    desde: Date,
  ): Promise<void> {
    const filas = await ejecutor.$queryRaw<{ n: number }[]>`
      SELECT 1 AS "n" FROM "CustodiaSeguimiento" WHERE "custodiaId" = ${viaje.id}`;
    if (filas.length === 0) await this.iniciar(ejecutor, viaje, desde);
  }

  /**
   * Cierra el seguimiento (llegada, o el viaje vuelve al inicio). Las alertas de «no marcó» y de «parada sin
   * justificar» se cierran solas; las de carga alterada y parada no autorizada son incidentes y se quedan abiertas
   * hasta que alguien las atienda.
   */
  async cerrar(
    ejecutor: Ejecutor,
    custodiaId: number,
    ahora: Date = new Date(),
  ): Promise<void> {
    await ejecutor.$executeRaw`
      UPDATE "CustodiaSeguimiento" SET "cerradoEn" = ${ahora} WHERE "custodiaId" = ${custodiaId} AND "cerradoEn" IS NULL`;
    await ejecutor.$executeRaw`
      UPDATE "CustodiaAlerta" SET "atendidaEn" = ${ahora}, "resueltaAuto" = true
      WHERE "custodiaId" = ${custodiaId} AND "atendidaEn" IS NULL
        AND "tipo" IN ('MARCACION_ATRASADA', 'PARADA_SIN_JUSTIFICAR')`;
  }

  /**
   * La oficina cambia «Marcar cada» de un viaje que ya va en camino (null = el de la empresa). La próxima marcación
   * pasa a ser la última (o la salida) más el nuevo intervalo, pero nunca antes de este momento: así bajar el
   * intervalo no dispara una alarma de golpe.
   */
  async cambiarIntervalo(
    custodiaId: number,
    companyId: number,
    intervaloMin: number | null,
  ): Promise<void> {
    const cfg = await this.leerConfig(this.prisma, companyId);
    const intervalo = intervaloMin ?? cfg.intervaloMarcacionMin;
    await this.prisma.$executeRaw`
      UPDATE "CustodiaSeguimiento"
      SET "intervaloMin" = ${intervalo},
          "proximaMarcacionEn" = GREATEST(
            COALESCE("ultimaMarcacionEn", "iniciadoEn") + make_interval(mins => ${intervalo}::int), now())
      WHERE "custodiaId" = ${custodiaId} AND "companyId" = ${companyId} AND "cerradoEn" IS NULL`;
  }

  // ───────────────────────────── Lo que llega del celular ─────────────────────────────

  /**
   * Una marcación (evento MARCACION) ya guardada: adelanta la próxima, y si se hizo a tiempo cierra sola la alerta
   * «no marcó» de esa hora (puede llegar tarde por falta de señal).
   */
  async alRegistrarMarcacion(
    ejecutor: Ejecutor,
    custodiaId: number,
    ocurridoEn: Date,
  ): Promise<void> {
    const filas = await ejecutor.$queryRaw<SeguimientoFila[]>`
      SELECT * FROM "CustodiaSeguimiento" WHERE "custodiaId" = ${custodiaId} AND "cerradoEn" IS NULL FOR UPDATE`;
    const s = filas[0];
    if (!s) return;
    const abiertas = await ejecutor.$queryRaw<{ id: number; venceEn: Date }[]>`
      SELECT "id", "venceEn" FROM "CustodiaAlerta"
      WHERE "custodiaId" = ${custodiaId} AND "tipo" = 'MARCACION_ATRASADA' AND "atendidaEn" IS NULL AND "venceEn" IS NOT NULL`;
    const ids = abiertas
      .filter((a) =>
        cierraAlertaAtrasada(
          ocurridoEn,
          a.venceEn,
          s.toleranciaMin,
          s.intervaloMin,
        ),
      )
      .map((a) => a.id);
    if (ids.length > 0) {
      await ejecutor.$executeRaw`
        UPDATE "CustodiaAlerta" SET "atendidaEn" = now(), "resueltaAuto" = true WHERE "id" = ANY(${ids}::int[])`;
    }
    const base = s.ultimaMarcacionEn ?? s.iniciadoEn;
    if (ocurridoEn.getTime() > base.getTime()) {
      await ejecutor.$executeRaw`
        UPDATE "CustodiaSeguimiento"
        SET "ultimaMarcacionEn" = ${ocurridoEn}, "proximaMarcacionEn" = ${calcularProxima(ocurridoEn, s.intervaloMin)},
            "ultimaSenalEn" = now()
        WHERE "custodiaId" = ${custodiaId}`;
    }
  }

  /**
   * Un evento con coordenadas (salida, punto, marcación, novedad, llegada): se guarda como punto de ubicación y
   * actualiza la última posición y la última señal del seguimiento, si sigue abierto.
   */
  async alRegistrarEventoConUbicacion(
    ejecutor: Ejecutor,
    viaje: { id: number; companyId: number },
    e: {
      clientUuid: string;
      tipo: string;
      ocurridoEn: Date;
      lat: number | null;
      lng: number | null;
      precisionM: number | null;
    },
  ): Promise<void> {
    if (e.lat === null || e.lng === null) {
      await ejecutor.$executeRaw`
        UPDATE "CustodiaSeguimiento" SET "ultimaSenalEn" = now() WHERE "custodiaId" = ${viaje.id} AND "cerradoEn" IS NULL`;
      return;
    }
    const origen = e.tipo === 'MARCACION' ? 'MARCACION' : 'EVENTO';
    // El prefijo «e:» no puede chocar con el id de un punto automático (el celular solo manda letras, números y guiones).
    await ejecutor.$executeRaw`
      INSERT INTO "CustodiaUbicacion" ("custodiaId", "companyId", "clientUuid", "lat", "lng", "precisionM", "tomadaEn", "origen")
      VALUES (${viaje.id}, ${viaje.companyId}, ${'e:' + e.clientUuid}, ${e.lat}, ${e.lng}, ${e.precisionM}, ${e.ocurridoEn}, ${origen})
      ON CONFLICT ("clientUuid") DO NOTHING`;
    await ejecutor.$executeRaw`
      UPDATE "CustodiaSeguimiento"
      SET "ultimaSenalEn" = now(),
          "ultimaLat" = CASE WHEN "ultimaUbicacionEn" IS NULL OR "ultimaUbicacionEn" < ${e.ocurridoEn} THEN ${e.lat} ELSE "ultimaLat" END,
          "ultimaLng" = CASE WHEN "ultimaUbicacionEn" IS NULL OR "ultimaUbicacionEn" < ${e.ocurridoEn} THEN ${e.lng} ELSE "ultimaLng" END,
          "ultimaPrecisionM" = CASE WHEN "ultimaUbicacionEn" IS NULL OR "ultimaUbicacionEn" < ${e.ocurridoEn} THEN ${e.precisionM} ELSE "ultimaPrecisionM" END,
          "ultimaUbicacionEn" = CASE WHEN "ultimaUbicacionEn" IS NULL OR "ultimaUbicacionEn" < ${e.ocurridoEn} THEN ${e.ocurridoEn}::timestamptz ELSE "ultimaUbicacionEn" END
      WHERE "custodiaId" = ${viaje.id} AND "cerradoEn" IS NULL`;
  }

  /** Una parada justificada por el custodio cierra sola el aviso «parada sin justificar» abierto. */
  async alRegistrarParada(
    ejecutor: Ejecutor,
    custodiaId: number,
  ): Promise<void> {
    await ejecutor.$executeRaw`
      UPDATE "CustodiaAlerta" SET "atendidaEn" = now(), "resueltaAuto" = true
      WHERE "custodiaId" = ${custodiaId} AND "tipo" = 'PARADA_SIN_JUSTIFICAR' AND "atendidaEn" IS NULL`;
  }

  /** Crea la alerta de un evento (carga alterada, parada no autorizada). Repetir el mismo evento no la duplica. */
  async alertaDeEvento(
    ejecutor: Ejecutor,
    a: {
      companyId: number;
      custodiaId: number;
      tipo: 'CARGA_ALTERADA' | 'PARADA_NO_AUTORIZADA';
      eventoUuid: string;
      lat: number | null;
      lng: number | null;
    },
  ): Promise<AlertaNueva | null> {
    const filas = await ejecutor.$queryRaw<{ id: number }[]>`
      INSERT INTO "CustodiaAlerta" ("companyId", "custodiaId", "tipo", "severidad", "clave", "eventoUuid", "lat", "lng")
      VALUES (${a.companyId}, ${a.custodiaId}, ${a.tipo}, ${SEVERIDAD_ALERTA[a.tipo]}, ${a.eventoUuid}, ${a.eventoUuid},
              ${a.lat}, ${a.lng})
      ON CONFLICT ("custodiaId", "tipo", "clave") DO NOTHING
      RETURNING "id"`;
    return filas[0]
      ? {
          id: filas[0].id,
          companyId: a.companyId,
          custodiaId: a.custodiaId,
          tipo: a.tipo,
          venceEn: null,
        }
      : null;
  }

  /** El bloque `seguimiento` que ve el celular (sin cédulas ni teléfonos). */
  async bloqueCelular(
    viaje: {
      id: number;
      estado: string;
      intervaloMarcacionMin?: number | null;
    },
    cfg: ConfigSeguimiento,
  ) {
    const [segFilas, marcaciones] = await Promise.all([
      this.prisma.$queryRaw<
        SeguimientoFila[]
      >`SELECT * FROM "CustodiaSeguimiento" WHERE "custodiaId" = ${viaje.id}`,
      this.prisma.$queryRaw<
        { clientUuid: string; ocurridoEn: Date; datos: unknown; texto: string | null }[]
      >`
        SELECT "clientUuid", "ocurridoEn", "datos", "texto" FROM "CustodiaEvento"
        WHERE "custodiaId" = ${viaje.id} AND "tipo" = 'MARCACION' ORDER BY "ocurridoEn" ASC, "id" ASC`,
    ]);
    const s = segFilas[0];
    const activo = !!s && !s.cerradoEn && viaje.estado === 'EN_CAMINO';
    return {
      activo,
      intervaloMin: activo
        ? s.intervaloMin
        : (viaje.intervaloMarcacionMin ?? cfg.intervaloMarcacionMin),
      proximaMarcacionEn: activo ? s.proximaMarcacionEn.toISOString() : null,
      ultimaMarcacionEn: marcaciones.length
        ? marcaciones[marcaciones.length - 1].ocurridoEn.toISOString()
        : null,
      toleranciaMin: activo ? s.toleranciaMin : cfg.toleranciaMarcacionMin,
      ubicacionAutoMin: activo ? s.ubicacionAutoMin : cfg.ubicacionAutoMin,
      paradaMinutos: cfg.paradaMinutos,
      paradaRadioM: cfg.paradaRadioM,
      puntoRutaRadioM: cfg.puntoRutaRadioM,
      paradaMotivos: cfg.paradaMotivos,
      marcaciones: marcaciones.map((m) => ({
        clientUuid: m.clientUuid,
        ocurridoEn: m.ocurridoEn.toISOString(),
        intacta:
          leerJson<Record<string, unknown>>(m.datos, {}).intacta !== false,
        // Lo que el custodio escribió en la marcación (sale en el resumen del viaje terminado).
        texto: (m.texto ?? '').trim() || null,
      })),
      servidorEn: new Date().toISOString(),
    };
  }

  /**
   * POST /custodias/campo/ubicaciones: un lote de puntos automáticos (también sirve de latido con `items: []`).
   * Cada punto lleva un `clientUuid` y reenviarlo no duplica. Un punto no válido se descarta sin tumbar el lote
   * (el celular ya no lo podría arreglar). Solo cuentan los puntos de un viaje en camino (o recién terminado).
   */
  async recibirUbicaciones(sesion: SesionAutenticada, cuerpo: unknown) {
    if (!esObjeto(cuerpo))
      throw new BadRequestException('El envío no es válido.');
    const items = cuerpo.items === undefined ? [] : cuerpo.items;
    if (!Array.isArray(items))
      throw new BadRequestException('El envío no es válido.');
    if (items.length > MAX_UBICACIONES_POR_ENVIO) {
      throw new BadRequestException(
        `Máximo ${MAX_UBICACIONES_POR_ENVIO} puntos por envío.`,
      );
    }
    const permiso =
      typeof cuerpo.permiso === 'string' &&
      (PERMISOS_UBICACION as readonly string[]).includes(cuerpo.permiso)
        ? cuerpo.permiso
        : null;
    const bateria =
      typeof cuerpo.bateria === 'number' &&
      Number.isFinite(cuerpo.bateria) &&
      cuerpo.bateria >= 0 &&
      cuerpo.bateria <= 100
        ? Math.round(cuerpo.bateria)
        : null;

    const v = await this.prisma.custodia.findFirst({
      where: { id: sesion.custodiaId, companyId: sesion.companyId },
      select: {
        id: true,
        companyId: true,
        estado: true,
        createdAt: true,
        updatedAt: true,
        fechaHoraLlegada: true,
        rutaId: true,
        intervaloMarcacionMin: true,
      },
    });
    if (!v) throw new NotFoundException('Viaje no encontrado.');
    const cfg = await this.leerConfig(this.prisma, v.companyId);

    // Antes de salir no hay nada que guardar; con el viaje terminado solo se acepta lo que llegó tarde por falta de señal.
    const llegada = (v.fechaHoraLlegada ?? v.updatedAt).getTime();
    const puntos: {
      uuid: string;
      lat: number;
      lng: number;
      prec: number | null;
      tomada: Date;
    }[] = [];
    let descartados = 0;
    if (v.estado !== 'LISTO_PARA_CUSTODIAR') {
      const vistos = new Set<string>();
      for (const crudo of items) {
        const it = esObjeto(crudo) ? crudo : {};
        const lat = latitud(it.lat);
        const lng = longitud(it.lng);
        const tomada = fechaDe(it.tomadaEn);
        if (
          !esClientUuid(it.clientUuid) ||
          vistos.has(it.clientUuid) ||
          lat === null ||
          lng === null ||
          !tomada ||
          errorDeHora(tomada, v.createdAt) ||
          (v.estado === 'LLEGO' &&
            tomada.getTime() > llegada + MARGEN_UBICACION_TRAS_LLEGADA_MS)
        ) {
          descartados++;
          continue;
        }
        vistos.add(it.clientUuid);
        puntos.push({
          uuid: it.clientUuid,
          lat,
          lng,
          prec: precision(it.precisionM),
          tomada,
        });
      }
      puntos.sort((a, b) => a.tomada.getTime() - b.tomada.getTime());
    }

    let guardados = 0;
    const alertas: AlertaNueva[] = [];
    if (v.estado !== 'LISTO_PARA_CUSTODIAR') {
      await this.prisma.$transaction(async (tx) => {
        // Mismo orden de bloqueo que al procesar un evento (primero el viaje, luego su seguimiento): sin interbloqueos.
        await tx.$queryRaw`SELECT "id" FROM "Custodia" WHERE "id" = ${v.id} FOR NO KEY UPDATE`;
        // Un viaje que ya iba en camino antes de esta función no tiene seguimiento: se abre ahora (no desde su salida).
        if (v.estado === 'EN_CAMINO') await this.asegurarAbierto(tx, v, new Date());
        const filas = await tx.$queryRaw<SeguimientoFila[]>`
          SELECT * FROM "CustodiaSeguimiento" WHERE "custodiaId" = ${v.id} AND "cerradoEn" IS NULL FOR UPDATE`;
        const s = filas[0] && v.estado === 'EN_CAMINO' ? filas[0] : undefined;

        let nuevos = puntos;
        if (puntos.length > 0) {
          const insertados = await tx.$queryRaw<{ clientUuid: string }[]>`
            INSERT INTO "CustodiaUbicacion" ("custodiaId", "companyId", "clientUuid", "lat", "lng", "precisionM", "tomadaEn", "origen")
            SELECT ${v.id}::int, ${v.companyId}::int, u."uuid", u."lat", u."lng", NULLIF(u."prec", -1), u."tomada", 'AUTO'
            FROM unnest(${puntos.map((p) => p.uuid)}::text[], ${puntos.map((p) => p.lat)}::float8[],
                        ${puntos.map((p) => p.lng)}::float8[], ${puntos.map((p) => p.prec ?? -1)}::float8[],
                        ${puntos.map((p) => p.tomada.toISOString())}::timestamptz[])
              AS u("uuid", "lat", "lng", "prec", "tomada")
            ON CONFLICT ("clientUuid") DO NOTHING
            RETURNING "clientUuid"`;
          const nuevosUuid = new Set(insertados.map((i) => i.clientUuid));
          guardados = nuevosUuid.size;
          nuevos = puntos.filter((p) => nuevosUuid.has(p.uuid));
        }
        if (!s) return;

        // Estado de la parada y última posición, punto por punto en orden de hora.
        let parada = {
          paradaDesde: s.paradaDesde,
          paradaLat: s.paradaLat,
          paradaLng: s.paradaLng,
        };
        let enParada: { desde: Date; lat: number; lng: number } | null = null;
        const masNuevos = nuevos.filter(
          (p) => !s.ultimaUbicacionEn || p.tomada > s.ultimaUbicacionEn,
        );
        const ultima =
          masNuevos.length > 0 ? masNuevos[masNuevos.length - 1] : null;
        for (const p of nuevos) {
          if (p.tomada < s.iniciadoEn) continue;
          const r = evaluarQuietud(
            parada,
            { lat: p.lat, lng: p.lng, tomadaEn: p.tomada },
            cfg.paradaMinutos,
            cfg.paradaRadioM,
          );
          parada = r.estado;
          if (
            r.enParada &&
            parada.paradaDesde &&
            parada.paradaLat !== null &&
            parada.paradaLng !== null
          ) {
            enParada = {
              desde: parada.paradaDesde,
              lat: parada.paradaLat,
              lng: parada.paradaLng,
            };
          }
        }
        if (enParada) {
          const nueva = await this.avisarParadaSinJustificar(
            tx,
            v,
            enParada,
            cfg,
          );
          if (nueva) alertas.push(nueva);
        }

        await tx.$executeRaw`
          UPDATE "CustodiaSeguimiento"
          SET "ultimaSenalEn" = now(),
              "permisoUbicacion" = COALESCE(${permiso}, "permisoUbicacion"),
              "bateria" = COALESCE(${bateria}::int, "bateria"),
              "ultimaLat" = COALESCE(${ultima?.lat ?? null}::float8, "ultimaLat"),
              "ultimaLng" = COALESCE(${ultima?.lng ?? null}::float8, "ultimaLng"),
              "ultimaPrecisionM" = CASE WHEN ${ultima ? true : false}::boolean THEN ${ultima?.prec ?? null}::float8 ELSE "ultimaPrecisionM" END,
              "ultimaUbicacionEn" = COALESCE(${ultima?.tomada ?? null}::timestamptz, "ultimaUbicacionEn"),
              "paradaDesde" = ${parada.paradaDesde}::timestamptz,
              "paradaLat" = ${parada.paradaLat}::float8,
              "paradaLng" = ${parada.paradaLng}::float8
          WHERE "custodiaId" = ${v.id}`;
      });
    }
    await this.notificarAlertas(alertas);
    return {
      guardados,
      descartados,
      seguimiento: await this.bloqueCelular(v, cfg),
    };
  }

  /**
   * Regla de quietud: lleva más de `paradaMinutos` dentro del radio. No se avisa si está cerca de un punto de la ruta
   * con coordenadas ni si el custodio ya justificó una parada desde que se detuvo. Un aviso por parada.
   */
  private async avisarParadaSinJustificar(
    ejecutor: Ejecutor,
    v: { id: number; companyId: number; rutaId: number | null },
    p: { desde: Date; lat: number; lng: number },
    cfg: ConfigSeguimiento,
  ): Promise<AlertaNueva | null> {
    if (v.rutaId) {
      const puntos = await ejecutor.$queryRaw<{ lat: number; lng: number }[]>`
        SELECT "lat", "lng" FROM "CustodiaRutaPunto" WHERE "rutaId" = ${v.rutaId} AND "lat" IS NOT NULL AND "lng" IS NOT NULL`;
      if (cercaDePuntoRuta(p, puntos, cfg.puntoRutaRadioM)) return null;
    }
    const justificada = await ejecutor.$queryRaw<{ id: number }[]>`
      SELECT "id" FROM "CustodiaEvento"
      WHERE "custodiaId" = ${v.id} AND "tipo" = 'NOVEDAD' AND "novedadTipo" = 'PARADA' AND "ocurridoEn" >= ${p.desde} LIMIT 1`;
    if (justificada.length > 0) return null;
    const filas = await ejecutor.$queryRaw<{ id: number }[]>`
      INSERT INTO "CustodiaAlerta" ("companyId", "custodiaId", "tipo", "severidad", "clave", "lat", "lng")
      VALUES (${v.companyId}, ${v.id}, 'PARADA_SIN_JUSTIFICAR', 'AVISO', ${claveParada(p.desde)}, ${p.lat}, ${p.lng})
      ON CONFLICT ("custodiaId", "tipo", "clave") DO NOTHING
      RETURNING "id"`;
    return filas[0]
      ? {
          id: filas[0].id,
          companyId: v.companyId,
          custodiaId: v.id,
          tipo: 'PARADA_SIN_JUSTIFICAR',
          venceEn: null,
        }
      : null;
  }

  // ───────────────────────────── Detección ─────────────────────────────

  /**
   * Convierte «no marcó a tiempo» en alertas: una por cada intervalo vencido (la clave junta la hora esperada y
   * cuántos intervalos pasaron). Un solo INSERT … SELECT: dos llamadas a la vez nunca repiten una alerta. Después
   * avisa en la app a quienes escriben en Operaciones. Con `dryRun` solo cuenta lo que se crearía.
   */
  async detectar(
    opciones: { companyId?: number; ahora?: Date; dryRun?: boolean } = {},
  ) {
    const ahora = opciones.ahora ?? new Date();
    const companyId = opciones.companyId ?? null;
    if (opciones.dryRun) {
      const pendientes = await this.prisma.$queryRaw<{ custodiaId: number }[]>`
        SELECT s."custodiaId"
        FROM "CustodiaSeguimiento" s JOIN "Custodia" c ON c."id" = s."custodiaId"
        WHERE s."cerradoEn" IS NULL AND c."estado" = 'EN_CAMINO'
          AND s."proximaMarcacionEn" + make_interval(mins => s."toleranciaMin") < ${ahora}::timestamptz
          AND (${companyId}::int IS NULL OR s."companyId" = ${companyId}::int)
          AND NOT EXISTS (
            SELECT 1 FROM "CustodiaAlerta" a
            WHERE a."custodiaId" = s."custodiaId" AND a."tipo" = 'MARCACION_ATRASADA'
              AND a."clave" = floor(extract(epoch from s."proximaMarcacionEn"))::bigint::text || ':' ||
                  GREATEST(0, floor(extract(epoch from (${ahora}::timestamptz - s."proximaMarcacionEn")) / (s."intervaloMin" * 60)))::bigint::text)`;
      return { dryRun: true, creadas: pendientes.length };
    }
    const nuevas = await this.prisma.$queryRaw<
      { id: number; companyId: number; custodiaId: number; venceEn: Date }[]
    >`
      INSERT INTO "CustodiaAlerta" ("companyId", "custodiaId", "tipo", "severidad", "clave", "venceEn", "lat", "lng")
      SELECT s."companyId", s."custodiaId", 'MARCACION_ATRASADA', 'ALARMA',
             floor(extract(epoch from s."proximaMarcacionEn"))::bigint::text || ':' ||
               GREATEST(0, floor(extract(epoch from (${ahora}::timestamptz - s."proximaMarcacionEn")) / (s."intervaloMin" * 60)))::bigint::text,
             s."proximaMarcacionEn", s."ultimaLat", s."ultimaLng"
      FROM "CustodiaSeguimiento" s JOIN "Custodia" c ON c."id" = s."custodiaId"
      WHERE s."cerradoEn" IS NULL AND c."estado" = 'EN_CAMINO'
        AND s."proximaMarcacionEn" + make_interval(mins => s."toleranciaMin") < ${ahora}::timestamptz
        AND (${companyId}::int IS NULL OR s."companyId" = ${companyId}::int)
      ON CONFLICT ("custodiaId", "tipo", "clave") DO NOTHING
      RETURNING "id", "companyId", "custodiaId", "venceEn"`;
    await this.notificarAlertas(
      nuevas.map((n) => ({ ...n, tipo: 'MARCACION_ATRASADA' as const })),
    );
    for (const revisar of this.revisores) {
      try {
        await revisar({ companyId: opciones.companyId, ahora });
      } catch (err) {
        this.logger.warn(`Una revisión extra del seguimiento falló: ${(err as Error).message}`);
      }
    }
    return { dryRun: false, creadas: nuevas.length };
  }

  /** Aviso en la app a quienes pueden escribir en Operaciones, solo por las ALARMA. Si falla, la alerta ya quedó guardada. */
  async notificarAlertas(alertas: AlertaNueva[]): Promise<void> {
    const alarmas = alertas.filter(
      (a) => SEVERIDAD_ALERTA[a.tipo] === 'ALARMA',
    );
    if (alarmas.length === 0) return;
    try {
      const guias = await this.prisma.$queryRaw<
        { id: number; numeroGuia: string }[]
      >`
        SELECT "id", "numeroGuia" FROM "Custodia" WHERE "id" = ANY(${[...new Set(alarmas.map((a) => a.custodiaId))]}::int[])`;
      const guiaDe = new Map(guias.map((g) => [g.id, g.numeroGuia]));
      const destinosPorEmpresa = new Map<number, number[]>();
      for (const a of alarmas) {
        if (!destinosPorEmpresa.has(a.companyId)) {
          destinosPorEmpresa.set(
            a.companyId,
            await this.permissions.getCompanyUserIdsWithWriteAccess(
              a.companyId,
              'CUSTODIAS',
            ),
          );
        }
        const guia = guiaDe.get(a.custodiaId) ?? `Viaje ${a.custodiaId}`;
        for (const userId of destinosPorEmpresa.get(a.companyId) ?? []) {
          await this.notificaciones.create({
            userId,
            companyId: a.companyId,
            title: TITULO_ALERTA[a.tipo],
            message: textoAlerta(a.tipo, guia, a.venceEn).slice(0, 600),
            link: ENLACE_MONITOREO,
          });
        }
      }
    } catch (err) {
      this.logger.warn(
        `No se pudieron avisar las alertas de custodias: ${(err as Error).message}`,
      );
    }
  }

  // ───────────────────────────── Cron ─────────────────────────────

  /**
   * Lo que hace Cloud Scheduler cada minuto: detecta marcaciones atrasadas de todas las empresas y, entre las 03:00 y
   * las 03:01 de Ecuador, borra en lote los puntos automáticos de más de 400 días.
   */
  async revisar(opciones: { ahora?: Date; dryRun?: boolean } = {}) {
    const ahora = opciones.ahora ?? new Date();
    const deteccion = await this.detectar({ ahora, dryRun: opciones.dryRun });
    let purgadas = 0;
    const ventana = enVentanaPurga(ahora);
    if (ventana)
      purgadas = await this.purgarUbicaciones(ahora, opciones.dryRun === true);
    return {
      ...deteccion,
      ventanaPurga: ventana,
      ubicacionesPurgadas: purgadas,
    };
  }

  async purgarUbicaciones(ahora: Date, dryRun: boolean): Promise<number> {
    const limite = new Date(
      ahora.getTime() - RETENCION_UBICACION_AUTO_DIAS * 24 * 3600_000,
    );
    if (dryRun) {
      const f = await this.prisma.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS "n" FROM "CustodiaUbicacion" WHERE "origen" = 'AUTO' AND "tomadaEn" < ${limite}`;
      return f[0]?.n ?? 0;
    }
    let total = 0;
    for (let i = 0; i < MAX_LOTES_PURGA; i++) {
      const n = await this.prisma.$executeRaw`
        DELETE FROM "CustodiaUbicacion"
        WHERE "id" IN (SELECT "id" FROM "CustodiaUbicacion" WHERE "origen" = 'AUTO' AND "tomadaEn" < ${limite} LIMIT ${LOTE_PURGA})`;
      total += n;
      if (n < LOTE_PURGA) break;
    }
    return total;
  }

  // ───────────────────────────── Oficina ─────────────────────────────

  private mapearAlerta(a: AlertaFila) {
    return {
      id: a.id,
      custodiaId: a.custodiaId,
      numeroGuia: a.numeroGuia,
      tipo: a.tipo,
      severidad: a.severidad,
      venceEn: a.venceEn?.toISOString() ?? null,
      creadaEn: a.creadaEn.toISOString(),
      atendidaEn: a.atendidaEn?.toISOString() ?? null,
      atendidaNombre: a.atendidaNombre,
      nota: a.nota,
      resueltaAuto: a.resueltaAuto,
      texto: textoAlerta(a.tipo, a.numeroGuia, a.venceEn),
      lat: a.lat,
      lng: a.lng,
    };
  }

  /** El teléfono del custodio que lleva el celular: solo la oficina lo ve. Sin ficha o sin teléfono, null. */
  async telefonosDe(companyId: number, viajes: ViajePersonal[]) {
    const resultado = new Map<
      number,
      { nombre: string | null; telefono: string | null }
    >();
    const personas = new Map<number, { nombre: string; cedula: string }>();
    for (const v of viajes) {
      // Quien va a cargo (chofer o custodio) lleva el celular; sin elegir, el primer custodio y, si no hay, el chofer.
      const elegido = personaACargo(v);
      if (elegido)
        personas.set(v.id, { nombre: elegido.nombre, cedula: elegido.cedula });
      else resultado.set(v.id, { nombre: null, telefono: null });
    }
    if (personas.size === 0) return resultado;

    // La ficha vive bajo la cédula del viaje o, si el viaje no la tiene, bajo la clave interna del guardia (por nombre).
    const nombres = [
      ...new Set(
        [...personas.values()].filter((p) => !p.cedula).map((p) => p.nombre),
      ),
    ];
    const guardias = nombres.length
      ? await this.prisma.employeeDriveFolder.findMany({
          where: {
            companyId,
            folderType: 'CUSTODIAS',
            OR: nombres.map((n) => ({
              employeeName: { equals: n, mode: 'insensitive' as const },
            })),
          },
          select: { employeeName: true, cedula: true },
        })
      : [];
    const claveDe = (p: { nombre: string; cedula: string }): string[] => {
      if (p.cedula) return [p.cedula];
      return guardias
        .filter(
          (g) => g.employeeName.trim().toLowerCase() === p.nombre.toLowerCase(),
        )
        .map((g) => g.cedula);
    };
    const todas = [...new Set([...personas.values()].flatMap(claveDe))];
    const fichas = todas.length
      ? await this.prisma.guardiaFichaPersonal.findMany({
          where: { companyId, cedula: { in: todas } },
          select: { cedula: true, telefono: true },
        })
      : [];
    const telefonoDe = new Map(
      fichas.map((f) => [
        f.cedula.toUpperCase().replace(/\s+/g, ''),
        (f.telefono ?? '').trim() || null,
      ]),
    );
    // La lista de Guardias (la que edita RRHH/Custodias) guarda el teléfono en `OpGuardia`; la ficha de Drive puede no tenerlo.
    // Lo que falta en la ficha se completa desde ahí, por cédula (así «Llamar» sirve para quien sí tiene teléfono en Guardias).
    const sinTelefono = todas.map((c) => c.toUpperCase().replace(/\s+/g, '')).filter((c) => !telefonoDe.get(c));
    if (sinTelefono.length) {
      const filas = await this.prisma.$queryRaw<{ cedula: string; telefono: string | null }[]>`
        SELECT upper(regexp_replace("cedula", '\s+', '', 'g')) AS "cedula", "telefono"
        FROM "OpGuardia"
        WHERE "companyId" = ${companyId} AND "cedula" IS NOT NULL
          AND upper(regexp_replace("cedula", '\s+', '', 'g')) = ANY(${sinTelefono}::text[])`;
      for (const f of filas) {
        const t = (f.telefono ?? '').trim();
        if (t && !telefonoDe.get(f.cedula)) telefonoDe.set(f.cedula, t);
      }
    }
    for (const [id, p] of personas) {
      const tel =
        claveDe(p)
          .map((c) => telefonoDe.get(c.toUpperCase().replace(/\s+/g, '')) ?? null)
          .find(Boolean) ?? null;
      resultado.set(id, { nombre: p.nombre, telefono: tel });
    }
    return resultado;
  }

  /** GET /custodias/monitoreo: antes revisa quién no marcó, y devuelve los viajes en camino y las alertas abiertas. */
  async monitoreo(companyId: number) {
    await this.detectar({ companyId });
    const ahora = new Date();
    const seguimientos = await this.prisma.$queryRaw<SeguimientoFila[]>`
      SELECT * FROM "CustodiaSeguimiento" s
      WHERE s."companyId" = ${companyId} AND s."cerradoEn" IS NULL
        AND EXISTS (SELECT 1 FROM "Custodia" c WHERE c."id" = s."custodiaId" AND c."estado" = 'EN_CAMINO')
      ORDER BY s."proximaMarcacionEn" ASC`;
    const ids = seguimientos.map((s) => s.custodiaId);
    const [viajes, marcaciones, alertasFilas] = await Promise.all([
      ids.length
        ? this.prisma.custodia.findMany({
            where: { id: { in: ids }, companyId },
          })
        : Promise.resolve([]),
      this.prisma.$queryRaw<
        {
          custodiaId: number;
          ocurridoEn: Date;
          datos: unknown;
          autorNombre: string | null;
        }[]
      >`
        SELECT DISTINCT ON ("custodiaId") "custodiaId", "ocurridoEn", "datos", "autorNombre" FROM "CustodiaEvento"
        WHERE "custodiaId" = ANY(${ids}::int[]) AND "tipo" = 'MARCACION'
        ORDER BY "custodiaId", "ocurridoEn" DESC, "id" DESC`,
      this.prisma.$queryRaw<AlertaFila[]>`
        SELECT a."id", a."custodiaId", c."numeroGuia", a."tipo", a."severidad", a."venceEn", a."creadaEn", a."atendidaEn",
               a."atendidaNombre", a."nota", a."resueltaAuto", a."lat", a."lng"
        FROM "CustodiaAlerta" a JOIN "Custodia" c ON c."id" = a."custodiaId"
        WHERE a."companyId" = ${companyId} AND a."atendidaEn" IS NULL
        ORDER BY a."creadaEn" DESC, a."id" DESC`,
    ]);
    const viajePorId = new Map(viajes.map((v) => [v.id, v]));
    const marcacionDe = new Map(marcaciones.map((m) => [m.custodiaId, m]));
    const abiertasPor = new Map<number, number>();
    for (const a of alertasFilas)
      abiertasPor.set(a.custodiaId, (abiertasPor.get(a.custodiaId) ?? 0) + 1);
    const telefonos = await this.telefonosDe(companyId, viajes);
    // Viajes que llegaron en las últimas 48 h y se cerraron SIN la firma del cliente (con el motivo del custodio): la oficina
    // los ve en Monitoreo aunque ya no vayan en camino (2026-12-22).
    const sinFirma = await this.prisma.$queryRaw<
      { custodiaId: number; numeroGuia: string; cliente: string; motivo: string; llegoEn: Date }[]
    >`
      SELECT "id" AS "custodiaId", "numeroGuia", "cliente", "cierreSinFirmaMotivo" AS "motivo",
             COALESCE("fechaHoraLlegada", "updatedAt") AS "llegoEn"
        FROM "Custodia"
       WHERE "companyId" = ${companyId} AND "estado"::text = 'LLEGO' AND "cierreSinFirmaMotivo" IS NOT NULL
         AND COALESCE("fechaHoraLlegada", "updatedAt") > now() - interval '48 hours'
       ORDER BY COALESCE("fechaHoraLlegada", "updatedAt") DESC
       LIMIT 20`.catch(() => []);

    return {
      ahora: ahora.toISOString(),
      sinFirma: sinFirma.map((f) => ({
        custodiaId: f.custodiaId,
        numeroGuia: f.numeroGuia,
        cliente: (f.cliente ?? '').trim(),
        motivo: f.motivo,
        llegoEn: new Date(f.llegoEn).toISOString(),
      })),
      viajes: seguimientos
        .filter((s) => viajePorId.has(s.custodiaId))
        .map((s) => {
          const v = viajePorId.get(s.custodiaId)!;
          const m = marcacionDe.get(s.custodiaId);
          const tel = telefonos.get(s.custodiaId);
          return {
            custodiaId: s.custodiaId,
            numeroGuia: v.numeroGuia,
            cliente: (v.cliente ?? '').trim(),
            tipo: String(v.tipoCustodia),
            placa: v.placa ?? '',
            patrulla: v.patrulla ?? '',
            salioEn: (v.fechaHoraSalida ?? s.iniciadoEn).toISOString(),
            custodioNombre: tel?.nombre ?? null,
            custodioTelefono: tel?.telefono ?? null,
            intervaloMin: s.intervaloMin,
            toleranciaMin: s.toleranciaMin,
            proximaMarcacionEn: s.proximaMarcacionEn.toISOString(),
            segundosParaProxima: segundosHasta(s.proximaMarcacionEn, ahora),
            atrasado: ahora.getTime() > s.proximaMarcacionEn.getTime(),
            // «Atrasada» a secas es la hora ya pasada; la alarma sale pasada la tolerancia (estaAtrasada).
            alarmada: estaAtrasada(
              s.proximaMarcacionEn,
              s.toleranciaMin,
              ahora,
            ),
            ultimaMarcacion: m
              ? {
                  ocurridoEn: m.ocurridoEn.toISOString(),
                  intacta:
                    leerJson<Record<string, unknown>>(m.datos, {}).intacta !==
                    false,
                  autorNombre: m.autorNombre,
                }
              : null,
            ultimaUbicacion:
              s.ultimaLat !== null &&
              s.ultimaLng !== null &&
              s.ultimaUbicacionEn
                ? {
                    lat: s.ultimaLat,
                    lng: s.ultimaLng,
                    precisionM: s.ultimaPrecisionM,
                    tomadaEn: s.ultimaUbicacionEn.toISOString(),
                  }
                : null,
            ultimaSenalEn: s.ultimaSenalEn?.toISOString() ?? null,
            permisoUbicacion: s.permisoUbicacion,
            bateria: s.bateria,
            alertasAbiertas: abiertasPor.get(s.custodiaId) ?? 0,
          };
        }),
      alertas: alertasFilas.map((a) => this.mapearAlerta(a)),
    };
  }

  /** POST /custodias/monitoreo/alertas/:id/atender. Atender una alerta ya atendida no cambia nada. */
  async atender(
    companyId: number,
    alertaId: number,
    userId: number,
    nota: unknown,
  ) {
    const texto = typeof nota === 'string' ? nota.trim().slice(0, 500) : '';
    const usuario = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { fullName: true },
    });
    await this.prisma.$executeRaw`
      UPDATE "CustodiaAlerta"
      SET "atendidaEn" = now(), "atendidaPorUserId" = ${userId}, "atendidaNombre" = ${usuario?.fullName ?? null},
          "nota" = ${texto || null}
      WHERE "id" = ${alertaId} AND "companyId" = ${companyId} AND "atendidaEn" IS NULL`;
    const filas = await this.prisma.$queryRaw<AlertaFila[]>`
      SELECT a."id", a."custodiaId", c."numeroGuia", a."tipo", a."severidad", a."venceEn", a."creadaEn", a."atendidaEn",
             a."atendidaNombre", a."nota", a."resueltaAuto", a."lat", a."lng"
      FROM "CustodiaAlerta" a JOIN "Custodia" c ON c."id" = a."custodiaId"
      WHERE a."id" = ${alertaId} AND a."companyId" = ${companyId}`;
    if (!filas[0]) throw new NotFoundException('Alerta no encontrada.');
    return { alerta: this.mapearAlerta(filas[0]) };
  }

  /** GET /custodias/:id/mapa: el recorrido ya clasificado para pintarlo (colores por clase). */
  async mapa(companyId: number, custodiaId: number) {
    const v = await this.prisma.custodia.findFirst({
      where: { id: custodiaId, companyId },
    });
    if (!v) throw new NotFoundException('Custodia no encontrada.');
    const [cfg, segFilas, eventos, auto, alertasFilas, ruta] =
      await Promise.all([
        this.leerConfig(this.prisma, companyId),
        this.prisma.$queryRaw<
          SeguimientoFila[]
        >`SELECT * FROM "CustodiaSeguimiento" WHERE "custodiaId" = ${custodiaId}`,
        this.prisma.$queryRaw<
          {
            clientUuid: string;
            tipo: string;
            novedadTipo: string | null;
            puntoNombre: string | null;
            texto: string | null;
            ocurridoEn: Date;
            lat: number | null;
            lng: number | null;
            precisionM: number | null;
            datos: unknown;
          }[]
        >`
        SELECT "clientUuid", "tipo", "novedadTipo", "puntoNombre", "texto", "ocurridoEn", "lat", "lng", "precisionM", "datos"
        FROM "CustodiaEvento" WHERE "custodiaId" = ${custodiaId} AND "companyId" = ${companyId} AND "tipo" <> 'OBSERVACION'
        ORDER BY "ocurridoEn" ASC, "id" ASC`,
        this.prisma.$queryRaw<
          {
            lat: number;
            lng: number;
            precisionM: number | null;
            tomadaEn: Date;
          }[]
        >`
        SELECT "lat", "lng", "precisionM", "tomadaEn" FROM "CustodiaUbicacion"
        WHERE "custodiaId" = ${custodiaId} AND "companyId" = ${companyId} AND "origen" = 'AUTO'
        ORDER BY "tomadaEn" ASC LIMIT 5000`,
        this.prisma.$queryRaw<AlertaFila[]>`
        SELECT a."id", a."custodiaId", c."numeroGuia", a."tipo", a."severidad", a."venceEn", a."creadaEn", a."atendidaEn",
               a."atendidaNombre", a."nota", a."resueltaAuto", a."lat", a."lng", a."eventoUuid"
        FROM "CustodiaAlerta" a JOIN "Custodia" c ON c."id" = a."custodiaId"
        WHERE a."custodiaId" = ${custodiaId} AND a."companyId" = ${companyId}
        ORDER BY a."creadaEn" ASC, a."id" ASC`,
        v.rutaId
          ? this.prisma.$queryRaw<
              { id: number; nombre: string; lat: number; lng: number }[]
            >`
            SELECT "id", "nombre", "lat", "lng" FROM "CustodiaRutaPunto"
            WHERE "rutaId" = ${v.rutaId} AND "lat" IS NOT NULL AND "lng" IS NOT NULL ORDER BY "orden" ASC`
          : Promise.resolve(
              [] as { id: number; nombre: string; lat: number; lng: number }[],
            ),
      ]);
    const s = segFilas[0];
    const { puntos, polilinea } = construirMapa({
      eventos,
      ubicacionesAuto: auto.map((a) => ({
        lat: a.lat,
        lng: a.lng,
        precisionM: a.precisionM,
        tomadaEn: a.tomadaEn,
      })),
      alertas: alertasFilas.map((a) => ({
        id: a.id,
        tipo: a.tipo,
        eventoUuid: a.eventoUuid ?? null,
        creadaEn: a.creadaEn,
        venceEn: a.venceEn,
        lat: a.lat,
        lng: a.lng,
      })),
      intervaloMin:
        s?.intervaloMin ?? v.intervaloMarcacionMin ?? cfg.intervaloMarcacionMin,
      toleranciaMin: s?.toleranciaMin ?? cfg.toleranciaMarcacionMin,
      guia: v.numeroGuia,
      salidaEn: v.fechaHoraSalida ?? null,
    });
    return {
      custodiaId: v.id,
      numeroGuia: v.numeroGuia,
      estado: String(v.estado),
      puntos,
      polilinea,
      rutaPuntos: ruta,
      alertas: alertasFilas.map((a) => this.mapearAlerta(a)),
    };
  }
}
