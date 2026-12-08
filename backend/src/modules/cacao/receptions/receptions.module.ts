import { Module } from '@nestjs/common';
import { CacaoReceptionsController } from './receptions.controller';
import { CacaoReceptionsService } from './receptions.service';
import { CacaoRecepcionImportadaService } from './recepcion-importada.service';
import { CacaoTicketsImportService } from './tickets-import.service';
import { PrismaModule } from '../../../prisma/prisma.module';
import { CacaoUnitConfigModule } from '../unit-config/unit-config.module';
import { PermissionsModule } from '../../permissions/permissions.module';

@Module({
  imports: [PrismaModule, CacaoUnitConfigModule, PermissionsModule],
  controllers: [CacaoReceptionsController],
  providers: [
    CacaoReceptionsService,
    CacaoRecepcionImportadaService,
    CacaoTicketsImportService,
  ],
  exports: [CacaoReceptionsService, CacaoRecepcionImportadaService],
})
export class CacaoReceptionsModule {}
