import { cicloDelMes } from '../shared/ciclo.util';

/**
 * Seguimiento de cobro mes a mes de una orden de Contratación Pública (2026-12-17). Funciones puras, sin base de datos, con
 * pruebas en `cp-cobros.util.spec.ts`.
 *
 * Los pasos de un mes son, en orden: Factura (Contabilidad) → CUR (Contratación Pública) → Pago (sale del cobro que Contabilidad
 * registra sobre la factura). Un mes «detenido» es el que lleva más días de los permitidos esperando el paso siguiente; cada paso
 * le toca a UNA sola área (ver `AREA_DEL_PASO`).
 */

export type Paso = 'SIN_FACTURA' | 'SIN_CUR' | 'SIN_PAGO';
export type EstadoMes = Paso | 'PAGADO' | 'EN_CURSO' | 'FACTURA_SIN_LIGAR';
export type Area = 'CONTABILIDAD' | 'CONTRATACION_PUBLICA';

/**
 * Además de los tres pasos del dinero hay un aviso aparte para Contratación Pública: un CUR «por confirmar» (se sabe que existe pero
 * falta su número o su fecha, p. ej. los que vienen del conteo anterior). No es un paso del mes: un mes puede estar en «Sin pago» y
 * además tener su CUR por confirmar.
 */
export type PasoAviso = Paso | 'CUR_POR_CONFIRMAR';

export const PASOS: Paso[] = ['SIN_FACTURA', 'SIN_CUR', 'SIN_PAGO'];
export const PASOS_AVISO: PasoAviso[] = [...PASOS, 'CUR_POR_CONFIRMAR'];
export const ETIQUETA_PASO: Record<Paso, string> = { SIN_FACTURA: 'Sin factura', SIN_CUR: 'Sin CUR', SIN_PAGO: 'Sin pago' };
/** Quién tiene que mover cada paso (un problema = un área). */
export const AREA_DEL_PASO: Record<Paso, Area> = { SIN_FACTURA: 'CONTABILIDAD', SIN_CUR: 'CONTRATACION_PUBLICA', SIN_PAGO: 'CONTABILIDAD' };
export const ETIQUETA_PASO_AVISO: Record<PasoAviso, string> = { ...ETIQUETA_PASO, CUR_POR_CONFIRMAR: 'CUR por confirmar' };
export const AREA_DEL_PASO_AVISO: Record<PasoAviso, Area> = { ...AREA_DEL_PASO, CUR_POR_CONFIRMAR: 'CONTRATACION_PUBLICA' };

export interface PlazosCobro {
  diasSinFactura: number;
  diasSinCur: number;
  diasSinPago: number;
}
export const PLAZOS_POR_DEFECTO: PlazosCobro = { diasSinFactura: 10, diasSinCur: 15, diasSinPago: 30 };

export const TOLERANCIA = 0.004;
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const MS_DIA = 86_400_000;
const ms = (dia: string) => Date.UTC(+dia.slice(0, 4), +dia.slice(5, 7) - 1, +dia.slice(8, 10));
export const diasEntre = (desde: string, hasta: string) => Math.round((ms(hasta) - ms(desde)) / MS_DIA);

export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const nombreMes = (mes: string) => `${MESES[+mes.slice(5, 7) - 1]} ${mes.slice(0, 4)}`;
export const esMesValido = (mes: unknown): mes is string => typeof mes === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes);
export const sumarMeses = (mes: string, n: number) => new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7) - 1 + n, 1)).toISOString().slice(0, 7);

export interface OrdenCobro {
  /** AAAA-MM-DD (null = fechas de relleno: la orden no se sigue). */
  inicio: string | null;
  fin: string | null;
  diaCorte: number | null;
  valorTotal: number | null;
  duracionMeses: number | null;
}

export interface PeriodoOrden {
  /** AAAA-MM. Con día de corte, el mes en que TERMINA el ciclo (como firma el área). */
  mes: string;
  desde: string;
  hasta: string;
  /** El ciclo ya terminó (su último día es anterior a hoy). */
  cerrado: boolean;
  enCurso: boolean;
  /** Parte del ciclo en que la orden estuvo vigente (1 = ciclo completo; menos si empieza o termina a mitad). */
  fraccion: number;
}

