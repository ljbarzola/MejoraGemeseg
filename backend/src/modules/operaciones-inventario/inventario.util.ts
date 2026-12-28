/**
 * Reglas fijas del inventario de Operaciones (uniformes, implementos, municiones y armas).
 * Todo es código: no hay IA en las cuentas. Cada artículo lleva un kardex (entradas, entregas,
 * devoluciones, bajas y ajustes) y el saldo se calcula siempre desde los movimientos, nunca se guarda.
 */

export const TIPOS_ARTICULO = ['UNIFORME', 'IMPLEMENTO', 'MUNICION'] as const;
export type TipoArticulo = (typeof TIPOS_ARTICULO)[number];

export const TIPOS_MOVIMIENTO = ['ENTRADA', 'ENTREGA', 'DEVOLUCION', 'BAJA', 'AJUSTE'] as const;
export type TipoMovimiento = (typeof TIPOS_MOVIMIENTO)[number];

export const ESTADOS_ARMA = ['DISPONIBLE', 'ASIGNADA', 'MANTENIMIENTO', 'BAJA'] as const;
export type EstadoArma = (typeof ESTADOS_ARMA)[number];

/** Categoría de un arma: letal, traumática, de fogueo o letal móvil (las que salen en custodia). */
export const CATEGORIAS_ARMA = ['LETAL', 'TRAUMATICA', 'FOGUEO', 'LETAL_MOVIL'] as const;
export type CategoriaArma = (typeof CATEGORIAS_ARMA)[number];

/**
 * Una nota que empieza así marca un arma cuyo dato vino del Excel con una duda y debe corregirse
 * (carga inicial de 2026-11-19). Mientras la nota siga empezando así, la pantalla de Armas la señala.
 */
export const PREFIJO_CORREGIR = 'CORREGIR';
export const requiereCorreccion = (notas: string | null | undefined): boolean =>
  (notas ?? '').trimStart().toUpperCase().startsWith(PREFIJO_CORREGIR);

/** Días de aviso antes de que venza el permiso de un arma. */
export const DIAS_AVISO_PERMISO = 90;

/** «1 unidad», «2 unidades», «3 pares», «5 cartuchos»: plural simple de la unidad de medida. */
export function pluralUnidad(unidad: string, cantidad: number): string {
  if (Math.abs(cantidad) === 1) return unidad;
  return /[lrdznj]$/i.test(unidad) ? `${unidad}es` : `${unidad}s`;
}

export interface Tenedor {
  puestoId?: number | null;
  guardiaCedula?: string | null;
  /** Puesto escrito como texto (carga inicial desde el Excel, cuando el puesto aún no está registrado). */
  puestoNombre?: string | null;
}

/**
 * Quien tiene el material: un guardia (si hay cédula) o, si no, un puesto registrado, o un puesto solo
 * con su nombre. null = sin tenedor (bodega).
 */
export function claveTenedor(t: Tenedor): string | null {
  const cedula = (t.guardiaCedula ?? '').trim();
  if (cedula) return `G:${cedula}`;
  if (t.puestoId != null) return `P:${t.puestoId}`;
  const nombre = (t.puestoNombre ?? '').trim().toUpperCase();
  if (nombre) return `N:${nombre}`;
  return null;
}

export interface MovimientoCalculo {
  tipo: string;
  cantidad: number;
  /** Clave de tenedor ya calculada (ver claveTenedor), null si el movimiento no es de un tenedor. */
  tenedor: string | null;
}

/**
 * Efecto de un movimiento en la bodega:
 * ENTRADA y DEVOLUCION suman; ENTREGA resta; BAJA resta solo si salió de la bodega (sin tenedor);
 * AJUSTE trae su propio signo (corrige un conteo de la bodega).
 */
export function efectoBodega(m: MovimientoCalculo): number {
  switch (m.tipo) {
    case 'ENTRADA':
    case 'DEVOLUCION':
      return m.cantidad;
    case 'ENTREGA':
      return -m.cantidad;
    case 'BAJA':
      return m.tenedor ? 0 : -m.cantidad;
    case 'AJUSTE':
      return m.cantidad;
    default:
      return 0;
  }
}

