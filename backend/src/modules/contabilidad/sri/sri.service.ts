import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { PrismaService } from '../../../prisma/prisma.service';
import { FacturacionService, texto } from '../facturacion.service';
import { claveAccesoValida, generarClaveAcceso } from './sri-clave-acceso.util';
import { infoCertificado, firmarXml, type InfoCertificado } from './sri-firma.util';
import { construirXmlFactura, type EmisorSri } from './sri-xml.util';

export const SRI_DDL: string[] = [
  `CREATE TABLE IF NOT EXISTS "ContabSriConfig" (
    "companyId" INTEGER NOT NULL,
    "ambiente" INTEGER NOT NULL DEFAULT 1,
    "razonSocial" TEXT NOT NULL DEFAULT '',
    "nombreComercial" TEXT NOT NULL DEFAULT '',
    "ruc" TEXT NOT NULL DEFAULT '',
    "dirMatriz" TEXT NOT NULL DEFAULT '',
    "dirEstablecimiento" TEXT NOT NULL DEFAULT '',
    "obligadoContabilidad" BOOLEAN NOT NULL DEFAULT false,
    "contribuyenteEspecial" TEXT NOT NULL DEFAULT '',
    "contribuyenteRimpe" TEXT NOT NULL DEFAULT '',
    "agenteRetencion" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ContabSriConfig_pkey" PRIMARY KEY ("companyId")
  )`,
  `DO $$ BEGIN
    ALTER TABLE "ContabSriConfig" ADD CONSTRAINT "ContabSriConfig_companyId_fkey"
      FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
  END $$`,
];

export interface SriConfigDto {
  razonSocial?: string;
  nombreComercial?: string;
  ruc?: string;
  dirMatriz?: string;
  dirEstablecimiento?: string;
  obligadoContabilidad?: boolean;
  contribuyenteEspecial?: string;
  contribuyenteRimpe?: string;
  agenteRetencion?: string;
  ambiente?: number;
}

type Fila = Omit<EmisorSri, 'ambiente'> & { ambiente: number };

const VACIA: Fila = {
  ambiente: 1, razonSocial: '', nombreComercial: '', ruc: '', dirMatriz: '', dirEstablecimiento: '',
  obligadoContabilidad: false, contribuyenteEspecial: '', contribuyenteRimpe: '', agenteRetencion: '',
};

/**
 * Facturación electrónica con el SRI, Fase 4 (2026-12-01): datos del emisor, clave de acceso, XML de la factura y firma.
 * Por ahora SOLO el ambiente de pruebas; el envío al SRI se conecta cuando haya certificado. El certificado .p12 no se guarda
 * en la base: se lee de `SRI_P12_PATH` (por defecto `backend/secrets/firma.p12`) o de `SRI_P12_BASE64` (secreto de producción),
 * con la clave en `SRI_P12_PASSWORD`.
 */
@Injectable()
export class SriService implements OnModuleInit {
  private readonly logger = new Logger(SriService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly facturas: FacturacionService,
  ) {}

  async onModuleInit() {
    try {
      for (const ddl of SRI_DDL) await this.prisma.$executeRawUnsafe(ddl);
    } catch (err) {
      this.logger.warn(`No se pudieron asegurar las tablas del SRI: ${(err as Error).message}`);
    }
  }

  // ───────────── Certificado ─────────────

  /** El .p12 y su clave, o null si no están configurados. Nunca sale de este servicio. */
  private certificado(): { p12: Buffer; clave: string } | null {
    const clave = process.env.SRI_P12_PASSWORD ?? '';
    const base64 = process.env.SRI_P12_BASE64;
    if (base64) return clave ? { p12: Buffer.from(base64, 'base64'), clave } : null;
    const ruta = process.env.SRI_P12_PATH || join(process.cwd(), 'secrets', 'firma.p12');
    if (!existsSync(ruta) || !clave) return null;
    return { p12: readFileSync(ruta), clave };
  }

  estadoCertificado(): { configurado: boolean; error?: string; info?: InfoCertificado } {
    const c = this.certificado();
    if (!c) return { configurado: false };
    try {
      return { configurado: true, info: infoCertificado(c.p12, c.clave) };
    } catch (err) {
      return { configurado: false, error: (err as Error).message };
    }
  }

  // ───────────── Datos del emisor ─────────────

  private async fila(companyId: number): Promise<Fila> {
    const [f] = await this.prisma.$queryRaw<Fila[]>`
      SELECT "ambiente", "razonSocial", "nombreComercial", "ruc", "dirMatriz", "dirEstablecimiento",
        "obligadoContabilidad", "contribuyenteEspecial", "contribuyenteRimpe", "agenteRetencion"
      FROM "ContabSriConfig" WHERE "companyId" = ${companyId}`;
    return f ?? VACIA;
  }

  /** Lo que falta para poder armar un comprobante (vacío si está completo). */
  private faltantes(c: Fila): string[] {
    const falta: string[] = [];
    if (!c.razonSocial) falta.push('razón social');
    if (!/^\d{13}$/.test(c.ruc)) falta.push('RUC');
    if (!c.dirMatriz) falta.push('dirección de la matriz');
    return falta;
  }

  async getConfig(companyId: number) {
    const c = await this.fila(companyId);
    return { ...c, completa: this.faltantes(c).length === 0, faltan: this.faltantes(c), certificado: this.estadoCertificado() };
  }

