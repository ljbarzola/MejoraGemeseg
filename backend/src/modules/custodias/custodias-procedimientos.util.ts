// Reglas puras de «Procedimientos» de Custodias (2026-12-02): validación de lo que llega, tipo real del archivo y
// avisos de vencimiento. Sin base de datos, para poder probarlas.

import { BadRequestException } from '@nestjs/common';
import { esJpeg, esPng } from './custodias-campo-seguridad.util';

export const MAX_ARCHIVO_PROCEDIMIENTO_BYTES = 10 * 1024 * 1024;
export const CATEGORIAS_BASE = [
  'Procedimiento',
  'Permiso',
  'Instructivo',
  'Otro',
] as const;

const MAX_TITULO = 150;
const MAX_CATEGORIA = 60;
const MAX_DESCRIPCION = 500;
const MAX_TEXTO = 20_000;

export type TipoArchivoProcedimiento = {
  ext: 'pdf' | 'jpg' | 'png';
  mime: string;
};

/** El tipo se reconoce por la cabecera real del archivo, no por lo que declare el navegador. null = no permitido. */
export function tipoRealDeArchivo(b: Buffer): TipoArchivoProcedimiento | null {
  if (b.length > 5 && b.subarray(0, 5).toString('latin1') === '%PDF-')
    return { ext: 'pdf', mime: 'application/pdf' };
  if (esJpeg(b)) return { ext: 'jpg', mime: 'image/jpeg' };
  if (esPng(b)) return { ext: 'png', mime: 'image/png' };
  return null;
}

/** `custodias/<empresa>/procedimientos/<uuid>.<ext>` (el formato que acepta CustodiaArchivosService). */
export const claveProcedimiento = (
  companyId: number,
  uuid: string,
  ext: string,
) => `custodias/${companyId}/procedimientos/${uuid}.${ext}`;

/** Multer entrega el nombre como latin1: se devuelve a UTF-8 y se limpia (sin rutas ni caracteres de control). */
export function nombreOriginalLimpio(crudo: unknown, ext: string): string {
  let nombre = typeof crudo === 'string' ? crudo : '';
  try {
    nombre = Buffer.from(nombre, 'latin1').toString('utf8');
  } catch {
    /* se deja como llegó */
  }
  nombre = nombre
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f"\\/:*?<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 150);
  if (!nombre) nombre = 'documento';
  if (
    !nombre.toLowerCase().endsWith(`.${ext}`) &&
    !(ext === 'jpg' && /\.jpe?g$/i.test(nombre))
  )
    nombre = `${nombre}.${ext}`;
  return nombre;
}

/** Cabecera Content-Disposition con el nombre original (ASCII de respaldo + UTF-8 codificado). */
export function contentDisposition(
  tipo: 'inline' | 'attachment',
  nombre: string,
): string {
  const ascii = nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/"/g, '');
  return `${tipo}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`;
}

const t = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

/** Los booleanos de un formulario multipart llegan como texto. */
export function aBooleano(v: unknown): boolean | undefined {
  if (typeof v === 'boolean') return v;
  if (typeof v !== 'string') return undefined;
  const s = v.trim().toLowerCase();
  if (['true', '1', 'on', 'si', 'sí'].includes(s)) return true;
  if (['false', '0', 'off', 'no'].includes(s)) return false;
  return undefined;
}

/** «YYYY-MM-DD» de una fecha real; null si no lo es. */
export function fechaIsoValida(v: unknown): string | null {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const [a, m, d] = v.split('-').map(Number);
  const f = new Date(Date.UTC(a, m - 1, d));
  if (
    f.getUTCFullYear() !== a ||
    f.getUTCMonth() !== m - 1 ||
    f.getUTCDate() !== d ||
    a < 2000 ||
    a > 2100
  )
    return null;
  return v;
}

export interface DatosProcedimiento {
  titulo?: string;
  categoria?: string;
  descripcion?: string | null;
  texto?: string | null;
  visibleCustodios?: boolean;
  visibleClientes?: boolean;
  /** undefined = no tocar; null = quitar la fecha. */
  venceEl?: string | null;
}

/**
 * Lee y valida los campos que manda la oficina. Con `crear` el título y la categoría son obligatorios; al editar solo se
 * validan los que llegan. Devuelve mensajes pensados para la persona.
 */
export function leerDatosProcedimiento(
  body: Record<string, unknown> | undefined,
  crear: boolean,
): DatosProcedimiento {
  const b = body ?? {};
  const d: DatosProcedimiento = {};
  if (crear || b.titulo !== undefined) {
    const titulo = t(b.titulo, MAX_TITULO);
    if (!titulo)
      throw new BadRequestException('Escribe el título del documento.');
    d.titulo = titulo;
  }
  if (crear || b.categoria !== undefined) {
    const categoria = t(b.categoria, MAX_CATEGORIA);
    if (!categoria)
      throw new BadRequestException('Elige la categoría del documento.');
    d.categoria = categoria;
  }
  if (b.descripcion !== undefined)
    d.descripcion = t(b.descripcion, MAX_DESCRIPCION) || null;
  if (b.texto !== undefined) {
    if (typeof b.texto === 'string' && b.texto.length > MAX_TEXTO) {
      throw new BadRequestException(
        `El texto es demasiado largo (máximo ${MAX_TEXTO.toLocaleString('es-EC')} letras).`,
      );
    }
    d.texto = t(b.texto, MAX_TEXTO) || null;
  }
  for (const campo of ['visibleCustodios', 'visibleClientes'] as const) {
    if (b[campo] !== undefined) {
      const v = aBooleano(b[campo]);
      if (v === undefined)
        throw new BadRequestException('Revisa las casillas de visibilidad.');
      d[campo] = v;
    }
  }
  if (b.venceEl !== undefined) {
    if (
      b.venceEl === null ||
      (typeof b.venceEl === 'string' && !b.venceEl.trim())
    )
      d.venceEl = null;
    else {
      const f = fechaIsoValida(b.venceEl);
      if (!f)
        throw new BadRequestException('La fecha de vencimiento no es válida.');
      d.venceEl = f;
    }
  }
  return d;
}

// ───────────────────────────── Avisos de vencimiento ─────────────────────────────

export type HitoVencimiento = 'D30' | 'D7' | 'HOY' | 'VENCIDO';

/**
 * El hito que ya se alcanzó según los días que faltan (negativo = ya venció): el más urgente de los que aplican. Si el
 * proceso diario se salta un día, el aviso igual sale en el siguiente (no depende de caer «exactamente» en el día).
 */
export function hitoDeVencimiento(dias: number): HitoVencimiento | null {
  if (dias < 0) return 'VENCIDO';
  if (dias === 0) return 'HOY';
  if (dias <= 7) return 'D7';
  if (dias <= 30) return 'D30';
  return null;
}

const ddmmaaaa = (iso: string) =>
  `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export function textoAvisoVencimiento(
  titulo: string,
  venceEl: string,
  hito: HitoVencimiento,
): { title: string; message: string } {
  const fecha = ddmmaaaa(venceEl);
  if (hito === 'VENCIDO')
    return {
      title: 'Documento vencido',
      message: `El documento «${titulo}» venció el ${fecha}`,
    };
  if (hito === 'HOY')
    return {
      title: 'Documento vence hoy',
      message: `El documento «${titulo}» vence hoy, ${fecha}`,
    };
  return {
    title: 'Documento por vencer',
    message: `El documento «${titulo}» vence el ${fecha}`,
  };
}