/** Efecto en lo que tiene un tenedor: la entrega suma; devolver y dar de baja desde él restan. */
export function efectoTenedor(m: MovimientoCalculo): number {
  if (!m.tenedor) return 0;
  switch (m.tipo) {
    case 'ENTREGA':
      return m.cantidad;
    case 'DEVOLUCION':
    case 'BAJA':
      return -m.cantidad;
    default:
      return 0;
  }
}

export function saldoBodega(movs: MovimientoCalculo[]): number {
  return movs.reduce((acc, m) => acc + efectoBodega(m), 0);
}

/** Lo que tiene cada tenedor (solo los que tienen algo). */
export function saldosPorTenedor(movs: MovimientoCalculo[]): Map<string, number> {
  const saldos = new Map<string, number>();
  for (const m of movs) {
    const e = efectoTenedor(m);
    if (e === 0 || !m.tenedor) continue;
    saldos.set(m.tenedor, (saldos.get(m.tenedor) ?? 0) + e);
  }
  for (const [k, v] of saldos) if (v <= 0) saldos.delete(k);
  return saldos;
}

export function totalEntregado(movs: MovimientoCalculo[]): number {
  let total = 0;
  for (const v of saldosPorTenedor(movs).values()) total += v;
  return total;
}

export type EstadoStock = 'SIN_STOCK' | 'BAJO_MINIMO' | 'NORMAL' | 'SOBRE_MAXIMO';

/**
 * Sin existencias; en el mínimo o por debajo; sobre el máximo (si hay máximo); o normal.
 * Un artículo con mínimo 0 solo avisa cuando se agota.
 */
export function estadoStock(stock: number, minimo: number, maximo: number | null): EstadoStock {
  if (stock <= 0) return 'SIN_STOCK';
  if (minimo > 0 && stock <= minimo) return 'BAJO_MINIMO';
  if (maximo != null && maximo > 0 && stock > maximo) return 'SOBRE_MAXIMO';
  return 'NORMAL';
}

/**
 * Cuánto comprar para volver a lo normal: hasta el máximo si hay; si no, hasta el doble del mínimo.
 * 0 cuando no hace falta reponer.
 */
export function reposicionSugerida(stock: number, minimo: number, maximo: number | null): number {
  // Sin mínimo ni máximo no hay referencia para sugerir nada.
  if (minimo <= 0 && (maximo == null || maximo <= 0)) return 0;
  const objetivo = maximo != null && maximo > 0 ? maximo : minimo * 2;
  if (stock > minimo) return 0;
  return Math.max(0, objetivo - stock);
}

/** true si este movimiento hace que el stock pase a estar en el mínimo o por debajo (antes no lo estaba). */
export function cruzaMinimo(antes: number, despues: number, minimo: number): boolean {
  if (minimo <= 0) return antes > 0 && despues <= 0;
  return antes > minimo && despues <= minimo;
}

export type EstadoPermiso = 'SIN_PERMISO' | 'VIGENTE' | 'POR_VENCER' | 'VENCIDO';

/** `vence` y `hoy` son días AAAA-MM-DD (hoy es el día de Ecuador). */
export function estadoPermiso(vence: string | null | undefined, hoy: string): EstadoPermiso {
  if (!vence) return 'SIN_PERMISO';
  if (vence < hoy) return 'VENCIDO';
  return diasEntre(hoy, vence) <= DIAS_AVISO_PERMISO ? 'POR_VENCER' : 'VIGENTE';
}

