import { BadRequestException, Injectable, InternalServerErrorException, Logger, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../../../prisma/prisma.service';
import { extractDriveFolderId } from '../../../common/utils/drive-link.util';
import {
  ArbolSimulado,
  ErrorLecturaDrive,
  LectorDrive,
  LectorDriveSimulado,
  LectorDriveSoloLectura,
  cargarArbolSimulado,
  lecturaSimuladaActiva,
  opcionesSimulacionDeEntorno,
} from './drive-solo-lectura.client';
import {
  AnalisisLectura,
  AreaOrg,
  CarpetaAnalisis,
  DocumentoLeido,
  PersonaAnalisis,
  analizarLectura,
  documentosDeArchivos,
  emparejarCarpetas,
} from './padron.util';

const SIN_ACENTOS = (t: string) =>
  (t ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

/** Si un trabajador no da señales en este tiempo, otro puede tomar la lectura y seguir donde quedó. */
const SIN_LATIDO_MS = Number(process.env.DRIVE_LECTURA_SIN_LATIDO_MS) || 30_000;
/** Cuántas carpetas de personas se leen a la vez (el cliente además limita las consultas en vuelo). */
const LOTE_CARPETAS = 12;
const PARALELO = 6;
/** Hasta dónde se baja dentro de la carpeta de una persona (1 = sus subcarpetas, 2 = las de esas, 3 = una más). */
export const MAX_PROFUNDIDAD = 3;
export const MAX_SUBCARPETAS = 80;
export const MAX_ARCHIVOS = 600;
/** Si tantas carpetas seguidas fallan por límite o caída de Drive, se detiene la lectura (se puede retomar). */
const MAX_FALLOS_SEGUIDOS = 12;

export interface ResumenLectura {
  /** Personal de seguridad activo con / sin carpeta emparejada. */
  conCarpeta: number;
  sinCarpeta: number;
  /** Nombres de quienes no tienen carpeta (hasta 50). */
  sinCarpetaNombres: string[];
  /** Carpetas de Drive que no se pudieron emparejar con nadie (hasta 50). */
  carpetasSinPersona: string[];
  /** Carpetas que podían ser de alguien que no tiene carpeta, pero no se emparejaron por dudas. */
  ambiguas: { carpeta: string; personas: string[] }[];
  /** Personas con carpeta pero con documentos clave faltantes: cuántas por tipo. */
  faltantes: Record<string, number>;
  /** Conteos de lo que está bien y mal (ver `AnalisisLectura.resumen`); el detalle sale de `GET drive/detalle`. */
  todoBien: number;
  conProblemas: number;
  carpetasEnDrive: number;
  huerfanas: number;
  duplicadas: number;
  entidadDistinta: number;
  sinAsignacion: number;
  nombreDistinto: number;
  cedulaDistinta: number;
  cedulaMalEscrita: number;
  vacias: number;
  sinAcceso: number;
  faltanDocumentos: number;
  administrativos: { conCarpeta: number; sinCarpeta: number };
  /** Carpetas de entidad que no se pudieron abrir (permiso o fallo de Drive). */
  entidadesSinAcceso: string[];
}

export interface EstadoLectura {
  id: number;
  estado: 'EN_CURSO' | 'LISTA' | 'ERROR';
  completa: boolean;
  fase: string | null;
  iniciadaEn: Date;
  terminadaEn: Date | null;
  carpetasTotal: number;
  carpetasLeidas: number;
  carpetasSinCambios: number;
  carpetasConError: number;
  llamadasDrive: number;
  reintentos: number;
  /** Veces que un trabajador tomó esta lectura (más de 1 = se retomó tras un corte). */
  tramos: number;
  personasTotal: number;
  conCarpeta: number;
  sinCarpeta: number;
  resumen: ResumenLectura | null;
  error: string | null;
  origen: 'DRIVE' | 'SIMULADO';
}

interface CarpetaEnumerada {
  folderId: string;
  nombre: string;
  origen: 'PUBLICA' | 'PRIVADA' | 'SIN_ASIGNAR' | 'ADMINISTRATIVO';
  entidadNombre: string | null;
  entidadFolderId: string | null;
  modificadoEn: string | null;
}

export interface SubcarpetaGuardada {
  id: string;
  parentId: string;
  nombre: string;
  /** Ruta legible desde la carpeta de la persona, p. ej. «Contratos/2025». */
  ruta: string;
  profundidad: number;
  modificadoEn: string | null;
  /** No se pudo abrir (permiso o fallo de Drive). */
  error?: boolean;
}
export type DocumentoDeCarpeta = DocumentoLeido & { carpetaId: string; ruta: string };

export interface LecturaDeCarpeta {
  documentos: DocumentoDeCarpeta[];
  subcarpetas: SubcarpetaGuardada[];
  truncada: boolean;
}

const mismaHora = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && new Date(a).getTime() === new Date(b).getTime();
const firmaLectura = (docs: DocumentoDeCarpeta[], subs: SubcarpetaGuardada[]) =>
  JSON.stringify([docs.map((d) => `${d.id}:${d.modificadoEn ?? ''}`).sort(), subs.map((s) => `${s.id}:${s.modificadoEn ?? ''}`).sort()]);

/**
 * Lee la carpeta de UNA persona y baja por sus subcarpetas (con límite de profundidad, de subcarpetas y de archivos).
 * Es incremental de verdad: lista siempre la carpeta de la persona (1 consulta; trae a la vez sus archivos y los datos de
 * modificación de sus subcarpetas) y solo vuelve a abrir una subcarpeta si es nueva o su fecha de modificación cambió; si
 * no cambió, reutiliza lo que ya se guardó de ella. Con `previo = null` lee todo de cero.
 * Solo nombres y metadatos; nada de esto escribe en Drive (el lector solo sabe listar).
 */
export async function leerCarpetaPersona(lector: LectorDrive, folderId: string, previo: { documentos: DocumentoDeCarpeta[]; subcarpetas: SubcarpetaGuardada[] } | null): Promise<LecturaDeCarpeta> {
  const raiz = await lector.listarHijos(folderId); // si falla aquí, falla la persona (se informa con su motivo)
  const documentos: DocumentoDeCarpeta[] = documentosDeArchivos(raiz.archivos).map((d) => ({ ...d, carpetaId: folderId, ruta: '' }));
  const subcarpetas: SubcarpetaGuardada[] = [];
  let truncada = false;
  const antes = new Map((previo?.subcarpetas ?? []).map((s) => [s.id, s]));
  const hijosPrevios = new Map<string, SubcarpetaGuardada[]>();
  for (const s of previo?.subcarpetas ?? []) hijosPrevios.set(s.parentId, [...(hijosPrevios.get(s.parentId) ?? []), s]);

  const cola = raiz.carpetas.map((c) => ({ id: c.id, parentId: folderId, nombre: c.name, ruta: c.name, profundidad: 1, modificadoEn: c.modifiedTime }));
  while (cola.length) {
    const s = cola.shift()!;
    if (subcarpetas.length >= MAX_SUBCARPETAS) {
      truncada = true;
      break;
    }
    const previa = antes.get(s.id);
    if (previa && !previa.error && mismaHora(previa.modificadoEn, s.modificadoEn)) {
      // Sin cambios: se copia lo guardado de esta subcarpeta y de todo lo que cuelga de ella.
      const ids = new Set<string>([s.id]);
      const pila = [s.id];
      const copiadas: SubcarpetaGuardada[] = [{ ...previa, parentId: s.parentId, nombre: s.nombre, ruta: s.ruta, profundidad: s.profundidad, modificadoEn: s.modificadoEn }];
      while (pila.length) {
        const id = pila.pop()!;
        for (const h of hijosPrevios.get(id) ?? []) {
          ids.add(h.id);
          pila.push(h.id);
          copiadas.push(h);
        }
      }
      subcarpetas.push(...copiadas);
      documentos.push(...(previo?.documentos ?? []).filter((d) => ids.has(d.carpetaId)));
      continue;
    }
    const registro: SubcarpetaGuardada = { id: s.id, parentId: s.parentId, nombre: s.nombre, ruta: s.ruta, profundidad: s.profundidad, modificadoEn: s.modificadoEn };
    try {
      const h = await lector.listarHijos(s.id);
      documentos.push(...documentosDeArchivos(h.archivos).map((d) => ({ ...d, carpetaId: s.id, ruta: s.ruta })));
      if (s.profundidad < MAX_PROFUNDIDAD) {
        for (const c of h.carpetas) cola.push({ id: c.id, parentId: s.id, nombre: c.name, ruta: `${s.ruta}/${c.name}`, profundidad: s.profundidad + 1, modificadoEn: c.modifiedTime });
      } else if (h.carpetas.length) {
        truncada = true; // hay carpetas más abajo del límite de profundidad
      }
    } catch (err) {
      if (err instanceof ErrorLecturaDrive && (err.tipo === 'SIN_ACCESO' || err.tipo === 'NO_EXISTE')) {
        registro.error = true;
        truncada = true;
      } else {
        throw err; // límite o caída de Drive: la persona queda pendiente y se reintenta
      }
    }
    subcarpetas.push(registro);
    if (documentos.length > MAX_ARCHIVOS) {
      documentos.length = MAX_ARCHIVOS;
      truncada = true;
      break;
    }
  }
  return { documentos, subcarpetas, truncada };
}

async function enParalelo<T>(items: T[], n: number, fn: (x: T) => Promise<void>) {
  let i = 0;
  const trabajadores = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const mio = items[i++];
      await fn(mio);
    }
  });
  await Promise.all(trabajadores);
}

