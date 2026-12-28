/**
 * Importar guardias desde cualquier Excel (RRHH, 2026-12-18): lectura de la hoja, emparejamiento de columnas por
 * sinónimos y formas del dato, y normalización de cada celda (cédula, fechas en varios formatos, sí/no, listas).
 * Todo son funciones puras, sin base de datos ni Nest: las usa `PadronImportarService` y se prueban solas.
 * NADA de aquí toca Drive.
 */
import { cedulaPersonaValida } from '../utils/identidad-persona.util';
import { provinciaDeNombreEntidad } from '../utils/entidad-folder-format.util';

// ───────────────────────────── Campos que se pueden llenar ─────────────────────────────

export type TipoCampoImport = 'texto' | 'cedula' | 'fecha' | 'sino' | 'sexo' | 'estadoCivil' | 'cargo' | 'correo' | 'telefono' | 'numero' | 'lista';

export interface CampoImport {
  clave: string;
  etiqueta: string;
  tipo: TipoCampoImport;
  /** Opciones de un campo personalizado tipo lista. */
  opciones?: string[];
  /** Campo personalizado de la ficha (clave `campo:<key>`). */
  personalizado?: boolean;
}

/** Campos fijos que viajan en la fila del borrador. */
export const CAMPOS_FIJOS_IMPORT: CampoImport[] = [
  { clave: 'cedula', etiqueta: 'Cédula', tipo: 'cedula' },
  { clave: 'apellidos', etiqueta: 'Apellidos', tipo: 'texto' },
  { clave: 'nombres', etiqueta: 'Nombres', tipo: 'texto' },
  { clave: 'grupo', etiqueta: 'Entidad', tipo: 'texto' },
  { clave: 'telefono', etiqueta: 'Teléfono', tipo: 'telefono' },
  { clave: 'correo', etiqueta: 'Correo', tipo: 'correo' },
  { clave: 'cargo', etiqueta: 'Cargo', tipo: 'cargo' },
  { clave: 'fechaIngreso', etiqueta: 'Fecha de ingreso', tipo: 'fecha' },
  { clave: 'sexo', etiqueta: 'Sexo', tipo: 'sexo' },
  { clave: 'estadoCivil', etiqueta: 'Estado civil', tipo: 'estadoCivil' },
  { clave: 'lugarResidencia', etiqueta: 'Lugar de residencia', tipo: 'texto' },
  { clave: 'bachiller', etiqueta: 'Bachiller (Sí/No)', tipo: 'sino' },
  { clave: 'nivelI', etiqueta: 'Nivel I hecho (Sí/No)', tipo: 'sino' },
  { clave: 'nivelIFecha', etiqueta: 'Nivel I: fecha', tipo: 'fecha' },
  { clave: 'nivelII', etiqueta: 'Nivel II hecho (Sí/No)', tipo: 'sino' },
  { clave: 'nivelIIFecha', etiqueta: 'Nivel II: fecha', tipo: 'fecha' },
  { clave: 'ultimoEntrenamiento', etiqueta: 'Reentrenamiento: última fecha', tipo: 'fecha' },
];

/** Campos que solo existen como columna de ENTRADA (se reparten en apellidos y nombres). */
export const CAMPOS_NOMBRE_JUNTO: CampoImport[] = [
  { clave: 'apellidosNombres', etiqueta: 'Apellidos y nombres (juntos)', tipo: 'texto' },
  { clave: 'nombresApellidos', etiqueta: 'Nombres y apellidos (juntos)', tipo: 'texto' },
];

export const CLAVE_PERSONALIZADO = 'campo:';

// ───────────────────────────── Texto y celdas ─────────────────────────────

/** Minúsculas, sin tildes, solo letras y números separados por un espacio. */
export function normalizar(t: unknown): string {
  return String(t ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Valor de una celda de ExcelJS como texto (fechas como AAAA-MM-DD; fórmulas, su resultado). */
export function celdaATexto(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString().slice(0, 10);
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(6)));
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (typeof v === 'string') return v.replace(/\s+/g, ' ').trim();
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText)) return celdaATexto((o.richText as { text?: string }[]).map((x) => x.text ?? '').join(''));
    if ('result' in o) return celdaATexto(o.result);
    if (typeof o.text === 'string') return celdaATexto(o.text);
    if ('error' in o) return '';
  }
  return '';
}

