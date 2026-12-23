import { Module } from '@nestjs/common';
import { CPEntidadesModule } from './entidades/entidades.module';
import { CPContratosModule } from './contratos/contratos.module';
import { CPPuestosModule } from './puestos/puestos.module';
import { CPCodigosTurnoModule } from './codigos-turno/codigos-turno.module';
import { CPHorariosModule } from './horarios/horarios.module';
import { CPInformesModule } from './informes/informes.module';
import { CPTextosInstitucionalesModule } from './textos-institucionales/textos-institucionales.module';
import { CPEntregasModule } from './entregas/entregas.module';
import { CPBitacorasModule } from './bitacoras/bitacoras.module';
import { CPAusenciasModule } from './ausencias/ausencias.module';
import { CPSupervisionModule } from './supervision/supervision.module';
import { CPDashboardModule } from './dashboard/cp-dashboard.module';
import { CPLlegadasModule } from './llegadas/llegadas.module';
import { GuardiaModule } from './guardia/guardia.module';
import { CPCobrosModule } from './cobros/cp-cobros.module';

@Module({
  imports: [
    CPEntregasModule,
    CPBitacorasModule,
    CPAusenciasModule,
    CPSupervisionModule,
    CPLlegadasModule,
    // App del guardia (/guardia): marca, novedades, rondas, visitas y pánico desde el celular del guardia.
    GuardiaModule,
    CPDashboardModule,
    CPCobrosModule,
    CPEntidadesModule,
    CPContratosModule,
    CPPuestosModule,
    CPCodigosTurnoModule,
    CPHorariosModule,
    CPInformesModule,
    CPTextosInstitucionalesModule,
  ],
})
export class ContratacionPublicaModule {}
