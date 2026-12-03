import { Body, Controller, Get, Param, ParseIntPipe, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { IsInt, IsOptional, Min } from 'class-validator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { CotizadorConversacionService } from './cotizador-conversacion.service';

class VincularConversacionDto {
  @IsInt() @Min(1) quoteId: number;
  @IsInt() @Min(1) conversationId: number;
  @IsOptional() @IsInt() @Min(1) messageId?: number;
}

@Controller('ventas/cotizador/conversacion')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CotizadorConversacionController {
  constructor(private readonly servicio: CotizadorConversacionService) {}

  @Put()
  @Section('VENTAS', 'write')
  vincular(@Req() req: any, @Body() dto: VincularConversacionDto) {
    return this.servicio.vincular(req.user.companyId, req.user.userId, dto.quoteId, dto.conversationId, dto.messageId ?? null);
  }

  @Get(':conversationId')
  @Section('VENTAS', 'view')
  deConversacion(@Req() req: any, @Param('conversationId', ParseIntPipe) conversationId: number) {
    return this.servicio.deConversacion(req.user.companyId, conversationId);
  }
}