/** Lee un CSV (separador coma, punto y coma o tabulación; comillas dobles). */
export function leerCsv(contenido: string): string[][] {
  const texto = contenido.replace(/^﻿/, '');
  const primera = texto.split(/\r?\n/, 1)[0] ?? '';
  const cuenta = (c: string) => primera.split(c).length - 1;
  const sep = [';', '\t', ','].sort((a, b) => cuenta(b) - cuenta(a))[0];
  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = '';
  let comillas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') { celda += '"'; i++; }
      else if (c === '"') comillas = false;
      else celda += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(celda); celda = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      fila.push(celda); filas.push(fila); fila = []; celda = '';
    } else celda += c;
  }
  if (celda !== '' || fila.length) { fila.push(celda); filas.push(fila); }
  return filas.map((f) => f.map((x) => x.replace(/\s+/g, ' ').trim()));
}

// ───────────────────────────── Sí / No ─────────────────────────────

const SI = new Set(['si', 's', 'yes', 'y', 'true', 'verdadero', '1', 'x', 'ok', 'completo', 'completado', 'hecho', 'aprobado', 'tiene', 'cumple']);
const NO = new Set(['no', 'n', 'false', 'falso', '0', 'ninguno', 'nunca', 'incompleto', 'pendiente de hacer']);
/** Textos que significan «no hay dato» (no son un error). */
const VACIOS = new Set(['', '-', '--', '—', 'n a', 'na', 'no aplica', 'sin dato', 's d', 'sd', 'null', 'ninguna', 'por confirmar']);

export const esVacio = (v: unknown): boolean => VACIOS.has(normalizar(v)) && !SI.has(normalizar(v));

/** true / false / null (vacío) o 'ambiguo' si no se entiende. */
export function leerSiNo(v: unknown): boolean | null | 'ambiguo' {
  const t = normalizar(v);
  if (esVacio(t) && t !== 'no') return null;
  if (SI.has(t)) return true;
  if (NO.has(t)) return false;
  return 'ambiguo';
}

// ───────────────────────────── Fechas ─────────────────────────────

const MESES: Record<string, number> = {
  enero: 1, ene: 1, febrero: 2, feb: 2, marzo: 3, mar: 3, abril: 4, abr: 4, mayo: 5, may: 5, junio: 6, jun: 6,
  julio: 7, jul: 7, agosto: 8, ago: 8, septiembre: 9, setiembre: 9, sep: 9, sept: 9, set: 9, octubre: 10, oct: 10,
  noviembre: 11, nov: 11, diciembre: 12, dic: 12,
};

export interface FechaLeida {
  iso: string | null;
  /** Avisos que se le muestran a RRHH (día supuesto, mes/día invertidos…). */
  aviso?: string;
  /** El texto no se pudo leer como fecha. */
  ilegible?: boolean;
}

const dosDigitos = (n: number) => String(n).padStart(2, '0');

