import type { EstadoMesCobro, PasoCobro } from '../../../services/contratacion-publica.service';

// Piezas comunes del seguimiento de cobro mes a mes (2026-12-17): textos y colores de cada paso, para que la ficha de la orden,
// el Dashboard y Contabilidad lo muestren igual. El servidor decide el paso; aquí solo se pinta.

export const MESES_LARGOS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export const etiquetaMes = (m: string) => `${MESES_LARGOS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;

export const ETIQUETA_ESTADO: Record<EstadoMesCobro | 'CUR_POR_CONFIRMAR', string> = {
  CUR_POR_CONFIRMAR: 'CUR por confirmar',
  SIN_FACTURA: 'Sin factura',
  SIN_CUR: 'Sin CUR',
  SIN_PAGO: 'Sin pago',
  PAGADO: 'Pagado',
  EN_CURSO: 'En curso',
  FACTURA_SIN_LIGAR: 'Factura sin ligar',
};

export const COLOR_ESTADO: Record<EstadoMesCobro | 'CUR_POR_CONFIRMAR', { fondo: string; color: string }> = {
  CUR_POR_CONFIRMAR: { fondo: '#fffaf0', color: '#b7791f' },
  SIN_FACTURA: { fondo: '#fff5f5', color: '#c53030' },
  SIN_CUR: { fondo: '#fffaf0', color: '#b7791f' },
  SIN_PAGO: { fondo: '#ebf8ff', color: '#2b6cb0' },
  PAGADO: { fondo: '#f0fff4', color: '#276749' },
  EN_CURSO: { fondo: '#edf2f7', color: '#4a5568' },
  FACTURA_SIN_LIGAR: { fondo: '#edf2f7', color: '#4a5568' },
};

/** Quién tiene que mover el mes cuando está detenido (un paso = un área). */
export const AREA_DEL_PASO: Record<PasoCobro, string> = { SIN_FACTURA: 'Contabilidad', SIN_CUR: 'Contratación Pública', SIN_PAGO: 'Contabilidad', CUR_POR_CONFIRMAR: 'Contratación Pública' };

export const ESTADOS_ORDEN: EstadoMesCobro[] = ['SIN_FACTURA', 'SIN_CUR', 'SIN_PAGO', 'PAGADO', 'EN_CURSO', 'FACTURA_SIN_LIGAR'];

export function EstadoMes({ estado, detenido }: { estado: EstadoMesCobro; detenido?: boolean }) {
  const c = COLOR_ESTADO[estado];
  return (
    <span className="status-badge" style={{ background: c.fondo, color: c.color, textTransform: 'none', letterSpacing: 0 }} title={detenido ? 'Pasó el plazo de este paso' : undefined}>
      {ETIQUETA_ESTADO[estado]}{detenido ? ' · detenido' : ''}
    </span>
  );
}

export const fechaDDMMAAAA = (s: string | null | undefined) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '—');
export const diasTxt = (d: number | null) => (d == null ? '—' : d === 1 ? '1 día' : `${d} días`);
