import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CustodiasDispositivosService } from './custodias-dispositivos.service';
import { CustodiasSeguimientoService, type AlertaNueva } from './custodias-seguimiento.service';
import {
  POR_SALIR_MIN_DEFECTO,
  SIN_INICIAR_MIN_DEFECTO,
  VENTANA_SIN_INICIAR_HORAS,
  claveSinIniciar,
  enteroEn,
  horaInicioPorFoto,
} from './custodias-inicio.util';

interface Candidato {
  id: number;
  companyId: number;
  numeroGuia: string;
  programada: Date;
  dispositivoId: number | null;
  intervaloMarcacionMin: number | null;
}

export interface ConfigInicio {
  sinIniciarMin: number;
  porSalirMin: number;
}

/**
 * Inicio de la custodia (Fase 2, 2026-12-15). La consola o Operaciones inician el viaje unos minutos antes («Por salir»
 * en Monitoreo). Si a la hora programada nadie lo inició, arranca solo con la primera foto de SALIDA. Si pasan N minutos
 * (configurable, 10 por defecto) sin inicio ni foto, se crea la alerta «Custodia sin iniciar» y se repite cada N minutos
 * hasta que alguien la atienda o el viaje se inicie. No hay trabajo programado: la revisión corre cuando alguien consulta
 * Monitoreo (como las marcaciones atrasadas) y al subir cada foto. Con varias instancias de Cloud Run no se duplica nada:
 * la clave única de la alerta y el UPDATE condicionado del inicio hacen que gane una sola.
 */
@Injectable()
export class CustodiasInicioService implements OnModuleInit {
  private readonly logger = new Logger(CustodiasInicioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly seguimiento: CustodiasSeguimientoService,
    private readonly dispositivos: CustodiasDispositivosService,
  ) {}

  onModuleInit() {
    this.seguimiento.registrarRevisor((o) => this.revisar(o));
  }

  // ───────────────────────────── Configuración ─────────────────────────────

  async config(companyId: number): Promise<ConfigInicio> {
    const f = await this.prisma.$queryRaw<ConfigInicio[]>`
      SELECT "sinIniciarMin", "porSalirMin" FROM "CustodiaInicioConfig" WHERE "companyId" = ${companyId}`;
    return f[0] ?? { sinIniciarMin: SIN_INICIAR_MIN_DEFECTO, porSalirMin: POR_SALIR_MIN_DEFECTO };
  }

  async guardarConfig(companyId: number, body: { sinIniciarMin?: unknown; porSalirMin?: unknown } | undefined) {
    const actual = await this.config(companyId);
    const sin = body?.sinIniciarMin === undefined ? actual.sinIniciarMin : enteroEn(body.sinIniciarMin, 1, 120);
    const por = body?.porSalirMin === undefined ? actual.porSalirMin : enteroEn(body.porSalirMin, 5, 240);
    if (sin === null) throw new BadRequestException('Los minutos para avisar «sin iniciar» deben ser un número entero de 1 a 120.');
    if (por === null) throw new BadRequestException('Los minutos de «Por salir» deben ser un número entero de 5 a 240.');
    await this.prisma.$executeRaw`
      INSERT INTO "CustodiaInicioConfig" ("companyId", "sinIniciarMin", "porSalirMin") VALUES (${companyId}, ${sin}, ${por})
      ON CONFLICT ("companyId") DO UPDATE SET "sinIniciarMin" = ${sin}, "porSalirMin" = ${por}, "actualizadoEn" = now()`;
    return { sinIniciarMin: sin, porSalirMin: por };
  }

  // ───────────────────────────── Revisión (alerta e inicio por foto) ─────────────────────────────

