import { Logger, Module, OnModuleInit } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsModule } from '../notifications/notifications.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { PersonalModule } from '../personal/personal.module';
import { DocumentosAvisosService } from './documentos-avisos.service';
import { DocumentosController, DocumentosCronController } from './documentos.controller';
import { DOCUMENTOS_DDL } from './documentos.schema';
import { DocumentosService } from './documentos.service';

/**
 * Módulo «Documentos» (2026-12-18): los documentos de la empresa que vencen o se renuevan (permiso de operación, agencias,
 * tenencia y permisos de armas, uniformes, convenio marco, pólizas…) con sus tipos reutilizables, versiones, avisos y la
 * vista «Por provincia». Se ve en las pestañas «Documentos» y «Por provincia» de la página Documentos; los pedidos
 * (Para mí / Pedidos) viven en Contratación Pública (`entregas/`) y se unen con estos documentos por `DocumentosService`.
 * Detalle: `.agents/modules/documentos.md`.
 */
@Module({
  imports: [PrismaModule, PermissionsModule, PersonalModule, NotificationsModule],
  controllers: [DocumentosController, DocumentosCronController],
  providers: [DocumentosService, DocumentosAvisosService],
  exports: [DocumentosService],
})
export class DocumentosModule implements OnModuleInit {
  private readonly logger = new Logger(DocumentosModule.name);

  constructor(private readonly prisma: PrismaService) {}

  // Las tablas son nuevas y solo las lee este código: un fallo aquí no tumba el servidor.
  async onModuleInit() {
    try {
      for (const sql of DOCUMENTOS_DDL) await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(`No se pudieron asegurar las tablas de Documentos: ${(err as Error).message}`);
    }
  }
}
