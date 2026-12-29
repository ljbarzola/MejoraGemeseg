// Reglas puras del módulo «Documentos» (2026-12-18): estado calculado, «Renovar desde», hitos de aviso y catálogo inicial.
// Sin base de datos, para poder probarlas. Los tipos de documento viven en la tabla DocTipo (reutilizables, cualquiera
// puede crear uno); aquí solo está el catálogo que se siembra la primera vez que una empresa abre Documentos.

/** A qué aplica un documento: a toda la empresa, a una provincia, a una entidad o a un arma del inventario. Persona NO (eso es RRHH). */
export const ALCANCES = ['GENERAL', 'PROVINCIA', 'ENTIDAD', 'ARMA'] as const;
export type AlcanceDocumento = (typeof ALCANCES)[number];

/** Vigente = al día; Por renovar = ya pasó «Renovar desde»; Vencido; No vence (gris). «En renovación» es aparte (hay un pedido abierto). */
export type EstadoDocumento = 'VIGENTE' | 'POR_RENOVAR' | 'VENCIDO' | 'SIN_VENCIMIENTO';

export const DIAS_RENOVAR_POR_DEFECTO = 90;
export const DIAS_AVISO_POR_DEFECTO = [90, 60, 30];
/** Desde cuántos puestos se exige la sucursal en una empresa nueva (se edita en el tipo). */
export const UMBRAL_PUESTOS_POR_DEFECTO = 10;
export const MAX_ARCHIVO_BYTES = 10 * 1024 * 1024;
export const ENLACE_SICOSEP = 'https://sicosep.ministeriodelinterior.gob.ec/empresas/';

