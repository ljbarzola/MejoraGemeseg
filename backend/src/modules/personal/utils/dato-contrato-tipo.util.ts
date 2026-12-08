// Tipos de los datos propios del contrato (Jornada, Sueldo, Plazo…). El tipo solo decide qué campo se
// muestra y qué se acepta al escribirlo; el documento recibe el valor TAL COMO se escribió (nada se
// reformatea). Mismas reglas en `frontend/src/utils/datoContratoTipo.ts`: cambiar los dos.

export const TIPOS_DATO_CONTRATO = [
  'TEXTO',
  'TEXTO_LARGO',
  'NUMERO',
  'DINERO',
  'PORCENTAJE',
  'FECHA',
  'HORA',
  'CORREO',
  'TELEFONO',
  'LISTA',
  'SI_NO',
] as const;
export type TipoDatoContrato = (typeof TIPOS_DATO_CONTRATO)[number];

export const NOMBRE_TIPO_DATO_CONTRATO: Record<TipoDatoContrato, string> = {
  TEXTO: 'Texto',
  TEXTO_LARGO: 'Texto largo',
  NUMERO: 'Número',
  DINERO: 'Dinero',
  PORCENTAJE: 'Porcentaje',
  FECHA: 'Fecha',
  HORA: 'Hora',
  CORREO: 'Correo',
  TELEFONO: 'Teléfono',
  LISTA: 'Lista de opciones',
  SI_NO: 'Sí / No',
};

/** Largo máximo del valor: el texto largo es para cláusulas o párrafos. */
export const MAX_VALOR_TEXTO = 500;
export const MAX_VALOR_TEXTO_LARGO = 3000;
export const MAX_OPCIONES_LISTA = 40;
export const MAX_LARGO_OPCION = 100;

export function esTipoDatoContrato(t: unknown): t is TipoDatoContrato {
  return typeof t === 'string' && (TIPOS_DATO_CONTRATO as readonly string[]).includes(t);
}

export function maxValorDeTipo(tipo: TipoDatoContrato): number {
  return tipo === 'TEXTO_LARGO' ? MAX_VALOR_TEXTO_LARGO : MAX_VALOR_TEXTO;
}

// Cifras con separadores de miles y decimales (punto o coma) y signo opcional: 1.250,50 · 1,250.50 · -3
const CIFRA = String.raw`-?\s?\d[\d.,\s]*`;
const RE_NUMERO = new RegExp(`^${CIFRA}$`);
const RE_DINERO = new RegExp(String.raw`^(\$|USD)?\s?${CIFRA}\s?(\$|USD|dólares)?$`, 'i');
const RE_PORCENTAJE = new RegExp(String.raw`^${CIFRA}\s?%?$`);
const RE_FECHA = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const RE_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const RE_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RE_TELEFONO = /^\+?[\d\s()-]{6,20}$/;

function fechaReal(v: string): boolean {
  const m = RE_FECHA.exec(v);
  if (!m) return false;
  const dia = +m[1];
  const mes = +m[2];
  const anio = +m[3];
  if (mes < 1 || mes > 12 || dia < 1) return false;
  return dia <= new Date(anio, mes, 0).getDate();
}

/**
 * Por qué un valor no encaja con el tipo, o null si encaja. Vacío siempre encaja (un dato puede quedar
 * sin llenar). El texto acepta cualquier carácter: letras, números, signos, tildes, saltos de línea.
 */
export function errorValorDatoContrato(
  tipo: TipoDatoContrato,
  valor: string,
  opciones?: string[] | null,
): string | null {
  const v = valor.trim();
  if (!v) return null;
  if (v.length > maxValorDeTipo(tipo))
    return `admite hasta ${maxValorDeTipo(tipo)} caracteres.`;
  switch (tipo) {
    case 'TEXTO':
    case 'TEXTO_LARGO':
      return null;
    case 'NUMERO':
      return RE_NUMERO.test(v) ? null : 'escribe solo un número (puedes usar punto o coma).';
    case 'DINERO':
      return RE_DINERO.test(v) ? null : 'escribe un valor en dinero, por ejemplo 1.250,50 o $480.';
    case 'PORCENTAJE':
      return RE_PORCENTAJE.test(v) ? null : 'escribe un porcentaje, por ejemplo 15 o 12,5%.';
    case 'FECHA':
      return fechaReal(v) ? null : 'escribe una fecha real con el formato dd/mm/aaaa.';
    case 'HORA':
      return RE_HORA.test(v) ? null : 'escribe la hora como hh:mm (24 horas), por ejemplo 08:00.';
    case 'CORREO':
      return RE_CORREO.test(v) ? null : 'escribe un correo válido, por ejemplo nombre@empresa.com.';
    case 'TELEFONO':
      return RE_TELEFONO.test(v) ? null : 'escribe un teléfono: números y, si quieres, + ( ) - o espacios.';
    case 'LISTA':
      return (opciones ?? []).includes(v) ? null : 'elige una de las opciones de la lista.';
    case 'SI_NO':
      return v === 'Sí' || v === 'No' ? null : 'elige Sí o No.';
  }
}

/** Opciones de una lista: sin vacías ni repetidas, recortadas. Error si la lista es inválida. */
export function opcionesListaValidas(crudas: unknown): { opciones: string[]; error?: string } {
  const lista = Array.isArray(crudas) ? crudas : [];
  const opciones: string[] = [];
  for (const o of lista) {
    if (typeof o !== 'string') continue;
    const t = o.trim();
    if (!t || opciones.includes(t)) continue;
    if (t.length > MAX_LARGO_OPCION)
      return { opciones, error: `Cada opción admite hasta ${MAX_LARGO_OPCION} caracteres.` };
    opciones.push(t);
  }
  if (opciones.length < 2) return { opciones, error: 'Una lista necesita al menos 2 opciones.' };
  if (opciones.length > MAX_OPCIONES_LISTA)
    return { opciones, error: `Una lista admite hasta ${MAX_OPCIONES_LISTA} opciones.` };
  return { opciones };
}
