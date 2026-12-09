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

/**
 * Número tecleado → número, o null si no lo es. Entiende «1250», «1250.5», «1250,5», «1.250,50», «1,250.00», «1.250» y «$1250».
 * Con las dos marcas, la última es la de los decimales; con una sola repetida («1.250.000») es la de los miles;
 * con una sola vez y tres dígitos después («1.250», «1,250») también es de miles; en otro caso es decimal.
 * Misma regla que `numeroDeDinero` del frontend (`utils/numeroEnLetras.ts`).
 */
function aNumero(valor: unknown): number | null {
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

/** Texto sin mayúsculas, tildes, signos ni espacios repetidos. */
const sinAcentos = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

type CampoPlantilla = {
  variableName?: string | null;
  label?: string | null;
  fieldType?: string | null;
  clientFieldKey?: string | null;
  isClientField?: boolean | null;
};

/**
 * Dato del contrato al que corresponde un campo de la plantilla: la configuración explícita (`clientFieldKey` «contrato:…»)
 * manda; si no hay ninguna, se reconoce por el nombre de la variable o su etiqueta («Servicios contratados», «Valor mensual…»,
 * «…(letras)», «Fecha de inicio»). Misma regla que `claveContratoDe` del frontend (`utils/contratoPlantilla.ts`).
 */
export function claveContratoDe(f: CampoPlantilla): string | null {
  if (f.clientFieldKey) return f.clientFieldKey.startsWith('contrato:') ? f.clientFieldKey : null;
  if (f.isClientField || f.fieldType === 'TABLE' || f.fieldType === 'CONTRACT_NUMBER' || f.fieldType === 'CHECKBOX') return null;
  for (const texto of [f.variableName, f.label]) {
    const t = sinAcentos(texto ?? '');
    if (!t) continue;
    if (/\bservicios? contratados?\b/.test(t)) return 'contrato:servicios';
    if (/\bletras\b/.test(t) && /\b(valor|monto|precio|canon|cuota|mensual|total)\b/.test(t)) {
      return /\bmensual\b/.test(t) || !/\b(total|venta)\b/.test(t) ? 'contrato:valorMensualLetras' : 'contrato:valorTotalLetras';
    }
    if (/\b(valor|monto|canon|cuota)\b.*\bmensual\b|\bmensual\b.*\b(valor|monto|canon|cuota)\b/.test(t)) return 'contrato:valorMensual';
    if (/\b(valor|monto)\b.*\b(total|venta)\b/.test(t)) return 'contrato:valorTotal';
    if (/\bfecha\b.*\b(inicio|comienzo)\b/.test(t)) return 'contrato:fechaInicio';
    if (/\bfecha\b.*\b(fin|finalizacion|vencimiento|termino|terminacion)\b/.test(t)) return 'contrato:fechaFin';
  }
  return null;
}

/** Lo que se inserta en el documento: un texto, una lista o una función que decide según el texto que va justo antes del campo. */
export type ValorPlantilla = string | string[] | ((textoAntes: string) => string);

/**
 * Valor tal como se imprime en el documento para un campo de la plantilla: las fechas en palabras y los valores
 * en dólares. Cualquier otro campo (o un valor que no se pueda leer) queda igual.
 */
export function valorParaDocumento(
  campo: CampoPlantilla,
  valor: string | string[],
): ValorPlantilla {
  if (Array.isArray(valor)) return valor;
  // Clave explícita o reconocida por el nombre del campo (plantillas sin «Datos del contrato» configurado).
  const clave = claveContratoDe(campo);
  if (campo.fieldType === 'DATE' || (clave && CLAVES_FECHA.includes(clave))) {
    return formatearFechaLarga(valor);
  }
  // El «USD» se agrega solo si la plantilla no lo escribió ya justo antes del campo («USD [Valor]», «$ [Valor]»).
  if (clave && CLAVES_DINERO.includes(clave)) {
    return (textoAntes: string) => formatearDinero(valor, !terminaEnMoneda(textoAntes));
  }
  return valor;
}
