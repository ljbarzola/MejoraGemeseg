export interface TaskAssignee {
  id: number;
  fullName: string;
  email: string;
}

export type RolTarea = 'RESPONSABLE' | 'EN_COPIA';

export interface Task {
  id: number;
  title: string;
  description: string | null;
  status: 'TODO' | 'IN_PROGRESS' | 'IN_REVIEW' | 'DONE';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  /** Complejidad de 1 (muy simple) a 5 (muy compleja); null = sin definir. */
  complexity: number | null;
  dueDate: string | null;
  startDate: string | null;
  endDate: string | null;
  estimatedHours: number | null;
  createdAt: string;
  /** Última modificación; en una tarea Completada se usa como «fecha en que se completó» (tablero global). */
  updatedAt?: string;
  /** Responsables (los que la hacen) y En copia (solo al tanto); sin `role` = Responsable (tareas viejas). */
  assignees: { role?: RolTarea; user: TaskAssignee }[];
  /** Quién la creó; nulo en las tareas anteriores al 2026-11-18 (no se puede reconstruir). */
  createdBy?: { id: number; fullName: string } | null;
  createdById?: number | null;
  /** Avance 0-100; nulo = sin avance reportado. */
  progress?: number | null;
  /** Qué puede hacer quien pidió la ficha (lo decide el servidor): solo viene en `GET /tasks/:id`. */
  permisos?: { mover: boolean; comentar: boolean; editarCampos: boolean };
  /** Días antes de la fecha fin en que se avisa a los asignados (0 = el mismo día, positivo = antes, negativo = aviso único esos días después si sigue sin terminar). */
  reminderDays?: number[];
  /** Nulo = tarea «Sin proyecto». */
  projectId: number | null;
  /** El backend lo incluye en los listados y en la ficha. */
  project?: { id: number; name: string } | null;
}

/** Una línea del historial de la tarea: comentario, avance o cambio anotado por el sistema. */
export interface TareaAvance {
  id: number;
  kind: 'COMMENT' | 'PROGRESS' | 'STATUS' | 'ASSIGNEES' | 'DUE_DATE';
  text: string | null;
  progress: number | null;
  createdAt: string;
  author: { id: number; fullName: string };
}

/** En qué calidad participa una persona en una tarea. */
export type PapelEnTarea = 'CREADOR' | 'RESPONSABLE' | 'EN_COPIA' | 'DEL_PROYECTO';
export const PAPEL_LABELS: Record<PapelEnTarea, string> = {
  CREADOR: 'La creé',
  RESPONSABLE: 'Responsable',
  EN_COPIA: 'En copia',
  DEL_PROYECTO: 'Del proyecto',
};
/** Orden de importancia para la persona: lo que le toca hacer, lo que creó, lo que solo sigue y, al final, lo que es de su proyecto. */
export const PAPEL_ORDEN: PapelEnTarea[] = ['RESPONSABLE', 'CREADOR', 'EN_COPIA', 'DEL_PROYECTO'];
/** Qué tan «mía» es la tarea (0 = la mejor): para ordenar por defecto y al ordenar la columna «Mi papel». */
export const rangoDePapeles = (p: PapelEnTarea[]): number => Math.min(...p.map((x) => PAPEL_ORDEN.indexOf(x)));

/** Los papeles de `userId` en la tarea (puede tener varios: «La creé · Responsable»); si no participa, «Del proyecto». */
export function papelesDe(t: Task, userId: number | undefined): PapelEnTarea[] {
  if (userId === undefined) return ['DEL_PROYECTO'];
  const salida: PapelEnTarea[] = [];
  if (t.createdBy?.id === userId || t.createdById === userId) salida.push('CREADOR');
  const mio = (t.assignees || []).find((a) => a.user.id === userId);
  if (mio) salida.push(mio.role === 'EN_COPIA' ? 'EN_COPIA' : 'RESPONSABLE');
  return salida.length > 0 ? salida : ['DEL_PROYECTO'];
}

/** Quienes deben hacer la tarea. */
export const responsablesDe = (t: Task) => (t.assignees || []).filter((a) => a.role !== 'EN_COPIA');
/** Quienes solo están al tanto (como el CC de un correo). */
export const enCopiaDe = (t: Task) => (t.assignees || []).filter((a) => a.role === 'EN_COPIA');

export interface TaskGrouped {
  TODO: Task[];
  IN_PROGRESS: Task[];
  IN_REVIEW: Task[];
  DONE: Task[];
}

