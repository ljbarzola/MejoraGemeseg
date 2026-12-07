import {
  BadRequestException,
  Body,
  CallHandler,
  Controller,
  ExecutionContext,
  Get,
  Headers,
  HttpCode,
  HttpException,
  Injectable,
  NestInterceptor,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { FileInterceptor } from '@nestjs/platform-express';
import { timingSafeEqual } from 'crypto';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { catchError, throwError, type Observable } from 'rxjs';
import { Section } from '../../common/decorators/section.decorator';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { CustodiasConfigService } from './custodias-config.service';
import {
  CustodiasProcedimientosService,
  type ArchivoSubido,
} from './custodias-procedimientos.service';
import {
  MAX_ARCHIVO_PROCEDIMIENTO_BYTES,
  contentDisposition,
} from './custodias-procedimientos.util';

/**
 * Los errores técnicos de la subida (multer: «File too large», «Unexpected field»…) salen en inglés: se cambian por un
 * mensaje para la persona. Va ANTES de FileInterceptor en la lista para envolverlo. Solo toca esos errores, no los
 * mensajes del servicio.
 */
@Injectable()
export class TraducirErroresSubidaInterceptor implements NestInterceptor {
  intercept(
    _context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    return next.handle().pipe(
      catchError((err: unknown) => {
        if (err instanceof HttpException) {
          const msg = err.message ?? '';
          if (err.getStatus() === 413 || /^File too large/i.test(msg)) {
            return throwError(
              () =>
                new BadRequestException(
                  'El archivo pesa más de 10 MB. Reduce su tamaño e inténtalo de nuevo.',
                ),
            );
          }
          if (
            /^(Unexpected field|Too many|Field value too long|Field name too long|Multipart|Unexpected end of form)/i.test(
              msg,
            )
          ) {
            return throwError(
              () =>
                new BadRequestException(
                  'No se pudo leer el archivo enviado. Inténtalo de nuevo.',
                ),
            );
          }
        }
        return throwError(() => err);
      }),
    );
  }
}

/** Lo que JwtStrategy deja en la petición de un usuario de la oficina. */
interface PeticionOficina {
  user: { userId: number; companyId: number | null };
}

const OPCIONES_SUBIDA = {
  storage: memoryStorage(),
  limits: {
    fileSize: MAX_ARCHIVO_PROCEDIMIENTO_BYTES,
    files: 1,
    fields: 12,
    fieldSize: 100_000,
    parts: 16,
  },
};

/**
 * «Procedimientos» de Custodias vistos desde la oficina (2026-12-02): documentos informativos (permisos,
 * procedimientos, instructivos). Permisos de la sección OPERACIONES. Va declarado ANTES que CustodiasController en el
 * módulo para que estas rutas no las capture `GET /custodias/:id`.
 */
@Controller('custodias/procedimientos')
@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)
export class CustodiasProcedimientosController {
  constructor(
    private readonly procedimientos: CustodiasProcedimientosService,
    private readonly config: CustodiasConfigService,
  ) {}

  private empresa(req: PeticionOficina): number {
    return this.config.exigirEmpresa(req.user.companyId);
  }

  @Get()
  @Section('OPERACIONES', 'view')
  listar(
    @Query('archivados') archivados: string | undefined,
    @Req() req: PeticionOficina,
  ) {
    return this.procedimientos.listar(
      this.empresa(req),
      archivados === 'true' || archivados === '1',
    );
  }

  @Get('categorias')
  @Section('OPERACIONES', 'view')
  categorias() {
    return this.procedimientos.categorias();
  }

  // multipart: `archivo` (opcional, PDF/JPG/PNG ≤ 10 MB) y los campos del documento como texto.
  @Post()
  @Section('OPERACIONES', 'write')
  @UseInterceptors(
    TraducirErroresSubidaInterceptor,
    FileInterceptor('archivo', OPCIONES_SUBIDA),
  )
  crear(
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @Body() body: Record<string, unknown>,
    @Req() req: PeticionOficina,
  ) {
    return this.procedimientos.crear(
      this.empresa(req),
      req.user.userId,
      body,
      archivo,
    );
  }

