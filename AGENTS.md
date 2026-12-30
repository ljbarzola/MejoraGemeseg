# Gemeseg Mejora - Guia para agentes

Reglas globales del proyecto. Las reglas de cada modulo estan en `.agents/modules/<modulo>.md` (ver «Modulos»): leer solo el del modulo que se toca. `CLAUDE.md` anade comandos y arquitectura transversal. Las reglas de pantalla estan en `.agents/modules/frontend-ui.md` y `.agents/RECOMENDACIONES_UX_UI.md`. El schema (`backend/prisma/schema.prisma`) es la unica fuente de modelos y enums.

## Contexto
- **Empresa:** GEMESEG (Ecuador). Ecosistema web (no movil) para centralizar y automatizar procesos internos; multiempresa (white-label).
- **URLs:** app `https://app.gemeseg.com` (dominio sobre Firebase Hosting, que reenvia `/api/**`, `/health`, `/docs/**` a Cloud Run); `https://mejora-gemeseg.web.app`; API Docs (Swagger) en `/docs` del backend.

## Stack
- **Backend:** NestJS v11 + TypeScript, Prisma v7 (`prisma.config.js`; `schema.prisma` NO lleva `url` en el datasource), PostgreSQL 16, Passport JWT (7 dias) + bcryptjs, class-validator, Swagger.
- **IA:** Google Vertex AI (Gemini) para el chat y la revision de documentos. No usar GitHub Models. Ver `agents-ai.md`.
- **Frontend:** React 18 + Vite, react-router-dom, React Hook Form + Zod, Axios con interceptor JWT, CSS propio con paleta corporativa.
- **Produccion (GCP, proyecto `mejora-gemeseg`):** Cloud SQL PostgreSQL 16 (`gemeseg-db`), Cloud Run (`mejora-gemeseg-backend`, us-central1), Firebase Hosting, Artifact Registry, Secret Manager.
- **Desarrollo:** Postgres 16 y Redis en Docker, backend `localhost:3000`, frontend `localhost:5173`.

## Convenciones de codigo
- **NestJS:** un modulo por dominio; DTOs con `class-validator` en toda entrada; `@Roles(UserRole.ADMIN)` + `RolesGuard`; responses consistentes; nombres en ingles. El id del usuario autenticado es `req.user.userId` (no `sub`); `companyId` y `role` salen de `req.user` y filtran los datos.
- **React:** componentes PascalCase; servicios Axios en `src/services/`, paginas en `src/pages/`, tipos en `src/types/`; `noUnusedLocals`/`noUnusedParameters` activos.
- **Prisma:** migraciones con `prisma migrate dev --name <nombre>`; seed en `prisma/seed.js`. Las tablas y columnas nuevas se crean ademas al arrancar (ver `CLAUDE.md`).
- **TypeScript:** sin `any` sin justificacion.
- **Datos que pueden faltar:** nunca leer `lista[0]` ni encadenar propiedades de algo que puede faltar (haciendas, contenedores, sellos, rutas, personal) sin comprobarlo. Si un dato es opcional en la validacion, el guardado debe funcionar sin el (el servidor deriva de la guia lo que haga falta). En los `catch` del navegador, `console.error(err)` ademas del mensaje corto al usuario. Al probar un formulario con listas: crear con un elemento, editarlo quitando el ultimo y guardar.

