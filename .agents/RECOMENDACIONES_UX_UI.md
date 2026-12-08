# Recomendaciones UX/UI - GEMESEG Mejora

Reglas funcionales de UX/UI para aplicar de forma consistente en todo el sistema.

---

## 1. Login y Pantalla de Inicio

### Regla: Pantalla Limpia sin Identidad de Empresa

- La pantalla de login no debe mostrar logo de ninguna empresa.
- Debe iniciar con colores genéricos y un placeholder neutral (sin marca).
- La identidad de la empresa (logo, colores, nombre) solo se carga cuando el usuario ingresa su correo con dominio válido (`@dominioempresa.com`).
- Una vez detectado el dominio, se aplica el tema de la empresa de forma inmediata.
- El Navbar muestra el logo de la empresa una vez autenticado. Si no hay logo configurado, muestra el nombre de la empresa como texto.

---

## 2. Validación de Formularios

### Regla: Indicar Exactamente Qué Falta

Cuando el usuario presione "Crear" o "Guardar" y haya campos requeridos vacíos:

- Marcar en rojo el borde del campo faltante.
- Mostrar un mensaje debajo del campo indicando que es requerido.
- Hacer scroll automático al primer campo faltante.
- Poner el cursor (foco) en ese campo.
- Limpiar el indicador de error cuando el usuario empiece a interactuar con el campo.
- No confiar únicamente en un mensaje genérico arriba del formulario — el usuario debe saber exactamente qué campo le falta.
- Marcar TODOS los campos que faltan a la vez (no solo el primero) y llevar a la persona al primero con `irAlCampo(id)` (`frontend/src/utils/irAlCampo.ts`: lo centra y le pone el cursor; sirve también para selectores hechos de varias piezas). Los campos obligatorios llevan asterisco en su etiqueta. Lo mismo vale en el celular de campo. Desde v2.6 el botón principal queda desactivado mientras falte algo y la lista «Falta: …» (clicable) va a su lado: ver §29, que reúne todas las reglas de formularios.

---

## 3. Impresión de Documentos

### Regla: Solo Datos de la Empresa Actual

- Al imprimir cualquier documento (kárdex, liquidación, embarque), ocultar el menú de navegación, la barra lateral y los botones de acción.
- Mostrar únicamente el logo y nombre de la empresa del usuario actual.
- Nunca mostrar datos, nombres o logos de otras empresas.
- El encabezado de impresión debe incluir: logo de empresa, nombre de empresa, y título del documento.
- Las tablas deben mantener los mismos colores del sistema (verde entradas, rojo salidas, azul saldos).
- Usar espaciado compacto, sin sombras, bordes sólidos.

---

## 4. Navegación y Botones "Volver"

### Regla: Preservar Contexto de Navegación

- Todos los botones "← Volver" deben regresar a la pantalla de origen, no a una ruta fija.
- Si el usuario llegó desde una lista, debe volver a esa lista.
- Si no hay contexto de origen, usar un fallback lógico (ej: desde "Nueva Recepción" volver a "Recepciones").

---

## 5. Formato de Fechas

### Regla: Formato Local Consistente

- Mostrar todas las fechas en formato local (DD/MM/YYYY).
- Nunca mostrar fechas en formato ISO al usuario.
- Los campos de entrada de fecha usan formato ISO internamente, pero se muestran en formato local.

---

## 6. Unidades de Medida

### Regla: Siempre Mostrar la Unidad

- En tablas de kárdex, incluir columna de unidades junto a la cantidad.
- En listados, mostrar la unidad original de entrada del lote.
- En formularios, los labels deben indicar la unidad seleccionada actualmente.
- En tarjetas de conversión, mostrar la fórmula completa (ej: `1.5 T × 1,000 kg/T = 1,500 kg`).

---

## 7. Layout de Formularios

### Regla: Formularios Amplios con Conversión Visible

- Los formularios deben tener un ancho máximo de 900px.
- Los campos deben distribuirse en filas con wrap (no desbordarse).
- Las tarjetas de conversión de unidades deben ser siempre visibles cuando apliquen.
- Los campos deben tener un ancho mínimo de 200px para evitar campos demasiado estrechos.

---

## 8. Empresas y Multitenancy

### Regla: Aislamiento Total entre Empresas

- Cada empresa solo ve sus propios datos, logo, nombre y configuración.
- El tema de la empresa (colores, logo) se aplica vía el contexto del sistema y persiste en localStorage.
- Cuando se actualiza el logo o los colores de la empresa, el cambio debe reflejarse inmediatamente en todo el sistema (Navbar, impresiones, etc.).
- Las secciones que no aplican a una empresa deben ocultarse completamente del menú.

---

## 9. Mensajes de Error

### Regla: Errores Accionables

- Los mensajes de error deben decir qué falló y cómo corregirlo.
- Evitar mensajes genéricos como "Error al crear" sin contexto.
- Ejemples de buenos mensajes:
  - "Complete los campos requeridos marcados en rojo"
  - "El número de guía ya existe"
  - "La contraseña debe tener al menos 7 caracteres"

---

## 10. Estados Vacíos

### Regla: Mensaje Descriptivo con Acción Sugerida

- Cuando no hay datos, mostrar un ícono contextual y un mensaje claro.
- Si hay una acción posible (ej: crear el primer registro), mostrar un botón de acción.
- Ejemplo: "No hay recepciones registradas" con botón "+ Nueva Recepción".

---

## 11. Configuración de Empresa

### Regla: Cambios Reflejados en Tiempo Real

- Cuando el administrador sube un logo o cambia colores, el cambio debe verse inmediatamente en el Navbar y en todo el sistema.
- No requerir recarga de página para ver los cambios.
- La vista previa en la pantalla de configuración debe reflejar exactamente lo que verá el usuario.

