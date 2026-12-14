# Módulo: Contabilidad (`/contabilidad`)

Dinero de las custodias: tarifas por tipo, pagos por persona y viaje, extras/descuentos, rol de pago y matriz (PDF/Excel), dashboard con montos. La facturación, cobros y notas de crédito viven en `contabilidad-facturacion.md`. Viajes: `custodias.md`.

## Permisos
- Sección `CONTABILIDAD`: apagada por empresa (`alwaysEnabled: false`, la enciende un super admin) y cerrada por defecto (sin fila `UserPermission` no hay acceso). Quien tiene Operaciones/viajes NO ve dinero.
- Las rutas piden empresa (un super admin sin empresa recibe un aviso corto).

## Endpoints (`/contabilidad`)
- `GET /dashboard` (`mes` o `desde`/`hasta`): `kpis` (viajes finalizados, total a pagar = `total_nomina_usd`, `pagado_usd` = lo REALMENTE registrado como pagado (suma de los totales congelados), `por_pagar_usd` = total − pagado, personas a pagar, promedio por viaje, viajes sin tarifa), `por_tipo`, `por_mes` (6 meses, con `pagado_usd`), `por_cliente` y `por_persona` (top 6 por costo). Total a pagar y por persona incluyen ajustes; promedio por viaje y costo por tipo usan solo viajes. Una persona es UNA sola clave en todo el módulo (`clavePersona`: cédula o, si falta, nombre en minúsculas): dashboard, pagos, rol y matriz cuentan igual a quien aparece sin cédula (M2).
- `GET /tarifas` (vigente hoy por tipo, null = sin definir, e historial); `POST /tarifas` (`tipo`, `valorPorPersona` > 0, `vigenteDesde`; misma fecha y tipo la reemplaza); `PATCH /tarifas/:id` y `DELETE /tarifas/:id` actúan sobre CUALQUIER tarifa (también las futuras): los pendientes se recalculan, lo pagado conserva su monto congelado.
- `GET /pagos`: una fila por persona y viaje de TODOS los viajes `LLEGO` (fecha, guía, tipo, rol, persona, cédula, cliente, placa, monto = tarifa, `ajuste` = extras − descuentos ligados a ese viaje y persona, `total`, `sinTarifa`, `diaViaje`, `tarifaDesde` = día de la primera tarifa del tipo o null). La pantalla filtra por columna.
- `POST /pagos/registrar` (`items: [{custodiaId, rol}]`, `fecha`, `referencia`): TODO O NADA en una transacción. Se valida cada fila antes de escribir; si una no tiene tarifa o no existe se rechaza el lote entero con «…No se registró ningún pago.». Responde `{registrados, yaPagados}` (los duplicados o ya pagados se cuentan una vez) (M1), `PATCH /pagos/registrados/:id` (día y referencia), `POST /pagos/deshacer` (`ids`).
- `GET/POST /ajustes`, `PATCH/DELETE /ajustes/:id`: `tipo` EXTRA|DESCUENTO, `persona`/`cedula`, `monto` > 0 (el signo lo da el tipo), `concepto` obligatorio, `fecha`, `custodiaId` opcional. Ligado a un viaje: la persona debe haber participado y la fecha es la del viaje; si el viaje se borra, el ajuste queda suelto (conserva la guía como texto). Tabla `ContabAjusteCustodia`, creada al arrancar, sin modelo Prisma.
- `GET /nomina/pdf` y `GET /nomina/excel` (`fechaInicio`, `fechaFin`, `cedula` o `persona` para quien no tiene cédula, `documento`): ver «Rol de pago y matriz».
- Fechas imposibles (2026-02-31) en tarifas, ajustes, pagos y nómina devuelven 400 con «La fecha X no existe en el calendario» (`esDiaValido` compara ida y vuelta; helper `exigirDia`).

