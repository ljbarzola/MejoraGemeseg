import {
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { google } from 'googleapis';
import * as fs from 'fs';
import * as mammoth from 'mammoth';
import * as path from 'path';
import { PrismaService } from '../../../prisma/prisma.service';
import { extractDriveFolderId } from '../../../common/utils/drive-link.util';
import {
  ArchivoDrive,
  FilaResumenDrive,
  MAX_CARACTERES_DOCUMENTO,
  esCarpetaIgnorada,
  esLegible,
  htmlATexto,
  huellasDe,
  limpiarMarkdown,
  normalizarResumenes,
  repartirDocumentos,
  soloLoNuevo,
} from './mejora-continua.drive.util';

const MIME_CARPETA = 'application/vnd.google-apps.folder';
const MIME_DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
/** Topes para que una carpeta mal configurada (p. ej. todo Drive) no dispare cientos de consultas. */
const MAX_CARPETAS = 60;
const MAX_ARCHIVOS = 400;
const MINUTOS_CACHE = 10;

/** De dónde salen los documentos: Drive de verdad o un archivo de ejemplo (solo fuera de producción). */
interface FuenteDocumentos {
  listar(): Promise<ArchivoDrive[]>;
  texto(archivo: ArchivoDrive): Promise<string>;
}

/** Drive en SOLO LECTURA (scope `drive.readonly`): aunque el código lo intentara, Google rechazaría escribir. */
class FuenteDrive implements FuenteDocumentos {
  private readonly drive;

  constructor(private readonly carpetaRaiz: string) {
    const auth = new google.auth.GoogleAuth({
      credentials: credencialesDrive(),
      scopes: ['https://www.googleapis.com/auth/drive.readonly'],
    });
    this.drive = google.drive({ version: 'v3', auth });
  }

  async listar(): Promise<ArchivoDrive[]> {
    // Sin permiso sobre la carpeta, files.list responde «vacío» en vez de error: files.get sí lo delata (404).
    await this.drive.files.get({
      fileId: this.carpetaRaiz,
      fields: 'id',
      supportsAllDrives: true,
    });
    const salida: ArchivoDrive[] = [];
    const vistas = new Set<string>([this.carpetaRaiz]);
    let nivel = [{ id: this.carpetaRaiz, nombre: '' }];
    while (nivel.length > 0 && salida.length < MAX_ARCHIVOS) {
      const hijos = await Promise.all(nivel.map((c) => this.hijos(c.id)));
      const siguiente: typeof nivel = [];
      hijos.forEach((lista, i) => {
        for (const f of lista) {
          if (f.mimeType === MIME_CARPETA) {
            if (
              esCarpetaIgnorada(f.name) ||
              vistas.has(f.id) ||
              vistas.size >= MAX_CARPETAS
            )
              continue;
            vistas.add(f.id);
            siguiente.push({
              id: f.id,
              nombre: [nivel[i].nombre, f.name.trim()]
                .filter(Boolean)
                .join(' / '),
            });
          } else if (salida.length < MAX_ARCHIVOS) {
            salida.push({
              id: f.id,
              titulo: f.name.trim(),
              carpeta: nivel[i].nombre || '(raíz)',
              tipo: f.mimeType,
              modificado: f.modifiedTime,
            });
          }
        }
      });
      nivel = siguiente;
    }
    return salida;
  }

  private async hijos(id: string) {
    const salida: {
      id: string;
      name: string;
      mimeType: string;
      modifiedTime: string;
    }[] = [];
    let pageToken: string | undefined;
    do {
      const { data } = await this.drive.files.list({
        q: `'${id}' in parents and trashed = false`,
        fields: 'nextPageToken, files(id, name, mimeType, modifiedTime)',
        pageSize: 200,
        pageToken,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      });
      for (const f of data.files ?? []) {
        if (f.id && f.name && f.modifiedTime) {
          salida.push({
            id: f.id,
            name: f.name,
            mimeType: f.mimeType ?? '',
            modifiedTime: f.modifiedTime,
          });
        }
      }
      pageToken = data.nextPageToken ?? undefined;
    } while (pageToken);
    return salida;
  }

  async texto(a: ArchivoDrive): Promise<string> {
    if (a.tipo === MIME_DOCX) {
      const { data } = await this.drive.files.get(
        { fileId: a.id, alt: 'media', supportsAllDrives: true },
        { responseType: 'arraybuffer' },
      );
      const r = await mammoth.convertToHtml(
        { buffer: Buffer.from(data as unknown as ArrayBuffer) },
        {
          convertImage: mammoth.images.imgElement(() =>
            Promise.resolve({ src: '' }),
          ),
        },
      );
      return htmlATexto(r.value);
    }
    try {
      // Markdown conserva los enlaces (apps, webs, reels anotados); el texto simple los pierde.
      return limpiarMarkdown(await this.exportar(a.id, 'text/markdown'));
    } catch {
      // Con muchas imágenes, Google rechaza esa exportación por tamaño.
      return this.exportar(a.id, 'text/plain');
    }
  }

  private async exportar(fileId: string, mimeType: string): Promise<string> {
    const { data } = await this.drive.files.export(
      { fileId, mimeType },
      { responseType: 'text' },
    );
    return typeof data === 'string' ? data : '';
  }
}

/** Documentos de ejemplo para probar en local sin Drive: `[{ id, titulo, carpeta, tipo, modificado, texto }]`. */
class FuenteSimulada implements FuenteDocumentos {
  constructor(private readonly archivo: string) {}

  private leer() {
    return JSON.parse(
      fs.readFileSync(this.archivo, 'utf-8'),
    ) as (ArchivoDrive & { texto: string })[];
  }
  listar() {
    return Promise.resolve(
      this.leer().map(({ id, titulo, carpeta, tipo, modificado }) => ({
        id,
        titulo,
        carpeta,
        tipo,
        modificado,
      })),
    );
  }
  texto(a: ArchivoDrive) {
    return Promise.resolve(this.leer().find((x) => x.id === a.id)?.texto ?? '');
  }
}

function credencialesDrive(): Record<string, unknown> {
  const local = path.join(process.cwd(), 'google-service-account.json');
  if (fs.existsSync(local))
    return JSON.parse(fs.readFileSync(local, 'utf-8')) as Record<
      string,
      unknown
    >;
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON)
    return JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON) as Record<
      string,
      unknown
    >;
  throw new Error('Sin credenciales de Drive');
}