function diaReal(a: number, m: number, d: number): string | null {
  if (a < 1900 || a > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const f = new Date(Date.UTC(a, m - 1, d));
  if (f.getUTCFullYear() !== a || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null;
  return `${String(a).padStart(4, '0')}-${dosDigitos(m)}-${dosDigitos(d)}`;
}

/** Año de dos cifras: hasta el año siguiente al actual es 20xx; después, 19xx. */
function anioLargo(a: number, hoyAnio: number): number {
  if (a >= 100) return a;
  return a <= (hoyAnio + 1) % 100 ? 2000 + a : 1900 + a;
}

/** Serie de fecha de Excel (días desde 1899-12-30) → AAAA-MM-DD, solo si cae en un rango razonable. */
function desdeSerie(n: number): string | null {
  if (!Number.isFinite(n) || n < 20000 || n > 73000) return null;
  return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Lee una fecha escrita de muchas formas: 2024-03-05, 05/03/2024, 5-3-24, 5.3.2024, «marzo 2024» (se toma el día 1 y se avisa),
 * «5 de marzo de 2024», «05-mar-24» y la serie numérica de Excel. Día/mes (Ecuador); si el segundo número es mayor a 12 se lee mes/día y se avisa.
 */
export function leerFecha(valor: unknown, hoy: string = new Date().toISOString().slice(0, 10)): FechaLeida {
  const crudo = String(valor ?? '').trim();
  if (esVacio(crudo)) return { iso: null };
  const hoyAnio = Number(hoy.slice(0, 4));
  const t = normalizar(crudo).replace(/ de /g, ' ').replace(/\s+/g, ' ');
  let m: RegExpExecArray | null;

  if (/^\d{5}(\.\d+)?$/.test(crudo)) {
    const s = desdeSerie(Number(crudo));
    if (s) return { iso: s };
  }
  // AAAA-MM-DD, AAAA/MM/DD (con o sin hora)
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s].*)?$/.exec(crudo))) {
    const iso = diaReal(+m[1], +m[2], +m[3]);
    return iso ? { iso } : { iso: null, ilegible: true };
  }
  // DD/MM/AAAA, D-M-AA, D.M.AAAA
  if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(crudo))) {
    const [a, b, c] = [+m[1], +m[2], anioLargo(+m[3], hoyAnio)];
    const normal = diaReal(c, b, a);
    if (normal) return { iso: normal };
    const invertida = diaReal(c, a, b);
    if (invertida) return { iso: invertida, aviso: 'Se leyó como mes/día/año porque el segundo número es mayor a 12.' };
    return { iso: null, ilegible: true };
  }
  // «5 marzo 2024», «05 mar 24» (palabras ya sin tildes ni «de»)
  if ((m = /^(\d{1,2}) ([a-z]+) (\d{2}|\d{4})$/.exec(t)) && MESES[m[2]]) {
    const iso = diaReal(anioLargo(+m[3], hoyAnio), MESES[m[2]], +m[1]);
    return iso ? { iso } : { iso: null, ilegible: true };
  }
  // «marzo 2024», «mar-24», «2024 marzo» (sin día: se toma el 1)
  if ((m = /^([a-z]+) (\d{2}|\d{4})$/.exec(t)) && MESES[m[1]]) {
    const anio = anioLargo(+m[2], hoyAnio);
    const iso = diaReal(anio, MESES[m[1]], 1);
    return iso ? { iso, aviso: `Solo trae mes y año: se tomó el día 1 de ${m[1]} de ${anio}.` } : { iso: null, ilegible: true };
  }
  if ((m = /^(\d{4}) ([a-z]+)$/.exec(t)) && MESES[m[2]]) {
    const iso = diaReal(+m[1], MESES[m[2]], 1);
    return iso ? { iso, aviso: `Solo trae mes y año: se tomó el día 1 de ${m[2]} de ${m[1]}.` } : { iso: null, ilegible: true };
  }
  // MM/AAAA
  if ((m = /^(\d{1,2})[-/.](\d{4})$/.exec(crudo))) {
    const iso = diaReal(+m[2], +m[1], 1);
    return iso ? { iso, aviso: `Solo trae mes y año: se tomó el día 1 de ${dosDigitos(+m[1])}/${m[2]}.` } : { iso: null, ilegible: true };
  }
  return { iso: null, ilegible: true };
}

// ───────────────────────────── Nombres, cédula, teléfono ─────────────────────────────

/** Reparte «APELLIDOS NOMBRES» (apellidos primero) o «NOMBRES APELLIDOS» en apellidos y nombres, con la convención de dos apellidos. */
export function repartirNombre(completo: string, apellidosPrimero: boolean): { apellidos: string; nombres: string } {
  const p = completo.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (p.length === 0) return { apellidos: '', nombres: '' };
  if (p.length === 1) return { apellidos: p[0], nombres: '' };
  if (p.length === 2) return apellidosPrimero ? { apellidos: p[0], nombres: p[1] } : { apellidos: p[1], nombres: p[0] };
  if (apellidosPrimero) return { apellidos: p.slice(0, 2).join(' '), nombres: p.slice(2).join(' ') };
  return { apellidos: p.slice(-2).join(' '), nombres: p.slice(0, -2).join(' ') };
}

export interface CedulaLeida {
  valor: string;
  error?: string;
  aviso?: string;
}

/**
 * Cédula ecuatoriana (10 dígitos con dígito verificador) u otro documento de 5 a 20 caracteres. Un cero perdido por Excel (9 dígitos) se repone.
 * Un número que no pasa como cédula es un AVISO (se puede cargar igual). Solo es error lo que no sirve como documento
 * (claves internas ID/TEMP/SC, símbolos o un largo fuera de 5 a 20).
 */