---

## 12. Custodias - Cambio de Estado

### Regla: Select Inline con Colores

- El cambio de estado se hace desde la lista directamente (dropdown inline).
- Cada estado tiene un color distinctivo: amarillo (LISTO), azul (EN_CAMINO), verde (LLEGÓ).
- El dropdown muestra el color del estado actual como borde y fondo.
- Al cambiar estado, la UI se actualiza inmediatamente sin recargar la pagina.
- Solo se pueden seleccionar estados validos del flujo.

---

## 13. Custodias - Impresion de Orden

### Regla: Confirmacion Post-Registro

- Despues de registrar una custodia, mostrar modal de confirmacion.
- El modal ofrece dos opciones: "Imprimir PDF" o "Ahora no".
- El PDF de Orden de Custodia incluye: datos generales, ruta, personal, y bloque de firmas (Cliente, Chofer, Custodio 1, Custodio 2).
- El PDF se abre en nueva pestana para impresion directa.

---

## 14. Custodias - Seleccion de Personal

### Regla: Busqueda con Empleados de Drive

- El formulario de custodias usa un componente de busqueda (EmpleadoSelect).
- Muestra empleados del folder "Custodios" de Google Drive. (Hasta 2026-09-17 también unía candidatos del Kanban con puesto "Custodio"; ese Kanban se eliminó, ver `.agents/modules/recursos-humanos.md` punto 2.)
- Permite busqueda por nombre o cedula.
- Exclusion automatica: chofer y custodios deben ser personas distintas.
- Opcion "+ Manual" para ingreso directo si el empleado no esta en la lista.

---

## 15. Encabezado de Página con Botones de Acción

### Regla: Volver Aparte, Título a la Izquierda, Acciones a la Derecha

> **Complemento (2026-09-22):** `CLAUDE.md`, sección "Frontend layout rules", define `.page-title-row` para la fila título + acciones (las acciones quedan a la derecha aunque se partan en varias líneas). Pantallas nuevas: usar `.page-title-row` para esa fila y mantener de este punto lo del botón "← Volver" en su propia fila, el orden de los botones y los íconos de `lucide-react`.

Patrón de referencia: `ReclutamientoPage.tsx`, replicado en `AdministrativeStaff.tsx`, `EntidadesList.tsx`, `GuardiasList.tsx` y, desde 2026-09-10, en el módulo de Documentación (`ContractsList.tsx`, `ContractTemplateConfig.tsx`, `GenerarDocumento.tsx`) — estos tres partieron con un header de una sola fila (Volver + título mezclados a la izquierda) y se corrigieron a este patrón tras revisión del usuario. Usar esta misma estructura en cualquier pantalla nueva que tenga botón "Volver" + acciones de cabecera (sincronizar, configurar, etc.), en vez de mezclarlos todos en una sola fila.

- El botón "← Volver" va **en su propia fila, arriba de todo**, alineado a la izquierda (`alignSelf: 'flex-start'`) — nunca mezclado con los botones de acción a la derecha.
- Debajo, una fila con `justifyContent: 'space-between'`: el eyebrow + `<h1>` del título a la izquierda, y un contenedor `.header-actions` a la derecha con los botones de acción.
- El `.page-header-row` exterior necesita `flexDirection: 'column', alignItems: 'stretch'` para apilar la fila del "Volver" sobre la fila de título+acciones.
- **Orden de los botones dentro de `.header-actions`**: primero la acción "más usada"/de refresco (ej. "Sincronizar"), después la de configuración (ej. "Configurar Drive"). Todos como `.btn-secondary` — no mezclar un `.btn-secondary` con un `.auth-btn` en el mismo grupo, se ven con proporciones distintas.
- `.header-actions` ya existe en `styles.css` (`display:flex; flex-wrap:wrap; gap:10px; justify-content:flex-end`) — hace que los botones se acomoden en filas completas en pantallas angostas en vez de apretarse o partirse a la mitad.
- Iconos: usar `lucide-react` (ya instalado), nunca emojis sueltos. `ArrowLeft` para Volver, `RefreshCw` para sincronizar (con `className={syncing ? 'spin' : undefined}` para el giro de carga — la clase `.spin` ya existe en `styles.css`), `Settings` para configurar.
- Ejemplo mínimo:
```tsx
<div className="page-header-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '10px' }}>
  <button className="cacao-back-btn" onClick={() => navigate('/ruta-anterior')} style={{ alignSelf: 'flex-start' }}>
    <ArrowLeft size={16} strokeWidth={2.4} /> Volver
  </button>
  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
    <div>
      <p className="page-eyebrow">EYEBROW</p>
      <h1>Título de la página</h1>
    </div>
    <div className="header-actions">
      <button className="btn-secondary" onClick={handleSync} disabled={syncing}>
        <RefreshCw size={16} className={syncing ? 'spin' : undefined} /> {syncing ? 'Sincronizando...' : 'Sincronizar'}
      </button>
      <button className="btn-secondary" onClick={openConfigModal}>
        <Settings size={16} /> Configurar
      </button>
    </div>
  </div>
</div>
```

---

## 16. Inputs/Selects Sueltos Dentro de un Modal

### Regla: No Dejar un `<input>`/`<select>` Fuera de `.form-group`

