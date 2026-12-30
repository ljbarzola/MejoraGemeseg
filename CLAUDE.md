# CLAUDE.md

Guia para Claude Code en este repo. Leer primero `AGENTS.md` (stack, despliegue, permisos, reglas globales, «LO QUE NO DEBES HACER»); este archivo solo anade comandos y arquitectura transversal. Las reglas por modulo estan en `.agents/modules/<modulo>.md` (indice en `AGENTS.md`); las de pantalla en `.agents/modules/frontend-ui.md`. Mantener los tres en sintonia cuando cambie el codigo.

## Comandos

### Backend (`backend/`)
```bash
npm run start:dev        # http://localhost:3000
npm run build            # nest build
npm run lint             # eslint --fix
npm test                 # jest (*.spec.ts); npm test -- custodias.service filtra por nombre
npm run test:cov
npm run test:e2e         # backend/test/app.e2e-spec.ts
npx prisma migrate dev --name <nombre>
npx prisma generate
node prisma/seed.js          # datos de ejemplo completos (pesado)
npm run seed:minimal         # 1 empresa, 2 usuarios, 1 proyecto, Personal basico
```
`schema.prisma` no lleva `datasource url`: la URL vive en `backend/prisma.config.js` (lee `DATABASE_URL`). No volver a ponerla.

### Frontend (`frontend/`)
```bash
npm run dev      # http://localhost:5173
npm run build    # tsc -b && vite build
npm run lint
npm test         # vitest, solo logica pura (Cotizador, fechas de la Bitacora); no hay tests de componentes
```

### Extension del navegador (`extension-bitacora/`)
Sin build para probar: `src/` es la extension (cargarla sin empaquetar). `node build.mjs --dev http://localhost:3100/api` genera `dist/` contra el servidor local; `node build.mjs` genera el de produccion; `npm test` corre `node --test` sobre `src/lib.js`. Las reglas del servidor (`backend/src/modules/bitacora/bitacora-extension.util.ts`) y `lib.js` deben mantenerse iguales.

### App de Android del custodio (`app-custodio-android/`)
Capacitor, sin dependencias del resto del repo: envuelve la pagina remota `/campo` (las mejoras de la pantalla llegan sin reinstalar). Compilar con JDK 21 + Android SDK: `npm install`, `npm run sync:prod` (apunta a `https://app.gemeseg.com/campo`; `sync:dev` apunta a la PC y solo sirve para el APK debug) y `npm run apk:release` (firmado; la llave de firma aun no existe) o `apk:debug`; el APK queda en `salida/`. La web distingue app de navegador solo en `frontend/src/utils/nativoCampo.ts`. Detalle: `app-custodio-android/README.md` y `.agents/modules/custodias.md` (Fase E).

### Monitor de agentes de desarrollo (`monitor-agentes/`)
Servidor Node sin dependencias (`node monitor-agentes/server.mjs`, solo `127.0.0.1:4821`) que dibuja la oficina de agentes con las sesiones y subagentes de Claude Code por area; recibe hooks HTTP configurados en los ajustes de USUARIO, nunca en el repo. Uso y pruebas: `monitor-agentes/README.md`. Comparte el dibujo con la pantalla de la app (`frontend/src/components/sistemas/oficina/dibujo/`): un cambio de dibujo se hace ahi una sola vez.

### Infra local
```bash
docker compose up -d db redis     # Postgres 16 (5432) + Redis (6379)
cd backend
npx prisma db push                # esquema completo actual; NO usar `migrate deploy` (la carpeta de migraciones esta incompleta)
npm run seed:minimal
```
- `docker-compose.dev.yml` es solo un override para correr el `backend` dentro de Docker; el flujo normal es `npm run start:dev` fuera de Docker contra los contenedores `db`/`redis`.
- `prisma db push` avisa que borrara tablas que crea el servidor al arrancar (p. ej. `AuthAttempt`): **no aceptar** (`--accept-data-loss`); arrancar el servidor y se crean solas, como en produccion.
- Datos reales de produccion: solo lectura por Cloud SQL Auth Proxy (ver `AGENTS.md`), nunca como `DATABASE_URL` por defecto.

