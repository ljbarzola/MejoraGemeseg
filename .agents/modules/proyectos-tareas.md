# Módulo: Proyectos y Tareas

Endpoints y reglas de `/projects` y `/tasks`: membresía, tareas como ventana, tareas sin proyecto, avisos y recordatorios de vencimiento.

## Projects (`/projects`)
- `POST /projects`: cualquier autenticado; el creador queda como OWNER.
- `GET /projects`: filtrado por membresía, paginado. `pageSize` opcional (1-50, por defecto 10); la pantalla Proyectos pide 12.
- `GET /projects/admin/stats` (solo ADMIN). `GET /projects/:id`.
- `GET|POST /projects/:id/tasks`: tareas del proyecto / crear tarea.
- `GET /projects/:id/members`; `POST` agregar y `DELETE /:userId` quitar (OWNER/ADMIN); `PATCH /:userId/role` (solo ADMIN).

## Tasks (`/tasks`)
- `GET /tasks/my-tasks` («Mis tareas» de Inicio; filtros `status`, `assignedToMe`, `projectId`): solo trae tareas de proyectos donde la persona es **miembro** (`ProjectMember`) o sin proyecto asignadas a ella. La tabla del proyecto (`GET /projects/:id/tasks`) no mira membresía.
- `GET|PATCH|DELETE /tasks/:id`.
- `POST /tasks` (con `projectId` opcional); `POST /projects/:id/tasks` sigue igual.

### Tarea como ventana y estado desde la lista
- La tarea no tiene página propia: se abre como ventana (`components/tasks/TaskDetailModal.tsx`) sobre Inicio, el proyecto o el Kanban; «+ Nueva tarea» es `CreateTaskModal`. `CreateTaskPage` no se usa (candidata a borrarse).
- El estado de cada fila (Mis tareas y tabla del proyecto) es `TaskStatusMenu`: `PATCH /tasks/:id` inmediato; se pinta al instante y, si el servidor lo rechaza (p. ej. observador del proyecto), vuelve al estado anterior y avisa. **«Cancelado» está retirado (2026-12-01):** el menú ofrece solo Por hacer / En progreso / En revisión / Completado, `create-task.dto.ts` y `update-task.dto.ts` ya no aceptan `CANCELLED` (400) y no hay columna en el tablero. El valor sigue en el enum `TaskStatus` de la base solo para las tareas viejas: se ven con su nombre y color (`etiquetaEstado`/`colorEstado`/`esEstadoRetirado` en `types/task.ts`), su estado no se cambia desde la fila, `TaskDetailModal` no lo reenvía al editarla (si no, no se podría corregir ni su título) y siguen sin recibir recordatorios. No se migraron ni se borraron datos.
- **La ruta `/tasks/:id` se conserva** (hay enlaces guardados en notificaciones y correos): `TaskDetailPage` busca el proyecto y redirige a `/projects/:id?tarea=<id>`; la tarea abierta vive en esa URL.

### Inicio: filtros y tabla (2026-11-26)
- El estado se elige en un **selector segmentado** (`.dashboard-status-filters`) y se recuerda en `localStorage` (`dashboard_status_filter`). Ya no hay selectores externos de proyecto ni «Asignadas a mí»: esos filtros viven en la **cabecera de su columna** (`useColumnFilters`), junto al buscador y «Limpiar filtros». Esto reemplaza la decisión anterior de no tener escoba en Inicio. El buscador y los filtros de columna no se recuerdan.
- La tabla usa `useColumnFilters` + `ColumnFilter` en cada cabecera + `ChipsFiltros` + `ClearFiltersButton` + `ColumnPickerMenu`; **sin Exportar**. Columnas por defecto: Estado, Prioridad, Complejidad, Proyecto, Asignados y Fin; «Creada», «Inicio» y «Horas est.» se activan desde «Columnas». Estado solo ordena (lo filtra el selector); las demás ordenan y filtran con un solo botón.
- **Orden recordado por persona** en `UserPreference` con el prefijo `orden:` (`orden:mis-tareas`, hook `useOrdenRecordado`); localStorage es solo caché. Sin orden por defecto (la lista llega del servidor por fecha de creación, reciente primero). Pulsar la dirección activa quita el orden.
- **Orden de varias columnas (2026-12-01):** el orden es una lista (`["priority:asc","status:asc"]`); la primera columna manda y las siguientes ordenan dentro de ella. Pulsar una dirección añade la columna al final; «Poner primero» en el panel la sube al primer puesto. El botón de la cabecera muestra el puesto (1, 2…) cuando hay más de una. Cada columna se ordena por su orden real, no alfabético: Urgente → Baja, Por hacer → Completado, 1 → 5 de complejidad.
- **Prioridad desde la fila:** `TaskPriorityMenu` (optimista; si el servidor la rechaza vuelve a la anterior y avisa), igual que `TaskStatusMenu`.
- **Tablero global `/kanban`** (`MiTableroPage` + `MiTableroPage.css`, clases `tg-`; UX §36): las MISMAS tareas de Inicio, con buscador y filtros de proyecto, prioridad y «Asignadas a mí». Tarjeta compacta sin descripción: título a todo el ancho (2 líneas) y debajo una fila con prioridad (punto + texto) y chip del proyecto a la izquierda y avatares a la derecha; sin responsable muestra «Claude» (decisión de Leidy: las tareas de Claude van sin responsable o a la cuenta de prueba). En «En revisión» lleva «Probar», que abre `TaskDetailModal` con `enfocarPasos` (descripción resaltada como «pasos para probar»). Flechas atrás/adelante en el lugar de los avatares al pasar el mouse (siempre visibles en móvil), optimistas y con reversa. Dentro de cada columna, lo más urgente arriba. «Completado» va más angosto y plegado: solo lo cerrado en los últimos 7 días (se usa `updatedAt` como fecha de cierre) con «Ver todas». Se abre con «Ver tablero» de Inicio; sin entrada en el menú (por eso lleva «Volver») y se gobierna por DASHBOARD. El Kanban de un proyecto (`KanbanPage`) sigue con su tarjeta y flechas de siempre.
- La fecha fin de una tarea abierta sigue saliendo roja si venció y naranja si vence hoy o mañana (`fecha-vencida`/`fecha-pronto`). `STATUS_ORDER`/`PRIORITY_ORDER` en `frontend/src/types/task.ts`. `.status-badge` con `white-space: nowrap`.