## Reglas de negocio
1. A cada persona de un viaje se le paga tarifa + sus ajustes; si el pago está registrado, lo congelado.
2. La tarifa es por persona; en un viaje cobran 3 (chofer y dos custodios). No hay tarifa distinta para el chofer.
3. Cada viaje se paga con la tarifa vigente el día del viaje (`fechaHoraSalida`, o el registro si falta, en día de Ecuador UTC-5): subir una tarifa no recalcula el pasado.
4. Tipo sin tarifa para esa fecha: el viaje cuenta pero paga $0 y la pantalla lo avisa; no se inventa valor ni se puede registrar el pago.
5. Una empresa nueva empieza sin tarifas. A las empresas con viajes previos se les sembraron una sola vez $20/$10/$23 (HACIENDA/PUERTO/VIP) desde 2020-01-01 (marca `contabilidad-tarifas-custodia-2026-11` en `MigracionDatos`).
6. Tablas `ContabTarifaCustodia` y `ContabPagoCustodia` se crean al arrancar (`contabilidad.schema.ts`), sin modelo Prisma.
7. No hay «cierre» de período: ajustes y tarifas pasadas se calculan en vivo; solo lo registrado como pagado está congelado.

## Pagos registrados
- «Registrar» = marcar que ya se pagó. `ContabPagoCustodia`: una fila por viaje + rol, con monto (tarifa, ajuste, total) congelado, día de pago y referencia. FK `ON DELETE RESTRICT`.
- Pagos muestra estado Pendiente/Pagado, «Registrar pagos (N)» (aplica a lo pendiente que se ve: filtrar primero), «Registrar pago» por fila, «Corregir día o referencia», «Deshacer pago». Nómina, matriz, Excel y Dashboard usan lo congelado para lo pagado.
- Un viaje con pagos registrados no se elimina, no vuelve al inicio ni cambia de tipo/personal (`CustodiasService.exigirSinPagos`); sus ajustes ligados no se tocan hasta deshacer el pago.

## Pantallas
- Menú: «Dashboard», «Pagos», «Facturas», «Cobros», «Gastos», «Proveedores» (Lote 1 de gastos, ver contabilidad-facturacion.md), «Caja chica» (Etapa 2) y «Configuración» (con «Tarifas de custodia» dentro, junto a la numeración y la facturación electrónica). Redirecciones: `/contabilidad/nomina` y `/contabilidad/trabajador` → `/contabilidad/pagos`; `/contabilidad/tarifas` → `/contabilidad/configuracion` (conserva `?nueva=1&tipo=&desde=`).
- «Pagos» (`/contabilidad/pagos`): listado estándar que se abre con todo (cifras de lo visible, buscador, «Columnas», «Exportar», filtros en cabecera). «Exportar» usa `POST /ventas/exportar-tabla` (abierto también a CUSTODIAS/OPERACIONES y CONTABILIDAD porque solo da formato a las filas que manda la pantalla).
- Sin tarifa: aviso naranja por tipo con la causa y botón «Definir tarifa de …» (también en el «⋯» de la fila) que abre `/contabilidad/tarifas?nueva=1&tipo=…&desde=…` con el formulario lleno.
- Ajustes: botón «Extras y descuentos» de Pagos abre `AjustesModal` (crear, editar, eliminar); la fila tiene «Agregar extra o descuento». No hay pestaña propia.
- Dashboard: pestañas Resumen, Facturación, Pagos de custodia y Reportes. «Pagado al personal» = lo registrado como pagado, con «Falta pagar» aparte; «Pagos de custodia» muestra «Ya pagado» y «Total a pagar por mes».
- «Tarifas de custodia» (Configuración, `TarifasPage.tsx` + `tarifas.css`, 2026-12-07): panel «Lo que se paga hoy» con un bloque por tipo (valor por persona, por viaje, desde cuándo rige, próxima tarifa programada y «Cambiar/Definir tarifa») y el historial como tabla estándar (buscador, «Columnas», limpiar, `ColumnFilter` en cada cabecera; columnas Por persona, Por viaje, Rige desde, Hasta = día antes de la siguiente del mismo tipo, Estado Vigente/Próxima/Anterior). Formulario en `FormModal` con «Falta/Revisar», valor con «$» y cálculo por viaje, aviso si la fecha ya pasó o si reemplaza otra tarifa del mismo día. Una fecha imposible escrita a mano (31/02) bloquea guardar: `DateInput` avisa con `onInvalidoChange` (también en el ajuste).
- Donas del Dashboard: el centro va abreviado (`dineroCorto`: «$3.1 mil») con el valor entero en el tooltip (`centroCompleto`) y la leyenda en dólares (`formato`); la `Dona` compartida achica la letra si aun así no cabe. La gráfica de líneas (`LineasGrafico`, solo la usa Contabilidad) tiene la leyenda en una fila y separa las cifras del último mes.
- Las tablas de Pagos, Facturas y Cobros llevan la clase `tabla-compacta` (sin recortes a 1530 px). En Cobros, «Dinero cobrado» no cuenta las retenciones (igual que el Dashboard) y dice cuánto se retuvo aparte.

