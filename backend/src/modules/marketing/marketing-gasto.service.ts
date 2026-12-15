import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import {
  MAX_PIEZAS_POR_TANDA,
  MODELO_IMAGEN,
  MODELO_VIDEO,
  PORCENTAJE_AVISO,
  TOPE_IMAGENES_DIA,
  TOPE_VIDEOS_DIA,
} from './marketing-ia.const';

/**
 * Control de gasto de la IA de Marketing (M-163). Solo cuenta lo que cuesta de verdad: cada imagen o video
 * generado. NO llama a ninguna IA: lee el registro propio (`MarketingGasto`) y los precios que Sistemas
 * escribe en `IaPrecioModelo`; si ahí no hay precio, usa el costo estimado que la empresa escribe en
 * Configuración. Sin ninguno de los dos no se inventa un precio: se muestran las unidades y no se mide en dólares.
 */

export type TipoGasto = 'imagen' | 'video';

export interface CostoUnidad {
  costo: number | null;
  /** SISTEMAS = precio cargado en Sistemas; CONFIGURACION = costo estimado escrito en Marketing. */
  origen: 'SISTEMAS' | 'CONFIGURACION' | null;
  modelo: string;
}

export interface MedidorGasto {
  gastado: number;
  /** Unidades sin precio conocido (no suman al gasto en dólares). */
  unidadesImagen: number;
  unidadesVideo: number;
  limite: number | null;
  porcentaje: number | null;
  /** SIN_LIMITE | NORMAL | AVISO | BLOQUEADO */
  estado: 'SIN_LIMITE' | 'NORMAL' | 'AVISO' | 'BLOQUEADO';
  /** Hay unidades gastadas pero no se conoce su precio: el gasto en dólares queda incompleto. */
  incompleto: boolean;
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const redondear = (n: number) => Math.round(n * 100) / 100;

@Injectable()
export class MarketingGastoService {
  private readonly logger = new Logger(MarketingGastoService.name);

  constructor(private readonly prisma: PrismaService) {}

  // ───────────────────────── Costos por unidad ─────────────────────────

  async costosUnidad(companyId: number): Promise<{ imagen: CostoUnidad; video: CostoUnidad }> {
    const precios = await this.prisma
      .$queryRaw<Array<{ modelo: string; porUnidad: number | null }>>`
        SELECT "modelo", "porUnidad"::float8 AS "porUnidad" FROM "IaPrecioModelo"
        WHERE "modelo" IN (${MODELO_IMAGEN}, ${MODELO_VIDEO})
      `
      .catch(() => [] as Array<{ modelo: string; porUnidad: number | null }>);
    const ajustes = await this.prisma.$queryRaw<Array<{ costoImagen: number | null; costoVideo: number | null }>>`
      SELECT "costoImagen"::float8 AS "costoImagen", "costoVideo"::float8 AS "costoVideo"
      FROM "MarketingSetting" WHERE "companyId" = ${companyId} LIMIT 1
    `;
    const de = (modelo: string, respaldo: number | null): CostoUnidad => {
      const sistemas = num(precios.find((p) => p.modelo === modelo)?.porUnidad);
      if (sistemas !== null) return { costo: sistemas, origen: 'SISTEMAS', modelo };
      if (respaldo !== null) return { costo: respaldo, origen: 'CONFIGURACION', modelo };
      return { costo: null, origen: null, modelo };
    };
    return {
      imagen: de(MODELO_IMAGEN, num(ajustes[0]?.costoImagen)),
      video: de(MODELO_VIDEO, num(ajustes[0]?.costoVideo)),
    };
  }

  // ───────────────────────── Medidores ─────────────────────────

  private medir(
    imagenes: number,
    videos: number,
    costos: { imagen: CostoUnidad; video: CostoUnidad },
    limite: number | null,
  ): MedidorGasto {
    let gastado = 0;
    let incompleto = false;
    if (imagenes > 0) {
      if (costos.imagen.costo === null) incompleto = true;
      else gastado += imagenes * costos.imagen.costo;
    }
    if (videos > 0) {
      if (costos.video.costo === null) incompleto = true;
      else gastado += videos * costos.video.costo;
    }
    gastado = redondear(gastado);
    const porcentaje = limite && limite > 0 ? Math.round((gastado / limite) * 100) : null;
    let estado: MedidorGasto['estado'] = 'SIN_LIMITE';
    if (limite !== null && limite > 0) {
      estado = gastado >= limite ? 'BLOQUEADO' : (porcentaje ?? 0) >= PORCENTAJE_AVISO ? 'AVISO' : 'NORMAL';
    }
    return { gastado, unidadesImagen: imagenes, unidadesVideo: videos, limite, porcentaje, estado, incompleto };
  }

