import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PermissionsService } from '../permissions/permissions.service';
import {
  AUTOMATICOS,
  clasificarSenal,
  estadoEfectivo,
  evaluarHorario,
  evaluarPrueba,
  type EventoAutomatico,
  type MarcaHorario,
} from './central-motor.util';
import type {
  CodigoFila,
  CuentaFila,
  SenalNormalizada,
  UsuarioCentral,
} from './central.types';

export const SISTEMA = 'Sistema';

export interface ResultadoSenal {
  duplicada: boolean;
  senalId: number | null;
  /** null = señal informativa (no entra a la bandeja) o repetida. */
  eventoId: number | null;
}

@Injectable()
export class CentralSenalesService {
  private readonly logger = new Logger(CentralSenalesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly permissions: PermissionsService,
  ) {}

  /**
   * ÚNICA puerta de entrada de señales. Idempotente por (empresa, origen, idExterno). Nada se descarta: una cuenta o
   * un código desconocidos entran a la bandeja como tales; las informativas y las de cuentas de baja quedan solo en «Señales».
   */
  async recibir(
    companyId: number,
    senal: SenalNormalizada,
  ): Promise<ResultadoSenal> {
    const numero = senal.cuenta.trim();
    const codigo = senal.codigo.trim().toUpperCase();
    const zona = senal.zona?.trim() || null;
    // Se compara con la hora de LLEGADA: una prueba vencida ya suena aunque nadie tenga la app abierta.
    const ahora = new Date();
    let pruebaVencida = false;

    const resultado = await this.prisma.$transaction(async (tx) => {
      const cuentas = await tx.$queryRaw<CuentaFila[]>`
        SELECT * FROM "CentralCuenta" WHERE "companyId" = ${companyId} AND upper("numero") = upper(${numero})`;
      const cuenta = cuentas[0] ?? null;
      const nuevas = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "CentralSenal" ("companyId", "origen", "idExterno", "cuentaNumero", "cuentaId", "codigo", "zona", "ocurridaEn", "cuentaDeBaja")
        VALUES (${companyId}, ${senal.origen}, ${senal.idExterno}, ${numero}, ${cuenta?.id ?? null}::int, ${codigo}, ${zona}::text, ${senal.hora},
          ${cuenta?.estado === 'BAJA'})
        ON CONFLICT ("companyId", "origen", "idExterno") DO NOTHING
        RETURNING "id"`;
      if (!nuevas[0]) return { duplicada: true, senalId: null, eventoId: null };
      const senalId = nuevas[0].id;

      const codigos = await tx.$queryRaw<CodigoFila[]>`
        SELECT * FROM "CentralCodigo" WHERE "companyId" = ${companyId} AND upper("codigo") = ${codigo}`;
      const estado = cuenta ? estadoEfectivo(cuenta, ahora) : null;
      pruebaVencida = !!cuenta && estado !== cuenta.estado;
      const c = clasificarSenal(
        codigo,
        codigos[0] ?? null,
        estado ? { estado } : null,
      );
      if (!c.requiereAtencion)
        return { duplicada: false, senalId, eventoId: null };

      const zonaNombre =
        cuenta?.zonas.find((z) => z.numero === zona)?.nombre ?? null;
      const [evento] = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "CentralEvento"
          ("companyId", "senalId", "cuentaId", "cuentaNumero", "codigo", "titulo", "zona", "zonaNombre",
           "prioridad", "suena", "motivo", "cuentaEnPrueba", "ocurridoEn")
        VALUES (${companyId}, ${senalId}, ${cuenta?.id ?? null}::int, ${numero}, ${codigo}, ${c.titulo}, ${zona}::text,
           ${zonaNombre}::text, ${c.prioridad}, ${c.suena}, ${c.motivo}, ${c.cuentaEnPrueba}, ${senal.hora})
        RETURNING "id"`;
      await tx.$executeRaw`UPDATE "CentralSenal" SET "eventoId" = ${evento.id} WHERE "id" = ${senalId}`;
      await tx.$executeRaw`
        INSERT INTO "CentralHistorial" ("companyId", "eventoId", "tipo", "usuarioNombre", "detalle")
        VALUES (${companyId}, ${evento.id}, 'ENTRADA', ${SISTEMA}, ${`Entró la señal ${codigo} de la cuenta ${numero}`})`;
      return { duplicada: false, senalId, eventoId: evento.id };
    });
    // Aparte de la señal: si esto falla, la alarma ya quedó registrada.
    if (pruebaVencida) {
      await this.vencerPruebas(companyId, ahora).catch((err: Error) =>
        this.logger.error(
          `No se pudo cerrar la prueba vencida (empresa ${companyId})`,
          err.stack,
        ),
      );
    }
    return resultado;
  }

