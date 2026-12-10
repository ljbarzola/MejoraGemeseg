import { BadRequestException, Logger } from '@nestjs/common';
import { google } from 'googleapis';
import * as fs from 'fs';
import * as path from 'path';
import { ErrorLecturaDrive, ESPERA_REAL, Limitador, conReintentos } from './drive-reintentos';

/**
 * Cliente de Drive EXCLUSIVO de la lectura de carpetas del padrón (2026-12-09, reforzado 2026-12-10).
 *
 * Garantías de que NO puede escribir ni modificar nada en Drive (revisadas línea por línea, ver el informe):
 *  1. Pide el scope `https://www.googleapis.com/auth/drive.readonly` (SCOPE_SOLO_LECTURA): aunque el código intentara crear,
 *     mover, renombrar, compartir, cambiar permisos o metadatos, o borrar, Google rechazaría la llamada.
 *  2. La ÚNICA llamada a la API de Google de todo el archivo es `drive.files.list` (en `LectorDriveSoloLectura.pedirPagina`). No existe
 *     `create`, `update`, `delete`, `copy`, `emptyTrash`, `permissions.*`, `files.get`, `files.export` ni `alt=media`.
 *  3. El cliente de googleapis es privado y no se entrega a nadie: el resto del código solo puede llamar a `listar` y
 *     `listarHijos`, que arman la consulta aquí mismo. El id de la carpeta se valida contra una lista cerrada de
 *     caracteres antes de entrar en la consulta (no se puede colar otra condición).
 *  4. Solo se piden nombres y metadatos mínimos: `id, name, mimeType, modifiedTime` (nunca `permissions`, `owners`,
 *     `webViewLink`, `size`, `md5`, contenido…).
 */
export interface ElementoDrive {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime: string | null;
}

export interface HijosDeCarpeta {
  carpetas: ElementoDrive[];
  archivos: ElementoDrive[];
}

export interface LectorDrive {
  /** Hijos directos de una carpeta: solo carpetas o solo archivos (sin papelera). */
  listar(parentId: string, que: 'carpetas' | 'archivos'): Promise<ElementoDrive[]>;
  /** Carpetas y archivos hijos de una carpeta en UNA consulta (la mitad de llamadas que pedir cada tipo por separado). */
  listarHijos(parentId: string): Promise<HijosDeCarpeta>;
  /** Consultas hechas a Drive (cada página cuenta). */
  readonly llamadas: number;
  /** Reintentos por límite de consultas o fallos de Drive, y tiempo esperado por ellos. */
  readonly reintentos: number;
  readonly esperaTotalMs: number;
  /** De dónde se lee. */
  readonly origen: 'DRIVE' | 'SIMULADO';
}

export const SCOPE_SOLO_LECTURA = 'https://www.googleapis.com/auth/drive.readonly';
const MIME_CARPETA = 'application/vnd.google-apps.folder';
const CAMPOS_MINIMOS = 'nextPageToken, files(id, name, mimeType, modifiedTime)';
/** Consultas en vuelo a la vez, como máximo, para no pasar el límite por usuario de Drive. */
export const CONCURRENCIA_DRIVE = 6;

function cargarCredenciales(): Record<string, unknown> {
  const candidatos = [path.join(process.cwd(), 'google-service-account.json'), path.join(__dirname, '..', '..', '..', '..', '..', 'google-service-account.json')];
  for (const c of candidatos) if (fs.existsSync(c)) return JSON.parse(fs.readFileSync(c, 'utf-8'));
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) return JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
  throw new BadRequestException('Google Drive no está configurado en este servidor, así que no se puede leer la carpeta de personal.');
}

interface PaginaDrive {
  files: ElementoDrive[];
  siguiente: string | undefined;
}

/** Paginación (`pageToken`), reintentos con espera, límite de concurrencia y conteo; lo único que cambia entre real y simulado es `pedirPagina`. */
abstract class LectorBase implements LectorDrive {
  abstract readonly origen: 'DRIVE' | 'SIMULADO';
  protected readonly logger = new Logger('LecturaDrive');
  private n = 0;
  private r = 0;
  private espera = 0;
  private readonly limitador = new Limitador(CONCURRENCIA_DRIVE);

  protected constructor(
    private readonly baseMs: number,
    private readonly topeMs: number,
    private readonly maxIntentos: number,
    private readonly esperar: (ms: number) => Promise<void> = ESPERA_REAL,
  ) {}