export function leerCedula(valor: unknown): CedulaLeida {
  const invalida = 'Cédula inválida';
  let t = String(valor ?? '').replace(/[\s.\-]/g, '').toUpperCase();
  if (/^\d+E\+\d+$/.test(t)) t = String(Math.round(Number(t)));
  if (!t) return { valor: '' };
  if (/^(ID|TEMP|SC)/.test(t) || !/^[A-Z0-9]{5,20}$/.test(t)) return { valor: t, error: invalida };
  if (/[A-Z]/.test(t)) return { valor: t, aviso: 'Tiene letras: se tomó como pasaporte u otro documento, no como cédula.' };
  if (/^\d{9}$/.test(t) && cedulaPersonaValida(`0${t}`)) return { valor: `0${t}`, aviso: 'Excel había quitado el cero inicial; se repuso.' };
  return t.length === 10 && cedulaPersonaValida(t) ? { valor: t } : { valor: t, aviso: invalida };
}

/** Teléfono: solo dígitos y +; repone el 0 que Excel quita a los celulares de 9 dígitos. */
export function leerTelefono(valor: unknown): { valor: string; error?: string } {
  let t = String(valor ?? '').replace(/[^\d+]/g, '');
  if (!t) return { valor: '' };
  if (/^9\d{8}$/.test(t)) t = `0${t}`;
  if (t.replace(/\D/g, '').length < 7 || t.length > 20) return { valor: t, error: 'El teléfono no parece válido.' };
  return { valor: t };
}

export const CORREO_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function leerSexo(valor: unknown): string | null | 'ambiguo' {
  const t = normalizar(valor);
  if (esVacio(t)) return null;
  if (['m', 'masculino', 'hombre', 'varon', 'h'].includes(t)) return 'Masculino';
  if (['f', 'femenino', 'mujer'].includes(t)) return 'Femenino';
  return 'ambiguo';
}

export function leerEstadoCivil(valor: unknown): string | null | 'ambiguo' {
  const t = normalizar(valor);
  if (esVacio(t)) return null;
  if (/^solter/.test(t) || t === 's') return 'Soltero/a';
  if (/^casad/.test(t) || t === 'c') return 'Casado/a';
  if (/^(union|unido|union libre|union de hecho|conviviente|u l)/.test(t)) return 'Unión de hecho';
  if (/^divorciad/.test(t) || t === 'd') return 'Divorciado/a';
  if (/^viud/.test(t) || t === 'v') return 'Viudo/a';
  return 'ambiguo';
}

// ───────────────────────────── Entidad ─────────────────────────────

/** Palabras que no distinguen a una entidad de otra. */
const RELLENO_ENTIDAD = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'y', 'e', 'ejemplo', 's', 'a', 'sa', 'cia', 'ltda', 'sas', 'ep']);
/** Una sola de estas palabras no alcanza para saber de qué entidad se habla. */
export const GENERICAS_ENTIDAD = new Set(['hospital', 'clinica', 'colegio', 'escuela', 'unidad', 'educativa', 'universidad', 'instituto', 'ministerio', 'gad', 'municipio', 'agencia', 'centro', 'banco', 'empresa', 'cooperativa', 'fundacion', 'corporacion', 'edificio', 'conjunto', 'general']);

export function palabrasEntidad(nombre: string): string[] {
  const n = String(nombre ?? '').trim();
  const sinProvincia = provinciaDeNombreEntidad(n) ? n.split('-').slice(1).join('-') : n;
  return normalizar(sinProvincia).split(' ').filter((p) => p && !RELLENO_ENTIDAD.has(p));
}

/** Iguales, o con una sola letra distinta en palabras largas (una errata o el plural). */
export function mismaPalabra(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1 || /\d/.test(a + b)) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}

/**
 * La entidad del sistema a la que se refiere un texto del archivo, o null. Tolera mayúsculas, tildes, «S.A.», «EJEMPLO»,
 * el «Provincia - » del nombre oficial, una errata y nombres abreviados. Si dos entidades sirven por igual, no adivina.
 */