## Git y entrega
- Ramas: `main` (produccion), `feature/<nombre>`, `fix/<nombre>`. `git pull origin main` ANTES de crear una rama. Commits `feat:`, `fix:`, `refactor:`, `docs:`, `test:`. Nunca commits directos a `main`.
- **Push, PR y merge solo con autorizacion explicita del usuario en ese momento.** Al terminar un bloque: verificar que compila y que la prueba manual pasa; luego, con permiso, commit → push → PR hacia `main` con resumen, como verificarlo y lo pendiente.
- Autoria: `Leidy Barzola <sistemas@gemeseg.com>`, nunca el asistente. Sin trailers de IA (`Co-Authored-By`, «Generated with») en commits ni PR.
- **El repositorio de GitHub es PUBLICO** (`ljbarzola/MejoraGemeseg`): nunca subir claves, `.env`, service accounts, contrasenas ni datos reales de personas o clientes.
- Ramas fusionadas se borran; las viejas sin fusionar se archivan como etiqueta `archive/<nombre>`. No dejar trabajo largo en `git stash`.
- Tras probar, borrar carpetas `git worktree`, bases de prueba, scripts y capturas temporales (salvo las de una funcion con problemas pendientes). En Windows un worktree puede tener `node_modules` como junction: quitar el enlace con `rmdir` antes de borrar.

## Despliegue
- **Un solo pipeline:** `cloudbuild.yaml` (Cloud Build) se dispara al empujar a `main`: construye `backend/Dockerfile` (solo API) y lo despliega en Cloud Run; luego construye el frontend y lo despliega en Firebase Hosting. No se despliega a mano con `firebase deploy` ni `gcloud run deploy`. GitHub Actions (`.github/workflows/`) solo hace de **compuertas de PR** y de **fusion automatica de las mejoras aprobadas** en Sistemas → Mejora continua (ver `mejora-continua.md`); nunca despliega: no reintroducir un deploy por esa via.
- Los secretos de Cloud Run son los de `--set-secrets` en `cloudbuild.yaml`; un secreto nuevo se crea en Secret Manager ANTES de anadirlo ahi, o el despliegue falla. Nunca `.env` en produccion.
- `GOOGLE_SERVICE_ACCOUNT_JSON` es el contenido de `backend/google-service-account.json` (gitignored, no entra a la imagen); si se rota la cuenta, actualizar tambien el secreto.
- Frontend: `VITE_API_URL` apunta a la API; nunca hardcodear URLs.
- **Local:** `docker compose up -d db redis`, luego en `backend/`: `npx prisma generate`, `npx prisma db push`, `npm run seed:minimal`. La BD local esta separada de produccion. Variables: `DATABASE_URL` (Postgres del `docker-compose.yml`), `JWT_SECRET` (largo, aleatorio, distinto al de produccion), `FRONTEND_URL`; opcionales `GOOGLE_VERTEX_*` (sin ellas la IA cae a modo mock) y las de Bitacora (ver `bitacora.md`).
- **Produccion solo lectura:** unicamente por Cloud SQL Auth Proxy (`mejora-gemeseg:us-central1:gemeseg-db`, puerto local alterno) con una `DATABASE_URL` temporal; nunca conexion directa a la IP publica ni como `.env` por defecto.
- **Cloud SQL (`gemeseg-db`):** conexion de Cloud Run por socket del conector; SSL obligatorio en acceso directo y sin redes autorizadas; copia diaria nativa (7 retenidas, sin PITR) mas copia manual antes de cada deploy con cambios de esquema o datos (`gcloud sql backups create --instance=gemeseg-db --project=mejora-gemeseg`); proteccion contra borrado activa; mantenimiento fijo domingo 06:00 UTC; una zona, region `us-central1`; `db-f1-micro` (no subir pool Prisma `max=3` ni `max-instances`); Cloud Run `--min-instances=0` (cold start). Alertas de copia fallida llegan al correo de Sistemas. `cloudbuild.weekly-backup.yaml` esta sin uso: su job se borro. Pasa siempre `--project=mejora-gemeseg` en `gcloud`.

## Autenticacion
Login `POST /auth/login` devuelve JWT `{ sub, email, role }` (7 dias, bcrypt salt 10). No hay registro publico: las cuentas las crea un administrador (`POST /users`). Detalle y endurecimiento en `users.md`.

