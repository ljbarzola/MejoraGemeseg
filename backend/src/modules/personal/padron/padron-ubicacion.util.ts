import { PrismaService } from '../../../prisma/prisma.service';
import { provinciaDeNombreEntidad } from '../utils/entidad-folder-format.util';

/**
 * Dónde trabaja una persona según OPERACIONES (2026-12-10): el puesto (`CPPuestoGuardia`) de un contrato ACTIVO, con la entidad,
 * el contrato y el tipo público/privado de esa entidad. Es la asignación que RRHH muestra (franja de Guardias, columna Entidad,
 * filtros y Dashboard); la tabla vieja de asignaciones por carpeta de Drive (`AsignacionGuardia`) solo es respaldo y no se toca.
 * Solo lee la base de datos.
 */
export interface UbicacionPuesto {
  /** Clave con la que Operaciones guarda a la persona en el puesto (la cédula o la clave interna). */
  clave: string;
  /** Id de la asignación (fila de CPPuestoGuardia): con él se la quita desde la ficha. */
  asignacionId: number;
  puestoId: number;
  puesto: string;
  contratoId: number;
  contrato: string;
  entidadId: number;
  entidad: string;
  tipo: 'PUBLICA' | 'PRIVADA';
  sector: string | null;
  /** Provincia de la entidad (su campo o, si no, la que encabeza su nombre). */
  provincia: string | null;
  /** Cantón de la entidad (null si no lo tiene cargado). */
  canton: string | null;
}

interface FilaBd {
  clave: string;
  asignacionId: number;
  puestoId: number;
  puesto: string;
  contratoId: number;
  contrato: string;
  entidadId: number;
  entidad: string;
  tipo: string | null;
  sector: string | null;
  provincia: string | null;
  canton: string | null;
}

/** Puestos de contratos ACTIVOS por clave de persona (en el orden en que se la puso en cada puesto). */
export async function cargarUbicacionesPuesto(prisma: PrismaService, companyId: number): Promise<Map<string, UbicacionPuesto[]>> {
  const filas = await prisma.$queryRaw<FilaBd[]>`
    SELECT pg."cedula" AS "clave", pg."id" AS "asignacionId", ps."id" AS "puestoId", ps."nombre" AS "puesto", ct."id" AS "contratoId", ct."numero" AS "contrato",
           e."id" AS "entidadId", e."nombre" AS "entidad", e."tipo", e."sector", e."provincia", e."canton"
      FROM "CPPuestoGuardia" pg
      JOIN "CPPuestoServicio" ps ON ps."id" = pg."puestoId"
      JOIN "CPContrato" ct ON ct."id" = ps."contratoId"
      JOIN "CPEntidadPublica" e ON e."id" = ct."entidadId"
     WHERE ps."companyId" = ${companyId} AND ct."estado" = 'ACTIVO' AND e."archivada" = false
     ORDER BY pg."id"`;
  const mapa = new Map<string, UbicacionPuesto[]>();
  for (const f of filas) {
    const u: UbicacionPuesto = {
      clave: f.clave,
      asignacionId: f.asignacionId,
      puestoId: f.puestoId,
      puesto: f.puesto,
      contratoId: f.contratoId,
      contrato: f.contrato,
      entidadId: f.entidadId,
      entidad: f.entidad,
      tipo: f.tipo === 'PRIVADA' ? 'PRIVADA' : 'PUBLICA',
      sector: f.sector?.trim() || null,
      provincia: f.provincia?.trim() || provinciaDeNombreEntidad(f.entidad),
      canton: f.canton?.trim() || null,
    };
    mapa.set(f.clave, [...(mapa.get(f.clave) ?? []), u]);
  }
  return mapa;
}

/** Los puestos de una persona (por su clave de RRHH y por su cédula), sin repetir el mismo puesto. */
export function ubicacionesDe(mapa: Map<string, UbicacionPuesto[]>, claves: (string | null | undefined)[]): UbicacionPuesto[] {
  const vistos = new Set<number>();
  const salida: UbicacionPuesto[] = [];
  for (const k of claves) {
    if (!k) continue;
    for (const u of mapa.get(k) ?? []) {
      if (vistos.has(u.puestoId)) continue;
      vistos.add(u.puestoId);
      salida.push(u);
    }
  }
  return salida;
}
