/**
 * Estado de un contrato en palabras de pantalla (2026-12-22): UNA sola regla para Contratos, la ficha de la entidad, el Inventario y el
 * Dashboard de Contratación Pública. Antes, la lista decía «Activo» para casi todos (incluidos los que empiezan en 2027, los ya terminados
 * y los sin fechas) mientras el Dashboard los llamaba Vigente / Por iniciar / Terminado / Sin fechas.
 *
 * Reglas, en este orden:
 * - dado de baja por mutuo acuerdo → «Baja»;
 * - cerrado a mano (estado FINALIZADO) → «Terminado» (con «faltan fechas» si no tiene fechas reales);
 * - sin fechas reales (número «POR COMPLETAR…» u objeto con «fechas provisionales») → «Sin fechas»;
 * - fecha de fin ya pasada → «Terminado» (sigue abierto: conviene cerrarlo);
 * - fecha de inicio todavía no llega → «Por iniciar»;
 * - vigente hoy; si le quedan 90 días o menos → «Vence en N días» (sigue contando como vigente).
 * «Hoy» es la fecha de Ecuador. `estado` ACTIVO/FINALIZADO sigue siendo el dato de gestión (se puede reactivar o finalizar).
 */
export type ClaveEstadoContrato = 'VIGENTE' | 'POR_INICIAR' | 'TERMINADO' | 'SIN_FECHAS' | 'BAJA';

export interface EstadoContrato {
  clave: ClaveEstadoContrato;
  texto: string;
  bg: string;
  fg: string;
  /** Explicación corta para el globito (title). */
  ayuda: string;
}

export const ETIQUETA_ESTADO_CONTRATO: Record<ClaveEstadoContrato, string> = {
  VIGENTE: 'Vigente',
  POR_INICIAR: 'Por iniciar',
  TERMINADO: 'Terminado',
  SIN_FECHAS: 'Sin fechas',
  BAJA: 'Baja por mutuo acuerdo',
};
export const ORDEN_ESTADO_CONTRATO: ClaveEstadoContrato[] = ['VIGENTE', 'POR_INICIAR', 'TERMINADO', 'SIN_FECHAS', 'BAJA'];

const COLORES: Record<ClaveEstadoContrato, { bg: string; fg: string }> = {
  VIGENTE: { bg: '#c6f6d5', fg: '#276749' },
  POR_INICIAR: { bg: '#ebf8ff', fg: '#2c5282' },
  TERMINADO: { bg: '#e2e8f0', fg: '#4a5568' },
  SIN_FECHAS: { bg: '#fffbeb', fg: '#92400e' },
  BAJA: { bg: '#fff5f5', fg: '#c53030' },
};

export const hoyEcuadorISO = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
const dia = (v: string | null | undefined) => (v ? String(v).slice(0, 10) : '');
const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

const sinFechasPorNombre = (c: { numero?: string | null; objeto?: string | null }) =>
  /^POR COMPLETAR/i.test((c.numero ?? '').trim()) || /fechas provisionales/i.test(c.objeto ?? '');

export function estadoDeContrato(
  c: { estado: string; fechaInicio?: string | null; fechaFin?: string | null; sinFechas?: boolean; baja?: boolean; numero?: string | null; objeto?: string | null },
  hoy: string = hoyEcuadorISO(),
): EstadoContrato {
  const hecho = (clave: ClaveEstadoContrato, texto: string, ayuda: string): EstadoContrato => ({ clave, texto, ayuda, ...COLORES[clave] });
  const sinFechas = !!c.sinFechas || sinFechasPorNombre(c);
  if (c.baja) return hecho('BAJA', ETIQUETA_ESTADO_CONTRATO.BAJA, 'Se dio de baja por mutuo acuerdo.');
  if (c.estado !== 'ACTIVO') {
    return hecho('TERMINADO', sinFechas ? 'Terminado · faltan fechas' : 'Terminado', 'El contrato se cerró. Se puede reactivar.');
  }
  if (sinFechas) return hecho('SIN_FECHAS', 'Sin fechas', 'Orden cargada sin fechas reales: completa «Datos de la orden».');
  const inicio = dia(c.fechaInicio);
  const fin = dia(c.fechaFin);
  if (fin && fin < hoy) return hecho('TERMINADO', 'Terminado', `Terminó el ${fin.split('-').reverse().join('/')} y sigue abierto: conviene finalizarlo.`);
  if (inicio && inicio > hoy) return hecho('POR_INICIAR', 'Por iniciar', `Empieza el ${inicio.split('-').reverse().join('/')}.`);
  const d = fin ? diasEntre(hoy, fin) : 9999;
  if (d <= 90) return hecho('VIGENTE', d === 0 ? 'Vence hoy' : d === 1 ? 'Vence mañana' : `Vence en ${d} días`, 'Vigente hoy; le quedan 90 días o menos.');
  return hecho('VIGENTE', 'Vigente', 'En servicio hoy.');
}
