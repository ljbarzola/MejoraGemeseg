import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { CacheService } from '../../cache/cache.service';
import { idDeQuery } from '../common/query.util';

@Injectable()
export class CacaoKardexService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  async findAll(companyId: number, query: { lotId?: string }) {
    const lotId = idDeQuery(query.lotId, 'lote');
    const cacheKey = `kardex:${companyId}:${lotId || 'all'}`;
    const cached = await this.cache.get<any[]>(cacheKey);
    if (cached) return cached;

    const where: any = { companyId };
    if (lotId) where.lotId = lotId;
    const result = await this.prisma.cacaoKardex.findMany({
      where,
      include: { lot: true },
      orderBy: { date: 'desc' },
    });

    await this.cache.set(cacheKey, result, 30);
    return result;
  }

  async findByLot(lotId: number, companyId: number) {
    // La empresa va en la clave (y en lo que limpia `invalidateCache`): sin ella, un usuario de otra
    // empresa podría recibir del caché el kárdex de un lote ajeno.
    const cacheKey = `kardex:${companyId}:lot:${lotId}`;
    const cached = await this.cache.get<any[]>(cacheKey);
    if (cached) return cached;

    const result = await this.prisma.cacaoKardex.findMany({
      where: { lotId, companyId },
      orderBy: { date: 'asc' },
    });

    await this.cache.set(cacheKey, result, 30);
    return result;
  }

  async invalidateCache(companyId: number): Promise<void> {
    await this.cache.invalidate(`kardex:${companyId}:*`);
    await this.cache.invalidate(`dashboard:acopio:${companyId}`);
    await this.cache.invalidate(`dashboard:dinero:${companyId}`);
  }
}
