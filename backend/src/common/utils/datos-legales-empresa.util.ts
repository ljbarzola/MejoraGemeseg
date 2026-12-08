import { Logger } from '@nestjs/common';

/** Lo mínimo de Prisma que hace falta (así sirve tanto el servicio real como un mock en pruebas). */
interface PrismaConQueryRaw {
  $queryRaw<T = unknown>(
    query: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T>;
}

export interface DatosSriEmpresa {
  razonSocial: string;
  ruc: string;
}

const logger = new Logger('DatosLegalesEmpresa');

/**
 * Razón social y RUC que la empresa ya escribió en Contabilidad → Facturación electrónica (tabla
 * `ContabSriConfig`). Se usan como respaldo en los documentos de RRHH para no pedir el mismo dato dos
 * veces. La tabla la crea Contabilidad al arrancar: si no existe (o falla la lectura) se devuelve vacío
 * y el documento sigue como si no hubiera nada, sin avisos.
 */
export async function leerDatosSriEmpresa(
  prisma: PrismaConQueryRaw,
  companyId: number,
): Promise<DatosSriEmpresa> {
  try {
    const [existe] = await prisma.$queryRaw<{ t: string | null }[]>`
      SELECT to_regclass('"ContabSriConfig"')::text AS t`;
    if (!existe?.t) return { razonSocial: '', ruc: '' };
    const [fila] = await prisma.$queryRaw<
      { razonSocial: string | null; ruc: string | null }[]
    >`
      SELECT "razonSocial", "ruc" FROM "ContabSriConfig" WHERE "companyId" = ${companyId}`;
    return {
      razonSocial: (fila?.razonSocial || '').trim(),
      ruc: (fila?.ruc || '').trim(),
    };
  } catch (err) {
    logger.warn(
      `No se pudieron leer los datos de facturación de la empresa ${companyId}: ${(err as Error).message}`,
    );
    return { razonSocial: '', ruc: '' };
  }
}