### Patron de tests unitarios del backend
Los servicios reciben un unico `PrismaService`, asi que los specs instancian la clase directo (`new XService(mockPrisma as unknown as PrismaService)`) sin `TestingModule`. `mockPrisma` es un objeto plano de `jest.fn()` con la forma de los delegados que el servicio usa. Ejemplos: `custodias.service.spec.ts`, `permissions.service.spec.ts`, `ventas-contratos.service.spec.ts` (este usa `jest.mock('fs')` / `jest.mock('axios')`: siempre auto-mock; espiar el `fs` real da «Cannot redefine property»). `eslint.config.mjs` baja `no-unsafe-*`/`unbound-method` a warning en `**/*.spec.ts`.

## Arquitectura transversal

### Despliegue
Todo sale de `cloudbuild.yaml` al empujar a `main` (ver `AGENTS.md`, «Despliegue»): backend (solo API) a Cloud Run y frontend a Firebase Hosting en el mismo build; el frontend se publica solo después de que Cloud Run termine de desplegar el backend. `firebase.json` reenvia `/api/**`, `/health` y `/docs/**` de Hosting a Cloud Run, y `app.gemeseg.com` es dominio personalizado sobre Hosting.
- GitHub Actions (`.github/workflows/`) NO despliega: `compuertas.yml` corre en todo PR (build, pruebas, secretos, dependencias) y `fusionar.yml` fusiona solo las ramas `claude/mejora-<id>` de «Aprobar y ejecutar» (Mejora continua) cuando pasan las compuertas y la app confirma la aprobacion; ese merge a `main` dispara el deploy de siempre. Antes de fusionar lo prueba Cloud Build con una copia de los datos de produccion (`cloudbuild-revision.yaml`) y despues de publicar se revisa produccion. Ningun PR puede tocar `.github/` ni esa revision y fusionarse solo. Detalle en `.agents/modules/mejora-continua.md`.
- No meter el frontend en `backend/Dockerfile`: es un paso aparte para que un fallo del frontend no bloquee el backend.
- El paso de Firebase usa el builder oficial `us-docker.pkg.dev/firebase-cli/us/firebase` con la identidad ambiental de la cuenta de servicio de Cloud Build. No usar `npx firebase-tools` sobre `node:20` (no toma esa identidad) ni un token personal `firebase login:ci` (se revoca), ni claves de service account (la politica de la organizacion las bloquea).
- Variables de entorno de Cloud Run y secretos: solo en `cloudbuild.yaml` (`--set-env-vars`, `--set-secrets`); lo puesto a mano en la consola se pierde en el siguiente deploy. Pool de Prisma limitado a 3 (`DATABASE_POOL_MAX`).
- `REDIS_HOST` vacio en produccion: `CacheService` queda desactivado (todo `get()` devuelve `null`); en local si hay cache real, asi que un camino de cache-hit probado en local puede no ocurrir en produccion.
- Sin `GOOGLE_SERVICE_ACCOUNT_JSON`, todo lo de Drive (RRHH: Reclutamiento, Cumplimiento, Guardias) falla en produccion aunque funcione en local.

