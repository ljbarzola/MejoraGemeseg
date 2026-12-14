import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { PrismaService } from '../../../prisma/prisma.service';
import { FacturacionService } from '../facturacion.service';
import { EmisoresService } from '../emisores.service';
import { claveAccesoValida, generarClaveAcceso } from './sri-clave-acceso.util';
import { infoCertificado, firmarXml, type InfoCertificado } from './sri-firma.util';
import { cifrar, ClaveCifradoFaltanteError, descifrar, hayClaveCifrado, VARIABLE_CLAVE_CIFRADO } from './sri-cifrado.util';
import {
  consultarAutorizacion, detalleTecnico, ESTADO_SRI_TEXTO, SriComunicacionError, traducirMensajes,
  validarComprobante, type EstadoSri, type HttpSri,
} from './sri-cliente.util';
import { construirXmlFactura } from './sri-xml.util';
import { SRI_DDL } from './sri.schema';
import { asegurarEsquemaContabilidad } from '../emisores.schema';

export { SRI_DDL };

/**
 * Facturación electrónica con el SRI (Fase 4): datos del emisor, clave de acceso, XML, firma, certificado y envío al ambiente de PRUEBAS.
 * El certificado .p12 se sube por empresa desde Configuración y se guarda cifrado (AES-256-GCM con la variable de entorno
 * `SRI_CERT_ENCRYPTION_KEY`); de respaldo se lee del servidor: `SRI_P12_PATH` (por defecto `backend/secrets/firma.p12`) o
 * `SRI_P12_BASE64`, con la clave en `SRI_P12_PASSWORD`. La contraseña nunca se guarda ni se registra en texto plano.
 * Producción del SRI NO está soportada: el cliente SOAP solo conoce `celcer.sri.gob.ec`.
 */
@Injectable()
export class SriService implements OnModuleInit {
  private readonly logger = new Logger(SriService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly facturas: FacturacionService,
    private readonly emisores: EmisoresService,
  ) {}

  async onModuleInit() {
    try {
      await asegurarEsquemaContabilidad(this.prisma);
    } catch (err) {
      this.logger.warn(`No se pudieron asegurar las tablas del SRI: ${(err as Error).message}`);
    }
  }

  // ───────────── Certificado (uno por empresa emisora) ─────────────

  /**
   * El .p12 y su clave de UNA empresa: el que se subió desde Configuración (cifrado en la base). De respaldo, y SOLO para la
   * empresa principal, el del servidor (`SRI_P12_PATH` / `SRI_P12_BASE64` + `SRI_P12_PASSWORD`): una empresa con otro RUC
   * nunca firma con el certificado de otra. Nunca sale de este servicio.
   */
  private async certificado(companyId: number, emisorId: number): Promise<{ p12: Buffer; clave: string; origen: 'empresa' | 'servidor' } | null> {
    const [f] = await this.prisma.$queryRaw<{ certP12Enc: string | null; certClaveEnc: string | null; esPrincipal: boolean }[]>`
      SELECT "certP12Enc", "certClaveEnc", "esPrincipal" FROM "ContabEmisor" WHERE "id" = ${emisorId} AND "companyId" = ${companyId}`;
    if (f?.certP12Enc && f.certClaveEnc) {
      // Si falta la clave de cifrado o cambió, descifrar lanza un error con mensaje claro para la persona.
      return { p12: descifrar(f.certP12Enc), clave: descifrar(f.certClaveEnc).toString('utf8'), origen: 'empresa' };
    }
    if (!f?.esPrincipal) return null;
    const clave = process.env.SRI_P12_PASSWORD ?? '';
    const base64 = process.env.SRI_P12_BASE64;
    if (base64) return clave ? { p12: Buffer.from(base64, 'base64'), clave, origen: 'servidor' } : null;
    const ruta = process.env.SRI_P12_PATH || join(process.cwd(), 'secrets', 'firma.p12');
    if (!existsSync(ruta) || !clave) return null;
    return { p12: readFileSync(ruta), clave, origen: 'servidor' };
  }