  private async unidadesDeCampania(companyId: number, campaignId: number) {
    const filas = await this.prisma.$queryRaw<Array<{ tipo: string; n: number }>>`
      SELECT "tipo", COALESCE(SUM("unidades"), 0)::int AS n FROM "MarketingGasto"
      WHERE "companyId" = ${companyId} AND "campaignId" = ${campaignId} GROUP BY "tipo"
    `;
    return {
      imagenes: filas.find((f) => f.tipo === 'imagen')?.n ?? 0,
      videos: filas.find((f) => f.tipo === 'video')?.n ?? 0,
    };
  }

  /** Mes calendario de Ecuador (UTC-5) hasta hoy. */
  private async unidadesDelMes(companyId: number) {
    const filas = await this.prisma.$queryRaw<Array<{ tipo: string; n: number }>>`
      SELECT "tipo", COALESCE(SUM("unidades"), 0)::int AS n FROM "MarketingGasto"
      WHERE "companyId" = ${companyId}
        AND "createdAt" >= (date_trunc('month', NOW() - INTERVAL '5 hours') + INTERVAL '5 hours')
      GROUP BY "tipo"
    `;
    return {
      imagenes: filas.find((f) => f.tipo === 'imagen')?.n ?? 0,
      videos: filas.find((f) => f.tipo === 'video')?.n ?? 0,
    };
  }

  private async limites(companyId: number, campaignId: number) {
    const [ajustes, campana] = await Promise.all([
      this.prisma.$queryRaw<Array<{ limiteCampania: number | null; limiteMes: number | null }>>`
        SELECT "limiteCampania"::float8 AS "limiteCampania", "limiteMes"::float8 AS "limiteMes"
        FROM "MarketingSetting" WHERE "companyId" = ${companyId} LIMIT 1
      `,
      this.prisma.$queryRaw<Array<{ limiteGasto: number | null }>>`
        SELECT "limiteGasto"::float8 AS "limiteGasto" FROM "MarketingCampaign"
        WHERE "id" = ${campaignId} AND "companyId" = ${companyId} LIMIT 1
      `,
    ]);
    if (!campana.length) throw new NotFoundException('Campaña no encontrada');
    const propio = num(campana[0].limiteGasto);
    const general = num(ajustes[0]?.limiteCampania);
    return {
      campania: propio ?? general,
      propio,
      general,
      mes: num(ajustes[0]?.limiteMes),
    };
  }

  /** Imágenes y videos que aún se pueden generar hoy (los topes de 24 horas ya existentes). */
  private async restantesHoy(companyId: number) {
    const filas = await this.prisma.$queryRaw<Array<{ video: number; imagen: number }>>`
      SELECT COUNT(*) FILTER (WHERE "tipo" = 'video')::int AS video,
             COUNT(*) FILTER (WHERE "tipo" <> 'video')::int AS imagen
      FROM "MarketingPiece"
      WHERE "companyId" = ${companyId} AND "archivoEn" >= NOW() - INTERVAL '24 hours'
    `;
    return {
      imagenes: Math.max(0, TOPE_IMAGENES_DIA - (filas[0]?.imagen ?? 0)),
      videos: Math.max(0, TOPE_VIDEOS_DIA - (filas[0]?.video ?? 0)),
    };
  }

  /** Todo lo que la pantalla de la campaña necesita para mostrar el contador y el costo de lo que se va a pedir. */
  async resumen(companyId: number, campaignId: number) {
    const [costos, lim, uc, um, restantes] = await Promise.all([
      this.costosUnidad(companyId),
      this.limites(companyId, campaignId),
      this.unidadesDeCampania(companyId, campaignId),
      this.unidadesDelMes(companyId),
      this.restantesHoy(companyId),
    ]);
    return {
      costos,
      campania: this.medir(uc.imagenes, uc.videos, costos, lim.campania),
      limiteCampaniaPropio: lim.propio,
      limiteCampaniaGeneral: lim.general,
      mes: this.medir(um.imagenes, um.videos, costos, lim.mes),
      restantesHoy: restantes,
      maxPorTanda: MAX_PIEZAS_POR_TANDA,
    };
  }

