import { etiquetaRegion, REGIONES } from './cp-region.util';

/**
 * Cuentas del informe mensual de Contratación Pública para Gerencia / Economista (2026-12-15).
 * Puro (sin base de datos): el servidor le pasa los contratos y esto calcula mes a mes. Mismas reglas que
 * el informe que armaba el área a mano en Excel:
 *  - valor mensual de una orden = monto total sin IVA ÷ duración en meses;
 *  - un mes cuenta una orden si se solapa con su vigencia; «mensual» = valor mensual completo, «prorrateado» =
 *    valor mensual × días activos del mes ÷ días del mes (cuando la orden empieza o termina a mitad de mes);
 *  - CUR atrasados = meses ya cumplidos de la orden − CUR devengados.
 * Las órdenes «por completar» (sin fechas reales) y las dadas de baja no cuentan en ningún mes.
 */

export interface ContratoEco {
  id: number;
  entidadId: number;
  entidad: string;
  tipoEntidad: string; // PUBLICA | PRIVADA
  numero: string;
  objeto: string | null;
  inicio: string | null; // AAAA-MM-DD; null = fechas de relleno
  fin: string | null;
  valorTotal: number | null;
  region: string | null;
  provincia: string | null;
  lugar: string | null;
  puestos: number;
  horas: number | null; // 8 | 10 | 12 | 24
  armamento: string | null; // LETAL | FOGUEO | TRAUMATICO | SIN_ARMA | MOVIL
  /** Ciudad del servicio (de «lugar del servicio»); null si solo trae la provincia o no hay dato: sale como «Sin ciudad». */
  ciudad?: string | null;
  /**
   * Tipos de arma de la orden (para el filtro «Tipo de arma», 2026-12-17): lo que dicen los «Datos de la orden» (armas letal, móvil,
   * fogueo, traumática, sin arma) más las armas del inventario asignadas a sus puestos (categoría y clase: revólver, pistola,
   * escopeta). Si no hay nada de eso, el armamento que dice la descripción de la orden. Vacío = sin dato.
   */
  tiposArma?: string[];
  duracionMeses: number | null;
  curDevengado: number | null;
  observacion: string | null;
  supervisor: string | null;
  baja: boolean;
  // Armas de la orden: salen del inventario de Operaciones (asignadas a sus puestos); null = ninguna asignada. Las columnas del Excel ya no se usan.
  armasPorTipo?: { letal: number | null; movil: number | null; fogueo: number | null; traumatica: number | null; sinArma: number | null; decomiso: number | null } | null;
  facturaMensualArea?: number | null;
  variacionEmisionCur?: number | null;
  variacionDesembolso?: number | null;
  estadoArea?: string | null;
  /** Estado del contrato en la plataforma (ACTIVO, FINALIZADO...). Un relleno que ya no está ACTIVO no cuenta como «por completar». */
  estadoContrato?: string;
  /** Sector de la entidad (salud, educación...), para la pestaña Entidades. */
  sector?: string | null;
}

export interface FiltroEco {
  tipo?: string; // PUBLICA | PRIVADA
  region?: string;
  horas?: string; // '24' | '12' | '10' | '8' | 'OTRO'
  /** LETAL | MOVIL | FOGUEO | TRAUMATICO | SIN_ARMA | REVOLVER | PISTOLA | ESCOPETA | SIN_DATO (OTRO = SIN_DATO, clave vieja). */
  armamento?: string;
}

/** Claves y etiquetas del filtro «Tipo de arma» (el mismo orden en la pantalla). */
export const TIPOS_ARMA: [string, string][] = [
  ['LETAL', 'Arma letal'], ['MOVIL', 'Arma móvil'], ['FOGUEO', 'Arma de fogueo'], ['TRAUMATICO', 'Arma traumática'], ['SIN_ARMA', 'Sin arma'],
  ['REVOLVER', 'Revólver'], ['PISTOLA', 'Pistola'], ['ESCOPETA', 'Escopeta'],
];
const CATEGORIAS_ARMA = ['LETAL', 'MOVIL', 'FOGUEO', 'TRAUMATICO', 'SIN_ARMA'];

/**
 * Une las fuentes de «tipo de arma» de una orden. `columnas` = armas por tipo de los Datos de la orden; `inventario` = categoría/clase
 * de las armas asignadas a sus puestos (ya normalizadas a las claves de TIPOS_ARMA); `descripcion` = armamento de la descripción.
 */
export function tiposArmaDe(
  columnas: { letal?: number | null; movil?: number | null; fogueo?: number | null; traumatica?: number | null; sinArma?: number | null } | null | undefined,
  inventario: Iterable<string> | null | undefined,
  descripcion: string | null | undefined,
): string[] {
  const s = new Set<string>();
  const c = columnas ?? {};
  if ((c.letal ?? 0) > 0) s.add('LETAL');
  if ((c.movil ?? 0) > 0) s.add('MOVIL');
  if ((c.fogueo ?? 0) > 0) s.add('FOGUEO');
  if ((c.traumatica ?? 0) > 0) s.add('TRAUMATICO');
  if ((c.sinArma ?? 0) > 0) s.add('SIN_ARMA');
  for (const k of inventario ?? []) s.add(k);
  // Sin ninguna categoría por datos ni por inventario: lo que dice la descripción de la orden (nunca se inventa).
  if (!CATEGORIAS_ARMA.some((k) => s.has(k)) && descripcion && CATEGORIAS_ARMA.includes(descripcion)) s.add(descripcion);
  return TIPOS_ARMA.map(([k]) => k).filter((k) => s.has(k));
}