  async estadoCertificado(companyId: number, emisorId: number): Promise<{
    configurado: boolean; origen?: 'empresa' | 'servidor'; nombreArchivo?: string; error?: string; info?: InfoCertificado; puedeSubir: boolean;
  }> {
    const puedeSubir = hayClaveCifrado();
    const [f] = await this.prisma.$queryRaw<{ certNombreArchivo: string | null }[]>`
      SELECT "certNombreArchivo" FROM "ContabEmisor" WHERE "id" = ${emisorId} AND "companyId" = ${companyId}`;
    if (!f) throw new NotFoundException('Empresa emisora no encontrada.');
    try {
      const c = await this.certificado(companyId, emisorId);
      if (!c) return { configurado: false, puedeSubir };
      return { configurado: true, origen: c.origen, nombreArchivo: c.origen === 'empresa' ? f?.certNombreArchivo ?? undefined : undefined, info: infoCertificado(c.p12, c.clave), puedeSubir };
    } catch (err) {
      this.logger.warn(`Certificado del SRI ilegible (emisor ${emisorId}): ${(err as Error).message}`);
      return { configurado: false, error: (err as Error).message, puedeSubir };
    }
  }

  /** Guarda el .p12 de la empresa cifrado (archivo y contraseña) y devuelve su estado, con la fecha de vencimiento. */
  async subirCertificado(companyId: number, emisorId: number, archivo: { buffer: Buffer; originalname?: string } | undefined, clave: string | undefined) {
    await this.emisores.fila(companyId, emisorId);
    if (!archivo?.buffer?.length) throw new BadRequestException('Elige el archivo del certificado (.p12 o .pfx).');
    const contrasena = typeof clave === 'string' ? clave : '';
    if (!contrasena) throw new BadRequestException('Escribe la contraseña del certificado.');
    if (!hayClaveCifrado()) {
      this.logger.error(`No se puede guardar el certificado del SRI: falta la variable de entorno ${VARIABLE_CLAVE_CIFRADO} (mínimo 16 caracteres).`);
      throw new BadRequestException(new ClaveCifradoFaltanteError().message);
    }
    let info: InfoCertificado;
    try {
      info = infoCertificado(archivo.buffer, contrasena);
    } catch (err) {
      // Mensaje ya pensado para la persona (archivo dañado, contraseña incorrecta, sin clave privada…).
      throw new BadRequestException((err as Error).message);
    }
    if (new Date(info.venceEl).getTime() < Date.now()) {
      throw new BadRequestException(`El certificado está vencido desde el ${info.venceEl.slice(0, 10).split('-').reverse().join('/')}. Sube uno vigente.`);
    }
    if (new Date(info.vigenteDesde).getTime() > Date.now()) {
      throw new BadRequestException('El certificado todavía no está vigente. Revisa la fecha de inicio del certificado.');
    }
    const p12Enc = cifrar(archivo.buffer);
    const claveEnc = cifrar(contrasena);
    const nombre = String(archivo.originalname ?? 'certificado.p12').replace(/[^\w.\- ]/g, '_').slice(0, 120);
    await this.prisma.$executeRaw`
      UPDATE "ContabEmisor" SET "certP12Enc" = ${p12Enc}, "certClaveEnc" = ${claveEnc}, "certNombreArchivo" = ${nombre},
        "certTitular" = ${info.titular}, "certVenceEl" = ${new Date(info.venceEl)}, "certSubidoEl" = now(), "updatedAt" = now()
      WHERE "id" = ${emisorId} AND "companyId" = ${companyId}`;
    return (await this.emisores.listar(companyId)).find((e) => e.id === emisorId);
  }

  async quitarCertificado(companyId: number, emisorId: number) {
    await this.emisores.fila(companyId, emisorId);
    await this.prisma.$executeRaw`
      UPDATE "ContabEmisor" SET "certP12Enc" = NULL, "certClaveEnc" = NULL, "certNombreArchivo" = NULL, "certTitular" = NULL,
        "certVenceEl" = NULL, "certSubidoEl" = NULL, "updatedAt" = now() WHERE "id" = ${emisorId} AND "companyId" = ${companyId}`;
    return (await this.emisores.listar(companyId)).find((e) => e.id === emisorId);
  }

  // ───────────── Datos del emisor ─────────────