export interface ProjectMember {
  id: number;
  role: string;
  user: TaskAssignee;
}

export const STATUS_LABELS: Record<string, string> = {
  TODO: 'Por hacer',
  IN_PROGRESS: 'En progreso',
  IN_REVIEW: 'En revisión',
  DONE: 'Completado',
};

/**
 * Estados retirados: ya no se ofrecen, no se aceptan en la API y no tienen columna en el tablero. Se
 * conservan aquí solo para que una tarea vieja con ese valor se pinte con su nombre y color en lugar de
 * quedar en blanco. No añadir estados nuevos aquí: los válidos van en `STATUS_LABELS`.
 */
export const STATUS_LABELS_RETIRADOS: Record<string, string> = {
  CANCELLED: 'Cancelado',
};

export const STATUS_COLORS_RETIRADOS: Record<string, string> = {
  CANCELLED: '#ef4444',
};

/** Nombre y color de un estado, incluidos los retirados (para filas antiguas). */
export const etiquetaEstado = (status: string): string =>
  STATUS_LABELS[status] ?? STATUS_LABELS_RETIRADOS[status] ?? status;

export const colorEstado = (status: string): string =>
  STATUS_COLORS[status] ?? STATUS_COLORS_RETIRADOS[status] ?? '#6b7280';

/** ¿Es un estado retirado? Esas tareas se ven pero ya no se les cambia el estado desde una fila. */
export const esEstadoRetirado = (status: string): boolean => status in STATUS_LABELS_RETIRADOS;

export const PRIORITY_LABELS: Record<string, string> = {
  LOW: 'Baja',
  MEDIUM: 'Media',
  HIGH: 'Alta',
  URGENT: 'Urgente',
};

export const PRIORITY_COLORS: Record<string, string> = {
  LOW: '#6b7280',
  MEDIUM: '#3b82f6',
  HIGH: '#f59e0b',
  URGENT: '#ef4444',
};

export const STATUS_COLORS: Record<string, string> = {
  TODO: '#6b7280',
  IN_PROGRESS: '#3b82f6',
  IN_REVIEW: '#f59e0b',
  DONE: '#22c55e',
};

/** Orden lógico para ordenar tablas por Estado (no alfabético). */
export const STATUS_ORDER: Record<string, number> = {
  TODO: 0,
  IN_PROGRESS: 1,
  IN_REVIEW: 2,
  DONE: 3,
};

/** Orden lógico para ordenar tablas por Prioridad: la más urgente primero. */
export const PRIORITY_ORDER: Record<string, number> = {
  URGENT: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

/** Valores válidos de complejidad (1 = muy simple, 5 = muy compleja). */
export const COMPLEJIDAD_MAX = 5;

/** Nombre de cada nivel, para los selectores y los filtros. */
export const COMPLEJIDAD_LABELS: Record<number, string> = {
  1: 'Muy simple',
  2: 'Simple',
  3: 'Media',
  4: 'Compleja',
  5: 'Muy compleja',
};

/** Una persona de la tarea con todas las calidades en que participa (puede ser Responsable y además quien la creó). */
export interface PersonaDeTarea {
  id: number;
  fullName: string;
  responsable: boolean;
  creo: boolean;
  enCopia: boolean;
}

/**
 * Todas las personas de la tarea, SIN repetir y en el orden en que se muestran: primero los Responsables, luego quien la
 * creó (si no es ya uno de ellos) y al final los que están En copia.
 */
export function personasDeTarea(t: Task): PersonaDeTarea[] {
  const mapa = new Map<number, PersonaDeTarea>();
  const poner = (id: number, fullName: string, cambios: Partial<PersonaDeTarea>) => {
    const previo = mapa.get(id) ?? { id, fullName, responsable: false, creo: false, enCopia: false };
    mapa.set(id, { ...previo, ...cambios });
  };
  for (const a of responsablesDe(t)) poner(a.user.id, a.user.fullName, { responsable: true });
  if (t.createdBy) poner(t.createdBy.id, t.createdBy.fullName, { creo: true });
  for (const a of enCopiaDe(t)) poner(a.user.id, a.user.fullName, { enCopia: true });
  const lista = [...mapa.values()];
  const rango = (p: PersonaDeTarea) => (p.responsable ? 0 : p.creo ? 1 : 2);
  return lista.sort((a, b) => rango(a) - rango(b));
}
