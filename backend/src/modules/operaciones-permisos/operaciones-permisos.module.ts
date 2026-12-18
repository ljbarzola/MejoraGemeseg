import { Logger, Module, OnModuleInit } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { PrismaService } from '../../prisma/prisma.service';
import { PermissionsModule } from '../permissions/permissions.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { MailModule } from '../mail/mail.module';
import { PermisosAvisosService } from './permisos-avisos.service';
import { PermisosController, PermisosCronController } from './permisos.controller';
import { PERMISOS_DDL } from './permisos.schema';
import { PermisosService } from './permisos.service';

/**
 * Permisos de la empresa (2026-12-17): operación, sucursales por provincia, armas, uniformes, convenio marco…
 * con su checklist, comentarios, decisión de renovar y avisos de vencimiento. Se ve desde Operaciones y desde
 * Contratación Pública (misma pantalla y mismos datos). Detalle: `.agents/modules/permisos.md`.
 */
@Module({
  imports: [PrismaModule, PermissionsModule, NotificationsModule, MailModule],
  controllers: [PermisosController, PermisosCronController],
  providers: [PermisosService, PermisosAvisosService],
  exports: [PermisosService],
})
export class OperacionesPermisosModule implements OnModuleInit {
  private readonly logger = new Logger(OperacionesPermisosModule.name);

  constructor(private readonly prisma: PrismaService) {}

  // Las tablas son nuevas y solo las lee este código: un fallo aquí no tumba el servidor.
  async onModuleInit() {
    try {
      for (const sql of PERMISOS_DDL) await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(`No se pudieron asegurar las tablas de Permisos: ${(err as Error).message}`);
    }
  }
}