  /** Emisor de una factura (el de la propia factura; las anteriores a las empresas, la principal). */
  private async emisorDeFactura(companyId: number, facturaId: number) {
    const [f] = await this.prisma.$queryRaw<{ emisorId: number | null }[]>`
      SELECT "emisorId" FROM "ContabFactura" WHERE "id" = ${facturaId} AND "companyId" = ${companyId}`;
    if (!f) throw new NotFoundException('Factura no encontrada.');
    return this.emisores.fila(companyId, f.emisorId ?? (await this.emisores.principal(companyId)).id);
  }

  // ───────────── XML de una factura ─────────────

  /**
   * Arma el XML de una factura EMITIDA (con su clave de acceso, que queda fija) y, si se pide, lo firma.
   * La clave se rehace solo si cambió el RUC o el ambiente del emisor desde que se generó (y mientras no se haya enviado).
   */
  async xmlDeFactura(companyId: number, facturaId: number, firmar: boolean, opciones: { nuevaClave?: boolean } = {}) {
    // Los datos, el RUC y el certificado salen de la empresa que emitió ESTA factura, no de otra.
    const cfg = await this.emisorDeFactura(companyId, facturaId);
    const falta = this.emisores.faltantes(cfg);
    if (falta.length) {
      throw new BadRequestException(`Completa los datos de ${cfg.nombre} en Configuración → Empresas (falta: ${falta.join(', ')}).`);
    }
    const factura = await this.facturas.detalle(companyId, facturaId);
    if (factura.estado !== 'EMITIDA') throw new BadRequestException('Solo se genera el XML de una factura emitida.');
    const [datos] = await this.prisma.$queryRaw<{ secuencial: number; establecimiento: string; puntoEmision: string; sriEstado: string | null }[]>`
      SELECT "secuencial", "establecimiento", "puntoEmision", "sriEstado" FROM "ContabFactura" WHERE "id" = ${facturaId} AND "companyId" = ${companyId}`;
    if (!datos) throw new NotFoundException('Factura no encontrada.');
    const emision = factura.fechaEmision;
    if (!emision) throw new BadRequestException('La factura no tiene fecha de emisión.');

    let clave = factura.claveAcceso;
    const ambiente = cfg.ambiente === 2 ? 2 : 1;
    const vigente = !!clave && claveAccesoValida(clave) && clave.slice(10, 23) === cfg.ruc && clave[23] === String(ambiente)
      && clave.slice(0, 8) === emision.split('-').reverse().join('');
    // Una vez que el SRI recibió o autorizó el comprobante, su clave de acceso no se toca (salvo que se pida una nueva).
    const bloqueada = ['RECIBIDA', 'EN_PROCESO', 'AUTORIZADO'].includes(datos.sriEstado ?? '') && !!clave;
    if ((!vigente && !bloqueada) || opciones.nuevaClave) {
      clave = generarClaveAcceso({
        fechaEmision: emision, ruc: cfg.ruc, ambiente, establecimiento: datos.establecimiento, puntoEmision: datos.puntoEmision,
        secuencial: datos.secuencial,
        // Se conserva el código numérico de la clave anterior para que la clave no cambie sin motivo.
        codigoNumerico: !opciones.nuevaClave && clave && /^\d{49}$/.test(clave) ? clave.slice(39, 47) : undefined,
      });
      await this.prisma.$executeRaw`UPDATE "ContabFactura" SET "claveAcceso" = ${clave} WHERE "id" = ${facturaId} AND "companyId" = ${companyId}`;
    }

    let xml = construirXmlFactura({ ...cfg, ambiente }, {
      establecimiento: datos.establecimiento,
      puntoEmision: datos.puntoEmision,
      secuencial: datos.secuencial,
      claveAcceso: clave as string,
      fechaEmision: emision,
      fechaVencimiento: factura.fechaVencimiento,
      clienteTipoId: factura.clienteTipoId,
      clienteIdentificacion: factura.clienteIdentificacion,
      clienteNombre: factura.clienteNombre,
      clienteDireccion: factura.clienteDireccion ?? '',
      clienteEmail: factura.clienteEmail ?? '',
      clienteTelefono: factura.clienteTelefono ?? '',
      observaciones: factura.observaciones ?? '',
      descuentoTipo: factura.descuentoTipo,
      descuentoValor: factura.descuentoValor,
      total: factura.total,
      lineas: factura.lineas.map((l) => ({ codigo: l.codigo ?? '', descripcion: l.descripcion, cantidad: l.cantidad, precioUnitario: l.precioUnitario, ivaPct: l.ivaPct })),
    });

    let firmado = false;
    if (firmar) {
      let cert: Awaited<ReturnType<SriService['certificado']>>;
      try {
        cert = await this.certificado(companyId, cfg.id);
      } catch (err) {
        this.logger.error(`Certificado del SRI ilegible (emisor ${cfg.id}): ${(err as Error).message}`);
        throw new BadRequestException((err as Error).message);
      }
      if (!cert) {
        throw new BadRequestException(`Todavía no hay certificado de firma de ${cfg.nombre}. Sube su certificado .p12 en Configuración → Empresas.`);
      }
      try {
        xml = firmarXml(xml, cert.p12, cert.clave);
        firmado = true;
      } catch (err) {
        this.logger.error(`No se pudo firmar la factura ${facturaId}: ${(err as Error).message}`);
        throw new BadRequestException('No se pudo firmar el comprobante. Revisa el certificado de firma (contraseña y vigencia).');
      }
    }
    return { claveAcceso: clave as string, xml, firmado, ambiente };
  }

