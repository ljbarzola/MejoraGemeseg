// Cómo se escriben las fechas y los valores dentro del documento generado (la plantilla con su PDF).
// Solo cambia lo que se imprime: lo que se guarda en el documento sigue siendo «2026-12-01» y «1250».

const MESES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/** «2026-12-01» (o con hora) → «1 de diciembre de 2026». Si no es una fecha válida devuelve el texto tal cual. */
export function formatearFechaLarga(valor: unknown): string {
  const texto = String(valor ?? '').trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texto);
  if (!m) return texto;
  const anio = Number(m[1]);
  const mes = Number(m[2]);
  const dia = Number(m[3]);
  // Ida y vuelta: rechaza días que no existen (30 de febrero).
  const f = new Date(Date.UTC(anio, mes - 1, dia));
  if (f.getUTCFullYear() !== anio || f.getUTCMonth() !== mes - 1 || f.getUTCDate() !== dia) return texto;
  return `${dia} de ${MESES[mes - 1]} de ${anio}`;
}

/** Número tecleado («1250», «1250.5», «1250,5», «1.250,50») → número, o null si no lo es. */
function aNumero(valor: unknown): number | null {
  let t = String(valor ?? '').trim().replace(/\s/g, '').replace(/^USD/i, '').replace(/^\$/, '');
  if (!t) return null;
  if (t.includes('.') && t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (t.includes(',')) t = t.replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** ¿El texto termina en una marca de moneda («USD», «US$», «$», «dólares»), sin importar mayúsculas ni espacios? */
export function terminaEnMoneda(texto: string): boolean {
  return /(usd|us\$|\$|d[óo]lares)\s*$/i.test(texto.replace(/\u00a0/g, ' '));
}

/**
 * 1250 → «USD 1.250,00» (punto para los miles, coma para los decimales). Con `conMoneda: false` (la plantilla ya escribió
 * «USD» o «$» antes del campo) solo «1.250,00». Si no es un número devuelve el texto tal cual.
 */
export function formatearDinero(valor: unknown, conMoneda = true): string {
  const n = aNumero(valor);
  if (n === null) return String(valor ?? '');
  const centavos = Math.round(Math.abs(n) * 100);
  const enteros = Math.floor(centavos / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const cts = String(centavos % 100).padStart(2, '0');
  return `${n < 0 ? '-' : ''}${conMoneda ? 'USD ' : ''}${enteros},${cts}`;
}

const CLAVES_DINERO = ['contrato:valorMensual', 'contrato:valorTotal'];
const CLAVES_FECHA = ['contrato:fechaInicio', 'contrato:fechaFin'];

/** Lo que se inserta en el documento: un texto, una lista o una función que decide según el texto que va justo antes del campo. */
export type ValorPlantilla = string | string[] | ((textoAntes: string) => string);

/**
 * Valor tal como se imprime en el documento para un campo de la plantilla: las fechas en palabras y los valores
 * en dólares. Cualquier otro campo (o un valor que no se pueda leer) queda igual.
 */
export function valorParaDocumento(
  campo: { fieldType?: string | null; clientFieldKey?: string | null },
  valor: string | string[],
): ValorPlantilla {
  if (Array.isArray(valor)) return valor;
  if (campo.fieldType === 'DATE' || (campo.clientFieldKey && CLAVES_FECHA.includes(campo.clientFieldKey))) {
    return formatearFechaLarga(valor);
  }
  // El «USD» se agrega solo si la plantilla no lo escribió ya justo antes del campo («USD [Valor]», «$ [Valor]»).
  if (campo.clientFieldKey && CLAVES_DINERO.includes(campo.clientFieldKey)) {
    return (textoAntes: string) => formatearDinero(valor, !terminaEnMoneda(textoAntes));
  }
  return valor;
}
