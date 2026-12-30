import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { esFechaReal } from '../../common/utils/fecha-real';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PermissionsService } from '../permissions/permissions.service';
import { esperaCalculadaHoras } from './custodias-inicio.util';
import {
  leerNovedades, sumaDe, tituloNovedad, validarDatosViaje, validarNovedad, type NovedadCobro,
} from './custodias-cobro-hechos.util';

interface FilaViaje {
  id: number;
  numeroGuia: string;
  estado: string;
  cliente: string;
  programada: Date | null;
  salida: Date | null;
  llegada: Date | null;
}

interface FilaHechos {
  esperaHoras: string | null;
  kmExtra: string | null;
  novedades: unknown;
  guiaFirmadaManual: boolean | null;
  observacionesConta: string;
  actualizadoEn: Date;
  actualizadoPor: string | null;
}

export interface HechosDeViaje {
  custodiaId: number;
  numeroGuia: string;
  estado: string;
  horaProgramada: string | null;
  salidaReal: string | null;
  llegada: string | null;
  /** Salida real menos hora programada (solo si el viaje ya salió y hubo retraso). Es una SUGERENCIA. */
  esperaCalculadaHoras: number | null;
  /** Suma de las novedades «espera» (o lo anotado con el formulario del primer día). */
  esperaHoras: number | null;
  kmExtra: number | null;
  novedades: NovedadCobro[];
  guiaFirmada: { digital: boolean; manual: boolean | null; valor: boolean };
  observacionesConta: string;
  actualizadoEn: string | null;
  actualizadoPor: string | null;
  /** Ya está en una factura de la app (las novedades nuevas avisan a Contabilidad igual). */
  facturaNumero: string | null;
  facturado: boolean;
  /** Novedades y observaciones que el custodio registró en el celular (solo para consultarlas aquí). */
  delCampo: { tipo: string; texto: string; ocurridoEn: string; autor: string | null }[];
}

/** Link del aviso a Contabilidad: la pestaña «Viajes por cobrar» con la guía ya buscada. */
const enlaceCobro = (guia: string) => `/contabilidad/facturas?pestana=viajes&guia=${encodeURIComponent(guia)}`;

/**
 * Novedades para cobrar (Fase 2). Operaciones registra lo que pasó en el viaje —espera extra, km adicionales, gastos,
 * custodio extra, pernocta…— con cantidades y detalle, y NUNCA un monto: el precio lo pone Contabilidad en «Viajes por
 * cobrar». Se puede registrar en cualquier estado, también cuando el viaje ya llegó. Cada novedad nueva avisa a Contabilidad.
 * Toda lectura y escritura valida la empresa del viaje.
 */
@Injectable()
export class CustodiasCobroHechosService {
  private readonly logger = new Logger(CustodiasCobroHechosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificaciones: NotificationsService,
    private readonly permisos: PermissionsService,
  ) {}

