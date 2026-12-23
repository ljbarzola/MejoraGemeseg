import { PrismaService } from '../../../prisma/prisma.service';

/**
 * Lo que el padrón único («OpGuardia») sabe de una persona que en AsignacionGuardia aparece solo con su clave interna
 * («ID-<carpeta de Drive>»). Cumplimiento e Historial usan esto para mostrar la misma cédula que Guardias y para no
 * contar a quien ya salió.
 */
export interface DatosPadron {
  cedulaReal: string | null;
  activo: boolean;
}

export async function datosPadronPorClave(
  prisma: PrismaService,
  companyId: number,
  claves: string[],
): Promise<Map<string, DatosPadron>> {
  const salida = new Map<string, DatosPadron>();
  const unicas = Array.from(new Set(claves.filter(Boolean)));
  if (!unicas.length) return salida;
  try {
    const filas = await prisma.$queryRaw<{ clave: string | null; cedula: string | null; activo: boolean }[]>`
      SELECT "claveRrhh" AS clave, "cedula", "activo"
      FROM "OpGuardia"
      WHERE "companyId" = ${companyId} AND "claveRrhh" = ANY(${unicas}::text[])`;
    for (const f of filas) {
      if (!f.clave) continue;
      const cedula = (f.cedula ?? '').trim();
      salida.set(f.clave, {
        cedulaReal: cedula && !cedula.startsWith('ID-') ? cedula : null,
        activo: f.activo !== false,
      });
    }
  } catch {
    // Si el padrón no está disponible, las pantallas siguen con lo que ya tenían.
  }
  return salida;
}