/** Valor mensual (sin IVA) de la orden: monto total ÷ duración en meses. */
export function valorMensualOrden(o: Pick<OrdenCobro, 'inicio' | 'fin' | 'valorTotal' | 'duracionMeses'>): number | null {
  if (o.valorTotal == null) return null;
  let dur = o.duracionMeses && o.duracionMeses > 0 ? o.duracionMeses : null;
  if (!dur && o.inicio && o.fin && o.inicio <= o.fin) dur = Math.max(1, Math.round((diasEntre(o.inicio, o.fin) + 1) / 30.4375));
  return dur ? o.valorTotal / dur : null;
}

/**
 * Los meses de la orden: uno por cada ciclo (mes calendario, o del día de corte al siguiente) que toca su vigencia. Por defecto
 * solo hasta el mes actual (los futuros no se muestran); con `hastaElFin` llega hasta el fin de la orden.
 */
export function periodosDeOrden(o: Pick<OrdenCobro, 'inicio' | 'fin' | 'diaCorte'>, hoy: string, hastaElFin = false): PeriodoOrden[] {
  if (!o.inicio || !o.fin || o.inicio > o.fin) return [];
  const out: PeriodoOrden[] = [];
  const primero = sumarMeses(o.inicio.slice(0, 7), 0);
  const ultimo = sumarMeses(o.fin.slice(0, 7), 1);
  for (let m = primero; m <= ultimo; m = sumarMeses(m, 1)) {
    const c = cicloDelMes(+m.slice(0, 4), +m.slice(5, 7), o.diaCorte);
    if (c.hasta < o.inicio || c.desde > o.fin) continue;
    if (!hastaElFin && c.desde > hoy) continue;
    const dias = diasEntre(c.desde, c.hasta) + 1;
    const a = c.desde > o.inicio ? c.desde : o.inicio;
    const b = c.hasta < o.fin ? c.hasta : o.fin;
    out.push({ mes: m, desde: c.desde, hasta: c.hasta, cerrado: c.hasta < hoy, enCurso: c.desde <= hoy && hoy <= c.hasta, fraccion: dias > 0 ? Math.min(1, (diasEntre(a, b) + 1) / dias) : 1 });
  }
  return out;
}

/** Lo que Contabilidad tiene de las facturas ligadas a una orden y mes (las anuladas no cuentan). */
export interface FacturaMes {
  emitidas: number;
  borradores: number;
  total: number;
  cobrado: number;
  acreditado: number;
  /** Lo que el cliente aún debe sobre las facturas emitidas (total − cobros − notas de crédito). */
  saldo: number;
  primeraEmision: string | null;
  ultimoCobro: string | null;
  numeros: string[];
  ids: number[];
}

export interface CurMes {
  numero: string | null;
  fecha: string | null;
  porConfirmar: boolean;
}

export function estadoDelMes(p: Pick<PeriodoOrden, 'cerrado'>, f: FacturaMes | null, c: CurMes | null): EstadoMes {
  const emitidas = f?.emitidas ?? 0;
  if (emitidas === 0) {
    // Hay CUR pero ninguna factura ligada: casi siempre un mes anterior al seguimiento. No se cobra como «sin factura».
    if (c) return 'FACTURA_SIN_LIGAR';
    return p.cerrado ? 'SIN_FACTURA' : 'EN_CURSO';
  }
  if ((f?.saldo ?? 0) <= TOLERANCIA) return 'PAGADO';
  return c ? 'SIN_PAGO' : 'SIN_CUR';
}

/** Días que lleva el mes en su paso actual (null si no se puede saber, p. ej. un CUR sin fecha). */
export function diasEnPaso(paso: EstadoMes, p: Pick<PeriodoOrden, 'hasta'>, f: FacturaMes | null, c: CurMes | null, hoy: string): number | null {
  let desde: string | null = null;
  if (paso === 'SIN_FACTURA') desde = p.hasta;
  else if (paso === 'SIN_CUR') desde = f?.primeraEmision ?? null;
  else if (paso === 'SIN_PAGO') desde = c?.fecha ?? null;
  return desde ? Math.max(0, diasEntre(desde, hoy)) : null;
}