### Tareas programadas: endpoints HTTP llamados por Cloud Scheduler, nunca `@Cron`
`ScheduleModule` existe pero nada usa `@Cron` (con `--min-instances=0` la instancia puede estar dormida y Redis/BullMQ esta apagado). Los trabajos son endpoints publicos protegidos con el header `x-cron-secret` = `CRON_SECRET` (sin variable → 404, header incorrecto → 401, `?dryRun=true` lista sin enviar). Endpoints: recordatorios de tareas `POST /tasks/reminders-cron/run`; Contratacion Publica `entregas-cron/recordatorios`; Ventas `POST /ventas/renovaciones-cron/generar`; RRHH `POST /personal/vencimientos-cron/run`; Operaciones `POST /operaciones/resumen-cron/run`; Bitacora `POST /bitacora/google-cron/sincronizar`; Custodias «Procedimientos» `POST /custodias/procedimientos-cron/vencimientos` (aviso de documentos por vencer; Cloud Scheduler no creado); Custodias «seguimiento» `POST /custodias/seguimiento-cron/revisar` (revisa marcaciones atrasadas y limpia puntos de ubicacion viejos; NO se crea el Cloud Scheduler por decision: la oficina deja Monitoreo abierto durante los viajes y ahi se calculan las alertas); Marketing `POST /marketing/propuestas-cron/run` (el agente propone campanas los lunes; job sin crear). Evolucion `POST /evolucion/cierre-mensual` (cierra las fotos del mes anterior; solo endpoint con clave, Cloud Scheduler NO creado; ver `evolucion.md`). Cada Cloud Scheduler job se crea aparte; el detalle de cada uno esta en su modulo.
- Un secreto nuevo se crea en Secret Manager ANTES de anadirlo a `--set-secrets`.
- Nunca imprimir la salida de `gcloud scheduler jobs create/update` (muestra `x-cron-secret` en claro). `gcloud` local apunta a otro proyecto por defecto: pasar siempre `--project=mejora-gemeseg`.

### Archivos que deben sobrevivir un reinicio van por `StoredFile`
El disco de Cloud Run se borra al reciclar la instancia. Todo archivo que la app genere o reciba y deba conservarse (plantillas `.docx` de Ventas y Contratacion Publica, PDFs de contratos, logos, fotos de bitacoras) se guarda con `common/utils/stored-file.util.ts`: el contenido va a la tabla `StoredFile` (clave logica unica, p. ej. `ventas/contracts/<archivo>.pdf`) y el disco es solo cache (lee disco → BD). `ventas/ventas-files.util.ts` agrupa rutas y claves de Ventas. Nunca `fs.writeFileSync` directo para algo que deba persistir.

### Tablas y columnas nuevas se crean al arrancar (los deploys no corren migraciones)
- **Tablas nuevas:** las crean servicios de esquema propios al arrancar (`VentasSchemaService`, `bitacora.schema.ts`, `contabilidad.schema.ts`, `UserPreference`…); suelen no tener modelo Prisma.
- **Columna nueva en una tabla EXISTENTE:** Prisma selecciona todas las columnas del modelo en cada consulta, asi que declarar en `schema.prisma` una columna que produccion aun no tiene rompe toda consulta a esa tabla (para `User`, todo login). Se agrega con `ADD COLUMN IF NOT EXISTS` dentro de `PrismaService.onModuleInit`, justo despues de conectar (ejemplo: `src/prisma/user-phone.schema.ts`); si falla, el servidor no debe arrancar. Aditiva y nullable para poder revertir el deploy. La carpeta `prisma/migrations/<fecha>_*` queda solo como referencia.

### Seguridad de sesion
- `User.password` se omite de toda consulta (`PrismaService` con `omit` global; solo `auth.service.ts` la pide). Sin registro publico. Login, solicitud de restablecer y cambio de contrasena tienen limite de intentos (`AuthAttempt`). Detalle en `users.md`.
- Cambiar o restablecer la contrasena cierra las otras sesiones (`UserSessionCutoff`, `auth/session-cutoff.service.ts`; `JwtStrategy` rechaza tokens con `iat` anterior, falla abierto, cache de 30 s).
- Autorizacion en dos capas (rol + seccion) y como agregar un modulo: ver `AGENTS.md`, «Permisos». Estado actual de las secciones: `alwaysEnabled` solo DASHBOARD, PROJECTS, ADMIN y COMPANY_SETTINGS (Mi Empresa); SISTEMAS se activa por empresa (solo `gemeseg` lo tiene); QUEJAS y ENCUESTAS las asigna el super admin por empresa y, si las tiene, las ve toda su gente; al activar modulos nuevos en una empresa, sus administradores los reciben solos; Administracion, Mi Empresa y Permisos usuarios mandan por casillas Ver/Escribir (el ADMIN de empresa siempre las tiene); los usuarios antiguos sin filas se cerraron una vez (migracion `permisos-usuarios-cerrados-2026-11`).

