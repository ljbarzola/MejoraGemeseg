/** Reglas puras de la lectura de Drive del Agente de Mejora Continua (qué se lee, cuánto y qué se guarda). */
import { createHash } from 'crypto';

export interface ArchivoDrive {
  id: string;
  titulo: string;
  carpeta: string;
  tipo: string;
  /** Fecha de modificación tal como la da Drive (ISO). Se guarda igual para saber si el documento cambió. */
  modificado: string;
}

export interface FilaResumenDrive {
  archivoId: string;
  resumen: string;
  modificado: string;
}

/** Documentos por corrida. La primera vez se lee la carpeta casi entera de una sola pasada; después solo lo que cambió. */
export const MAX_DOCUMENTOS_POR_CORRIDA = 12;
export const MAX_DOCUMENTOS_PRIMERA_VEZ = 40;
/** ~6.000 tokens por parte. Un documento más largo se pide por partes: nunca se pierde texto. */
export const MAX_CARACTERES_DOCUMENTO = 24000;
export const MAX_CARACTERES_RESUMEN = 1600;

const TIPOS_LEGIBLES = new Set([
  'application/vnd.google-apps.document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

export const esLegible = (a: ArchivoDrive) => TIPOS_LEGIBLES.has(a.tipo);

/** Carpetas que no son fuente de mejoras (Leidy, 2026-12-30): planes viejos, dudas por preguntar y presentaciones. */
const CARPETAS_IGNORADAS = ['HISTORICO', 'POR PREGUNTAR', 'PRESENTACIONES'];

export function esCarpetaIgnorada(nombre: string): boolean {
  const limpio = nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
  return limpio
    .split(' / ')
    .some((parte) =>
      CARPETAS_IGNORADAS.some((c) => parte.trim().startsWith(c)),
    );
}

/** Separa lo ya resumido (y sin cambios) de lo que hay que leer, lo más reciente primero y con tope. */
export function repartirDocumentos(
  archivos: ArchivoDrive[],
  filas: FilaResumenDrive[],
) {
  const guardados = new Map(filas.map((f) => [f.archivoId, f]));
  const alDia: {
    titulo: string;
    carpeta: string;
    modificado: string;
    resumen: string;
  }[] = [];
  const pendientes: (ArchivoDrive & { motivo: 'NUEVO' | 'CAMBIO' })[] = [];
  for (const a of archivos) {
    const f = guardados.get(a.id);
    if (f && f.modificado === a.modificado) {
      alDia.push({
        titulo: a.titulo,
        carpeta: a.carpeta,
        modificado: a.modificado,
        resumen: f.resumen,
      });
    } else {
      pendientes.push({ ...a, motivo: f ? 'CAMBIO' : 'NUEVO' });
    }
  }
  pendientes.sort((x, y) => y.modificado.localeCompare(x.modificado));
  const tope =
    filas.length === 0
      ? MAX_DOCUMENTOS_PRIMERA_VEZ
      : MAX_DOCUMENTOS_POR_CORRIDA;
  return {
    total: archivos.length,
    resumenes: alDia,
    porLeer: pendientes.slice(0, tope),
    quedanParaOtraCorrida: Math.max(pendientes.length - tope, 0),
  };
}

/** Markdown de Google Docs sin imágenes incrustadas ni barras de escape. Los enlaces se conservan. */
export function limpiarMarkdown(md: string): string {
  return md
    .replace(/^\[[^\]\n]+\]:\s*<?data:[^\n]*$/gm, '')
    .replace(/!\[[^\]]*\](\[[^\]]*\]|\([^)]*\))/g, '')
    .replace(/\\([\\`*_{}[\]()#+\-.!|>~=&<])/g, '$1');
}

/** HTML de un .docx a texto: «palabra (enlace)». */
export function htmlATexto(html: string): string {
  return html
    .replace(/<a\b[^>]*?href="(https?:[^"]+)"[^>]*>(.*?)<\/a>/gis, '$2 ($1)')
    .replace(/<\/(p|h[1-6]|li|tr)>|<br\s*\/?>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

const lineas = (texto: string) =>
  texto
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
const huella = (linea: string) =>
  createHash('md5').update(linea).digest('hex').slice(0, 12);

export const huellasDe = (texto: string): string[] => [
  ...new Set(lineas(texto).map(huella)),
];

/** Líneas que no estaban la última vez, cada grupo bajo su título para que se entienda. */
export function soloLoNuevo(
  texto: string,
  huellas: string[],
): { texto: string; quitadas: number } {
  const vistas = new Set(huellas);
  const salida: string[] = [];
  let titulo = '';
  let tituloPuesto = '';
  for (const l of lineas(texto)) {
    const esTitulo = /^#{1,6}\s/.test(l);
    if (esTitulo) titulo = l;
    if (vistas.has(huella(l))) continue;
    if (!esTitulo && titulo && titulo !== tituloPuesto) salida.push(titulo);
    tituloPuesto = titulo;
    salida.push(l);
  }
  const actuales = new Set(huellasDe(texto));
  return {
    texto: salida.join('\n'),
    quitadas: huellas.filter((h) => !actuales.has(h)).length,
  };
}

/** Solo se guardan resúmenes de documentos de la carpeta, con la fecha del texto que la rutina leyó. */
export function normalizarResumenes(
  entrada: unknown,
  archivos: ArchivoDrive[],
) {
  const porId = new Map(archivos.map((a) => [a.id, a]));
  const validos: {
    id: string;
    titulo: string;
    resumen: string;
    modificado: string;
  }[] = [];
  const omitidos: string[] = [];
  for (const x of (Array.isArray(entrada) ? entrada : []).slice(
    0,
    MAX_DOCUMENTOS_PRIMERA_VEZ * 2,
  )) {
    const r = (x ?? {}) as Record<string, unknown>;
    const id = typeof r.id === 'string' ? r.id : '';
    const resumen =
      typeof r.resumen === 'string'
        ? r.resumen.trim().slice(0, MAX_CARACTERES_RESUMEN)
        : '';
    const modificado = typeof r.modificado === 'string' ? r.modificado : '';
    const a = porId.get(id);
    if (!a || !resumen || !modificado || Number.isNaN(Date.parse(modificado))) {
      omitidos.push(id.slice(0, 80) || '(sin id)');
      continue;
    }
    validos.push({ id, titulo: a.titulo, resumen, modificado });
  }
  return { validos, omitidos };
}