  private async viaje(companyId: number, id: number): Promise<FilaViaje> {
    const f = await this.prisma.$queryRaw<FilaViaje[]>`
      SELECT "id", "numeroGuia", "estado"::text AS "estado", "cliente", "horaProgramadaSalida" AS "programada",
             "fechaHoraSalida" AT TIME ZONE 'UTC' AS "salida", "fechaHoraLlegada" AT TIME ZONE 'UTC' AS "llegada"
      FROM "Custodia" WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    if (!f[0]) throw new NotFoundException('Viaje no encontrado.');
    return f[0];
  }

  async obtener(companyId: number, id: number): Promise<HechosDeViaje> {
    const v = await this.viaje(companyId, id);
    const [h, firmas, campo, factura] = await Promise.all([
      this.prisma.$queryRaw<FilaHechos[]>`
        SELECT x."esperaHoras"::text AS "esperaHoras", x."kmExtra"::text AS "kmExtra", x."novedades", x."guiaFirmadaManual",
               x."observacionesConta", x."actualizadoEn", u."fullName" AS "actualizadoPor"
        FROM "CustodiaCobroHechos" x LEFT JOIN "User" u ON u."id" = x."actualizadoPor"
        WHERE x."custodiaId" = ${id} AND x."companyId" = ${companyId}`,
      this.prisma.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS "n" FROM "CustodiaFirma" WHERE "custodiaId" = ${id} AND "companyId" = ${companyId}
          AND "momento" IN ('SALIDA', 'LLEGADA')`,
      this.prisma.$queryRaw<{ tipo: string; texto: string | null; novedadTipo: string | null; ocurridoEn: Date; autorNombre: string | null }[]>`
        SELECT "tipo", "texto", "novedadTipo", "ocurridoEn", "autorNombre" FROM "CustodiaEvento"
        WHERE "custodiaId" = ${id} AND "companyId" = ${companyId} AND "tipo" IN ('NOVEDAD', 'OBSERVACION')
          AND COALESCE("novedadTipo", '') <> 'PARADA'
        ORDER BY "ocurridoEn" ASC, "id" ASC LIMIT 50`,
      this.facturaDe(companyId, id),
    ]);
    const fila = h[0];
    const digital = (firmas[0]?.n ?? 0) > 0;
    const manual = fila?.guiaFirmadaManual ?? null;
    const salidaReal = v.estado === 'LISTO_PARA_CUSTODIAR' ? null : v.salida;
    const novedades = leerNovedades(fila?.novedades);
    const columna = (t: string | null | undefined) => (t != null ? Number(t) : null);
    return {
      custodiaId: v.id,
      numeroGuia: v.numeroGuia,
      estado: v.estado,
      horaProgramada: v.programada?.toISOString() ?? null,
      salidaReal: salidaReal?.toISOString() ?? null,
      llegada: v.llegada ? v.llegada.toISOString() : null,
      esperaCalculadaHoras: esperaCalculadaHoras(v.programada, salidaReal),
      esperaHoras: sumaDe(novedades, 'ESPERA_CLIENTE') ?? columna(fila?.esperaHoras),
      kmExtra: sumaDe(novedades, 'KM_ADICIONALES') ?? columna(fila?.kmExtra),
      novedades,
      guiaFirmada: { digital, manual, valor: digital || manual === true },
      observacionesConta: fila?.observacionesConta ?? '',
      actualizadoEn: fila?.actualizadoEn?.toISOString() ?? null,
      actualizadoPor: fila?.actualizadoPor ?? null,
      facturaNumero: factura?.numero ?? null,
      facturado: !!factura,
      delCampo: campo.map((c) => ({
        tipo: c.tipo === 'OBSERVACION' ? 'Observación' : `Novedad${c.novedadTipo ? ` (${c.novedadTipo.toLowerCase()})` : ''}`,
        texto: (c.texto ?? '').trim(),
        ocurridoEn: c.ocurridoEn.toISOString(),
        autor: c.autorNombre,
      })),
    };
  }

  private async facturaDe(companyId: number, id: number) {
    const f = await this.prisma.$queryRaw<{ facturaId: number; numero: string | null }[]>`
      SELECT fv."facturaId", fa."numero" FROM "ContabFacturaViaje" fv JOIN "ContabFactura" fa ON fa."id" = fv."facturaId"
      WHERE fv."custodiaId" = ${id} AND fv."companyId" = ${companyId} LIMIT 1`.catch(() => []);
    return f[0] ?? null;
  }

  private async nombre(userId: number) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } });
    return u?.fullName ?? 'Operaciones';
  }

  private async novedadesActuales(companyId: number, id: number): Promise<NovedadCobro[]> {
    const f = await this.prisma.$queryRaw<{ novedades: unknown }[]>`
      SELECT "novedades" FROM "CustodiaCobroHechos" WHERE "custodiaId" = ${id} AND "companyId" = ${companyId}`;
    return leerNovedades(f[0]?.novedades);
  }

  private async guardarNovedades(companyId: number, id: number, userId: number, lista: NovedadCobro[]) {
    await this.prisma.$executeRaw`
      INSERT INTO "CustodiaCobroHechos" ("custodiaId", "companyId", "novedades", "actualizadoPor", "actualizadoEn")
      VALUES (${id}, ${companyId}, ${JSON.stringify(lista)}::jsonb, ${userId}, now())
      ON CONFLICT ("custodiaId") DO UPDATE SET "novedades" = EXCLUDED."novedades",
        "actualizadoPor" = EXCLUDED."actualizadoPor", "actualizadoEn" = now()`;
  }

  /** Registra una novedad para cobrar (en cualquier estado del viaje) y avisa a Contabilidad. */
  async agregarNovedad(companyId: number, id: number, userId: number, body: unknown): Promise<HechosDeViaje> {
    const v = await this.viaje(companyId, id);
    const actuales = await this.novedadesActuales(companyId, id);
    if (actuales.length >= 20) throw new BadRequestException('Este viaje ya tiene 20 novedades: corrige o quita alguna.');
    const quien = await this.nombre(userId);
    const nueva = validarNovedad(body, quien);
    await this.guardarNovedades(companyId, id, userId, [...actuales, nueva]);
    await this.avisarContabilidad(companyId, v, nueva, quien);
    return this.obtener(companyId, id);
  }

  /** Quita una novedad mal registrada (solo si el viaje no está facturado: ya facturado, se corrige con Contabilidad). */
  async quitarNovedad(companyId: number, id: number, userId: number, novedadId: string): Promise<HechosDeViaje> {
    await this.viaje(companyId, id);
    if (await this.facturaDe(companyId, id)) {
      throw new BadRequestException('El viaje ya está facturado: pide a Contabilidad que corrija el cobro.');
    }
    const actuales = await this.novedadesActuales(companyId, id);
    const resto = actuales.filter((n) => n.id !== novedadId);
    if (resto.length === actuales.length) throw new NotFoundException('Esa novedad ya no existe. Cierra y vuelve a abrir el viaje.');
    await this.guardarNovedades(companyId, id, userId, resto);
    return this.obtener(companyId, id);
  }

  /** Hora solicitada, guía firmada y observaciones para Contabilidad. No toca las novedades. */
  async guardar(companyId: number, id: number, userId: number, body: unknown): Promise<HechosDeViaje> {
    await this.viaje(companyId, id);
    const d = validarDatosViaje(body);
    const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    // La «hora solicitada» (programada) también se puede corregir aquí; null la quita.
    if ('horaProgramada' in b) {
      let hora: Date | null = null;
      if (b.horaProgramada !== null && b.horaProgramada !== '') {
        if (!esFechaReal(b.horaProgramada)) throw new BadRequestException('La hora solicitada no es válida.');
        hora = new Date(b.horaProgramada);
        if (Number.isNaN(hora.getTime())) throw new BadRequestException('La hora solicitada no es válida.');
      }
      await this.prisma.$executeRaw`
        UPDATE "Custodia" SET "horaProgramadaSalida" = ${hora}::timestamptz WHERE "id" = ${id} AND "companyId" = ${companyId}`;
    }
    await this.prisma.$executeRaw`
      INSERT INTO "CustodiaCobroHechos" ("custodiaId", "companyId", "guiaFirmadaManual", "observacionesConta", "actualizadoPor", "actualizadoEn")
      VALUES (${id}, ${companyId}, ${d.guiaFirmadaManual}, ${d.observacionesConta}, ${userId}, now())
      ON CONFLICT ("custodiaId") DO UPDATE SET
        "guiaFirmadaManual" = EXCLUDED."guiaFirmadaManual", "observacionesConta" = EXCLUDED."observacionesConta",
        "actualizadoPor" = EXCLUDED."actualizadoPor", "actualizadoEn" = now()`;
    return this.obtener(companyId, id);
  }

  /** Aviso en la app a quien puede escribir en Contabilidad. Un fallo aquí no impide guardar la novedad. */
  private async avisarContabilidad(companyId: number, v: FilaViaje, n: NovedadCobro, quien: string) {
    try {
      const factura = await this.facturaDe(companyId, v.id);
      const destino = await this.permisos.getCompanyUserIdsWithWriteAccess(companyId, 'CONTABILIDAD');
      const cliente = (v.cliente ?? '').trim();
      const mensaje = `${tituloNovedad(n)} · ${n.detalle.replace(/[.\s]+$/, "")}. ${cliente ? `Cliente: ${cliente}. ` : ''}Registrada por ${quien}.`
        + (factura ? ` Ojo: el viaje ya está en la factura ${factura.numero ?? 'borrador'}; cóbrala aparte.` : ' Revísala al poner el precio del viaje.');
      for (const userId of destino) {
        await this.notificaciones.create({
          userId, companyId,
          title: `Novedad para cobrar en ${v.numeroGuia}`,
          message: mensaje.slice(0, 600),
          link: enlaceCobro(v.numeroGuia),
        });
      }
    } catch (err) {
      this.logger.warn(`No se pudo avisar a Contabilidad la novedad del viaje ${v.id}: ${(err as Error).message}`);
    }
  }
}
