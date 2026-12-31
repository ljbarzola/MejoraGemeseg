import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { CENTRAL_DDL } from './central.schema';

/** Crea al arrancar las tablas de la Central. Si falla, el servidor sigue: solo fallarían esas pantallas. */
@Injectable()
export class CentralSchemaService implements OnModuleInit {
  private readonly logger = new Logger(CentralSchemaService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      for (const sql of CENTRAL_DDL) await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(
        `No se pudieron asegurar las tablas de la Central: ${(err as Error).message}`,
      );
    }
  }
}
