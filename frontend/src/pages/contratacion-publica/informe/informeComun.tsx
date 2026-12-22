import { useEffect, useRef, useState, type ReactNode } from 'react';
import { formatoDia, dinero } from '../../../components/ventas/dashboard/DashboardBits';
import { getInformeEconomista, type FiltrosEconomista, type InformeEconomista } from '../../../services/contratacion-publica.service';

// Piezas comunes del informe mensual dentro del Dashboard de Contratación Pública (v3, 2026-12-15): nombres, colores y la carga
// del informe compartida por las pestañas. Las cifras las calcula el servidor (dashboard/economista).

const MES_NOMBRE = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const nombreMes = (m: string) => `${MES_NOMBRE[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
export const soloMes = (m: string) => MES_NOMBRE[+m.slice(5, 7) - 1];
/** «dic.», «nov.» */
export const mesAbrev = (m: string) => `${MES_NOMBRE[+m.slice(5, 7) - 1].slice(0, 3).toLowerCase()}.`;
/** «Dic», «Ene 27» si cambia de año respecto de `anio`. */
export const mesEje = (m: string, anio?: string) => `${MES_NOMBRE[+m.slice(5, 7) - 1].slice(0, 3)}${anio && m.slice(0, 4) !== anio ? ` ${m.slice(2, 4)}` : ''}`;
export const mesActual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export const sumarMes = (m: string, n: number) => { const d = new Date(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
/** Del mes en curso hacia atrás, 30 meses. */
export const OPCIONES_MES = Array.from({ length: 30 }, (_, i) => sumarMes(mesActual(), -i));
/** «15/12» */
export const diaMes = (s: string) => formatoDia(s).slice(0, 5);

export const REGIONES = [['COSTA', 'Costa'], ['SIERRA', 'Sierra'], ['AMAZONIA', 'Amazonía'], ['INSULAR', 'Insular'], ['SIN_REGION', 'Sin región']] as const;
export const ARMAMENTO = [['LETAL', 'Con arma letal'], ['FOGUEO', 'Con arma de fogueo'], ['TRAUMATICO', 'Con arma traumática'], ['SIN_ARMA', 'Sin arma'], ['MOVIL', 'Arma móvil']] as const;
/** Filtro «Horas del servicio contratado» (las horas de «Datos de la orden», no el turno del guardia). */
export const HORAS_SERVICIO = [['24', '24 horas'], ['12', '12 horas'], ['10', '10 horas'], ['8', '8 horas'], ['OTRO', 'Otras o sin dato']] as const;
/** Filtro «Tipo de arma» de la orden: por categoría (datos de la orden y armas de sus puestos) y por clase de arma asignada. */
export const TIPOS_ARMA_CATEGORIA = [['LETAL', 'Arma letal'], ['MOVIL', 'Arma móvil'], ['FOGUEO', 'De fogueo'], ['TRAUMATICO', 'Traumática'], ['SIN_ARMA', 'Sin arma']] as const;
export const TIPOS_ARMA_CLASE = [['REVOLVER', 'Revólver'], ['PISTOLA', 'Pistola'], ['ESCOPETA', 'Escopeta']] as const;
export const ETQ_TIPO_ARMA: Record<string, string> = Object.fromEntries([...TIPOS_ARMA_CATEGORIA, ...TIPOS_ARMA_CLASE, ['SIN_DATO', 'Sin dato']]);
export const ETQ_REGION: Record<string, string> = { COSTA: 'Costa', SIERRA: 'Sierra', AMAZONIA: 'Amazonía', INSULAR: 'Insular', SIN_REGION: 'Sin región' };
export const ETQ_ARMA: Record<string, string> = Object.fromEntries(ARMAMENTO);
export const ETQ_ESTADO: Record<string, string> = { VIGENTE: 'Vigente', FINALIZADO: 'Finalizado', FINALIZADO_SIN_FECHAS: 'Finalizado · faltan fechas', PROXIMO_A_INICIAR: 'Próximo a iniciar', POR_COMPLETAR: 'Por completar', BAJA: 'Baja por mutuo acuerdo' };
export const COLOR_ESTADO: Record<string, { fondo: string; color: string }> = {
  VIGENTE: { fondo: '#f0fff4', color: '#276749' },
  FINALIZADO: { fondo: '#edf2f7', color: '#4a5568' },
  FINALIZADO_SIN_FECHAS: { fondo: '#fffbeb', color: '#92400e' },
  PROXIMO_A_INICIAR: { fondo: '#ebf8ff', color: '#2b6cb0' },
  POR_COMPLETAR: { fondo: '#fffaf0', color: '#b7791f' },
  BAJA: { fondo: '#fff5f5', color: '#c53030' },
};
// Identidad fija de cada región (validada para daltonismo con la skill dataviz). Amazonía deja el ámbar: el ámbar es «vence».
export const COLOR_REGION: Record<string, string> = { COSTA: '#2b6cb0', SIERRA: '#2f855a', AMAZONIA: '#805ad5', INSULAR: '#b83280', SIN_REGION: '#a0aec0' };
export const AZUL = '#2b6cb0', VERDE = '#2f855a', ROJO = '#c53030', AMBAR = '#b7791f', GRIS = '#718096';

/** Una orden cerrada sin fechas reales no se muestra solo como «Finalizado»: le faltan las fechas (Leidy, 2026-12-21). */
export const estadoVisible = (f: { estado: string; fin: string | null }) => (f.estado === 'FINALIZADO' && !f.fin ? 'FINALIZADO_SIN_FECHAS' : f.estado);

export const Estado = ({ e }: { e: string }) => (
  <span className="status-badge" style={{ ...(COLOR_ESTADO[e] ? { background: COLOR_ESTADO[e].fondo, color: COLOR_ESTADO[e].color } : {}), textTransform: 'none', letterSpacing: 0 }}>{ETQ_ESTADO[e] ?? e}</span>
);
export const horasTxt = (h: number | null) => (h ? `${h} horas` : '—');
export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
export const dia = (s: string | null) => (s ? formatoDia(s) : '—');
export const dinCelda = (n: number | null) => (n == null ? '—' : dinero(n));
/**
 * Frase de concentración de clientes: la suma de las 3 primeras del MES (la que se ve en la lista, con los mismos porcentajes redondeados
 * que se muestran) y, aparte, la del año. Antes decía solo «53,5 %» (la del año) debajo de una lista del mes que sumaba 52,6 %.
 */
export function fraseTop3(mesTxt: string, filasMes: { pct: number }[], top3AnioPct: number): string {
  const delMes = filasMes.slice(0, 3).reduce((s, f) => s + Math.round(f.pct * 10) / 10, 0);
  return `Las 3 primeras de ${mesTxt} suman el ${delMes.toFixed(1)}%. En todo el año, las 3 mayores: ${top3AnioPct}%.`;
}

export const pctTxt = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}%`;