const MS_DIA = 86_400_000;
const t = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export const diasEntre = (a: string, b: string) => Math.round((t(b) - t(a)) / MS_DIA) + 1; // inclusivo
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export const mesDe = (dia: string) => dia.slice(0, 7);
export const diasDelMes = (mes: string) => new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).getUTCDate();
export const primerDia = (mes: string) => `${mes}-01`;
export const ultimoDia = (mes: string) => `${mes}-${String(diasDelMes(mes)).padStart(2, '0')}`;
export function sumarMeses(mes: string, n: number): string {
  const d = new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7) - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
export const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const nombreMes = (mes: string) => `${MESES[+mes.slice(5, 7) - 1]} ${mes.slice(0, 4)}`;
export const mesCorto = (mes: string) => `${MESES[+mes.slice(5, 7) - 1].slice(0, 3)} ${mes.slice(2, 4)}`;

/** Suma n meses a un día (AAAA-MM-DD) sin pasarse del fin de mes. */
function sumarMesesDia(dia: string, n: number): string {
  const y = +dia.slice(0, 4), m = +dia.slice(5, 7) - 1, d = +dia.slice(8, 10);
  const objetivo = new Date(Date.UTC(y, m + n, 1));
  const tope = new Date(Date.UTC(objetivo.getUTCFullYear(), objetivo.getUTCMonth() + 1, 0)).getUTCDate();
  return iso(Date.UTC(objetivo.getUTCFullYear(), objetivo.getUTCMonth(), Math.min(d, tope)));
}

export const tieneFechas = (c: ContratoEco) => !!c.inicio && !!c.fin && c.inicio <= c.fin;

/**
 * «Por completar» = contrato cargado como relleno (sin fechas reales) que sigue ACTIVO y no está dado de baja. Misma regla que el
 * tablero de siempre (cp-dashboard.util.ts → cajaDeContrato), para que el número sea uno solo en todo el Dashboard (2026-12-15 v3).
 */
export const esPorCompletarEco = (c: ContratoEco) => !c.baja && !tieneFechas(c) && (c.estadoContrato == null || c.estadoContrato === 'ACTIVO');

/** Duración en meses: la anotada o, si falta, la que dan las fechas (mínimo 1). */
export function duracionDe(c: ContratoEco): number | null {
  if (c.duracionMeses && c.duracionMeses > 0) return c.duracionMeses;
  if (!tieneFechas(c)) return null;
  return Math.max(1, Math.round(diasEntre(c.inicio!, c.fin!) / 30.4375));
}

/** Valor mensual (sin IVA) de la orden; null si falta el monto. */
export function valorMensual(c: ContratoEco): number | null {
  const d = duracionDe(c);
  if (c.valorTotal == null || !d) return null;
  return c.valorTotal / d;
}

export function pasaFiltro(c: ContratoEco, f: FiltroEco): boolean {
  if (f.tipo && c.tipoEntidad !== f.tipo) return false;
  if (f.region && (c.region ?? 'SIN_REGION') !== f.region) return false;
  if (f.horas) {
    const h = c.horas && [8, 10, 12, 24].includes(c.horas) ? String(c.horas) : 'OTRO';
    if (h !== f.horas) return false;
  }
  if (f.armamento) {
    const t = c.tiposArma ?? [];
    if (f.armamento === 'SIN_DATO' || f.armamento === 'OTRO') {
      if (t.length > 0) return false;
    } else if (!t.includes(f.armamento)) return false;
  }
  return true;
}

export interface Solape { dias: number; diasMes: number; completo: boolean }
/** Días de la orden dentro del mes; null si no cuenta en ese mes. */
export function solapeMes(c: ContratoEco, mes: string): Solape | null {
  if (c.baja || !tieneFechas(c)) return null;
  const a = primerDia(mes), b = ultimoDia(mes);
  const ini = c.inicio! > a ? c.inicio! : a;
  const fin = c.fin! < b ? c.fin! : b;
  if (ini > fin) return null;
  const dias = diasEntre(ini, fin);
  const diasMes = diasDelMes(mes);
  return { dias, diasMes, completo: dias === diasMes };
}

export interface FilaActiva {
  id: number; entidadId: number; entidad: string; numero: string; region: string | null; lugar: string | null;
  horas: number | null; armamento: string | null; puestos: number; inicio: string; fin: string;
  dias: number; diasMes: number; parcial: boolean; mensual: number; prorrateado: number; pct: number;
  estado: string; sinMonto: boolean; terminaEnMes: boolean; iniciaEnMes: boolean;
  provincia: string | null; tipoEntidad: string;
}

