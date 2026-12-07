// Ayudas de «Procedimientos»: días para vencer (con la fecha de Ecuador) y la etiqueta que se muestra.

const ZONA = 'America/Guayaquil';

/** «AAAA-MM-DD» de hoy en Ecuador. */
export function hoyEcuadorIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: ZONA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** Días que faltan para el vencimiento (negativo = ya venció); null si el documento no vence. */
export function diasParaVencer(venceEl: string | null | undefined): number | null {
  if (!venceEl || !/^\d{4}-\d{2}-\d{2}$/.test(venceEl)) return null;
  const [a, m, d] = venceEl.split('-').map(Number);
  const [ha, hm, hd] = hoyEcuadorIso().split('-').map(Number);
  return Math.round((Date.UTC(a, m - 1, d) - Date.UTC(ha, hm - 1, hd)) / 86_400_000);
}

export const fechaDdMmAaaa = (iso: string | null | undefined): string =>
  iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—';

export interface EstadoVencimiento {
  texto: string;
  /** 'ok' = falta mucho o no vence; 'pronto' = 30 días o menos (ámbar); 'vencido' = rojo. */
  nivel: 'sin' | 'ok' | 'pronto' | 'vencido';
}

export function estadoVencimiento(venceEl: string | null | undefined): EstadoVencimiento {
  const dias = diasParaVencer(venceEl);
  if (dias === null) return { texto: '—', nivel: 'sin' };
  if (dias < 0) return { texto: 'Vencido', nivel: 'vencido' };
  if (dias === 0) return { texto: 'Vence hoy', nivel: 'pronto' };
  if (dias <= 30) return { texto: `Vence en ${dias} ${dias === 1 ? 'día' : 'días'}`, nivel: 'pronto' };
  return { texto: fechaDdMmAaaa(venceEl), nivel: 'ok' };
}

export const COLOR_VENCIMIENTO: Record<EstadoVencimiento['nivel'], { fondo: string; texto: string }> = {
  sin: { fondo: 'transparent', texto: '#718096' },
  ok: { fondo: '#edf2f7', texto: '#4a5568' },
  pronto: { fondo: '#fef3c7', texto: '#92400e' },
  vencido: { fondo: '#fee2e2', texto: '#b91c1c' },
};

export const CATEGORIAS_BASE = ['Procedimiento', 'Permiso', 'Instructivo', 'Otro'] as const;
export const TIPOS_ACEPTADOS = 'application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png';
export const MAX_ARCHIVO_BYTES = 10 * 1024 * 1024;