export function emparejarEntidad(texto: string, entidades: readonly string[]): string | null {
  const candidatas = entidades.map((nombre) => ({ nombre, p: palabrasEntidad(nombre) })).filter((c) => c.p.length);
  // Dos títulos seguidos llegan juntos («Entidad · Puesto»): se prueba el conjunto y luego cada parte.
  const partes = String(texto ?? '').split(' · ');
  for (const parte of partes.length > 1 ? [String(texto), ...partes] : partes) {
    const t = palabrasEntidad(parte);
    if (!t.length) continue;
    const exacta = candidatas.find((c) => c.p.join(' ') === t.join(' '));
    if (exacta) return exacta.nombre;
    const parecidas = candidatas.filter((c) => {
      const [corta, larga] = t.length <= c.p.length ? [t, c.p] : [c.p, t];
      if (corta.length === 1 && (corta[0].length < 3 || GENERICAS_ENTIDAD.has(corta[0]))) return false;
      return corta.every((a) => larga.some((b) => mismaPalabra(a, b)));
    });
    if (parecidas.length === 1) return parecidas[0].nombre;
  }
  return null;
}

// ───────────────────────────── Emparejar columnas ─────────────────────────────

export interface ColumnaLeida {
  indice: number;
  encabezado: string;
  /** Valores de ejemplo (no vacíos). */
  muestras: string[];
}

/** Sinónimos de encabezado, ya normalizados. Coincidencia exacta pesa más que «contiene». */
const SINONIMOS: { campo: string; exactos: string[]; contiene?: string[] }[] = [
  { campo: 'cedula', exactos: ['cedula', 'ci', 'c i', 'cc', 'dni', 'id', 'cedula de identidad', 'identificacion', 'numero de cedula', 'no cedula', 'nro cedula', 'n cedula', 'documento', 'documento de identidad', 'cedula ciudadania', 'cedula de ciudadania'], contiene: ['cedula', 'identificacion'] },
  { campo: 'apellidosNombres', exactos: ['apellidos y nombres', 'apellidos nombres', 'apellido y nombre', 'apellidos y nombres completos'], contiene: ['apellidos y nombres', 'apellidos nombres'] },
  { campo: 'nombresApellidos', exactos: ['nombres y apellidos', 'nombres apellidos', 'nombre y apellido', 'nombre completo', 'nombres completos', 'guardia', 'guardias', 'nombre del guardia', 'nombre guardia', 'nombre del personal', 'personal', 'colaborador', 'agente', 'empleado', 'trabajador'], contiene: ['nombres y apellidos', 'nombres apellidos', 'nombre completo'] },
  { campo: 'apellidos', exactos: ['apellidos', 'apellido', 'primer apellido', 'apellido paterno', 'apellido materno', 'segundo apellido'] },
  { campo: 'nombres', exactos: ['nombres', 'nombre', 'primer nombre', 'segundo nombre'] },
  { campo: 'grupo', exactos: ['entidad', 'cliente', 'institucion', 'proyecto', 'lugar de trabajo', 'puesto de trabajo', 'puesto de servicio', 'punto de servicio', 'sitio', 'unidad', 'agencia', 'sector', 'ubicacion', 'grupo en el archivo'], contiene: ['lugar de trabajo', 'puesto de trabajo'] },
  { campo: 'telefono', exactos: ['telefono', 'tel', 'celular', 'movil', 'whatsapp', 'numero de celular', 'telefono celular', 'cel', 'contacto'], contiene: ['telefono', 'celular'] },
  { campo: 'correo', exactos: ['correo', 'email', 'e mail', 'mail', 'correo electronico', 'e-mail'], contiene: ['correo', 'email', 'e mail'] },
  { campo: 'cargo', exactos: ['cargo', 'puesto', 'funcion', 'rol', 'cargo actual'], contiene: ['cargo'] },
  { campo: 'fechaIngreso', exactos: ['fecha de ingreso', 'fecha ingreso', 'ingreso', 'f ingreso', 'fecha de inicio', 'inicio', 'fecha de contratacion', 'fecha inicio', 'f de ingreso', 'f ingreso', 'fecha entrada'], contiene: ['fecha de ingreso', 'fecha ingreso'] },
  { campo: 'sexo', exactos: ['sexo', 'genero'] },
  { campo: 'estadoCivil', exactos: ['estado civil', 'est civil'], contiene: ['estado civil'] },
  { campo: 'lugarResidencia', exactos: ['residencia', 'lugar de residencia', 'ciudad', 'ciudad de residencia', 'domicilio'], contiene: ['residencia'] },
  { campo: 'bachiller', exactos: ['bachiller', 'bachillerato', 'es bachiller', 'titulo de bachiller'], contiene: ['bachiller'] },
];

/** Palabras que, en un encabezado de nivel, lo vuelven una fecha. */
const SEÑALES_FECHA = ['fecha', 'f', 'fec'];