Encontrado en `EntidadesList.tsx` (modal "Requisitos Generales", 2026-09-09): un formulario dentro de un modal tenía sus `<input>`/`<select>` sueltos (solo con `style` inline para el tamaño/flex), sin envolverlos en un `<div className="form-group">`. El estilo real de los campos (`padding`, `border: 2px solid var(--borde-input)`, `border-radius: 12px`, etc.) vive en las reglas `.form-group input`/`.form-group select` de `styles.css` — sin ese wrapper, el campo cae al estilo nativo del navegador (borde cuadrado, línea negra fina, sin color), y se ve roto aunque el resto del modal esté bien.

- Al armar un formulario inline dentro de un modal (no solo el típico `.form-group` con `<label>` arriba), sigue envolviendo cada `<input>`/`<select>`/`<textarea>` en un `<div className="form-group">`, aunque no lleve `<label>`.
- Como red de seguridad adicional, `styles.css` ahora define el mismo estilo para cualquier `input`/`select`/`textarea` dentro de `.modal-body` (sin necesidad de `.form-group`) — así que este bug específico no debería repetirse, pero seguir usando `.form-group` es el patrón preferido por consistencia con el resto de la app.

---

## 17. Bordes de Input Visibles y Secciones Diferenciadas Dentro de un Modal

### Regla: `--borde-input`, no `--gris-claro`, para bordes de campos — y agrupar campos relacionados en tarjetas con encabezado, no solo con una línea

Encontrado en `GuardiaFichaModal.tsx` (2026-09-09), reportado por el usuario como "formato terrible, no se diferencian los bordes de los inputs". Causa raíz: `.form-group input`/`.form-group select` (y varios otros campos: `.form-textarea`, `.admin-search`, `.filter-select`, `.chat-input`, `.role-select`) usaban `border: 2px solid var(--gris-claro)` — pero `--gris-claro` es `#E6E6E6`, casi blanco, pensado para **fondos**, no para bordes. Sobre el fondo blanco de un modal, ese borde es casi invisible. Se agregó `--borde-input: #A0AEC0` (definida en `:root`, `styles.css`) — un gris con contraste real — y se migraron todos los selectores de campo real (no botones/chips/cards, esos conservan `--gris-claro` a propósito) a usarla.

- **Cualquier campo de formulario nuevo** (input/select/textarea) hereda esto automáticamente vía `.form-group input`/`.form-group select`, o vía el fallback de `.modal-body` (regla §16) — no hace falta hacer nada extra.
- **Si vas a definir un borde de campo a mano** (inline `style`, o una clase nueva), usa `var(--borde-input)`, nunca `var(--gris-claro)` — ese token es para fondos/botones/chips, no para algo que el usuario tiene que distinguir como "un campo donde escribir".
- **Agrupar campos relacionados**: cuando un modal tiene dos o más grupos de campos conceptualmente distintos (ej. "Datos personales" vs "Datos laborales" en `GuardiaFichaModal.tsx`), envolver cada grupo en una tarjeta propia — fondo `#f8fafc`, borde `1px solid #dfe3ea`, `border-radius: 14px`, con un encabezado ícono+título (ver `SeccionCard` en `GuardiaFichaModal.tsx`, o `RequisitoRow`/las secciones de nivel en `EntidadesList.tsx` para el mismo patrón aplicado a listas) — en vez de solo un `<hr>`/`border-top` entre secciones. Una línea horizontal no comunica agrupación con suficiente fuerza visual; una tarjeta con fondo e ícono sí.

---

## 18. Tarjetas de KPI — Ícono en Línea, no en su Propia Fila

### Regla: Ícono + Valor en la Misma Fila, Nunca una Línea Dedicada Solo al Ícono

Encontrado en `PersonalDashboard.tsx` (2026-09-10), reportado por el usuario: "no tiene sentido que haya una línea solo para un ícono". La primera versión de `KpiCard` apilaba verticalmente ícono → valor → etiqueta, dejando una fila entera ocupada solo por el emoji.

- El ícono va a la izquierda, en la misma fila que el valor+etiqueta (`display:'flex', alignItems:'center', gap`), no arriba en su propia línea.
- Aplica a cualquier tarjeta de KPI/resumen nueva en el sistema (Dashboard general, Dashboard de RRHH, futuros dashboards de Cacao/Ventas/Custodias) — no repetir el layout apilado.

---

## 19. Botón de Ayuda en Dashboards de Módulo

### Regla: "?" en la Esquina Superior Derecha, Modal con Explicación Funcional (no Técnica)

Agregado en `PersonalDashboard.tsx` (2026-09-10) a pedido del usuario, como primer caso de un patrón a repetir en otros módulos si se pide:

- Botón `.btn-secondary` con ícono `HelpCircle` (`lucide-react`) y texto "Ayuda", ubicado en el `.page-header-row` del dashboard del módulo (a la derecha del título, gracias a `justify-content:space-between` que ya trae esa clase).
- Abre un modal (`modal modal-lg`, ver `RrhhHelpModal.tsx` como referencia) que explica **cada submódulo en lenguaje funcional**: qué es, para qué sirve, cómo se conecta con los demás — nunca nombres de tablas, endpoints, ni detalles de implementación. Está dirigido a quien usa el sistema, no a quien lo programa.
- Mantener este contenido sincronizado a mano cuando un submódulo se agrega, renombra o se quita de la navegación (ej. al fusionar Asignaciones+Movimientos en Historial, o al quitar Bitácoras del menú) — es texto para el usuario final, no se genera solo.

---

## 20. Enlaces y Acciones de Fila — Botones, no Texto Subrayado ni Menú ⋯

### Regla: Ningún enlace de texto subrayado, ningún ícono "pelado" y, en Contratación Pública, ningún botón dentro de un menú de tres puntos

Pedido de la usuaria (2026-10-06) al revisar Contratación Pública; el detalle técnico y las clases están en `CLAUDE.md` ("Actions column") y `.agents/modules/contratacion-publica.md`:

- **Nada de `<a>` pelado** con el subrayado azul del navegador. Si abre Drive u otra pestaña: `OpenFolderButton` (carpetas) o `<a className="btn-secondary">` con ícono y texto. Si solo navega dentro de la app y va en una tabla: `a.enlace-tabla` (sin subrayado) o un botón.
- **Nada de íconos sin fondo** (`border:none; background:none`, azul o rojo): siempre `btn-secondary icon-btn`, con `title` y `aria-label`; el de eliminar con color `#c53030`. Un `icon-btn` solo, sin `btn-secondary`, se ve como botón nativo gris.
- **Acciones de fila en Contratación Pública**: botones de ícono visibles dentro de `<div className="acciones-iconos">`, cada uno en su lugar fijo (un hueco `<span className="icon-btn">` cuando no aplica), con `col-acciones` + `col-acciones--ancha` o `--iconos` según cuántos caben. **No se usa `RowActionsMenu` en ese módulo**; los demás (Dashboard admin, Ventas Clientes, Encuestas) lo conservan.
- **Cerrar un modal o panel**: `modal-close` (círculo gris), no un `icon-btn` suelto.
- **Tabla con columnas opcionales** (ej. los documentos de cada mes): botón "Columnas" (`ColumnPickerMenu` + `useColumnPreferences`), siempre visible junto a las acciones del encabezado; lo poco útil arranca oculto.

---

## 21. Pantalla en Solo Lectura para un Rol: Mostrar el Botón y Explicar, No Esconderlo

### Regla: Si Alguien No Puede Hacer Algo, el Sistema Debe Decirle Por Qué y a Quién Acudir

Agregado el 2026-10-06 con el Gerente (MANAGER), que ve Administración, Mi Empresa y Permisos usuarios pero no puede cambiar nada:

- Los botones y casillas de cambio **no se esconden ni se deshabilitan en silencio**. Al intentarlos se abre `SoloAdminDialog` (`components/common/SoloAdminDialog.tsx`, sobre `ConfirmDialog` con `hideCancel`): «No tienes permiso para esto. Esta acción es solo para administradores… Contacta a un administrador de tu empresa para que {acción}».
- Además, un aviso fijo arriba de la pantalla («Estás viendo esta pantalla en modo solo lectura…») para que se entienda antes de intentar.
- El permiso real lo impone siempre el backend (`@Roles`); la interfaz solo explica. Una pantalla nueva en solo lectura para algún rol debe reutilizar este diálogo en vez de inventar otro.
- Campos de contraseña: `components/common/PasswordInput.tsx` (ojito mostrar/ocultar) en cualquier formulario nuevo de contraseña.

---

## 22. Todo Cierre se Explica: `MotivoCierreModal`

### Regla: Rechazar, Descartar, Cancelar o Dejar de Renovar Siempre Pide el Motivo, con el Mismo Diálogo

Agregado el 2026-10-07 con Leads, Oportunidades y Contratos:

- **Un solo componente** (`components/ventas/MotivoCierreModal.tsx`, parametrizado por `kind`) para los cinco cierres: descartar un lead, rechazar una oportunidad, cancelar un contrato, renovarlo con menos y dejarlo vencer sin renovar. No hay que armar otro diálogo para un cierre nuevo: se agrega el `kind` y su lista de motivos.
- **Siempre tres cosas:** el motivo (lista editable por empresa), **quién lo dijo** (el cliente, o es una suposición del vendedor) y un comentario. «Sin información» existe para no obligar a inventar un motivo; «Otro» exige comentario.
- El diálogo **no cierra el flujo por su cuenta**: recibe `onConfirm`, y si ese lanza, muestra el mensaje con `ErrorBanner` (que se trae a la vista) y se queda abierto.
- Las gráficas que usan estos motivos deben decir cuánto es «sin información» y cuánto es suposición del vendedor: un pareto sin eso parece más seguro de lo que es.
## 23. Filtros que se Recuerdan: Validarlos y Poder Limpiarlos de un Clic

### Regla: un Filtro Guardado Nunca Puede Estar Activo Sin que se Vea, ni Apuntar a Algo que el Selector no Ofrece

Agregado el 2026-10-14 tras un caso real: «Mis tareas» de Inicio recordaba el proyecto elegido en `localStorage`, pero el desplegable solo listaba 10 proyectos (primera página). El proyecto recordado no estaba en la lista, el selector mostraba «Todos los proyectos» y la consulta seguía filtrando por él: la tarea asignada no aparecía en ninguna pestaña y nadie veía por qué.

- Un selector que se llena desde una API paginada **carga todas las páginas** (o se pide sin paginar). Con solo la primera página las opciones y la consulta se desfasan.
- Al cargar, el valor recordado se **valida contra las opciones**; si ya no existe se descarta **antes** de pedir los datos, no después.
- El valor «sin filtro» debe poder recordarse. `valor || 'por defecto'` pierde la cadena vacía y devuelve la elección al filtro por defecto en cada recarga; usar `?? 'por defecto'`.
- Una barra de filtros hecha con campos (búsqueda, selectores) lleva `ClearFiltersButton` (la escoba), que limpia **también** lo guardado. Excepción: «Mis tareas» de Inicio no la lleva (decisión del usuario, 2026-10-14): sus filtros son botones y un selector siempre visibles, y con la validación de arriba ya no quedan filtros invisibles; la escoba solo desordenaba la barra.

## 24. Marco de Pantalla, Estado desde la Lista y Tarea como Ventana

Agregado el 2026-10-22 (ver también `CLAUDE.md`, «Frontend layout rules»):

