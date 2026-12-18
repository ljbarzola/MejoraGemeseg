# Permisos de la empresa (Operaciones y Contratación Pública)

Módulo nuevo (2026-12-17). **Rediseño simple el mismo día**: la primera versión (requisitos, comentarios, decisión de renovar, historial) le pareció confusa a Leidy y se quitó. Plan y razones: Google Doc «Permisos», sección 8.

## Qué hace hoy
- Lo principal es el **ESTADO**: Contratación Pública (Josselin) comprueba que cada permiso exista y esté vigente; Operaciones los tramita y actualiza.
- Una sola pantalla «Permisos» con los MISMOS datos en `/operaciones/permisos` y `/contratacion-publica/permisos` (cada ruta dentro de su `SectionRoute`; el menú la muestra en ambos). Acceso: `@SectionAny(['OPERACIONES','CONTRATACION_PUBLICA'], 'view'|'write')`; el encabezado `X-Modulo` decide qué sección manda.
- **Pestaña «Permisos»**: 3 cifras que filtran (Vencidos, Por vencer, Faltan) y una fila por permiso: permiso, provincia, vence, estado con semáforo (verde vigente; amarillo si faltan 90 días o menos; rojo vencido; gris «No vence»), quién lo tramita. Clic en el nombre abre el PDF. `ColumnFilter` en cada cabecera, «Columnas», exportar, «Ver archivados». «Faltan» cuenta los tipos esenciales sin permiso cargado (`TIPOS_ESENCIALES`: operación, tenencia, uniformes, convenio marco, póliza RC, póliza de vida; salen como fila «Falta» con botón «Agregar») y los permisos que vencen pero no tienen fecha («Sin fecha»).
- **«Agregar» / «Actualizar»** (solo quien escribe): una ventana con tipo, provincia (obligatoria solo en agencia y sucursal), número, vencimiento, quién lo tramita (nombre y correo), PDF y nota. Renovar = fecha nueva + PDF nuevo (el PDF viejo se reemplaza; ya no hay historial). Si se guarda el permiso y falla el PDF, el reintento solo sube el PDF.
- **Pestaña «Por provincia»**: una fila por provincia con puestos activos (contratos ACTIVO, públicos y privados: decisión de Leidy; sale de `CPPuestoServicio` → `CPContrato` → `CPEntidadPublica.provincia`). Rojo: hay puestos y no hay permiso vigente de agencia ni de sucursal en esa provincia. Amarillo: llegó al límite de puestos (10 por defecto, configurable en la misma pestaña, tabla `OpPermisoConfig`) y falta el permiso de sucursal. Gris: puestos cuya entidad no tiene provincia. Es la única lista de chequeo. Dos tipos: «Permiso de agencia (por provincia)» (`SUCURSAL`) y «Permiso de sucursal» (`SUCURSAL_LOCAL`). El permiso de agencia es solo un documento con el campo provincia (dicho por Leidy).
- **Avisos** en la campana a 90, 60 y 30 días, el día que vence y cuando ya venció (el convenio marco desde 180); una sola vez por hito (`hitosAvisados`, se reinicia al cambiar la fecha). Reciben quien lo tramita y quienes escriben en CP. Correo listo pero apagado: solo a quien lo active en Perfil → Avisos → «Permisos de la empresa» (`notificaciones:permisos`).
- Revisión diaria: `POST /operaciones/permisos-cron/run` con `x-cron-secret` (404 sin `CRON_SECRET`, 401 si no coincide, `?dryRun=true`). **Cloud Scheduler NO está creado**; mientras tanto la revisión corre sola 1 vez al día por empresa cuando alguien abre la lista (`revisarSiToca`).
- **Tarjeta para el Dashboard de CP**: endpoint `GET /operaciones/permisos/resumen` y componente suelto `frontend/src/components/operaciones/PermisosTarjeta.tsx` (`<PermisosTarjeta />`). NO está puesto en el Dashboard: lo integra quien lleve ese dashboard.

## Dónde está
- Backend: `backend/src/modules/operaciones-permisos/` (`permisos.schema.ts` crea las tablas al arrancar; `permisos.util.ts` reglas puras y los 12 tipos; `permisos.service.ts`; `permisos-avisos.service.ts`; `permisos.controller.ts` + cron; DTOs). Tablas sin modelo Prisma (SQL crudo): `OpPermisoTipo`, `OpPermiso`, `OpPermisoConfig`. Archivos en `StoredFile`, clave `operaciones/permisos/<companyId>/<uuid>.<ext>`.
- Tablas que ya NO se usan (se dejaron, no se borran): `OpPermisoRequisito`, `OpPermisoComentario`, `OpPermisoHistorial` y las columnas `enTramite`, `decision`, `decisionMotivo` de `OpPermiso`.
- Frontend: `frontend/src/pages/operaciones/permisos/` (`PermisosPage`, `PorProvinciaTab`, `PermisoFormModal`, `ArchivoPermisoInput`, `permisosUi.ts`, `permisos.css`), `services/permisos.service.ts`, `types/permisos.ts`.
- Compartidos tocados: `app.module.ts`, `App.tsx`, `Sidebar.tsx`, `ProfilePage.tsx` (entrada de avisos, acepta `tambien`), `avisos-correo.util.ts` (`AVISOS_CLAVES.PERMISOS`), índice de `AGENTS.md`.

## Reglas y trampas
- Toda consulta valida `companyId`. Un permiso se guarda solo con el tipo (el resto es opcional) salvo la provincia en agencia/sucursal.
- Rutas fijas (`resumen`, `por-provincia`, `umbral-puestos`) van ANTES de `:id` en el controlador.
- El catálogo se completa solo (idempotente): `asegurarCatalogo` agrega los tipos que falten sin tocar los que la empresa editó. Los tipos ya no se editan desde la pantalla (lista fija); los endpoints `POST/PUT tipos` siguen en la API por si se quiere una pantalla en Configuración.
- Las provincias se comparan sin tildes ni mayúsculas. Un permiso de agencia cuya provincia no coincide con la de las entidades no se ve en «Por provincia».
- Exportar a Excel/PDF reutiliza `/ventas/exportar-tabla`, que pide la sección VENTAS (solo ver); CSV funciona siempre.
- `npm run build` del front falla en main por `CampoPage.tsx(142)` `'estado'` sin usar (ajeno); `npx vite build` compila.

## Pendiente
- Poner `<PermisosTarjeta />` en el Dashboard de CP (y, si se quiere, un contador en la franja).
- Crear el Cloud Scheduler del cron.
- Cargar los permisos reales de Gemeseg y confirmar con Operaciones el documento real de agencia.
- Más adelante (no pedido ahora): pestaña «Armas» leyendo el inventario, «Usar el vigente» en Documentos del mes de CP, aviso de riesgo en «CUR y cobros», recordatorio de 15 días al SERCOP, edición de días de aviso en Configuración.
