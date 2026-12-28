import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../../prisma/prisma.service';
import { PROVINCIAS_EC } from '../../../ventas/ubicacion.util';
import { regionDeProvincia } from './cp-region.util';

export interface EconomiaContrato {
  contratoId: number;
  lugarServicio: string | null;
  provincia: string | null;
  region: string | null;
  puestosContratados: number | null;
  horasServicio: number | null;
  armamento: string | null;
  supervisor: string | null;
  duracionMeses: number | null;
  curDevengado: number | null;
  observacion: string | null;
  baja: boolean;
  // Columnas del Excel del área (v2): cuántas armas de cada tipo lleva la orden, factura mensual, variaciones del CUR y estado del área.
  armaLetal: number | null;
  armaMovil: number | null;
  armaFogueo: number | null;
  armaTraumatica: number | null;
  sinArma: number | null;
  decomiso: number | null;
  facturaMensualArea: number | null;
  variacionEmisionCur: number | null;
  variacionDesembolso: number | null;
  estadoArea: string | null;
  /** Solo lectura: las armas del inventario de Operaciones asignadas a los puestos de esta orden (se actualiza sola al mover armas). */
  armasAsignadas?: ArmasAsignadas;
}

export interface ArmasAsignadas {
  puestos: number;
  puestosConArma: number;
  total: number;
  /** Por tipo de arma (revólver, pistola, escopeta, otra). */
  porTipo: Record<string, number>;
  /** Por clase (letal, letal móvil, traumática, fogueo, sin clasificar). */
  porClase: Record<string, number>;
}

const CAMPOS_ENTEROS = ['armaLetal', 'armaMovil', 'armaFogueo', 'armaTraumatica', 'sinArma', 'decomiso'] as const;
const ETIQUETA_ENTERO: Record<string, string> = { armaLetal: 'Arma letal', armaMovil: 'Arma móvil', armaFogueo: 'Arma de fogueo', armaTraumatica: 'Arma traumática', sinArma: 'Sin arma', decomiso: 'Decomiso' };
const CAMPOS_DECIMALES = ['facturaMensualArea', 'variacionEmisionCur', 'variacionDesembolso'] as const;
const ETIQUETA_DECIMAL: Record<string, string> = { facturaMensualArea: 'Factura mensual', variacionEmisionCur: 'Variación de emisión del CUR', variacionDesembolso: 'Variación del desembolso' };
const decimal = (v: unknown, campo: string): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < -1_000_000_000 || n > 1_000_000_000) throw new BadRequestException(`${campo}: escribe un número válido.`);
  return n;
};

export const ARMAMENTOS = ['LETAL', 'FOGUEO', 'TRAUMATICO', 'SIN_ARMA', 'MOVIL'];
export const REGIONES_VALIDAS = ['COSTA', 'SIERRA', 'AMAZONIA', 'INSULAR'];

const texto = (v: unknown, max: number): string | null => {
  if (v == null) return null;
  const t = String(v).replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
};
const entero = (v: unknown, campo: string, min: number, max: number): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new BadRequestException(`${campo}: escribe un número entero entre ${min} y ${max}.`);
  return n;
};

/** Datos de la orden de compra que el informe económico necesita (lugar, región, puestos contratados, horas, armamento, duración, CUR). */
@Injectable()
export class CPContratoEconomiaService {
  constructor(private readonly prisma: PrismaService) {}

  private async contrato(companyId: number, id: number) {
    const c = await this.prisma.cPContrato.findFirst({ where: { id, companyId }, select: { id: true } });
    if (!c) throw new NotFoundException('Contrato no encontrado');
  }

  /** Las armas de Operaciones asignadas a los puestos de la orden. Si el inventario no responde, queda en cero (nunca rompe la ficha). */
  private async armasAsignadas(companyId: number, contratoId: number): Promise<ArmasAsignadas> {
    const r: ArmasAsignadas = { puestos: 0, puestosConArma: 0, total: 0, porTipo: { REVOLVER: 0, PISTOLA: 0, ESCOPETA: 0, OTRA: 0 }, porClase: { LETAL: 0, LETAL_MOVIL: 0, TRAUMATICA: 0, FOGUEO: 0, SIN_CLASE: 0 } };
    try {
      const [{ n }] = await this.prisma.$queryRawUnsafe<{ n: number }[]>(`SELECT COUNT(*)::int AS n FROM "CPPuestoServicio" WHERE "contratoId" = $1 AND "companyId" = $2`, contratoId, companyId);
      r.puestos = Number(n) || 0;
      const filas = await this.prisma.$queryRawUnsafe<{ puestoId: number; clase: string; categoria: string | null }[]>(
        `SELECT a."puestoId", a.clase, a.categoria FROM "InvArma" a JOIN "CPPuestoServicio" p ON p.id = a."puestoId"
          WHERE p."contratoId" = $1 AND p."companyId" = $2 AND a."companyId" = $2 AND a.estado <> 'BAJA'`,
        contratoId, companyId,
      );
      const conArma = new Set<number>();
      for (const f of filas) {
        conArma.add(f.puestoId);
        r.total += 1;
        r.porTipo[f.clase in r.porTipo ? f.clase : 'OTRA'] += 1;
        r.porClase[f.categoria && f.categoria in r.porClase ? f.categoria : 'SIN_CLASE'] += 1;
      }
      r.puestosConArma = conArma.size;
    } catch {
      /* sin inventario: se muestra en cero */
    }
    return r;
  }

