/**
 * Funciones puras del padrón único de personal: sin base de datos ni Drive, para poder probarlas solas.
 */
import { esCedulaSintetica } from '../utils/postulacion-validacion.util';
import { esArchivoNoDocumento } from '../constants/employee-document-exclusions';

export type AreaOrg = 'SEGURIDAD' | 'ADMINISTRATIVO';
export const AREAS_ORG: readonly AreaOrg[] = ['SEGURIDAD', 'ADMINISTRATIVO'];
export const AREA_ORG_ETIQUETA: Record<AreaOrg, string> = { SEGURIDAD: 'Personal de seguridad', ADMINISTRATIVO: 'Administrativo' };

/** Cargos que se agregaron el 2026-12-14 (headcount de RRHH): también se suman, solo si no existen por nombre, a las empresas que ya tenían su catálogo. */
export const CARGOS_NUEVOS_HEADCOUNT: { nombre: string; area: AreaOrg }[] = [
  { nombre: 'Gerencia', area: 'ADMINISTRATIVO' },
  { nombre: 'Coordinador', area: 'ADMINISTRATIVO' },
];

/** Motivos que se agregaron el 2026-12-14 (headcount de RRHH); «Cambio de proyecto» no cuenta como rotación. Misma regla de alta que los cargos. */
export const MOTIVOS_NUEVOS_HEADCOUNT: { nombre: string; cuentaRotacion: boolean }[] = [
  { nombre: 'Despido', cuentaRotacion: true },
  { nombre: 'Faltas', cuentaRotacion: true },
  { nombre: 'Cambio de proyecto', cuentaRotacion: false },
  { nombre: 'Problemas personales', cuentaRotacion: true },
  { nombre: 'Sin motivo registrado', cuentaRotacion: true },
];

/** Cargos de fábrica (editables en Configuración de RRHH). Guardias y supervisores son personal de seguridad. */
export const CARGOS_BASE: { nombre: string; area: AreaOrg }[] = [
  { nombre: 'Guardia', area: 'SEGURIDAD' },
  { nombre: 'Supervisor', area: 'SEGURIDAD' },
  { nombre: 'Custodio', area: 'SEGURIDAD' },
  { nombre: 'Jefe de operaciones', area: 'ADMINISTRATIVO' },
  { nombre: 'Administrativo', area: 'ADMINISTRATIVO' },
  ...CARGOS_NUEVOS_HEADCOUNT,
];

const CARGOS_QUE_ENTRENAN = ['guardia', 'supervisor', 'custodio', 'jefe de operaciones'];
const CARGOS_QUE_NO_ENTRENAN = ['administrativo', 'gerencia', 'coordinador'];

/**
 * Valor inicial de «Cuenta para entrenamiento» de un cargo (después manda lo que RRHH marque en Configuración).
 * Un cargo nuevo o desconocido cuenta si es de personal de seguridad. La misma regla está en SQL en `padron.schema.ts`.
 * Quien no tiene cargo (o tiene uno fuera del catálogo) se decide por el área de la persona.
 */
export function cuentaEntrenamientoPorDefecto(nombre: string | null | undefined, area: AreaOrg): boolean {
  const n = (nombre ?? '').trim().toLowerCase();
  if (CARGOS_QUE_ENTRENAN.includes(n)) return true;
  if (CARGOS_QUE_NO_ENTRENAN.includes(n)) return false;
  return area === 'SEGURIDAD';
}

/** Motivos de salida de fábrica. El fin de proyecto o de contrato con el cliente NO cuenta como rotación. */
export const MOTIVOS_BASE: { nombre: string; cuentaRotacion: boolean }[] = [
  { nombre: 'Renuncia', cuentaRotacion: true },
  { nombre: 'Despido por bajo desempeño', cuentaRotacion: true },
  { nombre: 'Fin de proyecto o contrato con el cliente', cuentaRotacion: false },
  { nombre: 'Abandono', cuentaRotacion: true },
  { nombre: 'Otros', cuentaRotacion: true },
  ...MOTIVOS_NUEVOS_HEADCOUNT,
];

// ───────────────────────── Datos personales y entrenamiento (headcount de RRHH, 2026-12-14) ─────────────────────────

export const SEXOS = ['Masculino', 'Femenino'] as const;
export const ESTADOS_CIVILES = ['Soltero/a', 'Casado/a', 'Unión de hecho', 'Divorciado/a', 'Viudo/a'] as const;

/** Meses que dura un entrenamiento: el vencimiento se calcula como último entrenamiento + 24 meses. */
export const MESES_VIGENCIA_ENTRENAMIENTO = 24;
/** Días de anticipación del semáforo «Por vencer». */
export const DIAS_ENTRENAMIENTO_POR_VENCER = 60;

