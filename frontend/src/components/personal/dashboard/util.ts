// Utilidades del Dashboard de RRHH (2026-12-09).

export const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Mes actual como «AAAA-MM» (día local). */
export const mesActual = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

export const mesValido = (m: string | null | undefined): m is string => !!m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

/** «2026-12» → «diciembre de 2026». */
export const mesLegible = (m: string): string => {
  const [a, n] = m.split('-');
  return `${MESES_ES[Number(n) - 1] ?? n} de ${a}`;
};

/** «AAAA-MM-DD» (o ISO) → «03/12/2026»; vacío → «—». Sin pasar por zonas horarias. */
export const dia = (iso?: string | null): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
};

/** Fecha y hora legibles de una marca de tiempo (hora de Ecuador). */
export const fechaHora = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('es-EC', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Guayaquil' });
};

/** «diciembre de 2026» → «Diciembre de 2026» (solo la primera letra, no «De»). */
export const mesLegibleCapital = (m: string): string => { const t = mesLegible(m); return t.charAt(0).toUpperCase() + t.slice(1); };

export const conSigno = (n: number): string => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

export const porcentaje = (v: number | null | undefined): string => (v === null || v === undefined ? '—' : `${String(v).replace('.', ',')}%`);

export const plural = (n: number, uno: string, varios: string): string => `${n} ${n === 1 ? uno : varios}`;

export const botonPeq = { padding: '4px 10px', fontSize: '0.78rem', whiteSpace: 'nowrap', flexShrink: 0 } as const;

/** «2026-12» menos n meses → «2026-11» (n=1). */
export const mesMenos = (m: string, n: number): string => {
  const [a, mm] = m.split('-').map(Number);
  const d = new Date(a, mm - 1 - n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** «2026-12» → «dic» (o «dic 25» si el año no es el del mes de referencia). */
export const mesCorto = (m: string, anioRef?: string): string => {
  const [a, n] = m.split('-');
  const corto = (MESES_ES[Number(n) - 1] ?? n).slice(0, 3);
  return anioRef && anioRef !== a ? `${corto} ${a.slice(2)}` : corto;
};

/** Número con coma decimal (1 decimal como máximo). */
export const num1 = (v: number): string => String(Math.round(v * 10) / 10).replace('.', ',');