### Multitenencia por `companyId`
`User.companyId` es el unico limite de tenencia; el resto de los datos (proyectos, tareas, cacao, ventas…) se aisla indirectamente por el usuario que actua, no con un filtro `companyId` propio en todos lados: revisar la consulta de cada servicio antes de asumir aislamiento. `companyId: null` significa super admin, no «sin empresa».

### Modulos de dominio (`backend/src/modules/`)
Cada uno es un modulo NestJS autocontenido en `app.module.ts`. Que hace y que reglas tiene cada uno: `.agents/modules/<modulo>.md` (indice en `AGENTS.md`). Puntos que cruzan archivos:
- `cacao/` (linea blanca por empresa), `custodias/` (viajes y guia digital «Custodias en campo»; menu propio «Custodias» con su propia seccion de permisos CUSTODIAS (desde 2026-12-08); su configuracion es `/custodias/configuracion` (5 pestanas); incluye «Procedimientos», el seguimiento con «Monitoreo» (alertas calculadas con la oficina abierta) y el envio automatico al cliente al llegar (encendido por defecto, tambien en produccion; fuera de produccion el correo solo sale a `CORREO_PRUEBA_PERMITIDOS`); incluye tres paginas publicas del frontend, `/campo`, `/guia-fotos/:token` y el portal de clientes `/portal` (API `/api/portal-custodias/*`, modulos `custodias-portal/` y `custodias-clientes/`; el cliente NO es un `User`: correo y contrasena propios y token `cp_…`), y las rutas sin sesion de usuario `/api/custodias/campo/*`, que se protegen con token de celular + sesion de custodio; las fotos van a un bucket de Google Cloud Storage si existe `CUSTODIAS_FOTOS_BUCKET` y, si no, a `StoredFile`; `main.ts` da un limite JSON de 600 KB solo a la ruta de firmas y ese lector NO se debe simplificar, ver `custodias.md`), `contabilidad/` (pagos de custodias), `contratacion-publica/` (en el codigo viven tambien los contratos, puestos, horarios y bitacoras de guardiania, que son el modulo Operaciones), `operaciones-inventario/`, `personal/` (RRHH), `ventas/` (CRM, Cotizador, Documentacion y firma con SignWell), `whatsapp-bot/`, `bitacora/` (con la extension `extension-bitacora/`).
- Toda llamada a la IA (Vertex) se anota en la tabla `IaLlamada` (modulo global `ai/ia-llamadas/`, sin modelo Prisma, retencion de 30 dias): `VertexChatClient.sendChat` con `registro` o `medirIa` en las llamadas directas. Alimenta la pestaña «Oficina» de Sistemas → Agentes; una llamada nueva sin registrar no aparece alli. Detalle: `agents-ai.md` punto 10.
- Varios integran servicios externos (Google Drive via `googleapis`, SignWell, Meta, Vertex AI): comprobar llaves en entorno/Secret Manager antes de asumir que algo funciona en local.
- Reglas de precio duplicadas: `backend/.../cotizador-precios.util.ts` copia `frontend/src/utils/cotizador/pricing.ts`; un cambio de regla se hace en AMBOS.
- Vocabulario y nombres de pantalla de Ventas (Posibles clientes, Directorio, Oportunidades, Contratos, Documentacion): `ventas-contratos.md`, seccion 17. Las claves de etapa (`RECIBIDO`…`RECHAZADO`) estan hardcodeadas en analitica e IA: solo se cambian etiquetas, nunca claves.

### Frontend
**Todo cambio de pantalla se verifica a ojo en el navegador (1530×740, sin scroll horizontal, formato de la app en cada botón y campo) antes de entregarlo: UX §31.** Reglas de layout, cabeceras, tablas, filtros y modales: `.agents/modules/frontend-ui.md`. Cada ruta de modulo va dentro de `<SectionRoute section="...">` en `App.tsx`.
