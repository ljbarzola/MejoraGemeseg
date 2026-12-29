import type { EstadoPerfil, EventoMovimiento, PerfilPersona, PerfilRrhh } from '../../../services/padron.service';

// Piezas comunes de los reportes de RRHH (Fase 2, 2026-12-15): perfil del personal y altas y salidas por mes.
// Cada cifra de una tarjeta y la lista que abre su clic salen de la MISMA regla (`personasDe`), así siempre coinciden.

export const SIN_DATO = 'Sin dato';

/** Una fila de la lista que se abre al pulsar una cifra: la persona y, si viene de un movimiento, los datos de ese movimiento. */
export interface FilaLista extends PerfilPersona {
  fechaEvento?: string;
  motivoEvento?: string;
  reingresoEvento?: boolean;
  cuentaEvento?: boolean | null;
}

export interface ListaAbierta {
  titulo: string;
  descripcion?: string;
  filas: FilaLista[];
  /** 'perfil' = personas; 'alta' / 'salida' = movimientos (muestran fecha y motivo). */
  modo: 'perfil' | 'alta' | 'salida';
}

/** Para unir lo escrito a mano («Guayaquil», «guayaquil», «Guayáquil»): sin tildes ni mayúsculas. Igual que en el servidor. */
export const claveTexto = (v: string): string => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const estadoCoincide = (p: PerfilPersona, estado: EstadoPerfil): boolean =>
  estado === 'todos' ? true : estado === 'activos' ? p.activo : !p.activo;

/** Personas de una tarjeta: las que cumplen el estado elegido y tienen ese valor en esa tarjeta. */
export const personasDe = (personas: PerfilPersona[], clave: string, etiqueta: string, estado: EstadoPerfil): PerfilPersona[] =>
  personas.filter((p) => estadoCoincide(p, estado) && p.g[clave]?.some((x) => claveTexto(x) === claveTexto(etiqueta)));

/** Los movimientos de un mes (o de todo el año) convertidos en filas con la persona completa. */
export function filasDeMovimientos(
  perfil: PerfilRrhh, eventos: EventoMovimiento[],
): FilaLista[] {
  const porId = new Map(perfil.personas.map((p) => [p.id, p]));
  return eventos.flatMap((e) => {
    const p = porId.get(e.personaId);
    // En una salida manda la entidad donde estaba al salir (la de hoy puede ser otra o ninguna).
    return p ? [{ ...p, ...(e.tipo === 'salida' && e.entidades ? { entidad: e.entidades.join('; ') } : {}), fechaEvento: e.fecha, motivoEvento: e.motivo, reingresoEvento: e.reingreso, cuentaEvento: e.cuentaRotacion }] : [];
  }).sort((a, b) => (a.fechaEvento ?? '').localeCompare(b.fechaEvento ?? '') || a.nombre.localeCompare(b.nombre, 'es'));
}

export const ETIQUETA_ESTADO: Record<EstadoPerfil, string> = { activos: 'Activos', inactivos: 'Inactivos', todos: 'Activos e inactivos' };

// Colores con significado (los mismos del resto de los dashboards): azul = neutro, verde = bien, ámbar = a vigilar, rojo = mal, gris = sin dato.
export const AZUL = '#2b6cb0';
export const VERDE = '#2f855a';
export const AMBAR = '#b7791f';
export const ROJO = '#c53030';
export const GRIS = '#a0aec0';
export const MORADO = '#6b46c1';

/** Color de cada barra según la tarjeta y su etiqueta. «Sin dato» siempre gris. */
export function colorDeFila(clave: string, etiqueta: string): string {
  if (etiqueta === SIN_DATO || etiqueta.startsWith('No aplica')) return GRIS;
  if (clave === 'edad') return etiqueta === '56 o más' || etiqueta === '18 a 25' || etiqueta === 'Menos de 18' ? AMBAR : AZUL;
  if (clave === 'sexo') return etiqueta === 'Femenino' ? MORADO : AZUL;
  if (clave === 'tipo') return etiqueta === 'Privado' ? AMBAR : AZUL;
  if (clave === 'entrenamiento') return etiqueta === 'Vigente' ? VERDE : etiqueta === 'Por vencer' ? AMBAR : etiqueta === 'Vencido' ? ROJO : GRIS;
  if (clave === 'niveles') return etiqueta === 'Sin nivel' ? AMBAR : AZUL;
  return AZUL;
}

/** Tarjetas donde una persona puede salir en varias filas (el total de las barras puede pasar del número de personas). */
export const TARJETAS_MULTIPLES = new Set(['entidad', 'puesto']);

export const pctDe = (n: number, total: number): string => (total > 0 ? `${String(Math.round((n / total) * 1000) / 10).replace('.', ',')}%` : '—');

/** Ejes que se pueden cruzar en «Cruzar datos». */
export const EJES_CRUCE: { clave: string; etiqueta: string }[] = [
  { clave: 'sexo', etiqueta: 'Sexo' },
  { clave: 'edad', etiqueta: 'Rango de edad' },
  { clave: 'antiguedad', etiqueta: 'Antigüedad' },
  { clave: 'estadoCivil', etiqueta: 'Estado civil' },
  { clave: 'area', etiqueta: 'Área' },
  { clave: 'cargo', etiqueta: 'Cargo' },
  { clave: 'tipo', etiqueta: 'Público o privado' },
  { clave: 'provincia', etiqueta: 'Provincia de trabajo' },
  { clave: 'entrenamiento', etiqueta: 'Entrenamiento' },
];
