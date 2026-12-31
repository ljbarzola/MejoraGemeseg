# Central (central de monitoreo de alarmas)

Etapa 1 (2026-12-22), solo local: todas las pantallas con cuentas y alarmas de ejemplo para aprobar el flujo. **No hay receptor de senales ni conexion con SoftGuard**: son etapas posteriores.

## Menu, permiso y pantallas
Seccion propia `CENTRAL` (cerrada por defecto, la activa el super admin por empresa; Ver/Escribir). Todo se filtra por `companyId`. Sin marca de ninguna empresa.

| Pantalla | Ruta | Que hace |
|---|---|---|
| Resumen | `/central` | Pendientes por prioridad, demorados, promedio hasta tomar y hasta cerrar (24 h / 7 / 30 dias), cuentas sin senal de prueba, cuentas de baja que siguen enviando, «Primeros pasos» |
| Consola | `/central/consola` | Bandeja por prioridad y antiguedad (refresco 4 s), Tomar, ficha, llamadas, En espera, Soltar, Cerrar |
| Supervision | `/central/supervision` | Solo lectura: abiertos y cerrados de 24 h, quien atiende, demorados |
| Cuentas | `/central/cuentas` | Zonas, contactos en orden de llamada, usuarios del panel, **equipos y camaras** (`CentralCuenta.equipos`, JSON: tipo, marca, ubicacion, zona, enlace http(s) sin credenciales, Instalado/Retirado), **servicios contratados** (leidos de Ventas → Contratos por el cliente enlazado, `central-servicios.util.ts`, sin valores; no se copian), palabra clave, horario, prueba esperada, estado; enlace opcional a un cliente del Directorio de Ventas (`SalesClient`) |
| Senales | `/central/senales` | Ultimas 500 senales en crudo y a que evento dieron lugar |
| Historico | `/central/historico` | Eventos por rango de fechas (maximo 92 dias, tope 1000 filas) y cuenta; exportable; abre la ficha |
| Reportes | `/central/reportes` | Operadores, eventos (codigo, resolucion, categorizacion, hora) y cuentas; la «falsa alarma» es la resolucion que elige el usuario, no se adivina |
| Configuracion | `/central/configuracion` | Codigos; resoluciones, categorizaciones y resultados de llamada; minutos y supervisores |

La sirena y el aviso fuera de la Consola estan en `components/central/CentralGlobal.tsx` (UX §34), solo para quien tiene «Escribir». `utils/alertaSonora.ts` es compartida con Custodias: cada modulo pide y suelta la suya (`iniciarAlarma(fuente)`).

## Backend (`backend/src/modules/central/`)
- **Una sola entrada de senales:** `CentralSenalesService.recibir(companyId, { cuenta, codigo, zona, ocurridaEn, origen, idExterno })`. Idempotente por `(companyId, origen, idExterno)`. El espejo y el receptor deben usar esta misma funcion. En la etapa 1 solo la llama `POST /central/senales/ejemplo`, que responde 403 en produccion (`NODE_ENV=production` o `K_SERVICE`).
- **Motor** (`central-motor.util.ts`, funciones puras, specs en `central-motor.util.spec.ts`): clasifica por codigo; cuenta o codigo desconocidos entran siempre (prioridad minima Alta, suenan); cuenta en prueba queda registrada sin sirena; cuenta DE BAJA (decision de Leidy, 2026-12-23): solo se registra en «Señales» (`CentralSenal.cuentaDeBaja`), sin bandeja ni sirena, y el Resumen lista las que siguen enviando; al pasar una cuenta a baja, sus eventos abiertos dejan de sonar; «Aun no abrio», «Aun no cerro» y «Fallo de prueba» con hora de Ecuador, sin duplicados (`claveAutomatica`).
- **Tomar** es un `UPDATE` condicional: de dos operadores a la vez solo gana uno (el otro recibe 409 «Lo esta atendiendo X.»). Llamada, espera, soltar y cerrar exigen ser quien lo tiene (soltar el de otro: ADMIN o supervisor).
- **Quien cambia que** (decision de Leidy, 2026-12-23): con «Escribir» se atiende; cuentas, equipos, codigos, listas y tiempos solo ADMIN o supervisor elegido en Configuracion (`CentralSenalesService.puedeConfigurar`, 403 en el controlador; en pantalla `hooks/usePermisosCentral.ts`). La lista de supervisores solo la cambia un ADMIN.
- **Varios a la vez** (como el «proceso multiple» de SoftGuard): `POST /central/eventos-varios/tomar` y `/cerrar` (hasta 100 ids). Va evento por evento con las mismas reglas que uno solo y responde `{ hechos, fallidos }`; el historial de cada uno dice «Cerrado en grupo de N». En pantalla, «Agrupar por» (evento, prioridad o cuenta; `grupoDe`) y casillas en `TablaCentral` (solo cuentan las marcadas que estan a la vista). **SoftGuard es la base** (Leidy, 2026-12-23): 1 senal = 1 evento, sin juntar repetidas.
- **Bandejas de la Consola** (`BANDEJAS` en `utils/central.ts`, las de SoftGuard, en `?bandeja=`): Pendientes (la de entrada), Mis eventos (los que atiendo), En espera (de todos), En espera propios, Otros operadores (en atencion o en espera) y Lista (todo lo abierto). La cantidad respeta el enlace del Resumen (`?prioridad=`, `?demorados=1`), que abre en Lista. Tomar varios desde Pendientes pasa a Mis eventos con las marcas puestas.
- **Evento cerrado**: no se reabre. `POST /central/eventos/:id/comentarios` (cualquiera con «Escribir») y `/recategorizar` (quien lo cerro, un supervisor o un administrador; motivo obligatorio; 400 si no cambia nada). El evento guarda lo ultimo y el historial, lo de antes y lo nuevo. Se hace desde la ficha, tambien en Supervision y Senales.
- **Evento manual** (`central-manual.*`): `POST /central/eventos-manuales` (Escribir; cuenta que no este de baja, codigo que requiera atencion, motivo). Pasa por `recibir` con origen `MANUAL`; el historial dice quien y por que. `GET /central/eventos-manuales/cuentas?q=` busca cuentas (30).
- **Prueba con vencimiento**: `CentralCuenta.pruebaHasta`. Obligatoria al poner una cuenta en prueba; las que ya estaban sin fecha siguen asi y se marcan «Sin fecha de fin». Vencida, vale como activa **al llegar la señal** (`estadoEfectivo`), sin depender de que alguien tenga la app abierta; `vencerPruebas` la pasa a Activa y lo anota.
- **Bitacora de la cuenta** `CentralCuentaBitacora`: que cambio, quien y cuando, en la misma transaccion; no se edita ni se borra. La palabra clave nunca se escribe ahi.
- **Exportar**: `POST /central/exportar-tabla` (Ver de CENTRAL); la ruta de Ventas exige permiso de Ventas. Se pasa como `ruta` a `ExportTableButton`.
- **Historial** `CentralHistorial`: un disparador de la base impide editar o borrar. Solo el script de ejemplo lo borra, con `central.permitir_borrado` dentro de su transaccion.
- **Tablas** `Central*`: se crean al arrancar (`central.schema.ts`), sin modelo Prisma ni claves foraneas.
- Cerrar exige resolucion y categorizacion; la observacion es opcional. Un evento cerrado no se reabre.