class PerdioLaLectura extends Error {}

/**
 * Lectura de Drive del padrón: SOLO LECTURA y SOLO nombres y metadatos (decisión de Leidy, 2026-12-09).
 *
 * La base de datos es la fuente principal del personal; Drive es una verificación. «Sincronizar» recorre la carpeta raíz
 * (Público / Privado / Sin asignar → entidad → carpeta de cada persona → sus subcarpetas; y la de Personal Administrativo),
 * guarda en `RrhhDriveCarpeta` el nombre, la fecha de modificación, los archivos (clasificados por su nombre) y las
 * subcarpetas, y empareja cada carpeta con una persona. Después `analizar` dice qué está bien y qué no.
 *
 * Robustez (2026-12-10): reintentos con espera ante 403/429/5xx, consultas paginadas con `pageToken`, concurrencia limitada,
 * progreso guardado por lotes y lectura reanudable: la lectura tiene un «trabajador» con latido; si el servidor se corta
 * (Cloud Run puede cortar la petición o reciclar la instancia), el siguiente `estado()` o el arranque del servidor la retoma
 * donde quedó, sin repetir lo ya leído.
 *
 * Nada de esto escribe en Drive: usa `LectorDriveSoloLectura` (scope `drive.readonly`, ver ese archivo).
 */
