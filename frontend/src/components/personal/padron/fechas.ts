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

/**
 * Cuánto duró (o lleva) algo entre dos días AAAA-MM-DD: «2 años 3 meses», «5 meses», «12 días». Sin `hasta`, cuenta hasta hoy.
 * Los meses se cuentan completos; menos de un mes se dice en días (el mismo día cuenta como «1 día»).
 */
export function duracionLegible(desde?: string | null, hasta?: string | null, hoy: string = hoyEcuador()): string {
  const a = /^(\d{4})-(\d{2})-(\d{2})/.exec(desde ?? '');
  const b = /^(\d{4})-(\d{2})-(\d{2})/.exec(hasta ?? hoy);
  if (!a || !b) return '—';
  let meses = (Number(b[1]) - Number(a[1])) * 12 + (Number(b[2]) - Number(a[2]));
  if (Number(b[3]) < Number(a[3])) meses -= 1;
  if (meses < 0) return '—';
  if (meses === 0) {
    const dias = Math.max(1, Math.round((Date.UTC(+b[1], +b[2] - 1, +b[3]) - Date.UTC(+a[1], +a[2] - 1, +a[3])) / 86_400_000));
    return `${dias} ${dias === 1 ? 'día' : 'días'}`;
  }
  const anios = Math.floor(meses / 12);
  const resto = meses % 12;
  const partes = [anios ? `${anios} ${anios === 1 ? 'año' : 'años'}` : '', resto ? `${resto} ${resto === 1 ? 'mes' : 'meses'}` : ''].filter(Boolean);
  return partes.join(' ');
}

/** Campos de la ficha que ya no se piden (2026-12-14): «Puesto formal» y «Horario» ahora salen del cargo y del turno del puesto. */
export const CAMPOS_FICHA_RETIRADOS = ['puesto_formal', 'horario'];
