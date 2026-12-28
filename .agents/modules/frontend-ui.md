# Reglas de pantalla (frontend)

Reglas transversales de layout y tablas. Las reglas visuales/UX numeradas estan en `.agents/RECOMENDACIONES_UX_UI.md`. Estilos en `frontend/src/styles.css` (seccion `LAYOUT ESTABLE`) y `styles/vistas.css`.

## Tarjetas de cifras (2026-12-28)
- **Cifra a la izquierda; a su derecha el título y, debajo, la nota.** Nunca título arriba, número en medio y texto abajo.
- **Estilo «recuadro suave»** (elegido por Leidy el 2026-12-28): número 22 px/700 en un recuadro de 52×46 px mínimo, radio 10, fondo `color-mix(in srgb, color 11%, #fff)`; **sin punto de color**; título 14 px/600 `#1a202c`; nota 13 px `#4a5568` (nunca gris claro); separación 14 px, relleno 14×18, franja blanca con separadores finos. Colores de estado: azul `#1e4fa3`, verde `#1f7a4d`, rojo `#c0392b`, ámbar `#a86b12`; sin estado, azul marino.
- La regla vive en `.dash-kpi` (`styles/vistas.css`): usar `KpiFila` + `Contador` (o `dash-kpi-t/-v/-d` con `--kpi`). Fuera de la franja, para una mini-cifra, usar `.cifra-caja`. La Bitácora, Administración, Puestos por jornada, Inventario (`.inv-cifra`) e Importar guardias siguen la misma forma.
- **Excepción, montos grandes (quedan apiladas):** Dashboard de CP (`cp3-kpis`), Dashboard de Contabilidad (`conta-kpis-*`) y cualquier franja con dinero (`dash-kpi--monto`; `Contador` la pone si el valor es texto con «$»; en marcado a mano hay que ponerla).
- Ancho: seis cifras van en 3 y 3 por debajo de 1700 px; en el celular, una por fila. El recuadro usa margen negativo para no estirar las filas: el texto queda junto y centrado con él.

## Selector «Columnas»
- Panel de altura contenida: la lista muestra unas 9 filas como máximo (`min(320px, 50vh)`) y se desplaza dentro; cabecera y «Aplicar» quedan fijos y la rueda no mueve la página. Nunca crecer hasta mostrar todas las columnas. Si no cabe debajo ni encima del botón, lo tapa. Se dice «ícono de fijar».

## Layout y cabeceras
- Cabecera con titulo y acciones: `.page-title-row` (las acciones quedan a la derecha aunque se envuelvan) o, mejor, `<PageHeader>` (`components/common/PageHeader.tsx`). Los botones van al PIE del titulo, nunca arriba a la derecha (la campana de notificaciones es `position: fixed` en esa esquina; no anadir otro elemento fijo ahi). La descripcion va dentro del bloque del titulo con `className="page-title-help"`.
- Barras de filtros: `.filter-bar-fields` / `.filter-bar-actions`; `.filter-select` limita el ancho; `.icon-btn` para botones cuadrados con solo icono; `.truncate` en un `<span>` DENTRO del `<td>` (nunca en el `<td>`).
- **Ventas y CRM** usa dos plantillas: `<VentasPageHeader>` y `<PageTabs>`. Orden de la cabecera: nombre del modulo, titulo, descripcion corta y botones: «?» de ayuda (`btn-icon-toolbar` con `HelpCircle`, siempre primero) → secundarios → UN primario `auth-btn` al final. Debajo: pestanas → barra de filtros (`filter-bar`: buscador, `FilterField`, `ColumnPickerMenu`, `ClearFiltersButton`, `ExportTableButton`) → tarjeta `admin-section` con la tabla.
- **Sistemas** se construye igual (`<PageHeader eyebrow="Sistemas">`, sin flecha «Volver»); su dashboard reutiliza `components/ventas/dashboard/DashboardBits.tsx` y `DashboardGraficos.tsx`.
- **Configuracion vive en UN solo lugar por modulo.** Ninguna pantalla repite botones que solo apuntan a Configuracion. El catalogo de Servicios es la unica fuente de los servicios de Ventas.
- **Marco:** en escritorio (≥769px) `.main-content` tiene un marco claro (`--marco`) alrededor del panel gris `.page-container` (1480px); los botones flotantes quedan dentro del marco y el panel deja 64px abajo. Inicio es la unica excepcion de layout (bloque azul de bienvenida dentro de su propio panel gris); las demas pantallas usan `<PageHeader>`.
- **«Volver» solo en pantallas de detalle, formularios o de segundo nivel**; las que se abren desde el menu no lo llevan.
- Los controles que aparecen/desaparecen no van a media fila: se renderizan siempre (deshabilitados) o van en `RowActionsMenu`.
- Tareas: Inicio → «Mis tareas» es UNA sola tabla (sin pestañas); las personas de una tarea se muestran en la columna «Personas» (`CeldaPersonasTarea`: círculos con iniciales de tamaño fijo, por color según el papel) y el avance con `CeldaAvance`; `TaskDetailModal` / `CreateTaskModal` abren como modal; el estado se cambia desde la lista con `TaskStatusMenu` y la prioridad con `TaskPriorityMenu` (optimistas, revierten si falla). `/tasks/:id` solo redirige a `/projects/:id?tarea=<id>`. El tablero global de Inicio vive en `/kanban` y se abre con «Ver tablero», sin entrada en el menú.
- Cotizador: el catalogo (izquierda) es un panel de alto fijo (`position: sticky`, `height: calc(100vh - 24px)`, solo `.cot-prod-list` hace scroll); la cotizacion (derecha) scrollea con la pagina. Sin `max-height` con numeros magicos.

