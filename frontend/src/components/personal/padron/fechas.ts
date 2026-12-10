/** Utilidades de fechas del padrón de personal (Guardias). */

/** Hoy en Ecuador (UTC-5) como AAAA-MM-DD: ni el ingreso ni la salida pueden ser posteriores. */
export const hoyEcuador = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);

/** «AAAA-MM-DD» → «03/12/2026» sin pasar por zonas horarias (es un día, no un instante). */
export const diaLegible = (iso?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
};

/** Instante → «10/12/2026 4:13» (hora local, sin ceros a la izquierda en la hora). */
export function fechaHoraCorta(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const dos = (n: number) => String(n).padStart(2, '0');
  return `${dos(d.getDate())}/${dos(d.getMonth() + 1)}/${d.getFullYear()} ${d.getHours()}:${dos(d.getMinutes())}`;
}

/** Botón con aspecto de enlace (el `a.enlace-tabla` global solo estiliza etiquetas <a>). */
export const ESTILO_ENLACE = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--azul-claro)', fontWeight: 600, fontSize: '0.78rem' } as const;
