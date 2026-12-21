import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

/**
 * Mensaje por defecto de class-validator (en inglés y con nombres internos, p. ej. «reason must be a
 * string», «lots.0.quantity should not be empty»): no se muestra al usuario.
 */
function esMensajeTecnico(m: string): boolean {
  return (
    /\b(must|should|property|each value|is not|are not|allowed|exist)\b/i.test(m) ||
    /\w+\.\d+\./.test(m)
  );
}

/** Error del lector de cuerpos de Express (body-parser) cuando el cuerpo pasa el límite: `entity.too.large`, estado 413. */
function esCuerpoDemasiadoGrande(e: unknown): boolean {
  const x = e as { type?: string; status?: number; statusCode?: number } | null;
  return !!x && typeof x === 'object' && (x.type === 'entity.too.large' || ((x.status ?? x.statusCode) === 413 && e instanceof Error));
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Error interno del servidor';

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const exResponse = exception.getResponse();
      message =
        typeof exResponse === 'string'
          ? exResponse
          : (exResponse as any).message || exception.message;

      // El ValidationPipe global (whitelist/forbidNonWhitelisted) devuelve un
      // array de mensajes técnicos de class-validator (ej. "fields.0.property
      // id should not exist") — ilegible para un usuario final. Se registra
      // completo en el log del servidor y se reemplaza por un mensaje
      // genérico en la respuesta; los mensajes de negocio (string simple,
      // ej. BadRequestException('No hay carpeta...')) siguen mostrándose tal
      // cual porque sí están pensados para el usuario.
      if (Array.isArray(message)) {
        this.logger.warn(
          `Validation error on ${request.method} ${request.url}: ${message.join(' | ')}`,
        );
        // Si el DTO trae mensajes propios en español ({ message: 'La humedad va de 0 a 100' }), esos sí
        // dicen qué campo falla y se muestran; los técnicos de class-validator se quedan en el log.
        const propios = [
          ...new Set(
            message.filter(
              (m): m is string =>
                typeof m === 'string' && m.trim() !== '' && !esMensajeTecnico(m),
            ),
          ),
        ];
        message =
          propios.length > 0
            ? propios.slice(0, 3).join('. ')
            : 'Hay datos no válidos en la solicitud. Si el problema persiste, contacta a Sistemas.';
      }
    } else if (esCuerpoDemasiadoGrande(exception)) {
      // El lector de cuerpos de Express corta un cuerpo mayor al límite (100 KB en general; 3 MB en la firma del custodio).
      status = HttpStatus.PAYLOAD_TOO_LARGE;
      message = request.url.split('?')[0].endsWith('/custodias/campo/firmas')
        ? 'La firma no se pudo guardar porque es muy pesada. Vuelve a firmar.'
        : 'El archivo o los datos son demasiado grandes.';
      this.logger.warn(`Cuerpo demasiado grande en ${request.method} ${request.url}`);
    } else if (exception instanceof Error) {
      this.logger.error(
        `Unhandled exception: ${exception.message}`,
        exception.stack,
      );
    }

    response.status(status).json({
      statusCode: status,
      message,
      timestamp: new Date().toISOString(),
      path: request.url,
    });
  }
}