/**
 * Carpeta de Drive que el Agente de Mejora Continua usa como fuente de ideas. Para gastar pocos tokens, cada
 * documento se lee UNA vez: la rutina guarda un resumen corto y solo se vuelve a leer si el documento cambió.
 * La rutina nunca toca Drive ni recibe credenciales: el servidor lee y le entrega texto de ESA carpeta y nada más.
 */
@Injectable()
export class MejoraContinuaDriveService {
  private readonly logger = new Logger(MejoraContinuaDriveService.name);
  private listado: { archivos: ArchivoDrive[]; en: number } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  private fuente(): FuenteDocumentos | null {
    const simulado = process.env.MEJORA_CONTINUA_DRIVE_SIMULADO;
    if (simulado && process.env.NODE_ENV !== 'production')
      return new FuenteSimulada(simulado);
    const carpeta = extractDriveFolderId(
      process.env.MEJORA_CONTINUA_DRIVE_CARPETA ?? '',
    );
    if (!/^[A-Za-z0-9_-]{10,}$/.test(carpeta)) return null;
    return new FuenteDrive(carpeta);
  }

  private async archivos(
    fuente: FuenteDocumentos,
    refrescar: boolean,
  ): Promise<ArchivoDrive[]> {
    const guardado = this.listado;
    if (
      !refrescar &&
      guardado &&
      Date.now() - guardado.en < MINUTOS_CACHE * 60000
    )
      return guardado.archivos;
    const archivos = (await fuente.listar()).filter(
      (a) => esLegible(a) && !esCarpetaIgnorada(a.carpeta),
    );
    this.listado = { archivos, en: Date.now() };
    return archivos;
  }

  /** Índice de la carpeta: resúmenes ya guardados y qué documentos toca leer en esta corrida. */
  async indice(companyId: number | null) {
    let archivos: ArchivoDrive[];
    try {
      const fuente = this.fuente();
      if (!fuente)
        return {
          disponible: false,
          motivo: 'La carpeta de Drive no está configurada.',
        };
      archivos = await this.archivos(fuente, true);
    } catch (err) {
      this.logger.warn(
        `No se pudo leer la carpeta de Drive de Mejora continua: ${(err as Error).message}`,
      );
      return {
        disponible: false,
        motivo:
          'No se pudo abrir la carpeta de Drive. Revisa que esté compartida con la cuenta del servidor.',
      };
    }
    const filas = await this.prisma.$queryRawUnsafe<FilaResumenDrive[]>(
      `SELECT "archivoId", "resumen", "modificado" FROM "AgentDriveResumen"
        WHERE "companyId" IS NOT DISTINCT FROM $1::int`,
      companyId,
    );
    return { disponible: true, ...repartirDocumentos(archivos, filas) };
  }