@Injectable()
export class DriveLecturaService implements OnModuleInit {
  private readonly logger = new Logger(DriveLecturaService.name);
  private readonly enEjecucion = new Set<number>();

  constructor(private readonly prisma: PrismaService) {}

  /** Tras un reinicio del servidor, retoma las lecturas que quedaron a medias (en otra instancia ya las habría tomado otro trabajador). */
  onModuleInit() {
    setTimeout(() => {
      void this.retomarPendientes().catch((err) => this.logger.warn(`No se pudo revisar lecturas pendientes: ${(err as Error).message}`));
    }, 8000);
  }

  private async retomarPendientes() {
    const filas = await this.prisma.$queryRaw<{ id: number; companyId: number }[]>`
      SELECT "id", "companyId" FROM "RrhhDriveLectura" WHERE "estado" = 'EN_CURSO'
         AND ("trabajador" IS NULL OR "actualizadaEn" < now() - (${SIN_LATIDO_MS}::int * interval '1 millisecond'))`;
    for (const f of filas) void this.ejecutar(f.id, f.companyId);
  }

  private crearLector(): { lector: LectorDrive; arbol: ArbolSimulado | null } {
    if (lecturaSimuladaActiva()) {
      const arbol = cargarArbolSimulado();
      return { lector: new LectorDriveSimulado(arbol, opcionesSimulacionDeEntorno()), arbol };
    }
    return { lector: new LectorDriveSoloLectura(), arbol: null };
  }

  private async raices(companyId: number, arbol: ArbolSimulado | null): Promise<{ raiz: string; admin: string | null }> {
    const cfg = await this.prisma.folderConfig.findFirst({ where: { companyId, type: 'CUMPLIMIENTO' } });
    const adm = await this.prisma.folderConfig.findFirst({ where: { companyId, type: 'PERSONAL_ADMIN' } });
    // Con la simulación (solo local) manda el árbol de ejemplo, no la carpeta real configurada.
    const raiz = arbol ? arbol.rootId : cfg?.driveFolderId ? extractDriveFolderId(cfg.driveFolderId) : undefined;
    if (!raiz) throw new BadRequestException('Falta el enlace de la carpeta raíz de Drive. Configúralo con el engranaje de «Carpeta de Drive».');
    const admin = arbol ? (arbol.adminRootId ?? null) : adm?.driveFolderId ? extractDriveFolderId(adm.driveFolderId) : null;
    return { raiz, admin };
  }

  // ───────────────────────────── Estado ─────────────────────────────

  private mapa(f: Record<string, unknown>): EstadoLectura {
    return {
      id: Number(f.id),
      estado: f.estado as EstadoLectura['estado'],
      completa: !!f.completa,
      fase: (f.fase as string) ?? null,
      iniciadaEn: f.iniciadaEn as Date,
      terminadaEn: (f.terminadaEn as Date) ?? null,
      carpetasTotal: Number(f.carpetasTotal),
      carpetasLeidas: Number(f.carpetasLeidas),
      carpetasSinCambios: Number(f.carpetasSinCambios),
      carpetasConError: Number(f.carpetasConError ?? 0),
      llamadasDrive: Number(f.llamadasDrive),
      reintentos: Number(f.reintentos ?? 0),
      tramos: Number(f.tramos ?? 0),
      personasTotal: Number(f.personasTotal),
      conCarpeta: Number(f.conCarpeta),
      sinCarpeta: Number(f.sinCarpeta),
      resumen: (f.resumen as ResumenLectura) ?? null,
      error: (f.error as string) ?? null,
      origen: lecturaSimuladaActiva() ? 'SIMULADO' : 'DRIVE',
    };
  }