## Reglas de negocio generales
- **Super Admin** (`companyId: null`): ve y gestiona todas las empresas y secciones. **Admin de empresa:** solo su empresa; es OWNER automatico de todos los proyectos de su empresa y no aparece como miembro para usuarios normales.
- **Proyectos:** cualquier usuario autenticado crea; OWNER y MEMBER editan; solo OWNER/ADMIN eliminan. Owners agregan/quitan miembros, no pueden quitar al ultimo OWNER ni a si mismos. Viewers ven los botones deshabilitados (no ocultos) y no crean ni editan tareas. Detalle en `proyectos-tareas.md`.
- **Empresas (white-label):** nombre, slug, logo, colores, dominio de correo; usuarios ligados por `companyId`; proyectos y datos se filtran por membresia. `GET /companies/slug/:slug` es publico (branding del login). El logo se guarda en `StoredFile` y se sirve en `GET /api/uploads/logos/:archivo`; toda pantalla que muestre un logo usa `resolveLogoUrl` de `ThemeContext`.
- **Agentes de IA:** solo ADMIN los gestiona; el `agentId` del chat se valida en cada mensaje (asignacion o creador; el de Ventas exige ademas permiso de Ventas). Ver `agents-ai.md`.
- **Oficina de agentes** (pestaña «Oficina» de Sistemas → Agentes, `/sistemas/agentes?pestana=oficina`, 2026-12-14): vista de solo lectura con lo que hace cada agente o funcion de IA y su costo estimado; la ven Sistemas (ver), ADMIN de empresa y MANAGER (este ultimo sin contenido de conversaciones). Toda llamada nueva a la IA debe anotarse en `IaLlamada` (ver `agents-ai.md` punto 10).