  /** Corre junto con `detectar` de Seguimiento (cada lectura de Monitoreo): cierra, inicia por foto y avisa. */
  async revisar(o: { companyId?: number; ahora: Date }): Promise<void> {
    const { ahora } = o;
    const companyId = o.companyId ?? null;
    // 1) Una alerta «sin iniciar» deja de importar en cuanto el viaje ya no está esperando salir.
    await this.prisma.$executeRaw`
      UPDATE "CustodiaAlerta" SET "atendidaEn" = ${ahora}, "resueltaAuto" = true
      WHERE "tipo" = 'CUSTODIA_SIN_INICIAR' AND "atendidaEn" IS NULL
        AND (${companyId}::int IS NULL OR "companyId" = ${companyId}::int)
        AND "custodiaId" IN (SELECT "id" FROM "Custodia" WHERE "estado"::text <> 'LISTO_PARA_CUSTODIAR')`;

    const desde = new Date(ahora.getTime() - VENTANA_SIN_INICIAR_HORAS * 3_600_000);
    const candidatos = await this.prisma.$queryRaw<Candidato[]>`
      SELECT "id", "companyId", "numeroGuia", "horaProgramadaSalida" AS "programada", "dispositivoId", "intervaloMarcacionMin"
      FROM "Custodia"
      WHERE "estado"::text = 'LISTO_PARA_CUSTODIAR' AND "horaProgramadaSalida" IS NOT NULL
        AND "horaProgramadaSalida" <= ${ahora} AND "horaProgramadaSalida" > ${desde}
        AND (${companyId}::int IS NULL OR "companyId" = ${companyId}::int)`;
    if (candidatos.length === 0) return;

    const fotos = await this.prisma.$queryRaw<{ custodiaId: number; primera: Date }[]>`
      SELECT "custodiaId", MIN("tomadaEn") AS "primera" FROM "CustodiaFoto"
      WHERE "custodiaId" = ANY(${candidatos.map((c) => c.id)}::int[]) AND "momento" = 'SALIDA' AND "borradaEn" IS NULL
      GROUP BY "custodiaId"`;
    const primeraFoto = new Map(fotos.map((f) => [f.custodiaId, f.primera]));
    const configs = new Map<number, ConfigInicio>();
    const nuevas: AlertaNueva[] = [];

    for (const c of candidatos) {
      const foto = primeraFoto.get(c.id);
      if (foto) {
        // La foto ya estaba subida cuando llegó la hora: el viaje arranca a la hora programada (o a la de la foto, si fue después).
        await this.iniciarSolo(c, horaInicioPorFoto(c.programada, foto, ahora));
        continue;
      }
      if (!configs.has(c.companyId)) configs.set(c.companyId, await this.config(c.companyId));
      const clave = claveSinIniciar(c.programada, ahora, configs.get(c.companyId)!.sinIniciarMin);
      if (!clave) continue;
      const filas = await this.prisma.$queryRaw<{ id: number }[]>`
        INSERT INTO "CustodiaAlerta" ("companyId", "custodiaId", "tipo", "severidad", "clave", "venceEn")
        VALUES (${c.companyId}, ${c.id}, 'CUSTODIA_SIN_INICIAR', 'ALARMA', ${clave}, ${c.programada})
        ON CONFLICT ("custodiaId", "tipo", "clave") DO NOTHING
        RETURNING "id"`;
      if (filas[0]) {
        nuevas.push({ id: filas[0].id, companyId: c.companyId, custodiaId: c.id, tipo: 'CUSTODIA_SIN_INICIAR', venceEn: c.programada });
      }
    }
    await this.seguimiento.notificarAlertas(nuevas);
  }

  /** Llega una foto de SALIDA del celular: si ya pasó la hora programada y el viaje no se inició, lo inicia. */
  async alSubirFoto(viaje: { id: number; companyId: number }, momento: string, tomadaEn: Date): Promise<void> {
    if (momento !== 'SALIDA') return;
    try {
      const ahora = new Date();
      const filas = await this.prisma.$queryRaw<Candidato[]>`
        SELECT "id", "companyId", "numeroGuia", "horaProgramadaSalida" AS "programada", "dispositivoId", "intervaloMarcacionMin"
        FROM "Custodia"
        WHERE "id" = ${viaje.id} AND "companyId" = ${viaje.companyId} AND "estado"::text = 'LISTO_PARA_CUSTODIAR'
          AND "horaProgramadaSalida" IS NOT NULL AND "horaProgramadaSalida" <= ${ahora}`;
      if (filas[0]) await this.iniciarSolo(filas[0], horaInicioPorFoto(filas[0].programada, tomadaEn, ahora));
    } catch (err) {
      // Una foto nunca falla por esto: la revisión de Monitoreo lo reintenta.
      this.logger.warn(`No se pudo iniciar el viaje ${viaje.id} con la foto: ${(err as Error).message}`);
    }
  }

