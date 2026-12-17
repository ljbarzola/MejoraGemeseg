import { hoyEcuador } from '../../bitacora/bitacora-fecha.util';
import { asegurarEsquemaContabilidad } from '../../contabilidad/emisores.schema';
import { MIGRACION_DATOS_DDL, SQL_MARCAR_MIGRACION } from '../../permissions/operaciones-seccion.schema';
import { cargarOrdenes, fechasEfectivas, type DbCrudo } from './cp-cobros.liga';
import { CP_COBROS_DDL, MIGRACION_CUR_MESES } from './cp-cobros.schema';
import { mesesDeCurAntiguo, periodosDeOrden } from './cp-cobros.util';

interface PrismaMigracion extends DbCrudo {
  $executeRawUnsafe(sql: string, ...valores: unknown[]): Promise<number>;
}

/** Crea lo que necesita el seguimiento (las tablas de Contabilidad primero, porque la factura recibe dos columnas). */
export async function asegurarEsquemaCobros(prisma: PrismaMigracion) {
  await asegurarEsquemaContabilidad(prisma as never);
  for (const sql of CP_COBROS_DDL) await prisma.$executeRawUnsafe(sql);
}

/**
 * UNA SOLA VEZ: el antiguo «CUR registrados = N» de cada orden (`CPContratoEconomia.curDevengado`) pasa a ser N meses con CUR
 * emitido: los primeros N meses de la orden, sin número ni fecha y marcados «por confirmar». El campo viejo NO se borra ni se
 * cambia. Solo inserta (`ON CONFLICT DO NOTHING`): nunca pisa un CUR ya registrado. Devuelve cuántos meses creó.
 * Si la tabla de datos de la orden aún no existe, no marca nada y lo reintenta en el siguiente arranque.
 */
export async function convertirCurAntiguo(prisma: PrismaMigracion): Promise<number> {
  await prisma.$executeRawUnsafe(MIGRACION_DATOS_DDL);
  const [{ existe }] = await prisma.$queryRawUnsafe<{ existe: boolean }[]>(`SELECT to_regclass('"CPContratoEconomia"') IS NOT NULL AS existe`);
  if (!existe) return 0;
  const [{ hecha }] = await prisma.$queryRawUnsafe<{ hecha: boolean }[]>(`SELECT EXISTS (SELECT 1 FROM "MigracionDatos" WHERE clave = $1) AS hecha`, MIGRACION_CUR_MESES);
  if (hecha) return 0;
  const hoy = hoyEcuador();
  const conCur = await prisma.$queryRawUnsafe<{ contratoId: number; companyId: number; curDevengado: number }[]>(
    `SELECT x."contratoId", c."companyId", x."curDevengado" FROM "CPContratoEconomia" x JOIN "CPContrato" c ON c.id = x."contratoId"
      WHERE x."curDevengado" IS NOT NULL AND x."curDevengado" > 0`,
  );
  let creados = 0;
  for (const f of conCur) {
    const [o] = await cargarOrdenes(prisma, f.companyId, f.contratoId);
    if (!o || o.relleno) continue;
    const { inicio, fin } = fechasEfectivas(o, hoy);
    const meses = mesesDeCurAntiguo(periodosDeOrden({ inicio, fin, diaCorte: o.diaCorte }, hoy, true), f.curDevengado);
    for (const mes of meses) {
      creados += await prisma.$executeRawUnsafe(
        `INSERT INTO "CPCobroMes" ("contratoId", mes, "companyId", "porConfirmar") VALUES ($1, $2, $3, true) ON CONFLICT ("contratoId", mes) DO NOTHING`,
        f.contratoId, mes, f.companyId,
      );
    }
  }
  await prisma.$executeRawUnsafe(SQL_MARCAR_MIGRACION, MIGRACION_CUR_MESES);
  return creados;
}
