import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CacheService } from '../../cache/cache.service';
import { idDeQuery } from '../common/query.util';
import { valoresDeLotes, valorarKardex } from '../common/valor-lote.util';

@Injectable()
export class CacaoKardexService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  async findAll(companyId: number, query: { lotId?: string }) {
    const lotId = idDeQuery(query.lotId, 'lote');
    const cacheKey = `kardex:${companyId}:${lotId || 'all'}`;
    let result = await this.cache.get<any[]>(cacheKey);
    if (!result) {
      const where: any = { companyId };
      if (lotId) where.lotId = lotId;
      result = await this.prisma.cacaoKardex.findMany({
        where,
        include: { lot: true },
        orderBy: { id: 'desc' }, // orden en que se calcularon los saldos
      });
      await this.cache.set(cacheKey, result, 30);
    }
    // Valorado con la misma regla que el lote (valor-lote.util).
    const valores = await valoresDeLotes(this.prisma, companyId, result.map((k) => k.lotId));
    return valorarKardex(result, valores);
  }

  async findByLot(lotId: number, companyId: number) {
    // La empresa va en la clave (y en lo que limpia `invalidateCache`): sin ella, un usuario de otra
    // empresa podría recibir del caché el kárdex de un lote ajeno.
    const cacheKey = `kardex:${companyId}:lot:${lotId}`;
    let result = await this.cache.get<any[]>(cacheKey);
    if (!result) {
      result = await this.prisma.cacaoKardex.findMany({
        where: { lotId, companyId },
        orderBy: { id: 'asc' }, // orden en que se calcularon los saldos
      });
      await this.cache.set(cacheKey, result, 30);
    }
    const valores = await valoresDeLotes(this.prisma, companyId, [lotId]);
    return valorarKardex(result, valores);
  }

  async invalidateCache(companyId: number): Promise<void> {
    await this.cache.invalidate(`kardex:${companyId}:*`);
    await this.cache.invalidate(`dashboard:acopio:${companyId}`);
    await this.cache.invalidate(`dashboard:dinero:${companyId}`);
  }
}