export function diasEntre(desde: string, hasta: string): number {
  const a = Date.UTC(+desde.slice(0, 4), +desde.slice(5, 7) - 1, +desde.slice(8, 10));
  const b = Date.UTC(+hasta.slice(0, 4), +hasta.slice(5, 7) - 1, +hasta.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/** Un arma solo cambia de estado por estas vías. Devuelve el motivo si no se puede, o null si sí. */
export function motivoNoSePuede(
  accion: 'ASIGNAR' | 'DEVOLVER' | 'MANTENIMIENTO' | 'REACTIVAR' | 'BAJA',
  estado: string,
  permiso: EstadoPermiso,
): string | null {
  if (estado === 'BAJA') return 'Esta arma ya está dada de baja.';
  switch (accion) {
    case 'ASIGNAR':
      if (estado === 'ASIGNADA') return 'Esta arma ya está asignada: primero devuélvela.';
      if (estado === 'MANTENIMIENTO') return 'Esta arma está en mantenimiento.';
      if (permiso === 'VENCIDO') return 'El permiso de esta arma está vencido: renuévalo antes de asignarla.';
      return null;
    case 'DEVOLVER':
      return estado === 'ASIGNADA' ? null : 'Esta arma no está asignada.';
    case 'MANTENIMIENTO':
      if (estado === 'ASIGNADA') return 'Esta arma está asignada: primero devuélvela.';
      if (estado === 'MANTENIMIENTO') return 'Esta arma ya está en mantenimiento.';
      return null;
    case 'REACTIVAR':
      return estado === 'MANTENIMIENTO' ? null : 'Esta arma no está en mantenimiento.';
    case 'BAJA':
      return estado === 'ASIGNADA' ? 'Esta arma está asignada: primero devuélvela.' : null;
  }
}

// ───────────── Mantenimiento de armas (revisión a fondo; distinto del permiso) ─────────────

/** Cada cuántos meses toca el mantenimiento si la empresa no lo cambió. */
export const MESES_MANTENIMIENTO_DEFECTO = 6;
/** Días de aviso (naranja) antes de cumplirse el plazo del mantenimiento. */
export const DIAS_AVISO_MANTENIMIENTO = 30;
export const ANIO_MIN_MANTENIMIENTO = 1950;
export const ANIO_MAX_MANTENIMIENTO = 2100;

/**
 * Qué clase de mantenimiento fue. Una sola opción por registro. (Los registros anteriores a estas listas, o los
 * que solo marcaron «Volvió del mantenimiento», quedan sin tipo.)
 */
export const TIPOS_MANTENIMIENTO = ['PREVENTIVO', 'CORRECTIVO', 'INSPECCION', 'INCIDENTE'] as const;
export type TipoMantenimiento = (typeof TIPOS_MANTENIMIENTO)[number];

/**
 * Trabajos que se le pueden hacer al arma en un mantenimiento (varios por registro). Son los de una revisión de
 * armero: limpieza, prueba de funcionamiento, piezas, cañón, resortes, cargadores, ajuste y prueba de tiro.
 */
export const TRABAJOS_MANTENIMIENTO = [
  'LIMPIEZA_LUBRICACION',
  'PRUEBA_FUNCIONAMIENTO',
  'CAMBIO_PIEZAS',
  'CANON_ANIMA',
  'RESORTES',
  'CARGADORES',
  'AJUSTE_CALIBRACION',
  'PRUEBA_TIRO',
] as const;
export type TrabajoMantenimiento = (typeof TRABAJOS_MANTENIMIENTO)[number];

export const RESULTADOS_MANTENIMIENTO = ['APTA', 'APTA_OBSERVACIONES', 'NO_APTA'] as const;
export type ResultadoMantenimiento = (typeof RESULTADOS_MANTENIMIENTO)[number];

export const MAX_PIEZAS_MANTENIMIENTO = 10;

export type EstadoMantenimiento = 'AL_DIA' | 'POR_VENCER' | 'VENCIDO' | 'SIN_REGISTRO';

/** true si `iso` (AAAA-MM-DD) es un día real entre 1950 y 2100. */
export function fechaMantenimientoValida(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const y = +iso.slice(0, 4);
  if (y < ANIO_MIN_MANTENIMIENTO || y > ANIO_MAX_MANTENIMIENTO) return false;
  const d = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
}

/** Suma meses a un día AAAA-MM-DD; si el mes de llegada es más corto, cae en su último día (31 ene + 1 = 28 feb). */
export function sumarMeses(iso: string, meses: number): string {
  const y = +iso.slice(0, 4);
  const m = +iso.slice(5, 7) - 1 + meses;
  const dia = +iso.slice(8, 10);
  const ultimo = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(dia, ultimo))).toISOString().slice(0, 10);
}

/** Día en que vence el plazo del último mantenimiento (null si no hay registro). */
export function proximoMantenimiento(ultimo: string | null | undefined, meses: number): string | null {
  return ultimo ? sumarMeses(ultimo, meses) : null;
}

