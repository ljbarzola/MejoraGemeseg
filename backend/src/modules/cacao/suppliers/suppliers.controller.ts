import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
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
import { CacaoSuppliersService, MAX_BYTES_DOCUMENTO } from './suppliers.service';
import { CacaoSuppliersImportService } from './suppliers-import.service';
import { MAX_BYTES_IMPORTACION } from '../common/cacao-import.util';
import { CreateSupplierDto } from './dto/create-supplier.dto';
import { UpdateSupplierDto } from './dto/update-supplier.dto';
import { CacaoEmpresaInterceptor } from '../common/empresa.interceptor';
import { PermissionsService } from '../../permissions/permissions.service';
import { CacaoSinDineroInterceptor } from '../common/sin-dinero.interceptor';

@Controller('cacao/suppliers')
@UseInterceptors(CacaoEmpresaInterceptor)
export class CacaoSuppliersController {
  constructor(
    private readonly service: CacaoSuppliersService,
    private readonly importador: CacaoSuppliersImportService,
    private readonly permisos: PermissionsService,
  ) {}

  /**
   * Quien no maneja dinero (sin CACAO_PAGOS) no ve los datos bancarios y tampoco los cambia: se ignoran los
   * que mande, así lo que ya estaba guardado no se borra ni se pisa.
   */
  private async sinDatosBancarios(
    dto: CreateSupplierDto | UpdateSupplierDto,
    user: { userId: number; role: string; companyId: number | null },
  ) {
    if (await this.permisos.hasSectionAccess(user, 'CACAO_PAGOS', 'view')) return;
    dto.bank = undefined;
    dto.bankAccountType = undefined;
    dto.bankAccountNumber = undefined;
    dto.bankAccountHolder = undefined;
  }

  // ─── Importar proveedores desde Excel ───

  /** Plantilla .xlsx con las columnas de la ficha del proveedor. */
  @Get('importar/plantilla')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  async plantilla(@Res() res: Response) {
    const buffer = await this.importador.plantilla();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="plantilla-proveedores.xlsx"',
    );
    res.send(buffer);
  }

  /**
   * Sin `confirmar=true` solo muestra la vista previa (válidas, con error, duplicadas); con él crea las
   * válidas en una transacción.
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
  importar(
    @UploadedFile() archivo: { buffer: Buffer } | undefined,
    @Query('confirmar') confirmar: string | undefined,
    @Req() req: any,
  ) {
    return this.importador.importar(
      req.user.companyId,
      archivo?.buffer as Buffer,
      confirmar === 'true',
    );
  }

  @Get()
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  // Sin CACAO_PAGOS se quitan también los datos bancarios del proveedor (a dónde se le paga).
  @UseInterceptors(CacaoSinDineroInterceptor)
  async findAll(@Req() req: any) {
    // El saldo de anticipos es dinero: solo se manda a quien tiene el permiso de Pagos y cobros.
    const conDinero = await this.permisos.hasSectionAccess(req.user, 'CACAO_PAGOS', 'view');
    return this.service.findAll(req.user.companyId, conDinero);
  }

  @Post()
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO', 'write')
  @UseInterceptors(CacaoSinDineroInterceptor)
  async create(@Body() dto: CreateSupplierDto, @Req() req: any) {
    await this.sinDatosBancarios(dto, req.user);
    return this.service.create(dto, req.user.companyId);
  }

  @Patch(':id')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO', 'write')
  @UseInterceptors(CacaoSinDineroInterceptor)
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateSupplierDto,
    @Req() req: any,
  ) {
    await this.sinDatosBancarios(dto, req.user);
    return this.service.update(id, dto, req.user.companyId);
  }

  @Delete(':id')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO', 'write')
  remove(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.remove(id, req.user.companyId);
  }

  // ─── Documentos adjuntos del proveedor ───

  @Get(':id/documents')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  listDocuments(@Param('id', ParseIntPipe) id: number, @Req() req: any) {
    return this.service.listarDocumentos(id, req.user.companyId);
  }

  @Post(':id/documents')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO', 'write')
  @UseInterceptors(
    FileInterceptor('archivo', {
      storage: memoryStorage(),
      limits: { fileSize: MAX_BYTES_DOCUMENTO },
    }),
  )
  uploadDocument(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile()
    archivo:
      | { buffer: Buffer; mimetype: string; originalname: string }
      | undefined,
    @Body('nombre') nombre: string | undefined,
    @Req() req: any,
  ) {
    return this.service.subirDocumento(
      id,
      req.user.companyId,
      req.user.userId,
      archivo,
      nombre,
    );
  }

  @Get('documents/:docId/archivo')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('CACAO', 'view')
  async downloadDocument(
    @Param('docId', ParseIntPipe) docId: number,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const a = await this.service.descargarDocumento(docId, req.user.companyId);
    res.setHeader('Content-Type', a.mime);
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${encodeURIComponent(a.nombre)}"`,
    );
    // Papeles de identidad: el navegador no los guarda, así que uno borrado deja de verse al instante.
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(a.buffer);
  }

  @Delete('documents/:docId')
  @UseGuards(AuthGuard('jwt'), RolesGuard, SectionPermissionGuard)
  @Roles(UserRole.ADMIN)
  @Section('CACAO', 'write')
  removeDocument(
    @Param('docId', ParseIntPipe) docId: number,
    @Req() req: any,
  ) {
    return this.service.eliminarDocumento(docId, req.user.companyId);
  }
}