- **Marco común:** en escritorio todas las pantallas llevan un borde claro de 12px alrededor del panel gris. Es el sitio de los botones flotantes: más chicos y pegados a su esquina, dentro del marco. En móvil no cambia nada.
- **Un solo panel gris.** Si una pantalla tiene un bloque destacado arriba (el «Bienvenido» de Inicio), va **dentro** del panel, con el mismo radio de esquina; nunca un segundo panel gris debajo con esquinas distintas.
- **Mover algo entre estados no debe obligar a abrirlo, editar, guardar y salir.** El estado de una fila es un botón que abre un menú y guarda al instante (se pinta ya y, si falla, vuelve atrás y avisa).
- **Detalle de un registro = ventana encima de la lista**, no una página nueva: así no se pierden filtros ni posición. Cerrar con cambios sin guardar pregunta antes.
- **Filtros en una línea:** cuando los filtros caben, se achican parejo (con «…») en vez de que el último baje de línea; el buscador se lleva lo que sobra.

---

## 25. Módulo en Línea Blanca: Submódulos, Dashboard Primero y «Primeros Pasos»

### Regla: Todo Módulo Nuevo Empieza Vacío para Cada Empresa, Vive en un Menú Desplegable y su Primera Pantalla es el Dashboard

Agregado el 2026-10-23 con Cacao (las tres pautas fijas de la usuaria; ver `.agents/modules/cacao.md`):

- **Línea blanca.** Ningún dato, texto ni valor de fábrica de una empresa (Gemeseg, Mikacao) puede estar en el módulo: ni catálogos sembrados, ni un peso de saco, ni un plazo, ni un margen sugerido. Cada empresa configura lo suyo y una empresa nueva empieza con todo vacío. Toda tabla de datos propios lleva `companyId` y las claves únicas (nombres, códigos) lo incluyen.
- **Lo configurable vive en UNA pantalla «Configuración»** del módulo (con `<PageTabs>`), al final del menú y bajo una línea. Quien no puede editar ve los botones y el aviso de solo lectura (§21).
- **Submódulos.** El módulo es un menú desplegable en `Sidebar.tsx` (`SubItem[]`, con `grupo` para agrupar por etapa y `separadorAntes`), no una entrada suelta desde la que se navega todo. Se abre solo si se entra directo a una de sus URLs.
- **El Dashboard es el primer submódulo.** No repite el menú con «accesos directos»: muestra cifras clicables y, si a la empresa le falta configurar algo para empezar, una tarjeta **«Primeros pasos»** con cada paso marcado cuando está hecho, que desaparece al completarlos. El servidor entrega ese avance en el propio dashboard (`setup`).
- Las pantallas del menú usan `<PageHeader eyebrow="…">` y no llevan «← Volver»; el detalle y los formularios de segundo nivel sí.

---

## 26. Nada se sale de su cuadro: Calendarios y Menús Dentro de la Pantalla, Ventanas que se Ajustan

### Regla: Ningún Desplegable, Calendario ni Menú Puede Quedar Cortado por el Borde de una Ventana o de la Pantalla (Leidy, 2026-11-16)
- **Contexto:** el calendario de `DateInput` se pintaba debajo del campo con `position: absolute` DENTRO de la ventana (modal). Como el cuerpo del modal tiene scroll, el calendario aparecía cortado, con una barra horizontal, o tapaba el botón «Guardar» (la ventana «¿Cuándo salió…?» y «Rol de pago y matriz»).
- **Regla:** todo elemento flotante (calendario, menú «⋯», selector) debe verse entero. `DateInput` ahora se pinta con un portal al `<body>` en `position: fixed`, debajo del campo si cabe, encima si no, y recortado al ancho visible; se recoloca al hacer scroll o cambiar el tamaño. **Se abre al hacer clic en el campo (o con la flecha abajo), no al recibir el foco:** `FormModal` enfoca el primer campo al abrirse y, si fuera una fecha, el calendario se abría solo sobre los botones.
- **Si un contenido nuevo no cabe, la ventana se hace más grande o más larga** (`ancho` de `FormModal`, o scroll del cuerpo), nunca se deja que algo se corte o produzca scroll horizontal. Al probar una pantalla nueva: abrir cada ventana a 1530×740 y comprobar que ningún desplegable toca el borde.
- **No hacer:** un `position: absolute` para un calendario o menú dentro de un contenedor con `overflow`; ni abrir un desplegable en el evento de foco.

## 27. Formularios largos: bloques con borde, y fondo de color solo para lo que depende del tipo

### Regla: Una Ventana de Formulario Larga se Agrupa en Bloques con Título y Borde; Solo Llevan Fondo los Bloques que Aparecen Según una Opción Elegida (Leidy, 2026-11-25)
- **Contexto:** el formulario de «Nueva custodia» creció hasta replicar la hoja de papel (servicio, salida y llegada, personal, celular, contenedores, furgón y haciendas, firma). Con todo en una sola columna de campos sueltos era difícil de recorrer.
- **Regla:** se agrupa en bloques con título, borde y esquinas redondeadas (`Bloque` en `CustodiaFormModal.tsx`). **Decisión de la usuaria: solo llevan fondo tintado los bloques que existen porque se eligió un tipo** (Contenedores en azul para el tipo Contenedores; Furgón y Haciendas en amarillo para Hacienda); los demás bloques van con borde y SIN fondo. Así el color dice «esto depende del tipo de servicio» y no decora.
- **No hacer:** pintar todos los bloques de color, ni usar fondos distintos solo por variar.

## 28. Texto largo recortado en una tabla: un clic lo abre completo en una ventana