### Permisos: dos capas independientes (revisar ambas en toda ruta nueva)
1. **RolesGuard** (`@Roles(...)`): rol grueso ADMIN/MANAGER/EMPLOYEE por endpoint.
2. **Secciones** (`PermissionsService`, `ALL_SECTIONS`): DASHBOARD, PROJECTS, ADMIN, CACAO, COMPANY_SETTINGS, COMPANIES, RRHH, VENTAS, CONTRATACION_PUBLICA, OPERACIONES, SISTEMAS, BITACORA, CONTABILIDAD, MARKETING, GERENCIA (cerrada por defecto, ver `evolucion.md`), QUEJAS, ENCUESTAS. Una seccion se ve si es `alwaysEnabled` o la activa el super admin por empresa (`CompanySection`); dentro, `UserPermission.canView/canWrite` restringe por usuario. CUSTODIAS y TOOLS no son secciones: las gobiernan OPERACIONES y SISTEMAS.
- **Al agregar un modulo:** anadirlo a `ALL_SECTIONS`, proteger sus endpoints (`@UseGuards(AuthGuard('jwt'), SectionPermissionGuard)` + `@Section('SECCION', 'view'|'write')`) y envolver sus rutas front en `<SectionRoute section="...">`. Un endpoint con `RolesGuard` correcto sigue expuesto si falta la seccion.
- `SectionPermissionGuard` (usar cuando el acceso depende del modulo, no del cargo): super admin pasa; seccion no habilitada → 403; con fila `UserPermission` manda su `canView/canWrite`; **sin fila se permite** (default permisivo para usuarios antiguos, cubierto por test: no invertirlo), salvo en las secciones cerradas por defecto (`SECCIONES_CERRADAS_POR_DEFECTO`: SISTEMAS, BITACORA, CONTABILIDAD), donde sin fila no hay acceso. **Ademas, en «solo ver sin fila»** (`SECCIONES_SOLO_VER_SIN_FILA`: CONTRATACION_PUBLICA, OPERACIONES, CUSTODIAS y, desde 2026-12-28, RRHH) sin fila se ve pero no se escribe, aunque la seccion sea fija para todos. Solo en RRHH el ADMIN de la empresa escribe sin fila (`SECCIONES_ADMIN_ESCRIBE_SIN_FILA`). Sin fila puede quedar alguien cuando la empresa activa un modulo despues de guardarle los permisos (la pantalla solo guarda los modulos activos).
- Un usuario nuevo no debe depender del default permisivo: `UsersService.create()` siembra filas explicitas (ver `users.md`).
- **Que es «de siempre» y que se asigna por empresa (2026-11-26):** `alwaysEnabled` = DASHBOARD, PROJECTS, ADMIN y COMPANY_SETTINGS (toda empresa, aun recien creada y sin modulos, puede poner su logo y colores). **SISTEMAS ya NO es `alwaysEnabled`**: es la pantalla interna de TI de Gemeseg y se activa por empresa como Cacao o Ventas; la migracion de una sola vez `sistemas-seccion.schema.ts` (clave `sistemas-por-empresa-2026-11` en `MigracionDatos`) la deja encendida solo en la empresa de slug `gemeseg` y borra las filas `CompanySection` SISTEMAS de las demas (no toca `UserPermission`; solo corre si la empresa `gemeseg` existe). DASHBOARD y PROJECTS son `siempreVisible` y no se niegan por usuario.
- **QUEJAS y ENCUESTAS (Enviar una queja y Encuestas del empleado)** son secciones nuevas con `abiertaSiActiva`: el super admin las asigna por empresa; si la empresa las tiene, las ve TODA su gente (`SECCIONES_ABIERTAS_SI_ACTIVA`, entran en `getFixedSections` y `fixedForAll` en `getCompanySections`); si no, nadie (menu `Sidebar` y rutas `/rrhh/quejas` y `/rrhh/encuestas` con `SectionRoute`). Los endpoints del lado del empleado (responder encuesta, enviar queja) siguen sin guard de seccion: el cierre es de menu y ruta. La gestion sigue siendo de RRHH.
- **Administradores reciben lo nuevo:** cuando el super admin activa en una empresa modulos que no son `alwaysEnabled` (`setCompanySections`), `darSeccionesAAdministradores` da `canView/canWrite` a cada ADMIN de esa empresa (solo anade; no toca filas existentes ni a otros usuarios). Hace falta porque varias secciones son cerradas por defecto. El ADMIN de empresa nunca pierde Administracion ni Mi Empresa (`esAdminDeEmpresaEnSeccionBase`, backend y `usePermissions`).
- **Migracion de una sola vez `permisos-usuarios.schema.ts`** (clave `permisos-usuarios-cerrados-2026-11`, desde `PermissionsService.onModuleInit`, cada migracion en su propio try/catch para no tumbar el arranque): (1) enciende QUEJAS y ENCUESTAS en las empresas que ya tienen RRHH; (2) a cada usuario ACTIVO con empresa, que no sea ADMIN y no tenga NINGUNA fila `UserPermission`, le crea filas «denegado» en todo salvo lo fijo (el Gerente conserva «Ver» en Administracion y Mi Empresa). Quien ya tenia filas no se toca. Despues de esto «sin fila = permitido» sigue vigente en el codigo, pero ya no hay usuarios antiguos sin filas. Antes de desplegar, revisar en produccion cuantos usuarios activos no tienen `UserPermission`: perderan modulos hasta que su administrador se los de.
- **Modulos fijos por empresa** (`CompanySection.fixedForAll`, `POST /permissions/sections/:companyId/fixed`, `SetFixedSectionsDto` acepta lista vacia): se ignoran en la capa `UserPermission` sin borrar el dato individual.
- **Administracion, Mi Empresa y Permisos usuarios mandan por casillas Ver/Escribir, no por rol (2026-11-26):** los endpoints de `users`, `permissions` y `companies` (`:id`, `:id/logo`) usan `@Section('ADMIN'|'COMPANY_SETTINGS', 'view'|'write')` en vez de `@Roles(...)` (`SECCIONES_VISTA_GERENTE` ya no existe). El MANAGER nace con «Ver» en Administracion y Mi Empresa (filas explicitas en `UsersService.create`) y su administrador puede quitarselo o darle «Escribir». **Tope contra escalada:** quien no es ADMIN no crea/edita/borra administradores ni da rol ADMIN (`soloAdminToca` en `users.controller.ts`), no cambia los permisos de un administrador ni los suyos (`assertPuedeGestionarUsuario`) y solo puede dar acceso a lo que el mismo tiene (`assertPuedeOtorgar`). Crear empresas, Empresas, el panel de proyectos de Administracion y los permisos de empresa (`setCompanySections`, super admin) siguen por rol. Los botones bloqueados se ven y abren `SoloAdminDialog`.
- **Nunca redirigir a una ruta fija al negar acceso:** `SectionRoute` usa `landingRoute` (primera seccion visible; si no hay ninguna, un mensaje) para no crear bucles.
- Endpoints: `GET /permissions/my` (la sesion lo consulta al cargar; `PermissionsContext` + `usePermissions` exponen `canView`), `GET/POST /permissions/sections/:companyId` (POST solo super admin), `GET/POST /permissions/users/...`.

