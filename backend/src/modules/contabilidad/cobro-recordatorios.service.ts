import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { GmailMailService, esErrorSinRemitente } from '../mail/gmail-mail.service';
import { correosPruebaPermitidos } from '../custodias/custodias-documentos.util';
import { diaDDMMAAAA, diaEcuador } from '../../common/utils/viaje-fechas.util';
import { FacturacionService, derivar, COLUMNAS, type FacturaFila } from './facturacion.service';
import { FacturaPdfService } from './factura-pdf.service';
import {
  PLANTILLA_POR_VENCER, PLANTILLA_VENCIDA, esCorreoValido, hitoDeHoy, parsearDiasDespues, rellenarPlantilla,
} from './cobro-recordatorios.util';
import { Prisma } from '@prisma/client';

const LOCK_JOB = 7_190_412;
const dinero2 = (n: number) => n.toFixed(2);
const diasEntre = (desde: string, hasta: string) =>
  Math.round((new Date(`${hasta}T00:00:00Z`).getTime() - new Date(`${desde}T00:00:00Z`).getTime()) / 86400000);

export interface ConfigRecordatorios {
  activo: boolean;
  diasAntes: number;
  diasDespues: string;
  asuntoPorVencer: string;
  cuerpoPorVencer: string;
  asuntoVencida: string;
  cuerpoVencida: string;
}

export interface ResultadoEnvio {
  facturaId: number;
  numero: string | null;
  cliente: string;
  estado: 'ENVIADO' | 'ERROR' | 'OMITIDO';
  mensaje: string;
}

/**
 * Recordatorios de cobro (2026-12-09): facturas emitidas con saldo que vencen pronto o ya vencieron. El envío manual y el
 * automático salen por la casilla del módulo CONTABILIDAD (con respaldo en la general) y dejan un registro de cada intento.
 * Fuera de producción solo se envía a las cuentas de prueba (CORREO_PRUEBA_PERMITIDOS): el resto queda «omitido».
 */
@Injectable()
export class CobroRecordatoriosService {
  private readonly logger = new Logger(CobroRecordatoriosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly facturas: FacturacionService,
    private readonly pdf: FacturaPdfService,
    private readonly mail: GmailMailService,
  ) {}

  // ───────────── Configuración ─────────────

  async getConfig(companyId: number): Promise<ConfigRecordatorios & { variables: string[]; plantillasPorDefecto: unknown }> {
    await this.prisma.$executeRaw`INSERT INTO "ContabRecordatorioConfig" ("companyId") VALUES (${companyId}) ON CONFLICT DO NOTHING`;
    const [c] = await this.prisma.$queryRaw<ConfigRecordatorios[]>`
      SELECT "activo", "diasAntes", "diasDespues", "asuntoPorVencer", "cuerpoPorVencer", "asuntoVencida", "cuerpoVencida"
      FROM "ContabRecordatorioConfig" WHERE "companyId" = ${companyId}`;
    return {
      ...c,
      asuntoPorVencer: c.asuntoPorVencer || PLANTILLA_POR_VENCER.asunto,
      cuerpoPorVencer: c.cuerpoPorVencer || PLANTILLA_POR_VENCER.cuerpo,
      asuntoVencida: c.asuntoVencida || PLANTILLA_VENCIDA.asunto,
      cuerpoVencida: c.cuerpoVencida || PLANTILLA_VENCIDA.cuerpo,
      variables: ['{cliente}', '{numero}', '{saldo}', '{total}', '{vence}', '{dias}', '{empresa}'],
      plantillasPorDefecto: { porVencer: PLANTILLA_POR_VENCER, vencida: PLANTILLA_VENCIDA },
    };
  }

