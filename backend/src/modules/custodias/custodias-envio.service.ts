import { BadRequestException, HttpException, HttpStatus, Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { GmailMailService, MENSAJE_SIN_REMITENTE, esErrorSinRemitente, type CorreoAdjunto } from '../mail/gmail-mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PermissionsService } from '../permissions/permissions.service';
import { CustodiasService } from './custodias.service';
import { CustodiasConfigService } from './custodias-config.service';
import { CustodiasGuiaService } from './custodias-guia.service';
import { PdfService } from './pdf.service';
import { CustodiasCampoOficinaService } from './custodias-campo-oficina.service';
import { CustodiasEnlaceFotosService } from './custodias-enlace-fotos.service';
import { CustodiasTrazabilidadService } from './custodias-trazabilidad.service';
import {
  fechaEcuador,
  leerJson,
  normalizarCorreos,
  reemplazarMarcadores,
  valoresDeLista,
} from './custodias-campo.util';
import {
  ETIQUETA_DOCUMENTO,
  asuntoPorDocumentos,
  correosPruebaPermitidos,
  filtrarCorreosPorEntorno,
  listaDocumentos,
  normalizarDocumentos,
  unirDestinatarios,
  type DestinatarioSugerido,
  type TipoDocumento,
} from './custodias-documentos.util';

const MAX_DESTINATARIOS = 20;
const ENLACE_VIAJES = '/custodias/viajes';
const NOMBRE_ENVIO_AUTOMATICO = 'Envío automático';
/** Un envío automático «pendiente» que lleva más de esto se considera cortado a medias y se puede reintentar. */
const MINUTOS_PENDIENTE_CORTADO = 10;

export type EstadoEnvio = 'ENVIADO' | 'ERROR' | 'SIN_DESTINATARIO' | 'OMITIDO_LOCAL' | 'PENDIENTE';

const MENSAJE_ESTADO: Record<EstadoEnvio, string> = {
  ENVIADO: '',
  ERROR: 'No se pudo enviar el correo.',
  SIN_DESTINATARIO: 'El cliente no tiene correo registrado.',
  OMITIDO_LOCAL: 'No se envió: este entorno de pruebas solo envía a las cuentas de prueba permitidas.',
  PENDIENTE: 'El envío automático está en curso.',
};

interface EnvioFila {
  id: number;
  custodiaId: number;
  para: unknown;
  copia: unknown;
  asunto: string;
  enviadoPor: number | null;
  enviadoPorNombre: string | null;
  enviadoEn: Date;
  ok: boolean;
  error: string | null;
  estado: string | null;
  automatico: boolean;
  documentos: unknown;
  incluirNoRealizadas: boolean;
}

const COLUMNAS_ENVIO = `"id", "custodiaId", "para", "copia", "asunto", "enviadoPor", "enviadoPorNombre", "enviadoEn", "ok",
  "error", "estado", "automatico", "documentos", "incluirNoRealizadas"`;

interface ResultadoAdjuntos {
  adjuntos: CorreoAdjunto[];
  /** Documentos que no se pudieron generar. */
  fallidos: TipoDocumento[];
}

/** Envío de los documentos de una custodia (guía y reporte de trazabilidad, en PDF) al cliente por correo, con historial. */
@Injectable()
export class CustodiasEnvioService {
  private readonly logger = new Logger(CustodiasEnvioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: GmailMailService,
    private readonly custodias: CustodiasService,
    private readonly config: CustodiasConfigService,
    private readonly guias: CustodiasGuiaService,
    private readonly pdf: PdfService,
    private readonly campoOficina: CustodiasCampoOficinaService,
    private readonly enlaces: CustodiasEnlaceFotosService,
    private readonly trazabilidad: CustodiasTrazabilidadService,
    private readonly permissions: PermissionsService,
    private readonly notificaciones: NotificationsService,
  ) {}

  private mapear(f: EnvioFila) {
    const estado: EstadoEnvio = (f.estado as EstadoEnvio | null) ?? (f.ok ? 'ENVIADO' : 'ERROR');
    const documentos = leerJson<TipoDocumento[]>(f.documentos, ['GUIA']);
    return {
      id: f.id,
      custodiaId: f.custodiaId,
      para: leerJson<string[]>(f.para, []),
      copia: leerJson<string[]>(f.copia, []),
      asunto: f.asunto,
      enviadoPor: f.enviadoPor,
      enviadoPorNombre: f.enviadoPorNombre,
      enviadoEn: f.enviadoEn,
      ok: f.ok,
      // El detalle técnico queda guardado en la base y en el registro del servidor; a la pantalla solo va algo corto.
      error: f.ok ? null : MENSAJE_ESTADO[estado],
      estado,
      automatico: !!f.automatico,
      documentos: Array.isArray(documentos) && documentos.length ? documentos : (['GUIA'] as TipoDocumento[]),
      incluirNoRealizadas: !!f.incluirNoRealizadas,
      // En un envío que salió, la columna «error» solo trae avisos cortos (por ejemplo, direcciones omitidas en pruebas).
      nota: f.ok ? f.error : null,
    };
  }

  async historial(custodiaId: number, companyId: number) {
    await this.custodias.findOne(custodiaId, companyId);
    const filas = await this.prisma.$queryRawUnsafe<EnvioFila[]>(
      `SELECT ${COLUMNAS_ENVIO} FROM "CustodiaEnvio"
       WHERE "custodiaId" = $1 AND "companyId" = $2
       ORDER BY "enviadoEn" DESC, "id" DESC`,
      custodiaId,
      companyId,
    );
    return filas.map((f) => this.mapear(f));
  }

  /** Lo que la ventana «Enviar al cliente» muestra de entrada: correos sugeridos, copias, asunto y texto ya armados. */
  async sugerencia(custodiaId: number, companyId: number) {
    const viaje = await this.custodias.findOne(custodiaId, companyId);
    const cfg = await this.config.leerConfig(companyId);
    const { destinatarios } = await this.destinatarios(custodiaId, companyId);
    // `sugeridos` se conserva tal cual para la pantalla de la Fase 1 (solo cliente y contactos).
    const sugeridos = destinatarios
      .filter((d) => d.origen !== 'HISTORIAL')
      .map((d) => ({ nombre: d.nombre, correo: d.correo, origen: d.origen as 'CLIENTE' | 'CONTACTO' }));

    const valores = this.valoresMarcadores(viaje);
    return {
      sugeridos,
      copia: cfg.correoCopias,
      asunto: reemplazarMarcadores(cfg.correoAsunto, valores),
      texto: reemplazarMarcadores(cfg.correoTexto, valores),
      envios: await this.historial(custodiaId, companyId),
    };
  }

  /**
   * Correos para marcar con casilla en «Enviar al cliente»: el del cliente (marcado), los de sus contactos del
   * Directorio y los que ya se usaron antes con ese cliente. Sin repetidos.
   */
  async destinatarios(custodiaId: number, companyId: number) {
    const viaje = await this.custodias.findOne(custodiaId, companyId);
    const cfg = await this.config.leerConfig(companyId);

    const delCliente: DestinatarioSugerido[] = [];
    const contactos: DestinatarioSugerido[] = [];
    if (viaje.clienteId) {
      const cliente = await this.prisma.salesClient.findFirst({
        where: { id: viaje.clienteId, companyId },
        select: { name: true, email: true },
      });
      if (cliente?.email) {
        delCliente.push({
          correo: cliente.email,
          nombre: cliente.name,
          etiqueta: `Cliente · ${cliente.name}`,
          origen: 'CLIENTE',
          marcadoPorDefecto: true,
        });
      }
      try {
        const filas = await this.prisma.salesContact.findMany({
          where: { companyId, salesClientId: viaje.clienteId },
          orderBy: { name: 'asc' },
        });
        for (const c of filas) {
          for (const correo of valoresDeLista(c.emails)) {
            contactos.push({
              correo,
              nombre: c.name,
              etiqueta: `Contacto · ${c.name}${c.role ? ` (${c.role})` : ''}`,
              origen: 'CONTACTO',
              marcadoPorDefecto: false,
            });
          }
        }
      } catch (err) {
        this.logger.warn(`No se pudieron leer los contactos del cliente: ${(err as Error).message}`);
      }
    }

    // Los que ya recibieron algo de este cliente (o de este mismo viaje, si no tiene cliente del Directorio).
    let usados: DestinatarioSugerido[] = [];
    try {
      const filas = await this.prisma.$queryRaw<{ correo: string }[]>`
        SELECT lower(addr) AS "correo", MAX(e."enviadoEn") AS "ultimo"
        FROM "CustodiaEnvio" e
        JOIN "Custodia" c ON c."id" = e."custodiaId"
        CROSS JOIN LATERAL jsonb_array_elements_text(e."para") AS addr
        WHERE e."companyId" = ${companyId} AND e."ok" = true
          AND (c."id" = ${custodiaId} OR (${viaje.clienteId ?? null}::int IS NOT NULL AND c."clienteId" = ${viaje.clienteId ?? null}::int))
        GROUP BY lower(addr)
        ORDER BY "ultimo" DESC
        LIMIT 10`;
      usados = filas.map((f) => ({
        correo: f.correo,
        nombre: f.correo,
        etiqueta: 'Usado antes',
        origen: 'HISTORIAL' as const,
        marcadoPorDefecto: false,
      }));
    } catch (err) {
      this.logger.warn(`No se pudo leer el historial de correos: ${(err as Error).message}`);
    }

    const produccion = process.env.NODE_ENV === 'production';
    return {
      destinatarios: unirDestinatarios([delCliente, contactos, usados]),
      copia: cfg.correoCopias,
      entornoDePruebas: !produccion,
      permitidosEnPruebas: produccion ? [] : correosPruebaPermitidos(process.env.CORREO_PRUEBA_PERMITIDOS),
    };
  }

  private valoresMarcadores(viaje: {
    numeroGuia: string;
    cliente: string;
    fechaHoraSalida: Date | null;
    createdAt: Date;
  }) {
    return {
      guia: viaje.numeroGuia,
      cliente: (viaje.cliente ?? '').trim(),
      fecha: fechaEcuador(viaje.fechaHoraSalida ?? viaje.createdAt),
    };
  }

  /** El PDF de la guía de un viaje (el mismo que se descarga). */
  async pdfDeViaje(custodiaId: number, companyId: number) {
    const viaje = await this.custodias.findOne(custodiaId, companyId);
    const contexto = await this.guias.contextoPdf(companyId, viaje);
    // Recorrido, firmas reales y fotos de campo (Fase 2); si algo falla, la guía sale igual, sin ellos.
    const campo = await this.campoOficina.datosParaPdf(custodiaId, companyId).catch((err) => {
      this.logger.warn(`No se pudo leer lo de campo para el PDF de la guía ${viaje.numeroGuia}: ${(err as Error).message}`);
      return null;
    });
    const buffer = await this.pdf.generarPdfOrdenCustodia(viaje, { ...contexto, campo });
    return { viaje, buffer };
  }

  /** El PDF del reporte de trazabilidad de un viaje (el mismo que se descarga). */
  pdfDeTrazabilidad(custodiaId: number, companyId: number, incluirNoRealizadas: boolean) {
    return this.trazabilidad.generar(custodiaId, companyId, { incluirNoRealizadas });
  }

  /** Genera los PDF que se adjuntan. Con `tolerante`, uno que falle se omite y se cuenta en `fallidos`. */
  private async construirAdjuntos(
    custodiaId: number,
    companyId: number,
    documentos: TipoDocumento[],
    incluirNoRealizadas: boolean,
    tolerante: boolean,
  ): Promise<ResultadoAdjuntos> {
    const adjuntos: CorreoAdjunto[] = [];
    const fallidos: TipoDocumento[] = [];
    for (const doc of documentos) {
      try {
        if (doc === 'GUIA') {
          const { viaje, buffer } = await this.pdfDeViaje(custodiaId, companyId);
          const archivo = `Guia-${String(viaje.numeroGuia).replace(/[^a-zA-Z0-9_.-]/g, '_')}.pdf`;
          adjuntos.push({ filename: archivo, contentType: 'application/pdf', content: buffer });
        } else {
          const { buffer, nombreArchivo } = await this.pdfDeTrazabilidad(custodiaId, companyId, incluirNoRealizadas);
          adjuntos.push({ filename: nombreArchivo, contentType: 'application/pdf', content: buffer });
        }
      } catch (err) {
        this.logger.error(
          `No se pudo generar el PDF «${ETIQUETA_DOCUMENTO[doc]}» de la custodia ${custodiaId}: ${(err as Error).message}`,
        );
        if (!tolerante) {
          throw new HttpException(
            `No se pudo generar el documento «${ETIQUETA_DOCUMENTO[doc]}». Intenta de nuevo.`,
            HttpStatus.INTERNAL_SERVER_ERROR,
          );
        }
        fallidos.push(doc);
      }
    }
    return { adjuntos, fallidos };
  }

  /** Si el viaje tiene fotos, el correo lleva el enlace público para verlas (vence a los N días de la configuración). */
  private async conEnlaceDeFotos(custodiaId: number, companyId: number, numeroGuia: string, texto: string) {
    try {
      const cfg = await this.config.leerConfig(companyId);
      const enlace = await this.enlaces.crear(custodiaId, cfg.diasEnlaceFotos);
      if (enlace) {
        const base = (process.env.FRONTEND_URL || '').replace(/\/$/, '');
        return `${texto}\n\nFotos del recorrido: ${base}/guia-fotos/${enlace.token} (disponible hasta ${fechaEcuador(enlace.expiraEn)})`;
      }
    } catch (err) {
      // Sin el enlace el correo sale igual: la guía en PDF ya lleva las fotos principales.
      this.logger.warn(`No se pudo crear el enlace de fotos de la guía ${numeroGuia}: ${(err as Error).message}`);
    }
    return texto;
  }

  // ───────────────────────────── Envío manual ─────────────────────────────

  async enviar(
    custodiaId: number,
    companyId: number,
    user: { userId: number },
    dto: {
      para?: unknown;
      destinatarios?: unknown;
      copia?: unknown;
      asunto: string;
      texto: string;
      documentos?: unknown;
      incluirNoRealizadas?: boolean;
    },
  ) {
    // `destinatarios` (los marcados con casilla) manda sobre `para` (el cuerpo de la Fase 1).
    const paraPedido = normalizarCorreos(dto.destinatarios ?? dto.para, {
      max: MAX_DESTINATARIOS,
      min: 1,
      etiqueta: 'los destinatarios',
    });
    // Quien ya va en «Para» no se repite en copia.
    const copiaPedida = normalizarCorreos(dto.copia ?? [], { max: MAX_DESTINATARIOS, etiqueta: 'las copias' }).filter(
      (c) => !paraPedido.includes(c),
    );
    let documentos: TipoDocumento[];
    try {
      documentos = normalizarDocumentos(dto.documentos);
    } catch (err) {
      throw new BadRequestException((err as Error).message);
    }
    const incluirNoRealizadas = !!dto.incluirNoRealizadas && documentos.includes('TRAZABILIDAD');
    const asunto = (dto.asunto ?? '').trim();
    let texto = (dto.texto ?? '').trim();
    if (!asunto) throw new BadRequestException('Escribe el asunto del correo.');
    if (!texto) throw new BadRequestException('Escribe el texto del correo.');

    const viaje = await this.custodias.findOne(custodiaId, companyId);
    const nombreUsuario = await this.prisma.user
      .findUnique({ where: { id: user.userId }, select: { fullName: true } })
      .then((u) => u?.fullName ?? null)
      .catch(() => null);

    // SEGURIDAD: fuera de producción solo se envía a las cuentas de prueba permitidas (CORREO_PRUEBA_PERMITIDOS).
    const produccion = process.env.NODE_ENV === 'production';
    const permitidos = correosPruebaPermitidos(process.env.CORREO_PRUEBA_PERMITIDOS);
    const filtroPara = filtrarCorreosPorEntorno(paraPedido, { produccion, permitidos });
    const filtroCopia = filtrarCorreosPorEntorno(copiaPedida, { produccion, permitidos });
    const omitidos = [...filtroPara.omitidos, ...filtroCopia.omitidos];
    if (omitidos.length) {
      this.logger.warn(
        `Envío de la custodia ${viaje.numeroGuia} omitido en local para: ${omitidos.join(', ')} (solo se envía a: ${permitidos.join(', ')}).`,
      );
    }
    if (filtroPara.enviar.length === 0) {
      await this.registrar({
        custodiaId,
        companyId,
        para: paraPedido,
        copia: copiaPedida,
        asunto,
        usuario: { id: user.userId, nombre: nombreUsuario },
        ok: false,
        estado: 'OMITIDO_LOCAL',
        error: `Omitidos en pruebas: ${omitidos.join(', ')}`.slice(0, 1000),
        documentos,
        incluirNoRealizadas,
        automatico: false,
      });
      throw new BadRequestException(
        `Este entorno es de pruebas y solo envía correos a: ${permitidos.join(', ')}. No se envió nada.`,
      );
    }

    const { adjuntos } = await this.construirAdjuntos(custodiaId, companyId, documentos, incluirNoRealizadas, false);
    texto = await this.conEnlaceDeFotos(custodiaId, companyId, viaje.numeroGuia, texto);

    // Remitente: el que la empresa configuró en «Configurar notificaciones», como el resto de correos del sistema.
    const notif = await this.prisma.notificationConfig.findUnique({ where: { companyId } });

    let ok = true;
    let detalle: string | null = null;
    let sinRemitente = false;
    try {
      await this.mail.sendMail({
        to: filtroPara.enviar,
        cc: filtroCopia.enviar.length ? filtroCopia.enviar : undefined,
        subject: asunto,
        bodyText: texto,
        attachments: adjuntos,
        from: notif?.senderEmail ?? null,
        fromName: notif?.senderName ?? null,
      });
    } catch (err) {
      ok = false;
      sinRemitente = esErrorSinRemitente(err);
      detalle = sinRemitente ? MENSAJE_SIN_REMITENTE : ((err as Error)?.message ?? 'Error desconocido').slice(0, 1000);
      this.logger.error(`No se pudo enviar los documentos de la custodia ${viaje.numeroGuia} al cliente: ${detalle}`);
    }

    const fila = await this.registrar({
      custodiaId,
      companyId,
      para: filtroPara.enviar,
      copia: filtroCopia.enviar,
      asunto,
      usuario: { id: user.userId, nombre: nombreUsuario },
      ok,
      estado: ok ? 'ENVIADO' : 'ERROR',
      error: ok ? (omitidos.length ? `Omitidos en pruebas: ${omitidos.join(', ')}`.slice(0, 1000) : null) : detalle,
      documentos,
      incluirNoRealizadas,
      automatico: false,
    });

    if (!ok) {
      // Sin casilla de envío: se dice qué hacer (se configura una vez en Mi Empresa), no un error genérico.
      if (sinRemitente) throw new BadRequestException(MENSAJE_SIN_REMITENTE);
      throw new HttpException(
        'No se pudo enviar el correo. Revisa las direcciones y el correo de envío de la empresa (Mi Empresa → Correo de envío) e intenta de nuevo.',
        HttpStatus.BAD_GATEWAY,
      );
    }
    return this.mapear(fila);
  }

  private async registrar(e: {
    custodiaId: number;
    companyId: number;
    para: string[];
    copia: string[];
    asunto: string;
    usuario: { id: number | null; nombre: string | null };
    ok: boolean;
    estado: EstadoEnvio;
    error: string | null;
    documentos: TipoDocumento[];
    incluirNoRealizadas: boolean;
    automatico: boolean;
  }): Promise<EnvioFila> {
    const filas = await this.prisma.$queryRawUnsafe<EnvioFila[]>(
      `INSERT INTO "CustodiaEnvio"
         ("custodiaId", "companyId", "para", "copia", "asunto", "enviadoPor", "enviadoPorNombre", "ok", "error",
          "estado", "documentos", "incluirNoRealizadas", "automatico")
       VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13)
       RETURNING ${COLUMNAS_ENVIO}`,
      e.custodiaId,
      e.companyId,
      JSON.stringify(e.para),
      JSON.stringify(e.copia),
      e.asunto,
      e.usuario.id,
      e.usuario.nombre,
      e.ok,
      e.error,
      e.estado,
      JSON.stringify(e.documentos),
      e.incluirNoRealizadas,
      e.automatico,
    );
    return filas[0];
  }

  // ───────────────────────────── Envío automático al llegar ─────────────────────────────

  /**
   * El viaje llegó (celular u oficina): manda los documentos configurados al correo del cliente. NUNCA falla ni lanza: la
   * llegada ya quedó guardada y esto es un extra; cualquier problema se anota en el historial y en el registro del
   * servidor. Se envía una sola vez por viaje (repetir el evento de llegada no manda otro correo).
   */
  async alLlegar(custodiaId: number, companyId: number): Promise<void> {
    try {
      await this.enviarAlLlegar(custodiaId, companyId);
    } catch (err) {
      this.logger.error(
        `Falló el envío automático de la custodia ${custodiaId} al llegar: ${(err as Error)?.message ?? err}`,
      );
    }
  }

  private async enviarAlLlegar(custodiaId: number, companyId: number): Promise<void> {
    const cfg = await this.config.leerConfig(companyId);
    if (!cfg.envioAutomaticoLlegada || cfg.documentosAutomaticos.length === 0) return;
    const viaje = await this.custodias.findOne(custodiaId, companyId);
    // Solo un viaje que de verdad llegó (si la oficina lo devolvió al inicio entre tanto, no se envía nada).
    if (String(viaje.estado) !== 'LLEGO') return;

    const documentos = cfg.documentosAutomaticos;
    const incluirNoRealizadas = cfg.incluirNoRealizadasAutomatico && documentos.includes('TRAZABILIDAD');
    const valores = this.valoresMarcadores(viaje);
    const asunto = reemplazarMarcadores(asuntoPorDocumentos(documentos, cfg.correoAsunto), valores);
    let texto = reemplazarMarcadores(cfg.correoTexto, valores);
    if (!(documentos.length === 1 && documentos[0] === 'GUIA')) {
      texto += `\n\nDocumentos adjuntos: ${listaDocumentos(documentos)}.`;
    }

    // Se reserva el envío de este viaje: si ya hay uno (o está en curso), no se hace nada.
    const reservado = await this.prisma.$queryRawUnsafe<{ id: number }[]>(
      `INSERT INTO "CustodiaEnvio"
         ("custodiaId", "companyId", "para", "copia", "asunto", "enviadoPorNombre", "ok", "estado", "documentos",
          "incluirNoRealizadas", "automatico")
       VALUES ($1, $2, '[]'::jsonb, '[]'::jsonb, $3, $4, false, 'PENDIENTE', $5::jsonb, $6, true)
       ON CONFLICT ("custodiaId") WHERE "automatico" = true
       DO UPDATE SET "enviadoEn" = now(), "asunto" = EXCLUDED."asunto", "documentos" = EXCLUDED."documentos",
                     "incluirNoRealizadas" = EXCLUDED."incluirNoRealizadas", "ok" = false, "estado" = 'PENDIENTE',
                     "error" = NULL
         WHERE "CustodiaEnvio"."estado" = 'PENDIENTE'
           AND "CustodiaEnvio"."enviadoEn" < now() - interval '${MINUTOS_PENDIENTE_CORTADO} minutes'
       RETURNING "id"`,
      custodiaId,
      companyId,
      asunto,
      NOMBRE_ENVIO_AUTOMATICO,
      JSON.stringify(documentos),
      incluirNoRealizadas,
    );
    const envioId = reservado[0]?.id;
    if (!envioId) return;

    const terminar = (e: {
      estado: EstadoEnvio;
      ok: boolean;
      para?: string[];
      copia?: string[];
      error?: string | null;
    }) =>
      this.prisma.$executeRawUnsafe(
        `UPDATE "CustodiaEnvio"
         SET "estado" = $2, "ok" = $3, "para" = $4::jsonb, "copia" = $5::jsonb, "error" = $6, "enviadoEn" = now()
         WHERE "id" = $1`,
        envioId,
        e.estado,
        e.ok,
        JSON.stringify(e.para ?? []),
        JSON.stringify(e.copia ?? []),
        e.error ? e.error.slice(0, 1000) : null,
      );

    // Destinatario: el correo del cliente del Directorio; las copias, las de la configuración.
    let correoCliente = '';
    if (viaje.clienteId) {
      const cliente = await this.prisma.salesClient.findFirst({
        where: { id: viaje.clienteId, companyId },
        select: { email: true },
      });
      correoCliente = (cliente?.email ?? '').trim().toLowerCase();
    }
    let para: string[] = [];
    try {
      para = correoCliente ? normalizarCorreos([correoCliente], { max: 1, etiqueta: 'los destinatarios' }) : [];
    } catch {
      para = []; // el correo guardado del cliente no es válido: se trata como «sin correo»
    }
    if (para.length === 0) {
      await terminar({ estado: 'SIN_DESTINATARIO', ok: false });
      await this.avisarOperaciones(
        companyId,
        `Custodia ${viaje.numeroGuia} llegó`,
        `${viaje.numeroGuia} llegó pero el cliente no tiene correo registrado. Envía los documentos desde «Enviar al cliente».`,
      );
      return;
    }
    const copia = cfg.correoCopias.filter((c) => !para.includes(c));

    // SEGURIDAD: fuera de producción solo se envía a las cuentas de prueba permitidas.
    const produccion = process.env.NODE_ENV === 'production';
    const permitidos = correosPruebaPermitidos(process.env.CORREO_PRUEBA_PERMITIDOS);
    const filtroPara = filtrarCorreosPorEntorno(para, { produccion, permitidos });
    const filtroCopia = filtrarCorreosPorEntorno(copia, { produccion, permitidos });
    const omitidos = [...filtroPara.omitidos, ...filtroCopia.omitidos];
    if (omitidos.length) {
      this.logger.warn(
        `Envío automático de la custodia ${viaje.numeroGuia} omitido en local para: ${omitidos.join(', ')} (solo se envía a: ${permitidos.join(', ')}).`,
      );
    }
    if (filtroPara.enviar.length === 0) {
      await terminar({
        estado: 'OMITIDO_LOCAL',
        ok: false,
        para,
        copia,
        error: `Omitidos en pruebas: ${omitidos.join(', ')}`,
      });
      return;
    }

    const { adjuntos, fallidos } = await this.construirAdjuntos(custodiaId, companyId, documentos, incluirNoRealizadas, true);
    if (adjuntos.length === 0) {
      await terminar({ estado: 'ERROR', ok: false, para: filtroPara.enviar, copia: filtroCopia.enviar, error: 'No se pudo generar ningún documento.' });
      await this.avisarOperaciones(
        companyId,
        `Custodia ${viaje.numeroGuia}: envío automático fallido`,
        `No se pudo enviar automáticamente los documentos de ${viaje.numeroGuia} al cliente. Envíalos desde «Enviar al cliente».`,
      );
      return;
    }
    texto = await this.conEnlaceDeFotos(custodiaId, companyId, viaje.numeroGuia, texto);
    const notif = await this.prisma.notificationConfig.findUnique({ where: { companyId } });

    try {
      await this.mail.sendMail({
        to: filtroPara.enviar,
        cc: filtroCopia.enviar.length ? filtroCopia.enviar : undefined,
        subject: asunto,
        bodyText: texto,
        attachments: adjuntos,
        from: notif?.senderEmail ?? null,
        fromName: notif?.senderName ?? null,
      });
    } catch (err) {
      const detalle = ((err as Error)?.message ?? 'Error desconocido').slice(0, 1000);
      this.logger.error(`No se pudo enviar automáticamente los documentos de la custodia ${viaje.numeroGuia}: ${detalle}`);
      const sinRemitente = esErrorSinRemitente(err);
      await terminar({ estado: 'ERROR', ok: false, para: filtroPara.enviar, copia: filtroCopia.enviar, error: sinRemitente ? MENSAJE_SIN_REMITENTE : detalle });
      await this.avisarOperaciones(
        companyId,
        `Custodia ${viaje.numeroGuia}: envío automático fallido`,
        `No se pudo enviar automáticamente los documentos de ${viaje.numeroGuia} al cliente. ${sinRemitente ? `${MENSAJE_SIN_REMITENTE} Luego envíalos ` : 'Envíalos '}desde «Enviar al cliente».`,
      );
      return;
    }
    const notas = [
      omitidos.length ? `Omitidos en pruebas: ${omitidos.join(', ')}` : '',
      fallidos.length ? `No se pudo generar: ${fallidos.map((f) => ETIQUETA_DOCUMENTO[f]).join(', ')}` : '',
    ].filter(Boolean);
    await terminar({
      estado: 'ENVIADO',
      ok: true,
      para: filtroPara.enviar,
      copia: filtroCopia.enviar,
      error: notas.length ? notas.join(' · ') : null,
    });
    if (fallidos.length) {
      await this.avisarOperaciones(
        companyId,
        `Custodia ${viaje.numeroGuia}: envío automático incompleto`,
        `Se envió al cliente solo parte de los documentos de ${viaje.numeroGuia} (no se pudo generar: ${fallidos.map((f) => ETIQUETA_DOCUMENTO[f].toLowerCase()).join(', ')}).`,
      );
    }
  }

  /** Aviso en la app a quienes pueden escribir en Custodias. Si falla, no pasa nada: el envío ya quedó anotado. */
  private async avisarOperaciones(companyId: number, titulo: string, mensaje: string) {
    try {
      const destinos = await this.permissions.getCompanyUserIdsWithWriteAccess(companyId, 'CUSTODIAS');
      for (const userId of destinos) {
        await this.notificaciones.create({ userId, companyId, title: titulo, message: mensaje.slice(0, 600), link: ENLACE_VIAJES });
      }
    } catch (err) {
      this.logger.warn(`No se pudo avisar a Operaciones («${titulo}»): ${(err as Error).message}`);
    }
  }
}
