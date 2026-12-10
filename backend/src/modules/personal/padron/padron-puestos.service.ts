import { Injectable, InternalServerErrorException, Logger } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { provinciaDeNombreEntidad } from '../utils/entidad-folder-format.util';

const SIN_PROVINCIA = 'Sin provincia';
const SIN_SECTOR = 'Sin sector';
const TURNOS: { clave: string; etiqueta: string }[] = [
  { clave: '8H', etiqueta: '8 horas' },
  { clave: '12H', etiqueta: '12 horas' },
  { clave: '24H', etiqueta: '24 horas' },
];

interface FilaPuestoBd {
  puestoId: number;
  puesto: string;
  tipoTurno: string;
  requeridos: number;
  contratoId: number;
  contrato: string;
  entidadId: number;
  entidad: string;
  tipo: string;
  /** Sector de la entidad (Ministerio, GAD, Salud, Industria…); null si no se indicó. */
  sector: string | null;
  provincia: string | null;
  asignados: number;
}

export interface Cobertura {
  puestos: number;
  requeridos: number;
  asignados: number;
  /** Guardias que faltan para cubrir (nunca negativo). */
  faltan: number;
}

const vacio = (): Cobertura => ({ puestos: 0, requeridos: 0, asignados: 0, faltan: 0 });
function sumar(c: Cobertura, p: { requeridos: number; asignados: number }) {
  c.puestos++;
  c.requeridos += p.requeridos;
  c.asignados += p.asignados;
  c.faltan += Math.max(0, p.requeridos - p.asignados);
}

/**
 * Reparto de PUESTOS para el Dashboard de RRHH (2026-12-10): los puestos de servicio de los contratos ACTIVOS (Operaciones /
 * Contratación Pública) por provincia, contrato o entidad, tipo de turno y tipo de negocio, con los guardias que requieren
 * frente a los asignados. No es un reparto de personas. Solo lee la base de datos.
 *
 * «Asignados» = guardias puestos en el puesto (`CPPuestoGuardia`) que siguen activos en el padrón (si la cédula no está en
 * el padrón, se cuenta: no se sabe que haya salido).
 */
@Injectable()
export class PadronPuestosService {
  private readonly logger = new Logger(PadronPuestosService.name);

  constructor(private readonly prisma: PrismaService) {}