  // ───────────── Envío al SRI (solo pruebas) ─────────────

  /** Cliente HTTP del SOAP; se puede sustituir en las pruebas para no llamar al SRI. */
  http?: HttpSri;
  /** Pausa entre reintentos de la autorización; también sustituible en las pruebas. */
  esperaReintentoMs = 2500;
  private readonly enCurso = new Set<string>();

  private async evento(companyId: number, facturaId: number, etapa: string, estado: string, detalle: string) {
    try {
      await this.prisma.$executeRaw`
        INSERT INTO "ContabSriEvento" ("companyId", "facturaId", "etapa", "estado", "detalle")
        VALUES (${companyId}, ${facturaId}, ${etapa}, ${estado}, ${detalle.slice(0, 8000)})`;
    } catch (err) {
      this.logger.warn(`No se pudo guardar el evento del SRI de la factura ${facturaId}: ${(err as Error).message}`);
    }
    this.logger.log(`SRI pruebas · factura ${facturaId} · ${etapa} · ${estado}${detalle ? ` · ${detalle.replace(/\s+/g, ' ').slice(0, 400)}` : ''}`);
  }

  /** Estado del comprobante de una factura ante el SRI (lo que ve la pantalla). */
  async estadoFactura(companyId: number, facturaId: number) {
    const [f] = await this.prisma.$queryRaw<{
      estado: string; sriEstado: string | null; sriMensaje: string | null; sriNumeroAutorizacion: string | null;
      sriFechaAutorizacion: Date | null; sriEnviadoEl: Date | null; sriIntentos: number; claveAcceso: string | null; tieneXml: boolean;
    }[]>`
      SELECT "estado", "sriEstado", "sriMensaje", "sriNumeroAutorizacion", "sriFechaAutorizacion", "sriEnviadoEl", "sriIntentos", "claveAcceso",
        ("sriXmlAutorizado" IS NOT NULL) AS "tieneXml"
      FROM "ContabFactura" WHERE "id" = ${facturaId} AND "companyId" = ${companyId}`;
    if (!f) throw new NotFoundException('Factura no encontrada.');
    const cert = await this.estadoCertificado(companyId, (await this.emisorDeFactura(companyId, facturaId)).id);
    const estado = (f.sriEstado ?? null) as EstadoSri | null;
    return {
      emitida: f.estado === 'EMITIDA',
      certificadoCargado: cert.configurado && !cert.info?.vencido,
      certificadoMensaje: cert.configurado ? (cert.info?.vencido ? 'El certificado está vencido o aún no vigente.' : '') : (cert.error ?? 'Sube el certificado .p12 para probar'),
      estado,
      estadoTexto: estado ? ESTADO_SRI_TEXTO[estado] : 'Sin enviar al SRI',
      mensaje: f.sriMensaje ?? '',
      numeroAutorizacion: f.sriNumeroAutorizacion,
      fechaAutorizacion: f.sriFechaAutorizacion ? f.sriFechaAutorizacion.toISOString() : null,
      enviadoEl: f.sriEnviadoEl ? f.sriEnviadoEl.toISOString() : null,
      intentos: f.sriIntentos,
      claveAcceso: f.claveAcceso,
      tieneXmlAutorizado: f.tieneXml,
    };
  }