  async setConfig(companyId: number, dto: Partial<Record<keyof ConfigRecordatorios, unknown>>) {
    const actual = await this.getConfig(companyId);
    const diasAntes = dto.diasAntes === undefined ? actual.diasAntes : Number(dto.diasAntes);
    if (!Number.isInteger(diasAntes) || diasAntes < 0 || diasAntes > 60) {
      throw new BadRequestException('Los días antes del vencimiento deben ser un número entre 0 y 60 (0 = no avisar antes).');
    }
    let diasDespues = actual.diasDespues;
    if (dto.diasDespues !== undefined) {
      const texto = String(dto.diasDespues ?? '');
      const lista = parsearDiasDespues(texto);
      if (texto.trim() && !lista.length) throw new BadRequestException('Escribe los días de atraso separados por coma, por ejemplo 3, 10, 20.');
      if (lista.length > 8) throw new BadRequestException('Usa hasta 8 recordatorios después del vencimiento.');
      diasDespues = lista.join(',');
    }
    const t = (v: unknown, previo: string, max: number) => (v === undefined ? previo : String(v ?? '').trim().slice(0, max));
    const activo = dto.activo === undefined ? actual.activo : dto.activo === true;
    const asuntoPorVencer = t(dto.asuntoPorVencer, actual.asuntoPorVencer, 200);
    const cuerpoPorVencer = t(dto.cuerpoPorVencer, actual.cuerpoPorVencer, 4000);
    const asuntoVencida = t(dto.asuntoVencida, actual.asuntoVencida, 200);
    const cuerpoVencida = t(dto.cuerpoVencida, actual.cuerpoVencida, 4000);
    if (!asuntoPorVencer || !cuerpoPorVencer || !asuntoVencida || !cuerpoVencida) {
      throw new BadRequestException('El asunto y el mensaje de cada plantilla no pueden quedar vacíos.');
    }
    await this.prisma.$executeRaw`
      UPDATE "ContabRecordatorioConfig" SET "activo" = ${activo}, "diasAntes" = ${diasAntes}, "diasDespues" = ${diasDespues},
        "asuntoPorVencer" = ${asuntoPorVencer}, "cuerpoPorVencer" = ${cuerpoPorVencer},
        "asuntoVencida" = ${asuntoVencida}, "cuerpoVencida" = ${cuerpoVencida}, "updatedAt" = CURRENT_TIMESTAMP
      WHERE "companyId" = ${companyId}`;
    return this.getConfig(companyId);
  }

  // ───────────── Lista de facturas por cobrar ─────────────

  /** Facturas emitidas con saldo que ya vencieron o vencen dentro de `ventana` días, con su último recordatorio. */
  async pendientes(companyId: number, ventanaIn?: number, emisorIds?: number[]) {
    const ventana = Number.isInteger(ventanaIn) && (ventanaIn as number) >= 0 && (ventanaIn as number) <= 90 ? (ventanaIn as number) : 15;
    const hoy = diaEcuador(new Date());
    const filas = await this.prisma.$queryRaw<FacturaFila[]>`
      SELECT ${COLUMNAS}
      FROM "ContabFactura" f
      WHERE f."companyId" = ${companyId} AND f."estado" = 'EMITIDA' AND f."fechaVencimiento" IS NOT NULL
        AND (${emisorIds ?? null}::int[] IS NULL OR f."emisorId" = ANY(${emisorIds ?? null}::int[]))
      ORDER BY f."fechaVencimiento" ASC, f."id" ASC`;
    const ultimos = await this.prisma.$queryRaw<{ facturaId: number; ultimo: string; cuantos: number }[]>`
      SELECT "facturaId", MAX("createdAt")::text AS "ultimo", COUNT(*)::int AS "cuantos"
      FROM "ContabRecordatorio" WHERE "companyId" = ${companyId} AND "estado" = 'ENVIADO' GROUP BY "facturaId"`;
    const porFactura = new Map(ultimos.map((u) => [u.facturaId, u]));
    return filas
      .map((f) => ({ f, d: derivar(f, hoy) }))
      .filter(({ f, d }) => d.saldo > 0.004 && diasEntre(hoy, f.fechaVencimiento as string) <= ventana)
      .map(({ f, d }) => {
        const faltan = diasEntre(hoy, f.fechaVencimiento as string);
        const u = porFactura.get(f.id);
        return {
          facturaId: f.id,
          numero: f.numero,
          clienteNombre: f.clienteNombre,
          clienteEmail: f.clienteEmail,
          emisorId: f.emisorId,
          emisorNombre: f.emisorNombre,
          fechaVencimiento: f.fechaVencimiento as string,
          total: f.total,
          saldo: d.saldo,
          /** Positivo = días de atraso; negativo = días que faltan para vencer. */
          diasAtraso: -faltan,
          situacion: faltan < 0 ? 'VENCIDA' : 'POR_VENCER',
          ultimoRecordatorio: u?.ultimo ?? null,
          recordatorios: u?.cuantos ?? 0,
        };
      });
  }