/** Qué campo es un encabezado de «Nivel I / II» o de reentrenamiento, o null. */
function campoEspecial(encab: string): string | null {
  const t = normalizar(encab);
  const pegado = t.replace(/ /g, '');
  const palabras = t.split(' ');
  if (/venc/.test(pegado) || /proxim/.test(pegado) || /estado/.test(pegado)) {
    if (/entren|nivel/.test(pegado)) return 'ignorar';
  }
  if (palabras.includes('nivel') || /nivel(i|1|ii|2|uno|dos)\b/.test(pegado) || /^niv\b/.test(t)) {
    const nivel2 = palabras.some((p) => p === 'ii' || p === '2' || p === 'dos') || /nivel(ii|2|dos)/.test(pegado);
    const nivel1 = palabras.some((p) => p === 'i' || p === '1' || p === 'uno') || /nivel(i|1|uno)/.test(pegado);
    const fecha = palabras.some((p) => SEÑALES_FECHA.includes(p));
    if (nivel2) return fecha ? 'nivelIIFecha' : 'nivelII';
    if (nivel1) return fecha ? 'nivelIFecha' : 'nivelI';
  }
  if (/reentren/.test(pegado) || /ultimoentren|ultentren|fechaentren|entrenamiento/.test(pegado)) return 'ultimoEntrenamiento';
  return null;
}

/** Lo que se ve en la columna (primeras celdas) sirve de respaldo cuando el encabezado no dice nada. */
function porContenido(muestras: string[]): string | null {
  const m = muestras.filter((x) => x.trim() !== '').slice(0, 12);
  if (m.length < 2) return null;
  const parte = (f: (x: string) => boolean) => m.filter(f).length / m.length;
  if (parte((x) => /^\d{9,10}$/.test(x.replace(/[\s.-]/g, ''))) >= 0.7) return 'cedula';
  if (parte((x) => CORREO_VALIDO.test(x)) >= 0.7) return 'correo';
  if (parte((x) => /^(0?9\d{8}|\+?593\d{9})$/.test(x.replace(/[\s.-]/g, ''))) >= 0.7) return 'telefono';
  return null;
}

/**
 * Empareja cada columna con un campo (o null = no se usa). Solo se repite campo en `apellidos` y `nombres`
 * (varias columnas se juntan); en los demás gana la primera columna que lo nombre mejor.
 */
export function emparejarColumnas(columnas: ColumnaLeida[], personalizados: CampoImport[] = []): (string | null)[] {
  const resultado: (string | null)[] = columnas.map(() => null);
  const puntaje: number[] = columnas.map(() => 0);
  const claves = new Set<string>();
  const asignar = (i: number, campo: string, pts: number) => {
    if (campo === 'ignorar') { resultado[i] = null; puntaje[i] = 99; return; }
    const repetible = campo === 'apellidos' || campo === 'nombres';
    if (!repetible && claves.has(campo)) {
      const previo = resultado.findIndex((c) => c === campo);
      if (previo >= 0 && puntaje[previo] >= pts) return;
      if (previo >= 0) resultado[previo] = null;
    }
    resultado[i] = campo;
    puntaje[i] = pts;
    claves.add(campo);
  };

  columnas.forEach((c, i) => {
    const t = normalizar(c.encabezado);
    if (!t) return;
    const especial = campoEspecial(c.encabezado);
    if (especial) { asignar(i, especial, 10); return; }
    // Un campo personalizado con el mismo nombre manda sobre los sinónimos genéricos.
    const pers = personalizados.find((p) => normalizar(p.etiqueta) === t);
    if (pers) { asignar(i, pers.clave, 9); return; }
    for (const s of SINONIMOS) {
      if (s.exactos.includes(t)) { asignar(i, s.campo, 8); return; }
    }
    const parcial = personalizados.find((p) => { const e = normalizar(p.etiqueta); return e.length > 3 && (t.includes(e) || (t.length >= 4 && e.includes(t))); });
    if (parcial) { asignar(i, parcial.clave, 6); return; }
    for (const s of SINONIMOS) {
      if (s.contiene?.some((x) => t.includes(x))) { asignar(i, s.campo, 5); return; }
    }
  });

  // Sin encabezado reconocible: la forma de los datos.
  columnas.forEach((c, i) => {
    if (resultado[i] || puntaje[i] === 99) return;
    const campo = porContenido(c.muestras);
    if (campo && !claves.has(campo)) asignar(i, campo, 3);
  });

  // «Nombre» suelto con una columna de apellidos aparte = nombres; sin ella, el nombre completo (apellidos primero, como en la carpeta).
  const hayApellidos = resultado.includes('apellidos');
  const hayJunto = resultado.includes('apellidosNombres') || resultado.includes('nombresApellidos');
  columnas.forEach((c, i) => {
    if (resultado[i] === 'nombres' && normalizar(c.encabezado) === 'nombre' && !hayApellidos && !hayJunto) resultado[i] = 'apellidosNombres';
  });
  // Un nombre completo y columnas sueltas a la vez: el completo gana (evita repartir dos veces).
  if (resultado.includes('apellidosNombres') && resultado.includes('nombresApellidos')) {
    const i = resultado.indexOf('nombresApellidos');
    resultado[i] = null;
  }
  if ((resultado.includes('apellidosNombres') || resultado.includes('nombresApellidos')) && hayApellidos) {
    // Hay apellidos sueltos Y un nombre completo: se queda lo más específico (las columnas sueltas).
    resultado.forEach((c, i) => { if (c === 'apellidosNombres' || c === 'nombresApellidos') resultado[i] = c === 'apellidosNombres' ? 'apellidos' : 'nombres'; });
  }
  return resultado;
}