## Modulos
Cada modulo tiene sus reglas, decisiones y trampas en su archivo de `.agents/modules/`. Leerlo antes de tocar ese modulo.

| Modulo (ruta/seccion) | Archivo |
|---|---|
| Auth, Users, perfil, sesiones | `users.md` |
| Proyectos y tareas | `proyectos-tareas.md` |
| Sistemas: herramientas, notificaciones, correo, base de conocimiento, Oficina de agentes (menu y permisos) | `sistemas.md` |
| Agentes de IA: chat, Agente Gemeseg, Ventas, Cacao, Custodia, Oficina de agentes y registro de llamadas de IA | `agents-ai.md` (qué agentes construir después: `../PLAN_AGENTES_IA.md`) |
| Mejora continua (agente semanal) | `mejora-continua.md` |
| Recursos Humanos (Personal, Guardias, quejas, encuestas) | `recursos-humanos.md` |
| Reclutamiento | `reclutamiento.md` |
| Movimientos de personal | `movimientos-personal.md` |
| Ventas y CRM, contratos, documentacion | `ventas-contratos.md` |
| Cotizador | `ventas-cotizador.md` |
| Bot de WhatsApp | `whatsapp-bot.md` |
| Cacao | `cacao.md` |
| Marketing (campañas con IA, calendario, radar, integraciones, recursos de marca) | `marketing.md` |
| Custodias (viajes, guia digital, celular de campo, seguimiento, portal de clientes, app de Android) | `custodias.md` |
| Contabilidad | `contabilidad.md` |
| Contratacion Publica | `contratacion-publica.md` |
| Operaciones (contratos, horarios, bitacoras de guardiania, inventario, faltas) | `operaciones.md` |
| Documentos (permisos y papeles con vigencia de la empresa, pedidos y entregas entre areas) | `documentos.md` |
| Permisos de la empresa (nota: ahora viven en Documentos) | `permisos.md` |
| Bitacora del equipo | `bitacora.md` |
| Gerencia → Dashboard (evolución mes a mes, gráficos históricos) | `evolucion.md` |
| Reglas de pantalla (tablas, cabeceras, modales, filtros) | `frontend-ui.md` |

