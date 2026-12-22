import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../../common/guards/section-permission.guard';
import { Section } from '../../../common/decorators/section.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { UserRole } from '@prisma/client';
import { CacaoReceptionsService } from './receptions.service';
import { CreateReceptionDto } from './dto/create-reception.dto';
import { CorrectReceptionDto } from './dto/correct-reception.dto';
import { CacaoTicketsImportService } from './tickets-import.service';
import { MAX_BYTES_IMPORTACION } from '../common/cacao-import.util';
import { CloseReceptionDto } from './dto/close-reception.dto';
import { ReasonDto } from '../common/reason.dto';
import { UseInterceptors } from '@nestjs/common';
import { SetReceptionPriceDto } from './dto/set-price.dto';
import { AssignSupplierDto } from './dto/assign-supplier.dto';
import { PermissionsService } from '../../permissions/permissions.service';
import { CacaoEmpresaInterceptor } from '../common/empresa.interceptor';
import { CacaoSinDineroInterceptor } from '../common/sin-dinero.interceptor';

@Controller('cacao/receptions')
@UseInterceptors(CacaoEmpresaInterceptor, CacaoSinDineroInterceptor)
export class CacaoReceptionsController {
  constructor(
    private readonly service: CacaoReceptionsService,
    private readonly importador: CacaoTicketsImportService,
    private readonly permisos: PermissionsService,
  ) {}

  @Get()
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  findAll(
    @Req() req: any,
    @Query()
    query: {
      supplierId?: string;
      puntoId?: string;
      from?: string;
      to?: string;
    },
  ) {
    return this.service.findAll(req.user.companyId, query);
  }

  // ─── Importar tickets de pesaje desde Excel o CSV ───

  /** Plantilla .xlsx genérica de tickets de pesaje. */
  @Get('importar/plantilla')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  async plantillaTickets(@Res() res: Response) {
    const buffer = await this.importador.plantilla();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="plantilla-tickets-pesaje.xlsx"',
    );
    res.send(buffer);
  }

  /**
   * Sin `confirmar=true` solo muestra la vista previa (válidas, con error, duplicadas por número de
   * ticket); con él crea las válidas como recepciones «Importado» en una transacción.
   */
  @Post('importar')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO', 'write')
  @UseInterceptors(
    FileInterceptor('archivo', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_BYTES_IMPORTACION },
    }),
  )
  importarTickets(
    @UploadedFile() archivo: { buffer: Buffer } | undefined,
    @Query('confirmar') confirmar: string | undefined,
    @Req() req: any,
  ) {
    return this.importador.importar(
      req.user.companyId,
      req.user.userId,
      archivo?.buffer as Buffer,
      confirmar === 'true',
    );
  }

  /**
   * Consulta ligera para avisar al escribir: ¿este proveedor ya tiene una recepción vigente con esa guía?
   * No bloquea nada; `excludeId` deja fuera la recepción que se está corrigiendo.
   */
  @Get('guia-repetida')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  guiaRepetida(
    @Req() req: any,
    @Query() query: { supplierId?: string; guideNumber?: string; excludeId?: string },
  ) {
    const supplierId = Number(query.supplierId);
    const excluirId = Number(query.excludeId);
    if (!Number.isInteger(supplierId) || supplierId <= 0 || !query.guideNumber?.trim()) {
      return { repetida: false, veces: 0, ultimaFecha: null, kg: 0, mensaje: null };
    }
    return this.service.consultarGuiaRepetida(
      req.user.companyId,
      supplierId,
      query.guideNumber,
      Number.isInteger(excluirId) && excluirId > 0 ? excluirId : undefined,
    );
  }

  @Get('qualities')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  findQualities(@Req() req: any) {
    return this.service.findQualities(req.user.companyId);
  }

  @Post()
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  // Cualquier persona con Cacao en escritura registra la entrega (la báscula no es administradora, 2026-12-21).
  @Section('CACAO', 'write')
  async create(@Body() dto: CreateReceptionDto, @Req() req: any) {
    // Sin el permiso de Pagos y cobros no se escribe dinero: el precio sale de la calidad (o queda sin
    // precio, y quien lleva los pagos se lo pone después con «Poner precio»).
    const conDinero = await this.permisos.hasSectionAccess(req.user, 'CACAO_PAGOS', 'write');
    if (!conDinero) {
      dto.provisionalPrice = undefined;
      dto.differential = undefined;
      dto.confirmPriceOutOfRange = undefined;
    }
    return this.service.create(dto, req.user.companyId, req.user.userId);
  }

  /** Asigna el proveedor real a un ticket que entró «Sin proveedor» (admin o gerente). */
  @Post(':id/proveedor')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Section('CACAO', 'write')
  asignarProveedor(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: AssignSupplierDto,
    @Req() req: any,
  ) {
    return this.service.asignarProveedor(
      id,
      req.user.companyId,
      req.user.userId,
      dto.supplierId,
      dto.confirmDuplicateGuide,
    );
  }

  /** Le pone precio a una entrega que entró sin precio (solo con el permiso de Pagos y cobros). */
  @Post(':id/precio')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO_PAGOS', 'write')
  ponerPrecio(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: SetReceptionPriceDto,
    @Req() req: any,
  ) {
    return this.service.ponerPrecio(
      id,
      req.user.companyId,
      dto.price,
      dto.confirmUnusual,
    );
  }

  /**
   * Corrige la tara o los descuentos de una recepción protegida (importada o escaneada), con motivo
   * obligatorio. El peso bruto no se toca.
   */
  @Post(':id/correct')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO', 'write')
  correct(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CorrectReceptionDto,
    @Req() req: any,
  ) {
    return this.service.corregir(id, req.user.companyId, req.user.userId, dto);
  }

  /** Quién corrigió una recepción, cuándo, qué cambió y por qué. */
  @Get(':id/corrections')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  corrections(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.listarCorrecciones(id, req.user.companyId);
  }

  /** Cierra una entrega sin liquidarla, con motivo (gerente o administrador). */
  @Post(':id/close')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Section('CACAO', 'write')
  close(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: CloseReceptionDto,
    @Req() req: any,
  ) {
    return this.service.close(
      id,
      req.user.companyId,
      req.user.userId,
      dto.reason,
    );
  }

  /** Vuelve a abrir una entrega cerrada. */
  @Post(':id/reopen')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Section('CACAO', 'write')
  reopen(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.reopen(id, req.user.companyId);
  }

  /** Anula una recepción mal registrada, con motivo (solo administrador). */
  @Post(':id/void')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO', 'write')
  voidReception(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: ReasonDto,
    @Req() req: any,
  ) {
    return this.service.void(
      id,
      req.user.companyId,
      req.user.userId,
      dto.reason,
    );
  }
}