/** Variación con flecha y color (subir facturación es bueno). */
export function Variacion({ pct, contra }: { pct: number | null; contra: string }) {
  if (pct == null) return null;
  return <span className={pct >= 0 ? 'cp3-sube' : 'cp3-baja'}>{pct >= 0 ? '▲' : '▼'} {pctTxt(pct).replace(/^[+−]/, '')} vs. {contra}</span>;
}

// ---------------------------------------------------------------- carga de datos compartida

export interface ParamsInforme { mes: string; tipo: FiltrosEconomista['tipo']; region?: string; horas?: string; armamento?: string }

/** Trae el informe del mes una sola vez para todas las pestañas que lo usan; cambiar Mes o Tipo lo pide de nuevo. */
export function useInformeEco(p: ParamsInforme, quiere: boolean) {
  const [informe, setInforme] = useState<InformeEconomista | null>(null);
  const [error, setError] = useState(false);
  const clave = useRef('');
  const [intento, setIntento] = useState(0);
  const k = JSON.stringify([p.mes, p.tipo, p.region ?? '', p.horas ?? '', p.armamento ?? '', intento]);
  useEffect(() => {
    if (!quiere || clave.current === k) return;
    clave.current = k;
    setInforme(null);
    setError(false);
    getInformeEconomista({ mes: p.mes, tipo: p.tipo, region: p.region || undefined, horas: p.horas || undefined, armamento: p.armamento || undefined }).then((x) => { if (clave.current === k) setInforme(x); }).catch(() => { if (clave.current === k) setError(true); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k, quiere]);
  return { informe, error, reintentar: () => { clave.current = ''; setIntento((n) => n + 1); } };
}

// ---------------------------------------------------------------- navegación con filtros (regla de la dueña, 2026-12-16)
// Cada tarjeta del Dashboard deja ver su detalle y tiene un botón que lleva a la pestaña o al submódulo con los filtros ya puestos.

export type PestanaCP = 'resumen' | 'facturacion' | 'ordenes' | 'puestos' | 'inventario' | 'entregas' | 'tabla';

export interface NavCP {
  mes: string;
  tipo: '' | 'PUBLICA' | 'PRIVADA';
  region: string;
  /** Horas del servicio contratado ('24', '12', '10', '8', 'OTRO') y tipo de arma, o '' si no hay filtro. */
  horas: string;
  arma: string;
  /** Otra pestaña del Dashboard; `cambios` fija mes o región (p. ej. la fila «Costa» → Entidades con Región = Costa). */
  tab: (tab: PestanaCP, cambios?: { mes?: string; region?: string; ancla?: string }) => void;
  /** Lista de Contratos con las órdenes exactas de la cifra. */
  contratos: (ids: number[], que: string) => void;
  /** Lista de Entidades con las entidades exactas de la cifra. */
  entidades: (ids: number[], que: string) => void;
  ruta: (r: string) => void;
}

/** «Costa · públicas · noviembre 2026»: lo que dicen los filtros, para el chip de la lista a la que se llega. */
export function queFiltros(nav: Pick<NavCP, 'mes' | 'tipo' | 'region'> & Partial<Pick<NavCP, 'horas' | 'arma'>>, previo?: string) {
  return [previo, nav.region ? ETQ_REGION[nav.region] : null, nav.horas ? (nav.horas === 'OTRO' ? 'otras horas' : `servicio de ${nav.horas} horas`) : null, nav.arma ? (ETQ_TIPO_ARMA[nav.arma] ?? nav.arma).toLowerCase() : null, nav.tipo === 'PUBLICA' ? 'públicas' : nav.tipo === 'PRIVADA' ? 'privadas' : null, nombreMes(nav.mes).toLowerCase()]
    .filter(Boolean).join(' · ');
}

/** Botón chico de la esquina de cada tarjeta (siempre el mismo formato). */
export function BotonIr({ onClick, children, title }: { onClick: () => void; children: ReactNode; title?: string }) {
  return <button type="button" className="btn-secondary cp3-boton-ir" onClick={onClick} title={title}>{children}</button>;
}

/** Entidades distintas de un grupo de órdenes del mes. */
export const entidadesDe = (filas: { entidadId: number }[]) => [...new Set(filas.map((f) => f.entidadId))];
