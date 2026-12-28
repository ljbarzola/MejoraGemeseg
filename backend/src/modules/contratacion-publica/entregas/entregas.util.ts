// Funciones puras del seguimiento de entregas: fechas y estados. Sin acceso a
// base de datos para poder probarlas directo.

export const ESTADOS_ENTREGA = [
  'PENDIENTE',
  'ENTREGADO',
  'APROBADO',
  'RECHAZADO',
] as const;
export type EstadoEntrega = (typeof ESTADOS_ENTREGA)[number];

export const DIAS_AVISO_PREVIO = 3;
export const ZONA_HORARIA = 'America/Guayaquil';

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

export function nombreMes(mes: number): string {
  return MESES[mes - 1] ?? String(mes);
}

/** Convierte 'YYYY-MM-DD' en Date a medianoche UTC (así se guarda un @db.Date). */
export function fechaDesdeTexto(texto: string): Date {
  const [y, m, d] = texto.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** 'YYYY-MM-DD' de una fecha ya guardada (medianoche UTC). */
export function textoDesdeFecha(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

/** La fecha de "hoy" en Ecuador, como medianoche UTC, para compararla con @db.Date. */
export function hoyEcuador(ahora: Date = new Date()): Date {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_HORARIA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ahora);
  return fechaDesdeTexto(partes);
}

const MS_DIA = 24 * 60 * 60 * 1000;

/** Días enteros desde `desde` hasta `hasta` (negativo si `hasta` ya pasó). */
export function diasEntre(desde: Date, hasta: Date): number {
  return Math.round((hasta.getTime() - desde.getTime()) / MS_DIA);
}

/** Último día del mes (mes 1-12). */
export function ultimoDiaDelMes(anio: number, mes: number): number {
  return new Date(Date.UTC(anio, mes, 0)).getUTCDate();
}

/**
 * Lleva una fecha límite del mes anterior a la solicitud de otro mes: mismo
 * día del mes, o el último si ese mes es más corto (el 31 pasa al 28/30).
 */
export function trasladarFechaAMes(
  fecha: Date,
  anio: number,
  mes: number,
): Date {
  const dia = Math.min(fecha.getUTCDate(), ultimoDiaDelMes(anio, mes));
  return new Date(Date.UTC(anio, mes - 1, dia));
}

/** Una entrega vence (ya pasó su fecha) solo si todavía falta algo por hacer. */
export function estaVencida(
  estado: string,
  fechaLimite: Date,
  hoy: Date = hoyEcuador(),
): boolean {
  if (estado === 'APROBADO' || estado === 'ENTREGADO') return false;
  return diasEntre(hoy, fechaLimite) < 0;
}

/** '25/09/2026' para mostrarle una fecha a una persona. */
export function formatoFecha(fecha: Date): string {
  const [y, m, d] = textoDesdeFecha(fecha).split('-');
  return `${d}/${m}/${y}`;
}

/**
 * Id del archivo de Drive dentro de un enlace de Drive (`/file/d/<id>/...` o
 * `?id=<id>`). Devuelve null si no es un enlace de archivo de Drive.
 */
export function extraerIdArchivoDrive(url: string): string | null {
  const m =
    /drive\.google\.com\/file\/d\/([A-Za-z0-9_-]+)/.exec(url) ??
    /[?&]id=([A-Za-z0-9_-]+)/.exec(url);
  return m ? m[1] : null;
}

/** Nombre mostrado de un pedido sin entidad registrada que quedó sin nombre (no debería pasar). */
export const NOMBRE_SIN_REGISTRAR = 'Entidad sin registrar';

// Palabras que no distinguen una entidad de otra («Gobierno Autónomo Descentralizado Municipal de X» ≈ «Municipio de X»).
// «Municipio», «ministerio», «hospital»… SÍ cuentan: distinguen un tipo de entidad de otro.
const PALABRAS_VACIAS = new Set([
  'de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'en', 'para', 'sa', 'cia', 'ltda',
  'gobierno', 'autonomo', 'descentralizado', 'gad', 'canton', 'cantonal', 'ilustre',
]);
const EQUIVALENTES: Record<string, string> = { municipal: 'municipio' };

/** Palabras que cuentan de un nombre: sin tildes, en minúscula y sin las que no distinguen. */
export function palabrasDeNombre(nombre: string): string[] {
  return nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((p) => p.length > 1 && !PALABRAS_VACIAS.has(p))
    .map((p) => EQUIVALENTES[p] ?? p);
}

/**
 * ¿Dos nombres de entidad se parecen lo bastante como para ofrecer «¿Es esta entidad?»? Solo sugiere: nunca vincula
 * solo. Parecen iguales si tienen las mismas palabras, si todas las de uno (que tiene al menos dos) están en el otro, o
 * si más de la mitad de las palabras del conjunto total coinciden.
 */
export function nombresParecidos(a: string, b: string): boolean {
  const pa = new Set(palabrasDeNombre(a));
  const pb = new Set(palabrasDeNombre(b));
  if (pa.size === 0 || pb.size === 0) return false;
  const comunes = [...pa].filter((p) => pb.has(p)).length;
  if (comunes === 0) return false;
  if (comunes === pa.size && comunes === pb.size) return true;
  if ((comunes === pa.size && pa.size >= 2) || (comunes === pb.size && pb.size >= 2)) return true;
  const union = new Set([...pa, ...pb]).size;
  return comunes / union > 0.5;
}

/** Nombre que se muestra del pedido «general» (sin entidad ni proceso). */
export const NOMBRE_GENERAL = 'Documento general';

export type TipoPedido = 'ENTIDAD' | 'PROCESO' | 'GENERAL';

/**
 * Para qué es un pedido: de una entidad registrada (`entidadId`), de un proceso por participar (sin entidad y con el
 * nombre escrito) o general de la empresa (sin entidad ni nombre).
 */
export function tipoDeSolicitud(s: { entidadId?: number | null; entidadNombre?: string | null }): TipoPedido {
  if (s.entidadId !== null && s.entidadId !== undefined) return 'ENTIDAD';
  return s.entidadNombre?.trim() ? 'PROCESO' : 'GENERAL';
}

/** Nombre que se muestra de una solicitud: la entidad registrada, el proceso escrito o «Documento general». */
export function nombreDeSolicitud(s: {
  entidad?: { nombre: string } | null;
  entidadNombre?: string | null;
}): string {
  return s.entidad?.nombre ?? (s.entidadNombre?.trim() || NOMBRE_GENERAL);
}

/** «para X» de los avisos: el nombre de la entidad o proceso; los generales son «para la empresa». */
export function textoPara(s: { entidad?: { nombre: string } | null; entidadNombre?: string | null }): string {
  return s.entidad?.nombre ?? (s.entidadNombre?.trim() || 'la empresa');
}

/** Sábado o domingo (la fecha viene como medianoche UTC del día de Ecuador, ver hoyEcuador). Sin feriados. */
export function esFinDeSemana(dia: Date): boolean {
  return dia.getUTCDay() === 0 || dia.getUTCDay() === 6;
}

/** Días hábiles (lunes a viernes) después de `desde` y hasta `hasta` inclusive. */
export function diasHabilesEntre(desde: Date, hasta: Date): number {
  let n = 0;
  for (let t = desde.getTime() + MS_DIA; t <= hasta.getTime(); t += MS_DIA) {
    if (!esFinDeSemana(new Date(t))) n++;
  }
  return n;
}

/**
 * Fechas límite cuyo recordatorio toca HOY. Los avisos no salen sábado ni domingo: lo de «faltan 3 días» que caía en fin de
 * semana pasa al lunes. Lo que vencía el fin de semana lo cubre el aviso de «Se atrasó» del lunes.
 */
export function limitesARecordar(hoy: Date): Date[] {
  if (esFinDeSemana(hoy)) return [];
  const limites = [hoy, new Date(hoy.getTime() + DIAS_AVISO_PREVIO * MS_DIA)];
  if (hoy.getUTCDay() === 1) {
    for (const atras of [2, 1]) limites.push(new Date(hoy.getTime() + (DIAS_AVISO_PREVIO - atras) * MS_DIA));
  }
  return limites;
}

/** Cada cuántos días hábiles la app le recuerda a quien armó un pedido que sigue en borrador, sin enviar (2026-12-28: cada 3 días). */
export const DIAS_BORRADOR_SIN_ENVIAR = 3;

/**
 * ¿Toca recordar un pedido en borrador? Cuando pasaron `DIAS_BORRADOR_SIN_ENVIAR` días hábiles desde que se guardó y otros
 * tantos desde el último aviso; nunca en fin de semana (si cae ahí, sale el lunes). Cuenta días en Ecuador, no horas: con una tarea diaria, unos segundos de diferencia
 * en la hora de ejecución no deben correr el aviso un día.
 */
export function borradorTocaRecordatorio(creadaAt: Date, ultimoAvisoAt: Date | null, ahora: Date = new Date()): boolean {
  const hoy = hoyEcuador(ahora);
  if (esFinDeSemana(hoy) || diasHabilesEntre(hoyEcuador(creadaAt), hoy) < DIAS_BORRADOR_SIN_ENVIAR) return false;
  return !ultimoAvisoAt || diasHabilesEntre(hoyEcuador(ultimoAvisoAt), hoy) >= DIAS_BORRADOR_SIN_ENVIAR;
}

/** Dónde entrega quien recibe un pedido: la página «Documentos», que no pide permiso de Contratación Pública. */
export const RUTA_MIS_DOCUMENTOS = '/documentos';
/** Dónde ve sus pedidos (y revisa lo entregado) quien pidió. */
export const RUTA_PEDIDOS_MIOS = '/documentos?pestana=por-aprobar';
/** Dónde ve el personal de Contratación Pública lo pedido desde su área: «Documentos → Por aprobar» (2026-12-18; la ruta vieja redirige). */
export const RUTA_PEDIDOS_CP = '/documentos?pestana=por-aprobar';

/** Área que se guarda cuando quien pide no tiene área asignada (la pantalla no la muestra). */
export const SIN_AREA = 'Sin área';
/** Largo mínimo del motivo de un rechazo de una entrega. */
export const MIN_MOTIVO_RECHAZO = 10;

/** Nombre de la carpeta de Drive del área que pide (pedidos que no son de Contratación Pública). */
export function nombreAreaCarpeta(area: string): string {
  return area.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Sin área';
}

/**
 * Quién puede aprobar, rechazar y recordar un documento pedido: quien lo pidió y, si el pedido es de Contratación
 * Pública (sin área que pide), el personal de CP con permiso de escribir.
 */
export function puedeGestionarPedido(
  e: { pedidoPorId?: number | null; solicitud: { areaPide?: string | null } },
  actor: { userId: number; puedeEscribir: boolean },
): boolean {
  if (e.pedidoPorId != null && e.pedidoPorId === actor.userId) return true;
  return !e.solicitud.areaPide && actor.puedeEscribir;
}

/**
 * A dónde lleva el aviso de una solicitud: a la entidad si está registrada; si no, a «Por entregar» con la solicitud
 * abierta (no hay ficha de entidad a la cual ir).
 */
export function enlaceDeSolicitud(entidadId: number | null, solicitudId: number): string {
  return entidadId === null
    ? `/contratacion-publica/mis-documentos?solicitud=${solicitudId}`
    : `/contratacion-publica/entidades/${entidadId}?solicitud=${solicitudId}`;
}

/** Los ids de entidad que sí existen (los pedidos sin registrar traen null). */
export function idsDeEntidades(ids: (number | null)[]): number[] {
  return ids.filter((id): id is number => id !== null);
}


/** Mensaje corto cuando este equipo no tiene credenciales de Google Drive (equipo de pruebas): queda el enlace o la nota. */
export const MENSAJE_SIN_DRIVE = 'Google Drive no está conectado en este equipo. Pega un enlace al documento o escribe una nota.';

/** ¿El fallo es «no hay credenciales de Drive»? (DriveService lo dice con un texto técnico que no debe llegar a la pantalla.) */
export function esDriveSinCredenciales(err: unknown): boolean {
  return /Google Drive no configurado/i.test((err as Error)?.message ?? '');
}