  async setConfig(companyId: number, dto: SriConfigDto) {
    const actual = await this.fila(companyId);
    const ruc = texto(dto?.ruc ?? actual.ruc, 13).replace(/\D/g, '');
    if (ruc && !/^\d{13}$/.test(ruc)) throw new BadRequestException('El RUC tiene 13 dígitos.');
    if (ruc && !ruc.endsWith('001')) throw new BadRequestException('El RUC de una empresa termina en 001.');
    const ambiente = dto?.ambiente === undefined ? actual.ambiente : Number(dto.ambiente);
    if (ambiente !== 1) {
      throw new BadRequestException('Por ahora solo está habilitado el ambiente de pruebas. La emisión real se activa más adelante.');
    }
    const especial = texto(dto?.contribuyenteEspecial ?? actual.contribuyenteEspecial, 13);
    if (especial && !/^\d{3,13}$/.test(especial)) throw new BadRequestException('El número de contribuyente especial solo lleva dígitos.');
    const agente = texto(dto?.agenteRetencion ?? actual.agenteRetencion, 8);
    if (agente && !/^\d{1,8}$/.test(agente)) throw new BadRequestException('La resolución de agente de retención solo lleva dígitos.');
    const razonSocial = texto(dto?.razonSocial ?? actual.razonSocial, 300);
    const nombreComercial = texto(dto?.nombreComercial ?? actual.nombreComercial, 300);
    const dirMatriz = texto(dto?.dirMatriz ?? actual.dirMatriz, 300);
    const dirEstablecimiento = texto(dto?.dirEstablecimiento ?? actual.dirEstablecimiento, 300);
    const obligado = dto?.obligadoContabilidad === undefined ? actual.obligadoContabilidad : !!dto.obligadoContabilidad;
    const rimpe = texto(dto?.contribuyenteRimpe ?? actual.contribuyenteRimpe, 60);
    await this.prisma.$executeRaw`
      INSERT INTO "ContabSriConfig" ("companyId", "ambiente", "razonSocial", "nombreComercial", "ruc", "dirMatriz", "dirEstablecimiento",
        "obligadoContabilidad", "contribuyenteEspecial", "contribuyenteRimpe", "agenteRetencion", "updatedAt")
      VALUES (${companyId}, ${ambiente}, ${razonSocial}, ${nombreComercial}, ${ruc}, ${dirMatriz}, ${dirEstablecimiento},
        ${obligado}, ${especial}, ${rimpe}, ${agente}, now())
      ON CONFLICT ("companyId") DO UPDATE SET "ambiente" = EXCLUDED."ambiente", "razonSocial" = EXCLUDED."razonSocial",
        "nombreComercial" = EXCLUDED."nombreComercial", "ruc" = EXCLUDED."ruc", "dirMatriz" = EXCLUDED."dirMatriz",
        "dirEstablecimiento" = EXCLUDED."dirEstablecimiento", "obligadoContabilidad" = EXCLUDED."obligadoContabilidad",
        "contribuyenteEspecial" = EXCLUDED."contribuyenteEspecial", "contribuyenteRimpe" = EXCLUDED."contribuyenteRimpe",
        "agenteRetencion" = EXCLUDED."agenteRetencion", "updatedAt" = now()`;
    return this.getConfig(companyId);
  }

  // ───────────── XML de una factura ─────────────

  /**
   * Arma el XML de una factura EMITIDA (con su clave de acceso, que queda fija) y, si se pide, lo firma.
   * La clave se rehace solo si cambió el RUC o el ambiente del emisor desde que se generó (y mientras no se haya enviado).
   */
  async xmlDeFactura(companyId: number, facturaId: number, firmar: boolean) {
    const cfg = await this.fila(companyId);
    const falta = this.faltantes(cfg);
    if (falta.length) {
      throw new BadRequestException(`Completa los datos del emisor en Configuración → Facturación electrónica (falta: ${falta.join(', ')}).`);
    }
    const factura = await this.facturas.detalle(companyId, facturaId);
    if (factura.estado !== 'EMITIDA') throw new BadRequestException('Solo se genera el XML de una factura emitida.');
    const [datos] = await this.prisma.$queryRaw<{ secuencial: number; establecimiento: string; puntoEmision: string }[]>`
      SELECT "secuencial", "establecimiento", "puntoEmision" FROM "ContabFactura" WHERE "id" = ${facturaId} AND "companyId" = ${companyId}`;
    if (!datos) throw new NotFoundException('Factura no encontrada.');
    const emision = factura.fechaEmision;
    if (!emision) throw new BadRequestException('La factura no tiene fecha de emisión.');

    let clave = factura.claveAcceso;
    const ambiente = cfg.ambiente === 2 ? 2 : 1;
    const vigente = !!clave && claveAccesoValida(clave) && clave.slice(10, 23) === cfg.ruc && clave[23] === String(ambiente)
      && clave.slice(0, 8) === emision.split('-').reverse().join('');
    if (!vigente) {
      clave = generarClaveAcceso({
        fechaEmision: emision, ruc: cfg.ruc, ambiente, establecimiento: datos.establecimiento, puntoEmision: datos.puntoEmision,
        secuencial: datos.secuencial,
        // Se conserva el código numérico de la clave anterior para que la clave no cambie sin motivo.
        codigoNumerico: clave && /^\d{49}$/.test(clave) ? clave.slice(39, 47) : undefined,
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
      const cert = this.certificado();
      if (!cert) {
        throw new BadRequestException('Todavía no hay certificado de firma configurado en el servidor. Pide a Sistemas que lo cargue.');
      }
      try {
        xml = firmarXml(xml, cert.p12, cert.clave);
        firmado = true;
      } catch (err) {
        this.logger.error(`No se pudo firmar la factura ${facturaId}: ${(err as Error).message}`);
        throw new BadRequestException('No se pudo firmar el comprobante. Revisa el certificado de firma.');
      }
    }
    return { claveAcceso: clave as string, xml, firmado, ambiente };
  }
}