export interface ResumenRegion { region: string; etiqueta: string; contratos: number; entidades: number; puestos: number; mensual: number; prorrateado: number; pct: number; ids: number[] }
export interface ResumenHoras { horas: string; etiqueta: string; contratos: number; puestos: number; mensual: number; prorrateado: number }

export interface ResumenMes {
  mes: string;
  etiqueta: string;
  contratos: number;
  entidades: number;
  puestos: number;
  mensual: number;
  prorrateado: number;
  nuevos: number;
  finalizan: number;
  sinMonto: number;
  porRegion: ResumenRegion[];
  porHoras: ResumenHoras[];
  regionLider: { region: string; etiqueta: string; prorrateado: number; pct: number } | null;
  activos: FilaActiva[];
}

const HORAS_ETIQUETA: Record<string, string> = { '24': '24 horas', '12': '12 horas', '10': '10 horas', '8': '8 horas', OTRO: 'Otro' };
const HORAS_ORDEN = ['24', '12', '10', '8', 'OTRO'];
export const claveHoras = (h: number | null) => (h && [8, 10, 12, 24].includes(h) ? String(h) : 'OTRO');

export function estadoDeOrden(c: ContratoEco, corte: string): 'BAJA' | 'POR_COMPLETAR' | 'PROXIMO_A_INICIAR' | 'VIGENTE' | 'FINALIZADO' {
  if (c.baja) return 'BAJA';
  if (!tieneFechas(c)) return esPorCompletarEco(c) ? 'POR_COMPLETAR' : 'FINALIZADO';
  if (c.fin! < corte) return 'FINALIZADO';
  if (c.inicio! > corte) return 'PROXIMO_A_INICIAR';
  return 'VIGENTE';
}

export function resumenMes(contratos: ContratoEco[], mes: string, f: FiltroEco = {}, corte?: string): ResumenMes {
  const cut = corte ?? ultimoDia(mes);
  const filas: FilaActiva[] = [];
  for (const c of contratos) {
    if (!pasaFiltro(c, f)) continue;
    const s = solapeMes(c, mes);
    if (!s) continue;
    const m = valorMensual(c);
    const mensual = m ?? 0;
    filas.push({
      id: c.id, entidadId: c.entidadId, entidad: c.entidad, numero: c.numero, region: c.region, lugar: c.lugar,
      horas: c.horas, armamento: c.armamento, puestos: c.puestos, inicio: c.inicio!, fin: c.fin!,
      dias: s.dias, diasMes: s.diasMes, parcial: !s.completo, mensual: r2(mensual), prorrateado: r2((mensual * s.dias) / s.diasMes),
      pct: 0, estado: estadoDeOrden(c, cut), sinMonto: m == null,
      terminaEnMes: c.fin! <= ultimoDia(mes), iniciaEnMes: c.inicio! >= primerDia(mes),
      provincia: c.provincia, tipoEntidad: c.tipoEntidad,
    });
  }
  const mensual = r2(filas.reduce((a, x) => a + x.mensual, 0));
  const prorrateado = r2(filas.reduce((a, x) => a + x.prorrateado, 0));
  for (const x of filas) x.pct = prorrateado > 0 ? Math.round((x.prorrateado / prorrateado) * 1000) / 10 : 0;

  const regs = [...REGIONES.map((r) => r.clave as string), 'SIN_REGION'];
  const porRegion: ResumenRegion[] = regs.map((r) => {
    const g = filas.filter((x) => (x.region ?? 'SIN_REGION') === r);
    const pr = r2(g.reduce((a, x) => a + x.prorrateado, 0));
    return {
      region: r, etiqueta: etiquetaRegion(r), contratos: g.length, entidades: new Set(g.map((x) => x.entidadId)).size, puestos: g.reduce((a, x) => a + x.puestos, 0),
      mensual: r2(g.reduce((a, x) => a + x.mensual, 0)), prorrateado: pr, pct: prorrateado > 0 ? Math.round((pr / prorrateado) * 1000) / 10 : 0,
      ids: g.map((x) => x.id),
    };
  }).filter((r) => r.contratos > 0 || ['COSTA', 'SIERRA', 'AMAZONIA'].includes(r.region));
  const porHoras: ResumenHoras[] = HORAS_ORDEN.map((h) => {
    const g = filas.filter((x) => claveHoras(x.horas) === h);
    return {
      horas: h, etiqueta: HORAS_ETIQUETA[h], contratos: g.length, puestos: g.reduce((a, x) => a + x.puestos, 0),
      mensual: r2(g.reduce((a, x) => a + x.mensual, 0)), prorrateado: r2(g.reduce((a, x) => a + x.prorrateado, 0)),
    };
  });
  const lider = [...porRegion].sort((a, b) => b.prorrateado - a.prorrateado)[0];
  return {
    mes, etiqueta: nombreMes(mes), contratos: filas.length, entidades: new Set(filas.map((x) => x.entidadId)).size,
    puestos: filas.reduce((a, x) => a + x.puestos, 0), mensual, prorrateado,
    nuevos: filas.filter((x) => x.iniciaEnMes).length, finalizan: filas.filter((x) => x.terminaEnMes).length,
    sinMonto: filas.filter((x) => x.sinMonto).length, porRegion, porHoras,
    regionLider: lider && lider.prorrateado > 0 ? { region: lider.region, etiqueta: lider.etiqueta, prorrateado: lider.prorrateado, pct: lider.pct } : null,
    activos: filas.sort((a, b) => b.prorrateado - a.prorrateado),
  };
}

