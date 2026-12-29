import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { ForbiddenException, ValidationPipe } from '@nestjs/common';
import type { CorsOptions } from '@nestjs/common/interfaces/external/cors-options.interface';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { origenesDeLanding } from './modules/ventas/whatsapp-clics.util';
import helmet from 'helmet';
import { json } from 'express';
import { join } from 'path';
import { existsSync } from 'fs';
import { urlFrontend } from './common/utils/frontend-url.util';

async function bootstrap() {
  // rawBody: el aviso de WhatsApp (Meta) se valida con la firma del cuerpo EXACTO que llegó.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());

  app.use('/health', (_req: any, res: any) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.setGlobalPrefix('api', {
    exclude: ['health', 'docs', 'docs/(.*)'],
  });

  const allowedOrigins = [
    urlFrontend(),
    'https://app.gemeseg.com',
    'https://mejora-gemeseg.web.app',
    'https://mejora-gemeseg.firebaseapp.com',
  ].filter((url): url is string => Boolean(url));

  // Canales de preview de Firebase Hosting:
  // https://mejora-gemeseg--<canal>-<hash>.web.app
  const previewChannel = /^https:\/\/mejora-gemeseg--[a-z0-9-]+\.web\.app$/;

  // La extensión del navegador de la Bitácora (Chrome y Edge, mismo formato de
  // origen) solo puede llamar a sus propias rutas, /api/bitacora/ext/...; a
  // cualquier otra ruta sigue aplicándose la lista de arriba.
  const extensionOrigin = /^chrome-extension:\/\/[a-p]{32}$/;
  const extensionRoute = /^\/api\/bitacora\/ext\//;

  // Las landings (gemeseg.com) solo pueden registrar el clic de WhatsApp: esa única ruta pública.
  const landingOrigins = origenesDeLanding();
  const landingRoute = /^\/api\/ventas\/whatsapp\/clic(\?|$)/;

  // El formulario público de quejas (quejas.gemeseg.com, personal en inducción) solo puede
  // llamar a /api/public/quejas...: a cualquier otra ruta sigue aplicándose la lista de arriba.
  const quejasOrigin = 'https://quejas.gemeseg.com';
  const quejasRoute = /^\/api\/public\/quejas(\/|\?|$)/;

  app.enableCors(
    (
      req: { headers: { origin?: string }; originalUrl?: string; url?: string },
      callback: (err: Error | null, options: CorsOptions) => void,
    ) => {
      const origin = req.headers.origin;
      const isLocalDev =
        process.env.NODE_ENV !== 'production' &&
        !!origin &&
        origin.startsWith('http://localhost:');
      const isExtension =
        !!origin &&
        extensionOrigin.test(origin) &&
        extensionRoute.test(req.originalUrl ?? req.url ?? '');

      const isLanding =
        !!origin &&
        landingOrigins.includes(origin) &&
        landingRoute.test(req.originalUrl ?? req.url ?? '');

      const isQuejas =
        origin === quejasOrigin && quejasRoute.test(req.originalUrl ?? req.url ?? '');

      if (
        !origin ||
        isLocalDev ||
        isExtension ||
        isLanding ||
        isQuejas ||
        allowedOrigins.includes(origin) ||
        previewChannel.test(origin)
      ) {
        callback(null, { origin: true, credentials: true });
      } else {
        callback(
          new ForbiddenException(`Origin ${origin} not allowed by CORS`),
          { origin: false },
        );
      }
    },
  );

  // La firma del custodio llega en base64 (hasta 2 MB de imagen son unos 2,8 MB de texto): más que el límite normal
  // de 100 KB. Solo esa ruta lleva el límite mayor; va antes del lector de cuerpos de Nest, que ya no la relee.
  // Va DESPUÉS de enableCors a propósito: si el cuerpo pasa el límite, el error (413) debe salir con las cabeceras CORS; sin ellas
  // el navegador lo ve como «sin señal» y el celular reintentaría la firma sin parar.
  // OJO: va envuelto en una función con otro nombre. Si se registra `json()` directo, Nest ve una capa llamada
  // «jsonParser» y cree que el lector general ya está puesto, y deja TODA la API sin leer el cuerpo (login incluido).
  const lectorFirmas = json({ limit: '3mb' });
  app.use('/api/custodias/campo/firmas', function lectorFirmaCustodio(req: Parameters<typeof lectorFirmas>[0], res: Parameters<typeof lectorFirmas>[1], next: Parameters<typeof lectorFirmas>[2]) {
    return lectorFirmas(req, res, next);
  });

  // Importar guardias desde Excel: el borrador y las fichas viajan como JSON (hasta 2000 filas), más que el límite normal de 100 KB.
  // Misma precaución que arriba: función con otro nombre, y después de enableCors para que un 413 lleve las cabeceras CORS.
  const lectorImportacion = json({ limit: '5mb' });
  app.use('/api/personal/padron/importar', function lectorImportacionGuardias(req: Parameters<typeof lectorImportacion>[0], res: Parameters<typeof lectorImportacion>[1], next: Parameters<typeof lectorImportacion>[2]) {
    return lectorImportacion(req, res, next);
  });

  // Exportar una tabla (Excel o PDF) manda sus filas como JSON y con pocas cientos ya pasa de 100 KB: sin esto el
  // servidor respondía 413 («no se pudo generar el archivo»). El tope de filas y columnas lo pone ExportarTablaDto.
  const lectorExportacion = json({ limit: '15mb' });
  app.use(
    ['/api/exportar-tabla', '/api/ventas/exportar-tabla', '/api/personal/guardias/export-pdf'],
    function lectorExportarTabla(req: Parameters<typeof lectorExportacion>[0], res: Parameters<typeof lectorExportacion>[1], next: Parameters<typeof lectorExportacion>[2]) {
      return lectorExportacion(req, res, next);
    },
  );

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const config = new DocumentBuilder()
    .setTitle('GEMESEG Admin API')
    .setDescription(
      'API para gestión de fichas de personal y permisos corporativos',
    )
    .setVersion('1.0')
    .build();

  const documentFactory = () => SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, documentFactory);

  const publicPath = join(__dirname, '..', 'public');
  if (existsSync(publicPath)) {
    app.useStaticAssets(publicPath);

    const indexHtml = join(publicPath, 'index.html');

    app.use((req: any, res: any, next: any) => {
      if (
        req.path.startsWith('/api/') ||
        req.path === '/health' ||
        req.path.startsWith('/docs')
      ) {
        return next();
      }
      if (existsSync(indexHtml)) {
        return res.sendFile(indexHtml);
      }
      next();
    });
  }

  await app.listen(process.env.PORT ?? 8080, '0.0.0.0');
}
bootstrap();