## Rol de pago y matriz
- Botón «Rol de pago y matriz» → «¿Qué necesitas?»: `resumen` (matriz de todo el personal), `persona` (rol de una persona), `detalle` (detalle de viajes), `cronologica` (matriz cronológica); con «Así saldrá» y el archivo PDF o Excel.
- `GET /nomina/pdf|excel?documento=…`: el PDF y la PRIMERA hoja del Excel de un mismo contenido tienen las mismas columnas en el mismo orden; las demás hojas son extras (detalle, ajustes, resumen). Sin `documento`: PDF = matriz cronológica, Excel = resumen. Con `cedula` solo esa persona.
- Rol de pago: subtotal de viajes + ajustes = total neto; quien tiene solo un descuento y sin viajes también sale. Ajustes al pie de la matriz.
- La matriz cronológica tiene una columna por cada persona CON VIAJES en el período (no las del padrón).
- Los PDF imprimen hora de Ecuador (`NominaPdfService`).
- Día y orden (M4): la fecha de cada viaje en matriz y rol es el día de Ecuador (UTC-5) y las filas van por fecha de viaje ascendente (después guía). Un viaje a las 04:30 UTC del 19 sale el 18.
- Aviso por viajes sin tarifa (M5, `nomina-aviso.util.ts`): si hay viajes sin tarifa, TODOS los PDF llevan una caja roja «ATENCIÓN … INCOMPLETO», las celdas dicen «SIN TARIFA» y los Excel traen una fila roja arriba (hojas menos «Ajustes») con las celdas naranja. Una persona sin viajes sin tarifa no ve el aviso.
- El selector de «Rol de pago» incluye a quien no tiene cédula (`n:nombre`, «(sin cédula)»).

## Pendientes
- Sin pantalla de ayuda propia.
- No se hizo (auditoría de contabilidad, 2026-12-07): firma de recibido del rol, ajustes sueltos pagables, un solo borrador por oportunidad (M10), bitácora de cambios (M11), promedio por viaje que excluya los viajes sin tarifa, y «Facturas» sigue abriendo con «Últimos 90 días».
- La clave de acceso del SRI se guarda al descargar el XML firmado (GET con efecto): moverla a POST. Hoy solo se exige permiso de escritura para `firmar=1`.
- Idea no construida: que Operaciones vea la entidad de cada custodio (dato de RRHH/Contratación Pública, `AsignacionGuardia`).
- Otros: `.agents/PENDIENTES_CUSTODIAS_CONTABILIDAD.md`.

## Cobro masivo, recordatorios y conciliación bancaria (2026-12-09)
Detalle en `contabilidad-facturacion.md`. Resumen: «Facturar el mes» (un borrador por cliente), Cobros → «Por cobrar» con recordatorios manuales/automáticos y registro de envíos, Configuración → «Recordatorios de cobro» y «Correo de envío», y la pantalla «Conciliación bancaria». El Cloud Scheduler de recordatorios no está creado.