/** Los n meses que terminan en `hasta`, del más viejo al más nuevo. */
export const mesesHasta = (hasta: string, n: number) => Array.from({ length: n }, (_, i) => sumarMeses(hasta, i - (n - 1)));

export interface PuntoSerie {
  mes: string; etiqueta: string; contratos: number; entidades: number; puestos: number; puestos24: number;
  mensual: number; prorrateado: number; nuevos: number; finalizan: number;
  porRegion: Record<string, { contratos: number; puestos: number; prorrateado: number }>;
  porHoras: Record<string, { contratos: number; puestos: number; prorrateado: number }>;
}

export function puntoDeResumen(r: ResumenMes): PuntoSerie {
  const reg: PuntoSerie['porRegion'] = {};
  for (const x of r.porRegion) reg[x.region] = { contratos: x.contratos, puestos: x.puestos, prorrateado: x.prorrateado };
  const hor: PuntoSerie['porHoras'] = {};
  for (const x of r.porHoras) hor[x.horas] = { contratos: x.contratos, puestos: x.puestos, prorrateado: x.prorrateado };
  return {
    mes: r.mes, etiqueta: mesCorto(r.mes), contratos: r.contratos, entidades: r.entidades, puestos: r.puestos,
    puestos24: hor['24']?.puestos ?? 0, mensual: r.mensual, prorrateado: r.prorrateado, nuevos: r.nuevos, finalizan: r.finalizan,
    porRegion: reg, porHoras: hor,
  };
}

export const serieMensual = (contratos: ContratoEco[], meses: string[], f: FiltroEco = {}): PuntoSerie[] =>
  meses.map((m) => puntoDeResumen(resumenMes(contratos, m, f)));

export interface Vigencia {
  corte: string;
  vigentes: { ordenes: number; puestos: number; mensual: number; ids: number[] };
  porIniciar: { ordenes: number; puestos: number; mensual: number; ids: number[] };
  vencenEnMes: { ordenes: number; mensual: number; ids: number[] };
  vencenEn30: { ordenes: number; mensual: number; ids: number[] };
  finalizadas: number;
}

/** Foto de la cartera a una fecha: órdenes vigentes ese día, por iniciar y las que vencen en el mes. */
export function vigenciaAl(contratos: ContratoEco[], corte: string, f: FiltroEco = {}): Vigencia {
  const base = contratos.filter((c) => pasaFiltro(c, f) && !c.baja && tieneFechas(c));
  const sum = (a: ContratoEco[]) => ({ ordenes: a.length, puestos: a.reduce((s, c) => s + c.puestos, 0), mensual: r2(a.reduce((s, c) => s + (valorMensual(c) ?? 0), 0)), ids: a.map((c) => c.id) });
  const vig = base.filter((c) => c.inicio! <= corte && c.fin! >= corte);
  const por = base.filter((c) => c.inicio! > corte);
  const mesFin = ultimoDia(mesDe(corte));
  const enMes = vig.filter((c) => c.fin! <= mesFin);
  const en30 = vig.filter((c) => c.fin! <= iso(t(corte) + 30 * MS_DIA));
  return {
    corte, vigentes: sum(vig), porIniciar: sum(por),
    vencenEnMes: { ordenes: enMes.length, mensual: sum(enMes).mensual, ids: enMes.map((c) => c.id) },
    vencenEn30: { ordenes: en30.length, mensual: sum(en30).mensual, ids: en30.map((c) => c.id) },
    finalizadas: base.filter((c) => c.fin! < corte).length,
  };
}

export interface FilaProyeccion {
  id: number; entidad: string; numero: string; region: string | null; lugar: string | null; estado: string; puestos: number;
  inicio: string; fin: string; dias: number; diasMes: number; mensual: number; prorrateado: number; ajuste: number; parcial: boolean;
}
export interface Proyeccion {
  mes: string; etiqueta: string; ordenes: number; puestos: number; completas: number; parciales: number;
  mensual: number; prorrateado: number; ajuste: number; filas: FilaProyeccion[];
}

/** Lo que se facturaría en un mes futuro con las órdenes que ya existen (vigentes y por iniciar). */
export function proyeccionMes(contratos: ContratoEco[], mes: string, corte: string, f: FiltroEco = {}): Proyeccion {
  const r = resumenMes(contratos, mes, f, corte);
  const filas: FilaProyeccion[] = r.activos.map((x) => ({
    id: x.id, entidad: x.entidad, numero: x.numero, region: x.region, lugar: x.lugar, estado: x.estado, puestos: x.puestos,
    inicio: x.inicio, fin: x.fin, dias: x.dias, diasMes: x.diasMes, mensual: x.mensual, prorrateado: x.prorrateado,
    ajuste: r2(x.prorrateado - x.mensual), parcial: x.parcial,
  }));
  return {
    mes, etiqueta: nombreMes(mes), ordenes: filas.length, puestos: r.puestos, completas: filas.filter((x) => !x.parcial).length,
    parciales: filas.filter((x) => x.parcial).length, mensual: r.mensual, prorrateado: r.prorrateado, ajuste: r2(r.prorrateado - r.mensual), filas,
  };
}