  async historial(companyId: number, facturaId?: number, emisorIds?: number[]) {
    return this.prisma.$queryRaw<unknown[]>`
      SELECT r."id", r."facturaId", f."numero" AS "facturaNumero", f."clienteNombre", f."emisorId",
        (SELECT e."nombre" FROM "ContabEmisor" e WHERE e."id" = f."emisorId") AS "emisorNombre", r."destinatario", r."tipo", r."hito",
        r."diasAtraso", r."estado", r."error", r."createdAt"::text AS "createdAt", u."fullName" AS "enviadoPor"
      FROM "ContabRecordatorio" r
      JOIN "ContabFactura" f ON f."id" = r."facturaId"
      LEFT JOIN "User" u ON u."id" = r."enviadoPor"
      WHERE r."companyId" = ${companyId} AND (${facturaId ?? null}::int IS NULL OR r."facturaId" = ${facturaId ?? null}::int)
        AND (${emisorIds ?? null}::int[] IS NULL OR f."emisorId" IS NULL OR f."emisorId" = ANY(${emisorIds ?? null}::int[]))
      ORDER BY r."id" DESC LIMIT 500`;
  }

  // ───────────── Envío ─────────────

  private async empresaNombre(companyId: number): Promise<string> {
    const c = await this.prisma.company.findUnique({ where: { id: companyId }, select: { name: true } });
    return c?.name || 'Gemeseg';
  }