  @Patch(':id')
  @Section('OPERACIONES', 'write')
  actualizar(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: Record<string, unknown>,
    @Req() req: PeticionOficina,
  ) {
    return this.procedimientos.actualizar(this.empresa(req), id, body);
  }

  @Post(':id/archivo')
  @Section('OPERACIONES', 'write')
  @UseInterceptors(
    TraducirErroresSubidaInterceptor,
    FileInterceptor('archivo', OPCIONES_SUBIDA),
  )
  reemplazar(
    @Param('id', ParseIntPipe) id: number,
    @UploadedFile() archivo: ArchivoSubido | undefined,
    @Req() req: PeticionOficina,
  ) {
    return this.procedimientos.reemplazarArchivo(
      this.empresa(req),
      req.user.userId,
      id,
      archivo,
    );
  }

  @Post(':id/archivar')
  @HttpCode(200)
  @Section('OPERACIONES', 'write')
  archivar(@Param('id', ParseIntPipe) id: number, @Req() req: PeticionOficina) {
    return this.procedimientos.archivar(this.empresa(req), id, true);
  }

  @Post(':id/restaurar')
  @HttpCode(200)
  @Section('OPERACIONES', 'write')
  restaurar(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: PeticionOficina,
  ) {
    return this.procedimientos.archivar(this.empresa(req), id, false);
  }

  @Get(':id/historial')
  @Section('OPERACIONES', 'view')
  historial(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: PeticionOficina,
  ) {
    return this.procedimientos.historial(this.empresa(req), id);
  }

  // El archivo actual; con `?version=N` el de una versión anterior; con `?descargar=1` se baja en vez de mostrarse.
  @Get(':id/archivo')
  @Section('OPERACIONES', 'view')
  async archivo(
    @Param('id', ParseIntPipe) id: number,
    @Query('version') version: string | undefined,
    @Query('descargar') descargar: string | undefined,
    @Req() req: PeticionOficina,
    @Res() res: Response,
  ) {
    const v =
      version !== undefined && /^\d+$/.test(version)
        ? Number(version)
        : undefined;
    const a = await this.procedimientos.archivo(this.empresa(req), id, v);
    res.setHeader('Content-Type', a.mime);
    res.setHeader('Content-Length', a.buffer.length.toString());
    res.setHeader(
      'Content-Disposition',
      contentDisposition(
        descargar === '1' || descargar === 'true' ? 'attachment' : 'inline',
        a.nombre,
      ),
    );
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(a.buffer);
  }
}

/**
 * Punto de entrada para Cloud Scheduler (una vez al día, 7:00 hora de Ecuador). Mismo patrón que
 * VigilanteCronController: sin sesión de usuario, protegido con el secreto compartido CRON_SECRET (header
 * `x-cron-secret`); sin CRON_SECRET el endpoint no existe (404) y con un secreto equivocado responde 401.
 * `?dryRun=true` calcula todo sin avisar ni anotar nada.
 */
@Controller('custodias/procedimientos-cron')
export class CustodiasProcedimientosCronController {
  constructor(
    private readonly procedimientos: CustodiasProcedimientosService,
  ) {}

  @Post('vencimientos')
  @HttpCode(200)
  ejecutar(
    @Headers('x-cron-secret') recibido?: string,
    @Query('dryRun') dryRun?: string,
  ) {
    const esperado = process.env.CRON_SECRET;
    if (!esperado) throw new NotFoundException();
    if (!recibido || !this.iguales(recibido, esperado))
      throw new UnauthorizedException();
    return this.procedimientos.procesarVencimientos({
      dryRun: dryRun === 'true',
    });
  }

  private iguales(a: string, b: string): boolean {
    const bufA = Buffer.from(a);
    const bufB = Buffer.from(b);
    return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
  }
}
