// Reglas puras del módulo Permisos (2026-12-17): estado calculado, hitos de aviso y catálogo inicial.
// Sin base de datos, para poder probarlas.

export const AMBITOS = ['EMPRESA', 'PROVINCIA', 'SUCURSAL', 'ARMA', 'OTRO'] as const;
export type Ambito = (typeof AMBITOS)[number];

export type EstadoPermiso = 'VIGENTE' | 'POR_VENCER' | 'VENCIDO' | 'SIN_VENCIMIENTO' | 'SIN_FECHA';

/** Semáforo de la lista: amarillo cuando faltan 90 días o menos (los avisos de la campana siguen los días de cada tipo). */
export const DIAS_AMARILLO = 90;

/** Tipos que CP espera ver cargados: si no hay un permiso de cada uno, la cifra «Faltan» los cuenta. */
export const TIPOS_ESENCIALES = ['OPERACION', 'TENENCIA', 'UNIFORMES', 'CONVENIO', 'POLIZA_RC', 'POLIZA_VIDA'];

/** Tipos de permiso que se piden por provincia (agencia) y por oficina (sucursal). */
export const TIPO_AGENCIA = 'SUCURSAL';
export const TIPO_SUCURSAL = 'SUCURSAL_LOCAL';

export const UMBRAL_PUESTOS_POR_DEFECTO = 10;

export const DIAS_AVISO_POR_DEFECTO = [90, 60, 30];
export const MAX_ARCHIVO_PERMISO_BYTES = 10 * 1024 * 1024;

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