## Cambios del Cotizador en esta rama (2026-11-23)
- **Modelo del equipo:** el modelo (`CotProduct.model`, solo equipos) se muestra en la cotización junto al código y, en el PDF de la app y del enlace del cliente, **en lugar del código**. Clic en el producto abre su edición en el catálogo cuando se puede editar Ventas; si no, abre la ficha de solo lectura. Detalle: `ventas-cotizador.md` punto 16.
- **Condiciones generales por pilar de servicio:** en Configuración → Servicios hay un bloque al pie de cada pilar de servicio; los nombres de empresa (Gemeseg / Megamont / Adasmeg) se usan solo ahí, en el campo editable «Empresa», y junto a él se muestra el pilar de servicio (Seguridad Física / Monitoreo / Soluciones Tecnológicas). En el Cotizador y el resto de módulos se muestra solo el nombre del pilar de servicio. El selector del Cotizador queda al lado de «Oportunidad» y precarga las condiciones; si la persona editó el texto, pregunta antes de reemplazarlo. La cotización guarda el pilar; impresión, PDF y enlace usan el mismo campo `conditions`. Detalle: `ventas-cotizador.md` punto 17.
- **Historial del catálogo:** clave de columnas propia (`cotizador-historial-catalogo`) y `--z-popover` para que «Columnas» no se abra detrás del modal.

## Custodias (menu propio, guia digital, seguimiento, portal de clientes y app de Android; solo local, sin desplegar)
Detalle, decisiones, endpoints y tablas en `.agents/modules/custodias.md` (fases 1 y 2 «Custodias en campo»; A y B «Modulo propio y mejoras»; C seguimiento y Monitoreo; D documentos y trazabilidad; E portal, Clientes y Android). Resumen:
- **Menu y permiso:** Custodias tiene su menu (Resumen `/custodias`, Viajes `/custodias/viajes`, Monitoreo `/custodias/monitoreo`, Clientes `/custodias/clientes`, Procedimientos `/custodias/procedimientos`, Guardias `/custodias/guardias`, Configuracion `/custodias/configuracion`); lo gobierna su propia seccion CUSTODIAS (desde 2026-12-08; antes colgaba de OPERACIONES y al arrancar se copio ese acceso una sola vez). Cada modulo tiene su permiso propio: las pantallas compartidas (contratos, puestos, entidades, guardias) exigen el permiso del modulo desde donde se abren (cabecera `X-Modulo`). Operaciones tiene tambien «Guardias» (`/operaciones/guardias`, solo lectura, con «Poner cedula»: `POST /custodias/personal/cedula`; `GET /personal/guardias` acepta RRHH u OPERACIONES). Las URLs viejas (`/operaciones/viajes…`, `/operaciones/clientes`, los `?sub=` de la configuracion) redirigen. Configuracion tiene 5 pestanas: Viaje (firmas, campos, fotos, rutas), Seguimiento, Envio al cliente (correo, documentos), Celulares y PIN, Espacio.
- **Celular del custodio** (`/campo`, sin sesion de usuario: token del celular + cedula y PIN; rutas `/api/custodias/campo/*`) y **app de Android** `app-custodio-android/` (Capacitor, abre la `/campo` remota; alarma con pantalla bloqueada, ubicacion en segundo plano, dictado y compartir; compilar con JDK 21, `npm run sync:prod` y `npm run apk:release`; la llave de firma aun no existe).
- **Seguimiento (fase C):** marcaciones periodicas (intervalo y tolerancia por empresa y por viaje), ubicacion automatica cada N minutos, deteccion de paradas, alertas (`CustodiaAlerta`) y Monitoreo con alarma en la oficina (`GET /custodias/monitoreo`, `POST /custodias/monitoreo/alertas/:id/atender`, `GET /custodias/:id/mapa`). Las alertas de marcacion atrasada se calculan mientras Monitoreo o cualquier pantalla de la oficina esta abierta; el cron `POST /custodias/seguimiento-cron/revisar` existe pero por decision de Leidy NO se crea su Cloud Scheduler (Monitoreo queda abierto durante los viajes); sin ese cron tampoco corre la limpieza de puntos automaticos de 400 dias.
- **Documentos (fase D):** reporte de trazabilidad (`GET /custodias/:id/trazabilidad.pdf`, modelo FOR-SC-119), codigos BASC/ISO, ventana de envio con casillas de documentos y destinatarios, y **envio automatico al cliente al llegar, ENCENDIDO por defecto y asi en produccion (decision de Leidy)**. Fuera de produccion el correo solo sale a `CORREO_PRUEBA_PERMITIDOS` (por defecto `test@gemeseg.com`); en produccion va a clientes reales.
- **Clientes y portal (fase E):** `custodias-clientes/` (lista de clientes de Custodias; llegan solos desde Ventas al ganar una custodia) y `custodias-portal/` (portal `/portal`, API `/api/portal-custodias/*`; el cliente NO es un `User`: correo y contrasena propios, sesion `cp_…`, invitacion de 72 h y restablecer de 2 h; ve sus viajes en curso, historial con PDF y fotos y los procedimientos marcados para clientes; NUNCA ve alertas). Administracion: Custodias › Clientes › «Acceso al portal».
- **Procedimientos:** biblioteca con versiones y vencimiento; cron `POST /custodias/procedimientos-cron/vencimientos` (Cloud Scheduler NO creado).
- **Antes de desplegar:** (1) las fotos van al bucket privado `mejora-gemeseg-custodias-fotos` (creado 2026-11-25, us-central1, sin acceso publico; la cuenta `drive-sync@agentes-504115` tiene `storage.objectAdmin`), por la variable `CUSTODIAS_FOTOS_BUCKET` de `cloudbuild.yaml`; sin ella irian a la base (`StoredFile`); (2) las tablas y columnas nuevas se crean al arrancar (sin migraciones; las columnas nuevas de tablas existentes son aditivas); (3) falta correr a mano, una vez, `backend/prisma/migrations/20261202_custodias_menu_propio/migration.sql` (arregla enlaces de notificaciones ya guardadas; no es urgente); (4) `FRONTEND_URL` arma los enlaces del portal y de las fotos; (5) el envio automatico y las invitaciones del portal escriben a clientes reales.