## Acciones de fila
- Boton visible = el SIGUIENTE PASO de esa fila; todo lo demas en `RowActionsMenu`. Botones de fila: `btn-secondary icon-btn` + icono lucide (`Pencil`, `Trash2` rojo, `ClipboardList`) con `title` y `aria-label`; nada de «✕», «✎» ni emojis.
- Columna de acciones: `col-acciones` en `<th>` y `<td>` (64px; el texto del `<th>` en `<span className="visually-hidden">`). `col-acciones--ancha` (160px) si hay un boton de texto o hasta tres iconos; `col-acciones--iconos` (172px) hasta cuatro iconos, con `<div className="acciones-iconos">` dentro y un hueco fijo por boton. Varios botones de texto → `RowActionsMenu`.
- Texto que navega dentro de una tabla: `a.enlace-tabla`; nunca `<a>` ni `<button>` sin clase.
- En `.header-actions` un icono solo es `btn-icon-toolbar`.

## Tablas de listado (todas, por defecto)
- **Formato unico:** `className="tasks-table resizable-table"` + `useResizableColumns('<clave>')` (devuelve un callback ref, no `useRef`). Anchos persisten por usuario en `localStorage`; el divisor traga `mousedown` y `click` para no reordenar al arrastrar.
- **Filtros integrados en la cabecera de cada columna** con UN boton que ordena y filtra: `<th>Etiqueta <ColumnFilter cf={cf} col="campo" orden={...} /></th>` (`components/common/ColumnFilter.tsx`, `hooks/useColumnFilters.ts`). Orden: `cf.ordenDe('campo')` en tablas simples, o `ordenDe('campo')` + `<th {...thProps('campo')}>` de `useSortableTable` si ya lo usa; nunca ambos. No dibujar un `⇅` suelto. Texto con `localeCompare(…, 'es')`, numeros como numeros, vacios al final. Los dashboards y las bitacoras de contratacion publica solo ordenan (`SortIcon`).
- **Celular (≤ 768 px): tabla en tarjetas = «Filtrar y ordenar».** Si una pantalla con `ColumnFilter` se ve como tarjetas en el celular (la cabecera desaparece), poner `<FiltrarOrdenarMovil cf={cf} resultados={filas.length} />` (`components/common/FiltrarOrdenarMovil.tsx`) dentro de `.filter-bar-actions`, junto a «Columnas» y limpiar: abre una hoja desde abajo con «Ordenar por» y un filtro plegable por columna, sobre el MISMO estado que la cabecera (lo filtrado en el celular se ve igual en escritorio). Si la pantalla ordena con `useSortableTable`, pasar `ordenDe` y `ordenables`. En escritorio el boton no se dibuja. Una tabla nueva que se vuelva tarjetas en celular debe llevarlo.
- **Etiquetas del orden por el orden real, no A→Z:** toda columna que no sea texto libre pasa `etiquetas` al `ControlOrden` («Urgente primero / Baja primero», «Por hacer primero / Completado primero», «Menos compleja primero / Más compleja primero», «Antigua primero / Reciente primero»). El A→Z solo vale para titulos, proyectos y personas.
- **Orden de varias columnas (solo Mis tareas, 2026-12-01):** `useOrdenRecordado` guarda una LISTA (`["priority:desc","status:asc"]` en `UserPreference`, clave `orden:<tabla>`; acepta el formato viejo `[campo, dir]`). En la cabecera, pulsar una direccion ANADE la columna al final (el orden de los clics es el orden de prioridad); volver a pulsarla la quita y pulsar la contraria le cambia la direccion sin moverla. La primera manda y las siguientes ordenan dentro de ella; los vacios van al final en todas. El boton muestra el puesto (1, 2…) cuando hay mas de una. El resto de tablas sigue con una sola columna.
- Arriba de la tabla solo: buscador, «Columnas», limpiar filtros, exportar. Sin barras de selectores externos.
- **«Columnas»:** `ColumnPickerMenu` + `useColumnPreferences`; la eleccion se guarda por usuario en `UserPreference` (`/users/me/preferences/columnas:<tabla>`), no en `localStorage`; solo **Aplicar** cambia la tabla. Fijar columnas: `pinned`/`maxPinned` al menu, `columnPrefs.set(keys, fijas)` y `data-fijas={columnPrefs.fijas}` en la tabla (maximo 2 fijas en total; solo funciona si la pantalla renderiza en el orden de `visible`; bajo 768px nada se fija).
- **«Tablas vivas»** (`utils/tablasVivas.ts`): todo `.tasks-table-wrapper` fuera de modales scrollea en su propia altura con cabecera fija, scrollbar horizontal visible, arrastre con mouse y primera columna fija. No anadir `overflow`/`max-height` a mano; `data-fijas` (0/1/2) define las fijas.
- **Exportar:** toda tabla de Ventas lleva `<ExportTableButton>` justo despues de `ClearFiltersButton`: pasa `columns`, `defaultKeys`, `rows` y `getValue(row, key)` con TEXTO PLANO; `historial` opcional. Excel/PDF los genera el backend (`POST /exportar-tabla`, `common/utils/tabla-export.util.ts`); CSV en el navegador con BOM.
- **Exportar/descargar (2026-12-24):** ningun boton descarga datos de un clic: todo pasa por la ventana comun (`ExportTableButton`), con columnas (marcadas las visibles) y Excel o PDF; CSV solo en tablas. Montos como numero y cedulas/telefonos/codigos como texto. Varias tablas en una pantalla: `otrasTablas` + `tablaExportar(...)`. Informes o cuadriculas ya armados (varias hojas, horarios, informe CP): `documento` (sin `pdf` propio, el PDF sale del Excel via `POST /exportar-tabla/libro-pdf`). Ruta comun `POST /exportar-tabla` (solo sesion, `/ventas/exportar-tabla` es alias); el cuerpo admite 15 MB (`main.ts`): una ruta nueva que reciba filas debe entrar en ese lector o respondera 413 pasados 100 KB. Quedan fuera los documentos (factura, XML del SRI, guia, adjuntos).
- Limpiar filtros: siempre `ClearFiltersButton` (escoba, sin texto, siempre visible, deshabilitado sin filtros).
- **Filtros guardados en `localStorage`:** validar contra las opciones reales antes de consultar (cargar todas las paginas de un select paginado), guardar «sin filtro» como `''` y leer con `??`, y que se puedan limpiar.

