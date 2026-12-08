// Números y fechas en letras, en español, para los documentos que se imprimen (contratos, actas…).
// Funciones puras, sin dependencias. Los números van en minúsculas y con tilde donde corresponde
// (veintidós, veintitrés, veintiséis); el uno se escribe «uno» (no «un»), como pide la fecha
// «uno de enero de dos mil veintiséis».

const UNIDADES = [
  'cero',
  'uno',
  'dos',
  'tres',
  'cuatro',
  'cinco',
  'seis',
  'siete',
  'ocho',
  'nueve',
  'diez',
  'once',
  'doce',
  'trece',
  'catorce',
  'quince',
  'dieciséis',
  'diecisiete',
  'dieciocho',
  'diecinueve',
  'veinte',
  'veintiuno',
  'veintidós',
  'veintitrés',
  'veinticuatro',
  'veinticinco',
  'veintiséis',
  'veintisiete',
  'veintiocho',
  'veintinueve',
];
const DECENAS = [
  '',
  '',
  '',
  'treinta',
  'cuarenta',
  'cincuenta',
  'sesenta',
  'setenta',
  'ochenta',
  'noventa',
];
const CENTENAS = [
  '',
  'ciento',
  'doscientos',
  'trescientos',
  'cuatrocientos',
  'quinientos',
  'seiscientos',
  'setecientos',
  'ochocientos',
  'novecientos',
];
const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

/** Nombre del mes (1 a 12) en minúsculas; vacío si el número no es un mes. */
export function mesEnLetras(mes: number): string {
  return MESES[mes - 1] ?? '';
}

// 0–999 (el cero solo se usa cuando el número completo es 0).
function centenasEnLetras(n: number): string {
  if (n === 100) return 'cien';
  const c = Math.floor(n / 100);
  const resto = n % 100;
  const partes: string[] = [];
  if (c > 0) partes.push(CENTENAS[c]);
  if (resto > 0) {
    if (resto < 30) {
      partes.push(UNIDADES[resto]);
    } else {
      const d = Math.floor(resto / 10);
      const u = resto % 10;
      partes.push(u === 0 ? DECENAS[d] : `${DECENAS[d]} y ${UNIDADES[u]}`);
    }
  }
  return partes.join(' ');
}

/**
 * Entero de 0 a 9999 en letras («dos mil veintiséis»). Fuera de ese rango o si no es entero
 * devuelve cadena vacía, para que un dato raro no imprima algo inventado en un documento.
 */
export function numeroALetras(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 9999) return '';
  if (n === 0) return UNIDADES[0];
  const miles = Math.floor(n / 1000);
  const resto = n % 1000;
  const partes: string[] = [];
  if (miles === 1) partes.push('mil');
  else if (miles > 1) partes.push(`${UNIDADES[miles]} mil`);
  if (resto > 0) partes.push(centenasEnLetras(resto));
  return partes.join(' ');
}

/** Fecha en letras: «ocho de diciembre de dos mil veintiséis». Mes 1–12. */
export function fechaEnLetras(dia: number, mes: number, anio: number): string {
  const d = numeroALetras(dia);
  const m = mesEnLetras(mes);
  const a = numeroALetras(anio);
  if (!d || !m || !a) return '';
  return `${d} de ${m} de ${a}`;
}
