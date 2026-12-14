import { Global, Module } from '@nestjs/common';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../auth/auth.module';
import { PermissionsModule } from '../../permissions/permissions.module';
import { IaLlamadasService } from './ia-llamadas.service';
import { IaOficinaService } from './ia-oficina.service';
import { IaOficinaController } from './ia-oficina.controller';

/**
 * Registro de llamadas a la IA y «Oficina de agentes». Global: cualquier servicio que llame a Vertex
 * (VertexChatClient y los lectores) puede inyectar IaLlamadasService sin importar el módulo.
 */
@Global()
@Module({
  imports: [PrismaModule, AuthModule, PermissionsModule],
  controllers: [IaOficinaController],
  providers: [IaLlamadasService, IaOficinaService],
  exports: [IaLlamadasService],
})
export class IaLlamadasModule {}
