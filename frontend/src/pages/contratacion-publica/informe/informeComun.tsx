import { useEffect, useRef, useState } from 'react';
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
export const ETQ_REGION: Record<string, string> = { COSTA: 'Costa', SIERRA: 'Sierra', AMAZONIA: 'Amazonía', INSULAR: 'Insular', SIN_REGION: 'Sin región' };
export const ETQ_ARMA: Record<string, string> = Object.fromEntries(ARMAMENTO);
export const ETQ_ESTADO: Record<string, string> = { VIGENTE: 'Vigente', FINALIZADO: 'Finalizado', PROXIMO_A_INICIAR: 'Próximo a iniciar', POR_COMPLETAR: 'Por completar', BAJA: 'Baja por mutuo acuerdo' };
export const COLOR_ESTADO: Record<string, { fondo: string; color: string }> = {
  VIGENTE: { fondo: '#f0fff4', color: '#276749' },
  FINALIZADO: { fondo: '#edf2f7', color: '#4a5568' },
  PROXIMO_A_INICIAR: { fondo: '#ebf8ff', color: '#2b6cb0' },
  POR_COMPLETAR: { fondo: '#fffaf0', color: '#b7791f' },
  BAJA: { fondo: '#fff5f5', color: '#c53030' },
};
// Identidad fija de cada región (validada para daltonismo con la skill dataviz). Amazonía deja el ámbar: el ámbar es «vence».
export const COLOR_REGION: Record<string, string> = { COSTA: '#2b6cb0', SIERRA: '#2f855a', AMAZONIA: '#805ad5', INSULAR: '#b83280', SIN_REGION: '#a0aec0' };
export const AZUL = '#2b6cb0', VERDE = '#2f855a', ROJO = '#c53030', AMBAR = '#b7791f', GRIS = '#718096';

export const Estado = ({ e }: { e: string }) => (
  <span className="status-badge" style={{ ...(COLOR_ESTADO[e] ? { background: COLOR_ESTADO[e].fondo, color: COLOR_ESTADO[e].color } : {}), textTransform: 'none', letterSpacing: 0 }}>{ETQ_ESTADO[e] ?? e}</span>
);
export const horasTxt = (h: number | null) => (h ? `${h} horas` : '—');
export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
export const dia = (s: string | null) => (s ? formatoDia(s) : '—');
export const dinCelda = (n: number | null) => (n == null ? '—' : dinero(n));
export const pctTxt = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}%`;

/** Variación con flecha y color (subir facturación es bueno). */
export function Variacion({ pct, contra }: { pct: number | null; contra: string }) {
  if (pct == null) return null;
  return <span className={pct >= 0 ? 'cp3-sube' : 'cp3-baja'}>{pct >= 0 ? '▲' : '▼'} {pctTxt(pct).replace(/^[+−]/, '')} vs. {contra}</span>;
}

// ---------------------------------------------------------------- carga de datos compartida

export interface ParamsInforme { mes: string; tipo: FiltrosEconomista['tipo'] }

/** Trae el informe del mes una sola vez para todas las pestañas que lo usan; cambiar Mes o Tipo lo pide de nuevo. */
export function useInformeEco(p: ParamsInforme, quiere: boolean) {
  const [informe, setInforme] = useState<InformeEconomista | null>(null);
  const [error, setError] = useState(false);
  const clave = useRef('');
  const [intento, setIntento] = useState(0);
  const k = JSON.stringify([p.mes, p.tipo, intento]);
  useEffect(() => {
    if (!quiere || clave.current === k) return;
    clave.current = k;
    setInforme(null);
    setError(false);
    getInformeEconomista({ mes: p.mes, tipo: p.tipo }).then((x) => { if (clave.current === k) setInforme(x); }).catch(() => { if (clave.current === k) setError(true); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [k, quiere]);
  return { informe, error, reintentar: () => { clave.current = ''; setIntento((n) => n + 1); } };
}