### Regla: Si una celda recorta un texto (mensaje, notas, descripción), el texto y un botón «Ver completo» abren una ventana de solo lectura con todo (Leidy, 2026-12-02)
- **Contexto:** en «Posibles clientes» el mensaje se recorta a 3 líneas y los mensajes largos no se alcanzaban a leer sin entrar a otra pantalla.
- **Regla:** la celda recortada es clicable (con `title` «Clic para ver el mensaje completo») y, solo cuando el texto de verdad no cabe, muestra un botón «Ver completo». La ventana (`LeadDetalleModal` en `LeadsPage.tsx`) pone el texto completo primero, con «Copiar», y debajo los datos de esa fila en bloques con borde (§27), mostrando solo los datos que existen. Las acciones de la fila (pasar a oportunidad, descartar) se pueden hacer desde ahí. También abre con un clic en el nombre y desde «⋯ Ver detalle». Escape cierra.
- **No hacer:** ensanchar la columna hasta romper la tabla, ni mostrar el texto completo solo como `title` (no se puede seleccionar ni copiar).

## 29. Pantalla con dos tareas distintas: vista de lista y vista «Por completar»

### Regla: Si una pestaña mezcla «lo ya hecho» y «lo que falta», se separan en dos vistas con un selector y contador, y cada fila lleva a la vista su acción principal con texto (Leidy, 2026-12-02)
- **Contexto:** en Fichas del Cotizador, lo pendiente ocupaba la mitad de la ventana y la tabla quedaba aplastada; la acción principal estaba escondida en el menú «⋯».
- **Regla:** selector de dos opciones con contador («Mis fichas (3)» / «Por completar (37)»); si aún no hay nada hecho, abre directo en lo pendiente. Una línea de pasos («1 Pide un borrador → 2 Corrígelo → 3 Apruébalo»). Cada fila trae su siguiente paso como botón visible (Revisar / Aprobar / Editar) y deja las acciones raras en «⋯».
- **No hacer:** apilar un bloque de pendientes encima de la tabla, ni esconder en el menú la acción que casi siempre se hará.

## 30. Listas largas con buscador y filas repetibles con un solo encabezado

### Regla: Una lista de más de ~15 opciones se elige con `BuscadorSelect` (ordenada y con búsqueda); las filas que se agregan van con los nombres de columna una sola vez
- **Contexto:** al elegir la oportunidad de un contrato, un `<select>` nativo mostraba 50+ opciones sin orden y no se encontraba la buscada; en Documentación cada fila nueva de una tabla repetía los nombres de las columnas.
- **Regla:** `components/common/BuscadorSelect.tsx` (escribe para filtrar, flechas y Enter, «sin selección» opcional, segunda línea con contexto: etapa y fecha). Quien lo usa entrega las opciones ya ordenadas (lo más reciente primero, o por cliente). Las tablas de filas variables muestran los nombres de columna UNA vez arriba, y cada fila solo trae sus campos (con `aria-label` por campo).
- **No hacer:** `<select>` nativo con decenas de opciones; repetir el encabezado de la tabla en cada fila.

## 31. Verificar el front en pantalla antes de entregar (2026-12-03)

### Regla: ninguna pantalla se entrega sin haberla visto funcionando y con el formato de la app
- **Contexto:** en Documentación se entregaron un botón con el estilo por defecto del navegador («Créalo primero en Contratos») y un campo «Servicios contratados» que listaba decenas de casillas sueltas; se vieron mal al primer vistazo de Leidy.
- **Regla:** antes de decir «listo», abrir la pantalla real a 1530×740 y revisar con ojos: (1) ningún botón, campo o lista con el estilo por defecto (todo usa las clases de la app: `btn-secondary`, `auth-btn`, `form-group`, `form-seccion-*`); (2) sin scroll horizontal (`scrollWidth` del documento); (3) el flujo completo con datos «EJEMPLO», incluido el caso vacío y el caso con muchas opciones; (4) el mensaje de error y el `scrollIntoView` de los banners. Las listas largas de elección múltiple van como etiquetas con «×» y buscador (`components/common/SelectorEtiquetas.tsx`), no como casillas; los controles de una sola elección con buscador usan `BuscadorSelect`.
- **No hacer:** entregar tras «compila sin errores»; poner un `<button>` o `<input>` suelto sin la clase de la app; dejar un paso del flujo sin decir qué va antes y qué va después.
## 32. Formularios largos: avisos en vivo que no bloquean y borrador automático

### Regla: Avisar de un dato dudoso sin impedir guardar, y No Perder lo Escrito (Leidy, 2026-12-02)
- **Avisos en vivo (ámbar):** un dato que puede estar mal escrito (placa, contenedor, cédula, teléfono, correo) muestra debajo del campo un aviso en ámbar mientras se escribe (`frontend/src/utils/validacionDatos.ts`, con pruebas). Es un AVISO, nunca un bloqueo: puede haber placas extranjeras, pasaportes o teléfonos de otro país. El rojo queda para lo obligatorio que falta o lo que el servidor rechaza. Las demás reglas de formularios (asterisco, ejemplos en gris, «Falta: …», ojito, alineación) están en §33.
- **Borrador automático:** en una ventana de formulario largo lo que se escribe se guarda solo en el navegador (`utils/borradorFormulario.ts`: por empresa, usuario y registro, solo textos y opciones —nunca fotos ni archivos—, vigencia de 7 días; en el celular de campo, 12 horas). Al reabrir se avisa «Recuperamos lo que estabas escribiendo» con la opción de descartarlo, y al cerrar con cambios se pregunta (guardar como borrador, descartar o seguir) en un diálogo propio de la app. Todo acceso al almacenamiento va protegido: en una ventana privada simplemente no hay borrador.
- **No hacer:** bloquear el guardado por un aviso en ámbar, ni guardar borradores con archivos o sin separarlos por usuario.