  /** La última lectura (en curso o terminada) y la última TERMINADA bien (la del aviso «Última lectura»). Retoma una lectura que quedó sin latido. */
  async estado(companyId: number): Promise<{ actual: EstadoLectura | null; ultimaLista: EstadoLectura | null }> {
    try {
      const filas = await this.prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT * FROM "RrhhDriveLectura" WHERE "companyId" = ${companyId} ORDER BY "id" DESC LIMIT 1`;
      const lista = await this.prisma.$queryRaw<Record<string, unknown>[]>`
        SELECT * FROM "RrhhDriveLectura" WHERE "companyId" = ${companyId} AND "estado" = 'LISTA' ORDER BY "id" DESC LIMIT 1`;
      const actual = filas[0] ?? null;
      if (actual && actual.estado === 'EN_CURSO' && !this.enEjecucion.has(Number(actual.id))) {
        const viejo = Date.now() - new Date(actual.actualizadaEn as Date).getTime() > SIN_LATIDO_MS;
        if (viejo || !actual.trabajador) void this.ejecutar(Number(actual.id), companyId);
      }
      // Las cifras de carpetas se cuentan hoy sobre el personal de seguridad en servicio (la misma base y la misma regla que el
      // Dashboard), no con la foto del momento en que se leyó Drive: así la franja de Guardias y el Dashboard dicen lo mismo.
      const hoy = await this.prisma.$queryRaw<{ total: number; con: number }[]>`
        SELECT count(*)::int AS total, count(*) FILTER (WHERE "driveCarpetaId" IS NOT NULL)::int AS con
          FROM "OpGuardia" WHERE "companyId" = ${companyId} AND "activo" = true AND COALESCE("areaOrg", 'SEGURIDAD') <> 'ADMINISTRATIVO'`;
      const vivo = (e: EstadoLectura | null): EstadoLectura | null =>
        e && e.estado === 'LISTA' && hoy[0] ? { ...e, personasTotal: hoy[0].total, conCarpeta: hoy[0].con, sinCarpeta: hoy[0].total - hoy[0].con } : e;
      return { actual: vivo(actual ? this.mapa(actual) : null), ultimaLista: vivo(lista[0] ? this.mapa(lista[0]) : null) };
    } catch (err) {
      this.logger.error(`estado de la lectura: ${(err as Error).message}`);
      throw new InternalServerErrorException('No se pudo ver el estado de la lectura de Drive. Inténtalo de nuevo.');
    }
  }

  // ───────────────────────────── Iniciar ─────────────────────────────

  /**
   * Arranca la lectura y devuelve enseguida (corre en segundo plano). Sin lectura completa previa, o con `completa`, lee
   * todo de cero; si no, es incremental (solo vuelve a abrir lo que cambió).
   */
  async iniciar(companyId: number, userId: number, completaPedida: boolean): Promise<EstadoLectura> {
    const { actual } = await this.estado(companyId);
    if (actual?.estado === 'EN_CURSO') return actual;
    // Falla pronto y con un mensaje claro si no hay carpeta o credenciales: antes de crear la corrida.
    const { arbol } = this.crearLector();
    await this.raices(companyId, arbol);
    const previa = (await this.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "RrhhDriveLectura" WHERE "companyId" = ${companyId} AND "estado" = 'LISTA' AND "completa" = true`)[0]?.n ?? 0;
    const completa = completaPedida || previa === 0;
    const fila = await this.prisma.$queryRaw<{ id: number }[]>`
      INSERT INTO "RrhhDriveLectura" ("companyId", "completa", "iniciadaPor", "fase") VALUES (${companyId}, ${completa}, ${userId}, 'ENUMERANDO') RETURNING "id"`;
    const id = fila[0].id;
    void this.ejecutar(id, companyId);
    return this.mapa((await this.prisma.$queryRaw<Record<string, unknown>[]>`SELECT * FROM "RrhhDriveLectura" WHERE "id" = ${id}`)[0]);
  }

  /** Latido y avance de la lectura; solo lo puede escribir el trabajador dueño. Si otro la tomó, se detiene este. */
  private async latido(id: number, trabajador: string, c: Partial<Record<'fase' | 'carpetasTotal' | 'carpetasLeidas' | 'carpetasSinCambios' | 'carpetasConError' | 'llamadasDrive' | 'reintentos' | 'esperaMs', number | string>>) {
    const n = await this.prisma.$executeRaw`
      UPDATE "RrhhDriveLectura" SET "actualizadaEn" = now(),
        "fase" = COALESCE(${(c.fase as string) ?? null}, "fase"),
        "carpetasTotal" = COALESCE(${(c.carpetasTotal as number) ?? null}::int, "carpetasTotal"),
        "carpetasLeidas" = COALESCE(${(c.carpetasLeidas as number) ?? null}::int, "carpetasLeidas"),
        "carpetasSinCambios" = COALESCE(${(c.carpetasSinCambios as number) ?? null}::int, "carpetasSinCambios"),
        "carpetasConError" = COALESCE(${(c.carpetasConError as number) ?? null}::int, "carpetasConError"),
        "llamadasDrive" = COALESCE(${(c.llamadasDrive as number) ?? null}::int, "llamadasDrive"),
        "reintentos" = COALESCE(${(c.reintentos as number) ?? null}::int, "reintentos"),
        "esperaMs" = COALESCE(${(c.esperaMs as number) ?? null}::int, "esperaMs")
      WHERE "id" = ${id} AND "trabajador" = ${trabajador}`;
    if (n === 0) throw new PerdioLaLectura();
  }