  /**
   * Envía el recordatorio de cada factura. `asunto` y `cuerpo` (con {cliente}, {numero}…) reemplazan la plantilla solo
   * en este envío. Cada factura se resuelve por separado: una que falla no frena a las demás.
   */
  async enviar(
    companyId: number, userId: number | null,
    body: { facturaIds?: number[]; asunto?: string; cuerpo?: string },
    opciones: { tipo?: 'MANUAL' | 'AUTO'; hitos?: Map<number, string> } = {},
  ): Promise<{ resultados: ResultadoEnvio[]; enviados: number; omitidos: number; errores: number }> {
    const ids = [...new Set((body?.facturaIds ?? []).filter((n) => Number.isInteger(n)))];
    if (!ids.length) throw new BadRequestException('Elige al menos una factura.');
    if (ids.length > 200) throw new BadRequestException('Elige hasta 200 facturas por envío.');
    const asuntoManual = (body?.asunto ?? '').trim().slice(0, 200);
    const cuerpoManual = (body?.cuerpo ?? '').trim().slice(0, 4000);
    if ((asuntoManual && !cuerpoManual) || (!asuntoManual && cuerpoManual)) {
      throw new BadRequestException('Si cambias la plantilla, escribe el asunto y el mensaje.');
    }
    const tipo = opciones.tipo ?? 'MANUAL';
    const cfg = await this.getConfig(companyId);
    const empresa = await this.empresaNombre(companyId);
    const hoy = diaEcuador(new Date());
    const produccion = process.env.NODE_ENV === 'production';
    const permitidos = correosPruebaPermitidos(process.env.CORREO_PRUEBA_PERMITIDOS);

    const resultados: ResultadoEnvio[] = [];
    for (const id of ids) {
      let factura;
      try {
        factura = await this.facturas.detalle(companyId, id);
      } catch {
        resultados.push({ facturaId: id, numero: null, cliente: '', estado: 'ERROR', mensaje: 'La factura no existe.' });
        continue;
      }
      const base = { facturaId: id, numero: factura.numero, cliente: factura.clienteNombre };
      const registrar = (estado: ResultadoEnvio['estado'], destinatario: string, error: string, diasAtraso: number) =>
        this.prisma.$executeRaw`
          INSERT INTO "ContabRecordatorio" ("companyId", "facturaId", "destinatario", "tipo", "hito", "diasAtraso", "estado", "error", "enviadoPor")
          VALUES (${companyId}, ${id}, ${destinatario}, ${tipo}, ${opciones.hitos?.get(id) ?? 'MANUAL'}, ${diasAtraso}, ${estado}, ${error.slice(0, 300)}, ${userId})`;
      if (factura.estado !== 'EMITIDA' || factura.saldo <= 0.004) {
        resultados.push({ ...base, estado: 'OMITIDO', mensaje: 'La factura ya no tiene saldo pendiente.' });
        continue;
      }
      const para = (factura.clienteEmail ?? '').trim();
      const vence = factura.fechaVencimiento as string | null;
      const faltan = vence ? diasEntre(hoy, vence) : 0;
      if (!esCorreoValido(para)) {
        const msg = 'El cliente no tiene un correo válido. Complétalo en el cliente o en la factura.';
        await registrar('ERROR', para, msg, Math.max(0, -faltan));
        resultados.push({ ...base, estado: 'ERROR', mensaje: msg });
        continue;
      }
      if (!produccion && !permitidos.includes(para.toLowerCase())) {
        const msg = `Entorno de pruebas: solo se envía a ${permitidos.join(', ')}. No se envió.`;
        await registrar('OMITIDO', para, msg, Math.max(0, -faltan));
        resultados.push({ ...base, estado: 'OMITIDO', mensaje: msg });
        continue;
      }
      const vencida = faltan < 0;
      const plantilla = asuntoManual
        ? { asunto: asuntoManual, cuerpo: cuerpoManual }
        : vencida ? { asunto: cfg.asuntoVencida, cuerpo: cfg.cuerpoVencida } : { asunto: cfg.asuntoPorVencer, cuerpo: cfg.cuerpoPorVencer };
      const vars = {
        cliente: factura.clienteNombre, numero: factura.numero ?? '', saldo: dinero2(factura.saldo), total: dinero2(factura.total),
        vence: vence ? diaDDMMAAAA(vence) : '', dias: String(Math.abs(faltan)), empresa,
      };
      try {
        const { empresa: datosEmpresa } = await this.facturas.datosParaPdf(companyId, id);
        const pdf = await this.pdf.generar(factura, datosEmpresa);
        await this.mail.sendMail({
          to: para,
          subject: rellenarPlantilla(plantilla.asunto, vars),
          bodyText: rellenarPlantilla(plantilla.cuerpo, vars),
          fromName: empresa,
          companyId,
          modulo: 'CONTABILIDAD',
          attachments: [{ filename: `factura_${factura.numero}.pdf`, contentType: 'application/pdf', content: pdf }],
        });
        await registrar('ENVIADO', para, '', Math.max(0, -faltan));
        resultados.push({ ...base, estado: 'ENVIADO', mensaje: `Enviado a ${para}.` });
      } catch (e) {
        this.logger.warn(`No se pudo enviar el recordatorio de la factura ${factura.numero} a ${para}: ${(e as Error).message}`);
        // Solo se muestra tal cual el aviso «configura el correo de envío en…»; el detalle técnico queda en el log del servidor.
        const msg = esErrorSinRemitente(e)
          ? String((e as BadRequestException).message)
          : 'No se pudo enviar el correo. Revisa el correo del cliente y la casilla de envío de Contabilidad, e inténtalo de nuevo.';
        await registrar('ERROR', para, msg, Math.max(0, -faltan));
        resultados.push({ ...base, estado: 'ERROR', mensaje: msg });
      }
    }
    return {
      resultados,
      enviados: resultados.filter((r) => r.estado === 'ENVIADO').length,
      omitidos: resultados.filter((r) => r.estado === 'OMITIDO').length,
      errores: resultados.filter((r) => r.estado === 'ERROR').length,
    };
  }

