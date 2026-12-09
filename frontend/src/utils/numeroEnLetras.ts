const UNIDADES = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince',
  'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const DECENAS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const CENTENAS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

/** Entero de 0 a 999 en letras. */
function menorMil(n: number): string {
  if (n === 100) return 'cien';
  const c = Math.floor(n / 100);
  const r = n % 100;
  const partes: string[] = [];
  if (c) partes.push(CENTENAS[c]);
  if (r < 30) {
    if (r || !c) partes.push(UNIDADES[r]);
  } else {
    const d = Math.floor(r / 10);
    const u = r % 10;
    partes.push(u ? `${DECENAS[d]} y ${UNIDADES[u]}` : DECENAS[d]);
  }
  return partes.join(' ');
}

/** «uno» → «un» y «veintiuno» → «veintiún» cuando va antes de un sustantivo («un mil», «veintiún mil»). */
function apocopar(texto: string): string {
  return texto.replace(/veintiuno$/, 'veintiún').replace(/uno$/, 'un');
}

/** Entero de 0 a 999 999 999 en letras. */
export function enteroEnLetras(n: number): string {
  if (n === 0) return 'cero';
  const millones = Math.floor(n / 1_000_000);
  const miles = Math.floor((n % 1_000_000) / 1000);
  const resto = n % 1000;
  const partes: string[] = [];
  if (millones) partes.push(millones === 1 ? 'un millón' : `${apocopar(enteroEnLetras(millones))} millones`);
  // «un mil»: así se escribe en un contrato ecuatoriano («UN MIL DOSCIENTOS CINCUENTA»).
  if (miles) partes.push(`${apocopar(menorMil(miles))} mil`);
  if (resto) partes.push(menorMil(resto));
  return partes.join(' ');
}

/**
 * Valor en letras al estilo de un contrato ecuatoriano:
 * 1250 → «UN MIL DOSCIENTOS CINCUENTA 00/100 DÓLARES DE LOS ESTADOS UNIDOS DE AMÉRICA».
 * Devuelve '' si no es un número válido (negativo, vacío o de mil millones en adelante).
 */
export function dineroEnLetras(valor: number | string | null | undefined): string {
  if (valor === null || valor === undefined || valor === '') return '';
  const n = typeof valor === 'number' ? valor : Number(String(valor).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n >= 1_000_000_000) return '';
  const centavos = Math.round(n * 100);
  const enteros = Math.floor(centavos / 100);
  const cts = String(centavos % 100).padStart(2, '0');
  // Un dólar es «UN», no «UNO»; cualquier otro final «uno» también se apocopa antes de «dólares».
  const letras = apocopar(enteroEnLetras(enteros));
  return `${letras.toUpperCase()} ${cts}/100 DÓLARES DE LOS ESTADOS UNIDOS DE AMÉRICA`;
}
