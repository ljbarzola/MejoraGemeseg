import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  calcularCustodia,
  limpiarEntrada,
  limpiarTarifas,
  tarifasDe,
  type EntradaCustodia,
  type ResultadoCustodia,
  type TarifasCustodia,
} from './cotizador-custodia.util';
import type { TarifaFila } from '../contabilidad/tarifas.util';
import { diferenciasTarifas, type CambioTarifa } from './tarifas-custodia-historial.util';

const CLAVE = 'cotizador-custodia';
const CLAVE_HISTORIAL = 'cotizador-custodia-historial';
const MAX_HISTORIAL = 300;

/** Desde qué pantalla se hizo el cambio. */
export type OrigenCambio = 'Ventas' | 'Contabilidad';

interface CambioGuardado extends CambioTarifa {
  fecha: string;
  userId: number;
  origen: OrigenCambio;
}

// Tarifas y cálculo de la custodia móvil del Cotizador. Las tarifas son de cada empresa y viven en
// `SalesSetting` (sin tabla nueva): una empresa que nunca las guardó usa las de la hoja. Las editan Ventas y
// Contabilidad sobre la misma fila; cada cambio queda anotado en otra fila de `SalesSetting`.
@Injectable()
export class CotizadorCustodiaService {
  private readonly logger = new Logger(CotizadorCustodiaService.name);

  constructor(private readonly prisma: PrismaService) {}

  private empresa(companyId: number | null): number {
    if (!companyId) throw new BadRequestException('Se requiere una empresa');
    return companyId;
  }

  async tarifas(companyId: number | null): Promise<TarifasCustodia> {
    const id = this.empresa(companyId);
    return { ...(await this.guardadas(id)), pagos: await this.pagos(id) };
  }

  private async guardadas(companyId: number): Promise<TarifasCustodia> {
    const fila = await this.prisma.salesSetting.findUnique({
      where: { companyId_key: { companyId, key: CLAVE } },
    });
    return tarifasDe(fila?.value);
  }

  /** Tarifas de pago al custodio (Contabilidad). Si no se pueden leer, se cotiza con la tarifa por región. */
  private async pagos(companyId: number): Promise<TarifaFila[]> {
    try {
      return await this.prisma.$queryRaw<TarifaFila[]>`
        SELECT "tipo", "valorPorPersona"::float8 AS "valorPorPersona", "vigenteDesde"::text AS "vigenteDesde"
        FROM "ContabTarifaCustodia"
        WHERE "companyId" = ${companyId}`;
    } catch (err) {
      this.logger.warn(`No se pudieron leer las tarifas de pago: ${(err as Error).message}`);
      return [];
    }
  }

  private async cambios(companyId: number): Promise<CambioGuardado[]> {
    const fila = await this.prisma.salesSetting.findUnique({
      where: { companyId_key: { companyId, key: CLAVE_HISTORIAL } },
    });
    return Array.isArray(fila?.value) ? (fila.value as unknown as CambioGuardado[]) : [];
  }

  /** Quién cambió qué y cuándo, lo más reciente primero. */
  async historial(companyId: number | null): Promise<(CambioTarifa & { fecha: string; origen: OrigenCambio; usuario: string })[]> {
    const id = this.empresa(companyId);
    const lista = await this.cambios(id);
    if (lista.length === 0) return [];
    const usuarios = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(lista.map((c) => c.userId))] } },
      select: { id: true, fullName: true },
    });
    const nombre = new Map(usuarios.map((u) => [u.id, u.fullName]));
    return lista.map(({ userId, ...c }) => ({ ...c, usuario: nombre.get(userId) ?? 'Usuario eliminado' }));
  }

  async guardarTarifas(companyId: number | null, userId: number, raw: unknown, origen: OrigenCambio): Promise<TarifasCustodia> {
    const id = this.empresa(companyId);
    // Lo que no venga en la petición se conserva de lo ya guardado.
    const antes = await this.guardadas(id);
    const nuevas = limpiarTarifas(raw, antes);
    const guardar = (key: string, valor: unknown) => {
      const value = valor as Prisma.InputJsonValue;
      return this.prisma.salesSetting.upsert({
        where: { companyId_key: { companyId: id, key } },
        create: { companyId: id, key, value, updatedBy: userId },
        update: { value, updatedBy: userId },
      });
    };
    const fecha = new Date().toISOString();
    const cambios = diferenciasTarifas(antes, nuevas).map((c) => ({ ...c, fecha, userId, origen }));
    await this.prisma.$transaction([
      guardar(CLAVE, nuevas),
      ...(cambios.length ? [guardar(CLAVE_HISTORIAL, [...cambios, ...(await this.cambios(id))].slice(0, MAX_HISTORIAL))] : []),
    ]);
    return { ...nuevas, pagos: await this.pagos(id) };
  }

  // El cálculo se hace SIEMPRE aquí: la pantalla solo lo muestra (así hay una sola fórmula).
  async calcular(
    companyId: number | null,
    raw: unknown,
  ): Promise<{ entrada: EntradaCustodia; resultado: ResultadoCustodia }> {
    const entrada = limpiarEntrada(raw);
    const tarifas = await this.tarifas(companyId);
    // Sin recargo en la petición, el configurado por la empresa.
    const pedido = (raw as { margenPct?: unknown }).margenPct;
    if (pedido === undefined || pedido === null || pedido === '') entrada.margenPct = tarifas.recargoPct;
    return { entrada, resultado: calcularCustodia(entrada, tarifas) };
  }
}