/** Suma meses a un día AAAA-MM-DD (si el día no existe en el mes de destino queda el último: 29-feb + 24 meses = 28-feb). */
export function sumarMesesDia(dia: string, meses: number): string {
  const [a, m, d] = dia.split('-').map(Number);
  const total = a * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12);
  const mes = total % 12;
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return `${String(anio).padStart(4, '0')}-${String(mes + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}

/** Día de hoy en Ecuador (AAAA-MM-DD). */
export function hoyEcuadorDia(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
}

export type EstadoEntrenamiento = 'SIN_DATO' | 'VIGENTE' | 'POR_VENCER' | 'VENCIDO';

/** Semáforo del entrenamiento: vencido = fecha pasada; por vencer = faltan 60 días o menos (incluye hoy); sin fecha = sin dato. */
export function estadoEntrenamiento(vence: string | null | undefined, hoy: string): EstadoEntrenamiento {
  if (!vence) return 'SIN_DATO';
  if (vence < hoy) return 'VENCIDO';
  const dias = Math.round((Date.parse(`${vence}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / 86_400_000);
  return dias <= DIAS_ENTRENAMIENTO_POR_VENCER ? 'POR_VENCER' : 'VIGENTE';
}

// ─────────────── Edad y antigüedad (reportes de RRHH, 2026-12-15) ───────────────