  async reparto(companyId: number) {
    try {
      const filas = await this.prisma.$queryRaw<FilaPuestoBd[]>`
        SELECT ps."id" AS "puestoId", ps."nombre" AS "puesto", ps."tipoTurno", ps."cantidadGuardias"::int AS "requeridos",
               ct."id" AS "contratoId", ct."numero" AS "contrato", e."id" AS "entidadId", e."nombre" AS "entidad", e."tipo", e."sector", e."provincia",
               (SELECT count(*)::int FROM "CPPuestoGuardia" pg
                 WHERE pg."puestoId" = ps."id"
                   AND NOT EXISTS (SELECT 1 FROM "OpGuardia" g WHERE g."companyId" = ps."companyId" AND g."activo" = false
                                    AND (g."cedula" = pg."cedula" OR g."claveRrhh" = pg."cedula"))) AS "asignados"
          FROM "CPPuestoServicio" ps
          JOIN "CPContrato" ct ON ct."id" = ps."contratoId"
          JOIN "CPEntidadPublica" e ON e."id" = ct."entidadId"
         WHERE ps."companyId" = ${companyId} AND ct."estado" = 'ACTIVO' AND e."archivada" = false
         ORDER BY e."nombre", ct."numero", ps."nombre"`;

      const detalle = filas.map((f) => {
        const provincia = f.provincia || provinciaDeNombreEntidad(f.entidad) || SIN_PROVINCIA;
        return { ...f, provincia, sector: f.sector?.trim() || SIN_SECTOR, faltan: Math.max(0, f.requeridos - f.asignados) };
      });

      const total = vacio();
      const porTurno = new Map<string, Cobertura>(TURNOS.map((t) => [t.clave, vacio()]));
      const porProvincia = new Map<string, Cobertura & { turnos: Record<string, Cobertura> }>();
      const porContrato = new Map<number, Cobertura & { contratoId: number; contrato: string; entidad: string; tipo: string; provincia: string }>();
      const porEntidad = new Map<number, Cobertura & { entidadId: number; entidad: string; tipo: string; provincia: string; contratos: Set<number> }>();
      const porSector = new Map<string, Cobertura>();
      const porNegocio = new Map<string, Cobertura>([['PUBLICA', vacio()], ['PRIVADA', vacio()]]);
      let cubiertos = 0;
      let sinGuardia = 0;
      let sobran = 0;

      for (const p of detalle) {
        sumar(total, p);
        if (p.asignados >= p.requeridos) cubiertos++;
        if (p.asignados === 0) sinGuardia++;
        sobran += Math.max(0, p.asignados - p.requeridos);
        const clave = porTurno.has(p.tipoTurno) ? p.tipoTurno : 'OTRO';
        if (!porTurno.has(clave)) porTurno.set(clave, vacio());
        sumar(porTurno.get(clave)!, p);
        const prov = porProvincia.get(p.provincia) ?? { ...vacio(), turnos: {} };
        sumar(prov, p);
        sumar((prov.turnos[clave] ??= vacio()), p);
        porProvincia.set(p.provincia, prov);
        const ct = porContrato.get(p.contratoId) ?? { ...vacio(), contratoId: p.contratoId, contrato: p.contrato, entidad: p.entidad, tipo: p.tipo, provincia: p.provincia };
        sumar(ct, p);
        porContrato.set(p.contratoId, ct);
        const en = porEntidad.get(p.entidadId) ?? { ...vacio(), entidadId: p.entidadId, entidad: p.entidad, tipo: p.tipo, provincia: p.provincia, contratos: new Set<number>() };
        sumar(en, p);
        en.contratos.add(p.contratoId);
        porEntidad.set(p.entidadId, en);
        sumar(porSector.get(p.sector) ?? porSector.set(p.sector, vacio()).get(p.sector)!, p);
        const neg = porNegocio.get(p.tipo === 'PRIVADA' ? 'PRIVADA' : 'PUBLICA')!;
        sumar(neg, p);
      }

      const orden = <T extends Cobertura>(a: T, b: T) => b.requeridos - a.requeridos || b.puestos - a.puestos;
      return {
        generadaEn: new Date().toISOString(),
        resumen: {
          puestos: total.puestos,
          contratos: porContrato.size,
          entidades: porEntidad.size,
          guardiasRequeridos: total.requeridos,
          guardiasAsignados: total.asignados,
          faltan: total.faltan,
          sobran,
          puestosCubiertos: cubiertos,
          puestosIncompletos: total.puestos - cubiertos,
          puestosSinGuardia: sinGuardia,
          /** % de los guardias requeridos que ya están asignados (tope 100), o null si no hay puestos. */
          porcentajeCobertura: total.requeridos ? Math.round((Math.min(total.asignados, total.requeridos) / total.requeridos) * 1000) / 10 : null,
        },
        porTurno: [...porTurno.entries()]
          .filter(([k, v]) => TURNOS.some((t) => t.clave === k) || v.puestos > 0)
          .map(([k, v]) => ({ tipoTurno: k, etiqueta: TURNOS.find((t) => t.clave === k)?.etiqueta ?? 'Otro turno', ...v })),
        porTipoNegocio: [...porNegocio.entries()].map(([k, v]) => ({ clave: k, etiqueta: k === 'PRIVADA' ? 'Privado' : 'Público', ...v })),
        // Por sector de la entidad: `guardias` = guardias asignados (los que ya están en puestos de ese sector).
        porSector: [...porSector.entries()]
          .map(([sector, v]) => ({ sector, puestos: v.puestos, guardias: v.asignados, requeridos: v.requeridos, asignados: v.asignados, faltan: v.faltan }))
          .sort((a, b) => (a.sector === SIN_SECTOR ? 1 : b.sector === SIN_SECTOR ? -1 : b.requeridos - a.requeridos || b.puestos - a.puestos)),
        porProvincia: [...porProvincia.entries()]
          .map(([k, v]) => ({ clave: k, etiqueta: k, ...v }))
          .sort((a, b) => (a.clave === SIN_PROVINCIA ? 1 : b.clave === SIN_PROVINCIA ? -1 : orden(a, b))),
        porContrato: [...porContrato.values()].sort(orden),
        porEntidad: [...porEntidad.values()].map(({ contratos, ...r }) => ({ ...r, contratos: contratos.size })).sort(orden),
        detalle: detalle.map((p) => ({
          puestoId: p.puestoId,
          puesto: p.puesto,
          contratoId: p.contratoId,
          contrato: p.contrato,
          entidad: p.entidad,
          tipo: p.tipo,
          sector: p.sector,
          provincia: p.provincia,
          tipoTurno: p.tipoTurno,
          requeridos: p.requeridos,
          asignados: p.asignados,
          faltan: p.faltan,
        })),
      };
    } catch (err) {
      this.logger.error(`reparto de puestos: ${(err as Error).message}`);
      throw new InternalServerErrorException('No se pudo armar el reparto de puestos. Inténtalo de nuevo.');
    }
  }
}
