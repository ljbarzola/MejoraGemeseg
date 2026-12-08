import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';

/**
 * Cacao trabaja siempre «dentro de una empresa». El super administrador no pertenece a ninguna
 * (`companyId` nulo), así que sus consultas fallaban con un «Error interno» sin explicación. Corre
 * después de los guards (ya hay `req.user`) y responde con un mensaje claro.
 */
@Injectable()
export class CacaoEmpresaInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context
      .switchToHttp()
      .getRequest<{ user?: { companyId?: number | null } }>();
    if (req.user && (req.user.companyId === null || req.user.companyId === undefined)) {
      throw new ForbiddenException(
        'Cacao se usa dentro de una empresa. El super administrador no tiene empresa: entra con un usuario de la empresa',
      );
    }
    return next.handle();
  }
}