## Pendiente: facturar contratos de Contratación Pública
Los contratos de CP tienen valores variables y plazos de más de un mes; definir con Leidy cómo se facturan. Hoy «Facturar el mes» solo toma contratos de Ventas con valor mensual.
## Menú lateral de Contabilidad (2026-12-10)
Submenú agrupado con el `grupo` genérico de Sidebar: Dashboard; «Facturación y cobro» (Facturas, Cobros, Conciliación bancaria); «Pagos y gastos» (Pagos, Gastos, Proveedores, Caja chica); Configuración al final. Notas de crédito, Retenciones, Tarifas, Rol de pago y Reportes son pestañas dentro de otras pantallas, no ítems del menú.

## Ajustes 2026-12-10
Conciliación: importa PDF/foto con IA (vista previa editable) además de Excel/CSV; botones rediseñados; Configuración con pestañas cortas en una línea. Detalle en `contabilidad-facturacion.md`. La lectura con IA no se pudo probar contra Vertex real en el entorno local (sin `GOOGLE_VERTEX_PROJECT`).

## Contabilidad por empresa (2026-12-14; local, sin commit; rama `claude/contabilidad-empresas`)
Gemeseg, Megamont y Adasmeg son **empresas emisoras dentro de la misma cuenta** (NO multi-tenencia: `companyId` no cambia). Cada una tiene su RUC, certificado .p12, logo y numeración del SRI.
- **Tabla `ContabEmisor`** (`emisores.schema.ts`, al arrancar): nombre, pilar (línea de servicio que la propone), razón social, nombre comercial, RUC, direcciones, obligado a contabilidad, contribuyente especial, establecimiento/punto, secuenciales por tipo (factura, NC, retención), ambiente, certificado (en `StoredFile`), logo, `principal`, `activo`. Si había configuración de una sola empresa (`ContabSriConfig`/numeración), al arrancar se crea el primer emisor «Gemeseg» con ella y se asigna a todo lo existente; no se borra nada. Todo lo escrito vive en `emisores.service.ts` / `emisores.controller.ts` / `emisores.util.ts` (`numeroSri`, `proximoNumero`, `empresaHeredada`, `empresaSugerida`).
- **Columna `emisorId`** (nullable, FK `ON DELETE RESTRICT`, índice) en: Factura, NotaCredito, Cobro, Retencion, RetencionEmitida, Gasto, PagoGasto, CajaChica(+Reposicion/Movimiento), Extracto(+Mov), PagoCustodia, AjusteCustodia. Unicidad de número por emisor (`emisorId`+número). Proveedores, tarifas de custodia y recordatorios (config) son de la cuenta, no de una empresa.
- **Filtro «Empresas»** arriba a la derecha de TODAS las pantallas (`FiltroEmpresas.tsx`): selección múltiple, todas marcadas por defecto; guardado por usuario (`UserPreference` clave `columnas:contabilidad-empresas`, escogida para no tocar el regex del DTO de usuarios) + `localStorage`. El front agrega `?emisores=1,2` a todo GET bajo `/contabilidad` cuando el filtro es un subconjunto estricto (interceptor en `contabilidad-empresas.service.ts`); el back lo resuelve con `EmisoresService.resolver` (vacío o inválido = todas las de la cuenta). Con más de una marcada aparece la columna/etiqueta «Empresa»; los Excel/PDF traen «Empresas incluidas: …».
- **Al crear** (factura, gasto, caja chica, retención emitida, cobro, pago de custodia, rol…) el campo «Empresa» es obligatorio (`emisorId`; el servidor lo valida con `exigir`: de la cuenta y activa). Se sugiere la única marcada en el filtro o la de la línea de servicio. NC y retención recibida heredan la empresa de su factura; cobro, de su factura; retención emitida, de su gasto. No se cruzan empresas.
- **Numeración**: la factura/NC/retención toma el secuencial de su emisor con `SELECT … FOR UPDATE` sobre la fila de `ContabEmisor`. Dos empresas pueden tener el mismo número (001-900-000000001) sin chocar.
- **SRI**: certificado y ambiente por empresa (`GET/POST/DELETE /contabilidad/emisores/:id/certificado`); el respaldo del certificado del entorno (`SRI_P12_*`) solo aplica a la empresa principal. XML, firma, envío y estado usan el emisor de la factura. ATS por RUC: pide UNA empresa (`emisorId` o una sola marcada), nunca mezcla RUC.
- **Configuración → Empresas** (primera pestaña; `?pestana=sri|numeracion` antiguos caen ahí): tabla con ColumnFilter, «Nueva empresa», editar datos y numeración, certificado .p12, logo, desactivar/activar. Nunca se borra una empresa con documentos. Retenciones: la numeración de retenciones emitidas ahora es por empresa (`GET retenciones-emitidas/config` devuelve `series`; `PUT retenciones-emitidas/serie` y `facturacion/config` y `facturacion/sri/*` se retiraron; `ContabRetencionSerie` quedó sin uso).
- **Decisiones del agente a confirmar con Leidy**: la pestaña «Contratos» de Facturas filtra por empresa (la de su factura del mes, o la sugerida por pilar; si no, «Por asignar» siempre visible); los viajes de custodia por pagar toman la empresa sugerida por la línea de servicio de su cliente (si no se puede, «Por asignar», aparte) y se confirma al registrar el pago; «Por facturar»/«Facturar el mes» proponen empresa por pilar de la cotización/servicio; borradores desde oportunidades ganadas toman la empresa por pilar (si no, la principal), cambiable mientras sea borrador; el historial «Enviados» de recordatorios no se filtra por empresa; Tarifas no lleva filtro; el filtrado de pagos/ajustes de custodia se hace en JS, no en SQL; `datos-legales-empresa.util.ts` (RRHH) ahora lee el emisor principal.
- Pruebas: `emisores.util.spec.ts`, `emisores.service.spec.ts`, `empresas-gastos-caja-bancos.spec.ts`, `contabilidad.service.spec.ts` (+12). Datos locales «EJEMPLO Gemeseg/Megamont/Adasmeg» (RUC de prueba 1790000011001/022001/033001).

