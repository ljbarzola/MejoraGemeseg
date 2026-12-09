import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  Res,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { Section } from '../../common/decorators/section.decorator';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { VentasContratosService } from './ventas-contratos.service';
import type { Response } from 'express';
import { loadContractPdf } from './ventas-files.util';
import { SendContractDto } from './dto/send-contract.dto';
import { EnviarEnlaceClienteDto } from './dto/enviar-enlace-cliente.dto';
import { PrismaService } from '../../prisma/prisma.service';

@Controller('ventas/contratos')
export class VentasContratosController {
  constructor(
    private readonly contratosService: VentasContratosService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('file/:fileName')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'view')
  async serveFile(
    @Param('fileName') fileName: string,
    @Req() req: any,
    @Res() res: Response,
  ) {
    const safeName = await this.contratosService.getContractForFile(
      fileName,
      req.user.companyId,
    );
    // Disco o, si la instancia se recicló, la copia permanente en la base.
    const buffer = await loadContractPdf(this.prisma, safeName);
    if (!buffer) {
      res.status(404).json({ message: 'Archivo no encontrado' });
      return;
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.send(buffer);
  }

  // Público, sin sesión — protegido solo por lo impredecible del token.
  // Debe declararse antes de `:id` para no chocar con esa ruta.
  @Get('public/:token')
  getPublicFill(@Param('token') token: string) {
    return this.contratosService.getPublicContractForFill(token);
  }

  // Segundo paso del envío del cliente: genera el PDF y lo manda a firma (síncrono, idempotente).
  @Post('public/:token/procesar')
  procesarPublicFill(@Param('token') token: string) {
    return this.contratosService.procesarPublico(token);
  }

  @Post('public/:token/submit')
  submitPublicFill(@Param('token') token: string, @Body() body: any) {
    return this.contratosService.submitPublicFill(token, body?.values || {});
  }

  // Rutas fijas antes de `:id`.
  @Get('estado-firma')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'view')
  estadoFirma() {
    return this.contratosService.estadoFirmaElectronica();
  }

  // Sube un documento ya hecho (p. ej. contrato firmado en PDF) sin plantilla ni SignWell.
  @Post('subir')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'write')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  subir(
    @UploadedFile() file: Express.Multer.File,
    @Body() body: any,
    @Req() req: any,
  ) {
    return this.contratosService.uploadDocument(
      req.user.companyId,
      req.user.userId,
      file,
      {
        salesClientId: Number(body?.salesClientId) || 0,
        agreementId: Number(body?.agreementId) || undefined,
        titulo: body?.titulo,
        firmado: body?.firmado !== 'false',
        tipo: body?.tipo,
        tipoOtro: body?.tipoOtro,
      },
    );
  }

  @Get()
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'view')
  list(
    @Req() req: any,
    @Query('status') status?: string,
    @Query('templateId') templateId?: string,
    @Query('sinCliente') sinCliente?: string,
  ) {
    return this.contratosService.listContracts(req.user.companyId, {
      status,
      templateId: templateId ? +templateId : undefined,
      sinCliente: sinCliente === 'true',
    });
  }

  @Post()
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'write')
  create(@Req() req: any, @Body() body: any) {
    return this.contratosService.createContract(
      req.user.companyId,
      req.user.userId,
      body,
    );
  }

  @Get(':id')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'view')
  get(@Param('id') id: string, @Req() req: any) {
    return this.contratosService.getContract(+id, req.user.companyId);
  }

  // Cambia solo el tipo del documento (Contrato, Garantía, Otro...). Antes de `:id`.
  @Patch(':id/tipo')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'write')
  cambiarTipo(@Param('id') id: string, @Req() req: any, @Body() body: any) {
    return this.contratosService.cambiarTipoDocumento(
      +id,
      req.user.companyId,
      body?.tipo,
      body?.tipoOtro,
    );
  }

  @Patch(':id')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'write')
  update(@Param('id') id: string, @Req() req: any, @Body() body: any) {
    return this.contratosService.updateContract(+id, req.user.companyId, body);
  }

  @Post(':id/generate')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'write')
  generate(@Param('id') id: string, @Req() req: any) {
    return this.contratosService.generatePdf(+id, req.user.companyId);
  }

  @Get(':id/documents')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'view')
  listDocuments(@Param('id') id: string, @Req() req: any) {
    return this.contratosService.listContractDocuments(+id, req.user.companyId);
  }

  @Post(':id/send')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'write')
  send(@Param('id') id: string, @Body() dto: SendContractDto, @Req() req: any) {
    return this.contratosService.sendContract(+id, req.user.companyId, dto);
  }

  // «Generar y enviar»: genera el PDF y lo manda a firma en un solo paso (respaldo del envío automático).
  @Post(':id/generar-y-enviar')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'write')
  generarYEnviar(@Param('id') id: string, @Req() req: any) {
    return this.contratosService.generarYEnviar(+id, req.user.companyId);
  }

  // Manda por correo el enlace para que el cliente complete su información.
  @Post(':id/enviar-enlace')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'write')
  enviarEnlace(@Param('id') id: string, @Body() dto: EnviarEnlaceClienteDto, @Req() req: any) {
    return this.contratosService.enviarEnlaceAlCliente(+id, req.user.companyId, dto?.email);
  }

  @Get(':id/signature-status')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'view')
  signatureStatus(@Param('id') id: string, @Req() req: any) {
    return this.contratosService.getSignatureStatus(+id, req.user.companyId);
  }

  // Sube manualmente el PDF ya firmado — respaldo para cuando el webhook de
  // SignWell (POST /ventas/webhook/signwell) no está configurado en este
  // entorno, o el documento se firmó fuera del sistema.
  @Post(':id/documents/signed')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'write')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  uploadSigned(
    @Param('id') id: string,
    @UploadedFile() file: Express.Multer.File,
    @Req() req: any,
  ) {
    return this.contratosService.uploadSignedDocument(
      +id,
      req.user.companyId,
      file,
    );
  }

  @Delete(':id')
  @UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
  @Section('VENTAS', 'write')
  delete(@Param('id') id: string, @Req() req: any) {
    return this.contratosService.deleteContract(+id, req.user.companyId);
  }
}
