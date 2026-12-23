import { BadRequestException } from '@nestjs/common';
import { regionDeProvincia } from '../dashboard/economista/cp-region.util';
import { esMesValido, periodosDeOrden } from './cp-cobros.util';

/** Lo mínimo de PrismaService que usa este archivo (así sirve con una transacción y se prueba con un simulacro). */
export interface DbCrudo {
  $queryRawUnsafe<T = unknown>(sql: string, ...valores: unknown[]): Promise<T>;
}

export interface FilaOrdenCobro {
  id: number;
  numero: string;
  estado: string;
  objeto: string | null;
  fechaInicio: Date;
  fechaFin: Date;
  valorTotal: number | null;
  diaCorte: number | null;
  entidadId: number;
  entidad: string;
  tipoEntidad: string;
  provinciaEntidad: string | null;
  provincia: string | null;
  region: string | null;
  duracionMeses: number | null;
  baja: boolean;
}

const dia = (d: Date) => d.toISOString().slice(0, 10);
const esRelleno = (numero: string, objeto: string | null) => /^POR COMPLETAR/i.test(numero) || /fechas provisionales/i.test(objeto ?? '');

/** Órdenes de la empresa con lo que hace falta para armar sus meses (excluye entidades archivadas). */
export async function cargarOrdenes(db: DbCrudo, companyId: number, contratoId?: number | null) {
  const filas = await db.$queryRawUnsafe<FilaOrdenCobro[]>(
    `SELECT c.id, c.numero, c.estado, c.objeto, c."fechaInicio", c."fechaFin", c."valorTotal", c."diaCorte",
            c."entidadId", e.nombre AS entidad, e.tipo AS "tipoEntidad", e.provincia AS "provinciaEntidad",
            x.provincia, x.region, x."duracionMeses", COALESCE(x.baja, false) AS baja
       FROM "CPContrato" c
       JOIN "CPEntidadPublica" e ON e.id = c."entidadId"
       LEFT JOIN "CPContratoEconomia" x ON x."contratoId" = c.id
      WHERE c."companyId" = $1 AND e.archivada = false AND ($2::int IS NULL OR c.id = $2::int)
      ORDER BY e.nombre, c.numero`,
    companyId,
    contratoId ?? null,
  );
  return filas.map((f) => {
    const relleno = esRelleno(f.numero, f.objeto);
    return {
      ...f,
      relleno,
      region: f.region ?? regionDeProvincia(f.provincia ?? f.provinciaEntidad),
      provincia: f.provincia ?? f.provinciaEntidad,
    };
  });
}

/**
 * Fechas efectivas de una orden: una orden cerrada a mano antes de su fin deja de contar desde hoy. Una orden sin fechas reales
 * («por completar»: número «POR COMPLETAR…» u objeto «fechas provisionales») devuelve null en las dos: sus fechas guardadas son de
 * relleno y `periodosDeOrden` no arma meses con ellas.
 */
export function fechasEfectivas(f: Pick<FilaOrdenCobro, 'estado' | 'fechaInicio' | 'fechaFin'> & { relleno?: boolean }, hoy: string): { inicio: string | null; fin: string | null } {
  if (f.relleno) return { inicio: null, fin: null };
  const fin = dia(new Date(f.fechaFin));
  return { inicio: dia(new Date(f.fechaInicio)), fin: f.estado === 'FINALIZADO' && fin > hoy ? hoy : fin };
}

/**
 * Valida que una factura se ligue a una orden y un mes que existen (para Contabilidad). Devuelve null si no se pidió ligar.
 * Siempre por ids: la orden debe ser de la empresa y el mes uno de los de la orden.
 */
export async function validarLigaOrden(
  db: DbCrudo,
  companyId: number,
  contratoId: unknown,
  mes: unknown,
  hoy: string,
): Promise<{ contratoId: number; mes: string } | null> {
  const sinId = contratoId === undefined || contratoId === null || contratoId === '';
  const sinMes = mes === undefined || mes === null || mes === '';
  if (sinId && sinMes) return null;
  if (sinId || sinMes) throw new BadRequestException('Para ligar la factura a una orden elige la orden y el mes que cubre.');
  const id = Number(contratoId);
  if (!Number.isInteger(id) || id <= 0) throw new BadRequestException('La orden elegida no es válida.');
  if (!esMesValido(mes)) throw new BadRequestException('El mes elegido no es válido.');
  const [orden] = await cargarOrdenes(db, companyId, id);
  if (!orden) throw new BadRequestException('La orden elegida ya no existe.');
  if (orden.relleno) throw new BadRequestException('Esa orden todavía no tiene fechas reales: completa sus datos antes de ligarle una factura.');
  const { inicio, fin } = fechasEfectivas(orden, hoy);
  if (!periodosDeOrden({ inicio, fin, diaCorte: orden.diaCorte }, hoy, true).some((p) => p.mes === mes)) {
    throw new BadRequestException('Ese mes no pertenece a la vigencia de la orden elegida.');
  }
  return { contratoId: id, mes };
}
