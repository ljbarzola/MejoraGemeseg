import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { PermissionsModule } from '../permissions/permissions.module';
import { ContabilidadController } from './contabilidad.controller';
import { ContabilidadService } from './contabilidad.service';
import { NominaPdfService } from './nomina-pdf.service';
import { FacturacionController } from './facturacion.controller';
import { FacturacionService } from './facturacion.service';
import { FacturaPdfService } from './factura-pdf.service';
import { FacturacionFase2Service } from './facturacion-fase2.service';
import { FacturacionFase3Service } from './facturacion-fase3.service';
import { SriService } from './sri/sri.service';
import { SriController } from './sri/sri.controller';
import { MailModule } from '../mail/mail.module';

@Module({
  imports: [PrismaModule, PermissionsModule, MailModule],
  controllers: [ContabilidadController, FacturacionController, SriController],
  providers: [ContabilidadService, NominaPdfService, FacturacionService, FacturaPdfService, FacturacionFase2Service, FacturacionFase3Service, SriService],
  exports: [FacturacionService],
})
export class ContabilidadModule {}