  /** Pasa el viaje a «En camino» con la hora dada y abre su seguimiento. Solo una instancia lo logra (UPDATE condicionado). */
  private async iniciarSolo(c: Candidato, salidaEn: Date): Promise<void> {
    try {
      if (c.dispositivoId) await this.dispositivos.exigirCelularLibre(c.dispositivoId, c.id);
    } catch {
      return; // el celular sigue en otro viaje: no se inicia solo, la alerta avisará
    }
    await this.prisma.$transaction(async (tx) => {
      const hecho = await tx.$queryRaw<{ id: number }[]>`
        UPDATE "Custodia"
        SET "estado" = 'EN_CAMINO', "fechaHoraSalida" = (${salidaEn}::timestamptz AT TIME ZONE 'UTC'),
            "inicioAutomaticoEn" = now(), "updatedAt" = (now() AT TIME ZONE 'UTC')
        WHERE "id" = ${c.id} AND "estado"::text = 'LISTO_PARA_CUSTODIAR'
        RETURNING "id"`;
      if (!hecho[0]) return;
      await this.seguimiento.iniciar(tx, { id: c.id, companyId: c.companyId, intervaloMarcacionMin: c.intervaloMarcacionMin }, salidaEn);
      this.logger.log(`Viaje ${c.numeroGuia} iniciado solo con la primera foto.`);
    });
  }

  // ───────────────────────────── Lista «Por salir» ─────────────────────────────

  /** Viajes que esperan salir: programados para los próximos N minutos o ya pasados de hora (hasta la ventana). */
  async porIniciar(companyId: number) {
    const ahora = new Date();
    const cfg = await this.config(companyId);
    const hasta = new Date(ahora.getTime() + cfg.porSalirMin * 60_000);
    const desde = new Date(ahora.getTime() - VENTANA_SIN_INICIAR_HORAS * 3_600_000);
    const filas = await this.prisma.$queryRaw<
      { id: number; numeroGuia: string; cliente: string; placa: string; tipo: string; programada: Date; fotos: number; alertas: number }[]
    >`
      SELECT c."id", c."numeroGuia", c."cliente", c."placa", c."tipoCustodia"::text AS "tipo", c."horaProgramadaSalida" AS "programada",
             (SELECT COUNT(*)::int FROM "CustodiaFoto" f WHERE f."custodiaId" = c."id" AND f."momento" = 'SALIDA' AND f."borradaEn" IS NULL) AS "fotos",
             (SELECT COUNT(*)::int FROM "CustodiaAlerta" a WHERE a."custodiaId" = c."id" AND a."tipo" = 'CUSTODIA_SIN_INICIAR' AND a."atendidaEn" IS NULL) AS "alertas"
      FROM "Custodia" c
      WHERE c."companyId" = ${companyId} AND c."estado"::text = 'LISTO_PARA_CUSTODIAR' AND c."horaProgramadaSalida" IS NOT NULL
        AND c."horaProgramadaSalida" <= ${hasta} AND c."horaProgramadaSalida" > ${desde}
      ORDER BY c."horaProgramadaSalida" ASC, c."id" ASC`;
    // Custodio a cargo y su teléfono, igual que en los viajes en camino (la consola lo llama si no inicia).
    const completos = filas.length
      ? await this.prisma.custodia.findMany({ where: { companyId, id: { in: filas.map((f) => f.id) } } })
      : [];
    const telefonos = completos.length ? await this.seguimiento.telefonosDe(companyId, completos) : new Map();
    return {
      ahora: ahora.toISOString(),
      porSalirMin: cfg.porSalirMin,
      sinIniciarMin: cfg.sinIniciarMin,
      viajes: filas.map((f) => ({
        custodiaId: f.id,
        numeroGuia: f.numeroGuia,
        cliente: (f.cliente ?? '').trim(),
        placa: f.placa ?? '',
        tipo: f.tipo,
        programadaEn: f.programada.toISOString(),
        minutosParaSalir: Math.round((f.programada.getTime() - ahora.getTime()) / 60_000),
        conFoto: f.fotos > 0,
        alertaAbierta: f.alertas > 0,
        custodioNombre: telefonos.get(f.id)?.nombre ?? null,
        custodioTelefono: telefonos.get(f.id)?.telefono ?? null,
      })),
    };
  }
}
