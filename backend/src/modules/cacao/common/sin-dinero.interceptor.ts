import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable, from } from 'rxjs';
import { mergeMap } from 'rxjs/operators';
import { PermissionsService } from '../../permissions/permissions.service';
import { quitarDinero } from './sin-dinero.util';

/**
 * Corre después de los guards: si la persona NO tiene el permiso de dinero de Cacao (CACAO_PAGOS),
 * borra de la respuesta todo costo, precio, valor y margen (ver `sin-dinero.util.ts`). Con el permiso
 * la respuesta pasa tal cual.
 */
@Injectable()
export class CacaoSinDineroInterceptor implements NestInterceptor {
  constructor(private readonly permisos: PermissionsService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest<{ user?: any }>();
    return next.handle().pipe(
      mergeMap((respuesta) =>
        from(
          (async () => {
            if (!req.user) return respuesta;
            const conDinero = await this.permisos.hasSectionAccess(
              req.user,
              'CACAO_PAGOS',
              'view',
            );
            return conDinero ? respuesta : quitarDinero(respuesta);
          })(),
        ),
      ),
    );
  }
}
