import { randomUUID } from 'crypto';
import { Injectable, Logger, BadRequestException } from '@nestjs/common';

import { PrismaService } from '../../../prisma/prisma.service';
import { google } from 'googleapis';
import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'stream';
import { extractDriveFolderId } from '../../../common/utils/drive-link.util';

const ALLOWED_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.txt'];

/** Prefijo de la clave en `StoredFile` de los adjuntos que no pudieron ir a Drive. */
export const PREFIJO_ADJUNTOS = 'sistemas/adjuntos/';

@Injectable()
export class SistemasDriveService {
  private readonly logger = new Logger(SistemasDriveService.name);
  private driveClient: any = null;

  constructor(private readonly prisma: PrismaService) {}

  private getDriveClient() {
    if (this.driveClient) return this.driveClient;

    const candidates = [
      path.join(process.cwd(), 'google-service-account.json'),
      path.join(__dirname, '..', '..', '..', '..', 'google-service-account.json'),
    ];

    let keyFile: any = null;
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        keyFile = JSON.parse(fs.readFileSync(candidate, 'utf-8'));
        break;
      }
    }

    if (!keyFile && process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
      keyFile = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
    }

    if (!keyFile) {
      throw new BadRequestException(
        'Google Drive no está configurado. Coloca google-service-account.json o define GOOGLE_SERVICE_ACCOUNT_JSON.',
      );
    }

    // La carpeta configurada para adjuntos de Sistemas debe vivir dentro de
    // una Unidad compartida (Shared Drive) — una cuenta de servicio no tiene
    // cuota propia y no puede crear archivos en una carpeta normal de "Mi
    // unidad", sin importar los permisos que se le den ahí (ver
    // https://developers.google.com/workspace/drive/api/guides/about-shareddrives).
    // Se evaluó domain-wide delegation (impersonar a un usuario real, mismo
    // mecanismo que GmailMailService) como alternativa, pero se descartó:
    // no se puede limitar a un solo usuario, así que habría dejado a la
    // cuenta de servicio con acceso de lectura/escritura total al Drive de
    // cualquier persona del dominio con solo cambiar el `subject`.
    const auth = new google.auth.GoogleAuth({
      credentials: keyFile,
      scopes: ['https://www.googleapis.com/auth/drive'],
    });
    this.driveClient = google.drive({ version: 'v3', auth });
    return this.driveClient;
  }

  async getDriveConfig(companyId: number) {
    if (!companyId) return null;
    return this.prisma.sistemasDriveConfig.findUnique({
      where: { companyId },
    });
  }

  async saveDriveConfig(companyId: number, driveFolderId: string) {
    if (!companyId) {
      throw new BadRequestException(
        'Elige la empresa a la que pertenece esta carpeta de capturas.',
      );
    }
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { id: true },
    });
    if (!company) {
      throw new BadRequestException('Empresa no encontrada.');
    }
    const sanitized = extractDriveFolderId(driveFolderId);
    // Igual que en DriveService.saveConfig: se guarda el ID (para las
    // llamadas a Drive) y aparte el texto tal como lo pegó la persona, para
    // mostrárselo igual la próxima vez.
    const rawLink = driveFolderId?.trim() || null;
    return this.prisma.sistemasDriveConfig.upsert({
      where: { companyId },
      update: { driveFolderId: sanitized, driveFolderLink: rawLink },
      create: { companyId, driveFolderId: sanitized, driveFolderLink: rawLink },
    });
  }

  async testConnection(driveFolderId: string) {
    try {
      const drive = this.getDriveClient();
      const res = await drive.files.get({
        fileId: extractDriveFolderId(driveFolderId),
        fields: 'id, name, mimeType',
        supportsAllDrives: true,
      });
      return {
        success: true,
        message: `Conexión exitosa con la carpeta "${res.data.name}"`,
        folderName: res.data.name,
      };
    } catch (err: any) {
      return {
        success: false,
        message: `Error al conectar: ${err.message}`,
      };
    }
  }

  /**
   * Guarda el adjunto de «Reportar a Sistemas». NUNCA falla por falta de configuración (2026-12-18):
   *  1. Si la empresa tiene su carpeta de Drive, va ahí.
   *  2. Si no, va a la carpeta de Sistemas de Gemeseg, en una subcarpeta con el nombre de la empresa.
   *  3. Si tampoco se puede (sin carpeta, sin credenciales de Drive o Drive falla), se guarda en la base
   *     (`StoredFile`) y se abre con /api/sistemas/adjuntos/<código>. Solo un archivo no permitido da error.
   */
  async uploadFile(companyId: number | null, file: Express.Multer.File): Promise<{ url: string; nombre: string }> {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      throw new BadRequestException(
        `Tipo de archivo no permitido (${ext || 'sin extensión'}). Permitidos: ${ALLOWED_EXTENSIONS.join(', ')}`,
      );
    }

    try {
      const propia = companyId
        ? await this.prisma.sistemasDriveConfig.findUnique({ where: { companyId } })
        : null;
      if (propia) {
        return await this.subirADrive(extractDriveFolderId(propia.driveFolderId), file);
      }
      const gemeseg = await this.prisma.company.findFirst({ where: { slug: 'gemeseg' }, select: { id: true } });
      const carpetaGemeseg = gemeseg
        ? await this.prisma.sistemasDriveConfig.findUnique({ where: { companyId: gemeseg.id } })
        : null;
      if (carpetaGemeseg && gemeseg && gemeseg.id !== companyId) {
        const empresa = companyId
          ? await this.prisma.company.findUnique({ where: { id: companyId }, select: { name: true } })
          : null;
        const drive = this.getDriveClient();
        const padre = extractDriveFolderId(carpetaGemeseg.driveFolderId);
        const subcarpeta = await this.subcarpetaPorNombre(drive, padre, empresa?.name ?? 'Sin empresa');
        return await this.subirADrive(subcarpeta, file);
      }
    } catch (err) {
      this.logger.warn(`Adjunto de Sistemas: no se pudo subir a Drive (${(err as Error).message}); se guarda en la base.`);
    }
    return this.guardarEnBase(file);
  }

  private async subirADrive(folderId: string, file: Express.Multer.File): Promise<{ url: string; nombre: string }> {
    const drive = this.getDriveClient();
    const res = await drive.files.create({
      requestBody: { name: file.originalname, parents: [folderId] },
      media: { mimeType: file.mimetype, body: Readable.from(file.buffer) },
      fields: 'id',
      supportsAllDrives: true,
    });
    const id = res.data.id as string;
    const url = `https://drive.google.com/file/d/${id}/view`;
    this.logger.log(`Archivo subido a Drive: ${file.originalname} → ${url}`);
    return { url, nombre: file.originalname };
  }

  /** La subcarpeta con el nombre de la empresa dentro de la carpeta padre; la crea si no existe. */
  private async subcarpetaPorNombre(drive: any, padreId: string, nombre: string): Promise<string> {
    const limpio = nombre.replace(/[\\/'"]/g, ' ').trim() || 'Sin empresa';
    const existente = await drive.files.list({
      q: `'${padreId}' in parents and mimeType = 'application/vnd.google-apps.folder' and name = '${limpio}' and trashed = false`,
      fields: 'files(id)',
      pageSize: 1,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    const id = existente.data.files?.[0]?.id as string | undefined;
    if (id) return id;
    const creada = await drive.files.create({
      requestBody: { name: limpio, mimeType: 'application/vnd.google-apps.folder', parents: [padreId] },
      fields: 'id',
      supportsAllDrives: true,
    });
    return creada.data.id as string;
  }

  private async guardarEnBase(file: Express.Multer.File): Promise<{ url: string; nombre: string }> {
    const ext = path.extname(file.originalname).toLowerCase();
    const archivo = `${randomUUID()}${ext}`;
    await this.prisma.storedFile.create({
      data: {
        key: `${PREFIJO_ADJUNTOS}${archivo}`,
        data: new Uint8Array(file.buffer),
        contentType: file.mimetype || 'application/octet-stream',
        size: file.buffer.length,
      },
    });
    this.logger.log(`Adjunto de Sistemas guardado en la base: ${file.originalname} → ${archivo}`);
    return { url: `/api/sistemas/adjuntos/${archivo}`, nombre: file.originalname };
  }
}