export interface CurAtrasado {
  id: number; entidad: string; numero: string; estado: string; region: string | null; puestos: number; mensual: number;
  mesesCumplidos: number; curDevengado: number; atrasados: number; valor: number; observacion: string | null;
  /** Para explicar la cifra en pantalla (2026-12-16): se cuentan los meses desde `inicio` hasta `hasta` (el fin de la orden o el corte,
   *  lo que llegue antes); `motivo` dice por qué la orden aparece. */
  inicio: string; fin: string; hasta: string; duracion: number | null; motivo: 'FINALIZADA' | 'PENDIENTE_ANOTADO' | 'DOS_O_MAS';
}

/** Meses completos de la orden ya cumplidos a la fecha de corte (no pasa de su duración). */
export function mesesCumplidos(c: ContratoEco, corte: string): number {
  if (!tieneFechas(c)) return 0;
  const tope = c.fin! < corte ? c.fin! : corte;
  const dur = duracionDe(c) ?? 0;
  let n = 0;
  while (n < dur) {
    const finCiclo = iso(t(sumarMesesDia(c.inicio!, n + 1)) - MS_DIA);
    if (finCiclo <= tope) n++;
    else break;
  }
  // La orden ya terminó: cuenta toda su duración.
  if (c.fin! <= corte) n = dur;
  return n;
}

/**
 * Órdenes a las que les faltan CUR por emitir: meses cumplidos − CUR devengados. El CUR de un mes se emite al mes siguiente, así que
 * un solo mes de diferencia en una orden vigente es lo normal y NO cuenta, salvo que la observación del área diga «pendiente».
 * Una orden ya finalizada con CUR por emitir sí cuenta siempre.
 */
export function curAtrasados(contratos: ContratoEco[], corte: string, f: FiltroEco = {}): CurAtrasado[] {
  const out: CurAtrasado[] = [];
  for (const c of contratos) {
    if (!pasaFiltro(c, f) || c.baja || !tieneFechas(c) || c.curDevengado == null) continue;
    const cumplidos = mesesCumplidos(c, corte);
    const atrasados = cumplidos - c.curDevengado;
    if (atrasados <= 0) continue;
    const estado = estadoDeOrden(c, corte);
    // El área anotó que el CUR está al día: manda su observación (caso «Archivo Histórico», revisión 2026-12-15).
    if (/al\s+d[ií]a/i.test(c.observacion ?? '')) continue;
    const pendienteAnotado = /pendiente|sin cur/i.test(c.observacion ?? '');
    if (atrasados < 2 && estado !== 'FINALIZADO' && !pendienteAnotado) continue;
    const mensual = valorMensual(c) ?? 0;
    out.push({
      id: c.id, entidad: c.entidad, numero: c.numero, estado, region: c.region, puestos: c.puestos,
      mensual: r2(mensual), mesesCumplidos: cumplidos, curDevengado: c.curDevengado, atrasados, valor: r2(atrasados * mensual), observacion: c.observacion,
      inicio: c.inicio!, fin: c.fin!, hasta: c.fin! < corte ? c.fin! : corte, duracion: duracionDe(c),
      motivo: estado === 'FINALIZADO' ? 'FINALIZADA' : atrasados >= 2 ? 'DOS_O_MAS' : 'PENDIENTE_ANOTADO',
    });
  }
  return out.sort((a, b) => b.valor - a.valor);
}

export interface FilaMatriz { entidad: string; region: string | null; celdas: Record<string, { monto: number; puestos: number; parcial: boolean } | null>; total: number }

/** Matriz entidad × mes (enero a diciembre del año): el valor prorrateado de cada entidad en cada mes. */
export function matrizAnual(contratos: ContratoEco[], anio: number, f: FiltroEco = {}, mesExtra?: string): { meses: string[]; filas: FilaMatriz[] } {
  const delAnio = Array.from({ length: 12 }, (_, i) => `${anio}-${String(i + 1).padStart(2, '0')}`);
  // `mesExtra`: el mes que viene cuando cae fuera del año (diciembre → enero). Se ve, pero no suma al total del año.
  const meses = mesExtra && !delAnio.includes(mesExtra) && mesExtra > delAnio[11] ? [...delAnio, mesExtra] : delAnio;
  const porEntidad = new Map<string, FilaMatriz>();
  const porRegion = new Map<string, Map<string, number>>(); // la región de la fila es donde la entidad factura más
  for (const m of meses) {
    for (const a of resumenMes(contratos, m, f).activos) {
      const clave = a.entidad;
      const fila = porEntidad.get(clave) ?? { entidad: a.entidad, region: a.region, celdas: {}, total: 0 };
      const cel = fila.celdas[m] ?? { monto: 0, puestos: 0, parcial: false };
      cel.monto = r2(cel.monto + a.prorrateado);
      cel.puestos += a.puestos;
      cel.parcial = cel.parcial || a.parcial;
      fila.celdas[m] = cel;
      porEntidad.set(clave, fila);
      if (!delAnio.includes(m)) continue;
      fila.total = r2(fila.total + a.prorrateado);
      const rr = porRegion.get(clave) ?? new Map<string, number>();
      rr.set(a.region ?? 'SIN_REGION', (rr.get(a.region ?? 'SIN_REGION') ?? 0) + a.prorrateado);
      porRegion.set(clave, rr);
    }
  }
  for (const [clave, fila] of porEntidad) {
    const top = [...(porRegion.get(clave) ?? new Map()).entries()].sort((a, b) => b[1] - a[1])[0];
    if (top) fila.region = top[0] === 'SIN_REGION' ? null : top[0];
  }
  return { meses, filas: [...porEntidad.values()].sort((a, b) => b.total - a.total) };
}