### Complejidad y fecha de creación (2026-11-26)
- `Task.complexity` es `Int?` de **1 a 5** (nulo = sin definir). Se asegura al arrancar (`src/prisma/task-complejidad.schema.ts`, aditivo), va en `CreateTaskDto`/`UpdateTaskDto` con `@IsInt @Min(1) @Max(5)` y se edita en «Tarea nueva» y en la ventana de tarea. No confundir con Prioridad (Baja/Media/Alta/Urgente).
- La ventana de tarea muestra «Creada el …» con `createdAt`, que es distinto de la fecha de inicio (`startDate`). La columna «Creada» de Inicio es opcional.

### Tareas «Sin proyecto»
- `Task.projectId` acepta nulo y existe `Task.createdById` (creados al arrancar por `src/prisma/task-sin-proyecto.schema.ts`, aditivo). **No hacer rollback a un deploy anterior** tras crear tareas sin proyecto: no sabría leerlas.
- Inicio → «+ Nueva tarea» ofrece «Sin proyecto (tarea puntual)» (opción de partida), los proyectos (todos, paginados con `getAllProjects`) y «+ Crear proyecto nuevo» (solo el nombre es obligatorio; se crea junto con la tarea y los asignados pasan a ser miembros).
- Una tarea sin proyecto la ven y gestionan quien la creó, sus asignados y un ADMIN de la misma empresa; se asigna a personas activas de la empresa (`GET /users?isActive=true`); se filtra con `?projectId=none`; `/tasks/:id` redirige a `/?tarea=ID`.
- **Fechas:** la fecha fin no puede ir antes que la de inicio (`utils/fechasTarea.ts`; el servidor también lo rechaza).
- **Borrador:** el formulario «Tarea nueva» guarda lo escrito en `sessionStorage` (`utils/borradorTarea.ts`, por usuario y pestaña); Inicio lo reabre al volver del Perfil; se borra al crear, con «Cancelar» o «Descartar borrador»; la ✕ lo conserva.

### Avisos de tareas
- `TasksService` avisa en la app (`NotificationsService`, nunca a quien hizo el cambio) al asignar, cambiar estado, editar, quitar de la tarea y eliminarla.
- **Correo opt-in por tipo** (asignaciones y cambios de tareas, recordatorios de vencimiento, Contratación Pública): cada persona elige en Perfil → «Avisos: app o correo» (`UserPreference` `notificaciones:<tipo>`, valor `correo` / `solo-notificaciones`; regla única en `common/utils/avisos-correo.util.ts`; ver `users.md` punto 3). Por defecto solo la app. El cambio de contraseña siempre va por correo; las encuestas de RR.HH. se deciden por encuesta.

### Recordatorios de vencimiento
- Cada tarea con `endDate` crea por defecto un `TaskReminder` a 1 día antes (`daysBefore`: positivo = antes, 0 = mismo día, negativo = aviso único de atraso); se eligen en `ReminderPicker`. Tabla `TaskReminder` creada al arrancar (`task-reminder.schema.ts`). En «Tarea nueva» y en la ventana de tarea (`CreateTaskModal`/`TaskDetailModal`, ambas `modal-tarea`) el selector solo aparece cuando hay fecha fin (si no, un texto lo explica), usa la variante `compacto` (3 sugerencias y controles más pequeños) y el resto de sugerencias quedan en «Otro». Las dos ventanas comparten ancho (660), cabecera y botones fijos, y cuerpo con scroll.
- `POST /tasks/reminders-cron/run` (header `x-cron-secret` = `CRON_SECRET`; sin la variable responde 404; `?dryRun=true` solo lista y muestra `correo: true/false` por persona). Envía a cada asignado UNA notificación en la campana y, si su preferencia lo permite, UN correo al día con todas sus tareas (texto plano, desde `sistemas@gemeseg.com`, asunto con prefijo fijo `[Tareas GEMESEG]` para que filtren en Gmail: no cambiarlo sin avisar). Ignora `DONE`/`CANCELLED` y reintenta si el envío falló. Si la lectura de preferencias falla, envía correo igual.
- **Programación:** Cloud Run con `min-instances=0` no sirve para `@Cron`; lo llama **Cloud Scheduler** una vez al día (~9:00 `America/Guayaquil`, trabajo `tareas-recordatorios-diarios`, `POST …/api/tasks/reminders-cron/run` con `x-cron-secret`). `CRON_SECRET` está en Secret Manager y en `--set-secrets` de `cloudbuild.yaml`.
- **Seguridad al operar el Scheduler:** al crear o actualizar un trabajo NO mostrar la salida de `gcloud` (trae el encabezado en claro). Pasar siempre `--project=mejora-gemeseg` (el `gcloud` local apunta por defecto a otro proyecto). Pausar/reanudar: `gcloud scheduler jobs pause|resume tareas-recordatorios-diarios --project=mejora-gemeseg --location=us-central1`. El mismo secreto activa el endpoint de Contratación Pública, que tiene su propio trabajo aparte.
- Pruebas locales con correo real solo a la cuenta de prueba designada.