  get llamadas() {
    return this.n;
  }
  get reintentos() {
    return this.r;
  }
  get esperaTotalMs() {
    return this.espera;
  }

  protected abstract pedirPagina(parentId: string, filtro: 'carpetas' | 'archivos' | 'todo', pageToken: string | undefined): Promise<PaginaDrive>;

  private async todo(parentId: string, filtro: 'carpetas' | 'archivos' | 'todo'): Promise<ElementoDrive[]> {
    if (!/^[A-Za-z0-9_-]{10,}$/.test(parentId)) throw new BadRequestException('El enlace de la carpeta no es válido.');
    const salida: ElementoDrive[] = [];
    let pageToken: string | undefined;
    do {
      const token = pageToken;
      const pagina = await this.limitador.ejecutar(() =>
        conReintentos(
          async () => {
            this.n++;
            return this.pedirPagina(parentId, filtro, token);
          },
          {
            maxIntentos: this.maxIntentos,
            baseMs: this.baseMs,
            topeMs: this.topeMs,
            esperar: async (ms) => {
              this.espera += ms;
              await this.esperar(ms);
            },
            alReintentar: ({ intento, tipo, esperaMs }) => {
              this.r++;
              this.logger.warn(`Drive pidió esperar (${tipo}); reintento ${intento} en ${esperaMs} ms`);
            },
          },
        ),
      );
      salida.push(...pagina.files);
      pageToken = pagina.siguiente;
    } while (pageToken);
    return salida;
  }

  listar(parentId: string, que: 'carpetas' | 'archivos') {
    return this.todo(parentId, que);
  }

  async listarHijos(parentId: string): Promise<HijosDeCarpeta> {
    const todos = await this.todo(parentId, 'todo');
    const carpetas: ElementoDrive[] = [];
    const archivos: ElementoDrive[] = [];
    for (const x of todos) (x.mimeType === MIME_CARPETA ? carpetas : archivos).push(x);
    return { carpetas, archivos };
  }
}

export class LectorDriveSoloLectura extends LectorBase {
  readonly origen = 'DRIVE' as const;
  private readonly drive;

  constructor() {
    super(1000, 32_000, 6);
    const auth = new google.auth.GoogleAuth({ credentials: cargarCredenciales(), scopes: [SCOPE_SOLO_LECTURA] });
    this.drive = google.drive({ version: 'v3', auth });
  }