// ---------------------------------------------------------------- v3 (2026-12-15): una sola definición por medida

/**
 * Puestos y órdenes VIGENTES a la fecha de corte, por región, por horas del servicio y por provincia. Es la única cuenta de
 * «puestos» del Dashboard (Resumen, Puestos y regiones, PDF): órdenes con inicio ≤ corte ≤ fin, sin relleno ni bajas, con los
 * puestos contratados de la orden. El $ de cada región es el del mes (prorrateado por días), que puede incluir órdenes que
 * empiezan o terminan dentro del mes y no están vigentes justo el día de corte: `fueraDelCorte` dice cuántas son.
 */
export function servicioAl(contratos: ContratoEco[], mes: string, corte: string, f: FiltroEco = {}) {
  const vig = contratos.filter((c) => pasaFiltro(c, f) && estadoDeOrden(c, corte) === 'VIGENTE');
  const r = resumenMes(contratos, mes, f, corte);
  const regs = [...REGIONES.map((x) => x.clave as string), 'SIN_REGION'];
  const porRegion = regs.map((reg) => {
    const g = vig.filter((c) => (c.region ?? 'SIN_REGION') === reg);
    const delMes = r.porRegion.find((x) => x.region === reg);
    return {
      region: reg, etiqueta: etiquetaRegion(reg), ordenes: g.length, puestos: g.reduce((s, c) => s + c.puestos, 0),
      mensual: r2(g.reduce((s, c) => s + (valorMensual(c) ?? 0), 0)), prorrateado: delMes?.prorrateado ?? 0, pct: delMes?.pct ?? 0,
      ids: g.map((c) => c.id),
    };
  }).filter((x) => x.ordenes > 0 || x.prorrateado > 0);
  const porHoras = HORAS_ORDEN.map((h) => {
    const g = vig.filter((c) => claveHoras(c.horas) === h);
    return { horas: h, etiqueta: HORAS_ETIQUETA[h], ordenes: g.length, puestos: g.reduce((s, c) => s + c.puestos, 0), mensual: r2(g.reduce((s, c) => s + (valorMensual(c) ?? 0), 0)), ids: g.map((c) => c.id) };
  }).filter((x) => x.ordenes > 0);
  const prov = new Map<string, { provincia: string; ordenes: number; puestos: number; ids: number[] }>();
  for (const c of vig) {
    const k = c.provincia ?? 'Sin provincia';
    const p = prov.get(k) ?? { provincia: k, ordenes: 0, puestos: 0, ids: [] as number[] };
    p.ordenes++;
    p.puestos += c.puestos;
    p.ids.push(c.id);
    prov.set(k, p);
  }
  // Provincia → ciudades (órdenes vigentes al corte). Sin ciudad = la orden no trae una ciudad del servicio (nada inventado).
  const provCiu = new Map<string, { provincia: string; ordenes: number; puestos: number; mensual: number; ids: number[]; ciudades: Map<string, { ciudad: string; ordenes: number; puestos: number; mensual: number; ids: number[] }> }>();
  for (const c of vig) {
    const kp = c.provincia ?? 'Sin provincia';
    const kc = c.ciudad ?? 'Sin ciudad';
    const vm = valorMensual(c) ?? 0;
    const p = provCiu.get(kp) ?? { provincia: kp, ordenes: 0, puestos: 0, mensual: 0, ids: [] as number[], ciudades: new Map() };
    const ci = p.ciudades.get(kc) ?? { ciudad: kc, ordenes: 0, puestos: 0, mensual: 0, ids: [] as number[] };
    for (const x of [p, ci]) { x.ordenes++; x.puestos += c.puestos; x.mensual += vm; x.ids.push(c.id); }
    p.ciudades.set(kc, ci);
    provCiu.set(kp, p);
  }
  const ultimo = (a: string, vacio: string) => (a === vacio ? 1 : 0);
  const porProvinciaCiudad = [...provCiu.values()]
    .map((p) => ({
      provincia: p.provincia, ordenes: p.ordenes, puestos: p.puestos, mensual: r2(p.mensual), ids: p.ids,
      ciudades: [...p.ciudades.values()].map((x) => ({ ...x, mensual: r2(x.mensual) }))
        .sort((a, b) => ultimo(a.ciudad, 'Sin ciudad') - ultimo(b.ciudad, 'Sin ciudad') || b.puestos - a.puestos || a.ciudad.localeCompare(b.ciudad, 'es')),
    }))
    .sort((a, b) => ultimo(a.provincia, 'Sin provincia') - ultimo(b.provincia, 'Sin provincia') || b.puestos - a.puestos || a.provincia.localeCompare(b.provincia, 'es'));
  const porProvincia = [...prov.values()].sort((a, b) => (a.provincia === 'Sin provincia' ? 1 : 0) - (b.provincia === 'Sin provincia' ? 1 : 0) || b.puestos - a.puestos);
  // Solo lo que sale del inventario de Operaciones (armas asignadas a los puestos de la orden); «sin arma» y «decomiso» ya no se llevan a mano.
  const tipos: [string, string][] = [['letal', 'Arma letal'], ['movil', 'Arma móvil'], ['fogueo', 'Arma de fogueo'], ['traumatica', 'Arma traumática']];
  const armas = tipos.map(([k, etiqueta]) => {
    const con = vig.filter((c) => ((c.armasPorTipo as any)?.[k] ?? 0) > 0);
    return { clave: k, etiqueta, total: con.reduce((s, c) => s + ((c.armasPorTipo as any)[k] as number), 0), ordenes: con.length };
  }).filter((x) => x.total > 0);
  return {
    corte,
    ordenes: vig.length,
    puestos: vig.reduce((s, c) => s + c.puestos, 0),
    mensual: r2(vig.reduce((s, c) => s + (valorMensual(c) ?? 0), 0)),
    prorrateadoMes: r.prorrateado,
    fueraDelCorte: r.activos.filter((a) => a.estado !== 'VIGENTE').length,
    porRegion, porHoras, porProvincia, porProvinciaCiudad, armas,
  };
}

