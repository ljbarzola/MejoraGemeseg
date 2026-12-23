import { KG_POR_QUINTAL } from '../useCacaoUnidades';

/**
 * Validación de los números de una recepción ANTES de enviar (ronda 10). Cada función devuelve el mensaje que va bajo el
 * campo, con el límite, o '' si está bien (o vacío: lo obligatorio lo avisa «Falta: …»). Los límites son los mismos del
 * servidor (`create-reception.dto.ts` y `correct-reception.dto.ts`): si cambian allá, cambian aquí.
 */
export const PRECIO_MAX_POR_KG = 30;
export const DIFERENCIAL_MAX = 100000;
export const CALIFICACION_MAX = 99.99;

/** null = vacío; NaN = no es un número. */
export function aNumero(texto: string): number | null {
  if (texto.trim() === '') return null;
  const n = Number(texto);
  return Number.isFinite(n) ? n : NaN;
}

const dinero = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function errorPeso(texto: string, nombre: 'peso bruto' | 'tara'): string {
  const n = aNumero(texto);
  if (n === null) return '';
  if (Number.isNaN(n)) return `El ${nombre} debe ser un número`;
  if (nombre === 'peso bruto' && n <= 0) return 'El peso bruto debe ser mayor a cero';
  if (nombre === 'tara' && n < 0) return 'La tara no puede ser negativa';
  return '';
}

/** La tara tiene que dejar un neto mayor a cero. */
export function errorTaraContraBruto(bruto: string, tara: string): string {
  const b = aNumero(bruto);
  const t = aNumero(tara);
  if (b === null || t === null || Number.isNaN(b) || Number.isNaN(t) || b <= 0) return '';
  return t >= b ? 'La tara debe ser menor que el peso bruto' : '';
}

export function errorPorcentaje(texto: string, nombre: 'humedad' | 'impurezas' | 'calificación'): string {
  const n = aNumero(texto);
  if (n === null) return '';
  const art = nombre === 'impurezas' ? 'Las' : 'La';
  const verbo = nombre === 'impurezas' ? 'van' : 'va';
  const nom = nombre === 'impurezas' ? 'impurezas' : nombre;
  if (Number.isNaN(n)) return `${art} ${nom} ${nombre === 'impurezas' ? 'deben' : 'debe'} ser un número`;
  const max = nombre === 'calificación' ? CALIFICACION_MAX : 100;
  if (n < 0 || n > max) return `${art} ${nom} ${verbo} de 0 a ${nombre === 'calificación' ? '99,99' : '100'} %`;
  return '';
}

/** Humedad + impurezas + calificación: juntas no pueden pasar de 100 %. */
export function errorSumaDescuentos(humedad: string, impurezas: string, calificacion: string): string {
  const v = [humedad, impurezas, calificacion].map((t) => aNumero(t) ?? 0);
  if (v.some((n) => !Number.isFinite(n))) return '';
  return v[0] + v[1] + v[2] > 100 ? 'La humedad, las impurezas y la calificación suman más de 100 %: revisa los porcentajes' : '';
}

/** Un valor más alto es posible, pero poco probable: se avisa sin impedir guardar. */
export function avisoHumedad(texto: string): string {
  const n = aNumero(texto);
  return n !== null && Number.isFinite(n) && n > 30 && n <= 100 ? 'Es una humedad muy alta para cacao: revisa que esté bien escrita' : '';
}

/** Precio ya pasado a $/kg. */
export function errorPrecioKg(porKg: number | null, escrito: string): string {
  if (aNumero(escrito) === null) return '';
  if (porKg === null || !Number.isFinite(porKg)) return 'El precio debe ser un número';
  if (porKg < 0) return 'El precio no puede ser negativo';
  if (porKg > PRECIO_MAX_POR_KG) return `El precio no puede pasar de ${dinero(PRECIO_MAX_POR_KG)} por kilo (${dinero(PRECIO_MAX_POR_KG * KG_POR_QUINTAL)} por quintal)`;
  return '';
}

export function errorDiferencial(texto: string): string {
  const n = aNumero(texto);
  if (n === null) return '';
  if (Number.isNaN(n)) return 'El diferencial debe ser un número';
  if (Math.abs(n) > DIFERENCIAL_MAX) return 'El diferencial ($/T) es demasiado alto o bajo: revisa el valor';
  return '';
}

/** La fecha de una entrega no puede ser futura (el servidor deja 1 día de margen). */
export function errorFecha(fecha: string): string {
  if (!fecha) return '';
  const t = new Date(fecha).getTime();
  if (Number.isNaN(t)) return 'Escribe una fecha válida';
  return t > Date.now() + 24 * 60 * 60 * 1000 ? 'La fecha no puede ser futura: revisa el día' : '';
}