  async obtener(companyId: number, contratoId: number): Promise<EconomiaContrato> {
    await this.contrato(companyId, contratoId);
    const filas = await this.prisma.$queryRawUnsafe<any[]>(`SELECT * FROM "CPContratoEconomia" WHERE "contratoId" = $1 AND "companyId" = $2`, contratoId, companyId);
    const f = filas[0];
    return {
      contratoId,
      lugarServicio: f?.lugarServicio ?? null,
      provincia: f?.provincia ?? null,
      region: f?.region ?? null,
      puestosContratados: f?.puestosContratados ?? null,
      horasServicio: f?.horasServicio ?? null,
      armamento: f?.armamento ?? null,
      supervisor: f?.supervisor ?? null,
      duracionMeses: f?.duracionMeses ?? null,
      curDevengado: f?.curDevengado ?? null,
      observacion: f?.observacion ?? null,
      baja: !!f?.baja,
      armaLetal: f?.armaLetal ?? null,
      armaMovil: f?.armaMovil ?? null,
      armaFogueo: f?.armaFogueo ?? null,
      armaTraumatica: f?.armaTraumatica ?? null,
      sinArma: f?.sinArma ?? null,
      decomiso: f?.decomiso ?? null,
      facturaMensualArea: f?.facturaMensualArea ?? null,
      variacionEmisionCur: f?.variacionEmisionCur ?? null,
      variacionDesembolso: f?.variacionDesembolso ?? null,
      estadoArea: f?.estadoArea ?? null,
      armasAsignadas: await this.armasAsignadas(companyId, contratoId),
    };
  }

  async guardar(companyId: number, contratoId: number, dto: Partial<Record<keyof EconomiaContrato, unknown>>): Promise<EconomiaContrato> {
    await this.contrato(companyId, contratoId);
    const provincia = texto(dto.provincia, 60);
    if (provincia && !PROVINCIAS_EC.some((p) => p.nombre === provincia)) throw new BadRequestException(`«${provincia}» no es una provincia de Ecuador.`);
    let region = texto(dto.region, 20);
    if (region && !REGIONES_VALIDAS.includes(region)) throw new BadRequestException('La región no es válida.');
    if (!region && provincia) region = regionDeProvincia(provincia);
    const armamento = texto(dto.armamento, 20);
    if (armamento && !ARMAMENTOS.includes(armamento)) throw new BadRequestException('El armamento no es válido.');
    const valores = [
      texto(dto.lugarServicio, 80), provincia, region,
      entero(dto.puestosContratados, 'Puestos contratados', 0, 999), entero(dto.horasServicio, 'Horas del servicio', 1, 24), armamento,
      texto(dto.supervisor, 200), entero(dto.duracionMeses, 'Duración (meses)', 1, 120), entero(dto.curDevengado, 'CUR devengados', 0, 120),
      texto(dto.observacion, 500), !!dto.baja,
    ];
    await this.prisma.$executeRawUnsafe(
      `INSERT INTO "CPContratoEconomia" ("contratoId","companyId","lugarServicio","provincia","region","puestosContratados","horasServicio","armamento","supervisor","duracionMeses","curDevengado","observacion","baja","origen")
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'MANUAL')
       ON CONFLICT ("contratoId") DO UPDATE SET "lugarServicio"=EXCLUDED."lugarServicio","provincia"=EXCLUDED."provincia","region"=EXCLUDED."region","puestosContratados"=EXCLUDED."puestosContratados",
         "horasServicio"=EXCLUDED."horasServicio","armamento"=EXCLUDED."armamento","supervisor"=EXCLUDED."supervisor","duracionMeses"=EXCLUDED."duracionMeses","curDevengado"=EXCLUDED."curDevengado",
         "observacion"=EXCLUDED."observacion","baja"=EXCLUDED."baja","updatedAt"=now()`,
      contratoId, companyId, ...valores,
    );
    // Las columnas nuevas solo se tocan si vienen en la petición: un cliente viejo que no las envía no borra lo que ya cargó el Excel.
    const extra: [string, unknown][] = [];
    for (const c of CAMPOS_ENTEROS) if (c in dto) extra.push([c, entero(dto[c], ETIQUETA_ENTERO[c], 0, 9999)]);
    for (const c of CAMPOS_DECIMALES) if (c in dto) extra.push([c, decimal(dto[c], ETIQUETA_DECIMAL[c])]);
    if ('estadoArea' in dto) extra.push(['estadoArea', texto(dto.estadoArea, 80)]);
    if (extra.length) {
      await this.prisma.$executeRawUnsafe(
        `UPDATE "CPContratoEconomia" SET ${extra.map(([c], i) => `"${c}" = $${i + 3}`).join(', ')} WHERE "contratoId" = $1 AND "companyId" = $2`,
        contratoId, companyId, ...extra.map(([, v]) => v),
      );
    }
    return this.obtener(companyId, contratoId);
  }
}
