// La campana muestra UN solo aviso por cada texto repetido, con su contador (2026-12-22). Por ejemplo, una alarma de
// custodia que se repite cada N minutos creaba una fila nueva cada vez y la campana mostraba el mismo aviso varias
// veces. Aquí se juntan las filas con el mismo título, mensaje y enlace; no se borra ni se cambia nada en la base.

export interface FilaNotificacion {
  id: number;
  title: string;
  message: string;
  link: string | null;
  leida: boolean;
  createdAt: Date;
}

export type NotificacionAgrupada<T extends FilaNotificacion> = T & {
  /** Todas las filas que se juntaron en este aviso (la más reciente primero). Sirve para marcarlas leídas juntas. */
  ids: number[];
  /** Cuántas veces se avisó lo mismo. */
  cantidad: number;
};

export function claveDeAviso(n: { title: string; message: string; link: string | null }): string {
  return `${n.title}\u0000${n.message}\u0000${n.link ?? ''}`;
}

/**
 * Junta las filas idénticas. Recibe la lista ya ordenada de la más reciente a la más antigua y devuelve un aviso por
 * grupo, ordenado por su fila más reciente. El grupo cuenta como «sin leer» si alguna de sus filas lo está.
 */
export function agruparNotificaciones<T extends FilaNotificacion>(filas: T[]): NotificacionAgrupada<T>[] {
  const grupos = new Map<string, NotificacionAgrupada<T>>();
  for (const f of filas) {
    const clave = claveDeAviso(f);
    const g = grupos.get(clave);
    if (!g) {
      grupos.set(clave, { ...f, ids: [f.id], cantidad: 1 });
    } else {
      g.ids.push(f.id);
      g.cantidad += 1;
      if (!f.leida) g.leida = false;
    }
  }
  return [...grupos.values()];
}