  /**
   * Devuelve a «Activa» las cuentas con la prueba vencida y lo anota en su bitácora. Es una sola sentencia
   * condicionada: repetirla (o dos a la vez) no anota dos veces.
   */
  async vencerPruebas(companyId: number, ahora = new Date()): Promise<void> {
    await this.prisma.$executeRaw`
      WITH "vencidas" AS (
        UPDATE "CentralCuenta" SET "estado" = 'ACTIVA', "pruebaHasta" = NULL, "actualizadoEn" = now()
        WHERE "companyId" = ${companyId} AND "estado" = 'PRUEBA' AND "pruebaHasta" <= ${ahora}
        RETURNING "id"
      )
      INSERT INTO "CentralCuentaBitacora" ("companyId", "cuentaId", "usuarioNombre", "detalle")
      SELECT ${companyId}::int, "id", ${SISTEMA}, 'Terminó la prueba. Estado: En prueba → Activa' FROM "vencidas"`;
  }

  /**
   * Lo que depende del reloj: «Aún no abrió», «Aún no cerró», «Fallo de prueba» y el aviso al supervisor. Se calcula
   * al consultar (no hay tarea programada). No duplica: claves únicas y actualizaciones condicionadas en la base.
   * Si falla, la consulta que lo llamó sigue.
   */
  async revisar(companyId: number, ahora = new Date()): Promise<void> {
    try {
      await this.vencerPruebas(companyId, ahora);
      await this.generarAutomaticos(companyId, ahora);
      await this.avisarSupervisor(companyId, ahora);
    } catch (err) {
      this.logger.error(
        `No se pudieron revisar las reglas de la Central (empresa ${companyId})`,
        (err as Error).stack,
      );
    }
  }

  private async generarAutomaticos(companyId: number, ahora: Date) {
    const cuentas = await this.prisma.$queryRaw<CuentaFila[]>`
      SELECT * FROM "CentralCuenta" WHERE "companyId" = ${companyId} AND "estado" <> 'BAJA'
        AND ("horaApertura" IS NOT NULL OR "horaCierre" IS NOT NULL OR "pruebaCadaHoras" IS NOT NULL)`;
    if (cuentas.length === 0) return;

    const marcas = await this.prisma.$queryRaw<
      { cuentaId: number; funcion: 'APERTURA' | 'CIERRE'; ocurridaEn: Date }[]
    >`
      SELECT s."cuentaId", c."funcion", s."ocurridaEn" FROM "CentralSenal" s
      JOIN "CentralCodigo" c ON c."companyId" = s."companyId" AND upper(c."codigo") = s."codigo"
      WHERE s."companyId" = ${companyId} AND c."funcion" IN ('APERTURA', 'CIERRE')
        AND s."ocurridaEn" > ${new Date(ahora.getTime() - 72 * 3_600_000)}`;
    const pruebas = await this.ultimasPruebas(companyId);

    for (const cuenta of cuentas) {
      const propias: MarcaHorario[] = marcas.filter(
        (m) => m.cuentaId === cuenta.id,
      );
      const hechos: EventoAutomatico[] = evaluarHorario(cuenta, propias, ahora);
      const prueba = evaluarPrueba(
        cuenta,
        pruebas.get(cuenta.id) ?? null,
        ahora,
      );
      if (prueba) hechos.push(prueba);
      for (const hecho of hechos)
        await this.crearAutomatico(companyId, cuenta, hecho);
    }
  }