## 33. Todos los formularios: obligatorios, ejemplos, «Falta: …», avisos, contraseñas y alineación

### Regla: Cada Formulario de la App (Operaciones y Custodias los primeros) Cumple Estos Seis Detalles (Leidy, 2026-12-03)
1. **Obligatorios con asterisco.** La etiqueta del campo obligatorio termina en `*` («Cliente *»). Al opcional no se le pone nada; «(opcional)» solo se escribe si cabe en la misma línea de la etiqueta, y si no, se quita (el asterisco ya dice qué es obligatorio).
2. **Ejemplo en gris, nunca la etiqueta.** Todo cuadro de texto lleva un `placeholder` con un ejemplo realista: `Ej: ABC-1234`, `Ej: 0991234567`, `Ej: juan@empresa.com`. El placeholder no repite el nombre del campo ni da instrucciones; en un buscador escribe un ejemplo de lo que se busca.
3. **El botón principal espera y dice qué falta.** Mientras falte un dato obligatorio, el botón de guardar queda desactivado y a su lado va una línea corta «Falta: Cliente, Fecha de salida». Cada nombre es un botón que lleva hasta el campo con `irAlCampo` (`utils/irAlCampo.ts`) y lo marca en rojo. Lo escrito pero inválido va aparte, «Revisar: …». En ventanas se hace pasando `faltan` a `FormModal` (`components/common/FormModal.tsx`; la barra de botones queda fija abajo); fuera de ventanas, con `FaltaLista` (`components/common/FaltaLista.tsx`) junto al botón. Los errores que devuelve el servidor siguen saliendo en el `ErrorBanner` de la ventana, con `scrollIntoView` (UX §2).
4. **Aviso en vivo si el dato parece mal.** Placa, contenedor ISO 6346, cédula, teléfono y correo muestran, mientras se escribe, un aviso ámbar debajo del campo (`utils/validacionDatos.ts` + `components/custodias/AvisoCampo.tsx`) que NO impide guardar: puede ser un dato raro y correcto. Solo lo realmente inválido se pone en rojo y bloquea (aparece en «Revisar: …»).
5. **Contraseñas y PIN con ojito.** Todo campo de contraseña o PIN usa `PasswordInput` (`components/common/PasswordInput.tsx`, con `nombreDato="PIN"` si no es contraseña), nunca un `type="password"` pelado. Si la pantalla debe mostrar el valor ella misma (p. ej. al generar un PIN), controla el ojito con `visible`/`onVisibleChange`.
6. **Campos de una misma fila, alineados.** La etiqueta cabe en UNA línea (se acorta; la aclaración va en el placeholder, en el `title` o en un texto de ayuda DEBAJO del campo), las filas usan `align-items: flex-start` y lo que se escribe debajo de un campo (ayuda, aviso o error) no baja los cuadros vecinos. `FormModal` lo hace con `alineado` (clase `form-alineado`: etiquetas en una línea con puntos suspensivos). Al probar: abrir la ventana a 1530×740 y comprobar que los cuadros de cada fila empiezan a la misma altura.
- **Contexto:** en «Nueva custodia» las etiquetas «N.º de guía del cliente (opcional)» y «Placa Gemeseg (vehículo)» ocupaban dos líneas y sus cuadros quedaban más abajo que los de «Tipo de servicio» o «Patrulla».
- **No hacer:** un botón de guardar activo que luego responde con un error genérico arriba; un placeholder que repite la etiqueta; bloquear el guardado por un aviso ámbar; una etiqueta de dos líneas en una fila de campos.

## 34. Alarma de la oficina: aviso grande solo para lo nuevo, franja delgada al minimizar, nunca encima del contenido

### Regla: una Alarma que Debe Atenderse (Monitoreo de Custodias) Interrumpe Una Vez y Después se Hace a un Lado (Leidy, 2026-12-07)
Aplica a cualquier aviso que la oficina debe atender mientras trabaja en otra pantalla (hoy `MonitoreoGlobal` + `AlertaOverlay` en `components/custodias/`, montado una vez en el marco de la app y alimentado por UNA sola lectura compartida, `services/monitoreo.store.ts`).
- **El aviso grande (tarjeta en el centro) se abre solo por algo NUEVO.** Los reavisos del servidor sobre lo mismo no lo vuelven a abrir: se **agrupan** en una sola fila («avisado N veces») y un solo botón **«Atendido»** cierra todo el grupo. Qué ya se vio se recuerda en la sesión del navegador, para que cambiar de pantalla o recargar no lo reabra.
- **Minimizado se vuelve una franja delgada pegada arriba que EMPUJA el contenido hacia abajo** (clase en `<body>` y una variable de alto que usan el marco y las pantallas fijas); nunca tapa botones ni cabeceras. Desde la franja se vuelve al aviso grande o se va a la pantalla del módulo.
- **No se muestra dentro de la propia pantalla del módulo** (Monitoreo): la lista ya está a la vista y esas alarmas cuentan como vistas; al salir quedan en la franja. El menú lleva además una insignia roja con cuántas hay sin atender.
- **Sonido:** suena mientras haya alarmas sin atender; se puede silenciar unos minutos, una alarma nueva rompe el silencio y, si el navegador bloquea el audio, se ofrece «Activar sonido» (hace falta un toque).
- **Quien solo puede ver** recibe el aviso de «solo administradores» (§21) al intentar atender.
- **No hacer:** un modal que se reabre por cada reaviso, una franja que flota sobre el contenido, mostrar la alarma encima de la pantalla que ya lista lo mismo, o un número de avisos por cada intervalo en vez de uno por hecho.