/** ¿La celda es un título de columna conocido? (nombre de un campo fijo o de la ficha). */
export function esTituloDeColumna(celda: string, personalizados: CampoImport[] = []): boolean {
  const t = normalizar(celda);
  if (!t || celda.trim().length > 45) return false;
  return !!campoEspecial(celda) || SINONIMOS.some((s) => s.exactos.includes(t) || s.contiene?.some((x) => t.includes(x))) || personalizados.some((p) => normalizar(p.etiqueta) === t);
}

// ───────────────────────────── Respuesta de la IA ─────────────────────────────

/** Lee la respuesta de la IA: un objeto {"mapa": {"0": "cedula", ...}} (con o sin cercas de código). Campos desconocidos se descartan. */
export function leerRespuestaMapa(texto: string, columnas: number, validos: Set<string>): (string | null)[] | null {
  const limpio = texto.replace(/```(?:json)?/gi, '').trim();
  const ini = limpio.indexOf('{');
  const fin = limpio.lastIndexOf('}');
  if (ini < 0 || fin <= ini) return null;
  try {
    const obj = JSON.parse(limpio.slice(ini, fin + 1)) as { mapa?: Record<string, unknown> };
    const mapa = obj?.mapa;
    if (!mapa || typeof mapa !== 'object') return null;
    const res: (string | null)[] = Array.from({ length: columnas }, () => null);
    let alguno = false;
    for (const [k, v] of Object.entries(mapa)) {
      const i = Number(k);
      if (!Number.isInteger(i) || i < 0 || i >= columnas) continue;
      if (typeof v === 'string' && validos.has(v)) { res[i] = v; alguno = true; }
    }
    return alguno ? res : null;
  } catch {
    return null;
  }
}

/** Oculta las cifras largas (cédulas, teléfonos) antes de mandar ejemplos a la IA: sirve la forma, no el dato real. */
export const enmascararMuestra = (t: string): string =>
  t.replace(/\d(?:[\s.\-]?\d){5,}/g, (m) => m.replace(/\d/g, '9'));

/** Lee la respuesta de la IA sobre las filas dudosas: {"filas": {"12": "grupo"}}. Filas o valores que no se pidieron se descartan. */
export function leerRespuestaFilas(texto: string, pedidas: Set<number>): Map<number, 'persona' | 'grupo' | 'nota'> {
  const res = new Map<number, 'persona' | 'grupo' | 'nota'>();
  const limpio = texto.replace(/```(?:json)?/gi, '').trim();
  const ini = limpio.indexOf('{');
  const fin = limpio.lastIndexOf('}');
  if (ini < 0 || fin <= ini) return res;
  try {
    const filas = (JSON.parse(limpio.slice(ini, fin + 1)) as { filas?: Record<string, unknown> })?.filas ?? {};
    for (const [k, v] of Object.entries(filas)) {
      if (pedidas.has(Number(k)) && (v === 'persona' || v === 'grupo' || v === 'nota')) res.set(Number(k), v);
    }
  } catch {
    return res;
  }
  return res;
}