  /** Toma la lectura si nadie más la tiene (o si su dueño dejó de dar señales). */
  private async reclamar(id: number, trabajador: string): Promise<boolean> {
    const n = await this.prisma.$executeRaw`
      UPDATE "RrhhDriveLectura" SET "trabajador" = ${trabajador}, "actualizadaEn" = now(), "tramos" = "tramos" + 1
       WHERE "id" = ${id} AND "estado" = 'EN_CURSO'
         AND ("trabajador" IS NULL OR "actualizadaEn" < now() - (${SIN_LATIDO_MS}::int * interval '1 millisecond'))`;
    return n > 0;
  }

  // ───────────────────────────── La lectura ─────────────────────────────

  private async ejecutar(runId: number, companyId: number) {
    if (this.enEjecucion.has(runId)) return;
    this.enEjecucion.add(runId);
    const trabajador = randomUUID();
    try {
      if (!(await this.reclamar(runId, trabajador))) return;
      const run = (await this.prisma.$queryRaw<Record<string, unknown>[]>`SELECT * FROM "RrhhDriveLectura" WHERE "id" = ${runId}`)[0];
      if (!run) return;
      const completa = !!run.completa;
      const base = { llamadas: Number(run.llamadasDrive), reintentos: Number(run.reintentos), espera: Number(run.esperaMs) };
      const { lector, arbol } = this.crearLector();
      const { raiz, admin } = await this.raices(companyId, arbol);
      const avance = () => ({ llamadasDrive: base.llamadas + lector.llamadas, reintentos: base.reintentos + lector.reintentos, esperaMs: base.espera + lector.esperaTotalMs });

      // 1) Enumerar: quién cuelga de dónde (una consulta por carpeta raíz / tipo / entidad). Es corta y se repite al retomar.
      await this.latido(runId, trabajador, { fase: 'ENUMERANDO' });
      const entidadesSinAcceso: string[] = [];
      const vistas = await this.enumerar(lector, raiz, admin, entidadesSinAcceso, () => this.latido(runId, trabajador, avance()));
      await this.guardarEnumeracion(companyId, vistas);

      // 2) Leer cada carpeta de persona (y sus subcarpetas) que aún no se leyó en ESTA lectura. Al retomar tras un corte,
      //    las ya leídas no se repiten.
      const pendientes = await this.prisma.$queryRaw<{ folderId: string; documentos: DocumentoDeCarpeta[]; subcarpetas: SubcarpetaGuardada[] }[]>`
        SELECT "folderId", "documentos", "subcarpetas" FROM "RrhhDriveCarpeta"
         WHERE "companyId" = ${companyId} AND "visto" = true AND ("leidaEn" IS NULL OR "leidaEn" < ${run.iniciadaEn as Date})
         ORDER BY "id"`;
      let leidas = Number(run.carpetasLeidas);
      let sinCambios = Number(run.carpetasSinCambios);
      let conError = Number(run.carpetasConError);
      await this.latido(runId, trabajador, { fase: 'LEYENDO', carpetasTotal: vistas.length, carpetasLeidas: leidas, carpetasSinCambios: sinCambios, carpetasConError: conError, ...avance() });
      let fallosSeguidos = 0;
      let detenida = false;
      for (let i = 0; i < pendientes.length && !detenida; i += LOTE_CARPETAS) {
        const lote = pendientes.slice(i, i + LOTE_CARPETAS);
        await enParalelo(lote, PARALELO, async (p) => {
          if (detenida) return;
          try {
            const previo = completa ? null : { documentos: p.documentos ?? [], subcarpetas: p.subcarpetas ?? [] };
            const lectura = await leerCarpetaPersona(lector, p.folderId, previo);
            const igual = !!previo && firmaLectura(previo.documentos, previo.subcarpetas) === firmaLectura(lectura.documentos, lectura.subcarpetas);
            await this.prisma.$executeRaw`
              UPDATE "RrhhDriveCarpeta" SET "documentos" = ${JSON.stringify(lectura.documentos)}::jsonb, "subcarpetas" = ${JSON.stringify(lectura.subcarpetas)}::jsonb,
                     "archivosTotal" = ${lectura.documentos.length}, "truncada" = ${lectura.truncada}, "error" = NULL, "leidaEn" = now()
               WHERE "companyId" = ${companyId} AND "folderId" = ${p.folderId}`;
            if (igual) sinCambios++;
            fallosSeguidos = 0;
          } catch (err) {
            conError++;
            const e = err instanceof ErrorLecturaDrive ? err : null;
            const permanente = e?.tipo === 'SIN_ACCESO' || e?.tipo === 'NO_EXISTE';
            const motivo = permanente
              ? e?.tipo === 'NO_EXISTE'
                ? 'La carpeta ya no existe en Drive.'
                : 'La cuenta de servicio no tiene acceso a esta carpeta.'
              : 'Drive no respondió (límite de consultas o fallo temporal); se reintentará en la próxima lectura.';
            this.logger.warn(`Carpeta ${p.folderId}: ${e?.tipo ?? 'ERROR'} ${(err as Error).message}`);
            // Permanente: se anota y se da por leída (no se insiste). Temporal: queda pendiente para la próxima.
            await this.prisma.$executeRaw`
              UPDATE "RrhhDriveCarpeta" SET "error" = ${motivo}, "leidaEn" = ${permanente ? new Date() : null}
               WHERE "companyId" = ${companyId} AND "folderId" = ${p.folderId}`;
            if (!permanente && ++fallosSeguidos >= MAX_FALLOS_SEGUIDOS) detenida = true;
          }
          leidas++;
        });
        await this.latido(runId, trabajador, { carpetasLeidas: leidas, carpetasSinCambios: sinCambios, carpetasConError: conError, ...avance() });
      }
      if (detenida) {
        throw new BadRequestException('Drive está limitando las consultas o no responde. Lo leído quedó guardado; vuelve a pulsar Sincronizar en unos minutos para seguir.');
      }

      // 3) Emparejar con el padrón y revisar (sin Drive: solo la base).
      await this.latido(runId, trabajador, { fase: 'EMPAREJANDO', ...avance() });
      const resumen = await this.emparejar(companyId, entidadesSinAcceso);
      const n = await this.prisma.$executeRaw`
        UPDATE "RrhhDriveLectura" SET "estado" = 'LISTA', "terminadaEn" = now(), "actualizadaEn" = now(), "fase" = 'TERMINADA', "trabajador" = NULL,
               "llamadasDrive" = ${base.llamadas + lector.llamadas}, "reintentos" = ${base.reintentos + lector.reintentos}, "esperaMs" = ${base.espera + lector.esperaTotalMs},
               "personasTotal" = ${resumen.conCarpeta + resumen.sinCarpeta}, "conCarpeta" = ${resumen.conCarpeta}, "sinCarpeta" = ${resumen.sinCarpeta},
               "resumen" = ${JSON.stringify(resumen)}::jsonb
         WHERE "id" = ${runId} AND "trabajador" = ${trabajador}`;
      if (n === 0) throw new PerdioLaLectura();
    } catch (err) {
      if (err instanceof PerdioLaLectura) {
        this.logger.warn(`Lectura de Drive ${runId}: otro trabajador la tomó; este se detiene.`);
        return;
      }
      const msg =
        err instanceof BadRequestException
          ? String((err.getResponse() as { message?: string }).message ?? err.message)
          : err instanceof ErrorLecturaDrive && (err.tipo === 'SIN_ACCESO' || err.tipo === 'NO_EXISTE')
            ? 'No se pudo abrir la carpeta raíz de Drive: revisa el enlace y que esté compartida con la cuenta de servicio.'
            : 'No se pudo leer Drive. Lo leído quedó guardado; inténtalo de nuevo en unos minutos.';
      this.logger.error(`Lectura de Drive ${runId}: ${(err as Error).message}`);
      await this.prisma
        .$executeRaw`UPDATE "RrhhDriveLectura" SET "estado" = 'ERROR', "terminadaEn" = now(), "actualizadaEn" = now(), "trabajador" = NULL, "error" = ${msg} WHERE "id" = ${runId}`
        .catch(() => undefined);
    } finally {
      this.enEjecucion.delete(runId);
    }
  }