## Modales
- Overlays: usar `onClick={onClose}` en `.modal-overlay`; `utils/overlayClickGuard.ts` ya ignora un clic cuyo `mousedown` no empezo en el overlay.
- Ventas, tres tamanos por CONTENIDO: `modal modal-ventas-sm` (470px: confirmaciones, listas de una columna, formularios cortos), `modal-ventas-md` (740px: formularios largos o con rejilla de servicios), `modal-ventas-lg` (970px: editores con tablas o mapas); `xl` (1250px) solo para un gestor de datos cuya tabla debe verse entera (catalogo del Cotizador). Nunca ancho inline ni `modal-lg`/`modal-xl` en Ventas. Los demas modulos migran a estos tamanos al tocarlos.
- Nunca `window.confirm/alert/prompt`: usar un dialogo propio.
- Formularios largos en ventana: bloques con titulo y borde; solo llevan fondo de color los que dependen del tipo elegido (`RECOMENDACIONES_UX_UI.md`, punto 27).

## Dashboard comercial (Ventas)
- Un solo sistema: barra con «Cifras de» + UN «Periodo» compartido por las pestanas; tira de KPIs (`KpiFila`/`Contador`), tarjetas `Tarjeta`, rejilla de 16px, graficos SVG en `DashboardGraficos.tsx`.
- **Cada numero debe coincidir con la lista que abre su boton**, con el mismo alcance (`responsable=mine|all|<id>`); las pantallas destino lo leen. Una tarjeta que cuenta por periodo abre su lista con `?desde=&hasta=` y el filtro «Fecha» (`FiltroFecha`, `utils/rangoFechas.ts`) lo muestra y permite limpiarlo.
- **Filtros de fecha (`utils/rangoFechas.ts`, 2026-12-28):** «Este mes», «Esta semana» y «Este año» son el periodo COMPLETO y su etiqueta lo dice (`etiquetaAtajo`: «Este mes · 1–31 dic»); usar esa función, no `ATAJOS_FECHA[].label`. Un dato sin hora (`AAAA-MM-DD` o medianoche UTC) se lee como ese mismo día (`diaDeDato`); solo lo que trae hora se pasa a Ecuador. Cifras «a hoy» o gráficas por semana que reciban el periodo deben cortar en hoy.
- No mostrar lo mismo dos veces (filtro y tira de tarjetas del mismo campo). Una fila «Estancados» abre la ficha en el sitio, sin `navigate()`.
- Los dias son dias de Ecuador (UTC-5) en filtros, columnas «Llego» y servidor; nunca comparar el dia UTC de una marca de tiempo.

