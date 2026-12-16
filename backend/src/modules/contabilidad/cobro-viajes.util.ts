// Reglas puras del cobro de custodias («Viajes por cobrar») (Fase 2). Sin base de datos, para poder probarlas.

export const CAMPOS_PRECIO = ['precioBase', 'precioExtras', 'extrasDetalle'] as const;

export const redondear = (n: number) => Math.round(n * 100) / 100;

/** Total del viaje = base + extras; null si todavía no hay precio base. */
export function totalCobro(base: number | null, extras: number | null): number | null {
  if (base === null || base === undefined) return null;
  return redondear(base + (extras ?? 0));
}

export type AvisoCobro = 'SIN_PRECIO' | 'SIN_FIRMA' | 'SIN_HORA_SOLICITADA';
export const TEXTO_AVISO: Record<AvisoCobro, string> = {
  SIN_PRECIO: 'Falta el precio',
  // La guía firmada es solo un AVISO: no bloquea el cobro (decisión de Leidy, 2026-12-15).
  SIN_FIRMA: 'Falta la guía firmada',
  SIN_HORA_SOLICITADA: 'No se guardó la hora solicitada',
};

export function avisosDeCobro(v: { precioBase: number | null; firmada: boolean; horaProgramada: string | null }): AvisoCobro[] {
  const a: AvisoCobro[] = [];
  if (v.precioBase === null) a.push('SIN_PRECIO');
  if (!v.firmada) a.push('SIN_FIRMA');
  if (!v.horaProgramada) a.push('SIN_HORA_SOLICITADA');
  return a;
}

/** Texto del motivo: obligatorio (mínimo 3 letras) cuando cambia un precio. */
export function motivoValido(m: unknown): string | null {
  const t = typeof m === 'string' ? m.trim() : '';
  return t.length >= 3 ? t.slice(0, 300) : null;
}

/** «1234.5» → «1234.50»; null → «—» (para la bitácora). */
export const textoMonto = (n: number | null | undefined): string => (n === null || n === undefined ? '—' : n.toFixed(2));
