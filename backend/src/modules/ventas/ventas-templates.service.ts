import {
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { TIPOS_DOCUMENTO } from './ventas-documento-tipos.const';
import { sucursalesDeColumna, validarSucursales } from './ventas-sucursales.util';
import * as path from 'path';
import * as fs from 'fs';
import axios from 'axios';
import JSZip from 'jszip';
import {
  TEMPLATES_DIR,
  CONTRACTS_DIR,
  saveTemplateDocx,
  loadTemplateDocx,
  deleteTemplateDocx,
} from './ventas-files.util';

@Injectable()
export class VentasTemplatesService {
  constructor(private readonly prisma: PrismaService) {
    if (!fs.existsSync(TEMPLATES_DIR))
      fs.mkdirSync(TEMPLATES_DIR, { recursive: true });
    if (!fs.existsSync(CONTRACTS_DIR))
      fs.mkdirSync(CONTRACTS_DIR, { recursive: true });
  }

  // ==================== TEMPLATES CRUD ====================

  async listTemplates(companyId: number | null) {
    const where = companyId ? { companyId } : {};
    return this.prisma.salesTemplate.findMany({
      where,
      include: { _count: { select: { fields: true, contracts: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getTemplate(id: number, companyId: number | null) {
    const where: any = { id };
    if (companyId) where.companyId = companyId;
    const template = await this.prisma.salesTemplate.findFirst({
      where,
      include: { fields: { orderBy: { order: 'asc' } } },
    });
    if (!template) throw new NotFoundException('Plantilla no encontrada');
    // Sucursales de la numeración: columna fuera del modelo de Prisma (ver sales-template-sucursales.schema.ts).
    return { ...template, numberingBranches: await this.leerSucursales(id) };
  }

  /** Sucursales de la numeración de la plantilla; lista vacía = usa su prefijo único. */
  async leerSucursales(templateId: number) {
    const filas = await this.prisma.$queryRaw<{ numberingBranches: unknown }[]>`
      SELECT "numberingBranches" FROM "SalesTemplate" WHERE "id" = ${templateId}`;
    return sucursalesDeColumna(filas[0]?.numberingBranches);
  }

  /** Tipo de documento de la plantilla: una clave de la lista o vacío (sin clasificar). */
  private tipoPlantilla(tipo: unknown): string | null {
    const t = typeof tipo === 'string' ? tipo.trim() : '';
    if (!t) return null;
    if (!TIPOS_DOCUMENTO.some((x) => x.key === t)) {
      throw new BadRequestException('El tipo de documento no es válido.');
    }
    return t;
  }

  async createTemplate(companyId: number | null, createdBy: number, dto: any) {
    if (!companyId) throw new BadRequestException('Se requiere una empresa');
    return this.prisma.salesTemplate.create({
      data: {
        name: dto.name,
        description: dto.description || null,
        driveUrl: dto.driveUrl || null,
        documentType: this.tipoPlantilla(dto.documentType),
        emailSubject: dto.emailSubject || null,
        emailBody: dto.emailBody || null,
        companyId,
        createdBy,
      },
    });
  }

  async updateTemplate(id: number, companyId: number | null, dto: any) {
    const where: any = { id };
    if (companyId) where.companyId = companyId;
    const template = await this.prisma.salesTemplate.findFirst({ where });
    if (!template) throw new NotFoundException('Plantilla no encontrada');

    const data: any = {};
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.driveUrl !== undefined) data.driveUrl = dto.driveUrl;
    if (dto.documentType !== undefined) data.documentType = this.tipoPlantilla(dto.documentType);
    if (dto.emailSubject !== undefined) data.emailSubject = dto.emailSubject;
    if (dto.emailBody !== undefined) data.emailBody = dto.emailBody;
    if (dto.numberingPrefix !== undefined) data.numberingPrefix = dto.numberingPrefix;
    if (dto.numberingDigits !== undefined) data.numberingDigits = dto.numberingDigits;
    if (dto.numberingNext !== undefined) data.numberingNext = dto.numberingNext;

    // La lista de sucursales se valida antes de tocar nada: si es inválida no se guarda ningún cambio.
    let sucursales: ReturnType<typeof sucursalesDeColumna> | null = null;
    if (dto.numberingBranches !== undefined) {
      const v = validarSucursales(dto.numberingBranches ?? []);
      if ('error' in v) throw new BadRequestException(v.error);
      sucursales = v.sucursales;
    }

    const actualizada = await this.prisma.salesTemplate.update({ where: { id }, data });
    if (sucursales) {
      await this.prisma.$executeRaw`
        UPDATE "SalesTemplate" SET "numberingBranches" = ${JSON.stringify(sucursales)}::jsonb WHERE "id" = ${id}`;
    }
    return actualizada;
  }

  async deleteTemplate(id: number, companyId: number | null) {
    const where: any = { id };
    if (companyId) where.companyId = companyId;
    const template = await this.prisma.salesTemplate.findFirst({ where });
    if (!template) throw new NotFoundException('Plantilla no encontrada');

    const contractCount = await this.prisma.salesContract.count({
      where: { templateId: id },
    });
    if (contractCount > 0) {
      throw new BadRequestException(
        'No se puede eliminar: tiene contratos asociados',
      );
    }

    await deleteTemplateDocx(this.prisma, template.docxPath);

    return this.prisma.salesTemplate.delete({ where: { id } });
  }

  // ==================== DRIVE DOWNLOAD ====================

  async downloadFromDrive(templateId: number, companyId: number | null) {
    const where: any = { id: templateId };
    if (companyId) where.companyId = companyId;
    const template = await this.prisma.salesTemplate.findFirst({ where });
    if (!template) throw new NotFoundException('Plantilla no encontrada');
    if (!template.driveUrl)
      throw new BadRequestException('No hay link de Drive configurado');

    const fileId = this.extractDriveFileId(template.driveUrl);
    if (!fileId)
      throw new BadRequestException(
        'Link de Drive no válido. Formatos aceptados: drive.google.com/file/d/{id}/view, drive.google.com/open?id={id}, docs.google.com/document/d/{id}/edit',
      );

    try {
      // Detect if it's a Google Doc (needs export) or a regular file (direct download)
      const isGoogleDoc =
        template.driveUrl.includes('/document/') ||
        template.driveUrl.includes('/spreadsheets/') ||
        template.driveUrl.includes('/presentation/');

      let buffer: Buffer;

      if (isGoogleDoc) {
        // Google Docs must be exported as .docx
        const exportUrl = `https://docs.google.com/document/d/${fileId}/export?format=docx`;
        const response = await axios.get(exportUrl, {
          responseType: 'arraybuffer',
          timeout: 60000,
          maxRedirects: 5,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          },
        });
        buffer = Buffer.from(response.data);
      } else {
        // Regular file — download directly
        const downloadUrl = `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t`;
        const response = await axios.get(downloadUrl, {
          responseType: 'arraybuffer',
          timeout: 60000,
          maxRedirects: 5,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          },
        });
        buffer = Buffer.from(response.data);
      }

      // Verify it's a valid .docx (ZIP signature: PK)
      if (buffer.length < 100) {
        throw new BadRequestException(
          'El archivo descargado es demasiado pequeño',
        );
      }
      if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
        throw new BadRequestException(
          'El archivo descargado no es un documento Word válido. Verifica que el link sea correcto y que el archivo esté compartido.',
        );
      }

      return this.saveDocx(templateId, buffer);
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException(
        `Error al descargar de Drive: ${err.message}`,
      );
    }
  }

  // Alternativa a "pegar un link de Drive": la persona sube el .docx
  // directamente desde su computadora, sin depender de que el archivo esté
  // compartido en Drive con el permiso correcto.
  async uploadDocx(
    templateId: number,
    companyId: number | null,
    file: Express.Multer.File,
  ) {
    if (!file) throw new BadRequestException('No se recibió ningún archivo');
    const where: any = { id: templateId };
    if (companyId) where.companyId = companyId;
    const template = await this.prisma.salesTemplate.findFirst({ where });
    if (!template) throw new NotFoundException('Plantilla no encontrada');

    const buffer = file.buffer;
    if (!buffer || buffer.length < 100) {
      throw new BadRequestException('El archivo subido es demasiado pequeño');
    }
    if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) {
      throw new BadRequestException(
        'El archivo no es un documento Word (.docx) válido',
      );
    }

    return this.saveDocx(templateId, buffer);
  }

  private async saveDocx(templateId: number, buffer: Buffer) {
    const previous = await this.prisma.salesTemplate.findUnique({
      where: { id: templateId },
      select: { docxPath: true },
    });
    const filePath = await saveTemplateDocx(this.prisma, templateId, buffer);

    await this.prisma.salesTemplate.update({
      where: { id: templateId },
      data: { docxPath: filePath },
    });
    // La versión anterior ya no la usa nadie: no dejarla ocupando la base.
    if (previous?.docxPath && previous.docxPath !== filePath) {
      await deleteTemplateDocx(this.prisma, previous.docxPath);
    }

    return {
      success: true,
      fileName: path.basename(filePath),
      filePath,
      size: buffer.length,
    };
  }

  private extractDriveFileId(url: string): string | null {
    // Handle various Drive URL formats
    const patterns = [
      /\/file\/d\/([a-zA-Z0-9_-]+)/,
      /id=([a-zA-Z0-9_-]+)/,
      /\/d\/([a-zA-Z0-9_-]+)/,
    ];
    for (const pattern of patterns) {
      const match = url.match(pattern);
      if (match) return match[1];
    }
    return null;
  }

  // ==================== VARIABLE DETECTION ====================

  async detectVariables(templateId: number, companyId: number | null) {
    const where: any = { id: templateId };
    if (companyId) where.companyId = companyId;
    const template = await this.prisma.salesTemplate.findFirst({ where });
    if (!template) throw new NotFoundException('Plantilla no encontrada');
    const docxBuffer = await loadTemplateDocx(this.prisma, template);
    if (!docxBuffer) {
      throw new BadRequestException(
        'La plantilla no tiene documento. Descárgalo de Drive o sube el .docx primero.',
      );
    }
    const zip = await JSZip.loadAsync(docxBuffer);

    // Extract plain text from all XML files (handles split runs)
    const allTexts: string[] = [];
    for (const [fileName, file] of Object.entries(zip.files)) {
      if (file.dir) continue;
      if (
        fileName === 'word/document.xml' ||
        fileName.startsWith('word/header') ||
        fileName.startsWith('word/footer')
      ) {
        const content = await file.async('string');
        // Texto plano por párrafo. Las etiquetas se quitan SIN dejar espacio: un marcador partido en dos
        // trozos de Word («[Contrato.» + «Dirección…]») debe leerse completo, no con espacios en medio
        // (así salían nombres de campo que luego no coincidían con el documento).
        const text = content
          .replace(/<\/w:p>/g, '\n')
          .replace(/<w:(?:tab|br|cr)\b[^>]*\/>/g, ' ')
          .replace(/<[^>]+>/g, '');
        allTexts.push(text);
      }
    }

    const fullText = allTexts.join('\n');
    const detected = new Set<string>();

    // Support both <<Variable>> and [Variable] formats. The bracket form also
    // allows the "namespaced" style some templates use, e.g.
    // [Contacts.Número de Identificación (Cédula/RUC)] — dots, accents,
    // parentheses and slashes, not just plain words with spaces.
    const regexDoubleAngle = /<<([A-Za-z_][A-Za-z0-9_]*)>>/g;
    const regexBrackets = /\[([A-Za-zÀ-ÿ_][A-Za-zÀ-ÿ0-9_ .()\/-]*)\]/g;

    let match;
    while ((match = regexDoubleAngle.exec(fullText)) !== null) {
      detected.add(match[1]);
    }
    while ((match = regexBrackets.exec(fullText)) !== null) {
      detected.add(match[1].trim());
    }

    return Array.from(detected).sort();
  }

  // ==================== FIELDS CRUD ====================

  async saveFields(
    templateId: number,
    companyId: number | null,
    fields: any[],
  ) {
    const where: any = { id: templateId };
    if (companyId) where.companyId = companyId;
    const template = await this.prisma.salesTemplate.findFirst({ where });
    if (!template) throw new NotFoundException('Plantilla no encontrada');

    await this.prisma.salesField.deleteMany({ where: { templateId } });

    const created = await Promise.all(
      fields.map((f, i) =>
        this.prisma.salesField.create({
          data: {
            templateId,
            variableName: f.variableName,
            label: f.label || f.variableName,
            fieldType: f.fieldType || 'TEXT',
            isRequired: f.isRequired !== false,
            isClientField: f.isClientField || false,
            defaultValue: f.defaultValue || null,
            dropdownOptions: f.dropdownOptions || [],
            allowMultiple: f.fieldType === 'DROPDOWN' ? !!f.allowMultiple : false,
            allowOther: f.fieldType === 'DROPDOWN' ? !!f.allowOther : false,
            tableConfig: f.fieldType === 'TABLE' ? f.tableConfig || null : null,
            clientPrompt: f.isClientField ? (f.clientPrompt || null) : null,
            clientFieldKey: f.clientFieldKey || null,
            order: f.order ?? i,
          },
        }),
      ),
    );

    return created;
  }

  getFilePath(fileName: string): string {
    return path.join(TEMPLATES_DIR, fileName);
  }

  getContractFilePath(fileName: string): string {
    return path.join(CONTRACTS_DIR, fileName);
  }
}