/** Carpetas de Drive (dentro de la raíz de Contratación Pública) donde van los archivos que no son de una provincia. */
export const SUBCARPETA_GENERAL = 'General';
export const SUBCARPETA_ARMAS = 'Armas';

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
export function fechaValida(v: unknown): v is string {
  if (typeof v !== 'string' || !FECHA_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Días de aviso guardados como texto «90,60,30» → lista de enteros únicos, de mayor a menor. */
export function leerDiasAviso(texto: string | null | undefined): number[] {
  const dias = String(texto ?? '')
    .split(',')
    .map((d) => Number(d.trim()))
    .filter((d) => Number.isInteger(d) && d > 0 && d <= 730);
  const unicos = [...new Set(dias)].sort((a, b) => b - a);
  return unicos.length ? unicos : [...DIAS_AVISO_POR_DEFECTO];
}

export function diasAvisoATexto(dias: number[]): string {
  return leerDiasAviso(dias.join(',')).join(',');
}

/** Días que faltan de `hoy` a `fecha` (AAAA-MM-DD); negativo = ya pasó. null si falta algún dato. */
export function diasHasta(fecha: string | null | undefined, hoy: string): number | null {
  if (!fecha || !hoy) return null;
  const a = Date.parse(`${hoy}T00:00:00Z`);
  const b = Date.parse(`${fecha}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

/** Suma meses a una fecha AAAA-MM-DD sin salirse del mes (31 ene + 1 mes = 28/29 feb). */
export function sumarMeses(fecha: string, meses: number): string {
  const [y, m, d] = fecha.split('-').map(Number);
  const total = m - 1 + meses;
  const anio = y + Math.floor(total / 12);
  const mes = ((total % 12) + 12) % 12;
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return `${anio}-${String(mes + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}

/** Resta días a una fecha AAAA-MM-DD. */
export function restarDias(fecha: string, dias: number): string {
  const t = Date.parse(`${fecha}T00:00:00Z`) - dias * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** «Renovar desde» = Vence − días para renovar. null si no vence. */
export function renovarDesde(venceEl: string | null | undefined, diasRenovar: number): string | null {
  if (!venceEl || !fechaValida(venceEl)) return null;
  return restarDias(venceEl, diasRenovar);
}

/** Estado que sale de las fechas del propio documento (no hay paso de aprobación). */
export function estadoDeDocumento(d: { vence: boolean; venceEl: string | null; dias: number | null; diasRenovar: number }): EstadoDocumento {
  if (!d.vence || !d.venceEl || d.dias === null) return 'SIN_VENCIMIENTO';
  if (d.dias < 0) return 'VENCIDO';
  return d.dias <= d.diasRenovar ? 'POR_RENOVAR' : 'VIGENTE';
}

/**
 * Hito de aviso que toca hoy: el más cercano de los días elegidos que ya se alcanzó («90», «60», «30»…), «0» el día del
 * vencimiento y «V» si ya venció. null si todavía falta más que el primer aviso.
 */
export function hitoDeAviso(dias: number, diasAviso: number[]): string | null {
  if (dias < 0) return 'V';
  if (dias === 0) return '0';
  const alcanzados = diasAviso.filter((d) => dias <= d);
  if (alcanzados.length === 0) return null;
  return String(Math.min(...alcanzados));
}

export function fechaCorta(iso: string): string {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

export function textoAviso(nombre: string, hito: string, dias: number, fechaVence: string): { title: string; message: string } {
  if (hito === 'R') return { title: `Ya puedes renovar: ${nombre}`, message: `Vence el ${fechaCorta(fechaVence)} y ya llegó su fecha de «Renovar desde». Pide o carga el documento nuevo.` };
  if (hito === 'V') return { title: 'Documento vencido', message: `${nombre} venció el ${fechaCorta(fechaVence)}. Renuévalo y cárgalo en Documentos.` };
  if (hito === '0') return { title: 'Documento vence hoy', message: `${nombre} vence hoy (${fechaCorta(fechaVence)}).` };
  return { title: 'Documento por vencer', message: `${nombre} vence en ${dias} ${dias === 1 ? 'día' : 'días'} (${fechaCorta(fechaVence)}).` };
}

export type NivelDeProvincia = 'ROJO' | 'AMARILLO' | 'VERDE';

/**
 * Qué permisos le faltan a una provincia. Entran TODOS los tipos que aplican a Provincia: se exige cada uno (siempre, o desde
 * `desdePuestos`) y cuenta como cubierto si tiene un documento vigente. Rojo = falta uno que se exige siempre; amarillo = solo
 * faltan de los que se exigen por número de puestos. Un tipo vigente con `cubreATipoId` hace que ese otro no falte.
 */
export function permisosDeProvincia(
  tipos: { id: number; desdePuestos: number | null; cubreATipoId?: number | null }[],
  vigentes: ReadonlySet<number>,
  puestos: number,
): { nivel: NivelDeProvincia; faltan: number[] } {
  const cubiertos = new Set(tipos.filter((t) => vigentes.has(t.id)).map((t) => t.cubreATipoId));
  const faltan = tipos.filter((t) => !vigentes.has(t.id) && !cubiertos.has(t.id) && (t.desdePuestos === null || puestos >= t.desdePuestos));
  const nivel = faltan.some((t) => t.desdePuestos === null) ? 'ROJO' : faltan.length ? 'AMARILLO' : 'VERDE';
  return { nivel, faltan: faltan.map((t) => t.id) };
}

/** «Manabí», «MANABI» y «manabi » son lo mismo. */
export function claveTexto(texto: string): string {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** Nombre que se ve en listas: el título propio si lo hay; si no, el del tipo. */
export function nombreDeDocumento(d: { tipoNombre: string; nombre: string | null }): string {
  return d.nombre?.trim() || d.tipoNombre;
}

/** Código interno de un tipo nuevo a partir de su nombre («Licencia de radio» → LICENCIA_DE_RADIO). */
export function codigoDeTipo(nombre: string): string {
  return (
    nombre
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 30) || 'TIPO'
  );
}

export interface TipoInicial {
  codigo: string;
  nombre: string;
  alcance: AlcanceDocumento;
  vence: boolean;
  vigenciaMeses: number | null;
  diasRenovar: number;
  diasAviso: number[];
  exigeArchivo: boolean;
  enlaceVerificar: string | null;
  esencial: boolean;
  descripcion: string;
  /** Solo tipos de provincia: se exige desde esta cantidad de puestos; sin dato, siempre. */
  desdePuestos?: number;
}

/** Catálogo que se siembra (idempotente) la primera vez que una empresa abre Documentos. El convenio marco renueva y avisa desde 180 días. */
export const TIPOS_INICIALES: TipoInicial[] = [
  {
    codigo: 'OPERACION', nombre: 'Permiso de operación', alcance: 'GENERAL', vence: true, vigenciaMeses: 24,
    diasRenovar: 90, diasAviso: [90, 60, 30], exigeArchivo: false, enlaceVerificar: ENLACE_SICOSEP, esencial: true,
    descripcion: 'Lo da el Ministerio del Interior. Dura 2 años desde su emisión.',
  },
  {
    codigo: 'AGENCIA', nombre: 'Permiso de agencia', alcance: 'PROVINCIA', vence: true, vigenciaMeses: null,
    diasRenovar: 90, diasAviso: [90, 60, 30], exigeArchivo: false, enlaceVerificar: null, esencial: false,
    descripcion: 'Uno por provincia: cubre los puestos de esa provincia.',
  },
  {
    codigo: 'SUCURSAL', nombre: 'Permiso de sucursal', alcance: 'PROVINCIA', vence: true, vigenciaMeses: null,
    diasRenovar: 90, diasAviso: [90, 60, 30], exigeArchivo: false, enlaceVerificar: null, esencial: false,
    descripcion: 'Uno por provincia donde la empresa tiene oficina.', desdePuestos: UMBRAL_PUESTOS_POR_DEFECTO,
  },
  {
    codigo: 'TENENCIA', nombre: 'Tenencia de armas', alcance: 'GENERAL', vence: true, vigenciaMeses: 60,
    diasRenovar: 90, diasAviso: [90, 60, 30], exigeArchivo: false, enlaceVerificar: null, esencial: true,
    descripcion: 'La da el Comando Conjunto. Dura 5 años desde su emisión.',
  },
  {
    codigo: 'ARMAS', nombre: 'Permisos de armas', alcance: 'ARMA', vence: true, vigenciaMeses: null,
    diasRenovar: 90, diasAviso: [90, 60, 30], exigeArchivo: false, enlaceVerificar: null, esencial: false,
    descripcion: 'Permiso de tenencia y porte de cada arma. El número y el vencimiento se copian al inventario del arma.',
  },
  {
    codigo: 'UNIFORMES', nombre: 'Uniformes', alcance: 'GENERAL', vence: false, vigenciaMeses: null,
    diasRenovar: 90, diasAviso: [90, 60, 30], exigeArchivo: false, enlaceVerificar: null, esencial: true,
    descripcion: 'Autorización de uniformes y distintivos. No vence: solo se actualiza si cambia el uniforme.',
  },
  {
    codigo: 'CONVENIO', nombre: 'Convenio marco', alcance: 'GENERAL', vence: true, vigenciaMeses: 24,
    diasRenovar: 180, diasAviso: [180, 90, 60, 30], exigeArchivo: false, enlaceVerificar: null, esencial: true,
    descripcion: 'Convenio marco del SERCOP. Dura 2 años; se renueva y se avisa desde 180 días antes.',
  },
  {
    codigo: 'POLIZA_RC', nombre: 'Póliza de responsabilidad civil', alcance: 'GENERAL', vence: true, vigenciaMeses: null,
    diasRenovar: 90, diasAviso: [90, 60, 30], exigeArchivo: false, enlaceVerificar: null, esencial: true,
    descripcion: 'La vigencia sale de la propia póliza.',
  },
  {
    codigo: 'POLIZA_VIDA', nombre: 'Póliza de vida y accidentes', alcance: 'GENERAL', vence: true, vigenciaMeses: null,
    diasRenovar: 90, diasAviso: [90, 60, 30], exigeArchivo: false, enlaceVerificar: null, esencial: true,
    descripcion: 'La vigencia sale de la propia póliza.',
  },
];