## Limitacion conocida (decision pendiente antes de produccion)
Las reglas por horario y el aviso al supervisor (solo notificacion en la app) se calculan **al consultar** (bandeja, supervision o resumen), igual que Custodias. Con la app cerrada en todas partes no se calcula nada. Para una central real hara falta un proceso que corra solo (Cloud Scheduler o el propio receptor).

## Datos de ejemplo (solo base local)
`cd backend && node scripts/central-ejemplo.mjs --activar --con-usuarios` crea 10 cuentas, codigos, listas, 76 eventos y 5 usuarios de prueba; `--borrar` los quita. Se puede repetir (rehace los ejemplos). Se niega a trabajar si `DATABASE_URL` no es local.

## Pendiente
Receptor/espejo de senales; manual del asistente de la app (`system-guide.util.ts`); paginar Senales.

## Comportamiento de la pantalla (2026-12-23)
- **Sin conexión:** las lecturas de la Central tienen límite de 10 s; con más de 20 s sin una lectura buena o 2 fallos seguidos sale en toda la app la franja «Sin conexión con la Central». No quitarla: sin ella la sirena puede callarse sin que nadie lo note.
- **Sesión:** `central.store.ts` se vacía al cerrar sesión (`alCerrarSesion` en `auth.service.ts`).
- **Permisos en pantalla:** `usePermisosCentral` lee de la lectura compartida (`usePermisosBandeja`), sin peticiones propias y sin repintar con cada lectura.
- **Ficha:** el foco queda dentro; Escape cierra solo la ventana de arriba; al cerrar el evento se cierra la ficha.
- **Evento manual:** queda tomado por quien lo genera.
- **Pendientes:** lo que no suena por estar la cuenta en prueba va al final.
- **Tablas:** se pintan de 200 en 200; filtros, selección y exportar usan todas las filas. «Agrupar por» es una excepción aprobada a los filtros en la cabecera.
- **Cuenta:** salir con cambios sin guardar pide confirmación.
- **Submenú (2026-12-31):** agrupado con `grupo`, como Ventas y Contabilidad: Resumen; Atención (Consola, Supervisión); Clientes (Cuentas); Consultas (Señales, Histórico, Reportes); Pruebas (Probar cámara, solo local); Configuración.

## Probar cámara (2026-12-30, solo local)
`/central/probar-camara`: banco de pruebas de análisis de fotos con un modelo local o con Gemini. No guarda fotos ni crea eventos, y la API responde 404 en producción. Cómo funciona, cómo levantarlo, mediciones y límites: [`central-camaras.md`](central-camaras.md).
