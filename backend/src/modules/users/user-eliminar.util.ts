/**
 * «Eliminar» un usuario de verdad (2026-12-29, Leidy: desactivar es temporal, eliminar es definitivo).
 *
 * - Sin historial → se borra la fila.
 * - Con historial (tareas, contratos, cotizaciones, bitácoras…) → no se puede borrar sin dejar registros huérfanos o
 *   arrastrarlos en cascada, así que queda «eliminado»: sin acceso, oculto de las listas y con el correo liberado.
 *
 * Qué cuenta como historial se decide mirando la BASE, no una lista a mano: hay ~70 tablas creadas al arrancar y la
 * mayoría guarda el id del usuario SIN clave foránea («creadoPor», «decididoPorId», «userId»…). Una lista escrita a
 * mano se quedaría vieja con la primera tabla nueva. Se revisan:
 *  1) todas las claves foráneas declaradas hacia "User"(id);
 *  2) toda columna entera (o arreglo de enteros) cuyo nombre es de persona (`NOMBRE_DE_PERSONA`).
 * Ante la duda cuenta como historial: el peor caso es conservar la fila (eliminado suave), nunca perder datos.
 */

/** Datos propios de la cuenta, sin valor para nadie más: se borran con ella. */
export const TABLAS_PERSONALES = new Set([
  'UserPermission',
  'UserPreference',
  'PasswordResetCode',
  'UserSessionCutoff',
  'Notification',
  'UserAgent',
]);

/**
 * Nombres de columna que guardan el id de un usuario: userId, usuarioId, supervisorUserId, creadoPor, decididoPorId,
 * proveedorAsignadoBy, responsableIds, asignadoA… («personaId» queda fuera: casi siempre es una ficha de RRHH).
 */
export const NOMBRE_DE_PERSONA =
  /(user_?id|usuario_?id|por_?id|por|by|by_?id|responsable_?ids?|asignado_?a|autor_?id|creador_?id)$/i;

export interface RefUsuario {
  tabla: string;
  columna: string;
  esArreglo: boolean;
}

export interface UsoHistorial {
  tabla: string;
  columna: string;
  n: number;
}

/** El mínimo de Prisma que se usa aquí (así el spec no necesita un PrismaService entero). */
export interface PrismaCrudo {
  $queryRawUnsafe<T = unknown>(sql: string, ...valores: unknown[]): Promise<T>;
}

const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** Columnas de toda la base que apuntan (o parecen apuntar) a un usuario. */
export async function columnasQueApuntanAUsuarios(prisma: PrismaCrudo): Promise<RefUsuario[]> {
  const declaradas = await prisma.$queryRawUnsafe<{ tabla: string; columna: string; udt: string }[]>(
    `SELECT cl.relname AS tabla, a.attname AS columna, t.typname AS udt
       FROM pg_constraint c
       JOIN pg_class cl ON cl.oid = c.conrelid
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
       JOIN pg_type t ON t.oid = a.atttypid
      WHERE c.contype = 'f' AND c.confrelid = '"User"'::regclass`,
  );
  const enteras = await prisma.$queryRawUnsafe<{ tabla: string; columna: string; udt: string }[]>(
    `SELECT table_name AS tabla, column_name AS columna, udt_name AS udt
       FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name <> 'User'
        AND udt_name IN ('int4', 'int8', '_int4', '_int8')`,
  );
  const vistas = new Map<string, RefUsuario>();
  const poner = (f: { tabla: string; columna: string; udt: string }) => {
    const k = `${f.tabla}.${f.columna}`;
    if (!vistas.has(k)) vistas.set(k, { tabla: f.tabla, columna: f.columna, esArreglo: f.udt.startsWith('_') });
  };
  (declaradas ?? []).forEach(poner);
  (enteras ?? []).filter((f) => NOMBRE_DE_PERSONA.test(f.columna)).forEach(poner);
  return [...vistas.values()];
}

/** En qué tablas aparece el usuario (solo las que no son datos personales de la cuenta). Una sola consulta. */
export async function historialDe(prisma: PrismaCrudo, userId: number, refs: RefUsuario[]): Promise<UsoHistorial[]> {
  const ajenas = refs.filter((r) => !TABLAS_PERSONALES.has(r.tabla));
  if (ajenas.length === 0) return [];
  const partes = ajenas.map(
    (r, i) =>
      `SELECT ${i} AS i, (SELECT COUNT(*)::int FROM ${ident(r.tabla)} WHERE ${
        r.esArreglo ? `$1::int = ANY (${ident(r.columna)})` : `${ident(r.columna)} = $1::int`
      }) AS n`,
  );
  const filas = await prisma.$queryRawUnsafe<{ i: number; n: number }[]>(partes.join('\nUNION ALL\n'), userId);
  return (filas ?? [])
    .filter((f) => Number(f.n) > 0)
    .map((f) => ({ tabla: ajenas[Number(f.i)].tabla, columna: ajenas[Number(f.i)].columna, n: Number(f.n) }));
}

/** Borra los datos personales de la cuenta (permisos, preferencias, avisos…) antes de borrar la fila. */
export function sqlBorrarPersonales(refs: RefUsuario[]): string[] {
  return refs
    .filter((r) => TABLAS_PERSONALES.has(r.tabla) && !r.esArreglo)
    .map((r) => `DELETE FROM ${ident(r.tabla)} WHERE ${ident(r.columna)} = $1::int`);
}

/** Correo que deja libre el original para crear otra cuenta, sin chocar con el índice único. */
export function correoEliminado(id: number, email: string): string {
  return `eliminado-${id}-${email}`;
}