const DIA_VALIDO = /^(\d{4})-(\d{2})-(\d{2})$/;
/** «AAAA-MM-DD» real o null (el nacimiento viene de la ficha, que puede traer texto suelto). */
export function diaValido(v: unknown): string | null {
  const m = DIA_VALIDO.exec(typeof v === 'string' ? v.trim() : '');
  if (!m) return null;
  const [a, me, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const f = new Date(Date.UTC(a, me - 1, d));
  return f.getUTCFullYear() === a && f.getUTCMonth() === me - 1 && f.getUTCDate() === d ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** Meses COMPLETOS entre dos días AAAA-MM-DD (el mes se cumple al llegar el día del mes inicial); null si falta una fecha o `hasta` es anterior. */
export function mesesCompletos(desde: string | null | undefined, hasta: string | null | undefined): number | null {
  const a = diaValido(desde);
  const b = diaValido(hasta);
  if (!a || !b) return null;
  let meses = (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + (Number(b.slice(5, 7)) - Number(a.slice(5, 7)));
  if (Number(b.slice(8, 10)) < Number(a.slice(8, 10))) meses -= 1;
  return meses < 0 ? null : meses;
}

/** Edad en años cumplidos al día `hoy`; null si no hay fecha de nacimiento válida, es futura o da más de 100 años. */
export function edadEn(nacimiento: string | null | undefined, hoy: string): number | null {
  const meses = mesesCompletos(nacimiento, hoy);
  if (meses === null) return null;
  const anios = Math.floor(meses / 12);
  return anios > 100 ? null : anios;
}

export const SIN_DATO_PERFIL = 'Sin dato';
export const RANGOS_EDAD = ['Menos de 18', '18 a 25', '26 a 35', '36 a 45', '46 a 55', '56 o más'] as const;
export function rangoEdad(edad: number | null): string {
  if (edad === null) return SIN_DATO_PERFIL;
  if (edad < 18) return RANGOS_EDAD[0];
  if (edad <= 25) return RANGOS_EDAD[1];
  if (edad <= 35) return RANGOS_EDAD[2];
  if (edad <= 45) return RANGOS_EDAD[3];
  if (edad <= 55) return RANGOS_EDAD[4];
  return RANGOS_EDAD[5];
}

export const RANGOS_ANTIGUEDAD = ['Menos de 1 año', '1 a menos de 3 años', '3 a menos de 5 años', '5 años o más'] as const;
export function rangoAntiguedad(meses: number | null): string {
  if (meses === null) return SIN_DATO_PERFIL;
  if (meses < 12) return RANGOS_ANTIGUEDAD[0];
  if (meses < 36) return RANGOS_ANTIGUEDAD[1];
  if (meses < 60) return RANGOS_ANTIGUEDAD[2];
  return RANGOS_ANTIGUEDAD[3];
}

/** Cédula de verdad: ni clave interna (ID-, TEMP-, SC-) ni vacía. */
export function esDocumentoReal(valor?: string | null): boolean {
  const v = (valor ?? '').trim();
  return !!v && !esCedulaSintetica(v);
}

/** Comparación de nombres sin importar el orden de las palabras, las tildes ni las mayúsculas. */
export function tokensNombre(nombre: string): string[] {
  return (nombre ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
    .split(' ')
    // Un número largo en el nombre (una cédula, bien o mal escrita) no es parte del nombre de la persona.
    .filter((x) => x && !/^\d{5,}$/.test(x));
}
export const claveNombrePersona = (nombre: string): string => tokensNombre(nombre).sort().join(' ');

/** 0 a 1: qué tanto se parecen dos nombres (palabras en común sobre el total distinto). */
export function parecidoNombres(a: string, b: string): number {
  const ta = new Set(tokensNombre(a));
  const tb = new Set(tokensNombre(b));
  if (!ta.size || !tb.size) return 0;
  let comunes = 0;
  for (const t of ta) if (tb.has(t)) comunes++;
  return comunes / new Set([...ta, ...tb]).size;
}

// ─────────────── Carpetas de Drive: nombre de la carpeta y de los archivos ───────────────

/**
 * Lo que se puede saber de una persona SOLO por el nombre de su carpeta: «Apellidos Nombres», «Apellidos Nombres - 0102030405»
 * (formato viejo) o solo la cédula. Misma regla que `DriveService.parseEmployeeFolderName`, sin abrir nada.
 */
export function leerNombreCarpeta(nombreCarpeta: string): { nombre: string; cedula: string | null } {
  const limpio = (nombreCarpeta ?? '').trim();
  const conGuion = limpio.match(/^(.+?)\s*-\s*(\d{10})(?:\s*-\s*.+)?$/);
  if (conGuion) return { nombre: conGuion[1].trim(), cedula: conGuion[2] };
  const soloCedula = limpio.match(/^(\d{10})$/);
  if (soloCedula) return { nombre: soloCedula[1], cedula: soloCedula[1] };
  return { nombre: limpio, cedula: null };
}

export type TipoDocumento = 'CEDULA' | 'CONTRATO' | 'CERTIFICADO' | 'ANTECEDENTES' | 'LICENCIA' | 'FOTO' | 'OTRO';

export const TIPO_DOCUMENTO_ETIQUETA: Record<TipoDocumento, string> = {
  CEDULA: 'Cédula',
  CONTRATO: 'Contrato',
  CERTIFICADO: 'Certificados',
  ANTECEDENTES: 'Antecedentes penales',
  LICENCIA: 'Licencia o permiso',
  FOTO: 'Foto',
  OTRO: 'Otros',
};

/** Documentos que el Dashboard cuenta como «clave» al decir cuáles faltan. */
export const DOCUMENTOS_CLAVE: TipoDocumento[] = ['CEDULA', 'CONTRATO', 'CERTIFICADO'];

/** Archivos internos del sistema que nunca son un documento de la persona (misma regla que la sincronización de RRHH). */
export const esArchivoInterno = (nombre: string): boolean => esArchivoNoDocumento(nombre);

/** Clasifica un archivo SOLO por su nombre. Lo que no se reconoce queda como «Otros». */
export function clasificarDocumento(nombreArchivo: string, mimeType?: string | null): TipoDocumento {
  const n = (nombreArchivo ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
  if (/antecedente|record policial|judicial/.test(n)) return 'ANTECEDENTES';
  if (/\bcontrato|\bcontrato\b|\bcontr\b/.test(n)) return 'CONTRATO';
  if (/cedula|\bcc\b|\bci\b|identidad|papeleta/.test(n)) return 'CEDULA';
  if (/certificad|curso|capacitacion|diploma|titulo|bachiller/.test(n)) return 'CERTIFICADO';
  if (/licencia|tenencia|porte|permiso/.test(n)) return 'LICENCIA';
  if ((mimeType ?? '').startsWith('image/') && /foto|selfie|perfil/.test(n)) return 'FOTO';
  return 'OTRO';
}

export interface DocumentoLeido {
  id: string;
  nombre: string;
  tipo: TipoDocumento;
  mimeType?: string | null;
  modificadoEn?: string | null;
}

/** Lista de documentos de una carpeta a partir de lo que devolvió Drive (nombres y metadatos). Excluye los archivos internos. */
export function documentosDeArchivos(archivos: { id?: string | null; name?: string | null; mimeType?: string | null; modifiedTime?: string | null }[]): DocumentoLeido[] {
  return archivos
    .filter((a) => a.id && a.name && !esArchivoInterno(a.name))
    .map((a) => ({
      id: String(a.id),
      nombre: String(a.name),
      tipo: clasificarDocumento(String(a.name), a.mimeType),
      mimeType: a.mimeType ?? null,
      modificadoEn: a.modifiedTime ?? null,
    }))
    .sort((x, y) => x.nombre.localeCompare(y.nombre, 'es'));
}

/** Cuáles de los documentos clave no están entre los tipos presentes. */
export function documentosClaveFaltantes(tiposPresentes: Iterable<string>): TipoDocumento[] {
  const presentes = new Set(tiposPresentes);
  return DOCUMENTOS_CLAVE.filter((t) => !presentes.has(t));
}

// ─────────────── Emparejar carpetas con personas ───────────────

export interface PersonaParaEmparejar {
  id: number;
  nombre: string;
  cedula: string | null;
  claveRrhh: string | null;
  driveCarpetaId: string | null;
}
export interface CarpetaParaEmparejar {
  folderId: string;
  nombre: string;
}
export type VinculoCarpeta = 'VINCULO_PREVIO' | 'CARPETA_RRHH' | 'CEDULA' | 'NOMBRE';
export interface ResultadoEmparejar {
  /** personaId → carpeta emparejada y por qué. */
  porPersona: Map<number, { folderId: string; vinculo: VinculoCarpeta }>;
  /** Carpetas que podían ser de más de una persona (o de nadie con seguridad): no se emparejan, se informan. */
  ambiguas: { folderId: string; nombre: string; personas: number[] }[];
  /** Carpetas sin persona en el listado. */
  sinPersona: CarpetaParaEmparejar[];
}

/**
 * Empareja carpetas con personas SIN usar Drive: (1) el vínculo ya guardado, (2) la carpeta que la sincronización
 * anterior de RRHH ya ligó a esa clave (`carpetaRrhhPorClave`), (3) la cédula escrita en el nombre de la carpeta,
 * (4) el nombre (mismas palabras, sin importar el orden). Una carpeta nunca se asigna a dos personas ni una persona a
 * dos carpetas: si hay duda queda sin emparejar y se informa.
 */
export function emparejarCarpetas(
  personas: PersonaParaEmparejar[],
  carpetas: CarpetaParaEmparejar[],
  carpetaRrhhPorClave: Map<string, string>,
): ResultadoEmparejar {
  const porPersona = new Map<number, { folderId: string; vinculo: VinculoCarpeta }>();
  const carpetaUsada = new Set<string>();
  const carpetaPorId = new Map(carpetas.map((c) => [c.folderId, c]));
  const asignar = (p: PersonaParaEmparejar, folderId: string, vinculo: VinculoCarpeta) => {
    porPersona.set(p.id, { folderId, vinculo });
    carpetaUsada.add(folderId);
  };

  // 1 y 2: vínculos que ya existían (y la carpeta sigue en Drive).
  for (const p of personas) {
    const previa = p.driveCarpetaId && carpetaPorId.has(p.driveCarpetaId) && !carpetaUsada.has(p.driveCarpetaId) ? p.driveCarpetaId : null;
    if (previa) {
      asignar(p, previa, 'VINCULO_PREVIO');
      continue;
    }
    const delSync = [p.claveRrhh, p.cedula].map((k) => (k ? carpetaRrhhPorClave.get(k) : undefined)).find((f) => f && carpetaPorId.has(f) && !carpetaUsada.has(f));
    if (delSync) asignar(p, delSync, 'CARPETA_RRHH');
  }

  // 3: cédula en el nombre de la carpeta.
  const porCedula = new Map<string, CarpetaParaEmparejar[]>();
  for (const c of carpetas) {
    if (carpetaUsada.has(c.folderId)) continue;
    const { cedula } = leerNombreCarpeta(c.nombre);
    if (cedula) porCedula.set(cedula, [...(porCedula.get(cedula) ?? []), c]);
  }
  const ambiguas: ResultadoEmparejar['ambiguas'] = [];
  for (const p of personas) {
    if (porPersona.has(p.id)) continue;
    const ced = [p.cedula, p.claveRrhh].find((c) => c && /^\d{10}$/.test(c));
    const cand = ced ? (porCedula.get(ced) ?? []).filter((c) => !carpetaUsada.has(c.folderId)) : [];
    if (cand.length === 1) asignar(p, cand[0].folderId, 'CEDULA');
    else if (cand.length > 1) ambiguas.push({ folderId: cand[0].folderId, nombre: cand[0].nombre, personas: [p.id] });
  }

  // 4: nombre. Solo si es único de los dos lados.
  const libres = carpetas.filter((c) => !carpetaUsada.has(c.folderId));
  const carpetasPorClave = new Map<string, CarpetaParaEmparejar[]>();
  for (const c of libres) {
    const { nombre, cedula } = leerNombreCarpeta(c.nombre);
    if (cedula && nombre === cedula) continue; // solo cédula: ya se intentó por cédula
    const k = claveNombrePersona(nombre);
    if (k) carpetasPorClave.set(k, [...(carpetasPorClave.get(k) ?? []), c]);
  }
  const sinEmparejar = personas.filter((p) => !porPersona.has(p.id));
  const personasPorClave = new Map<string, PersonaParaEmparejar[]>();
  for (const p of sinEmparejar) {
    const k = claveNombrePersona(p.nombre);
    if (k) personasPorClave.set(k, [...(personasPorClave.get(k) ?? []), p]);
  }
  for (const [k, ps] of personasPorClave) {
    const cs = carpetasPorClave.get(k) ?? [];
    if (ps.length === 1 && cs.length === 1) asignar(ps[0], cs[0].folderId, 'NOMBRE');
    else if (cs.length >= 1) ambiguas.push({ folderId: cs[0].folderId, nombre: cs[0].nombre, personas: ps.map((p) => p.id) });
  }

  const ambiguasIds = new Set(ambiguas.map((a) => a.folderId));
  const sinPersona = carpetas.filter((c) => !carpetaUsada.has(c.folderId) && !ambiguasIds.has(c.folderId));
  return { porPersona, ambiguas, sinPersona };
}

// ─────────────── Meses ───────────────

/** «2026-12» → { desde: 2026-12-01, hasta: 2026-12-31, anterior: 2026-11-30 } (días ISO). */
export function rangoDeMes(mes: string): { mes: string; desde: string; hasta: string; cierreAnterior: string } | null {
  const m = /^(\d{4})-(\d{2})$/.exec((mes ?? '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12 || y < 2000 || y > 2100) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  const ultimo = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const prev = new Date(Date.UTC(y, mo - 1, 0));
  return {
    mes: `${y}-${pad(mo)}`,
    desde: `${y}-${pad(mo)}-01`,
    hasta: `${y}-${pad(mo)}-${pad(ultimo)}`,
    cierreAnterior: prev.toISOString().slice(0, 10),
  };
}

/** Rotación en %, redondeada a 1 decimal; sin promedio de activos no hay porcentaje. */
export function porcentajeRotacion(salidas: number, promedioActivos: number): number | null {
  if (!(promedioActivos > 0)) return null;
  return Math.round((salidas / promedioActivos) * 1000) / 10;
}

// ─────────────── Revisión de la última lectura: qué está bien y qué no (2026-12-10) ───────────────

/** Para comparar nombres de entidad escritos distinto: sin tildes, mayúsculas ni espacios alrededor del guion. */
export const normalizarEntidad = (nombre: string | null | undefined): string =>
  (nombre ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s*-\s*/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Cédula mal escrita en el nombre de una carpeta: un número de 5 a 15 dígitos que NO tiene exactamente 10 (falta o sobra
 * un dígito, p. ej. «Perez Juan - 171234567»). Una cédula de 10 dígitos bien puesta no se marca. Devuelve el número visto.
 */
export function cedulaMalEscritaEnNombre(nombreCarpeta: string): { numero: string; largo: number } | null {
  const corridas = (nombreCarpeta ?? '').match(/\d[\d\s.]*\d|\d/g) ?? [];
  for (const c of corridas) {
    const digitos = c.replace(/\D/g, '');
    if (digitos.length >= 5 && digitos.length <= 15 && digitos.length !== 10) return { numero: digitos, largo: digitos.length };
  }
  return null;
}

export type TipoProblemaCarpeta = 'ENTIDAD_DISTINTA' | 'SIN_ASIGNACION' | 'NOMBRE_DISTINTO' | 'CEDULA_DISTINTA' | 'CEDULA_MAL_ESCRITA' | 'VACIA' | 'FALTAN_DOCUMENTOS' | 'DUPLICADA' | 'SIN_ACCESO' | 'INCOMPLETA';

export const PROBLEMA_ETIQUETA: Record<TipoProblemaCarpeta, string> = {
  ENTIDAD_DISTINTA: 'Carpeta en otra entidad',
  SIN_ASIGNACION: 'Carpeta en una entidad, pero el listado no la tiene asignada',
  NOMBRE_DISTINTO: 'El nombre de la carpeta no coincide',
  CEDULA_DISTINTA: 'La cédula de la carpeta no coincide',
  CEDULA_MAL_ESCRITA: 'Cédula mal escrita en el nombre de la carpeta',
  VACIA: 'Carpeta sin archivos',
  FALTAN_DOCUMENTOS: 'Faltan documentos clave',
  DUPLICADA: 'Hay más de una carpeta para esta persona',
  SIN_ACCESO: 'No se pudo leer la carpeta (sin acceso)',
  INCOMPLETA: 'Lectura incompleta (carpeta muy grande)',
};

export interface PersonaAnalisis {
  id: number;
  nombre: string;
  cedula: string | null;
  claveRrhh: string | null;
  activo: boolean;
  area: AreaOrg;
  driveCarpetaId: string | null;
  driveVinculo: string | null;
  /** Entidad donde el listado la tiene asignada hoy (con la carpeta de esa entidad en Drive si se conoce). */
  entidadListado: { nombre: string; folderId: string | null } | null;
}
export interface CarpetaAnalisis {
  folderId: string;
  nombre: string;
  origen: string;
  entidadNombre: string | null;
  entidadFolderId: string | null;
  /** Tipos de los documentos leídos (en toda la carpeta y sus subcarpetas). */
  tiposDocumentos: string[];
  archivosTotal: number;
  truncada: boolean;
  /** Texto del error si no se pudo leer. */
  error: string | null;
  /** Ya se leyó su contenido alguna vez. */
  leida: boolean;
}

export interface ProblemaCarpeta {
  tipo: TipoProblemaCarpeta;
  detalle: string;
}
export interface FilaConCarpeta {
  personaId: number;
  nombre: string;
  cedula: string | null;
  area: AreaOrg;
  carpetaId: string;
  carpeta: string;
  entidadCarpeta: string | null;
  entidadListado: string | null;
  vinculo: string | null;
  documentos: number;
  faltantes: string[];
  problemas: ProblemaCarpeta[];
}
export interface AnalisisLectura {
  resumen: {
    personasActivas: number;
    conCarpeta: number;
    sinCarpeta: number;
    /** Con carpeta y sin ningún problema. */
    todoBien: number;
    /** Con carpeta pero con al menos un problema. */
    conProblemas: number;
    carpetasEnDrive: number;
    huerfanas: number;
    duplicadas: number;
    ambiguas: number;
    entidadDistinta: number;
    sinAsignacion: number;
    nombreDistinto: number;
    cedulaDistinta: number;
    cedulaMalEscrita: number;
    vacias: number;
    sinAcceso: number;
    faltanDocumentos: number;
    faltantesPorTipo: Record<string, number>;
    /** Aparte: personal administrativo (tiene su propio submódulo; no entra en los conteos de arriba). */
    administrativos: { conCarpeta: number; sinCarpeta: number };
  };
  conCarpeta: FilaConCarpeta[];
  sinCarpeta: { personaId: number; nombre: string; cedula: string | null; entidadListado: string | null }[];
  huerfanas: { carpetaId: string; carpeta: string; entidadCarpeta: string | null; origen: string }[];
  ambiguas: { carpetaId: string; carpeta: string; entidadCarpeta: string | null; personas: string[] }[];
  duplicadas: { clave: string; nombre: string; carpetas: { carpetaId: string; carpeta: string; entidadCarpeta: string | null }[] }[];
  sinAcceso: { carpetaId: string; carpeta: string; entidadCarpeta: string | null; motivo: string }[];
}

/**
 * Cruza lo que hay en Drive (carpetas leídas) con el listado de personas y dice qué está bien y qué no. Sin Drive: solo
 * datos ya guardados. Solo cuentan las personas ACTIVAS; el personal administrativo va aparte.
 */
export function analizarLectura(personas: PersonaAnalisis[], carpetas: CarpetaAnalisis[]): AnalisisLectura {
  const carpetaPorId = new Map(carpetas.map((c) => [c.folderId, c]));
  const activas = personas.filter((p) => p.activo);
  const seguridad = activas.filter((p) => p.area === 'SEGURIDAD');
  const admin = activas.filter((p) => p.area === 'ADMINISTRATIVO');

  // Duplicadas: dos o más carpetas con la misma cédula en el nombre o, sin cédula, con las mismas palabras en el nombre.
  const grupos = new Map<string, CarpetaAnalisis[]>();
  for (const c of carpetas) {
    if (c.origen === 'ADMINISTRATIVO') continue;
    const { nombre, cedula } = leerNombreCarpeta(c.nombre);
    const k = cedula ? `ced:${cedula}` : `nom:${claveNombrePersona(nombre)}`;
    if (k === 'nom:') continue;
    grupos.set(k, [...(grupos.get(k) ?? []), c]);
  }
  const duplicadas = [...grupos.entries()]
    .filter(([, cs]) => cs.length > 1)
    .map(([k, cs]) => ({
      clave: k,
      nombre: leerNombreCarpeta(cs[0].nombre).nombre,
      carpetas: cs.map((c) => ({ carpetaId: c.folderId, carpeta: c.nombre, entidadCarpeta: c.entidadNombre })),
    }));
  const idsDuplicados = new Set(duplicadas.flatMap((d) => d.carpetas.map((c) => c.carpetaId)));

  const faltantesPorTipo: Record<string, number> = {};
  const conCarpeta: FilaConCarpeta[] = [];
  const r = { entidadDistinta: 0, sinAsignacion: 0, nombreDistinto: 0, cedulaDistinta: 0, cedulaMalEscrita: 0, vacias: 0, sinAcceso: 0, faltanDocumentos: 0 };

  const filaDe = (p: PersonaAnalisis, c: CarpetaAnalisis): FilaConCarpeta => {
    const problemas: ProblemaCarpeta[] = [];
    const entListado = p.entidadListado?.nombre ?? null;
    if (c.origen === 'PUBLICA' || c.origen === 'PRIVADA' || c.origen === 'SIN_ASIGNAR') {
      if (entListado) {
        const mismaCarpeta = !!p.entidadListado?.folderId && !!c.entidadFolderId && p.entidadListado.folderId === c.entidadFolderId;
        const mismoNombre = !!c.entidadNombre && normalizarEntidad(c.entidadNombre) === normalizarEntidad(entListado);
        if (!mismaCarpeta && !mismoNombre) {
          problemas.push({ tipo: 'ENTIDAD_DISTINTA', detalle: `El listado la tiene en «${entListado}» y su carpeta está en ${c.entidadNombre ? `«${c.entidadNombre}»` : '«Sin asignar»'}.` });
          r.entidadDistinta++;
        }
      } else if (c.entidadNombre) {
        problemas.push({ tipo: 'SIN_ASIGNACION', detalle: `Su carpeta está en «${c.entidadNombre}», pero el listado no la tiene asignada a ninguna entidad.` });
        r.sinAsignacion++;
      }
    }
    const { nombre: nombreCarpeta, cedula: cedulaCarpeta } = leerNombreCarpeta(c.nombre);
    if (cedulaCarpeta && nombreCarpeta === cedulaCarpeta) {
      /* solo la cédula: el nombre no se puede comparar */
    } else if (parecidoNombres(nombreCarpeta.replace(/\d+/g, ' '), p.nombre) < 0.6) {
      problemas.push({ tipo: 'NOMBRE_DISTINTO', detalle: `La carpeta se llama «${c.nombre}» y el listado dice «${p.nombre}».` });
      r.nombreDistinto++;
    }
    const cedulaListado = esDocumentoReal(p.cedula) ? (p.cedula as string) : null;
    if (cedulaCarpeta && cedulaListado && cedulaCarpeta !== cedulaListado) {
      problemas.push({ tipo: 'CEDULA_DISTINTA', detalle: `La carpeta lleva la cédula ${cedulaCarpeta} y el listado ${cedulaListado}.` });
      r.cedulaDistinta++;
    }
    const mala = cedulaMalEscritaEnNombre(c.nombre);
    if (mala) {
      problemas.push({ tipo: 'CEDULA_MAL_ESCRITA', detalle: `El nombre de la carpeta trae un número de ${mala.largo} dígitos (${mala.numero}); una cédula tiene 10.` });
      r.cedulaMalEscrita++;
    }
    if (idsDuplicados.has(c.folderId)) problemas.push({ tipo: 'DUPLICADA', detalle: 'Hay otra carpeta con el mismo nombre o cédula (ver «Carpetas duplicadas»).' });
    let faltantes: string[] = [];
    if (c.error) {
      problemas.push({ tipo: 'SIN_ACCESO', detalle: c.error });
      r.sinAcceso++;
    } else if (c.leida) {
      if (c.archivosTotal === 0) {
        problemas.push({ tipo: 'VACIA', detalle: 'La carpeta está vacía.' });
        r.vacias++;
      } else {
        faltantes = documentosClaveFaltantes(c.tiposDocumentos).map((t) => TIPO_DOCUMENTO_ETIQUETA[t]);
        if (faltantes.length) {
          problemas.push({ tipo: 'FALTAN_DOCUMENTOS', detalle: `Falta: ${faltantes.join(', ')}.` });
          r.faltanDocumentos++;
          for (const f of faltantes) faltantesPorTipo[f] = (faltantesPorTipo[f] ?? 0) + 1;
        }
      }
      if (c.truncada) problemas.push({ tipo: 'INCOMPLETA', detalle: 'Tiene tantas carpetas o archivos que solo se leyó una parte.' });
    }
    return {
      personaId: p.id,
      nombre: p.nombre,
      cedula: cedulaListado,
      area: p.area,
      carpetaId: c.folderId,
      carpeta: c.nombre,
      entidadCarpeta: c.entidadNombre,
      entidadListado: entListado,
      vinculo: p.driveVinculo,
      documentos: c.archivosTotal,
      faltantes,
      problemas,
    };
  };

  const sinCarpeta: AnalisisLectura['sinCarpeta'] = [];
  for (const p of seguridad) {
    const c = p.driveCarpetaId ? carpetaPorId.get(p.driveCarpetaId) : undefined;
    if (c) conCarpeta.push(filaDe(p, c));
    else sinCarpeta.push({ personaId: p.id, nombre: p.nombre, cedula: esDocumentoReal(p.cedula) ? p.cedula : null, entidadListado: p.entidadListado?.nombre ?? null });
  }
  const adminConCarpeta = admin.filter((p) => p.driveCarpetaId && carpetaPorId.has(p.driveCarpetaId)).length;

  // Carpetas sin persona: huérfanas, o ambiguas si por nombre podrían ser de alguien que aún no tiene carpeta.
  const enUso = new Set(personas.map((p) => p.driveCarpetaId).filter(Boolean) as string[]);
  const sinCarpetaPorClave = new Map<string, string[]>();
  for (const p of activas.filter((x) => !x.driveCarpetaId || !carpetaPorId.has(x.driveCarpetaId))) {
    const k = claveNombrePersona(p.nombre);
    if (k) sinCarpetaPorClave.set(k, [...(sinCarpetaPorClave.get(k) ?? []), p.nombre]);
  }
  const huerfanas: AnalisisLectura['huerfanas'] = [];
  const ambiguas: AnalisisLectura['ambiguas'] = [];
  for (const c of carpetas) {
    if (enUso.has(c.folderId) || c.origen === 'ADMINISTRATIVO' || idsDuplicados.has(c.folderId)) continue; // las duplicadas ya salen en su propio grupo
    const { nombre } = leerNombreCarpeta(c.nombre);
    const posibles = sinCarpetaPorClave.get(claveNombrePersona(nombre));
    if (posibles?.length) ambiguas.push({ carpetaId: c.folderId, carpeta: c.nombre, entidadCarpeta: c.entidadNombre, personas: posibles });
    else huerfanas.push({ carpetaId: c.folderId, carpeta: c.nombre, entidadCarpeta: c.entidadNombre, origen: c.origen });
  }
  const sinAcceso = carpetas.filter((c) => c.error).map((c) => ({ carpetaId: c.folderId, carpeta: c.nombre, entidadCarpeta: c.entidadNombre, motivo: c.error as string }));
  const conProblemas = conCarpeta.filter((f) => f.problemas.length > 0).length;

  return {
    resumen: {
      personasActivas: seguridad.length,
      conCarpeta: conCarpeta.length,
      sinCarpeta: sinCarpeta.length,
      todoBien: conCarpeta.length - conProblemas,
      conProblemas,
      carpetasEnDrive: carpetas.filter((c) => c.origen !== 'ADMINISTRATIVO').length,
      huerfanas: huerfanas.length,
      duplicadas: duplicadas.length,
      ambiguas: ambiguas.length,
      ...r,
      // Carpetas que no se pudieron leer (cuenten o no con persona asignada).
      sinAcceso: sinAcceso.length,
      faltantesPorTipo,
      administrativos: { conCarpeta: adminConCarpeta, sinCarpeta: admin.length - adminConCarpeta },
    },
    conCarpeta,
    sinCarpeta,
    huerfanas,
    ambiguas,
    duplicadas,
    sinAcceso,
  };
}

/** Motivo de relleno del catálogo: elegirlo es lo mismo que no tener motivo (queda como dato por completar). */
export const MOTIVO_SIN_REGISTRAR = 'Sin motivo registrado';

/** Un periodo laboral de una persona (ingreso y, si cerró, salida). Las fechas son «AAAA-MM-DD». */
export interface PeriodoLaboralFila {
  personaId: number;
  fechaIngreso: string | null;
  fechaSalida: string | null;
  motivoSalidaId: number | null;
}

/**
 * Convierte cada PERIODO laboral en una fila como la de su persona, con las fechas y el motivo de ESE periodo. Así quien salió y
 * volvió cuenta su salida pasada en el mes en que ocurrió y su reingreso como alta nueva: es la misma regla de «Altas y salidas»
 * (Perfil del personal), y el Resumen del mes y el Perfil dan la misma rotación. Quien no tiene periodos queda tal cual.
 * Una persona dada de baja SIN fecha de salida queda sin ubicar en el tiempo (no está en servicio en ningún mes).
 */
export function periodosComoPersonas<T extends { id: number; fechaIngreso: string | null; fechaSalida: string | null; motivoSalidaId: number | null; activo: boolean }>(
  personas: T[], periodos: PeriodoLaboralFila[],
): T[] {
  const porPersona = new Map<number, PeriodoLaboralFila[]>();
  for (const x of periodos) porPersona.set(x.personaId, [...(porPersona.get(x.personaId) ?? []), x]);
  return personas.flatMap((p) => {
    const lista = [...(porPersona.get(p.id) ?? [])].sort((a, b) => (a.fechaIngreso ?? '').localeCompare(b.fechaIngreso ?? ''));
    if (!lista.length) return [p];
    return lista.map((x) => ({ ...p, fechaIngreso: x.fechaIngreso, fechaSalida: x.fechaSalida, motivoSalidaId: x.motivoSalidaId, activo: p.activo && x.fechaSalida === null }));
  });
}