  private async textoLimpio(
    fuente: FuenteDocumentos,
    archivo: ArchivoDrive,
  ): Promise<string> {
    const texto = await fuente.texto(archivo);
    return texto
      .replace(/\r/g, '')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /**
   * Texto de un documento. Solo si está dentro de la carpeta configurada: el id nunca abre otro archivo.
   * Si ya se había leído, entrega solo las líneas nuevas y el resumen anterior (`completo` lo evita).
   */
  async texto(companyId: number | null, id: string, parte = 1, todo = false) {
    try {
      const fuente = this.fuente();
      const archivo =
        fuente && (await this.archivos(fuente, false)).find((a) => a.id === id);
      if (!fuente || !archivo)
        throw new NotFoundException(
          'Ese documento no está en la carpeta configurada',
        );
      const entero = await this.textoLimpio(fuente, archivo);
      const [previo] = await this.prisma.$queryRawUnsafe<
        { resumen: string; huellas: string[] | null }[]
      >(
        `SELECT "resumen", "huellas" FROM "AgentDriveResumen"
          WHERE "companyId" IS NOT DISTINCT FROM $1::int AND "archivoId" = $2`,
        companyId,
        id,
      );
      const cambios =
        !todo && previo?.huellas?.length
          ? soloLoNuevo(entero, previo.huellas)
          : null;
      const completo = cambios ? cambios.texto : entero;
      const partes = Math.max(
        Math.ceil(completo.length / MAX_CARACTERES_DOCUMENTO),
        1,
      );
      const n = Math.min(Math.max(Math.trunc(parte) || 1, 1), partes);
      return {
        ...archivo,
        parte: n,
        partes,
        soloCambios: !!cambios,
        ...(cambios
          ? {
              resumenAnterior: previo.resumen,
              lineasQuitadas: cambios.quitadas,
            }
          : {}),
        texto: completo.slice(
          (n - 1) * MAX_CARACTERES_DOCUMENTO,
          n * MAX_CARACTERES_DOCUMENTO,
        ),
      };
    } catch (err) {
      if (err instanceof NotFoundException) throw err;
      this.logger.warn(
        `No se pudo leer el documento ${id} de Drive: ${(err as Error).message}`,
      );
      throw new ServiceUnavailableException(
        'No se pudo leer ese documento de Drive',
      );
    }
  }

  /** Guarda los resúmenes que hizo la rutina, con la fecha del documento que resumió (si cambia, se relee). */
  async guardarResumenes(
    companyId: number | null,
    body: Record<string, unknown>,
  ) {
    const fuente = this.fuente();
    if (!fuente)
      throw new NotFoundException('La carpeta de Drive no está configurada');
    let archivos: ArchivoDrive[];
    try {
      archivos = await this.archivos(fuente, true);
    } catch (err) {
      this.logger.warn(
        `No se pudo comprobar la carpeta de Drive: ${(err as Error).message}`,
      );
      throw new ServiceUnavailableException(
        'No se pudo comprobar la carpeta de Drive',
      );
    }
    const { validos, omitidos } = normalizarResumenes(body.resumenes, archivos);
    const huellas = await this.huellasLeidas(fuente, archivos, validos);
    for (const r of validos) {
      await this.prisma.$executeRawUnsafe(
        `INSERT INTO "AgentDriveResumen" ("companyId", "archivoId", "titulo", "resumen", "modificado", "huellas")
         VALUES ($1::int, $2, $3, $4, $5, $6::jsonb)
         ON CONFLICT (COALESCE("companyId", 0), "archivoId")
         DO UPDATE SET "titulo" = EXCLUDED."titulo", "resumen" = EXCLUDED."resumen",
                       "modificado" = EXCLUDED."modificado", "huellas" = EXCLUDED."huellas", "updatedAt" = NOW()`,
        companyId,
        r.id,
        r.titulo,
        r.resumen,
        r.modificado,
        JSON.stringify(huellas.get(r.id) ?? null),
      );
    }
    return { guardados: validos.length, omitidos };
  }

  /** Huellas de lo que la rutina leyó. Si el documento cambió mientras tanto, sin huellas: la próxima vez se lee entero. */
  private async huellasLeidas(
    fuente: FuenteDocumentos,
    archivos: ArchivoDrive[],
    validos: { id: string; modificado: string }[],
  ) {
    const salida = new Map<string, string[]>();
    const leidos = validos
      .map((r) =>
        archivos.find((a) => a.id === r.id && a.modificado === r.modificado),
      )
      .filter((a): a is ArchivoDrive => !!a);
    for (let i = 0; i < leidos.length; i += 5) {
      await Promise.all(
        leidos.slice(i, i + 5).map(async (a) => {
          try {
            salida.set(a.id, huellasDe(await this.textoLimpio(fuente, a)));
          } catch (err) {
            this.logger.warn(
              `Sin huellas del documento ${a.id}: ${(err as Error).message}`,
            );
          }
        }),
      );
    }
    return salida;
  }
}