  // ───────────────────────── Bloqueo ─────────────────────────

  /**
   * Antes de generar: si lo que se pide hace pasar el límite de la campaña o del mes, se corta con un mensaje claro.
   * Con límite y sin precio conocido también se corta: no se puede medir el gasto, y no se arriesga el dinero.
   */
  async exigirLimite(companyId: number, campaignId: number, imagenes: number, videos: number) {
    const lim = await this.limites(companyId, campaignId);
    if (lim.campania === null && lim.mes === null) return;
    const costos = await this.costosUnidad(companyId);
    const pideImagen = imagenes > 0 && costos.imagen.costo === null;
    const pideVideo = videos > 0 && costos.video.costo === null;
    if (pideImagen || pideVideo) {
      throw new BadRequestException(
        'Hay un límite de gasto activo, pero falta el costo estimado por imagen o video para medirlo. Escríbelo en Marketing → Configuración → Límites de gasto.',
      );
    }
    const costoPedido = imagenes * (costos.imagen.costo ?? 0) + videos * (costos.video.costo ?? 0);
    if (lim.campania !== null) {
      const uc = await this.unidadesDeCampania(companyId, campaignId);
      const gastado = this.medir(uc.imagenes, uc.videos, costos, null).gastado;
      if (gastado >= lim.campania) {
        throw new BadRequestException(
          `Esta campaña llegó a su límite de gasto de IA ($${lim.campania.toFixed(2)}). Súbelo en el contador de la campaña o en Configuración para generar más.`,
        );
      }
      if (gastado + costoPedido > lim.campania + 1e-9) {
        throw new BadRequestException(
          `Esto haría pasar el límite de la campaña: llevas $${gastado.toFixed(2)} de $${lim.campania.toFixed(2)} y lo que pides cuesta ~$${costoPedido.toFixed(2)}. Genera menos piezas o sube el límite.`,
        );
      }
    }
    if (lim.mes !== null) {
      const um = await this.unidadesDelMes(companyId);
      const gastado = this.medir(um.imagenes, um.videos, costos, null).gastado;
      if (gastado >= lim.mes) {
        throw new BadRequestException(
          `Marketing llegó al límite de gasto de IA de este mes ($${lim.mes.toFixed(2)}). Se puede subir en Configuración → Límites de gasto.`,
        );
      }
      if (gastado + costoPedido > lim.mes + 1e-9) {
        throw new BadRequestException(
          `Esto haría pasar el límite del mes: llevas $${gastado.toFixed(2)} de $${lim.mes.toFixed(2)} y lo que pides cuesta ~$${costoPedido.toFixed(2)}.`,
        );
      }
    }
  }

  // ───────────────────────── Registro ─────────────────────────

  /** Se llama solo cuando la generación se pidió y salió bien: un fallo no cobra. */
  async registrar(companyId: number, campaignId: number, pieceId: number, tipo: TipoGasto, userId: number | null) {
    try {
      await this.prisma.$executeRaw`
        INSERT INTO "MarketingGasto" ("companyId", "campaignId", "pieceId", "tipo", "unidades", "userId")
        VALUES (${companyId}, ${campaignId}, ${pieceId}, ${tipo}, 1, ${userId})
      `;
    } catch (err) {
      // El registro de gasto nunca debe tumbar una generación ya hecha.
      this.logger.warn(`No se pudo anotar el gasto de Marketing: ${(err as Error).message}`);
    }
  }

  /** Límite propio de una campaña (null = vuelve al límite general de Configuración). */
  async guardarLimiteCampania(companyId: number, campaignId: number, limite: number | null) {
    if (limite === 0) limite = null; // 0 = sin límite propio
    if (limite !== null && (!Number.isFinite(limite) || limite < 0 || limite > 100000)) {
      throw new BadRequestException('El límite debe ser un monto en dólares entre 0 y 100000.');
    }
    const r = await this.prisma.$executeRaw`
      UPDATE "MarketingCampaign" SET "limiteGasto" = ${limite}
      WHERE "id" = ${campaignId} AND "companyId" = ${companyId}
    `;
    if (!r) throw new NotFoundException('Campaña no encontrada');
    return this.resumen(companyId, campaignId);
  }
}