## 35. Pantallas de configuración: pocas pestañas con bloques apilados y un índice «Ir a»

### Regla: Una Configuración con Muchas Secciones se Agrupa en Pocas Pestañas; Cada Sección es un Bloque con Borde y la Pestaña Trae un Índice (Leidy, 2026-12-07)
Referencia: Custodias › Configuración (`CustodiasConfiguracionPage.tsx`, `components/custodias/config/BloqueConfig.tsx`, `styles/custodiaConfig.css`). Amplía §25 («lo configurable vive en UNA pantalla Configuración»).
- **Pocas pestañas (cinco, no ocho o más)** que reúnen lo que se usa junto. Dentro de cada una, cada sección es un **bloque**: tarjeta con borde y esquinas redondeadas, título con icono, una frase que dice para qué sirve y su botón principal a la derecha. El bloque lleva un ancla (`#cfg-<id>`).
- **Índice «Ir a»** arriba de la pestaña cuando tiene varios bloques (botones que llevan a cada uno con desplazamiento suave); la pestaña de un solo bloque no lo lleva. `?sub=<pestaña>&seccion=<bloque>` abre desplazada hasta el bloque; como los de arriba crecen cuando llegan sus tablas, el desplazamiento se repite hasta que la posición deja de cambiar.
- **Los enlaces viejos no se rompen:** cuando una sección que era pestaña pasa a ser bloque, un mapa de valores antiguos (`ANTIGUAS`) reescribe `?sub=` a la pestaña y bloque nuevos sin añadir un paso al historial.
- **El «?» de ayuda** lista cada bloque con el nombre «Pestaña › Bloque», igual que está en pantalla. Quien solo puede ver lo ve todo en solo lectura (§21). Las tablas dentro de un bloque siguen §33.
- **No hacer:** una pestaña por cada sección pequeña, bloques sin borde ni descripción, o cambiar a bloques sin mapear los `?sub=` viejos.

## 36. Tarjeta compacta de tablero: título solo en su línea y metadatos debajo (2026-12-07)

### Regla: en un tablero por estados, el título ocupa toda la primera línea y una sola fila de metadatos va debajo; nada comparte línea con el título
- **Contexto:** el Tablero global tenía tarjetas altas (etiqueta, título, proyecto, 2 líneas de descripción, pie) en 4 columnas iguales. Un primer rediseño puso la etiqueta de prioridad al lado del título y el título quedó «hecho a un lado»; además la franja de 4 contadores arriba no le gustó a Leidy y se quitó.
- **Regla:** (1) tarjeta de dos filas con padding uniforme: el título a todo el ancho (hasta 2 líneas con «…») y debajo UNA fila de metadatos: a la izquierda prioridad (punto de color + texto pequeño) y chip del proyecto; a la derecha responsables (avatares) o «Claude» si no hay responsable (decisión de Leidy, no «Sin asignar»). Sin descripción en la tarjeta: se lee al abrir la tarea (`TaskDetailModal`). (2) Las flechas para mover de estado ocupan el sitio de los avatares al pasar el mouse en escritorio (no empujan ni tapan nada) y van siempre visibles junto a ellos en pantalla táctil o angosta. (3) Una acción propia de una columna (`Probar` en «En revisión») es un botón pequeño visible en la fila de metadatos y abre la tarea ya en lo que importa (`enfocarPasos`). (4) La columna de lo ya hecho va más angosta y plegada (últimos 7 días + «Ver todas»). Referencia: `pages/tasks/MiTableroPage.tsx` y su `.css` (clases `tg-`).
- **No hacer:** poner la etiqueta de prioridad en la misma línea que el título, mostrar la descripción en la tarjeta, ni contar como «mías» las tareas sin responsable.

## Versión
- v2.7 - Diciembre 2026 (§34: alarma de la oficina, aviso grande solo para lo nuevo y franja al minimizar; §35: configuración en pocas pestañas con bloques e índice «Ir a»)
- v2.6 - Diciembre 2026 (§33: reglas de todos los formularios: asterisco, ejemplo en gris, «Falta: …» clicable con botón desactivado, avisos, ojito, alineación)
- v2.5 - Diciembre 2026 (validación que marca todo lo que falta; avisos ámbar que no bloquean; borrador automático)
- v2.4 - Noviembre 2026 (formularios largos en bloques con borde; fondo solo para lo que depende del tipo)
- v2.3 - Noviembre 2026 (nada se sale de su cuadro: calendario en portal, abre con clic)
- v2.2 - Octubre 2026 (módulo en línea blanca: submódulos, Dashboard primero y «Primeros pasos»)
- v2.1 - Octubre 2026 (marco de pantalla, estado desde la lista, tarea como ventana)
- v1.9 - Octubre 2026 (todo cierre se explica con `MotivoCierreModal`)
- v2.0 - Octubre 2026 (filtros que se recuerdan: validarlos contra las opciones; escoba en barras de campos, no en Inicio)
- v1.8 - Octubre 2026 (pantallas en solo lectura por rol: botón visible + aviso de «solo administradores»)
- v1.7 - Octubre 2026 (enlaces como botones, íconos con fondo y acciones de fila visibles en Contratación Pública)
- v1.6 - Septiembre 2026 (tarjetas de KPI sin línea dedicada al ícono + botón de Ayuda en dashboards de módulo)
- v1.5 - Septiembre 2026 (bordes de input visibles + tarjetas de sección en modales)
- v1.4 - Septiembre 2026 (añadida regla de inputs sueltos en modales)
- v1.3 - Septiembre 2026 (añadido patrón de encabezado con acciones)
