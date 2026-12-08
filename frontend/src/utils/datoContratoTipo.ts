// Tipos de los datos propios del contrato. Mismas reglas que
// `backend/src/modules/personal/utils/dato-contrato-tipo.util.ts`: cambiar los dos.
// El tipo solo decide qué campo se muestra y qué se acepta; el documento recibe el valor tal como se escribió.

export type TipoDatoContrato =
  | 'TEXTO'
  | 'TEXTO_LARGO'
  | 'NUMERO'
  | 'DINERO'
  | 'PORCENTAJE'
  | 'FECHA'
  | 'HORA'
  | 'CORREO'
  | 'TELEFONO'
  | 'LISTA'
  | 'SI_NO';

/** Orden y textos del selector de tipo, con una ayuda corta de qué acepta cada uno. */
export const TIPOS_DATO_CONTRATO: { value: TipoDatoContrato; label: string; ayuda: string }[] = [
  { value: 'TEXTO', label: 'Texto', ayuda: 'Cualquier cosa: letras, números, signos.' },
  { value: 'TEXTO_LARGO', label: 'Texto largo', ayuda: 'Párrafos o cláusulas, con saltos de línea.' },
  { value: 'NUMERO', label: 'Número', ayuda: 'Solo cifras, con punto o coma.' },
  { value: 'DINERO', label: 'Dinero', ayuda: 'Un valor como 1.250,50 o $480.' },
  { value: 'PORCENTAJE', label: 'Porcentaje', ayuda: 'Un valor como 15 o 12,5%.' },
  { value: 'FECHA', label: 'Fecha', ayuda: 'dd/mm/aaaa, con calendario.' },
  { value: 'HORA', label: 'Hora', ayuda: 'hh:mm en 24 horas, como 08:00.' },
  { value: 'CORREO', label: 'Correo', ayuda: 'Un correo como nombre@empresa.com.' },
  { value: 'TELEFONO', label: 'Teléfono', ayuda: 'Números y, si quieres, + ( ) - o espacios.' },
  { value: 'LISTA', label: 'Lista de opciones', ayuda: 'Tú escribes las opciones y en cada plantilla se elige una.' },
  { value: 'SI_NO', label: 'Sí / No', ayuda: 'Se elige Sí o No.' },
];

export const nombreTipoDato = (t?: string | null) =>
  TIPOS_DATO_CONTRATO.find((x) => x.value === t)?.label ?? 'Texto';

export const MAX_OPCIONES_LISTA = 40;
export const MAX_LARGO_OPCION = 100;

export const maxValorDeTipo = (tipo: TipoDatoContrato) => (tipo === 'TEXTO_LARGO' ? 3000 : 500);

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

/** Por qué el valor no encaja con el tipo (para mostrar bajo el campo), o null. Vacío siempre encaja. */
export function errorValorDato(tipo: TipoDatoContrato | null | undefined, valor: string, opciones?: string[] | null): string | null {
  const t = tipo ?? 'TEXTO';
  const v = valor.trim();
  if (!v) return null;
  if (v.length > maxValorDeTipo(t)) return `Admite hasta ${maxValorDeTipo(t)} caracteres.`;
  switch (t) {
    case 'TEXTO':
    case 'TEXTO_LARGO':
      return null;
    case 'NUMERO':
      return RE_NUMERO.test(v) ? null : 'Escribe solo un número (puedes usar punto o coma).';
    case 'DINERO':
      return RE_DINERO.test(v) ? null : 'Escribe un valor en dinero, por ejemplo 1.250,50 o $480.';
    case 'PORCENTAJE':
      return RE_PORCENTAJE.test(v) ? null : 'Escribe un porcentaje, por ejemplo 15 o 12,5%.';
    case 'FECHA':
      return fechaReal(v) ? null : 'Escribe una fecha real con el formato dd/mm/aaaa.';
    case 'HORA':
      return RE_HORA.test(v) ? null : 'Escribe la hora como hh:mm (24 horas), por ejemplo 08:00.';
    case 'CORREO':
      return RE_CORREO.test(v) ? null : 'Escribe un correo válido, por ejemplo nombre@empresa.com.';
    case 'TELEFONO':
      return RE_TELEFONO.test(v) ? null : 'Escribe un teléfono: números y, si quieres, + ( ) - o espacios.';
    case 'LISTA':
      return (opciones ?? []).includes(v) ? null : 'Ya no es una de las opciones de la lista: elige una.';
    case 'SI_NO':
      return v === 'Sí' || v === 'No' ? null : 'Elige Sí o No.';
  }
}

/** Opciones escritas una por línea → lista limpia (sin vacías ni repetidas). */
export function opcionesDesdeTexto(texto: string): string[] {
  const out: string[] = [];
  for (const linea of texto.split('\n')) {
    const t = linea.trim();
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

/** Error de la lista de opciones, o null si sirve. */
export function errorOpciones(opciones: string[]): string | null {
  if (opciones.length < 2) return 'Escribe al menos 2 opciones, una por línea.';
  if (opciones.length > MAX_OPCIONES_LISTA) return `Una lista admite hasta ${MAX_OPCIONES_LISTA} opciones.`;
  if (opciones.some((o) => o.length > MAX_LARGO_OPCION)) return `Cada opción admite hasta ${MAX_LARGO_OPCION} caracteres.`;
  return null;
}
