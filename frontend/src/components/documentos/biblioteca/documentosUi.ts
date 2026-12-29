import type { EstadoFila, NivelProvincia } from '../../../types/documentos';

export { formatoFecha, mensajeError } from '../../../utils/entregasCp';

/** Semáforo con significado: verde vigente, ámbar por renovar, rojo vencido o falta, gris no vence. */
export const COLOR_ESTADO: Record<EstadoFila, { bg: string; fg: string }> = {
  VIGENTE: { bg: '#c6f6d5', fg: '#276749' },
  POR_RENOVAR: { bg: '#fefcbf', fg: '#975a16' },
  VENCIDO: { bg: '#fed7d7', fg: '#c53030' },
  SIN_VENCIMIENTO: { bg: '#e2e8f0', fg: '#4a5568' },
  FALTA: { bg: '#fff5f5', fg: '#c53030' },
};

/** De lo más urgente a lo que está al día (orden del filtro «Estado»). */
export const ORDEN_ESTADO: EstadoFila[] = ['VENCIDO', 'FALTA', 'POR_RENOVAR', 'VIGENTE', 'SIN_VENCIMIENTO'];

export const COLOR_NIVEL: Record<NivelProvincia, { bg: string; fg: string; texto: string }> = {
  ROJO: { bg: '#fed7d7', fg: '#c53030', texto: 'Falta permiso' },
  AMARILLO: { bg: '#fefcbf', fg: '#975a16', texto: 'Falta por puestos' },
  VERDE: { bg: '#c6f6d5', fg: '#276749', texto: 'Al día' },
  GRIS: { bg: '#e2e8f0', fg: '#4a5568', texto: 'Sin provincia' },
};
/** Con un solo permiso que se exige por puestos, el ámbar lo nombra («Revisar sucursal»). */
export function textoPorPuestos(tipos: { nombre: string; desdePuestos: number | null }[]): string {
  const conLimite = tipos.filter((t) => t.desdePuestos !== null);
  return conLimite.length === 1 ? `Revisar ${conLimite[0].nombre.replace(/^permiso de /i, '').toLowerCase()}` : COLOR_NIVEL.AMARILLO.texto;
}
export const ORDEN_NIVEL: NivelProvincia[] = ['ROJO', 'AMARILLO', 'GRIS', 'VERDE'];

/** «En 25 días», «Hace 12 días», «Vence hoy». */
export function textoDias(dias: number | null): string {
  if (dias === null) return '—';
  if (dias === 0) return 'Vence hoy';
  if (dias === 1) return 'Vence mañana';
  if (dias > 1) return `En ${dias} días`;
  if (dias === -1) return 'Venció ayer';
  return `Hace ${Math.abs(dias)} días`;
}

/** Suma meses a una fecha AAAA-MM-DD sin salirse del mes (31 ene + 1 mes = 28/29 feb). */
export function sumarMeses(fecha: string, meses: number): string {
  const [y, m, d] = fecha.split('-').map(Number);
  const total = m - 1 + meses;
  const anio = y + Math.floor(total / 12);
  const mes = ((total % 12) + 12) % 12;
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return `${anio}-${String(mes + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`;
}

/** Resta días a una fecha AAAA-MM-DD («Renovar desde» = Vence − días para renovar). */
export function restarDias(fecha: string, dias: number): string {
  const [y, m, d] = fecha.split('-').map(Number);
  const f = new Date(Date.UTC(y, m - 1, d - dias));
  return `${f.getUTCFullYear()}-${String(f.getUTCMonth() + 1).padStart(2, '0')}-${String(f.getUTCDate()).padStart(2, '0')}`;
}

/** «2 años», «5 años», «18 meses». */
export function textoDuracion(meses: number): string {
  if (meses % 12 === 0) {
    const a = meses / 12;
    return `${a} ${a === 1 ? 'año' : 'años'}`;
  }
  return `${meses} meses`;
}

/** Cédula o RUC de una persona/entidad para mostrarlo junto al nombre. */
export const soloTexto = (t: string | null | undefined) => (t && t.trim() ? t.trim() : null);

/** Normaliza para comparar nombres: sin tildes, mayúsculas ni signos. */
export const claveNombre = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Nombres existentes que se parecen al que se escribe (para no crear dos veces el mismo tipo). */
export function tiposParecidos<T extends { nombre: string }>(escrito: string, tipos: T[]): T[] {
  const c = claveNombre(escrito);
  if (c.length < 3) return [];
  const palabras = c.split(' ').filter((p) => p.length > 2);
  return tipos
    .filter((t) => {
      const k = claveNombre(t.nombre);
      return k.includes(c) || c.includes(k) || (palabras.length > 0 && palabras.every((p) => k.includes(p)));
    })
    .slice(0, 4);
}
