import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { CustodiasController } from './custodias.controller';
import { CustodiasDireccionesController } from './custodias-direcciones.controller';
import { CustodiasDireccionesService } from './custodias-direcciones.service';
import { VentasUbicacionesService } from '../ventas/ventas-ubicaciones.service';
import { CustodiasConfigController } from './custodias-config.controller';
import { CustodiasConfigService } from './custodias-config.service';
import { CustodiasGuiaService } from './custodias-guia.service';
import { CustodiasClientesService } from './custodias-clientes.service';
import { CustodiasEnvioService } from './custodias-envio.service';
import { CustodiasTrazabilidadService } from './custodias-trazabilidad.service';
import { CustodiasSchemaService } from './custodias-schema.service';
import { CustodiasCampoSchemaService } from './custodias-campo-schema.service';
import { CustodiasNumeracionService } from './custodias-numeracion.service';
import { MailModule } from '../mail/mail.module';
import { VentasModule } from '../ventas/ventas.module';
import { CustodiasService } from './custodias.service';
import { PdfService } from './pdf.service';
import { PermissionsModule } from '../permissions/permissions.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { CustodiasPersonalService } from './custodias-personal.service';
import { GoogleAuthService } from '../../common/services/google-auth.service';
import { CustodiaArchivosService } from './custodia-archivos.storage';
import { CustodiasDispositivosService } from './custodias-dispositivos.service';
import { CustodiasCampoAuthService } from './custodias-campo-auth.service';
import { CustodiasCampoService } from './custodias-campo.service';
import { CustodiasCampoOficinaService } from './custodias-campo-oficina.service';
import { CustodiasEnlaceFotosService } from './custodias-enlace-fotos.service';
import { CampoSesionGuard } from './custodias-campo.guard';
import { CustodiasCampoController, CustodiasFotosPublicasController } from './custodias-campo.controller';
import { CustodiasOficinaCampoController } from './custodias-oficina-campo.controller';
import { CustodiasProcedimientosService } from './custodias-procedimientos.service';
import { CustodiasCampoProcedimientosController } from './custodias-campo-procedimientos.controller';
import { CustodiasSeguimientoService } from './custodias-seguimiento.service';
import { CustodiasInicioService } from './custodias-inicio.service';
import { CustodiasInicioController } from './custodias-inicio.controller';
import { CustodiasCobroHechosService } from './custodias-cobro-hechos.service';

import { CustodiasConsolaService } from './custodias-consola.service';
import {
  CustodiasMonitoreoController,
  CustodiasSeguimientoCronController,
} from './custodias-monitoreo.controller';
import {
  CustodiasProcedimientosController,
  CustodiasProcedimientosCronController,
} from './custodias-procedimientos.controller';

@Module({
  // VentasModule: para crear clientes del Directorio desde la guía (VentasClientesService). MailModule: enviar la guía.
  imports: [PrismaModule, PermissionsModule, NotificationsModule, MailModule, VentasModule],
  // Los controladores de rutas fijas van antes que CustodiasController: sus rutas (config, rutas, campos, clientes,
  // dispositivos, pines, espacio, fotos, firmas, campo/*) no deben caer en `:id`. Los de campo y el enlace de fotos
  // son públicos (sin sesión de usuario): se identifican con el token del celular o del enlace.
  controllers: [
    CustodiasCampoController,
    CustodiasCampoProcedimientosController,
    CustodiasFotosPublicasController,
    CustodiasConfigController,
    CustodiasOficinaCampoController,
    CustodiasProcedimientosController,
    CustodiasProcedimientosCronController,
    // Fase C: monitoreo y mapa (`/custodias/monitoreo`, `/custodias/:id/mapa`) y el cron de marcaciones atrasadas.
    CustodiasMonitoreoController,
    CustodiasSeguimientoCronController,
    // Fase 2: «Por salir», aviso «sin iniciar» y hechos para el cobro (rutas fijas, antes de `:id`).
    CustodiasInicioController,
    CustodiasDireccionesController,
    CustodiasController,
  ],
  providers: [
    CustodiasService,
    CustodiasPersonalService,
    PdfService,
    CustodiasSchemaService,
    CustodiasCampoSchemaService,
    CustodiasNumeracionService,
    CustodiasConfigService,
    CustodiasGuiaService,
    CustodiasClientesService,
    CustodiasEnvioService,
    // Fase D: reporte de trazabilidad en PDF (lo usan el envío al cliente y el envío automático al llegar).
    CustodiasTrazabilidadService,
    // Fase 2: el celular del custodio.
    GoogleAuthService,
    CustodiaArchivosService,
    CustodiasDispositivosService,
    CustodiasCampoAuthService,
    CustodiasCampoService,
    CustodiasCampoOficinaService,
    CustodiasEnlaceFotosService,
    // Procedimientos: documentos informativos de la oficina, el celular y los avisos de vencimiento.
    CustodiasProcedimientosService,
    // Marcaciones periódicas, alarmas y monitoreo (Fase C).
    CustodiasSeguimientoService,
    CustodiasInicioService,
    CustodiasCobroHechosService,
    // Direcciones de salida por cliente y su buscador de lugares.
    CustodiasDireccionesService,
    VentasUbicacionesService,

    // Perfil «Consola» (M-086): seguimiento, alertas y salida sin editar viajes.
    CustodiasConsolaService,
    CampoSesionGuard,
  ],
  // El portal de clientes (CustodiasPortalModule) reutiliza los PDF, el mapa, los Procedimientos y los archivos.
  exports: [
    CustodiasService,
    CustodiasEnvioService,
    CustodiasSeguimientoService,
    CustodiasProcedimientosService,
    CustodiaArchivosService,
  ],
})
export class CustodiasModule {}