  /** Recorre la estructura igual que la sincronización de RRHH (Público/Privado/Sin asignar → entidad → persona; y Personal Administrativo). */
  private async enumerar(lector: LectorDrive, raiz: string, admin: string | null, entidadesSinAcceso: string[], alAvanzar: () => Promise<void>): Promise<CarpetaEnumerada[]> {
    const salida: CarpetaEnumerada[] = [];
    const nivelesRaiz = await lector.listar(raiz, 'carpetas'); // si falla, es la raíz: error de verdad
    for (const nivel of nivelesRaiz) {
      const k = SIN_ACENTOS(nivel.name);
      if (k === 'sin asignar') {
        for (const g of await lector.listar(nivel.id, 'carpetas')) {
          salida.push({ folderId: g.id, nombre: g.name, origen: 'SIN_ASIGNAR', entidadNombre: null, entidadFolderId: null, modificadoEn: g.modifiedTime });
        }
        continue;
      }
      const origen = k === 'publico' ? 'PUBLICA' : k === 'privado' ? 'PRIVADA' : null;
      if (!origen) continue;
      const entidades = await lector.listar(nivel.id, 'carpetas');
      await enParalelo(entidades, PARALELO, async (e) => {
        try {
          for (const g of await lector.listar(e.id, 'carpetas')) {
            salida.push({ folderId: g.id, nombre: g.name, origen, entidadNombre: e.name.trim(), entidadFolderId: e.id, modificadoEn: g.modifiedTime });
          }
        } catch (err) {
          // Una entidad que no se puede abrir no tumba la lectura: se anota y se sigue con las demás.
          if (!(err instanceof ErrorLecturaDrive)) throw err;
          entidadesSinAcceso.push(e.name.trim());
          this.logger.warn(`Entidad «${e.name}»: ${err.tipo}`);
        }
      });
      await alAvanzar();
    }
    if (admin) {
      try {
        for (const g of await lector.listar(admin, 'carpetas')) {
          salida.push({ folderId: g.id, nombre: g.name, origen: 'ADMINISTRATIVO', entidadNombre: null, entidadFolderId: null, modificadoEn: g.modifiedTime });
        }
      } catch (err) {
        if (!(err instanceof ErrorLecturaDrive)) throw err;
        entidadesSinAcceso.push('Personal Administrativo');
      }
    }
    return salida;
  }