export const plazoDelPaso = (paso: PasoAviso, plazos: PlazosCobro) => (paso === 'SIN_FACTURA' ? plazos.diasSinFactura : paso === 'SIN_PAGO' ? plazos.diasSinPago : plazos.diasSinCur);

export const esPaso = (e: EstadoMes): e is Paso => e === 'SIN_FACTURA' || e === 'SIN_CUR' || e === 'SIN_PAGO';

/** Un mes está detenido cuando lleva más días en su paso que el plazo permitido. */
export function estaDetenido(paso: EstadoMes, dias: number | null, plazos: PlazosCobro): boolean {
  return esPaso(paso) && dias != null && dias > plazoDelPaso(paso, plazos);
}

/** Meses de la orden a los que se convierte el antiguo «CUR registrados = N»: los primeros N. */
export function mesesDeCurAntiguo(periodos: Pick<PeriodoOrden, 'mes'>[], n: number): string[] {
  if (!Number.isInteger(n) || n <= 0) return [];
  return periodos.slice(0, n).map((p) => p.mes);
}

/** Cómo se llama cada paso en la explicación de la pantalla (un solo lugar para los textos). */
export function explicarPaso(paso: PasoAviso, plazos: PlazosCobro): string {
  switch (paso) {
    case 'SIN_FACTURA':
      return `El mes ya terminó y Contabilidad no ha emitido su factura. Se avisa a Contabilidad a los ${plazos.diasSinFactura} días de terminado el mes.`;
    case 'SIN_CUR':
      return `La factura está emitida y falta el CUR (lo registra Contratación Pública). Se avisa a Contratación Pública a los ${plazos.diasSinCur} días de la factura.`;
    case 'SIN_PAGO':
      return `El CUR está emitido y la factura aún tiene saldo (el cobro lo registra Contabilidad). Se avisa a Contabilidad a los ${plazos.diasSinPago} días del CUR.`;
    case 'CUR_POR_CONFIRMAR':
      return `Se sabe que el CUR existe pero falta su número o su fecha (Contratación Pública los completa en la pestaña Cobros de la orden). Se avisa a Contratación Pública a los ${plazos.diasSinCur} días de terminado el mes.`;
  }
}

export interface ItemAviso {
  paso: PasoAviso;
  entidad: string;
  numero: string;
  mes: string;
}

/** Texto corto de un aviso con varios meses (la campana corta el mensaje: se listan los primeros). */
export function mensajeAviso(paso: PasoAviso, items: ItemAviso[]): { titulo: string; mensaje: string } {
  const n = items.length;
  const titulo =
    paso === 'SIN_FACTURA'
      ? n === 1 ? 'Un mes de una orden pública sin factura' : `${n} meses de órdenes públicas sin factura`
      : paso === 'SIN_CUR'
        ? n === 1 ? 'Una factura de orden pública sin CUR' : `${n} facturas de órdenes públicas sin CUR`
        : paso === 'CUR_POR_CONFIRMAR'
          ? n === 1 ? 'Un CUR por confirmar' : `${n} CUR por confirmar`
          : n === 1 ? 'Un CUR sin pago' : `${n} CUR sin pago`;
  const lista = items.slice(0, 3).map((i) => `${i.entidad} · ${nombreMes(i.mes)}`).join('; ');
  const resto = n > 3 ? ` y ${n - 3} más` : '';
  const queHacer =
    paso === 'SIN_FACTURA' ? 'Emite la factura y lígala a la orden.' : paso === 'SIN_CUR' ? 'Registra el CUR de cada mes en la pestaña Cobros de la orden.' : paso === 'CUR_POR_CONFIRMAR' ? 'Completa el número y la fecha del CUR en la pestaña Cobros de la orden.' : 'Revisa el cobro con la entidad.';
  return { titulo, mensaje: `${lista}${resto}. ${queHacer}`.slice(0, 600) };
}