  /** Última señal de prueba de cada cuenta. */
  async ultimasPruebas(companyId: number): Promise<Map<number, Date>> {
    const filas = await this.prisma.$queryRaw<
      { cuentaId: number; ultima: Date }[]
    >`
      SELECT s."cuentaId", max(s."ocurridaEn") AS "ultima" FROM "CentralSenal" s
      JOIN "CentralCodigo" c ON c."companyId" = s."companyId" AND upper(c."codigo") = s."codigo"
      WHERE s."companyId" = ${companyId} AND c."funcion" = 'PRUEBA' AND s."cuentaId" IS NOT NULL
      GROUP BY s."cuentaId"`;
    return new Map(filas.map((f) => [f.cuentaId, f.ultima]));
  }

  private async crearAutomatico(
    companyId: number,
    cuenta: CuentaFila,
    hecho: EventoAutomatico,
  ) {
    const def = AUTOMATICOS[hecho.tipo];
    // Mientras un «Fallo de prueba» de la cuenta siga abierto no se apila otro.
    const unoAbierto = hecho.tipo === 'FALLO_PRUEBA';
    await this.prisma.$transaction(async (tx) => {
      const creados = await tx.$queryRaw<{ id: number }[]>`
        INSERT INTO "CentralEvento"
          ("companyId", "cuentaId", "cuentaNumero", "codigo", "titulo", "prioridad", "suena", "motivo",
           "cuentaEnPrueba", "claveAutomatica", "ocurridoEn")
        SELECT ${companyId}::int, ${cuenta.id}::int, ${cuenta.numero}, ${hecho.tipo}, ${def.titulo}, ${def.prioridad}::int, false,
           ${hecho.tipo === 'FALLO_PRUEBA' ? 'PRUEBA' : 'HORARIO'}, ${cuenta.estado === 'PRUEBA'}::boolean, ${hecho.clave}, ${hecho.vence}::timestamptz
        WHERE NOT (${unoAbierto}::boolean AND EXISTS (
          SELECT 1 FROM "CentralEvento" WHERE "companyId" = ${companyId} AND "cuentaId" = ${cuenta.id}
            AND "codigo" = 'FALLO_PRUEBA' AND "estado" <> 'CERRADO'))
        ON CONFLICT ("companyId", "claveAutomatica") WHERE "claveAutomatica" IS NOT NULL DO NOTHING
        RETURNING "id"`;
      if (!creados[0]) return;
      await tx.$executeRaw`
        INSERT INTO "CentralHistorial" ("companyId", "eventoId", "tipo", "usuarioNombre", "detalle")
        VALUES (${companyId}, ${creados[0].id}, 'ENTRADA', ${SISTEMA}, ${`Lo generó la Central: ${def.titulo}`})`;
    });
  }

  /** Aviso (solo notificación en la app) cuando un evento sigue sin tomarse más de los minutos configurados. */
  private async avisarSupervisor(companyId: number, ahora: Date) {
    const cfg = await this.prisma.$queryRaw<
      { minutosAvisoSupervisor: number }[]
    >`
      SELECT "minutosAvisoSupervisor" FROM "CentralConfig" WHERE "companyId" = ${companyId}`;
    const minutos = cfg[0]?.minutosAvisoSupervisor ?? 5;
    const limite = new Date(ahora.getTime() - minutos * 60_000);
    const vencidos = await this.prisma.$queryRaw<
      { id: number; titulo: string; cuentaNumero: string }[]
    >`
      UPDATE "CentralEvento" SET "avisoSupervisorEn" = ${ahora}
      WHERE "companyId" = ${companyId} AND "estado" = 'PENDIENTE' AND "avisoSupervisorEn" IS NULL
        AND NOT "cuentaEnPrueba" AND "pendienteDesde" < ${limite}
      RETURNING "id", "titulo", "cuentaNumero"`;
    if (vencidos.length === 0) return;

    const destinatarios = await this.supervisores(companyId);
    for (const e of vencidos) {
      await this.prisma.$executeRaw`
        INSERT INTO "CentralHistorial" ("companyId", "eventoId", "tipo", "usuarioNombre", "detalle")
        VALUES (${companyId}, ${e.id}, 'AVISO_SUPERVISOR', ${SISTEMA},
          ${`Más de ${minutos} min sin tomar: se avisó a ${destinatarios.length} supervisor(es)`})`;
    }
    const uno = vencidos.length === 1;
    for (const userId of destinatarios) {
      await this.notifications.create({
        userId,
        companyId,
        title: uno
          ? 'Central: evento sin tomar'
          : `Central: ${vencidos.length} eventos sin tomar`,
        message: uno
          ? `${vencidos[0].titulo} (cuenta ${vencidos[0].cuentaNumero}) lleva más de ${minutos} min sin que nadie lo tome.`
          : `Llevan más de ${minutos} min sin que nadie los tome.`,
        link: '/central/supervision',
      });
    }
  }