  // ───────────── Automático ─────────────

  /**
   * A cuáles les toca recordatorio hoy según la configuración de la empresa. No envía nada. Una factura que ya recibió ese
   * hito (o cualquier recordatorio enviado en los últimos 2 días) no vuelve a salir.
   */
  async candidatosAutomaticos(companyId: number) {
    const cfg = await this.getConfig(companyId);
    const hitosCfg = { diasAntes: cfg.diasAntes, diasDespues: parsearDiasDespues(cfg.diasDespues) };
    const lista = await this.pendientes(companyId, Math.max(0, cfg.diasAntes));
    const enviados = await this.prisma.$queryRaw<{ facturaId: number; hito: string; reciente: boolean }[]>`
      SELECT "facturaId", "hito", ("createdAt" > CURRENT_TIMESTAMP - INTERVAL '2 days') AS "reciente"
      FROM "ContabRecordatorio" WHERE "companyId" = ${companyId} AND "estado" = 'ENVIADO'`;
    const yaHito = new Set(enviados.map((e) => `${e.facturaId}:${e.hito}`));
    const reciente = new Set(enviados.filter((e) => e.reciente).map((e) => e.facturaId));
    const hitos = new Map<number, string>();
    const candidatos = lista.filter((f) => {
      const hito = hitoDeHoy(-f.diasAtraso, hitosCfg);
      if (!hito || yaHito.has(`${f.facturaId}:${hito}`) || reciente.has(f.facturaId)) return false;
      hitos.set(f.facturaId, hito);
      return true;
    });
    return { cfg, candidatos, hitos };
  }

  /** Para una empresa: lo que se enviaría (`simular`) o el envío real. Solo con el automático encendido. */
  async ejecutarEmpresa(companyId: number, opciones: { simular?: boolean } = {}) {
    const { cfg, candidatos, hitos } = await this.candidatosAutomaticos(companyId);
    if (!cfg.activo) return { activo: false, simulacion: !!opciones.simular, candidatos: [], enviados: 0, omitidos: 0, errores: 0 };
    if (opciones.simular || !candidatos.length) {
      return { activo: true, simulacion: !!opciones.simular, candidatos, enviados: 0, omitidos: 0, errores: 0 };
    }
    const r = await this.enviar(companyId, null, { facturaIds: candidatos.map((c) => c.facturaId) }, { tipo: 'AUTO', hitos });
    return { activo: true, simulacion: false, candidatos, enviados: r.enviados, omitidos: r.omitidos, errores: r.errores, resultados: r.resultados };
  }

  /** Para Cloud Scheduler: todas las empresas con el automático encendido. Un candado evita dos corridas a la vez. */
  async ejecutarTodas(opciones: { simular?: boolean } = {}) {
    return this.prisma.$transaction(async (tx) => {
      const [{ ok }] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT pg_try_advisory_xact_lock(${LOCK_JOB}) AS ok`;
      if (!ok) return { corriendo: true, empresas: [] as unknown[] };
      const empresas = await tx.$queryRaw<{ companyId: number }[]>(Prisma.sql`SELECT "companyId" FROM "ContabRecordatorioConfig" WHERE "activo" = TRUE`);
      const salida: unknown[] = [];
      for (const e of empresas) {
        try {
          const r = await this.ejecutarEmpresa(e.companyId, opciones);
          salida.push({ companyId: e.companyId, candidatos: r.candidatos.length, enviados: r.enviados, omitidos: r.omitidos, errores: r.errores });
        } catch (err) {
          this.logger.error(`Recordatorios automáticos de la empresa ${e.companyId}: ${(err as Error).message}`);
          salida.push({ companyId: e.companyId, error: true });
        }
      }
      return { corriendo: false, simulacion: !!opciones.simular, empresas: salida };
    }, { timeout: 300_000, maxWait: 10_000 });
  }
}