/** Al día; por vencer (faltan 30 días o menos); vencido (el plazo ya pasó) o sin registro. */
export function estadoMantenimiento(ultimo: string | null | undefined, meses: number, hoy: string): EstadoMantenimiento {
  const proximo = proximoMantenimiento(ultimo, meses);
  if (!proximo) return 'SIN_REGISTRO';
  if (proximo < hoy) return 'VENCIDO';
  return diasEntre(hoy, proximo) <= DIAS_AVISO_MANTENIMIENTO ? 'POR_VENCER' : 'AL_DIA';
}

// ───────────── Fase 1 (2026-12-15) · Armas operativas, inspección y caducidad ─────────────

/**
 * Por qué un arma NO está operativa (lista vacía = operativa). Una arma de baja no cuenta ni como operativa ni como no operativa.
 * «Sin mantenimiento registrado» NO resta: la carga inicial desde el Excel no trae revisiones y marcaría todo en rojo; se muestra aparte.
 */
export function motivosNoOperativa(a: {
  estado: string;
  permiso: EstadoPermiso;
  /** Permiso de porte (el de tenencia es `permiso`): solo resta si está vencido; no tenerlo no resta. */
  porte?: EstadoPermiso;
  mantenimiento: EstadoMantenimiento;
  ultimoResultadoMantenimiento?: string | null;
  inspeccionNoApta?: boolean;
}): string[] {
  const motivos: string[] = [];
  if (a.estado === 'MANTENIMIENTO') motivos.push('En mantenimiento');
  if (a.permiso === 'VENCIDO') motivos.push('Permiso de tenencia vencido');
  if (a.porte === 'VENCIDO') motivos.push('Permiso de porte vencido');
  if (a.mantenimiento === 'VENCIDO') motivos.push('Mantenimiento vencido');
  if (a.ultimoResultadoMantenimiento === 'NO_APTA') motivos.push('Último mantenimiento: no apta');
  if (a.inspeccionNoApta) motivos.push('Inspección: no apta');
  return motivos;
}

/**
 * Cómo está el arma por mantenimiento (aparte del permiso): en mantenimiento, marcada «no apta», con el plazo vencido,
 * al día o sin ningún registro. Lo que no está registrado no se supone.
 */
export type SituacionMantenimiento = 'EN_MANTENIMIENTO' | 'NO_APTA' | 'VENCIDO' | 'AL_DIA' | 'SIN_DATO';
export function situacionMantenimiento(a: { estado: string; mantenimiento: EstadoMantenimiento; ultimoResultadoMantenimiento?: string | null; inspeccionNoApta?: boolean }): SituacionMantenimiento {
  if (a.estado === 'MANTENIMIENTO') return 'EN_MANTENIMIENTO';
  if (a.ultimoResultadoMantenimiento === 'NO_APTA' || a.inspeccionNoApta) return 'NO_APTA';
  if (a.mantenimiento === 'SIN_REGISTRO') return 'SIN_DATO';
  return a.mantenimiento === 'VENCIDO' ? 'VENCIDO' : 'AL_DIA';
}

/** Puntos que se revisan al recibir un arma de matriz y al asignarla. El texto vive en la pantalla; aquí solo las claves. */
export const ITEMS_INSPECCION = ['CANON', 'CORREDERA', 'OXIDO', 'CARGADORES', 'SERIE', 'ESTADO_GENERAL'] as const;
export type ItemInspeccion = (typeof ITEMS_INSPECCION)[number];
/** Texto corto de cada punto, para el historial del arma. */
export const ETIQUETA_ITEM_INSPECCION: Record<ItemInspeccion, string> = {
  CANON: 'cañón',
  CORREDERA: 'corredera o cerrojo',
  OXIDO: 'óxido o golpes',
  CARGADORES: 'cargadores',
  SERIE: 'número de serie',
  ESTADO_GENERAL: 'estado general',
};
export const MOMENTOS_INSPECCION = ['RECEPCION', 'ASIGNACION', 'DEVOLUCION', 'REVISION'] as const;
export type MomentoInspeccion = (typeof MOMENTOS_INSPECCION)[number];