## Sesion expirada
`auth.service.ts` revisa `exp`; un 401 fuera de `/auth/` cierra sesion y lleva a `/login` con «Tu sesion expiro». `usePermissions` reintenta si falla la carga, conserva la ultima buena y muestra «No se pudieron cargar todos tus modulos» con reintento.

## Estructura
`src/pages/<modulo>/` replica los modulos del backend; `src/services/` son envoltorios finos de una sola instancia Axios con interceptor JWT; toda pagina no trivial se carga con `React.lazy` en `App.tsx`; `ThemeContext` (`CompanyProvider`) da la marca por empresa y `PermissionsContext` el gating por seccion.

- **Campos de texto sueltos (2026-12-09):** un `<input>` nuevo dentro de una pantalla de Configuración va siempre dentro de un `form-group` / con las clases de los demás campos; el estilo nativo del navegador se nota (caso: motivos de parada en Configuración → Seguimiento).
- **Lista libre de elementos con «Agregar» / quitar** (sellos por contenedor): ver `components/custodias/SellosDelContenedor.tsx` como pieza de referencia (tipo + valor opcional + botón de papelera con `aria-label`).

- **Arrastrar el ancho no ordena (2026-12-11):** si el puntero se suelta dentro del mismo encabezado (sobre su flecha de ordenar/filtro), el navegador manda el clic al `<th>` y ordenaba. `useResizableColumns` ahora traga, en captura, ese único clic al terminar un arrastre; vale para todas las tablas que usan el hook (no hay copias de esa lógica).

### Nombre que abre la ficha y celdas «por reasignar» (2026-12-14)
- `NombreFichaEnlace` (`components/personal/padron/`): el nombre de una persona se ve como enlace (cursor de mano + subrayado punteado) y abre `PersonaFichaModal`. `FormModal` acepta `soloLectura` (oculta guardar, «Cancelar» pasa a «Cerrar»). Colores de «Por reasignar» en el horario: fondo `#fde68a`, borde `#d69e2e`, texto `#744210`.

### Historial de puestos en la ficha (2026-12-14)
- Fechas del pasado (v3): «Asignar puesto» lleva «Desde» y el diálogo «Quitar del puesto» lleva «Hasta» (`DateInput`, por defecto hoy, `min` 1950, `max` 2100: pasado y futuro libres; si «Desde» es anterior al ingreso solo sale un aviso ámbar, no bloquea). `HistorialPuestosBloque` (props `puedeEditar`, `fechaIngreso`): lápiz por fila («Corregir fechas del puesto»), «Agregar puesto pasado» (catálogo o «Otro» con texto libre) y papelera solo en filas anotadas a mano (`ConfirmDialog`). Tabla con `tableLayout: fixed` + `colgroup` para caber en la ficha sin barra horizontal. Los diálogos propios usan `type="button"` y capturan Escape para no cerrar la ficha.
- `HistorialPuestosBloque`: tabla al formato de las otras (`tasks-table`) con «aprox.» en gris pequeño junto a las fechas deducidas y «Sigue» en verde cuando no hay «Hasta». `duracionLegible` (en `fechas.ts`) da «12 días», «5 meses», «2 años 2 meses».

### Panel de pendientes reutilizable (2026-12-15)
`components/common/PanelPendientes.tsx` pinta una lista «Pendientes y recomendaciones» (gravedad, cantidad, monto y botón al enlace de la solución). Recibe `cargar` (función que devuelve `{generado, pendientes, revisadas}` del backend, formato `common/utils/pendientes.util.ts`) y `recarga`. Úsalo en vez de armar listas de avisos propias.

### Gráficos mensuales (2026-12-15)
- Todo gráfico de evolución mes a mes usa `components/evolucion/LineaMensual.tsx` (vía `GraficoEvolucion`), no un SVG nuevo: selector 6/12/24 meses, unidad, comparación con el mes y el año anterior, tooltip, vacío y exportar. Tramo punteado = meses reconstruidos o mes en curso. Detalle: `evolucion.md`.
