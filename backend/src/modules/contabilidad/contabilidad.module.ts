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
// 2026-12-22: carga en lote de comprobantes recibidos (archivo del SRI o varios XML).
import { GastosLoteController } from './gastos-lote.controller';
import { GastosLoteService } from './gastos-lote.service';
// Etapa 2 (2026-12-07): retenciones emitidas, caja chica y ATS.
import { RetencionesEmitidasController } from './retenciones-emitidas.controller';
import { RetencionesEmitidasService } from './retenciones-emitidas.service';
import { RetencionPdfService } from './retencion-pdf.service';
import { CajaChicaController } from './caja-chica.controller';
import { CajaChicaService } from './caja-chica.service';
import { AtsController } from './ats.controller';
import { AtsService } from './ats.service';
// 2026-12-09: facturar el mes, recordatorios de cobro y conciliación bancaria.
import { FacturacionMesService } from './facturacion-mes.service';
import { CobroRecordatoriosService } from './cobro-recordatorios.service';
import { CobroRecordatoriosController, CobroRecordatoriosCronController } from './cobro-recordatorios.controller';
import { ConciliacionService } from './conciliacion.service';
import { ExtractoLectorService } from './extracto-lector.service';
import { GoogleAuthService } from '../../common/services/google-auth.service';
import { ConciliacionController } from './conciliacion.controller';
// 2026-12-14: empresas emisoras (Gemeseg, Megamont, Adasmeg).
import { EmisoresService } from './emisores.service';
import { EmisoresController } from './emisores.controller';
// 2026-12-15: indicadores de resumen (días de cobro, balance aproximado) y panel de pendientes.
import { ContabilidadResumenService } from './contabilidad-resumen.service';
import { ContabilidadResumenController } from './contabilidad-resumen.controller';
// 2026-12-15: hoja de cobro de custodias.
import { CobroViajesService } from './cobro-viajes.service';
import { CobroViajesController } from './cobro-viajes.controller';
// 2026-12-29: campos propios de Contabilidad para los clientes.
import { ClientesCamposService } from './clientes-campos.service';
import { ClientesCamposController } from './clientes-campos.controller';
// 2026-12-16: plan de cuentas por empresa (M-060).
import { PlanCuentasService } from './plan-cuentas.service';
import { PlanCuentasController } from './plan-cuentas.controller';

import { CotizadorCustodiaContaController } from './cotizador-custodia-conta.controller';
import { CotizadorCustodiaService } from '../ventas/cotizador-custodia.service';
import { TarifasCotizadorContaController } from './tarifas-cotizador-conta.controller';

@Module({
  imports: [PrismaModule, PermissionsModule, MailModule],
  controllers: [GastosLoteController, ContabilidadController, FacturacionController, SriController, GastosController,
    RetencionesEmitidasController, CajaChicaController, AtsController, CobroRecordatoriosController, CobroRecordatoriosCronController, ConciliacionController, EmisoresController, ContabilidadResumenController, CobroViajesController, PlanCuentasController, ClientesCamposController, CotizadorCustodiaContaController, TarifasCotizadorContaController],
  providers: [EmisoresService, ExtractoLectorService, GoogleAuthService, ContabilidadService, NominaPdfService, FacturacionService, FacturaPdfService, FacturacionFase2Service, FacturacionFase3Service, SriService, GastosService, GastosLoteService,
    RetencionesEmitidasService, RetencionPdfService, CajaChicaService, AtsService, FacturacionMesService, CobroRecordatoriosService, ConciliacionService, ContabilidadResumenService, CobroViajesService, PlanCuentasService, ClientesCamposService,
    // Solo lee las tarifas y calcula: se declara aquí para no importar VentasModule.
    CotizadorCustodiaService],
  exports: [FacturacionService, EmisoresService],
})
export class ContabilidadModule {}
