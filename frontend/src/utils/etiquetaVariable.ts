/**
 * Etiquetas legibles para las variables de una plantilla de documento.
 *
 * Una variable llega del Word como `[FECHA_EN_LETRAS]` o `[ANIO]`. Si la etiqueta por defecto fuera el
 * nombre tal cual, el formulario de «Generar documento» mostraría «FECHA EN LETRAS» o «ANIO». Aquí se
 * convierte en «Fecha en letras» y «Año», con tildes y ñ en las palabras más comunes. La etiqueta sigue
 * siendo editable en la configuración de la plantilla: esto solo cambia el valor por defecto.
 */

// Palabras que en un nombre de variable se escriben sin tilde (porque en el Word no se usan), con su forma correcta.
const PALABRAS: Record<string, string> = {
  anio: 'año',
  ano: 'año',
  dia: 'día',
  dias: 'días',
  numero: 'número',
  cedula: 'cédula',
  direccion: 'dirección',
  telefono: 'teléfono',
  razon: 'razón',
  compania: 'compañía',
  funcion: 'función',
  ubicacion: 'ubicación',
  area: 'área',
  codigo: 'código',
  periodo: 'período',
  nacion: 'nación',
  informacion: 'información',
  credito: 'crédito',
  maximo: 'máximo',
  minimo: 'mínimo',
  // Siglas: siempre en mayúsculas.
  ruc: 'RUC',
  ci: 'CI',
};

/** «FECHA_EN_LETRAS» → «Fecha en letras»; «ANIO» → «Año»; «RUC» → «RUC». */
export function etiquetaDeVariable(variable: string): string {
  const palabras = variable
    .trim()
    .toLowerCase()
    .replace(/_+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => PALABRAS[p] ?? p);
  if (palabras.length === 0) return '';
  const texto = palabras.join(' ');
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** ¿La etiqueta es solo el nombre de la variable sin arreglar (`ANIO` o `FECHA EN LETRAS`)? */
export function esEtiquetaCruda(etiqueta: string | null | undefined, variable: string): boolean {
  const e = (etiqueta ?? '').trim();
  if (!e) return true;
  return e === variable || e === variable.replace(/_/g, ' ');
}

/** La etiqueta guardada si alguien la escribió; si es el nombre crudo de la variable (o está vacía), la legible. */
export function etiquetaLegible(etiqueta: string | null | undefined, variable: string): string {
  return esEtiquetaCruda(etiqueta, variable) ? etiquetaDeVariable(variable) : (etiqueta ?? '').trim();
}