  private async guardarEstado(
    companyId: number, facturaId: number,
    d: { estado: EstadoSri; mensaje: string; numero?: string | null; fecha?: Date | null; xml?: string | null; conteoEnvio?: boolean },
  ) {
    await this.prisma.$executeRaw`
      UPDATE "ContabFactura" SET "sriEstado" = ${d.estado}, "sriMensaje" = ${d.mensaje},
        "sriNumeroAutorizacion" = ${d.numero ?? null}, "sriFechaAutorizacion" = ${d.fecha ?? null}, "sriXmlAutorizado" = ${d.xml ?? null},
        "sriEnviadoEl" = CASE WHEN ${!!d.conteoEnvio} THEN now() ELSE "sriEnviadoEl" END,
        "sriIntentos" = "sriIntentos" + ${d.conteoEnvio ? 1 : 0}
      WHERE "id" = ${facturaId} AND "companyId" = ${companyId}`;
  }

  /** Arma el XML de la autorización tal como lo entrega el SRI (envoltura «autorizacion» con el comprobante firmado dentro). */
  private xmlAutorizado(a: { estado: string; numeroAutorizacion: string; fechaAutorizacion: string; comprobante: string }, firmado: string) {
    const comprobante = a.comprobante || `<?xml version="1.0" encoding="UTF-8"?>${firmado}`;
    return `<?xml version="1.0" encoding="UTF-8"?><autorizacion><estado>${a.estado}</estado><numeroAutorizacion>${a.numeroAutorizacion}</numeroAutorizacion>` +
      `<fechaAutorizacion>${a.fechaAutorizacion}</fechaAutorizacion><ambiente>PRUEBAS</ambiente><comprobante><![CDATA[${comprobante}]]></comprobante></autorizacion>`;
  }

  /**
   * Envía la factura al ambiente de PRUEBAS del SRI: firma, Recepción y, si la recibió, Autorización (con reintentos si el SRI contesta
   * «en procesamiento»). Si ya fue recibida o quedó en proceso solo consulta la autorización; si ya está autorizada no hace nada.
   * El resultado queda en la factura; el detalle técnico, en el log y en `ContabSriEvento`.
   */
  async enviarFactura(companyId: number, facturaId: number) {
    const cfg = await this.emisorDeFactura(companyId, facturaId);
    if (cfg.ambiente !== 1) throw new BadRequestException('Solo se puede enviar al ambiente de pruebas del SRI.');
    const actual = await this.estadoFactura(companyId, facturaId);
    if (!actual.emitida) throw new BadRequestException('Solo se envía al SRI una factura emitida.');
    if (!actual.certificadoCargado) throw new BadRequestException(actual.certificadoMensaje || 'Sube el certificado .p12 para probar.');
    if (actual.estado === 'AUTORIZADO') return actual;
    if (actual.estado === 'RECIBIDA' || actual.estado === 'EN_PROCESO') return this.consultarFactura(companyId, facturaId);

    // Un solo envío a la vez por factura (doble clic).
    const llave = `${companyId}:${facturaId}`;
    if (this.enCurso.has(llave)) throw new BadRequestException('Esta factura se está enviando. Espera unos segundos y actualiza el estado.');
    this.enCurso.add(llave);
    try {
      return await this.enviarConTurno(companyId, facturaId, actual.estado);
    } finally {
      this.enCurso.delete(llave);
    }
  }

