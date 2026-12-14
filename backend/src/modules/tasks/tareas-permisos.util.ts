import { UserRole } from '@prisma/client';

/** Papel de una persona dentro de una tarea. */
export type RolTarea = 'RESPONSABLE' | 'EN_COPIA';

export const ROL_RESPONSABLE: RolTarea = 'RESPONSABLE';
export const ROL_EN_COPIA: RolTarea = 'EN_COPIA';

export interface ActorTarea {
  userId: number;
  role: UserRole;
  companyId: number | null;
}

/** Lo que hace falta saber de una tarea para decidir qué puede hacer cada persona. */
export interface ContextoPermisos {
  createdById: number | null;
  projectId: number | null;
  /** Papel del actor en la tarea, si está asignado (Responsable o En copia). */
  rolEnTarea: RolTarea | null;
  /** Papel del actor en el proyecto (solo tareas con proyecto). */
  rolEnProyecto: 'OWNER' | 'MEMBER' | 'VIEWER' | null;
  /** Empresa de quien creó el proyecto (con proyecto) o la tarea (sin proyecto). */
  companyIdTarea: number | null;
}

export interface PermisosTarea {
  /** Ver la tarea y su historial. */
  ver: boolean;
  /** Mover de etapa, cambiar la prioridad y otros campos libres. */
  mover: boolean;
  /** Escribir comentarios y poner el avance (%). */
  comentar: boolean;
  /**
   * Título, descripción, fecha límite, Responsables y En copia, y borrar la tarea:
   * solo quien la creó o un administrador (o, si la tarea es vieja y no tiene creador,
   * un dueño del proyecto).
   */
  editarCampos: boolean;
}

/** Un ADMIN lo es de su empresa; el super admin (`companyId` nulo) lo es de todas. */
export function esAdminDeLaTarea(
  actor: ActorTarea,
  companyIdTarea: number | null,
): boolean {
  if (actor.role !== UserRole.ADMIN) return false;
  return actor.companyId == null || actor.companyId === companyIdTarea;
}

/** Calcula, desde el servidor, qué puede hacer `actor` con la tarea. */
export function permisosDeTarea(
  ctx: ContextoPermisos,
  actor: ActorTarea,
): PermisosTarea {
  const admin = esAdminDeLaTarea(actor, ctx.companyIdTarea);
  const creador = ctx.createdById != null && ctx.createdById === actor.userId;
  const enTarea = ctx.rolEnTarea != null;

  let mover: boolean;
  if (ctx.projectId == null) {
    // «Sin proyecto»: quien la creó, quien está en ella y un administrador.
    mover = creador || enTarea || admin;
  } else {
    mover =
      (ctx.rolEnProyecto != null && ctx.rolEnProyecto !== 'VIEWER') ||
      admin; // admin de ESA empresa (antes: cualquier ADMIN, aunque fuera de otra empresa)
  }
  const comentar = mover || enTarea;

  // Tarea vieja sin creador: además del administrador, un dueño del proyecto.
  const duenoDeTareaVieja =
    ctx.createdById == null &&
    ctx.projectId != null &&
    ctx.rolEnProyecto === 'OWNER';
  const editarCampos = creador || admin || duenoDeTareaVieja;

  const ver = comentar || ctx.rolEnProyecto != null || admin;
  return { ver, mover, comentar, editarCampos };
}

export const MENSAJE_SOLO_CREADOR =
  'Solo quien creó la tarea (o un administrador) puede cambiar el título, la descripción, la fecha límite, los responsables o borrarla. Tú puedes moverla de etapa, poner el avance y comentar.';

/** Mismo conjunto de personas (sin importar el orden) y mismo papel de cada una. */
export function mismosPapeles(
  a: { userId: number; role: string }[],
  b: { userId: number; role: string }[],
): boolean {
  if (a.length !== b.length) return false;
  const mapa = new Map(a.map((x) => [x.userId, x.role]));
  return b.every((x) => mapa.get(x.userId) === x.role);
}

/**
 * Lista final de personas de una tarea a partir de lo que pidió el formulario. Si una persona
 * está en las dos listas queda como Responsable. Lo que no se mande se conserva como estaba.
 */
export function papelesDeseados(
  actuales: { userId: number; role: string }[],
  responsables: number[] | undefined,
  enCopia: number[] | undefined,
): { userId: number; role: RolTarea }[] {
  const resp =
    responsables ??
    actuales.filter((a) => a.role !== ROL_EN_COPIA).map((a) => a.userId);
  const cc =
    enCopia ??
    actuales.filter((a) => a.role === ROL_EN_COPIA).map((a) => a.userId);
  const respSet = new Set(resp);
  const salida: { userId: number; role: RolTarea }[] = [...respSet].map(
    (userId) => ({ userId, role: ROL_RESPONSABLE }),
  );
  for (const userId of new Set(cc)) {
    if (!respSet.has(userId)) salida.push({ userId, role: ROL_EN_COPIA });
  }
  return salida;
}
