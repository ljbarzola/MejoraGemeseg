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
import { GastosController } from './gastos.controller';
import { GastosService } from './gastos.service';
// Etapa 2 (2026-12-07): retenciones emitidas, caja chica y ATS.
import { RetencionesEmitidasController } from './retenciones-emitidas.controller';
import { RetencionesEmitidasService } from './retenciones-emitidas.service';
import { RetencionPdfService } from './retencion-pdf.service';
import { CajaChicaController } from './caja-chica.controller';
import { CajaChicaService } from './caja-chica.service';
import { AtsController } from './ats.controller';
import { AtsService } from './ats.service';

@Module({
  imports: [PrismaModule, PermissionsModule, MailModule],
  controllers: [ContabilidadController, FacturacionController, SriController, GastosController,
    RetencionesEmitidasController, CajaChicaController, AtsController],
  providers: [ContabilidadService, NominaPdfService, FacturacionService, FacturaPdfService, FacturacionFase2Service, FacturacionFase3Service, SriService, GastosService,
    RetencionesEmitidasService, RetencionPdfService, CajaChicaService, AtsService],
  exports: [FacturacionService],
})
export class ContabilidadModule {}