/** Días que faltan de `hoy` a `fecha` (AAAA-MM-DD); negativo = ya venció. null si falta algún dato. */
export function diasHasta(fecha: string | null | undefined, hoy: string): number | null {
  if (!fecha || !hoy) return null;
  const a = Date.parse(`${hoy}T00:00:00Z`);
  const b = Date.parse(`${fecha}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000);
}

/**
 * Estado de la lista (semáforo). Tipo que no vence → «No vence» (gris); tipo que vence pero sin fecha todavía → «Sin fecha»;
 * vencido (rojo); 90 días o menos (amarillo); si no, vigente (verde).
 */
export function estadoDePermiso(p: { vence: boolean; venceEl: string | null; dias: number | null }): EstadoPermiso {
  if (!p.vence) return 'SIN_VENCIMIENTO';
  if (!p.venceEl || p.dias === null) return 'SIN_FECHA';
  if (p.dias < 0) return 'VENCIDO';
  return p.dias <= DIAS_AMARILLO ? 'POR_VENCER' : 'VIGENTE';
}

/**
 * Hito de aviso que toca hoy: el más cercano de los días elegidos que ya se alcanzó («90», «60», «30»…), «0» el día
 * del vencimiento y «V» si ya venció. null si todavía falta más que el primer aviso.
 */
export function hitoDeAviso(dias: number, diasAviso: number[]): string | null {
  if (dias < 0) return 'V';
  if (dias === 0) return '0';
  const alcanzados = diasAviso.filter((d) => dias <= d);
  if (alcanzados.length === 0) return null;
  return String(Math.min(...alcanzados));
}

export function textoAviso(nombre: string, hito: string, dias: number, fechaVence: string): { title: string; message: string } {
  if (hito === 'V') {
    return { title: 'Permiso vencido', message: `${nombre} venció el ${fechaCorta(fechaVence)}. Actualízalo con la fecha y el PDF nuevos.` };
  }
  if (hito === '0') {
    return { title: 'Permiso vence hoy', message: `${nombre} vence hoy (${fechaCorta(fechaVence)}).` };
  }
  return {
    title: 'Permiso por vencer',
    message: `${nombre} vence en ${dias} ${dias === 1 ? 'día' : 'días'} (${fechaCorta(fechaVence)}).`,
  };
}

export function fechaCorta(iso: string): string {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}/${y}` : iso;
}

export interface TipoInicial {
  codigo: string;
  nombre: string;
  ambito: Ambito;
  vence: boolean;
  vigenciaMeses: number | null;
  diasAviso: number[];
  checklist: string[];
  informaSercop: boolean;
  dependeDeCodigo: string | null;
  descripcion: string;
}

/**
 * Catálogo que viene precargado (plan «Permisos», sección 3). Lista fija sencilla (ya no hay ventana de tipos): los días de
 * aviso son los que pidió Leidy (90/60/30, y 180 para el convenio marco).
 */
export const TIPOS_INICIALES: TipoInicial[] = [
  {
    codigo: 'OPERACION',
    nombre: 'Permiso de operación',
    ambito: 'EMPRESA',
    vence: true,
    vigenciaMeses: 24,
    diasAviso: [90, 60, 30],
    informaSercop: true,
    dependeDeCodigo: null,
    descripcion: 'Lo da el Ministerio del Interior. Sin él no se puede prestar el servicio y se caen los demás permisos.',
    checklist: [
      'Nombramiento del representante legal actualizado',
      'Declaración juramentada de cada socio y administrador',
      'Declaración juramentada del representante legal',
      'Póliza de responsabilidad civil',
      'Póliza de vida y accidentes personales',
      'Comprobante de pago',
      'Inspección aprobada',
    ],
  },
  {
    codigo: 'SUCURSAL',
    nombre: 'Permiso de agencia (por provincia)',
    ambito: 'PROVINCIA',
    vence: true,
    vigenciaMeses: null,
    diasAviso: [90, 60, 30],
    informaSercop: false,
    dependeDeCodigo: 'OPERACION',
    descripcion: 'Documento con el campo provincia: cubre los puestos de esa provincia. La vigencia está por confirmar.',
    checklist: [],
  },
  {
    codigo: 'SUCURSAL_LOCAL',
    nombre: 'Permiso de sucursal (oficina en la provincia)',
    ambito: 'SUCURSAL',
    vence: true,
    vigenciaMeses: null,
    diasAviso: [90, 60, 30],
    informaSercop: false,
    dependeDeCodigo: 'OPERACION',
    descripcion: 'Se necesita cuando la provincia llega al límite de puestos y ya no alcanza el permiso de agencia.',
    checklist: [],
  },
  {
    codigo: 'TENENCIA',
    nombre: 'Tenencia de armas de la compañía',
    ambito: 'EMPRESA',
    vence: true,
    vigenciaMeses: 60,
    diasAviso: [90, 60, 30],
    informaSercop: true,
    dependeDeCodigo: 'OPERACION',
    descripcion: 'La da el Comando Conjunto (Centro de Control de Armas). Dura 5 años.',
    checklist: [
      'Permiso de operación vigente',
      'Nombramiento del representante legal inscrito',
      'Depósito bancario',
      'Inspección del lugar donde se guardan las armas',
    ],
  },
  {
    codigo: 'ARMAS',
    nombre: 'Permiso de armas (tenencia y porte)',
    ambito: 'ARMA',
    vence: true,
    vigenciaMeses: null,
    diasAviso: [90, 60, 30],
    informaSercop: false,
    dependeDeCodigo: 'TENENCIA',
    descripcion: 'Credencial de tenencia y porte de las armas. Cada arma tiene su propia fecha de caducidad.',
    checklist: ['Credencial de tenencia', 'Porte individual', 'Serie, marca y calibre registrados', 'Fecha de caducidad registrada'],
  },
  {
    codigo: 'UNIFORMES',
    nombre: 'Permiso de uniformes y distintivos',
    ambito: 'EMPRESA',
    vence: false,
    vigenciaMeses: null,
    diasAviso: [90, 60, 30],
    informaSercop: false,
    dependeDeCodigo: 'OPERACION',
    descripcion: 'No vence, pero se suspende si el permiso de operación caduca sin renovación iniciada. Solo se actualiza si cambia el uniforme.',
    checklist: ['Solicitud firmada por el representante legal', 'Formulario del Ministerio', 'Descripción y fotos del uniforme'],
  },
  {
    codigo: 'CONVENIO',
    nombre: 'Convenio marco SERCOP',
    ambito: 'EMPRESA',
    vence: true,
    vigenciaMeses: 24,
    diasAviso: [180, 90, 60, 30],
    informaSercop: false,
    dependeDeCodigo: 'OPERACION',
    descripcion: 'Catálogo electrónico de seguridad y vigilancia privada. Dura 2 años; al vencer hay que volver a postular.',
    checklist: ['Permisos y pólizas vigentes enviados al SERCOP', 'Cobertura por provincias declarada', 'Oferta para el nuevo catálogo preparada'],
  },
  {
    codigo: 'POLIZA_RC',
    nombre: 'Póliza de responsabilidad civil',
    ambito: 'EMPRESA',
    vence: true,
    vigenciaMeses: 24,
    diasAviso: [90, 60, 30],
    informaSercop: true,
    dependeDeCodigo: null,
    descripcion: 'Mínimo 2 años, alineada al permiso de operación.',
    checklist: [],
  },
  {
    codigo: 'POLIZA_VIDA',
    nombre: 'Póliza de vida y accidentes',
    ambito: 'EMPRESA',
    vence: true,
    vigenciaMeses: 24,
    diasAviso: [90, 60, 30],
    informaSercop: true,
    dependeDeCodigo: null,
    descripcion: 'Con la lista actualizada de beneficiarios.',
    checklist: ['Lista actualizada de beneficiarios'],
  },
  {
    codigo: 'RADIO',
    nombre: 'Frecuencia de radio (ARCOTEL)',
    ambito: 'EMPRESA',
    vence: true,
    vigenciaMeses: null,
    diasAviso: [90, 60, 30],
    informaSercop: false,
    dependeDeCodigo: null,
    descripcion: 'Concesión o arriendo de frecuencia. La vigencia depende del contrato.',
    checklist: [],
  },
  {
    codigo: 'MUNICIPAL',
    nombre: 'Licencia municipal y Bomberos',
    ambito: 'SUCURSAL',
    vence: true,
    vigenciaMeses: 12,
    diasAviso: [90, 60, 30],
    informaSercop: false,
    dependeDeCodigo: null,
    descripcion: 'Por cada oficina. Se renueva cada año.',
    checklist: [],
  },
  {
    codigo: 'GENERAL',
    nombre: 'Otro permiso general',
    ambito: 'OTRO',
    vence: true,
    vigenciaMeses: null,
    diasAviso: [90, 60, 30],
    informaSercop: false,
    dependeDeCodigo: null,
    descripcion: 'Para cualquier otro permiso de la empresa que no esté en la lista.',
    checklist: [],
  },
];

/** `operaciones/permisos/<empresa>/<uuid>.<ext>`: clave lógica del archivo en StoredFile. */
export const clavePermiso = (companyId: number, uuid: string, ext: string) =>
  `operaciones/permisos/${companyId}/${uuid}.${ext}`;

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
export function fechaValida(v: unknown): v is string {
  if (typeof v !== 'string' || !FECHA_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Suma meses a una fecha AAAA-MM-DD sin salirse del mes (31 ene + 1 mes = 28/29 feb). */
export function sumarMeses(fecha: string, meses: number): string {
  const [y, m, d] = fecha.split('-').map(Number);
  const total = (m - 1) + meses;
  const anio = y + Math.floor(total / 12);
  const mes = ((total % 12) + 12) % 12;
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return `${anio}-${String(mes + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}