  private async guardarEnumeracion(companyId: number, vistas: CarpetaEnumerada[]) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`UPDATE "RrhhDriveCarpeta" SET "visto" = false WHERE "companyId" = ${companyId}`;
      // Por trozos (varias filas por consulta): con cientos de carpetas es mucho más rápido que fila por fila.
      for (let i = 0; i < vistas.length; i += 200) {
        const t = vistas.slice(i, i + 200);
        await tx.$executeRaw`
          INSERT INTO "RrhhDriveCarpeta" ("companyId", "folderId", "nombre", "origen", "entidadNombre", "entidadFolderId", "modificadoEn", "visto")
          SELECT ${companyId}, x.f, x.n, x.o, x.en, x.ef, x.m::timestamptz, true
            FROM unnest(${t.map((c) => c.folderId)}::text[], ${t.map((c) => c.nombre)}::text[], ${t.map((c) => c.origen)}::text[],
                        ${t.map((c) => c.entidadNombre)}::text[], ${t.map((c) => c.entidadFolderId)}::text[], ${t.map((c) => c.modificadoEn)}::text[]) AS x(f, n, o, en, ef, m)
          ON CONFLICT ("companyId", "folderId") DO UPDATE SET "nombre" = EXCLUDED."nombre", "origen" = EXCLUDED."origen",
            "entidadNombre" = EXCLUDED."entidadNombre", "entidadFolderId" = EXCLUDED."entidadFolderId", "modificadoEn" = EXCLUDED."modificadoEn", "visto" = true`;
      }
    });
  }

  // ───────────────────────────── Emparejar y revisar ─────────────────────────────

  /** Empareja las carpetas vistas con las personas del padrón y guarda el vínculo. Se puede llamar sola (p. ej. tras agregar a alguien). */
  async emparejar(companyId: number, entidadesSinAcceso: string[] = []): Promise<ResumenLectura> {
    const personas = await this.prisma.$queryRaw<{ id: number; nombre: string; cedula: string | null; claveRrhh: string | null; driveCarpetaId: string | null }[]>`
      SELECT "id", "nombre", "cedula", "claveRrhh", "driveCarpetaId" FROM "OpGuardia" WHERE "companyId" = ${companyId}`;
    const carpetas = await this.prisma.$queryRaw<{ folderId: string; nombre: string }[]>`
      SELECT "folderId", "nombre" FROM "RrhhDriveCarpeta" WHERE "companyId" = ${companyId} AND "visto" = true`;
    // La carpeta que la sincronización anterior de RRHH ya ligó a cada clave es la mejor pista (sin adivinar por nombre).
    const edf = await this.prisma.employeeDriveFolder.findMany({ where: { companyId }, select: { cedula: true, folderId: true } });
    const rrhh = new Map(edf.filter((e) => e.folderId).map((e) => [e.cedula, e.folderId]));

    const r = emparejarCarpetas(personas, carpetas, rrhh);

    await this.prisma.$transaction(async (tx) => {
      for (const p of personas) {
        const m = r.porPersona.get(p.id);
        if (m) {
          if (p.driveCarpetaId !== m.folderId) {
            await tx.$executeRaw`UPDATE "OpGuardia" SET "driveCarpetaId" = ${m.folderId}, "driveVinculo" = ${m.vinculo} WHERE "id" = ${p.id}`;
          } else {
            await tx.$executeRaw`UPDATE "OpGuardia" SET "driveVinculo" = ${m.vinculo} WHERE "id" = ${p.id} AND "driveVinculo" IS DISTINCT FROM ${m.vinculo}`;
          }
        } else if (p.driveCarpetaId) {
          // La carpeta ya no está (o ya no es suya): se suelta el vínculo, no se inventa otro.
          await tx.$executeRaw`UPDATE "OpGuardia" SET "driveCarpetaId" = NULL, "driveVinculo" = NULL WHERE "id" = ${p.id}`;
        }
      }
    });

    const a = await this.analizar(companyId);
    const rs = a.resumen;
    return {
      conCarpeta: rs.conCarpeta,
      sinCarpeta: rs.sinCarpeta,
      sinCarpetaNombres: a.sinCarpeta.map((p) => p.nombre).slice(0, 50),
      carpetasSinPersona: a.huerfanas.map((c) => c.carpeta).slice(0, 50),
      ambiguas: a.ambiguas.slice(0, 20).map((x) => ({ carpeta: x.carpeta, personas: x.personas })),
      faltantes: rs.faltantesPorTipo,
      todoBien: rs.todoBien,
      conProblemas: rs.conProblemas,
      carpetasEnDrive: rs.carpetasEnDrive,
      huerfanas: rs.huerfanas,
      duplicadas: rs.duplicadas,
      entidadDistinta: rs.entidadDistinta,
      sinAsignacion: rs.sinAsignacion,
      nombreDistinto: rs.nombreDistinto,
      cedulaDistinta: rs.cedulaDistinta,
      cedulaMalEscrita: rs.cedulaMalEscrita,
      vacias: rs.vacias,
      sinAcceso: rs.sinAcceso,
      faltanDocumentos: rs.faltanDocumentos,
      administrativos: rs.administrativos,
      entidadesSinAcceso,
    };
  }

  /**
   * Qué está bien y qué no en lo último leído: quién tiene carpeta y quién no, y las inconsistencias (carpeta en otra
   * entidad, nombre o cédula que no coinciden, duplicadas, huérfanas, vacías, sin acceso…). Solo lee la base de datos.
   */
  async analizar(companyId: number): Promise<AnalisisLectura> {
    const filas = await this.prisma.$queryRaw<{ id: number; nombre: string; cedula: string | null; claveRrhh: string | null; activo: boolean; areaOrg: string | null; driveCarpetaId: string | null; driveVinculo: string | null }[]>`
      SELECT "id", "nombre", "cedula", "claveRrhh", "activo", "areaOrg", "driveCarpetaId", "driveVinculo" FROM "OpGuardia" WHERE "companyId" = ${companyId}`;
    const asignaciones = await this.prisma.asignacionGuardia.findMany({
      where: { companyId, fechaFin: null },
      select: { cedula: true, entidad: { select: { nombre: true, driveFolderId: true } } },
    });
    const entidadDe = new Map(asignaciones.map((a) => [a.cedula, { nombre: a.entidad.nombre, folderId: a.entidad.driveFolderId ?? null }]));
    const personas: PersonaAnalisis[] = filas.map((f) => ({
      id: f.id,
      nombre: f.nombre,
      cedula: f.cedula,
      claveRrhh: f.claveRrhh,
      activo: f.activo,
      area: (f.areaOrg === 'ADMINISTRATIVO' ? 'ADMINISTRATIVO' : 'SEGURIDAD') as AreaOrg,
      driveCarpetaId: f.driveCarpetaId,
      driveVinculo: f.driveVinculo,
      entidadListado: (f.claveRrhh && entidadDe.get(f.claveRrhh)) || (f.cedula && entidadDe.get(f.cedula)) || null,
    }));
    const cs = await this.prisma.$queryRaw<{ folderId: string; nombre: string; origen: string; entidadNombre: string | null; entidadFolderId: string | null; tipos: string[] | null; archivosTotal: number; truncada: boolean; error: string | null; leidaEn: Date | null }[]>`
      SELECT "folderId", "nombre", "origen", "entidadNombre", "entidadFolderId", "archivosTotal", "truncada", "error", "leidaEn",
             (SELECT array_agg(DISTINCT d->>'tipo') FROM jsonb_array_elements("documentos") d) AS tipos
        FROM "RrhhDriveCarpeta" WHERE "companyId" = ${companyId} AND "visto" = true`;
    const carpetas: CarpetaAnalisis[] = cs.map((c) => ({
      folderId: c.folderId,
      nombre: c.nombre,
      origen: c.origen,
      entidadNombre: c.entidadNombre,
      entidadFolderId: c.entidadFolderId,
      tiposDocumentos: c.tipos ?? [],
      archivosTotal: Number(c.archivosTotal),
      truncada: !!c.truncada,
      error: c.error,
      leida: !!c.leidaEn,
    }));
    return analizarLectura(personas, carpetas);
  }

  /** Detalle para la pantalla: el análisis completo con la fecha de la última lectura. */
  async detalle(companyId: number) {
    const { ultimaLista } = await this.estado(companyId);
    const analisis = await this.analizar(companyId);
    return { leidaEn: ultimaLista?.terminadaEn ?? null, origen: ultimaLista?.origen ?? (lecturaSimuladaActiva() ? 'SIMULADO' : 'DRIVE'), ...analisis };
  }
}
