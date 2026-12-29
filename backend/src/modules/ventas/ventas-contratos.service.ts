import {
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { DriveService } from '../personal/services/drive.service';
import * as path from 'path';
import * as fs from 'fs';
import * as os from 'os';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { randomBytes, createHmac, timingSafeEqual } from 'crypto';
import JSZip from 'jszip';
import axios from 'axios';

const VENTAS_DRIVE_FOLDER_TYPE = 'VENTAS_CONTRATOS';
const SIGNWELL_API_BASE = 'https://www.signwell.com/api/v1';

const execFileAsync = promisify(execFile);

// Mensajes que ve la gente de ventas (la firma electrónica aún no está conectada).
export const SIGNWELL_NO_CONECTADO =
  'La firma electrónica todavía no está conectada: falta registrar la clave de SignWell. Mientras tanto puedes subir el PDF ya firmado del documento.';
export const DOCUMENTO_SIN_PLANTILLA =
  'Este documento se subió ya hecho (no sale de una plantilla), así que no se genera ni se envía a firma desde el sistema.';

import {
  CONTRACTS_DIR,
  loadTemplateDocx,
  saveContractPdf,
  loadContractPdf,
  deleteContractPdf,
} from './ventas-files.util';
import { normalizarTipoDocumento } from './ventas-documento-tipos.const';
import { correosPruebaPermitidos } from '../custodias/custodias-documentos.util';
import { NotificationsService } from '../notifications/notifications.service';
import { GmailMailService, esErrorSinRemitente } from '../mail/gmail-mail.service';
import {
  camposDelCliente,
  correoEnlaceCliente,
  datosVisiblesParaElCliente,
  nombreDocumentoParaCliente,
  propositoParaCliente,
} from './ventas-cliente-completa.util';
import { formatearFechaLarga, valorParaDocumento, type ValorPlantilla } from './documento-formato.util';
import {
  CAMPO_SUCURSAL,
  numeroConPrefijo,
  sucursalesDeColumna,
} from './ventas-sucursales.util';
import {
  claveDeMarcador,
  encontrarBloquesFirmaCliente,
  FIRMA_ALTO_PX,
  FIRMA_ANCHO_PX,
  insertarFirmasCliente,
  unirMarcadoresPartidos,
} from './ventas-marcadores.util';
import { urlFrontend } from '../../common/utils/frontend-url.util';

/** Reemplaza las variables del asunto/cuerpo de la plantilla, igual que la vista previa de la ficha. */
function renderEmailText(
  text: string,
  contract: { id: number; contractNumber?: string | null; clientName: string },
): string {
  // Con número visible (MG-00006) se usa ese, sin el «#» de la plantilla; sin número, el id interno como antes.
  const numero = contract.contractNumber;
  return text
    .replace(/#?\{\{contractId\}\}/g, (m) => (numero ? numero : m.startsWith('#') ? `#${contract.id}` : String(contract.id)))
    .replace(/\{\{clientName\}\}/g, contract.clientName);
}

/** Asunto por defecto del correo de firma cuando la plantilla no define uno. */
export function asuntoPorDefectoFirma(empresa: string, numero: string): string {
  return empresa ? `${empresa} — Contrato ${numero} listo para firmar` : `Contrato ${numero} listo para firmar`;
}

/** Mensaje por defecto (español, breve y cordial) cuando la plantilla no define cuerpo. */
export function mensajePorDefectoFirma(empresa: string, numero: string, cliente: string): string {
  const quien = empresa || 'Nuestro equipo';
  return `Estimado/a ${cliente}:\n\n${quien} le envía el contrato ${numero} para su firma electrónica. Puede revisarlo y firmarlo desde cualquier dispositivo en pocos minutos.\n\nGracias por su confianza.`;
}

/** Días de vigencia del enlace de firma: 30 por defecto; SIGNWELL_EXPIRES_IN_DAYS lo cambia (1 a 180). */
export function diasVigenciaFirma(): number {
  const n = Number(process.env.SIGNWELL_EXPIRES_IN_DAYS);
  return Number.isInteger(n) && n >= 1 && n <= 180 ? n : 30;
}

export interface SendContractOverrides {
  email?: string;
  subject?: string;
  message?: string;
}

/**
 * Dónde está LibreOffice. Orden: `LIBREOFFICE_PATH`; en Windows, las carpetas de instalación habituales
 * (el instalador no lo agrega al PATH, por eso `soffice` a secas no se encontraba); si no, `soffice` del PATH
 * (en Linux/Docker es donde queda).
 */
export function resolverLibreOffice(): string {
  const configurado = process.env.LIBREOFFICE_PATH?.trim();
  if (configurado) return configurado;
  if (process.platform === 'win32') {
    const bases = [process.env['ProgramFiles'], process.env['ProgramFiles(x86)'], 'C:\\Program Files', 'C:\\Program Files (x86)'];
    for (const base of bases) {
      if (!base) continue;
      for (const exe of ['soffice.com', 'soffice.exe']) {
        const candidato = path.join(base, 'LibreOffice', 'program', exe);
        if (fs.existsSync(candidato)) return candidato;
      }
    }
  }
  return 'soffice';
}

/** Fuera de producción (y de las pruebas automáticas) la firma corre en modo de prueba y solo envía a cuentas permitidas. */
export function entornoDePruebasFirma(): boolean {
  const env = process.env.NODE_ENV;
  return env !== 'production' && env !== 'test';
}

@Injectable()
export class VentasContratosService {
  private readonly logger = new Logger(VentasContratosService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly driveService: DriveService,
    private readonly notifications: NotificationsService,
    private readonly mail: GmailMailService,
  ) {
    if (!fs.existsSync(CONTRACTS_DIR))
      fs.mkdirSync(CONTRACTS_DIR, { recursive: true });
  }

  private getSignWellKey(): string {
    return process.env.SIGNWELL_API_KEY || '';
  }

  async listContracts(
    companyId: number | null,
    filters?: { status?: string; templateId?: number; sinCliente?: boolean },
  ) {
    await this.recuperarGeneracionesAtascadas(companyId);
    const where: any = {};
    if (companyId) where.companyId = companyId;
    if (filters?.status) where.status = filters.status;
    if (filters?.templateId) where.templateId = filters.templateId;
    if (filters?.sinCliente) where.salesClientId = null;

    return this.prisma.salesContract.findMany({
      where,
      include: {
        template: { select: { id: true, name: true } },
        salesClient: { select: { id: true, name: true } },
        // A qué contrato pertenece el documento (para el enlace desde Documentación).
        agreementLink: {
          select: {
            agreement: { select: { id: true, title: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getContract(id: number, companyId: number | null) {
    await this.recuperarGeneracionesAtascadas(companyId);
    const where: any = { id };
    if (companyId) where.companyId = companyId;
    const contract = await this.prisma.salesContract.findFirst({
      where,
      include: {
        template: {
          include: { fields: { orderBy: { order: 'asc' } } },
        },
        agreementLink: {
          select: {
            agreement: { select: { id: true, title: true } },
          },
        },
      },
    });
    if (!contract) throw new NotFoundException('Contrato no encontrado');
    return contract;
  }

  async createContract(companyId: number | null, createdBy: number, dto: any) {
    if (!companyId) throw new BadRequestException('Se requiere una empresa');
    const template = await this.prisma.salesTemplate.findFirst({
      where: { id: dto.templateId, companyId },
      include: { fields: true },
    });
    if (!template) throw new NotFoundException('Plantilla no encontrada');

    // Un documento siempre es de un cliente (separación Clientes / Contratos /
    // Documentación, 2026-10-07): antes el vínculo era opcional y quedaron
    // documentos huérfanos. Opcionalmente cuelga de un contrato del cliente.
    if (!dto.salesClientId) {
      throw new BadRequestException('Elige el cliente de este documento.');
    }
    await this.assertClienteDeLaEmpresa(dto.salesClientId, companyId);
    if (dto.agreementId) {
      await this.assertContratoDelCliente(
        dto.agreementId,
        dto.salesClientId,
        companyId,
      );
    }

    // If the template has any table field assigned to the client, generate
    // a link (token) so they can fill it in themselves before the contract
    // is finalized — SignWell's own signer form fields don't support a
    // "table with a variable number of rows", only fixed-position fields.
    const hasClientTableField = template.fields.some(
      (f) => f.fieldType === 'TABLE' && f.isClientField,
    );
    const clientFillToken = hasClientTableField
      ? randomBytes(24).toString('hex')
      : null;

    // Campos fieldValues nunca deben incluir un valor manual para la
    // variable de número de contrato — la asigna el sistema abajo.
    const numberField = template.fields.find(
      (f) => f.fieldType === 'CONTRACT_NUMBER',
    );
    const fieldValues: Record<string, any> = { ...(dto.fieldValues || {}) };
    if (numberField) delete fieldValues[numberField.variableName];
    // La sucursal solo se elige al crear y nunca llega de fuera como dato libre.
    delete fieldValues[CAMPO_SUCURSAL];

    // Plantillas con numeración por sucursal (Megamont: ML = Loja, MG = Guayaquil): hay que elegir una.
    // Las sucursales son de la plantilla (SalesTemplate.numberingBranches); sin ellas rige su prefijo único.
    let sucursalElegida: string | null = null;
    if (numberField) {
      const filasSuc = await this.prisma.$queryRaw<{ numberingBranches: unknown }[]>`SELECT "numberingBranches" FROM "SalesTemplate" WHERE id = ${dto.templateId}`;
      const sucursales = sucursalesDeColumna(filasSuc[0]?.numberingBranches);
      if (sucursales.length > 0) {
        const elegida = sucursales.find((s) => s.clave === String(dto.sucursalClave ?? ''));
        if (!elegida) throw new BadRequestException('Elige la sucursal del documento (por ejemplo Loja o Guayaquil): de ella sale el prefijo del número.');
        sucursalElegida = elegida.clave;
      }
    }

    const createData = {
      templateId: dto.templateId,
      clientName: dto.clientName,
      clientEmail: dto.clientEmail,
      clientPhone: dto.clientPhone || null,
      clientCompany: dto.clientCompany || null,
      clientRuc: dto.clientRuc || null,
      clientAddress: dto.clientAddress || null,
      annexA: dto.annexA || null,
      annexB: dto.annexB || null,
      annexC: dto.annexC || null,
      clientFillToken,
      // El documento hereda el tipo de su plantilla (Contrato, Garantía…).
      documentType: template.documentType ?? null,
      salesClientId: dto.salesClientId || null,
      companyId,
      createdBy,
    };

    if (!numberField) {
      const creado = await this.prisma.salesContract.create({
        data: { ...createData, fieldValues },
        include: { template: { select: { id: true, name: true } } },
      });
      await this.vincularAContrato(creado.id, dto.agreementId);
      return creado;
    }

    // La lectura+incremento del contador y la creación del contrato deben
    // ir en una sola transacción — si dos contratos se crean casi al mismo
    // tiempo para la misma plantilla, sin esto podrían recibir el mismo
    // número.
    const creado = await this.prisma.$transaction(async (tx) => {
      const fresh = await tx.salesTemplate.findUniqueOrThrow({
        where: { id: dto.templateId },
      });
      const digits = fresh.numberingDigits ?? 5;
      let code: string;
      if (sucursalElegida) {
        // La sucursal solo pone el prefijo (ML = Loja, MG = Guayaquil). El número sigue el contador de la plantilla
        // (Ventas → Plantillas → Numeración), el mismo que Leidy define en producción: una sola secuencia.
        const filas = await tx.$queryRaw<{ numberingBranches: unknown }[]>`SELECT "numberingBranches" FROM "SalesTemplate" WHERE id = ${dto.templateId}`;
        const suc = sucursalesDeColumna(filas[0]?.numberingBranches).find((s) => s.clave === sucursalElegida);
        if (!suc) throw new BadRequestException('La sucursal elegida ya no existe. Elige otra.');
        // Se bloquea la plantilla para que dos documentos creados a la vez no reciban el mismo número.
        const bloq = await tx.$queryRaw<{ numberingNext: number | null }[]>`SELECT "numberingNext" FROM "SalesTemplate" WHERE id = ${dto.templateId} FOR UPDATE`;
        let n = bloq[0]?.numberingNext ?? 1;
        // Si ese número ya existe con este prefijo, se salta al siguiente libre.
        for (let i = 0; i < 1000; i++) {
          const ocupado = await tx.salesContract.findFirst({
            where: { companyId, contractNumber: numeroConPrefijo(suc.prefijo, n, digits) },
            select: { id: true },
          });
          if (!ocupado) break;
          n++;
        }
        code = numeroConPrefijo(suc.prefijo, n, digits);
        await tx.salesTemplate.update({ where: { id: dto.templateId }, data: { numberingNext: n + 1 } });
        fieldValues[CAMPO_SUCURSAL] = suc.clave;
      } else {
        const next = fresh.numberingNext ?? 1;
        code = fresh.numberingPrefix
          ? `${fresh.numberingPrefix}-${String(next).padStart(digits, '0')}`
          : String(next).padStart(digits, '0');
        await tx.salesTemplate.update({
          where: { id: dto.templateId },
          data: { numberingNext: { increment: 1 } },
        });
      }

      return tx.salesContract.create({
        data: {
          ...createData,
          contractNumber: code,
          fieldValues: { ...fieldValues, [numberField.variableName]: code },
        },
        include: { template: { select: { id: true, name: true } } },
      });
    });
    await this.vincularAContrato(creado.id, dto.agreementId);
    return creado;
  }

  private async assertClienteDeLaEmpresa(clientId: number, companyId: number) {
    const cliente = await this.prisma.salesClient.findFirst({
      where: { id: clientId, companyId },
      select: { id: true },
    });
    if (!cliente) throw new NotFoundException('Cliente no encontrado');
  }

  private async assertContratoDelCliente(
    agreementId: number,
    clientId: number,
    companyId: number,
  ) {
    const contrato = await this.prisma.salesAgreement.findFirst({
      where: { id: agreementId, companyId, salesClientId: clientId },
      select: { id: true },
    });
    if (!contrato) {
      throw new BadRequestException(
        'Ese contrato no existe o es de otro cliente.',
      );
    }
  }

  // Cuelga el documento recién creado de un contrato comercial (tabla aparte,
  // ver SalesAgreementDocument en schema.prisma).
  private async vincularAContrato(contractId: number, agreementId?: number) {
    if (!agreementId) return;
    await this.prisma.salesAgreementDocument.create({
      data: { contractId, agreementId },
    });
  }

  async updateContract(id: number, companyId: number | null, dto: any) {
    const where: any = { id };
    if (companyId) where.companyId = companyId;
    const contract = await this.prisma.salesContract.findFirst({ where });
    if (!contract) throw new NotFoundException('Contrato no encontrado');

    const data: any = {};
    if (dto.clientName !== undefined) data.clientName = dto.clientName;
    if (dto.clientEmail !== undefined) data.clientEmail = dto.clientEmail;
    if (dto.clientPhone !== undefined) data.clientPhone = dto.clientPhone;
    if (dto.clientCompany !== undefined) data.clientCompany = dto.clientCompany;
    if (dto.clientRuc !== undefined) data.clientRuc = dto.clientRuc;
    if (dto.clientAddress !== undefined) data.clientAddress = dto.clientAddress;
    if (dto.fieldValues !== undefined) {
      // El formulario no conoce la sucursal elegida al crear: se conserva (y el número ya emitido no cambia).
      const previos = (contract.fieldValues as Record<string, any>) || {};
      const nuevos: Record<string, any> = { ...dto.fieldValues };
      delete nuevos[CAMPO_SUCURSAL];
      if (previos[CAMPO_SUCURSAL] !== undefined) nuevos[CAMPO_SUCURSAL] = previos[CAMPO_SUCURSAL];
      data.fieldValues = nuevos;
    }
    if (dto.annexA !== undefined) data.annexA = dto.annexA;
    if (dto.annexB !== undefined) data.annexB = dto.annexB;
    if (dto.annexC !== undefined) data.annexC = dto.annexC;
    if (dto.salesClientId !== undefined) {
      if (!dto.salesClientId) {
        throw new BadRequestException('Elige el cliente de este documento.');
      }
      await this.assertClienteDeLaEmpresa(dto.salesClientId, contract.companyId);
      data.salesClientId = dto.salesClientId;
    }

    return this.prisma.salesContract.update({
      where: { id },
      data,
      include: { template: { select: { id: true, name: true } } },
    });
  }

  // ==================== CLIENT DATA COLLECTION (public link) ====================

  /**
   * Public, token-scoped view of a contract's client-fillable table fields.
   * No auth guard — the unguessable token (24 random bytes) IS the access
   * control. Returns only what the client needs to see, never internal
   * data (ids, usuarios, valores, notas, CRM).
   *
   * Además de las tablas devuelve el contexto que necesita la persona para
   * entender qué le piden: quién envía, qué documento es, los servicios, la
   * vigencia y qué va a completar (las tablas ahora y los campos de firma
   * después).
   */
  async getPublicContractForFill(token: string) {
    const contract = await this.prisma.salesContract.findFirst({
      where: { clientFillToken: token },
      include: {
        template: { include: { fields: true } },
        company: { select: { name: true, logoUrl: true } },
        agreementLink: {
          select: {
            agreement: {
              select: {
                startDate: true,
                endDate: true,
                services: { select: { service: { select: { name: true } } } },
              },
            },
          },
        },
      },
    });
    if (!contract) throw new NotFoundException('Link no válido o expirado');

    const templateFields = (contract.template?.fields ?? []) as any[];
    const clientTableFields = templateFields.filter(
      (f) => f.fieldType === 'TABLE' && f.isClientField,
    );
    const fieldValues = (contract.fieldValues as Record<string, any>) || {};

    const campos = camposDelCliente(templateFields, fieldValues);
    const acuerdo = contract.agreementLink?.agreement;
    const { servicios, vigencia } = datosVisiblesParaElCliente({
      fields: templateFields,
      fieldValues,
      contrato: acuerdo
        ? {
            servicios: acuerdo.services.map((s) => s.service.name),
            inicio: acuerdo.startDate,
            fin: acuerdo.endDate,
          }
        : null,
    });
    const empresa = contract.company?.name ?? '';

    return {
      clientName: contract.clientName,
      alreadySubmitted: !!contract.clientFilledAt,
      empresa: { nombre: empresa, logoUrl: contract.company?.logoUrl ?? null },
      documento: {
        nombre: nombreDocumentoParaCliente({
          documentType: contract.documentType,
          documentTypeOther: contract.documentTypeOther,
          templateName: contract.template?.name,
        }),
        plantilla: contract.template?.name ?? null,
        numero: contract.contractNumber ?? null,
      },
      servicios,
      vigencia,
      proposito: propositoParaCliente(campos, empresa || 'La empresa'),
      porCompletar: campos.filter((c) => c.donde === 'ENLACE').map((c) => c.label),
      alFirmar: campos.filter((c) => c.donde === 'FIRMA').map((c) => c.label),
      fields: clientTableFields.map((f) => ({
        variableName: f.variableName,
        label: f.label,
        tableConfig: f.tableConfig,
        value: fieldValues[f.variableName] || [],
      })),
    };
  }

  /**
   * Saves what the client submitted and answers right away. Only accepts values
   * for variable names that are actually configured as client-fillable TABLE
   * fields on this contract's template — the client can't inject arbitrary keys
   * into fieldValues.
   *
   * La respuesta NO espera al PDF ni a SignWell: LibreOffice puede tardar o
   * fallar y el cliente vería un error aunque sus datos ya estén guardados.
   * Solo se guardan los datos (estado «DATA_RECEIVED»: datos recibidos, falta
   * generar) y se avisa al vendedor. El PDF y el envío a firma son el segundo paso
   * (`procesarPublico`), que la página pública llama a continuación.
   * Si el cliente vuelve a abrir el enlace o reenvía, recibe un «ya recibimos tu
   * información» amable, no un error.
   */
  async submitPublicFill(
    token: string,
    values: Record<string, any>,
  ): Promise<{ success: true; alreadySubmitted?: boolean }> {
    const contract = await this.prisma.salesContract.findFirst({
      where: { clientFillToken: token },
      include: { template: { include: { fields: true } } },
    });
    if (!contract) throw new NotFoundException('Link no válido o expirado');
    if (contract.clientFilledAt) {
      return { success: true, alreadySubmitted: true };
    }

    const clientTableFieldNames = new Set(
      (contract.template?.fields ?? [])
        .filter((f) => f.fieldType === 'TABLE' && f.isClientField)
        .map((f) => f.variableName),
    );

    const currentValues = (contract.fieldValues as Record<string, any>) || {};
    const merged = { ...currentValues };
    for (const [key, rows] of Object.entries(values || {})) {
      if (clientTableFieldNames.has(key) && Array.isArray(rows)) {
        merged[key] = rows;
      }
    }

    // Solo gana una petición si el cliente toca «Enviar» dos veces seguidas.
    const guardado = await this.prisma.salesContract.updateMany({
      where: { id: contract.id, clientFilledAt: null },
      data: {
        fieldValues: merged,
        clientFilledAt: new Date(),
        ...(['DRAFT', 'READY'].includes(contract.status) ? { status: 'DATA_RECEIVED' } : {}),
      },
    });
    if (guardado.count === 0) {
      return { success: true, alreadySubmitted: true };
    }

    if (clientTableFieldNames.size === 0) {
      // Shouldn't happen — this link only ever gets created when there's a
      // client table — but if it does, don't auto-send without a reason.
      return { success: true };
    }

    // Avisa de una vez: si el cliente cierra la página antes del segundo paso
    // (`procesarPublico`), el vendedor ya sabe que debe generar y enviar a mano.
    await this.avisarAlVendedor(
      contract,
      'El cliente completó su información',
      `${contract.clientName} completó el documento ${contract.contractNumber || `#${contract.id}`}. Debe salir a firma solo; si en la ficha no aparece como enviado, pulsa «Generar y enviar».`,
    );
    return { success: true };
  }

  /**
   * Segundo paso del envío del cliente (la página pública lo llama apenas
   * `submitPublicFill` responde bien): genera el PDF y lo manda a SignWell de forma
   * SÍNCRONA, dentro de esta petición (en Cloud Run el trabajo posterior a la
   * respuesta queda congelado). Idempotente: si ya se envió, o ya hay otra
   * petición trabajando, responde bien sin repetir. Si falla, el documento queda en
   * «Datos recibidos, falta generar», se avisa al vendedor y se responde
   * \`enviado: false\` (sin detalles técnicos para el cliente).
   */
  async procesarPublico(token: string): Promise<{ success: true; enviado: boolean }> {
    const existente = await this.prisma.salesContract.findFirst({
      where: { clientFillToken: token },
      select: { id: true, companyId: true },
    });
    if (!existente) throw new NotFoundException('Link no válido o expirado');
    await this.recuperarGeneracionesAtascadas(existente.companyId);

    const contract = await this.prisma.salesContract.findFirst({
      where: { id: existente.id },
      include: { template: { include: { fields: true } } },
    });
    if (!contract) throw new NotFoundException('Link no válido o expirado');
    if (!contract.clientFilledAt) {
      throw new BadRequestException('Primero envía tu información.');
    }
    // Ya salió a firma (o se firmó): nada que repetir.
    if (['SENT', 'SIGNED'].includes(contract.status) || contract.signwellDocumentId) {
      return { success: true, enviado: true };
    }
    if (!contract.template) return { success: true, enviado: false };

    // Solo una petición toma el trabajo; otra que llegue a la vez no lo repite.
    const tomado = await this.prisma.salesContract.updateMany({
      where: { id: contract.id, status: { in: ['DATA_RECEIVED', 'READY', 'DRAFT'] } },
      data: { status: 'GENERATING' },
    });
    if (tomado.count === 0) return { success: true, enviado: false };

    let etapa: 'generar' | 'enviar' = 'generar';
    try {
      const { pdfBuffer, pdfUrl } = await this.generatePdfInternal(contract);
      (contract as any).generatedPdfPath = pdfUrl;
      etapa = 'enviar';
      await this.sendToSignWellInternal(contract, pdfBuffer);
      return { success: true, enviado: true };
    } catch (err: any) {
      this.logger.warn(
        `El documento ${contract.id} quedó en «datos recibidos» tras completar el cliente (${etapa}): ${err?.message}`,
      );
      // Si falló el envío, el PDF quedó READY: vuelve a «datos recibidos» para que el vendedor use «Generar y enviar».
      await this.prisma.salesContract
        .updateMany({
          where: { id: contract.id, status: { in: ['READY', 'GENERATING'] } },
          data: { status: 'DATA_RECEIVED' },
        })
        .catch(() => undefined);
      await this.avisarAlVendedor(
        contract,
        'No se pudo enviar a firma el documento del cliente',
        `${contract.clientName} completó el documento ${contract.contractNumber || `#${contract.id}`}, pero no se pudo ${etapa === 'generar' ? 'generar el PDF' : 'enviar a firma'}. Ábrelo y pulsa «Generar y enviar».`,
      );
      return { success: true, enviado: false };
    }
  }

  /**
   * «Generar y enviar» desde la app: genera el PDF y lo manda a firma en un solo paso
   * (el camino de respaldo cuando el cliente completó su información pero el envío
   * automático no salió). Reutiliza las mismas validaciones de generar y enviar.
   */
  async generarYEnviar(id: number, companyId: number | null) {
    const where: any = { id };
    if (companyId) where.companyId = companyId;
    const actual = await this.prisma.salesContract.findFirst({ where, select: { status: true } });
    if (!actual) throw new NotFoundException('Contrato no encontrado');
    if (actual.status === 'SENT' || actual.status === 'SIGNED') {
      throw new BadRequestException('Este documento ya se envió a firma.');
    }
    await this.generatePdf(id, companyId);
    return this.sendContract(id, companyId);
  }

  /** Aviso en la campana de quien creó el documento. Nunca lanza. */
  private async avisarAlVendedor(
    contract: { id: number; companyId: number; createdBy: number },
    title: string,
    message: string,
  ): Promise<void> {
    try {
      await this.notifications.create({
        userId: contract.createdBy,
        companyId: contract.companyId,
        title,
        message,
        link: `/ventas/documentacion/${contract.id}`,
      });
    } catch (err: any) {
      this.logger.warn(`No se pudo avisar al vendedor del documento ${contract.id}: ${err?.message}`);
    }
  }

  /**
   * Si una generación quedó «Generando» por más de unos minutos (el proceso se
   * reinició a mitad), se devuelve a su estado de antes para que se pueda volver
   * a intentar. Nunca lanza.
   */
  private async recuperarGeneracionesAtascadas(companyId: number | null): Promise<void> {
    try {
      const limite = new Date(Date.now() - 5 * 60 * 1000);
      const base: any = { status: 'GENERATING', updatedAt: { lt: limite } };
      if (companyId) base.companyId = companyId;
      await this.prisma.salesContract.updateMany({
        where: { ...base, clientFilledAt: { not: null } },
        data: { status: 'DATA_RECEIVED' },
      });
      await this.prisma.salesContract.updateMany({
        where: { ...base, clientFilledAt: null },
        data: { status: 'DRAFT' },
      });
    } catch (err: any) {
      this.logger.warn(`No se pudieron revisar las generaciones atascadas: ${err?.message}`);
    }
  }

  /**
   * Manda por correo el enlace para que el cliente complete su información.
   * El destinatario se puede cambiar (por defecto, el del documento). Sale desde
   * la casilla que la empresa configuró; fuera de producción solo a las cuentas de
   * prueba permitidas.
   */
  async enviarEnlaceAlCliente(
    id: number,
    companyId: number | null,
    email?: string,
  ): Promise<{ success: true; enviadoA: string }> {
    const where: any = { id };
    if (companyId) where.companyId = companyId;
    const contract = await this.prisma.salesContract.findFirst({
      where,
      include: {
        template: { include: { fields: true } },
        company: { select: { name: true } },
      },
    });
    if (!contract) throw new NotFoundException('Contrato no encontrado');
    if (!contract.clientFillToken || !contract.template) {
      throw new BadRequestException('Este documento no tiene información que le toque completar al cliente.');
    }
    if (contract.clientFilledAt) {
      throw new BadRequestException('El cliente ya completó su información.');
    }

    const para = (email ?? '').trim() || contract.clientEmail;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(para)) {
      throw new BadRequestException('Escribe un correo válido para el cliente.');
    }

    const produccion = process.env.NODE_ENV === 'production';
    if (!produccion) {
      const permitidos = correosPruebaPermitidos(process.env.CORREO_PRUEBA_PERMITIDOS);
      if (!permitidos.includes(para.toLowerCase())) {
        throw new BadRequestException(
          `Este es un entorno de pruebas: solo se puede enviar a ${permitidos.join(', ')}. Cambia el correo y vuelve a intentar.`,
        );
      }
    }

    const base = urlFrontend();
    if (!base) {
      throw new BadRequestException('No se pudo armar el enlace del cliente. Avisa a Sistemas.');
    }

    const campos = camposDelCliente(
      contract.template.fields as any[],
      (contract.fieldValues as Record<string, any>) || {},
    );
    const { asunto, texto, html } = correoEnlaceCliente({
      empresa: contract.company?.name || 'La empresa',
      documento: nombreDocumentoParaCliente({
        documentType: contract.documentType,
        documentTypeOther: contract.documentTypeOther,
        templateName: contract.template.name,
      }),
      numero: contract.contractNumber,
      nombre: contract.clientName,
      enlace: `${base}/ventas/contratos/completar/${contract.clientFillToken}`,
      campos,
    });

    try {
      await this.mail.sendMail({
        to: para,
        subject: asunto,
        bodyText: texto,
        bodyHtml: html,
        // Casilla de Ventas (o la general de la empresa si Ventas no tiene la suya).
        companyId: contract.companyId,
        modulo: 'VENTAS',
      });
    } catch (err: any) {
      this.logger.error(`No se pudo enviar el enlace del documento ${id} a ${para}: ${err?.message}`);
      // Sin casilla de envío: se dice dónde configurarla («Ventas → Configuración»), no un error genérico.
      if (esErrorSinRemitente(err)) throw new BadRequestException(`${err.message} Mientras tanto, copia el enlace y envíalo tú.`);
      throw new BadRequestException(
        'No se pudo enviar el correo. Revisa el correo de envío de Ventas (Ventas → Configuración) o copia el enlace y envíalo tú.',
      );
    }
    return { success: true, enviadoA: para };
  }

  // ==================== PDF GENERATION ====================

  async generatePdf(contractId: number, companyId: number | null) {
    const where: any = { id: contractId };
    if (companyId) where.companyId = companyId;
    const contract = await this.prisma.salesContract.findFirst({
      where,
      include: { template: { include: { fields: true } } },
    });
    if (!contract) throw new NotFoundException('Contrato no encontrado');
    if (!contract.template) throw new BadRequestException(DOCUMENTO_SIN_PLANTILLA);

    // Campos que llena el vendedor (no el cliente, no tablas) marcados como
    // obligatorios en la plantilla — el frontend ya valida esto, pero un
    // llamado directo a la API no debería poder saltárselo.
    const fieldValues = (contract.fieldValues as Record<string, any>) || {};
    const missing = contract.template.fields.filter((f) => {
      if (!f.isRequired || f.isClientField || f.fieldType === 'TABLE' || f.fieldType === 'CONTRACT_NUMBER') {
        return false;
      }
      const v = fieldValues[f.variableName];
      if (Array.isArray(v)) return v.length === 0;
      return v === undefined || v === null || String(v).trim() === '';
    });
    if (missing.length > 0) {
      throw new BadRequestException(
        `Faltan campos requeridos: ${missing.map((f) => f.label).join(', ')}`,
      );
    }

    const { pdfUrl, driveWarning } = await this.generatePdfInternal(contract);
    return { success: true, pdfUrl, driveWarning };
  }

  /**
   * The actual PDF-generation work, shared by the `POST .../generate`
   * endpoint above and by the auto-send-on-client-submit path
   * (`submitPublicFill`) — both need the exact same merge+convert
   * pipeline, just triggered from different places.
   */
  private async generatePdfInternal(
    contract: any,
  ): Promise<{ pdfBuffer: Buffer; pdfUrl: string; driveWarning?: string }> {
    const contractId = contract.id;

    // Set status to GENERATING
    await this.prisma.salesContract.update({
      where: { id: contractId },
      data: { status: 'GENERATING' },
    });

    try {
      const template = contract.template;
      // 1. Read .docx (disco → copia permanente → enlace de Drive)
      const docxBuffer = await loadTemplateDocx(this.prisma, template);
      if (!docxBuffer) {
        throw new BadRequestException(
          'El documento fuente no está disponible. Vuelve a descargarlo de Drive o súbelo en la plantilla.',
        );
      }
      const zip = await JSZip.loadAsync(docxBuffer);

      // 2. Read the raw XML so variables can be substituted as text
      const docXml = await zip.file('word/document.xml')?.async('string');
      if (!docXml)
        throw new BadRequestException('No se pudo leer el documento');

      // Los nombres guardados pueden traer espacios de más (el detector antiguo unía con espacios un marcador
      // partido en dos trozos de Word): el documento y la sustitución usan siempre el nombre canónico.
      const fieldValuesCrudos = (contract.fieldValues as Record<string, any>) || {};
      const fieldValues: Record<string, any> = {};
      for (const [k, v] of Object.entries(fieldValuesCrudos)) fieldValues[claveDeMarcador(k)] = v;
      const camposPlantilla: any[] = template.fields.map((f: any) => ({
        ...f,
        variableName: claveDeMarcador(f.variableName),
      }));
      const tableFields = camposPlantilla.filter((f: any) => f.fieldType === 'TABLE');
      const tableFieldNames = new Set(tableFields.map((f: any) => f.variableName));
      const clavesPlantilla = camposPlantilla.map((f: any) => f.variableName);
      const firmaAutomatica = !camposPlantilla.some((f: any) => f.isClientField && f.fieldType === 'SIGNATURE');

      // Client fields (not TABLE) that become SignWell "text tags" embedded
      // directly in the document — the client fills/signs these inside the
      // SignWell session itself (checkbox, signature, initials, a plain
      // text/date field), instead of a value stored in fieldValues. See
      // ventas-contratos.md sección 8 for why (SignWell, like BoldSign,
      // requires page/coordinate data for positioned form fields, which
      // this app never captured — text tags sidestep that entirely).
      const fieldHasValue = (v: unknown) => {
        if (Array.isArray(v)) return v.length > 0;
        return v !== undefined && v !== null && String(v).trim() !== '';
      };
      // Client fields become SignWell tags only when they still have no
      // value — if the vendedor mapped them from a SalesClient (or filled
      // them in the form), they are stamped like any other field, so the
      // name/RUC can appear in every copy of the placeholder.
      const clientTagFields = camposPlantilla.filter(
        (f: any) =>
          f.isClientField &&
          this.buildSignWellTextTag(f) !== null &&
          !fieldHasValue(fieldValues[f.variableName]),
      );
      const clientTagFieldNames = new Set(
        clientTagFields.map((f: any) => f.variableName),
      );

      // Build template data from fieldValues + client data. Table-type and
      // client-tag variables are excluded here — tables are spliced in
      // separately below as real Word tables, and client-tag fields become
      // a SignWell marker instead of a value. Values are kept in their raw
      // shape (string or string[] for a multi-select DROPDOWN) — the
      // substitution step below decides how to render each shape (a
      // multi-value field becomes a bulleted list, not a joined string).
      const templateData: Record<string, ValorPlantilla> = {
        ...Object.fromEntries(
          Object.entries(fieldValues).filter(
            ([key]) => !tableFieldNames.has(key) && !clientTagFieldNames.has(key),
          ),
        ),
        ClientName: contract.clientName,
        ClientEmail: contract.clientEmail,
        ClientPhone: contract.clientPhone || '',
        ClientCompany: contract.clientCompany || '',
        ClientRuc: contract.clientRuc || '',
        ClientAddress: contract.clientAddress || '',
        ContractDate: formatearFechaLarga(new Date().toISOString()),
        ContractId: String(contract.id),
      };

      // Fechas en palabras («1 de diciembre de 2026») y valores en dólares («USD 1.250,00») solo al imprimir:
      // lo guardado en fieldValues no cambia.
      for (const f of camposPlantilla) {
        const v = templateData[f.variableName];
        if (v !== undefined && !tableFieldNames.has(f.variableName)) {
          templateData[f.variableName] = valorParaDocumento(f, v as string | string[]);
        }
      }

      // Replace variables only in the actual XML/text parts of the docx.
      // Binary parts (images in word/media/, embedded fonts in word/fonts/,
      // etc.) must be copied through as raw bytes — reading them as a string
      // and writing the string back corrupts them (this is what was making
      // images disappear and embedded fonts unusable in the generated PDF).
      const updatedZip = new JSZip();
      for (const [fileName, file] of Object.entries(zip.files)) {
        if (file.dir) {
          updatedZip.folder(fileName);
          continue;
        }
        const isTextPart = /\.(xml|rels)$/i.test(fileName);
        if (!isTextPart) {
          const buffer = await file.async('nodebuffer');
          updatedZip.file(fileName, buffer);
          continue;
        }
        let content = await file.async('string');
        // Marcadores partidos en dos trozos de texto (o con espacios de más): se reúnen antes de sustituir.
        if (/^word\/.*\.xml$/i.test(fileName) && content.includes('<w:t')) {
          content = unirMarcadoresPartidos(content, clavesPlantilla);
        }
        // Replace both <<Variable>> and [Variable] patterns. Every inserted
        // value is rendered in its own bold run (regardless of the run
        // formatting the placeholder happened to have) so it's visually
        // obvious in the document which text was filled in by the system.
        for (const [key, value] of Object.entries(templateData)) {
          content = this.substituteInsertedValue(content, key, value);
        }

        // Client-tag fields: SignWell markers, not human-readable values.
        // Each occurrence gets a unique API ID (SignWell rejects duplicates
        // with "already has a Field with this API ID"). The tag is spliced
        // into its own white run so LibreOffice cannot wrap it across lines.
        for (const field of clientTagFields) {
          let occurrence = 0;
          const nextTag = () => {
            const tag = this.buildSignWellTextTag(field, occurrence++);
            return tag ? { tag, hint: field.clientPrompt || '' } : null;
          };
          content = this.spliceSignWellTag(content, `[${field.variableName}]`, nextTag);
          content = this.spliceSignWellTag(content, `<<${field.variableName}>>`, nextTag);
        }

        // Firma del cliente: si la plantilla no trae su propio campo de firma, se coloca en cada bloque
        // «EL CLIENTE» de la plantilla (sin tocar el .docx guardado).
        if (fileName === 'word/document.xml' && firmaAutomatica) {
          content = insertarFirmasCliente(content, (n) => this.buildSignWellTextTag({ fieldType: 'SIGNATURE', isRequired: true }, 0, `firmacliente${n}`) as string).xml;
        }

        // Table-type variables must become a real Word table (<w:tbl>), not
        // plain text — a <w:t> run can't contain one, so the whole paragraph
        // holding the placeholder is replaced instead. This requires the
        // placeholder to sit alone in its own paragraph in the template.
        for (const field of tableFields) {
          const rows = Array.isArray(fieldValues[field.variableName])
            ? fieldValues[field.variableName]
            : [];
          const config = (field.tableConfig as any) || { columns: [] };
          const tableXml = this.buildTableXml(config.columns || [], rows);
          const escapedKey = this.escapeRegExp(field.variableName);
          const paragraphBrackets = new RegExp(
            `<w:p\\b[^>]*>(?:(?!</?w:p\\b)[\\s\\S])*?\\[${escapedKey}\\](?:(?!</?w:p\\b)[\\s\\S])*?</w:p>`,
            'g',
          );
          const paragraphAngle = new RegExp(
            `<w:p\\b[^>]*>(?:(?!</?w:p\\b)[\\s\\S])*?<<${escapedKey}>>(?:(?!</?w:p\\b)[\\s\\S])*?</w:p>`,
            'g',
          );
          content = content.replace(paragraphBrackets, tableXml);
          content = content.replace(paragraphAngle, tableXml);
        }

        updatedZip.file(fileName, content);
      }

      const filledDocxBuffer = await updatedZip.generateAsync({
        type: 'nodebuffer',
      });

      // 3. Convert .docx → PDF directly with LibreOffice (headless). This
      // renders the document the same way Word/LibreOffice would show it —
      // preserving alignment, spacing, images and fonts — unlike the
      // previous mammoth→HTML→Puppeteer pipeline, which discarded most
      // direct formatting by design (mammoth only maps to semantic HTML).
      const pdfBuffer = await this.convertDocxToPdf(filledDocxBuffer);

      // 5. Save PDF
      const pdfFileName = `${contractId}_${Date.now()}.pdf`;
      await saveContractPdf(this.prisma, pdfFileName, pdfBuffer);

      // 6. Update contract
      const generatedPdfPath = `/api/ventas/contratos/file/${pdfFileName}`;
      await this.prisma.salesContract.update({
        where: { id: contractId },
        data: {
          status: 'READY',
          generatedPdfPath,
        },
      });
      await this.prisma.salesContractDocument.create({
        data: { contractId, type: 'GENERADO', filePath: generatedPdfPath },
      });

      const driveWarning = await this.uploadToDriveIfConfigured(
        template,
        contract.companyId,
        pdfBuffer,
        this.driveFileName(contract, 'generado'),
      );

      return { pdfBuffer, pdfUrl: generatedPdfPath, driveWarning };
    } catch (err: any) {
      // Nunca se queda en «Generando»: vuelve a «Datos recibidos» si el cliente ya completó, o a borrador.
      try {
        await this.prisma.salesContract.update({
          where: { id: contractId },
          data: { status: contract.clientFilledAt ? 'DATA_RECEIVED' : 'DRAFT' },
        });
      } catch (revertErr: any) {
        this.logger.error(`No se pudo revertir el estado del documento ${contractId}: ${revertErr?.message}`);
      }
      if (err instanceof HttpException) throw err;
      this.logger.error(`Error al generar el PDF del documento ${contractId}: ${err?.message}`, err?.stack);
      throw new BadRequestException('No se pudo generar el PDF del documento. Revisa que la plantilla y sus campos estén completos e inténtalo de nuevo.');
    }
  }

  /**
   * Maps a client-facing `SalesField` to a SignWell "text tag" — a
   * `{{...}}` marker embedded directly in the document's text that
   * SignWell detects on its own (`text_tags: true`, no page/coordinate
   * data needed).
   *
   * Tags MUST stay short, ASCII-only, and free of spaces. Option 4 is a
   * Label and SignWell's parser treats spaces as tag-width padding (see
   * developers.signwell.com/reference/adding-text-tags). Putting the
   * human field label here — e.g. `{{text:1:y:Nombre/Razón Social}}` —
   * made LibreOffice wrap the marker across lines in the generated PDF
   * (verified on contrato 18). SignWell then fails the whole document
   * with "unknown error processing text_tags".
   *
   * Option 6 (API ID) MUST be unique per tag — SignWell errors with
   * "already has a Field with this API ID" if the same id appears twice
   * (it does not copy values the way HelloSign does). Repeated
   * placeholders therefore get `f42`, `f42n1`, `f42n2`. Width/height
   * (options 7-8) override the default "size of the tag text", which made
   * checkboxes huge. DATE uses option 9 to lock/autofill the signing date
   * (`dd/mm/yyyy`) on every copy. Signer number is always `1`. Returns
   * null for field types with no text tag equivalent (TABLE,
   * CONTRACT_NUMBER, DROPDOWN).
   */
  private buildSignWellTextTag(
    field: {
      id?: number;
      fieldType: string;
      isRequired: boolean;
      variableName?: string;
    },
    occurrence = 0,
    apiIdForzado?: string,
  ): string | null {
    const required = field.isRequired ? 'y' : 'n';
    const apiId = apiIdForzado ?? this.signWellApiId(field, occurrence);
    // type:signer:required:label:prefill:apiId:width:height[:dateLock:dateFormat]
    switch (field.fieldType) {
      case 'CHECKBOX':
        // Shortest valid tag so it stays on the same line as "Acepto...".
        // A long `{{check:1:y:::f7:16:16}}` wrapped below the heading.
        // SignWell assigns its own id when option 6 is omitted.
        return `{{check:1:y:::${apiId}:18:18}}`;
      case 'SIGNATURE':
        return `{{signature:1:y:::${apiId}:${FIRMA_ANCHO_PX}:${FIRMA_ALTO_PX}}}`;
      case 'INITIAL':
        return `{{initial:1:y:::${apiId}}}`;
      case 'TEXT':
      case 'EMAIL':
      case 'NUMBER':
        return `{{text:1:${required}:::${apiId}:160:18}}`;
      case 'DATE':
        // Not a field the signer types: option 9 `y` fills/locks the
        // signing date. Ecuador day-first format.
        return `{{date:1:n:::${apiId}:80:16:y:dd/mm/yyyy}}`;
      default:
        return null;
    }
  }

  /**
   * ASCII identifier used as SignWell option 6 (API ID). Unique per
   * occurrence because SignWell does not allow the same id twice.
   * Letters+digits only — no spaces, slashes, accents or punctuation.
   */
  private signWellApiId(
    field: { id?: number; variableName?: string },
    occurrence: number,
  ): string {
    const base =
      field.id != null
        ? `f${field.id}`
        : `f${String(field.variableName || 'x')
            .toLowerCase()
            .replace(/[^a-z0-9]/g, '')
            .slice(0, 10) || 'x'}`;
    return occurrence > 0 ? `${base}n${occurrence}` : base;
  }

  /**
   * Replaces every `placeholder` with a SignWell text tag in its own
   * white-on-white run (`xml:space="preserve"`). White hides the marker
   * (SignWell does not strip tags from the PDF). A dedicated run keeps
   * the tag contiguous so it cannot inherit a line-break from the
   * surrounding paragraph's existing text.
   */
  private spliceSignWellTag(
    content: string,
    placeholder: string,
    nextTag: () => string | { tag: string; hint?: string } | null,
  ): string {
    let result = '';
    let searchFrom = 0;

    while (true) {
      const idx = content.indexOf(placeholder, searchFrom);
      if (idx === -1) {
        result += content.slice(searchFrom);
        break;
      }

      const produced = nextTag();
      if (!produced) {
        result += content.slice(searchFrom);
        break;
      }
      const tag = typeof produced === 'string' ? produced : produced.tag;
      const hint =
        typeof produced === 'string' ? '' : (produced.hint || '').trim();
      const escapedTag = this.escapeXml(tag);

      const tOpenStart = this.findLastOpenTag(content, '<w:t', idx);
      const tOpenEnd = tOpenStart === -1 ? -1 : content.indexOf('>', tOpenStart);
      const tCloseStart = content.indexOf('</w:t>', idx);
      const rOpenStart =
        tOpenStart === -1 ? -1 : this.findLastOpenTag(content, '<w:r', tOpenStart);
      const rOpenEnd = rOpenStart === -1 ? -1 : content.indexOf('>', rOpenStart);
      const rCloseStart =
        tCloseStart === -1 ? -1 : content.indexOf('</w:r>', tCloseStart);
      const between =
        rOpenEnd !== -1 && tOpenStart !== -1
          ? content.slice(rOpenEnd + 1, tOpenStart)
          : '';
      const isCleanRun =
        tOpenStart !== -1 &&
        tOpenEnd !== -1 &&
        tOpenEnd < idx &&
        tCloseStart !== -1 &&
        rOpenStart !== -1 &&
        rOpenEnd !== -1 &&
        rCloseStart !== -1 &&
        (between === '' ||
          (between.startsWith('<w:rPr>') && between.endsWith('</w:rPr>')));

      if (!isCleanRun) {
        result += content.slice(searchFrom, idx) + escapedTag;
        searchFrom = idx + placeholder.length;
        continue;
      }

      const rPr = between;
      const before = content.slice(tOpenEnd + 1, idx);
      const after = content.slice(idx + placeholder.length, tCloseStart);
      const plainRun = (text: string) =>
        text
          ? `<w:r>${rPr}<w:t xml:space="preserve">${this.escapeXml(text)}</w:t></w:r>`
          : '';
      const hintRun = hint
        ? `<w:r>${rPr}<w:t xml:space="preserve">${this.escapeXml(hint + ' ')}</w:t></w:r>`
        : '';
      // Keep the original run's font size/position so a heading-sized
      // "Acepto..." line doesn't drop a 10pt checkbox onto the next line.
      // Texto blanco de 1 pt: no se ve y no puede partirse en dos líneas (el tamaño del campo lo fijan
      // las opciones de ancho y alto de la etiqueta, no el texto).
      const tagRPr = '<w:rPr><w:color w:val="FFFFFF"/><w:sz w:val="2"/><w:szCs w:val="2"/></w:rPr>';
      const tagRun = `<w:r>${tagRPr}<w:t xml:space="preserve">${escapedTag}</w:t></w:r>`;

      result += content.slice(searchFrom, rOpenStart);
      result += `${plainRun(before)}${hintRun}${tagRun}${plainRun(after)}`;
      searchFrom = rCloseStart + '</w:r>'.length;
    }

    return result;
  }

  // ==================== PDF CONVERSION (LibreOffice) ====================

  /**
   * Converts a merged .docx buffer to PDF using LibreOffice in headless
   * mode. This renders the document the way Word/LibreOffice actually
   * displays it (fonts, alignment, spacing, images) instead of going
   * through an HTML approximation. `-env:UserInstallation` points each
   * invocation at its own throwaway profile dir so concurrent conversions
   * don't collide on LibreOffice's single-instance profile lock.
   */
  private async convertDocxToPdf(docxBuffer: Buffer): Promise<Buffer> {
    const sofficePath = resolverLibreOffice();
    const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'contrato-pdf-'));
    const docxPath = path.join(workDir, 'input.docx');
    const profileDir = path.join(workDir, 'profile');
    fs.writeFileSync(docxPath, docxBuffer);

    try {
      await execFileAsync(
        sofficePath,
        [
          '--headless',
          '--norestore',
          `-env:UserInstallation=file:///${profileDir.replace(/\\/g, '/')}`,
          '--convert-to',
          'pdf',
          '--outdir',
          workDir,
          docxPath,
        ],
        { timeout: 60000 },
      );

      const pdfPath = path.join(workDir, 'input.pdf');
      if (!fs.existsSync(pdfPath)) {
        throw new Error('LibreOffice no generó el PDF esperado');
      }
      return fs.readFileSync(pdfPath);
    } catch (err: any) {
      // El detalle técnico va al log; a la persona le llega un mensaje corto y accionable.
      this.logger.error(`No se pudo convertir el documento a PDF con LibreOffice (${sofficePath}): ${err?.message}`);
      if (err?.code === 'ENOENT') {
        throw new BadRequestException(
          'El servidor no tiene instalado el programa que convierte el documento a PDF (LibreOffice). Avisa a Sistemas.',
        );
      }
      throw new BadRequestException('No se pudo convertir el documento a PDF. Inténtalo de nuevo; si se repite, avisa a Sistemas.');
    } finally {
      fs.rmSync(workDir, { recursive: true, force: true });
    }
  }

  // ==================== GOOGLE DRIVE STORAGE (per-template folder) ====================

  /**
   * Best-effort upload of a generated/sent/signed PDF into this template's
   * Drive folder. Drive storage is optional — if the company hasn't
   * hardcoded Drive root (VENTAS_CONTRATOS in HARDCODED_DRIVE_FOLDERS), this
   * is a no-op. Any Drive failure is logged and swallowed here (generating/
   * sending a contract must never fail because of a Drive problem) but the
   * message is returned so callers can pass it up to the UI as a
   * non-blocking warning — otherwise this failure was 100% invisible to
   * whoever was waiting for a "backed up to Drive" contract.
   */
  private async uploadToDriveIfConfigured(
    template: { id: number; name: string; driveFolderId: string | null } | null,
    companyId: number,
    pdfBuffer: Buffer,
    fileName: string,
  ): Promise<string | undefined> {
    // Un documento subido ya hecho no tiene plantilla, y la carpeta de Drive es por plantilla.
    if (!template) return undefined;
    try {
      const folderId = await this.getOrCreateTemplateDriveFolder(
        template,
        companyId,
      );
      if (!folderId) return undefined;
      await this.driveService.uploadFile(
        folderId,
        pdfBuffer,
        fileName,
        'application/pdf',
      );
      return undefined;
    } catch (err: any) {
      this.logger.warn(
        `No se pudo subir "${fileName}" a Drive para la plantilla ${template.id}: ${err.message}`,
      );
      return err.message || 'Error desconocido al subir a Drive';
    }
  }

  /**
   * Returns this template's Drive subfolder, creating it lazily inside the
   * company's hardcoded Ventas/Contratos root (VENTAS_CONTRATOS) the first
   * time it's needed. Returns null if that root has no ID yet — callers
   * treat that as "Drive storage not enabled", not an error.
   */
  private async getOrCreateTemplateDriveFolder(
    template: { id: number; name: string; driveFolderId: string | null },
    companyId: number,
  ): Promise<string | null> {
    if (template.driveFolderId) return template.driveFolderId;

    const rootConfig = await this.driveService.getConfig(
      companyId,
      VENTAS_DRIVE_FOLDER_TYPE,
    );
    if (!rootConfig?.driveFolderId) return null;

    const folderId = await this.driveService.createSubfolder(
      rootConfig.driveFolderId,
      template.name,
    );
    await this.prisma.salesTemplate.update({
      where: { id: template.id },
      data: { driveFolderId: folderId },
    });
    return folderId;
  }

  private driveFileName(
    contract: { id: number; contractNumber: string | null },
    stage: string,
  ): string {
    const label = contract.contractNumber || String(contract.id);
    const date = new Date().toISOString().slice(0, 10);
    return `${label}_${stage}_${date}.pdf`;
  }

  // ==================== TABLE FIELD HELPERS ====================

  private escapeRegExp(value: string): string {
    // Variable names can contain regex-special characters (e.g. the
    // namespaced style "Contacts.Número de Identificación (Cédula/RUC)"),
    // so they must be escaped before building a RegExp from them —
    // otherwise "." matches any character, "(" ")" form an unintended
    // group, etc.
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  private escapeXml(value: string): string {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  /**
   * Replaces a `[Key]`/`<<Key>>` placeholder with the value the user
   * entered, rendered in its own bold run — regardless of whatever
   * formatting the placeholder's run happened to have — so an inserted
   * value is visually obvious in the generated document.
   *
   * Deliberately NOT implemented with a single regex over the whole file:
   * an earlier version used `<w:r\b[^>]*>(<w:rPr>...)?<w:t...>...</w:t></w:r>`
   * with `.replace(regex, fn)`, and against the real (~230KB, ~550-run)
   * MEGAMONT template each successive field call got dramatically slower
   * (390ms → 530ms → 1.1s → 4.7s → …) — the regex engine re-scanning an
   * ever-growing string for every one of ~20 fields blew up to the point a
   * single PDF generation never finished. `indexOf`/`lastIndexOf` string
   * scanning below is plain O(n) per occurrence, so it doesn't have that
   * failure mode.
   */
  private substituteInsertedValue(
    content: string,
    key: string,
    value: ValorPlantilla,
  ): string {
    content = this.spliceBoldValue(content, `[${key}]`, value);
    content = this.spliceBoldValue(content, `<<${key}>>`, value);
    return content;
  }

  /**
   * Finds every occurrence of `placeholder` and, when it sits cleanly
   * inside one `<w:t>...</w:t>` inside one `<w:r>...</w:r>` (with at most a
   * `<w:rPr>...</w:rPr>` between them — the normal shape for a short
   * bracketed placeholder Word/Google Docs hasn't split across runs),
   * splits that run into up to three: the text before the placeholder and
   * after it (kept in the original run formatting), and the value itself
   * in a bold run. If the surrounding structure doesn't match that exact
   * shape, it falls back to a plain (non-bold) substitution instead of
   * leaving the placeholder untouched — the same behavior this method
   * originally had, minus the bold.
   */
  /**
   * `content.lastIndexOf('<w:r', pos)` also matches inside `<w:rPr`,
   * `<w:rFonts`, `<w:rsid...` — anything starting with the same 4
   * characters — since it's a plain substring search. Same problem for
   * `<w:t` matching inside `<w:tbl`, `<w:tr`, `<w:tc`, `<w:tab`, etc. This
   * walks backward until it finds an occurrence of `tagName` actually
   * followed by a space, `>` or `/` (a real tag boundary, not the start of
   * a longer tag name).
   */
  private findLastOpenTag(
    content: string,
    tagName: string,
    before: number,
  ): number {
    let searchPos = before;
    while (true) {
      const pos = content.lastIndexOf(tagName, searchPos);
      if (pos === -1) return -1;
      const nextChar = content[pos + tagName.length];
      if (nextChar === ' ' || nextChar === '>' || nextChar === '/') return pos;
      searchPos = pos - 1;
    }
  }

  /** Texto visible (sin etiquetas XML) que hay justo antes de la posición `idx` del documento. */
  private textoPlanoAntes(content: string, idx: number): string {
    return content
      .slice(Math.max(0, idx - 800), idx)
      .replace(/<[^>]*>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&#36;/g, '$')
      .replace(/&nbsp;/g, ' ');
  }

  private spliceBoldValue(
    content: string,
    placeholder: string,
    valorCrudo: ValorPlantilla,
  ): string {
    let result = '';
    let searchFrom = 0;

    while (true) {
      const idx = content.indexOf(placeholder, searchFrom);
      if (idx === -1) {
        result += content.slice(searchFrom);
        break;
      }

      // Si el valor depende de lo que se escribió justo antes (el «USD»), se resuelve con el texto previo sin etiquetas.
      const value: string | string[] = typeof valorCrudo === 'function'
        ? valorCrudo(this.textoPlanoAntes(content, idx))
        : valorCrudo;
      const plainValue = Array.isArray(value) ? value.join(', ') : value;

      const tOpenStart = this.findLastOpenTag(content, '<w:t', idx);
      const tOpenEnd = tOpenStart === -1 ? -1 : content.indexOf('>', tOpenStart);
      const tCloseStart = content.indexOf('</w:t>', idx);
      const rOpenStart =
        tOpenStart === -1 ? -1 : this.findLastOpenTag(content, '<w:r', tOpenStart);
      const rOpenEnd = rOpenStart === -1 ? -1 : content.indexOf('>', rOpenStart);
      const rCloseStart =
        tCloseStart === -1 ? -1 : content.indexOf('</w:r>', tCloseStart);
      const between =
        rOpenEnd !== -1 && tOpenStart !== -1
          ? content.slice(rOpenEnd + 1, tOpenStart)
          : '';
      const isCleanRun =
        tOpenStart !== -1 &&
        tOpenEnd !== -1 &&
        tOpenEnd < idx &&
        tCloseStart !== -1 &&
        rOpenStart !== -1 &&
        rOpenEnd !== -1 &&
        rCloseStart !== -1 &&
        (between === '' || (between.startsWith('<w:rPr>') && between.endsWith('</w:rPr>')));

      if (!isCleanRun) {
        result += content.slice(searchFrom, idx) + this.escapeXml(plainValue);
        searchFrom = idx + placeholder.length;
        continue;
      }

      const rPr = between;
      const before = content.slice(tOpenEnd + 1, idx);
      const after = content.slice(idx + placeholder.length, tCloseStart);
      const boldRPr = rPr
        ? rPr.replace('</w:rPr>', '<w:b/></w:rPr>')
        : '<w:rPr><w:b/></w:rPr>';
      const plainRun = (text: string) =>
        text
          ? `<w:r>${rPr}<w:t xml:space="preserve">${this.escapeXml(text)}</w:t></w:r>`
          : '';

      result += content.slice(searchFrom, rOpenStart);
      result += `${plainRun(before)}<w:r>${boldRPr}${this.buildValueRunContent(value)}</w:r>${plainRun(after)}`;
      searchFrom = rCloseStart + '</w:r>'.length;
    }

    return result;
  }

  /**
   * A scalar value becomes one bold `<w:t>`. An array (a multi-select
   * DROPDOWN) becomes a bulleted list within the same run, using `<w:br/>`
   * line breaks — that keeps it inline with the surrounding paragraph
   * instead of requiring separate paragraphs, while still reading as a
   * list rather than a single comma-joined line.
   */
  private buildValueRunContent(value: string | string[]): string {
    if (Array.isArray(value)) {
      return value
        .map(
          (item, i) =>
            `${i > 0 ? '<w:br/>' : ''}<w:t xml:space="preserve">• ${this.escapeXml(item)}</w:t>`,
        )
        .join('');
    }
    return `<w:t xml:space="preserve">${this.escapeXml(String(value))}</w:t>`;
  }

  /**
   * Builds a real Word table (OOXML `<w:tbl>`) from a table-field's column
   * definitions and submitted rows, so it renders as an actual table once
   * spliced into the document — not an HTML string embedded as plain text
   * (which Word/LibreOffice show literally, they don't interpret HTML).
   */
  private buildTableXml(
    columns: Array<{ key: string; label: string }>,
    rows: Array<Record<string, string>>,
  ): string {
    if (!columns.length) return '';
    const colWidth = Math.floor(9000 / columns.length);
    const gridCols = columns
      .map(() => `<w:gridCol w:w="${colWidth}"/>`)
      .join('');
    const cell = (text: string, bold: boolean) =>
      `<w:tc><w:tcPr><w:tcW w:w="${colWidth}" w:type="dxa"/></w:tcPr><w:p><w:r>${
        bold ? '<w:rPr><w:b/></w:rPr>' : ''
      }<w:t xml:space="preserve">${this.escapeXml(text)}</w:t></w:r></w:p></w:tc>`;
    const headerRow = `<w:tr>${columns.map((c) => cell(c.label, true)).join('')}</w:tr>`;
    const dataRows = rows
      .map(
        (row) =>
          `<w:tr>${columns.map((c) => cell(String(row[c.key] ?? ''), false)).join('')}</w:tr>`,
      )
      .join('');
    const borders =
      '<w:tblBorders>' +
      '<w:top w:val="single" w:sz="4" w:color="000000"/>' +
      '<w:left w:val="single" w:sz="4" w:color="000000"/>' +
      '<w:bottom w:val="single" w:sz="4" w:color="000000"/>' +
      '<w:right w:val="single" w:sz="4" w:color="000000"/>' +
      '<w:insideH w:val="single" w:sz="4" w:color="000000"/>' +
      '<w:insideV w:val="single" w:sz="4" w:color="000000"/>' +
      '</w:tblBorders>';
    return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${borders}</w:tblPr><w:tblGrid>${gridCols}</w:tblGrid>${headerRow}${dataRows}</w:tbl>`;
  }

  // ==================== SEND VIA SIGNWELL ====================

  async sendContract(
    id: number,
    companyId: number | null,
    overrides: SendContractOverrides = {},
  ) {
    const where: any = { id };
    if (companyId) where.companyId = companyId;
    const contract = await this.prisma.salesContract.findFirst({
      where,
      include: { template: { include: { fields: true } } },
    });
    if (!contract) throw new NotFoundException('Contrato no encontrado');
    if (!contract.template) throw new BadRequestException(DOCUMENTO_SIN_PLANTILLA);
    if (contract.status !== 'READY')
      throw new BadRequestException('El contrato debe estar en estado READY');
    if (!contract.generatedPdfPath)
      throw new BadRequestException('Primero genera el PDF');

    // Read PDF
    const pdfFileName = path.basename(contract.generatedPdfPath);
    const pdfBuffer = await loadContractPdf(this.prisma, pdfFileName);
    if (!pdfBuffer)
      throw new BadRequestException(
        'No se encontró el PDF del contrato. Vuelve a generarlo con "Regenerar PDF".',
      );

    // "Para" editado en la ficha: el contrato queda registrado con el email al
    // que realmente se envió (el estado de firma y los reenvíos dependen de él).
    // Se guarda SOLO si el envío se hace: si se bloquea (entorno de pruebas, clave, etc.) el correo escrito no queda grabado.
    const email = overrides.email?.trim();
    const emailCambiado = !!email && email !== contract.clientEmail;
    if (emailCambiado) contract.clientEmail = email as string;

    const { documentId, signingUrl, driveWarning } =
      await this.sendToSignWellInternal(contract, pdfBuffer, {
        subject: overrides.subject,
        message: overrides.message,
      });
    if (emailCambiado) {
      await this.prisma.salesContract.update({
        where: { id: contract.id },
        data: { clientEmail: email as string },
      });
    }
    // `signingUrl` no se persiste (SignWell no lo repite tal cual en el GET
    // de estado — ver `getSignatureStatus`, que sí expone el suyo propio por
    // firmante) — se devuelve solo para que quien envía pueda copiarlo aquí
    // mismo en vez de depender de que el correo le llegue al destinatario
    // (útil sobre todo en pruebas, con SIGNWELL_TEST_MODE).
    return { success: true, documentId, signingUrl, driveWarning };
  }

  /**
   * ¿El documento ya lleva un campo de firma del cliente en línea? Sí si la plantilla tiene un campo
   * SIGNATURE del cliente o si el .docx trae un bloque «EL CLIENTE» donde se coloca la firma automática
   * (misma regla que `generatePdfInternal`). Si no, SignWell agrega su página de firma.
   */
  private async documentoTieneFirmaDelCliente(template: any): Promise<boolean> {
    const campos: any[] = template?.fields || [];
    if (campos.some((f) => f.isClientField && f.fieldType === 'SIGNATURE')) return true;
    try {
      const docx = await loadTemplateDocx(this.prisma, template);
      if (!docx) return false;
      const xml = await (await JSZip.loadAsync(docx)).file('word/document.xml')?.async('string');
      return !!xml && encontrarBloquesFirmaCliente(xml).length > 0;
    } catch (err: any) {
      this.logger.warn(`No se pudo revisar el bloque de firma de la plantilla ${template?.id}: ${err?.message}`);
      return false;
    }
  }

  /**
   * The actual SignWell send, shared by the `POST .../send` endpoint above
   * and by the auto-send-on-client-submit path (`submitPublicFill`).
   *
   * Unlike the earlier (broken) BoldSign integration, this does NOT try to
   * send `SalesField`s the client is supposed to fill in as provider-side
   * *positioned* form fields (BoldSign, and SignWell's own `fields` array,
   * both require page/coordinate data this app never captured — see
   * ventas-contratos.md sección 8/11 for the full history). Instead, any
   * client field that isn't a TABLE was already turned into a SignWell
   * "text tag" (`{{...}}`) embedded in the document itself, back in
   * `generatePdfInternal`/`buildSignWellTextTag` — `text_tags: true` here
   * just tells SignWell to scan for those. `with_signature_page` is only
   * added as a fallback when the template has no SIGNATURE/INITIAL/CHECKBOX
   * client field of its own to sign/check — if it does, that tag's position
   * in the document is respected instead of forcing an extra page.
   */
  private async sendToSignWellInternal(
    contract: any,
    pdfBuffer: Buffer,
    email: { subject?: string; message?: string } = {},
  ): Promise<{
    documentId: string;
    signingUrl: string | null;
    driveWarning?: string;
  }> {
    const apiKey = this.getSignWellKey();
    if (!apiKey)
      throw new BadRequestException(SIGNWELL_NO_CONECTADO);

    // `SIGNWELL_TEST_MODE` defaults to true on purpose: a test-mode document
    // doesn't count against the account's paid quota and isn't legally
    // binding, so accidentally sending a real contract while wiring this up
    // costs nothing. Set SIGNWELL_TEST_MODE=false explicitly once this has
    // been verified end to end.
    // Fuera de producción siempre es modo de prueba, aunque la variable diga otra cosa.
    const pruebas = entornoDePruebasFirma();
    const testMode = pruebas || process.env.SIGNWELL_TEST_MODE !== 'false';

    // SEGURIDAD: fuera de producción el correo de firma solo sale a las cuentas de prueba permitidas
    // (CORREO_PRUEBA_PERMITIDOS); a un cliente real nunca debe llegarle algo de un entorno local.
    if (pruebas) {
      const permitidos = correosPruebaPermitidos(process.env.CORREO_PRUEBA_PERMITIDOS);
      if (!permitidos.includes(String(contract.clientEmail || '').trim().toLowerCase())) {
        throw new BadRequestException(
          `Este es un entorno de pruebas: solo se puede enviar a firma a ${permitidos.join(', ')}. Cambia el correo en «Para» y vuelve a intentar.`,
        );
      }
    }

    // Nombre de la empresa dueña del contrato para el asunto/mensaje por defecto (si falla, se usa un texto neutro).
    let empresa = '';
    try {
      const company = await this.prisma.company.findUnique({ where: { id: contract.companyId }, select: { name: true } });
      empresa = company?.name?.trim() || '';
    } catch (err: any) {
      this.logger.warn(`No se pudo leer el nombre de la empresa del contrato ${contract.id}: ${err?.message}`);
    }
    const numeroVisible = String(contract.contractNumber || `#${contract.id}`);
    const redirectUrl = process.env.SIGNWELL_REDIRECT_URL?.trim();
    const apiApplicationId = process.env.SIGNWELL_API_APPLICATION_ID?.trim();
    // Remitente visible en el correo: solo si se configura (aún sin probar que el plan Light lo acepte).
    const requesterNombre = process.env.SIGNWELL_REQUESTER_NAME?.trim();
    const requesterCorreo = process.env.SIGNWELL_REQUESTER_EMAIL?.trim();
    const requester = {
      ...(requesterNombre ? { custom_requester_name: requesterNombre } : {}),
      ...(requesterNombre && requesterCorreo ? { custom_requester_email: requesterCorreo } : {}),
    };

    // Antes la casilla de aceptación contaba como «firma» y el cliente solo veía un check, sin nada que firmar.
    const hasOwnSignatureTag = await this.documentoTieneFirmaDelCliente(contract.template);

    try {
      const response = await axios.post(
        `${SIGNWELL_API_BASE}/documents`,
        {
          test_mode: testMode,
          text_tags: true,
          ...(hasOwnSignatureTag ? {} : { with_signature_page: true }),
          // Lo escrito en la ficha ("Asunto"/"Mensaje") manda; si no vino
          // (envío automático al completar el link del cliente), el de la
          // plantilla con sus variables ya reemplazadas.
          subject:
            email.subject?.trim() ||
            (contract.template.emailSubject
              ? renderEmailText(contract.template.emailSubject, contract)
              : asuntoPorDefectoFirma(empresa, numeroVisible)),
          message:
            email.message?.trim() ||
            (contract.template.emailBody
              ? renderEmailText(contract.template.emailBody, contract)
              : mensajePorDefectoFirma(empresa, numeroVisible, contract.clientName)),
          // Correo y página de firma en español (SignWell los manda en inglés si no se indica).
          language: 'es',
          expires_in: diasVigenciaFirma(),
          ...(redirectUrl ? { redirect_url: redirectUrl } : {}),
          ...requester,
          // Marca (logo y colores) del correo de firma: se crea una «API Application» en SignWell y su id se pone aquí.
          ...(apiApplicationId ? { api_application_id: apiApplicationId } : {}),
          files: [
            {
              name: `contrato_${contract.contractNumber || contract.id}.pdf`,
              file_base64: pdfBuffer.toString('base64'),
            },
          ],
          recipients: [
            {
              id: '1',
              name: contract.clientName,
              email: contract.clientEmail,
            },
          ],
        },
        {
          headers: { 'X-Api-Key': apiKey, 'Content-Type': 'application/json' },
        },
      );

      const documentId = response.data?.id;
      const signingUrl = response.data?.recipients?.[0]?.signing_url || null;

      await this.prisma.salesContract.update({
        where: { id: contract.id },
        data: {
          status: 'SENT',
          sentAt: new Date(),
          signwellDocumentId: documentId,
          signwellStatus: response.data?.status || 'Sent',
        },
      });
      await this.prisma.salesContractDocument.create({
        data: {
          contractId: contract.id,
          type: 'ENVIADO',
          filePath: contract.generatedPdfPath,
        },
      });

      const driveWarning = await this.uploadToDriveIfConfigured(
        contract.template,
        contract.companyId,
        pdfBuffer,
        this.driveFileName(contract, 'enviado'),
      );

      return { documentId, signingUrl, driveWarning };
    } catch (err: any) {
      const providerMessage = err.response?.data?.errors || err.response?.data?.message;
      // Log the full SignWell response — the generic "unknown error processing
      // text_tags" message shown to the user often hides more detail (an
      // error code, an implicated field) elsewhere in the response body.
      this.logger.error(
        `SignWell rechazó el documento del contrato ${contract.id}: ${JSON.stringify(err.response?.data ?? err.message)}`,
      );
      const status = err.response?.status;
      const texto = JSON.stringify(providerMessage ?? '').toLowerCase();
      if (status === 401 || status === 403) {
        throw new BadRequestException('SignWell no aceptó la clave de la empresa. Avisa a Sistemas para revisarla.');
      }
      if (texto.includes('verify your email')) {
        throw new BadRequestException('La cuenta de SignWell tiene pendiente verificar su correo. Avisa a Sistemas.');
      }
      if (status === 429) {
        throw new BadRequestException('SignWell recibió demasiadas solicitudes. Espera un momento e inténtalo de nuevo.');
      }
      throw new BadRequestException(
        'No se pudo enviar el documento a firma. El detalle quedó registrado; revisa el correo del destinatario y vuelve a intentar, o avisa a Sistemas.',
      );
    }
  }

  // ==================== SIGNWELL WEBHOOK (document_completed) ====================

  /**
   * Verifies a SignWell webhook event and, if it's `document_completed`,
   * downloads the completed PDF and marks the matching contract SIGNED.
   * Called from `VentasWebhookController` — no session/company scoping is
   * possible here (SignWell calls this directly), so the signwellDocumentId
   * match plus the HMAC check below are the only guards.
   *
   * Verification follows SignWell's documented scheme: `event.hash` is
   * HMAC-SHA256 of `"{event.type}@{event.time}"`, keyed with the webhook's
   * own id (returned once, when the webhook was registered via
   * `POST /api/v1/hooks` — see ventas-contratos.md). No raw-body middleware
   * needed, unlike some other providers' signature schemes.
   *
   * Every failure path here (missing webhook id, bad hash, unknown
   * document, failed PDF download) only logs and returns — there is no
   * browser session to toast. That's an accepted tradeoff, not an
   * oversight: this is the only way a contract reaches SIGNED
   * automatically, so if the webhook silently fails, the contract is stuck
   * showing SENT with no error anywhere in the UI. The mitigation is the
   * "🔄 Actualizar" button in ContratoResult.tsx (`getSignatureStatus`
   * below), which polls SignWell directly on demand and reaches the same
   * `markContractSigned` end state — so a human who notices a contract is
   * stuck can always unstick it by hand. Building a dedicated "webhook
   * failures" admin surface was judged out of scope until that manual
   * button proves insufficient in practice.
   */
  async handleSignWellWebhook(payload: any): Promise<{ received: boolean }> {
    const webhookId = process.env.SIGNWELL_WEBHOOK_ID;
    const event = payload?.event;
    const documentId = payload?.data?.object?.id;
    if (!webhookId) {
      this.logger.warn(
        'Webhook de SignWell recibido pero SIGNWELL_WEBHOOK_ID no está configurado — se ignora.',
      );
      return { received: false };
    }
    if (!event?.type || !event?.time || !event?.hash || !documentId) {
      this.logger.warn('Webhook de SignWell con forma inesperada, se ignora.');
      return { received: false };
    }

    // Los documentos enviados con la «API Application» (marca Megamont) llegan por su callback_url y SignWell
    // no documenta con qué clave firma ese hash: se acepta el id del webhook o el de la API Application.
    const claves = [webhookId, process.env.SIGNWELL_API_APPLICATION_ID].filter((c): c is string => !!c);
    const receivedHash = String(event.hash);
    const isValid = claves.some((clave) => {
      const expectedHash = createHmac('sha256', clave)
        .update(`${event.type}@${event.time}`)
        .digest('hex');
      return (
        expectedHash.length === receivedHash.length &&
        timingSafeEqual(Buffer.from(expectedHash), Buffer.from(receivedHash))
      );
    });
    if (!isValid) {
      // Los documentos enviados con la «API Application» (marca Megamont) llegan con un hash firmado con una
      // clave que SignWell no documenta (probado 2026-12-11: no es el id del webhook ni el de la API Application).
      // No se confía en el contenido del aviso: si el documento es de un contrato nuestro, se consulta su estado
      // directamente a SignWell con nuestra clave (misma lógica que el botón manual de «Comprobar firma»).
      const conocido = await this.prisma.salesContract.findFirst({
        where: { signwellDocumentId: documentId },
        select: { id: true, companyId: true, status: true },
      });
      if (!conocido) {
        this.logger.warn('Webhook de SignWell con hash inválido de un documento desconocido, se ignora.');
        return { received: false };
      }
      if (conocido.status !== 'SIGNED') {
        try {
          await this.getSignatureStatus(conocido.id, conocido.companyId);
        } catch (err: any) {
          this.logger.warn(`Webhook de SignWell: no se pudo confirmar el contrato ${conocido.id} con SignWell: ${err?.message ?? err}`);
        }
      }
      return { received: true };
    }

    if (event.type !== 'document_completed') {
      return { received: true };
    }

    const contract = await this.prisma.salesContract.findFirst({
      where: { signwellDocumentId: documentId },
      include: { template: true },
    });
    if (!contract) {
      this.logger.warn(
        `Webhook de SignWell: documento ${documentId} no corresponde a ningún contrato conocido.`,
      );
      return { received: true };
    }

    const pdfBuffer = await this.downloadSignWellCompletedPdf(documentId);
    if (!pdfBuffer) {
      this.logger.warn(
        `No se pudo descargar el PDF firmado de SignWell para el documento ${documentId}.`,
      );
      return { received: true };
    }

    await this.markContractSigned(contract, pdfBuffer);
    return { received: true };
  }

  /**
   * Shared by the webhook (above) and by a manual status refresh (below) —
   * both paths end up needing to do exactly the same thing once SignWell
   * confirms a document is done: save the signed PDF, log it in the
   * document history, mark the contract SIGNED, and push it to Drive.
   */
  private async markContractSigned(
    contract: {
      id: number;
      companyId: number;
      contractNumber: string | null;
      template: any;
    },
    pdfBuffer: Buffer,
  ): Promise<string | undefined> {
    const fileName = `${contract.id}_firmado_${Date.now()}.pdf`;
    await saveContractPdf(this.prisma, fileName, pdfBuffer);
    const publicPath = `/api/ventas/contratos/file/${fileName}`;

    await this.prisma.salesContractDocument.create({
      data: { contractId: contract.id, type: 'FIRMADO', filePath: publicPath },
    });
    await this.prisma.salesContract.update({
      where: { id: contract.id },
      data: { status: 'SIGNED', signedAt: new Date(), signwellStatus: 'Completed' },
    });
    return this.uploadToDriveIfConfigured(
      contract.template,
      contract.companyId,
      pdfBuffer,
      this.driveFileName(contract, 'firmado'),
    );
  }

  // ==================== SIGNWELL: CONSULTAR ESTADO A DEMANDA ====================

  /**
   * Manual "check status" (button in ContratoResult.tsx) — reads the live
   * status directly from SignWell instead of waiting on the webhook, which
   * may not be registered in every environment. If SignWell already reports
   * the document as completed but our own webhook never fired (e.g. no
   * public callback URL configured), this reaches the same end state
   * (`markContractSigned`) so the UI doesn't get stuck showing SENT forever.
   */
  async getSignatureStatus(contractId: number, companyId: number | null) {
    const where: any = { id: contractId };
    if (companyId) where.companyId = companyId;
    const contract = await this.prisma.salesContract.findFirst({
      where,
      include: { template: true },
    });
    if (!contract) throw new NotFoundException('Contrato no encontrado');
    if (!contract.signwellDocumentId) {
      throw new BadRequestException('Este contrato todavía no se ha enviado a firmar');
    }

    const apiKey = this.getSignWellKey();
    if (!apiKey)
      throw new BadRequestException(SIGNWELL_NO_CONECTADO);

    let response;
    try {
      response = await axios.get(
        `${SIGNWELL_API_BASE}/documents/${contract.signwellDocumentId}`,
        { headers: { 'X-Api-Key': apiKey } },
      );
    } catch (err: any) {
      const providerMessage = err.response?.data?.errors || err.response?.data?.message;
      this.logger.error(
        `No se pudo consultar el estado del contrato ${contractId} en SignWell: ${JSON.stringify(providerMessage ?? err.message)}`,
      );
      throw new BadRequestException(
        'No se pudo consultar el estado de la firma en SignWell. Inténtalo de nuevo en unos minutos.',
      );
    }

    const remoteStatus: string = response.data?.status || 'Unknown';
    const recipients = (response.data?.recipients || []).map((r: any) => ({
      name: r.name || null,
      email: r.email || null,
      status: r.status || null,
      bounced: !!r.bounced,
      bouncedDetails: r.bounced_details || null,
      // Mismo link que se devuelve al enviar (sendContract) — SignWell lo
      // sigue exponiendo aquí mientras el documento no esté firmado, así que
      // esto sirve para recuperarlo si se perdió el de la pantalla de envío.
      signingUrl: r.signing_url || null,
    }));

    let contractStatus = contract.status;
    let driveWarning: string | undefined;
    const isCompleted = remoteStatus === 'Completed' || remoteStatus === 'Manually completed';
    if (isCompleted && contract.status !== 'SIGNED') {
      const pdfBuffer = await this.downloadSignWellCompletedPdf(contract.signwellDocumentId);
      if (pdfBuffer) {
        driveWarning = await this.markContractSigned(contract, pdfBuffer);
        contractStatus = 'SIGNED';
      }
    } else if (!isCompleted) {
      await this.prisma.salesContract.update({
        where: { id: contract.id },
        data: { signwellStatus: remoteStatus },
      });
    }

    return {
      documentId: contract.signwellDocumentId,
      status: remoteStatus,
      contractStatus,
      recipients,
      driveWarning,
    };
  }

  /**
   * The completed PDF can take a few seconds to become available right
   * after the `document_completed` event fires (per SignWell's docs), so
   * this retries a handful of times with a short delay instead of assuming
   * it's ready on the first try.
   */
  private async downloadSignWellCompletedPdf(
    documentId: string,
  ): Promise<Buffer | null> {
    const apiKey = this.getSignWellKey();
    if (!apiKey) return null;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const response = await axios.get(
          `${SIGNWELL_API_BASE}/documents/${documentId}/completed_pdf`,
          {
            headers: { 'X-Api-Key': apiKey },
            responseType: 'arraybuffer',
          },
        );
        return Buffer.from(response.data);
      } catch (err) {
        if (attempt === 3) {
          this.logger.warn(
            `Descarga de completed_pdf falló tras reintentos para ${documentId}: ${(err as any).message}`,
          );
          return null;
        }
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
    return null;
  }

  // ==================== SIGNED DOCUMENT UPLOAD (manual fallback) ====================

  /**
   * Manual fallback for when the SignWell webhook isn't configured (e.g.
   * this environment has no public callback URL yet) or the document was
   * signed outside the system: whoever has the signed copy uploads it here
   * by hand. Saved locally, pushed to the template's Drive folder if
   * configured, and the contract is marked SIGNED — same end state the
   * webhook above reaches automatically.
   */
  async uploadSignedDocument(
    contractId: number,
    companyId: number | null,
    file: Express.Multer.File,
  ) {
    const where: any = { id: contractId };
    if (companyId) where.companyId = companyId;
    const contract = await this.prisma.salesContract.findFirst({
      where,
      include: { template: true },
    });
    if (!contract) throw new NotFoundException('Contrato no encontrado');
    if (!file) throw new BadRequestException('No se recibió ningún archivo');

    const fileName = `${contract.id}_firmado_${Date.now()}.pdf`;
    await saveContractPdf(this.prisma, fileName, file.buffer);

    const publicPath = `/api/ventas/contratos/file/${fileName}`;
    await this.prisma.salesContractDocument.create({
      data: { contractId, type: 'FIRMADO', filePath: publicPath },
    });
    await this.prisma.salesContract.update({
      where: { id: contractId },
      data: { status: 'SIGNED', signedAt: new Date() },
    });

    const driveWarning = await this.uploadToDriveIfConfigured(
      contract.template,
      contract.companyId,
      file.buffer,
      this.driveFileName(contract, 'firmado'),
    );

    return { success: true, filePath: publicPath, driveWarning };
  }

  /**
   * Sube un documento que ya existe (p. ej. un contrato firmado en PDF) sin pasar por una
   * plantilla ni por SignWell: se crea el documento del cliente (opcionalmente colgado de uno
   * de sus contratos) con el PDF adjunto. `firmado` lo deja en «Firmado»; si no, en «Listo».
   */
  async uploadDocument(
    companyId: number | null,
    createdBy: number,
    file: Express.Multer.File,
    dto: {
      salesClientId: number;
      agreementId?: number;
      titulo?: string;
      firmado?: boolean;
      tipo?: string;
      tipoOtro?: string;
    },
  ) {
    if (!companyId) throw new BadRequestException('Se requiere una empresa');
    if (!file) throw new BadRequestException('Elige el archivo PDF que quieres subir.');
    const esPdf =
      file.mimetype === 'application/pdf' ||
      file.originalname?.toLowerCase().endsWith('.pdf');
    if (!esPdf || file.buffer?.subarray(0, 4).toString() !== '%PDF') {
      throw new BadRequestException(
        'El archivo debe ser un PDF. Si tienes un Word, guárdalo como PDF antes de subirlo.',
      );
    }
    if (!dto.salesClientId) {
      throw new BadRequestException('Elige el cliente de este documento.');
    }
    const tipo = normalizarTipoDocumento(dto.tipo, dto.tipoOtro, true);
    if (!tipo.ok) throw new BadRequestException(tipo.mensaje);
    const cliente = await this.prisma.salesClient.findFirst({
      where: { id: dto.salesClientId, companyId },
      select: { id: true, name: true, email: true },
    });
    if (!cliente) throw new NotFoundException('Cliente no encontrado');
    if (dto.agreementId) {
      await this.assertContratoDelCliente(
        dto.agreementId,
        dto.salesClientId,
        companyId,
      );
    }

    const titulo = dto.titulo?.trim() || null;
    const firmado = dto.firmado !== false;
    const ahora = new Date();
    const creado = await this.prisma.salesContract.create({
      data: {
        templateId: null,
        clientName: cliente.name,
        clientEmail: cliente.email || '',
        fieldValues: titulo ? { titulo } : {},
        status: firmado ? 'SIGNED' : 'READY',
        signedAt: firmado ? ahora : null,
        documentType: tipo.tipo,
        documentTypeOther: tipo.otro,
        salesClientId: cliente.id,
        companyId,
        createdBy,
      },
    });
    const fileName = `${creado.id}_${firmado ? 'firmado' : 'subido'}_${Date.now()}.pdf`;
    await saveContractPdf(this.prisma, fileName, file.buffer);
    const publicPath = `/api/ventas/contratos/file/${fileName}`;
    await this.prisma.salesContractDocument.create({
      data: {
        contractId: creado.id,
        type: firmado ? 'FIRMADO' : 'GENERADO',
        filePath: publicPath,
      },
    });
    await this.prisma.salesContract.update({
      where: { id: creado.id },
      data: { generatedPdfPath: publicPath },
    });
    await this.vincularAContrato(creado.id, dto.agreementId);
    return this.getContract(creado.id, companyId);
  }

  /** Cambia el tipo de un documento ya guardado (p. ej. uno subido antes de que existieran los tipos). */
  async cambiarTipoDocumento(
    id: number,
    companyId: number | null,
    tipoRaw: unknown,
    otroRaw: unknown,
  ) {
    if (!companyId) throw new BadRequestException('Se requiere una empresa');
    const tipo = normalizarTipoDocumento(tipoRaw, otroRaw, true);
    if (!tipo.ok) throw new BadRequestException(tipo.mensaje);
    const doc = await this.prisma.salesContract.findFirst({
      where: { id, companyId },
      select: { id: true },
    });
    if (!doc) throw new NotFoundException('Documento no encontrado');
    await this.prisma.salesContract.update({
      where: { id },
      data: { documentType: tipo.tipo, documentTypeOther: tipo.otro },
    });
    return this.getContract(id, companyId);
  }

  /** ¿Está conectada la firma electrónica (SignWell)? Para avisar en pantalla antes de intentar enviar. */
  estadoFirmaElectronica() {
    const pruebas = entornoDePruebasFirma();
    return {
      signwellConfigurado: !!this.getSignWellKey(),
      // true = lo que se envíe NO tiene validez legal (documento de prueba de SignWell).
      modoPrueba: pruebas || process.env.SIGNWELL_TEST_MODE !== 'false',
      // Solo fuera de producción: únicas direcciones a las que se puede enviar.
      permitidosEnPruebas: pruebas ? correosPruebaPermitidos(process.env.CORREO_PRUEBA_PERMITIDOS) : [],
    };
  }

  // ==================== FILE ACCESS / DOCUMENT HISTORY ====================

  async getContractForFile(
    fileName: string,
    companyId: number | null,
  ): Promise<string> {
    const safeName = path.basename(fileName);
    const where: any = {
      OR: [
        { generatedPdfPath: { endsWith: `/${safeName}` } },
        { contractDocuments: { some: { filePath: { endsWith: `/${safeName}` } } } },
      ],
    };
    if (companyId) where.companyId = companyId;
    const contract = await this.prisma.salesContract.findFirst({ where });
    if (!contract) throw new NotFoundException('Archivo no encontrado');
    return safeName;
  }

  async listContractDocuments(contractId: number, companyId: number | null) {
    const where: any = { id: contractId };
    if (companyId) where.companyId = companyId;
    const contract = await this.prisma.salesContract.findFirst({ where });
    if (!contract) throw new NotFoundException('Contrato no encontrado');

    return this.prisma.salesContractDocument.findMany({
      where: { contractId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async deleteContract(id: number, companyId: number | null) {
    const where: any = { id };
    if (companyId) where.companyId = companyId;
    const contract = await this.prisma.salesContract.findFirst({
      where,
      include: { contractDocuments: { select: { filePath: true } } },
    });
    if (!contract) throw new NotFoundException('Contrato no encontrado');
    // Todos sus PDFs (cada regeneración y el firmado), no solo el último:
    // ahora viven en la base, no conviene dejarlos huérfanos.
    const fileNames = new Set(
      [contract.generatedPdfPath, ...contract.contractDocuments.map((d) => d.filePath)]
        .filter((p): p is string => !!p)
        .map((p) => path.basename(p)),
    );
    for (const fileName of fileNames) {
      await deleteContractPdf(this.prisma, fileName);
    }
    return this.prisma.salesContract.delete({ where: { id } });
  }
}
