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
 * Valor tecleado → número, o null si no lo es. Entiende «1250», «1250.50», «1.250,00», «1,250.00», «1.250», «$1250» y «USD 1 250».
 * Con las dos marcas, la última es la de los decimales; con una sola repetida («1.250.000») es la de los miles;
 * con una sola vez y tres dígitos después («1.250», «1,250») también es de miles; en otro caso es decimal («1250,5»).
 * Misma regla que `aNumero` del backend (`documento-formato.util.ts`): si una cambia, cambia la otra.
 */
export function numeroDeDinero(valor: unknown): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null;
  const t = String(valor ?? '').trim().replace(/\s/g, '').replace(/^(usd|us\$|\$)+/i, '').replace(/(usd|us\$|\$|d[óo]lares)$/i, '');
  if (!/^-?\d[\d.,]*$/.test(t)) return null;
  const ultimoPunto = t.lastIndexOf('.');
  const ultimaComa = t.lastIndexOf(',');
  let limpio: string;
  if (ultimoPunto >= 0 && ultimaComa >= 0) {
    const decimal = ultimoPunto > ultimaComa ? '.' : ',';
    const miles = decimal === '.' ? ',' : '.';
    limpio = t.split(miles).join('').replace(decimal, '.');
  } else if (ultimoPunto >= 0 || ultimaComa >= 0) {
    const marca = ultimoPunto >= 0 ? '.' : ',';
    const veces = t.split(marca).length - 1;
    const esMiles = veces > 1 || /^-?[1-9]\d{0,2}[.,]\d{3}$/.test(t);
    limpio = esMiles ? t.split(marca).join('') : t.replace(marca, '.');
  } else {
    limpio = t;
  }
  const n = Number(limpio);
  return Number.isFinite(n) ? n : null;
}

/**
 * Valor en letras al estilo de un contrato ecuatoriano:
 * 1250 → «UN MIL DOSCIENTOS CINCUENTA 00/100 DÓLARES DE LOS ESTADOS UNIDOS DE AMÉRICA».
 * Devuelve '' si no es un número válido (negativo, vacío o de mil millones en adelante).
 */
export function dineroEnLetras(valor: number | string | null | undefined): string {
  if (valor === null || valor === undefined || valor === '') return '';
  const n = numeroDeDinero(valor);
  if (n === null || !Number.isFinite(n) || n < 0 || n >= 1_000_000_000) return '';
  const centavos = Math.round(n * 100);
  const enteros = Math.floor(centavos / 100);
  const cts = String(centavos % 100).padStart(2, '0');
  // Un dólar es «UN», no «UNO»; cualquier otro final «uno» también se apocopa antes de «dólares».
  const letras = apocopar(enteroEnLetras(enteros));
  return `${letras.toUpperCase()} ${cts}/100 DÓLARES DE LOS ESTADOS UNIDOS DE AMÉRICA`;
}