  protected async pedirPagina(parentId: string, filtro: 'carpetas' | 'archivos' | 'todo', pageToken: string | undefined): Promise<PaginaDrive> {
    const condicion = filtro === 'carpetas' ? ` and mimeType = '${MIME_CARPETA}'` : filtro === 'archivos' ? ` and mimeType != '${MIME_CARPETA}'` : '';
    // ÚNICA llamada a Google de este archivo: files.list (lectura).
    const res = await this.drive.files.list({
      q: `'${parentId}' in parents and trashed = false${condicion}`,
      fields: CAMPOS_MINIMOS,
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    const files: ElementoDrive[] = [];
    for (const f of res.data.files ?? []) {
      if (f.id && f.name) files.push({ id: f.id, name: f.name, mimeType: f.mimeType ?? '', modifiedTime: f.modifiedTime ?? null });
    }
    return { files, siguiente: res.data.nextPageToken ?? undefined };
  }
}

// ───────────────────────────── Simulación (solo local) ─────────────────────────────

/** Árbol de ejemplo para probar en local sin Drive (archivo JSON plano: `{ rootId, adminRootId?, nodos: [...] }`). */
export interface NodoSimulado {
  id: string;
  name: string;
  parentId: string;
  carpeta: boolean;
  modifiedTime?: string;
  mimeType?: string;
  /** Simula una carpeta a la que la cuenta de servicio no tiene acceso (403 de permisos). */
  denegado?: boolean;
}
export interface ArbolSimulado {
  rootId: string;
  adminRootId?: string;
  nodos: NodoSimulado[];
}

export interface OpcionesSimulacion {
  /** % de consultas que responden 429 (se reintentan). */
  porcentaje429?: number;
  /** % de consultas que responden 503. */
  porcentaje503?: number;
  /** Latencia simulada por consulta (ms). */
  latenciaMs?: number;
  /** Elementos por página (para probar `pageToken`). */
  tamanoPagina?: number;
  semilla?: number;
}

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class LectorDriveSimulado extends LectorBase {
  readonly origen = 'SIMULADO' as const;
  private readonly hijos = new Map<string, NodoSimulado[]>();
  private readonly porId = new Map<string, NodoSimulado>();
  private readonly azar: () => number;

  constructor(
    arbol: ArbolSimulado,
    private readonly sim: OpcionesSimulacion = {},
  ) {
    // Esperas mínimas: lo que se prueba es la lógica de reintento, no el reloj.
    super(2, 20, 6);
    for (const x of arbol.nodos) {
      this.porId.set(x.id, x);
      const l = this.hijos.get(x.parentId);
      if (l) l.push(x);
      else this.hijos.set(x.parentId, [x]);
    }
    this.azar = mulberry32(sim.semilla ?? 12345);
  }

  protected async pedirPagina(parentId: string, filtro: 'carpetas' | 'archivos' | 'todo', pageToken: string | undefined): Promise<PaginaDrive> {
    if (this.sim.latenciaMs) await new Promise((r) => setTimeout(r, this.sim.latenciaMs));
    const dado = this.azar() * 100;
    const p429 = this.sim.porcentaje429 ?? 0;
    const p503 = this.sim.porcentaje503 ?? 0;
    if (dado < p429) throw Object.assign(new Error('Rate Limit Exceeded (simulado)'), { response: { status: 429, headers: {} } });
    if (dado < p429 + p503) throw Object.assign(new Error('Backend Error (simulado)'), { response: { status: 503, headers: {} } });
    const padre = this.porId.get(parentId);
    if (padre?.denegado) throw Object.assign(new Error('The caller does not have permission (simulado)'), { response: { status: 403, data: { error: { errors: [{ reason: 'forbidden' }] } } } });
    const todos = (this.hijos.get(parentId) ?? []).filter((x) => (filtro === 'carpetas' ? x.carpeta : filtro === 'archivos' ? !x.carpeta : true));
    const tam = this.sim.tamanoPagina ?? 1000;
    const desde = pageToken ? Number(pageToken) : 0;
    const trozo = todos.slice(desde, desde + tam);
    return {
      files: trozo.map((x) => ({ id: x.id, name: x.name, mimeType: x.carpeta ? MIME_CARPETA : (x.mimeType ?? 'application/pdf'), modifiedTime: x.modifiedTime ?? null })),
      siguiente: desde + tam < todos.length ? String(desde + tam) : undefined,
    };
  }
}

/**
 * La simulación SOLO se activa fuera de producción y con `DRIVE_LECTURA_SIMULADA=true`. Lee el árbol de
 * `DRIVE_LECTURA_FIXTURE` (por defecto `backend/test/fixtures/drive-padron-ejemplo.json`). Nunca llama a Google.
 * Para pruebas de volumen: `DRIVE_LECTURA_SIM_429` y `DRIVE_LECTURA_SIM_503` (% de consultas que fallan),
 * `DRIVE_LECTURA_SIM_LATENCIA_MS` y `DRIVE_LECTURA_SIM_PAGINA` (elementos por página).
 */
export function lecturaSimuladaActiva(): boolean {
  return process.env.DRIVE_LECTURA_SIMULADA === 'true' && process.env.NODE_ENV !== 'production';
}

export function opcionesSimulacionDeEntorno(): OpcionesSimulacion {
  const num = (v: string | undefined) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);
  return {
    porcentaje429: num(process.env.DRIVE_LECTURA_SIM_429),
    porcentaje503: num(process.env.DRIVE_LECTURA_SIM_503),
    latenciaMs: num(process.env.DRIVE_LECTURA_SIM_LATENCIA_MS),
    tamanoPagina: num(process.env.DRIVE_LECTURA_SIM_PAGINA),
  };
}

export function cargarArbolSimulado(): ArbolSimulado {
  const archivo = process.env.DRIVE_LECTURA_FIXTURE || path.join(process.cwd(), 'test', 'fixtures', 'drive-padron-ejemplo.json');
  if (!fs.existsSync(archivo)) throw new BadRequestException('Falta el archivo de ejemplo de la lectura de Drive simulada.');
  return JSON.parse(fs.readFileSync(archivo, 'utf-8')) as ArbolSimulado;
}

export { ErrorLecturaDrive };
