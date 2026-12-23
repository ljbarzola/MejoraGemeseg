/** Utilidades de fechas del padrón de personal (Guardias). */

/** Hoy en Ecuador (UTC-5) como AAAA-MM-DD: ni el ingreso ni la salida pueden ser posteriores. */
export const hoyEcuador = () => new Date(Date.now() - 5 * 3600 * 1000).toISOString().slice(0, 10);

/** «AAAA-MM-DD» → «03/12/2026» sin pasar por zonas horarias (es un día, no un instante). */
export const diaLegible = (iso?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
};

/**
 * Campo de «solo día» (fecha límite, vencimiento, ingreso…) → «AAAA-MM-DD». El servidor lo guarda a medianoche UTC
 * («2026-12-31T00:00:00.000Z»): pasarlo por `new Date(...).toLocaleDateString()` en Ecuador (UTC-5) lo muestra un día antes
 * (30/12). Aquí se toma el día tal cual viene, sin zonas horarias.
 */
export const diaDe = (valor?: string | Date | null): string | null => {
  if (!valor) return null;
  if (typeof valor === 'string') {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(valor.trim());
    if (m) return m[1];
  }
  const d = new Date(valor);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
};

/** Campo de «solo día» → «31/12/2026» (siempre con ceros). Vacío o ilegible: «—». */
export const fechaDia = (valor?: string | Date | null): string => diaLegible(diaDe(valor));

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

// ───────────── Edad y antigüedad (reportes de RRHH, 2026-12-15). Mismos criterios que el servidor (padron.util.ts). ─────────────

const DIA_VALIDO = /^(\d{4})-(\d{2})-(\d{2})$/;
const diaValido = (v?: string | null): string | null => {
  const m = DIA_VALIDO.exec((v ?? '').trim());
  if (!m) return null;
  const f = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return f.getUTCFullYear() === +m[1] && f.getUTCMonth() === +m[2] - 1 && f.getUTCDate() === +m[3] ? m[0] : null;
};

/** Meses COMPLETOS entre dos días AAAA-MM-DD; null si falta una fecha o `hasta` es anterior. */
export function mesesCompletos(desde?: string | null, hasta?: string | null): number | null {
  const a = diaValido(desde);
  const b = diaValido(hasta);
  if (!a || !b) return null;
  let meses = (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + (Number(b.slice(5, 7)) - Number(a.slice(5, 7)));
  if (Number(b.slice(8, 10)) < Number(a.slice(8, 10))) meses -= 1;
  return meses < 0 ? null : meses;
}

/** Años cumplidos al día `hoy`; null si no hay fecha de nacimiento válida. */
export function edadEn(nacimiento?: string | null, hoy: string = hoyEcuador()): number | null {
  const meses = mesesCompletos(nacimiento, hoy);
  if (meses === null) return null;
  const anios = Math.floor(meses / 12);
  return anios > 100 ? null : anios;
}

export const RANGOS_EDAD = ['Menos de 18', '18 a 25', '26 a 35', '36 a 45', '46 a 55', '56 o más'];
export const rangoEdad = (edad: number | null): string => (edad === null ? 'Sin dato' : edad < 18 ? RANGOS_EDAD[0] : edad <= 25 ? RANGOS_EDAD[1] : edad <= 35 ? RANGOS_EDAD[2] : edad <= 45 ? RANGOS_EDAD[3] : edad <= 55 ? RANGOS_EDAD[4] : RANGOS_EDAD[5]);
export const RANGOS_ANTIGUEDAD = ['Menos de 1 año', '1 a menos de 3 años', '3 a menos de 5 años', '5 años o más'];
export const rangoAntiguedad = (meses: number | null): string => (meses === null ? 'Sin dato' : meses < 12 ? RANGOS_ANTIGUEDAD[0] : meses < 36 ? RANGOS_ANTIGUEDAD[1] : meses < 60 ? RANGOS_ANTIGUEDAD[2] : RANGOS_ANTIGUEDAD[3]);

/** «3 años 2 meses» / «5 meses» / «Menos de 1 mes» a partir de meses completos. */
export function mesesLegibles(meses: number | null): string {
  if (meses === null) return '—';
  if (meses < 1) return 'Menos de 1 mes';
  const anios = Math.floor(meses / 12);
  const resto = meses % 12;
  return [anios ? `${anios} ${anios === 1 ? 'año' : 'años'}` : '', resto ? `${resto} ${resto === 1 ? 'mes' : 'meses'}` : ''].filter(Boolean).join(' ');
}

/** Suma meses a un día AAAA-MM-DD (si el día no existe en el mes de destino queda el último). Igual que en el servidor (padron.util.ts). */
export function sumarMesesDia(dia: string, meses: number): string {
  const [a, m, d] = dia.split('-').map(Number);
  const total = a * 12 + (m - 1) + meses;
  const anio = Math.floor(total / 12);
  const mes = total % 12;
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return `${String(anio).padStart(4, '0')}-${String(mes + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}

export type EstadoEntrenamiento = 'VIGENTE' | 'POR_VENCER' | 'VENCIDO' | 'SIN_DATO';
export const ENTRENAMIENTO_ETIQUETA: Record<EstadoEntrenamiento, string> = { VIGENTE: 'Vigente', POR_VENCER: 'Por vencer', VENCIDO: 'Vencido', SIN_DATO: 'Sin dato' };
export const ENTRENAMIENTO_COLOR: Record<EstadoEntrenamiento, { bg: string; fg: string }> = {
  VIGENTE: { bg: '#c6f6d5', fg: '#276749' },
  POR_VENCER: { bg: '#fefcbf', fg: '#975a16' },
  VENCIDO: { bg: '#fed7d7', fg: '#c53030' },
  SIN_DATO: { bg: '#edf2f7', fg: '#718096' },
};
/** Semáforo del entrenamiento: vencido = fecha pasada; por vencer = faltan 60 días o menos; sin fecha = sin dato. */
export function estadoEntrenamiento(vence?: string | null, hoy: string = hoyEcuador()): EstadoEntrenamiento {
  if (!vence) return 'SIN_DATO';
  if (vence < hoy) return 'VENCIDO';
  const dias = Math.round((Date.parse(`${vence}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / 86_400_000);
  return dias <= 60 ? 'POR_VENCER' : 'VIGENTE';
}

/** Campos de la ficha que ya no se piden (2026-12-14): «Puesto formal» y «Horario» ahora salen del cargo y del turno del puesto. */
export const CAMPOS_FICHA_RETIRADOS = ['puesto_formal', 'horario'];

/** El contrato que Contratación Pública cargó como relleno se llama «POR COMPLETAR - <cliente>»: se lee como una frase y no como un código. */
export function contratoLegible(contrato?: string | null): string {
  const c = (contrato ?? '').trim();
  const m = /^por completar\s*(?:-\s*(.*))?$/i.exec(c);
  if (!m) return c;
  return 'Por registrar';
}