## Cuentas de prueba
Solo en la base **local**: las crean los seeds de `backend/prisma/` (super admin, admin por empresa y empleados de ejemplo). El repo es publico: aqui no se escribe ninguna contrasena ni correo de persona. Las cuentas de seed no deben existir en produccion con contrasena de seed; antes de cada despliegue comprobar que las reales (sobre todo el super admin) tienen otra y que `JWT_SECRET` de Secret Manager no coincide con ningun ejemplo.

## LO QUE NO DEBES HACER
- Poner contrasenas en texto plano en la BD.
- Hacer commits directos a `main` sin PR.
- Usar `any` en TypeScript sin justificacion.
- Retornar contrasenas hasheadas en responses de la API.
- Crear endpoints sin validacion de DTOs.
- **Perder archivos de ramas existentes** - SIEMPRE hacer pull de main antes de crear ramas.
- Hacer push sin autorizacion del usuario.
- Hardcodear URLs de API en el frontend (usar `VITE_API_URL`).
- Usar archivos `.env` en produccion (usar Secret Manager / Firebase Hosting env vars).
- Crear endpoints sin RolesGuard cuando la accion requiere rol ADMIN.
- Hardcodear un `z-index` numerico en un boton flotante nuevo: usar la escala compartida `--z-fab`/`--z-report-btn`/`--z-panel` de `styles.css` (o sumar una variable a esa escala).

## Vista movil
Base de escritorio (sidebar fija de 240px); bajo `@media (max-width: 768px)` el sidebar es un cajon deslizante con boton hamburguesa. En pantallas nuevas: sin columnas laterales de `width` fijo (salvo `personal-split-aside`); rejillas con `minmax(min(Npx, 100%), 1fr)`; campos a 16px (iOS hace zoom por debajo); filas de botones con `flexWrap: 'wrap'` y objetivo tactil ~40px.

## Preview en dispositivo
`./scripts/deploy-preview.sh [canal] [caducidad]` publica el frontend en un canal temporal de Firebase Hosting y devuelve una URL publica para abrirla en el telefono (requiere `npx firebase-tools login`).