  /**
   * ¿Puede cambiar cuentas, equipos y configuración? Solo un administrador o un supervisor ELEGIDO en Configuración
   * (a diferencia de `supervisores`, aquí un gerente no cuenta por defecto).
   */
  async puedeConfigurar(user: UsuarioCentral): Promise<boolean> {
    if (user.role === 'ADMIN') return true;
    const filas = await this.prisma.$queryRaw<unknown[]>`
      SELECT 1 FROM "CentralSupervisor" WHERE "companyId" = ${user.companyId} AND "userId" = ${user.userId}`;
    return filas.length > 0;
  }

  /** Los supervisores configurados; si no hay ninguno, los administradores y gerentes que ven la Central. */
  async supervisores(companyId: number): Promise<number[]> {
    const marcados = await this.prisma.$queryRaw<{ userId: number }[]>`
      SELECT "userId" FROM "CentralSupervisor" WHERE "companyId" = ${companyId}`;
    const users = await this.prisma.user.findMany({
      where: {
        companyId,
        isActive: true,
        ...(marcados.length
          ? { id: { in: marcados.map((m) => m.userId) } }
          : { role: { in: ['ADMIN', 'MANAGER'] } }),
      },
      select: { id: true, role: true, companyId: true },
    });
    const ids: number[] = [];
    for (const u of users) {
      if (
        await this.permissions.hasSectionAccess(
          { userId: u.id, role: u.role, companyId: u.companyId },
          'CENTRAL',
          'view',
        )
      ) {
        ids.push(u.id);
      }
    }
    return ids;
  }

  /** Cuentas de baja cuyo equipo sigue enviando: para corregir el estado o mandar a retirar el equipo. */
  deCuentasDeBaja(companyId: number, desde: Date) {
    return this.prisma.$queryRaw<
      {
        id: number;
        numero: string;
        nombre: string;
        senales: number;
        ultima: Date;
      }[]
    >`
      SELECT c."id", c."numero", c."nombre", count(*)::int AS "senales", max(s."ocurridaEn") AS "ultima"
      FROM "CentralSenal" s JOIN "CentralCuenta" c ON c."id" = s."cuentaId"
      WHERE s."companyId" = ${companyId} AND s."cuentaDeBaja" AND c."estado" = 'BAJA' AND s."ocurridaEn" >= ${desde}
      GROUP BY c."id" ORDER BY "senales" DESC, c."numero"`;
  }

  async listar(companyId: number) {
    return this.prisma.$queryRaw`
      SELECT s."id", s."origen", s."cuentaNumero", c."nombre" AS "cuentaNombre", s."codigo", k."nombre" AS "codigoNombre",
             s."zona", s."ocurridaEn", s."recibidaEn", s."cuentaDeBaja", s."eventoId", e."estado" AS "eventoEstado", e."titulo" AS "eventoTitulo"
      FROM "CentralSenal" s
      LEFT JOIN "CentralCuenta" c ON c."id" = s."cuentaId"
      LEFT JOIN "CentralCodigo" k ON k."companyId" = s."companyId" AND upper(k."codigo") = s."codigo"
      LEFT JOIN "CentralEvento" e ON e."id" = s."eventoId"
      WHERE s."companyId" = ${companyId}
      ORDER BY s."ocurridaEn" DESC, s."id" DESC LIMIT 500`;
  }
}