/** Órdenes que terminan en cada uno de los próximos `n` meses (desde el mes del corte), con el valor mensual que se deja de facturar. */
export function vencimientosPorMes(contratos: ContratoEco[], corte: string, n = 6, f: FiltroEco = {}) {
  const abiertas = contratos.filter((c) => pasaFiltro(c, f) && ['VIGENTE', 'PROXIMO_A_INICIAR'].includes(estadoDeOrden(c, corte)));
  const meses = Array.from({ length: n }, (_, i) => sumarMeses(mesDe(corte), i));
  // Por mes, COMPLETO (2026-12-28, Leidy): el mes del corte cuenta también las que ya vencieron desde el día 1, igual que «Órdenes mes a
  // mes» y el filtro «Este mes» de Contratos. «En 90 días» y su lista siguen mirando desde el corte.
  const delPrimerDia = contratos.filter((c) => pasaFiltro(c, f) && ['VIGENTE', 'PROXIMO_A_INICIAR'].includes(estadoDeOrden(c, primerDia(mesDe(corte)))));
  const porMes = meses.map((m) => {
    const g = delPrimerDia.filter((c) => mesDe(c.fin!) === m);
    return { mes: m, etiqueta: mesCorto(m), ordenes: g.length, puestos: g.reduce((s, c) => s + c.puestos, 0), mensual: r2(g.reduce((s, c) => s + (valorMensual(c) ?? 0), 0)), ids: g.map((c) => c.id) };
  });
  const tope = iso(t(corte) + 90 * MS_DIA);
  const vig = abiertas.filter((c) => estadoDeOrden(c, corte) === 'VIGENTE');
  const en90 = vig.filter((c) => c.fin! <= tope);
  const lista = en90
    .map((c) => ({ id: c.id, entidad: c.entidad, numero: c.numero, fin: c.fin!, dias: diasEntre(corte, c.fin!) - 1, puestos: c.puestos, mensual: r2(valorMensual(c) ?? 0) }))
    .sort((a, b) => a.fin.localeCompare(b.fin));
  return {
    meses: porMes,
    despues: abiertas.filter((c) => mesDe(c.fin!) > meses[meses.length - 1]).length,
    en90: { ordenes: en90.length, de: vig.length, mensual: r2(en90.reduce((s, c) => s + (valorMensual(c) ?? 0), 0)), ids: en90.map((c) => c.id) },
    lista,
  };
}

/** Entidades del mes ordenadas por $ del mes (prorrateado), con su porcentaje. */
export function entidadesDelMes(r: ResumenMes) {
  const m = new Map<number, { entidadId: number; entidad: string; ordenes: number; prorrateado: number }>();
  for (const a of r.activos) {
    const e = m.get(a.entidadId) ?? { entidadId: a.entidadId, entidad: a.entidad, ordenes: 0, prorrateado: 0 };
    e.ordenes++;
    e.prorrateado = r2(e.prorrateado + a.prorrateado);
    m.set(a.entidadId, e);
  }
  return [...m.values()].sort((a, b) => b.prorrateado - a.prorrateado).map((e) => ({ ...e, pct: r.prorrateado > 0 ? Math.round((e.prorrateado / r.prorrateado) * 1000) / 10 : 0 }));
}

