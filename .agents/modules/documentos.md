# Documentos (módulo propio, 2026-12-18)

Un solo módulo para los **documentos con vigencia** de la empresa y para **pedir/entregar** documentos entre áreas. Ruta `/documentos` (cualquier usuario autenticado de empresa; sin `SectionRoute`). Código: `backend/src/modules/documentos/`, `frontend/src/components/documentos/biblioteca/`, `pages/documentos/DocumentosPage.tsx`. Los pedidos siguen viviendo en `contratacion-publica/entregas` (ver `contratacion-publica.md`); aquí está lo nuevo. Dueño de la parte de documentos: Operaciones. No es tareas: solo documentación con vigencia/renovación (Persona se queda en RRHH).

## Pestañas
- **Para mí**: lo que me pidieron. Entregar = archivo, enlace o **solo una nota** (si el tipo no exige archivo) o **«Usar el vigente»** (copia del documento ya cargado; no en una renovación).
- **Pedidos**: lo que pedí yo + (si escribe en CP) todo lo de CP. Filtros «Todos / Por aprobar / **Del mes**» («Del mes» = pedidos de entidad). Quien pidió aprueba/rechaza (rechazo con motivo). `?pestana=cp` y `?pestana=empresa` siguen funcionando (apuntan a Pedidos y Documentos).
- **Documentos** (ve Operaciones o CP; sube/actualiza quien escribe en Operaciones o CP): lista con semáforo, 3 cifras clicables (Vencidos / Por renovar / Faltan), botones de alcance, «Renovar desde», «Verificar» (enlace del tipo), versiones, «Tipos».
- **Por provincia**: puestos activos (públicos y privados) por provincia frente a permisos de agencia/sucursal; límite editable (por defecto 10, `DocConfig.umbralPuestos`).

## Datos (tablas sin modelo Prisma, DDL al arrancar en `documentos.schema.ts`)
- `DocTipo` (reutilizable; cualquiera que pida puede crear uno; duplicado exacto normalizado se rechaza; el catálogo base se siembra idempotente por empresa: operación [con enlace SICOSEP], agencia, sucursal, tenencia de armas, permisos de armas, uniformes, convenio marco [renovar 180 días], póliza RC, póliza de vida y accidentes). Campos: alcance por defecto, vence, vigenciaMeses, diasRenovar (90), diasAviso (90,60,30 y el día), exigeArchivo (no), enlaceVerificar.
- `DocDocumento` (alcance GENERAL | PROVINCIA | ENTIDAD | ARMA; guarda nombre de entidad/serie como texto), `DocVersion` (archivo en Drive, enlace o nota; la vigente = `esActual`; las anteriores no se borran), `DocConfig`.
- Columnas aditivas en `CPEntregaDocumento`: `tipoId`, `documentoId`, `versionId`, `notaEntrega` (en `src/prisma/cp-entregas-entidad-libre.schema.ts`; SIN modelo Prisma: solo SQL directo).

## Reglas
- **Vence** es una sola fecha; **Renovar desde = Vence − diasRenovar** (calculado). Estados: Vigente / **Por renovar** (desde esa fecha) / Vencido / No vence; chip «En renovación» si hay un pedido de renovación abierto. Se carga ya vigente, sin aprobación.
- **Renovar** = crear un pedido ligado al documento (`documentoId`). Al **aprobar** ese pedido (hace falta la nueva fecha «Vence»; `planDeAprobacion` valida ANTES de aprobar, `aplicarAprobacion` después) lo entregado pasa a ser la versión vigente y la anterior queda en «Versiones anteriores».
- **Alcance Arma**: al guardar, número y vencimiento se copian a `InvArma.permisoNumero/permisoVence` (solo ahí; las lecturas existentes no cambian).
- **Eliminar una entidad** no deja documentos huérfanos: `DocDocumento.entidadId` pasa a NULL (queda el nombre) y el diálogo de impacto lo cuenta (`documentosDeEmpresa`).
- **Drive**: archivos bajo la carpeta «Documentación de la empresa» de CP (`CP_ENTREGAS`), subcarpetas General / provincia / entidad / Armas. Sin credenciales (equipo local) subir archivo falla con un mensaje corto («Google Drive no está conectado en este equipo. Pega un enlace al documento o escribe una nota.») y se puede guardar con enlace o nota. Nunca se escribe en el Drive real desde pruebas.
- **Avisos**: campana (sin correo) a 90/60/30 días y el día del vencimiento (el convenio también a 180), una vez por hito, a quien escribe en CP + el responsable. `POST /documentos-cron/run` con `x-cron-secret` (+ `?dryRun=true`); además `revisarSiToca` al abrir la lista. Cloud Scheduler NO creado.
- **API** (`/documentos`): `GET /`, `GET|POST tipos`, `PUT tipos/:id`, `GET vigentes?tipoId=`, `GET responsables|entidades|armas|resumen|por-provincia`, `PUT umbral-puestos`, `GET por-entidad/:id`, `POST /` y `PATCH :id` (multipart, campo `archivo`), `GET :id/versiones|archivo`, `POST :id/archivar|restaurar`. Las dos últimas (archivar) no tienen pantalla todavía.
- **Piezas sueltas para integrar**: `DocumentosTarjeta` (tarjeta para el Dashboard de CP; NO está puesta en ningún dashboard) y `DocumentosDeEntidad` (tarjeta de la ficha de entidad; sí está en `EntidadResumen`).
- Pendiente: pantalla para ver/restaurar archivados; revisión con IA de documentos de la empresa (P5, no hecha); Cloud Scheduler.