/** Sin novedades: apta. Con novedades: apta con observaciones. Marcada «no apta» por quien revisa: no apta. */
export function resultadoInspeccion(items: { ok: boolean }[], noApta: boolean): ResultadoMantenimiento {
  if (noApta) return 'NO_APTA';
  return items.every((i) => i.ok) ? 'APTA' : 'APTA_OBSERVACIONES';
}

/** Días de aviso antes de que venza la caducidad de un lote (primer corte y plan de reposición). */
export const DIAS_AVISO_CADUCIDAD = 30;
export const DIAS_PLAN_CADUCIDAD = 90;

export type EstadoCaducidad = 'VENCIDO' | 'POR_VENCER_30' | 'POR_VENCER_90' | 'VIGENTE';

export function estadoCaducidad(vence: string, hoy: string): EstadoCaducidad {
  if (vence < hoy) return 'VENCIDO';
  const dias = diasEntre(hoy, vence);
  if (dias <= DIAS_AVISO_CADUCIDAD) return 'POR_VENCER_30';
  return dias <= DIAS_PLAN_CADUCIDAD ? 'POR_VENCER_90' : 'VIGENTE';
}

export interface EntradaCaducidad {
  fecha: string;
  cantidad: number;
  /** Fecha de caducidad escrita al registrar la entrada (null: se calcula con la vida útil del artículo). */
  vence: string | null;
}

export interface LoteCaducidad {
  entrada: string;
  vence: string;
  cantidad: number;
}

/**
 * Lotes con caducidad que siguen existiendo. Cada ENTRADA es un lote que vence en su fecha o, si no trae, a `vidaUtilMeses`
 * de la entrada. Lo que sale de existencia (bajas y ajustes negativos) se descuenta primero de lo que vence antes; entregar o
 * devolver no lo descuenta (el chaleco sigue existiendo, solo cambia de manos). Las entradas sin fecha y sin vida útil no se siguen.
 */
export function lotesDeCaducidad(entradas: EntradaCaducidad[], salidas: number, vidaUtilMeses: number | null): LoteCaducidad[] {
  const lotes: LoteCaducidad[] = [];
  for (const e of entradas) {
    if (e.cantidad <= 0) continue;
    const vence = e.vence ?? (vidaUtilMeses ? sumarMeses(e.fecha, vidaUtilMeses) : null);
    if (vence) lotes.push({ entrada: e.fecha, vence, cantidad: e.cantidad });
  }
  lotes.sort((a, b) => (a.vence < b.vence ? -1 : a.vence > b.vence ? 1 : 0));
  let pendiente = Math.max(0, salidas);
  for (const l of lotes) {
    const quitar = Math.min(l.cantidad, pendiente);
    l.cantidad -= quitar;
    pendiente -= quitar;
  }
  return lotes.filter((l) => l.cantidad > 0);
}

// ───────────── Inventario v2 (2026-12-15) · Inspección con plazo ─────────────

/**
 * La última vez que se revisó un arma: la inspección o el mantenimiento más reciente (un mantenimiento reciente cuenta también como
 * inspección, decisión de Leidy). `null` si nunca. Las fechas son días AAAA-MM-DD.
 */
export function ultimaRevision(
  inspeccion: string | null | undefined,
  mantenimiento: string | null | undefined,
): { fecha: string; origen: 'INSPECCION' | 'MANTENIMIENTO' } | null {
  if (!inspeccion && !mantenimiento) return null;
  if (!mantenimiento) return { fecha: inspeccion!, origen: 'INSPECCION' };
  if (!inspeccion) return { fecha: mantenimiento, origen: 'MANTENIMIENTO' };
  return mantenimiento > inspeccion ? { fecha: mantenimiento, origen: 'MANTENIMIENTO' } : { fecha: inspeccion, origen: 'INSPECCION' };
}

export const MESES_INSPECCION_DEFECTO = 6;

/** Una inspección está pendiente si nunca se hizo o ya pasó su plazo (los «por vencer» todavía no son pendientes). */
export const inspeccionPendiente = (estado: EstadoMantenimiento): boolean => estado === 'VENCIDO' || estado === 'SIN_REGISTRO';

/** Los días de una fecha pasada hasta hoy («hace N días»). */
export const diasDesde = (fecha: string, hoy: string): number => diasEntre(fecha, hoy);
