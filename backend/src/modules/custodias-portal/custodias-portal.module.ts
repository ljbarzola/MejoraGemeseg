import { Injectable, Logger, Module, OnModuleInit } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { PrismaService } from '../../prisma/prisma.service';
import { PermissionsModule } from '../permissions/permissions.module';
import { MailModule } from '../mail/mail.module';
import { AuthThrottleService } from '../auth/auth-throttle.service';
import { CustodiasModule } from '../custodias/custodias.module';
import { CUSTODIAS_PORTAL_DDL } from './custodias-portal.schema';
import { CustodiasPortalAccesosService } from './custodias-portal-accesos.service';
import { CustodiasPortalAuthService } from './custodias-portal-auth.service';
import { CustodiasPortalService } from './custodias-portal.service';
import { CustodiasPortalController } from './custodias-portal.controller';
import { CustodiasPortalAccesosController } from './custodias-portal-accesos.controller';
import { PortalClienteGuard } from './custodias-portal.guard';

/**
 * Crea al arrancar las tablas del portal de clientes (el despliegue no corre migraciones). Son tablas nuevas que solo
 * lee este módulo: si falla, el servidor sigue y solo el portal fallaría.
 */
@Injectable()
export class CustodiasPortalSchemaService implements OnModuleInit {
  private readonly logger = new Logger(CustodiasPortalSchemaService.name);

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit() {
    try {
      for (const sql of CUSTODIAS_PORTAL_DDL)
        await this.prisma.$executeRawUnsafe(sql);
    } catch (err) {
      this.logger.warn(
        `No se pudieron asegurar las tablas del portal de clientes de Custodias: ${(err as Error).message}`,
      );
    }
  }
}

/**
 * Portal de clientes de Custodias: acceso con correo + contraseña a SUS viajes (en curso, historial con PDF y fotos) y a
 * los Procedimientos visibles para clientes. Puerta aparte de la de los usuarios internos.
 */
@Module({
  imports: [PrismaModule, PermissionsModule, MailModule, CustodiasModule],
  controllers: [CustodiasPortalController, CustodiasPortalAccesosController],
  providers: [
    CustodiasPortalSchemaService,
    CustodiasPortalAccesosService,
    CustodiasPortalAuthService,
    CustodiasPortalService,
    PortalClienteGuard,
    // El mismo límite de intentos por correo que el login de la app (tabla AuthAttempt, claves con prefijo propio).
    AuthThrottleService,
  ],
})
export class CustodiasPortalModule {}