### Ajustes de verificación (2026-12-14, 2.ª vuelta)
- **Lo que aún no tiene empresa se reparte por la empresa sugerida**: viajes de custodia por pagar, «Viajes» a facturar y «Contratos»: se deduce del pilar de los servicios que el cliente tiene contratados (`EmisoresService.sugeridasDeViajes`; solo si es UN pilar y UNA empresa activa de ese pilar). Con el filtro, un viaje por pagar se ve solo si su sugerida está marcada. Lo que no se puede deducir es «Por asignar»: se ve siempre y se suma APARTE (`kpis.por_asignar_usd/por_asignar_viajes` del dashboard de custodias, «+ $X por asignar» en Pagos, Resumen y Pagos de custodia). Con TODAS marcadas no se separa nada. La empresa real se fija al registrar el pago.
- Recordatorios «Enviados» filtran por la empresa de su factura. «Facturar el mes»: «ya facturado» solo se muestra si lo facturó una empresa marcada (un contrato igual no se vuelve a ofrecer).
- **Nombre corto** de la empresa (`ContabEmisor.nombreCorto`, opcional, ≤20): lo usan las columnas «Empresa» (`empresaCorta()`); si está vacío se usa el nombre.
- **Filtro inválido**: ids que ya no existen se descartan al cargar, se guarda el filtro limpio y se avisa con un aviso en pantalla. Además las primeras consultas de Contabilidad esperan a conocer el filtro guardado (si no, una lista sin filtrar podía llegar tarde y pisar a la filtrada).
- Configuración ya no promete el filtro «Empresas» (ahí se ven siempre todas).