  private async enviarConTurno(companyId: number, facturaId: number, estadoPrevio: EstadoSri | null) {
    // Con «No autorizada» la clave ya quedó usada en el SRI: se envía con una clave nueva (mismo número de factura).
    const nuevaClave = estadoPrevio === 'NO_AUTORIZADO';
    const { claveAcceso, xml } = await this.xmlDeFactura(companyId, facturaId, true, { nuevaClave });

    let recepcion;
    try {
      recepcion = await validarComprobante(xml, this.http);
    } catch (err) {
      if (err instanceof SriComunicacionError) {
        await this.evento(companyId, facturaId, 'RECEPCION', 'ERROR_COMUNICACION', err.detalle);
        throw new BadRequestException(err.message);
      }
      throw err;
    }
    const detalleRecepcion = detalleTecnico(recepcion.mensajes);
    await this.evento(companyId, facturaId, 'RECEPCION', recepcion.estado, detalleRecepcion);

    if (recepcion.estado !== 'RECIBIDA') {
      // 43 = el SRI ya tiene esa clave (se envió antes y no llegó a guardarse la respuesta): se consulta su autorización.
      if (recepcion.mensajes.some((m) => m.identificador === '43')) return this.consultarFactura(companyId, facturaId);
      const mensaje = traducirMensajes(recepcion.mensajes) || 'El SRI devolvió el comprobante sin indicar el motivo.';
      await this.guardarEstado(companyId, facturaId, { estado: 'DEVUELTA', mensaje, conteoEnvio: true });
      return this.estadoFactura(companyId, facturaId);
    }
    await this.guardarEstado(companyId, facturaId, { estado: 'RECIBIDA', mensaje: 'El SRI recibió el comprobante; falta su autorización.', conteoEnvio: true });
    return this.consultarFactura(companyId, facturaId, xml, claveAcceso);
  }

  /** Consulta (con reintentos) la autorización de una factura ya enviada y guarda el resultado. */
  async consultarFactura(companyId: number, facturaId: number, firmado?: string, clave?: string) {
    const actual = await this.estadoFactura(companyId, facturaId);
    if (!actual.emitida) throw new BadRequestException('Solo se consulta una factura emitida.');
    if (!actual.estado || actual.estado === 'DEVUELTA') throw new BadRequestException('Esta factura todavía no se ha enviado al SRI.');
    const claveAcceso = clave ?? actual.claveAcceso;
    if (!claveAcceso) throw new BadRequestException('La factura no tiene clave de acceso.');
    let r;
    try {
      r = await consultarAutorizacion(claveAcceso, { http: this.http, esperaMs: this.esperaReintentoMs });
    } catch (err) {
      if (err instanceof SriComunicacionError) {
        await this.evento(companyId, facturaId, 'AUTORIZACION', 'ERROR_COMUNICACION', err.detalle);
        throw new BadRequestException(err.message);
      }
      throw err;
    }
    await this.evento(companyId, facturaId, 'AUTORIZACION', r.estado, r.detalle);
    if (r.estado === 'AUTORIZADO' && r.autorizacion) {
      const a = r.autorizacion;
      const fecha = a.fechaAutorizacion && !Number.isNaN(Date.parse(a.fechaAutorizacion)) ? new Date(a.fechaAutorizacion) : new Date();
      await this.guardarEstado(companyId, facturaId, {
        estado: 'AUTORIZADO', mensaje: r.mensaje, numero: a.numeroAutorizacion || claveAcceso, fecha, xml: this.xmlAutorizado(a, firmado ?? ''),
      });
    } else {
      await this.guardarEstado(companyId, facturaId, { estado: r.estado === 'EN_PROCESO' ? 'RECIBIDA' : r.estado, mensaje: r.mensaje });
    }
    return this.estadoFactura(companyId, facturaId);
  }

  /** XML autorizado por el SRI (el que se guardó al autorizarse). */
  async xmlAutorizadoDeFactura(companyId: number, facturaId: number) {
    const [f] = await this.prisma.$queryRaw<{ xml: string | null; clave: string | null }[]>`
      SELECT "sriXmlAutorizado" AS "xml", "claveAcceso" AS "clave" FROM "ContabFactura" WHERE "id" = ${facturaId} AND "companyId" = ${companyId}`;
    if (!f) throw new NotFoundException('Factura no encontrada.');
    if (!f.xml) throw new BadRequestException('Esta factura todavía no está autorizada por el SRI.');
    return { xml: f.xml, clave: f.clave ?? String(facturaId) };
  }
}