/**
 * Concentración de clientes en el año: $ por entidad sumando SOLO meses cerrados (el mes en curso es una estimación y no se suma
 * como real). Devuelve el ranking con el % y el % acumulado.
 */
export function concentracionAnio(contratos: ContratoEco[], anio: number, hastaMes: string, f: FiltroEco = {}) {
  const meses = Array.from({ length: 12 }, (_, i) => `${anio}-${String(i + 1).padStart(2, '0')}`).filter((m) => m <= hastaMes);
  const m = new Map<number, { entidadId: number; entidad: string; tipo: string; valor: number }>();
  const tipoDe = new Map(contratos.map((c) => [c.entidadId, c.tipoEntidad]));
  for (const mes of meses) {
    for (const a of resumenMes(contratos, mes, f).activos) {
      const e = m.get(a.entidadId) ?? { entidadId: a.entidadId, entidad: a.entidad, tipo: tipoDe.get(a.entidadId) ?? 'PUBLICA', valor: 0 };
      e.valor = r2(e.valor + a.prorrateado);
      m.set(a.entidadId, e);
    }
  }
  const total = r2([...m.values()].reduce((s, e) => s + e.valor, 0));
  let acum = 0;
  const filas = [...m.values()].sort((a, b) => b.valor - a.valor).map((e) => {
    acum += e.valor;
    return { ...e, pct: total > 0 ? Math.round((e.valor / total) * 1000) / 10 : 0, acumulado: total > 0 ? Math.round((acum / total) * 1000) / 10 : 0 };
  });
  const publicas = r2(filas.filter((x) => x.tipo !== 'PRIVADA').reduce((s, x) => s + x.valor, 0));
  return { meses: meses.length, desde: meses[0] ?? null, hasta: meses[meses.length - 1] ?? null, total, filas, top3Pct: filas[2]?.acumulado ?? filas[filas.length - 1]?.acumulado ?? 0, publicas, privadas: r2(total - publicas) };
}

/**
 * ¿Vale lo facturado real para estos filtros? Sin filtros y también con «Solo públicas» (2026-12-28, Leidy): lo que el área anota como
 * facturado es solo de entidades públicas. Con privadas, región, horas o arma se calcula con las órdenes.
 */
export const valeLoFacturado = (f: FiltroEco) => (!f.tipo || f.tipo === 'PUBLICA') && !f.region && !f.horas && !f.armamento;

/**
 * Cifra de dinero de un mes en todo el Dashboard, el PDF y la hoja de cálculo (decisión de la dueña, 2026-12-16):
 *  - mes CERRADO sin filtros o solo «públicas» (`sinFiltro` = valeLoFacturado) → lo que el área facturó de verdad (CPFotoMensual 'FACTURADO_AREA'); si no está cargado, «sin dato»
 *    (valor null: no se inventa ni se rellena con el cálculo).
 *  - mes CERRADO con filtro de tipo/región/horas/armamento → el cálculo con las órdenes (lo facturado real no viene separado así).
 *  - mes EN CURSO (o futuro) → proyección: Σ(valor mensual de cada orden × días con servicio ÷ días del mes). No se suma al acumulado.
 */
export type OrigenCifra = 'real' | 'calculado' | 'estimado' | 'sin_dato';
export function cifraDelMes(
  mes: string,
  mesHoy: string,
  sinFiltro: boolean,
  facturado: Map<string, number>,
  calcular: (mes: string) => number,
): { valor: number | null; origen: OrigenCifra } {
  if (mes >= mesHoy) return { valor: r2(calcular(mes)), origen: 'estimado' };
  if (!sinFiltro) return { valor: r2(calcular(mes)), origen: 'calculado' };
  const real = facturado.get(mes);
  return real != null && Number.isFinite(real) ? { valor: r2(real), origen: 'real' } : { valor: null, origen: 'sin_dato' };
}

/** Acumulado, promedio y mejor mes de los meses cerrados con cifra (los «sin dato» y la proyección no cuentan). */
export function acumuladoAnio(meses: { mes: string; etiqueta: string; valor: number | null; origen: OrigenCifra }[]) {
  const cerrados = meses.filter((x) => x.origen !== 'estimado' && x.valor != null) as { mes: string; etiqueta: string; valor: number; origen: OrigenCifra }[];
  const total = r2(cerrados.reduce((a, x) => a + x.valor, 0));
  const pico = [...cerrados].sort((a, b) => b.valor - a.valor)[0];
  const est = meses.find((x) => x.origen === 'estimado');
  return {
    total,
    meses: cerrados.length,
    desde: cerrados[0]?.mes ?? null,
    hasta: cerrados[cerrados.length - 1]?.mes ?? null,
    promedio: r2(total / Math.max(1, cerrados.length)),
    pico: pico ? { mes: pico.etiqueta, valor: r2(pico.valor) } : null,
    estimado: est && est.valor != null ? { mes: est.mes, valor: r2(est.valor) } : null,
    sinDato: meses.filter((x) => x.origen === 'sin_dato').map((x) => x.mes),
    real: cerrados.length > 0 && cerrados.every((x) => x.origen === 'real'),
  };
}
