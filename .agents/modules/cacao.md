# Modulo: Cacao

Back-office de comercio de cacao, linea blanca (cualquier empresa del sistema; nada esta atado a una). Reglas, flujo, decisiones y gotchas vigentes.

## Descripcion
Flujo: Recepcion → Liquidacion → Aprobacion → Fijacion → Kardex → Embarque → CxP/CxC. La CxP nace al **aprobar** la liquidacion, no al crearla.

## Reglas de este modulo (fijas; aplican a todo modulo nuevo o reformado)
1. **Linea blanca:** ninguna empresa hereda datos, textos ni valores de otra; cada una configura lo suyo y empieza vacia. Sin valores de fabrica escritos en codigo (peso del saco, plazos, precio ICE, calidades, motivos).
2. **Submodulos:** Cacao es un menu desplegable en `Sidebar.tsx`, no una entrada sola (se abre solo al entrar a una URL de Cacao).
3. **El Dashboard es el primer submodulo.**

## Submodulos (menu lateral, en orden)
Dashboard · **Acopio:** Proveedores, Recepciones, «Lotes e inventario» (el kardex vive en el detalle del lote; `KardexList.tsx` sigue sin publicar) · **Pagos a proveedores** (solo con `CACAO_PAGOS`): Liquidaciones, Anticipos, Cuentas por pagar, Fijaciones de precio · **Ventas:** Clientes, Embarques, Cuentas por cobrar (esta ultima con `CACAO_PAGOS`) · Reportes · Configuracion (Calidades, Unidades de medida, Plazos, Motivos, Puntos de acopio, Pagos) y Guia. Sidebar: `cacaoItems` en `Sidebar.tsx` (reordenado 2026-12-18; las rutas `/cacao/*` no cambiaron, salvo la nueva `/cacao/anticipos`).

## Permiso de dinero: `CACAO_PAGOS` (2026-12-18)
- Seccion aparte que se SUMA a `CACAO` (hace falta tener las dos): cubre Liquidaciones, Anticipos (incl. `GET /cacao/anticipos/resumen`), Cuentas por pagar (y solicitudes de pago), Cuentas por cobrar, Fijaciones, los reportes de dinero y la pestana «Dinero» del dashboard. Se queda en `CACAO`: proveedores, recepciones, lotes, kardex, clientes, embarques, configuracion, `settlements/available-lots` y el inventario de Reportes.
- Nace cerrada por defecto (`SECCIONES_CERRADAS_POR_DEFECTO`) y se activa por empresa. Migracion unica `cacao-pagos-seccion-2026-12` (`permissions/cacao-pagos-seccion.schema.ts`, registrada en `MigracionDatos`): quien tenia `CACAO` recibe `CACAO_PAGOS` al mismo nivel (a quien dependia de «sin fila = permitido» se le crea fila explicita). `setCompanySections` agrega `CACAO_PAGOS` solo cuando `CACAO` se activa por primera vez.
- Datos mezclados: la lista de proveedores omite `advanceBalance` sin `CACAO_PAGOS`; el dashboard se partio en `GET /cacao/dashboard` (acopio), `/dinero` (pagos), `/compras` (sin dinero) y `/compras-dinero` (con dinero); el agente (`ai-cacao.queries.ts`) recibe `conDinero` y los intents de dinero (`cacao_por_pagar|liquidaciones|precios|anticipos|reglas`) exigen `CACAO_PAGOS` en `INTENT_SECTION`. **Actualizado 2026-12-18:** sin `CACAO_PAGOS` no se ve NINGUN monto. Servidor: `common/sin-dinero.interceptor.ts` (+ `sin-dinero.util.ts`, lista `CLAVES_DE_DINERO`) quita costos, precios, margenes y saldos de lotes, kardex, embarques, clientes, calidades, configuracion, recepciones y `available-lots`; `POST /cacao/shipments` exige `CACAO_PAGOS` escritura; calidades y configuracion ignoran campos de precio sin ese permiso; el agente IA recibe `conDinero`. Recepcion sin permiso: se registra sin precio (calidad de precio fijo = precio de la calidad; provisional = precio 0) y quien maneja pagos usa «Poner precio» (`POST /cacao/receptions/:id/precio`, `receptions.service.ponerPrecio`: solo si no esta liquidada y el kardex tiene una sola entrada). Frontend: `useTablaCacao` filtra columnas con `dinero: true`; Embarques muestra estado «Registrado»; Configuracion oculta pestanas Plazos y Pagos y precios de Calidades. Selects: clase `select-flecha` (`components/common/select-flecha.css`). Sidebar de Cacao: grupos plegables (por defecto abierto solo el de la pantalla actual; se recuerda en localStorage `sidebar-grupos-cacao`).
- Frontend: `usePerm().tieneModulo(seccion)` (la empresa tiene el modulo, sin mirar el permiso de la persona) y `canView("CACAO_PAGOS")` para esconder lo de dinero.
- **Contabilidad para una acopiadora (2026-12-18, solo pantalla):** con `tieneModulo` Contabilidad esconde lo de Gemeseg si la empresa no tiene el modulo: sin `CUSTODIAS`, el item «Pagos» del menu, la pestana «Pagos de custodia», «Tarifas» y las tarjetas de personal de custodia/KPI en el resumen; sin `VENTAS`, la pestana «Por facturar» y el KPI «Por facturar»; sin `VENTAS`/`OPERACIONES`/`CONTRATACION_PUBLICA`, «Facturar el mes» y la pestana «Contratos»; «Viajes por cobrar» sin `CUSTODIAS`. Gemeseg tiene todo y no cambia. Detalle de dueno: `contabilidad.md`.


## Unidades
- Entrada y venta: TON (1000 kg), QQ (100 libras = **45,359237 kg**, `KG_POR_QUINTAL` en `unit-config.service.ts` y `useCacaoUnidades.ts`), **LB** (libra = 0,45359237 kg, `KG_POR_LIBRA`; solo entrada de recepcion), KG, SACO. Ton, qq y kg son universales; **el peso del saco lo define cada empresa** (Configuracion → Unidades de medida, `CacaoUnitConfig` con `isDefault`; la primera unidad creada queda por defecto; no se quita el «por defecto» sin elegir otra).
- Sin saco configurado el servidor responde «Falta configurar el peso del saco» y las pantallas muestran kg (`useCacaoUnidades`).
- Pesos en kg a **4 decimales**. Precio siempre en **$/kg**.
- Las unidades de lo ya registrado se muestran con el peso de saco **actual**; el dato guardado (kg) no cambia.

## IDs
- Liquidacion `LIQ-XXXX` (derivado del `id`, inmutable; la vista previa del «siguiente» es aproximada), embarque `EMB-XXXX`, lote `LOTE-YYYY-00001` **unico por empresa** (`@@unique([companyId, code])`).

## Convenciones
- Decimales: max 4, helper `round4()`; tolerancia `+ 0.001` kg.
- Fechas DD/MM/YYYY con `formatDateEc()` (metodos UTC). Formularios `.page-card` max 900px.
- Errores al usuario: `apiErrorMessage()` (`pages/cacao/utils.ts`): muestra la razon concreta del servidor (incluso en 403) y deja «No tienes permiso para hacer esto» solo para el «Forbidden» de un rol.
- Botones que el usuario no puede usar se muestran y se explican con `SoloAdminDialog`, no se esconden.

## Liquidaciones, aprobacion y pagos
- **Aprobacion.** Nace `PENDING` sin CxP. `POST /cacao/settlements/:id/approve` (ADMIN o MANAGER, **nunca quien la creo**) la pasa a `APPROVED` y crea la CxP (vence a `dueDays` desde la aprobacion). `reject` (solo `PENDING`) y `cancel` (solo `APPROVED` sin pagos vigentes) piden motivo (`decisionReason`). Una empresa con un solo administrador y sin gerente no puede aprobar lo que crea: es intencional. `POST …/approve-bulk` (`{ ids }`, hasta 100) pasa cada una por `approve()`; las fallidas se omiten: `{ aprobadas, omitidas }`.
- **Aprobacion por monto** (`CacaoSetting.montoAprobacionAdmin`, Configuracion → Pagos): sobre ese monto (`totalAmount`, no lo neto tras anticipo) solo ADMIN aprueba (gerente 403); sin monto, sin limite. Rechazar siempre se permite al gerente.
- **Estados.** Liquidacion `PENDING → APPROVED → PAID`, mas `REJECTED`/`CANCELLED`. CxP `PENDING/PARTIAL/PAID/CANCELLED`. `PAID` se asigna al saldar la CxP y vuelve a `APPROVED` si se anula un pago.
- **Totales los calcula el servidor** (`calcularLoteLiquidacion`, `settlements.service.ts`); la pantalla manda por lote `humidityPct`, `impurityPct`, `qualityPunishment`. Neto = cantidad − humedad% − impurezas%; costo efectivo = max(0, costo promedio del lote − castigo); monto por lote a 2 decimales; `finalPrice` = monto/neto. «Deducciones» va en kg.
- **Tope por lote = lo recibido del proveedor, no `CacaoLot.netWeight`** (los embarques lo bajan): suma de `CacaoReception.netWeight` del proveedor en el lote − `CacaoSettlementLot.quantity` de liquidaciones no `REJECTED`/`CANCELLED`. Lotes bloqueados con `SELECT … FOR UPDATE`. `GET /cacao/settlements/available-lots?supplierId=` lo da calculado (fuente: `common/liquidado.util.ts`). Se liquidan lotes abiertos o cerrados; un lote `VOIDED` o entrega cerrada no se ofrecen.
- **Transacciones.** Crear (cabecera + lotes) es atomico y comprueba que proveedor y lotes sean de la empresa. Aprobar crea la CxP con `updateMany … where status = PENDING` (si dos aprueban a la vez, una recibe «ya fue decidida»).
- **Pagos y cobros** (`POST …/pay`, `…/receive`, DTO `common/payment.dto.ts`): monto > 0 con max 2 decimales, metodo `TRANSFER|CASH|CHECK`, referencia ≤ 120; fila de la cuenta bloqueada en transaccion. Solo se paga una CxP de liquidacion `APPROVED`. El embarque pasa a `COMPLETED` al saldar la CxC.
- **Anular pagos/cobros:** `POST /cacao/payables/payments/:id/void` y `/cacao/receivables/payments/:id/void` (ADMIN, motivo). No se borra (`voidedAt/By/Reason`); la cuenta recupera el saldo.
- Las CxP `CANCELLED` no cuentan en el dashboard.

### Columnas y tablas se crean al arrancar
El despliegue no corre migraciones: todo cambio de esquema de Cacao va **aditivo e idempotente** en `src/prisma/cacao-liquidaciones.schema.ts` y `src/prisma/cacao-config.schema.ts` (registrados en `PrismaService.asegurarColumnas`, `ALTER TABLE IF EXISTS … ADD COLUMN IF NOT EXISTS`); los `migration.sql` son solo registro. Unico cambio no aditivo: los indices unicos globales de calidad y lote pasaron a unicos por empresa (mas permisivos). El seed de ejemplo NO se sube (repo publico).

## Linea blanca (que se corrigio y que reglas quedan)
- **`CacaoQuality` es por empresa** (`companyId`, `@@unique([companyId, name])`, sin repetir nombre sin importar mayusculas; no se elimina una con lotes). `GET /cacao/qualities` filtra por empresa; escribir solo ADMIN. Descuento `0` es valido (no usar `|| 7`); porcentajes sin valores de fabrica.
- **Plazos por empresa** en `CacaoSetting` (`plazoPagoDias`, `plazoCobroDias`, iniciales 30 y 60); cada liquidacion y embarque puede traer su `dueDays`.
- **Sin precio de venta sugerido** (la persona escribe el suyo). **Calidad obligatoria** en la recepcion y de la empresa.
- **Listas.** Las 9 listas (proveedores, clientes, recepciones, lotes, fijaciones, liquidaciones, CxP, embarques, CxC) usan `pages/cacao/useTablaCacao.tsx`: «Columnas» (`ocultaPorDefecto`), orden y filtro **por encabezado** (`ColumnFilter`; cada columna declara `filtro: { tipo: texto|valores|numero|fecha }`; con `orden` y sin `filtro` solo ordena), ancho arrastrable por clave, buscador, y **Exportar a Excel de lo que se ve** (`exceljs`; `excel: { tipo, titulo, valor }` por columna). Cada columna lleva `ancho` inicial (con `table-layout: fixed` una sin ancho queda aplastada). Kardex queda aparte.

## Recepciones y embarques
- **Recepcion:** lote + recepcion + kardex en una transaccion; reintenta hasta 5 veces si el codigo de lote choca (`P2002`). DTO: bruto > 0, tara ≥ 0, porcentajes 0–100, neto > 0. Limpia el cache del dashboard. Calidad obligatoria.
- **Embarque:** embarque + descuento de lotes + kardex + CxC en una transaccion con lotes bloqueados. **`salePrice` en $/kg.** El servidor recalcula con el costo promedio de cada lote: `unitCost` $/kg, `saleAmount` = kg × precio, `margin` = (venta/costo − 1) × 100 con 1 decimal, CxC = venta total (costos y margen del navegador se ignoran). `POST /cacao/shipments` lleva `salePrice`, `dueDays`, lotes con `lotId` y `quantity`.
- **Ticket de pesaje** (`CacaoReception`, opcionales): `ticketNumber` (unico por empresa, `companyId + ticketNumber`; avisa tambien en concurrencia), `weighingProfile` (`BULTOS|BASCULA`, informativo), `driverName`, `vehiclePlate` (mayusculas).
- **Varias pesadas por ticket:** una recepcion es un lote y una calidad; `CacaoReceptionWeighing` (sin FK) guarda cada pesada. `weighings: [{ grossWeight, tare }]` (1–50, en la unidad de la recepcion): el servidor **suma** bruto y tara (no confia en totales del navegador; `grossWeight`/`tare` dejan de ser obligatorios con `ValidateIf`); cada pesada con neto > 0. No hay varios tipos de cacao por ticket ni edicion de pesadas (se anula y se recrea).
- **Liquidacion de cada entrega:** `GET /cacao/receptions` devuelve `liquidadoKg`; columna **Liquidacion**: *Sin liquidar*, *Parcial*, *Liquidada* (tolerancia 0.001 kg), *Cerrada*, *Anulada*.
- **Cerrar entrega sin liquidar:** `POST /cacao/receptions/:id/close` (`{ reason }`) y `/reopen` (ADMIN o MANAGER). No se cierra una ya liquidada por completo (parcial si); cierre condicional (gana la primera). Una cerrada no se ofrece al liquidar (`available-lots`: `availableKg: 0`, `closed: true`) y `POST /cacao/settlements` la rechaza. No cambia el inventario.
- **Anular embarque:** `POST /cacao/shipments/:id/cancel` (`{ reason }`, ADMIN). Transaccion con CxC y lotes bloqueados: devuelve kilos al lote (lo reabre), entrada de kardex («Anulacion embarque X», mismo costo), embarque y CxC `CANCELLED`. **Con cobros vigentes no se puede**: antes se anulan los cobros. Una CxC anulada no se cobra.
- **Anular recepcion:** `POST /cacao/receptions/:id/void` (`{ reason }`, ADMIN). Lote en cero con estado `VOIDED` y salida de kardex; no se borra nada. Solo si el lote no se uso: sin liquidaciones, embarques ni fijaciones vigentes.
- **Lo anulado no cuenta** en dashboard, reportes ni inventario (el inventario solo suma lotes abiertos).
- **Consignacion:** `CacaoReception.consigned` (casilla; columna y detalle del lote). Solo marca e informe: no cambia reglas de liquidar.
- **Peso seco y merma:** `CacaoLot.dryWeight` (kg, opcional). `PATCH /cacao/lots/:id/dry-weight` (ADMIN; no supera lo **recibido** —suma de recepciones, no `netWeight`—; lote anulado no). `GET /cacao/lots` y `/:id` devuelven `receivedKg`, `shrinkageKg`, `shrinkagePct`. No toca kardex ni lo que se paga.
- **Rango de precio por calidad:** `CacaoQuality.minPrice/maxPrice` ($/kg, opcionales; min ≤ max). `POST /cacao/receptions` da 400 si el precio provisional sale del rango **salvo `confirmPriceOutOfRange: true`** (la pantalla abre «Precio fuera de rango»). No aplica a calidades de precio fijo ni precio 0.

## Catalogos de empresa
- **Motivos** (`CacaoMotivo`: `tipo` LIQUIDACION|PAGO|RECEPCION|ANULACION|CORRECCION, unica por empresa+tipo+nombre). `/cacao/motivos` (GET ver; escribir ADMIN; `?tipo=`, `?todos=1`). `MotivoDialog.tsx` ofrece los de la empresa y, **si no hay ninguno, pide texto libre**. Se guarda como texto (max 500): renombrar o borrar no cambia lo registrado.
- **Precio ICE:** `CacaoSetting` clave `precioIce` (hasta 2 decimales, `null` lo borra, solo ADMIN) via `GET|PUT /cacao/configuracion`. Sin valor: «Sin configurar», «+ Nueva Fijacion» y «Fijar» quedan bloqueados con explicacion; se edita en la caja de Fijaciones.
- **Configuracion** (`/cacao/configuracion?tab=calidades|unidades|plazos|motivos|puntos|pagos`): solo ADMIN guarda; el gerente ve solo lectura. `/cacao/qualities` redirige ahi (hay enlaces guardados).
- **Puntos de acopio** (`CacaoPunto`, unico por empresa sin mayusculas). `GET|POST|PATCH|DELETE /cacao/puntos` (escribir ADMIN; `?todos=1`). `CacaoReception.puntoId` (opcional, sin FK). **Sin punto activo la recepcion no lo pide; con alguno, `POST /cacao/receptions` exige `puntoId`** activo y de su empresa. Un punto con recepciones se desactiva (409 al borrar). No hay punto en la liquidacion ni desglose del dashboard por punto.
- **Primeros pasos** del Dashboard (calidades, proveedores, primera recepcion; saco y puntos opcionales) desaparece al completarse.

## Pagos con autorizacion
- Ajuste `pagosRequierenAutorizacion` (`CacaoSetting`, apagado por defecto; Configuracion → Pagos). **Apagado:** ADMIN paga directo. **Encendido:** `POST /payables/:id/pay` da 400 y el pago va en tres pasos (`CacaoPaymentRequest`): `POST /payables/:id/requests` (ADMIN o MANAGER; monto ≤ saldo − lo ya pedido/autorizado) → `…/requests/:id/authorize|reject` (ADMIN o MANAGER, **distinto de quien la pidio**; rechazar lleva motivo tipo `PAGO`) → `…/requests/:id/pay` (solo ADMIN; llama al `pay` de siempre y marca la solicitud `PAID` en la misma transaccion) · `…/cancel` (quien la pidio o ADMIN).
- Estados: REQUESTED → AUTHORIZED → PAID, mas REJECTED/CANCELLED. Quien paga puede ser quien autorizo. Anular el pago despues NO reabre la solicitud: se pide otra. Cuentas por Pagar con autorizacion: pestañas «Cuentas» y «Solicitudes de pago».

## Proveedores, documentos y anticipos
- **Ficha** (`CacaoSupplier`): `idType`, `idNumber` (**unico por empresa sin mayusculas**, 409 con el nombre del otro; guardado en mayusculas), correo, direccion, datos bancarios, `rating` 1–5. Texto vacio = `null`. **Sin validar digito verificador** (formato y unicidad). El filtro global devuelve errores de validacion genericos: el formulario valida antes de enviar. Eliminar proveedor/cliente con movimientos responde 409 con mensaje.
- **Documentos:** `CacaoSupplierDocument`; archivo en `StoredFile` (`cacao/proveedores/<empresa>/…`). `GET|POST /cacao/suppliers/:id/documents` (POST ADMIN, multipart `archivo`, PDF/JPG/PNG/WebP, 10 MB, 20 por proveedor), `GET …/documents/:docId/archivo` con **`Cache-Control: private, no-store`** (con `max-age` un documento borrado seguia bajandose), `DELETE` ADMIN. Al eliminar el proveedor se borran sus documentos.
- **Anticipos** (`CacaoSupplierAdvance`, anulables con motivo). `GET /cacao/anticipos?supplierId=` (movimientos + `saldo`), `POST /cacao/anticipos`, `POST …/:id/void` (ADMIN). **El saldo no se guarda:** anticipado (sin anulados) − `CacaoSettlement.advanceApplied` de liquidaciones `PENDING/APPROVED/PAID` (`common/anticipos.util.ts`, `saldosAnticipos`): rechazar/anular una liquidacion lo devuelve solo. No se anula un anticipo ya descontado. No pasa por la autorizacion de pagos.
- **En la liquidacion:** acepta `advanceApplied` y `paymentPlan`. El anticipo **no cambia `totalAmount`**; la CxP nace por `totalAmount − advanceApplied`. Fila del proveedor bloqueada (`FOR UPDATE`); no supera el saldo y **no puede cubrir toda la liquidacion** (quedaria CxP de $0 imposible de cerrar).
- **`paymentPlan`** (JSON `[{method: CASH|TRANSFER|CHECK|CREDIT, amount}]`, opcional): debe sumar exactamente lo que se debe pagar (tolerancia 0,005) o 400. Informativo: no se conecta con el pago real.

## Dashboard y Reportes
- **Dashboard (`/cacao`)** con dos pestanas y un selector de periodo compartido: **Acopio** (En bodega hoy, Recibido, Entregas, Sin liquidar, Tickets manuales; Top 5 proveedores por kg, calidad, recibido en el tiempo, detalle sin dinero; `GET /cacao/dashboard` + `/compras`) y **Dinero** (solo `CACAO_PAGOS`; `?pestana=dinero`: Por pagar, Por cobrar, Por aprobar, Compra del periodo, Inventario valorado; Top 5 por compra, precio por quintal, «Precios por fijar» —la antigua «exposicion sin fijar», ya no es cifra principal—, ultimos embarques, detalle con dinero; `/dinero` + `/compras-dinero`). Cache `dashboard:acopio:<id>` y `dashboard:dinero:<id>` (se invalidan juntas en recepciones, embarques y kardex). «Compra» = peso neto × costo del lote (no lo liquidado). Calculo en `dashboard/compras.util.ts`.
- **Reportes** (`/cacao/reportes`, `reportes/reportes.util.ts`): CxP/CxC por antiguedad, Ventas por cliente, Inventario (lotes abiertos). Dashboard y reportes deben cuadrar entre si; lo anulado no cuenta.

## Rutas frontend
Son las de `/cacao/*` (ver `App.tsx`); `/cacao/qualities` redirige a Configuracion.

## Agente de Cacao
El agente de IA del chat explica el flujo y consulta datos reales de la empresa de quien pregunta (solo consulta, no aprueba ni paga). Diseño y permisos: `.agents/modules/agents-ai.md` seccion 8. **Al cambiar una pantalla o regla de Cacao, actualizar el bloque `CACAO` de `system-guide.util.ts`** (incluida «Por qué no me deja»): es lo que el agente explica. Sus consultas (`backend/src/modules/ai/ai-cacao.queries.ts`) reutilizan `calcularCompras`, `liquidadoPorLote` y `saldosAnticipos`.

## Limitaciones y decisiones abiertas
- Decisiones que dependen de la empresa: permisos (cerrar/reabrir y aprobar = ADMIN o MANAGER; anular recepcion/embarque, pagar, anular pagos y configurar = ADMIN), «cuatro ojos» en pagos (quien paga distinto de quien autorizo: hoy no), «compra» a costo del lote vs a lo liquidado, perfil de pesaje fijo vs catalogo, ticket imprimible con QR, caja con apertura/cierre diario (la libra ya es unidad de entrada desde 2026-12-07).
- No construido (depende de datos o decisiones de la empresa/contabilidad): SRI y facturacion electronica (firma `.p12` y clave en Secret Manager, nunca por chat; reglas tributarias las confirma contabilidad), archivo/conciliacion bancaria, contabilizar liquidaciones, productor y cupo, varios tipos por ticket, reasignar empresa del ticket, conexion real con bascula/QR (el servicio de recepcion importada ya queda listo, ver abajo), exportaciones, punto en la liquidacion.
- No hay pruebas automaticas del frontend de Cacao (solo `reportes.util`).

## Frontend (reglas varias)
- Pantallas del menu: `<PageHeader eyebrow="Cacao">`, sin «← Volver». Catalogos se crean/editan en `components/common/FormModal.tsx`; Recepcion, Liquidacion y Embarque son pantalla completa a proposito.
- Subidas con axios: `FormData` exige `headers: { 'Content-Type': 'multipart/form-data' }`.
- Sin precio de venta sugerido en embarques (la persona escribe el suyo).

## Paridad con el ERP de acopio (2026-12-07 · solo en local, sin commit)
Se replica solo lo que la empresa usa y no depende de datos externos. Nada copia marca, textos ni datos de otro sistema.

### Origen del ticket y proteccion
- `CacaoReception.origin` (`MANUAL | IMPORTED | SCANNED`, texto nullable con default `MANUAL`; `null` se trata como manual, asi que lo existente queda manual). Columna creada al arrancar en `cacao-config.schema.ts`. `GET /cacao/receptions` devuelve `origin`, `protegida` (origen distinto de manual) y `correctionCount`. Constantes y `esProtegida()` en `receptions.service.ts`.
- **Una recepcion no manual esta protegida:** no se edita bruto ni neto. Solo se corrigen **tara, humedad e impurezas**, con **motivo obligatorio** (catalogo `CORRECCION`, mismo `MotivoDialog`; sin catalogo, texto libre) y quedando quien y cuando.
- `POST /cacao/receptions/:id/correct` (ADMIN; `{ tare?, humidity?, impurities?, reason }`, en la unidad de la recepcion para la tara) y `GET …/corrections`. Historial en `CacaoReceptionCorrection` (antes y despues de tara, neto, humedad e impurezas; `createdBy`, `createdAt`; tabla creada al arrancar). Se rechaza: recepcion manual, anulada, sin cambios, o tara que deje el neto en cero o menos.
- **Cambiar la tara cambia el neto**, asi que solo se permite si el lote no se uso (sin liquidacion, embarque ni fijacion vigente) y su neto sigue igual al de la recepcion; actualiza el neto del lote y deja una entrada o salida de kardex por la diferencia. Humedad e impurezas son informativas (se pueden corregir aunque el lote se haya usado; no tocan kardex).
- Pantalla: columna **Origen** en Recepciones (Manual / Importado / Escaneado, con «corregida»); menu de la fila: «Corregir tara y descuentos», «Ver correcciones (n)».
- **Dashboard → Compras → «Tickets manuales»:** % de entregas (no anuladas del periodo) con origen manual. Calculo en `compras.util.ts` (`manuales`, `noManuales`, `manualesPct`).

### Importar desde Excel (proveedores y tickets)
- Lector comun `common/cacao-import.util.ts`: `.xlsx` o `.csv`, maximo **2 MB**, comprobacion de tamano declarado de las hojas, columnas por nombre (no por posicion), celdas con formula marcadas y textos que empiezan por `=`/`@` rechazados (no se ejecuta nada). Plantillas generadas con `crearPlantilla`.
- Dos pasos iguales para ambos (`pages/cacao/ImportarCacaoModal.tsx`): subir → **vista previa** sin guardar (validas / con error y mensaje por fila / duplicadas) → confirmar crea **solo las validas**, en **una transaccion** con `pg_advisory_xact_lock` por empresa (7101 proveedores, 7102 tickets). Repetir el mismo archivo no crea nada (todo duplicado). Todo aislado por empresa; solo ADMIN importa (el gerente ve el boton y `SoloAdminDialog` lo explica).
- **Proveedores:** `GET /cacao/suppliers/importar/plantilla`, `POST /cacao/suppliers/importar[?confirmar=true]` (`suppliers-import.service.ts`), hasta 1000 filas. Duplicado = misma identificacion (en la base o dentro del archivo); **sin identificacion se compara por nombre normalizado** (decision tomada, confirmar).
- **Tickets:** `GET /cacao/receptions/importar/plantilla`, `POST /cacao/receptions/importar[?confirmar=true]` (`tickets-import.service.ts`), hasta 500 filas. Columnas: ticket, fecha, identificacion del proveedor (debe existir), calidad, punto, unidad (KG/TON/SACO/QQ/LB), peso bruto, tara, humedad, impurezas, guia, precio, perfil, chofer, placa. Duplicado = numero de ticket (base o archivo). Crea recepciones con **origen `IMPORTED`**, lote y kardex, con reintento si el codigo de lote choca.
- **Servicio reutilizable:** `receptions/recepcion-importada.service.ts` (`CacaoRecepcionImportadaService.crear(tx, companyId, userId, ticket)`) es el unico punto que crea una recepcion importada; una API de bascula futura lo llama con origen `SCANNED` sin tocar nada mas. La creacion comun vive en `ReceptionsService.insertarRecepcion`.
- **Precio del ticket importado (decision del lider):** nunca se crea un lote a costo $0 por importacion. Si la fila trae precio, se usa; si no, el precio fijo de la calidad (`isFixedPrice` + `fixedPrice`); si tampoco hay, la fila sale como ERROR en la vista previa («Falta el precio y la calidad X no tiene precio configurado») y no se importa. El servidor aplica la misma regla en la confirmacion y `CacaoRecepcionImportadaService.crear` rechaza `provisionalPrice <= 0`, asi que una bascula futura tampoco puede crear un lote a $0. La plantilla lo dice en la columna de precio.

### Unidades de entrada
Kilo, **libra**, quintal, saco y tonelada. Todo se convierte a kg (4 decimales). Comprobado a mano: 9.800 lb = 4.445,2052 kg; 29,5 qq = 1.338,0975 kg; 1,18 t = 1.180 kg; 10 sacos de 70 kg = 700 kg.

### Pendiente de confirmar con la empresa (NO construido; preguntas exactas)
1. **Bascula:** que aplicacion o equipo de pesaje usan y si puede enviar los datos a otro sistema (archivo, API, correo).
2. **Caja diaria:** si no manejan efectivo, para que sirve el cierre de caja diario.
3. **Anticipos:** cuando se descuenta el anticipo y con que politica (todo en la primera liquidacion, por cuotas, tope).
4. **Guia de remision:** quien la emite y con que datos (SRI/guia no construido).
5. **Merma de consignacion:** formula con que se calcula la merma del cacao en consignacion.
6. **Conciliacion bancaria:** si se usa y con que archivo del banco.
7. **QR del ticket:** que debe contener el QR (si se imprime).
8. **Retencion:** si tambien aparece en compras fuera del acopio.
Tampoco construido: SRI/facturacion electronica, archivo bancario, conciliacion, API real de bascula, contratos/fijaciones como cobertura, productor y cupo, nueva consignacion.

### Guias a actualizar (no editadas por este cambio)
- `frontend/src/pages/cacao/CacaoHelpGuide.tsx`: origen del ticket y proteccion, correcciones con motivo, importar proveedores y tickets, libra como unidad, KPI «Tickets manuales».
- Bloque `CACAO` de `backend/src/modules/ai/system-guide.util.ts` (incluida «Por que no me deja»): por que una recepcion importada no deja editar peso y como se corrige, por que un ticket sin precio no se liquida.

## Correcciones 2026-12-07 (auditoria; solo en local, sin commit)
- **Liquidaciones:** el descuento propuesto es lo **medido** en la recepcion (promedio ponderado por peso si el lote tiene varias entregas del proveedor); el % de la calidad solo es respaldo. `available-lots` y `GET /settlements/:id` devuelven `measured` y `fixedPrice`. Si la pantalla no manda el %, el servidor usa lo medido. Regla pendiente de decidir: «humedad estandar menos exceso» en vez de humedad completa.
- **Liquidacion de $0:** no se crea ni se aprueba (la CxP no nace). Anular una liquidacion cancela sus solicitudes de pago REQUESTED/AUTHORIZED.
- **Fijaciones:** son **informativas** (no cambian costo del lote, pago, kardex ni margen); la pantalla y la guia lo dicen y la liquidacion avisa si el lote tiene precio fijado distinto. `POST /cacao/price-fixings/:id/void { reason }` las deja `VOIDED` (columnas `voidedAt/By/Reason`, aditivas); no cuentan para anular recepcion ni para la exposicion. Precio de 0 (exclusivo) a 30 $/kg; duplicado exacto (mismo lote y precio) da 400.
- **Proveedor:** no se elimina con anticipos (409, ni anulados). Nombre de proveedor y cliente: no vacio, max 150.
- **Cache del kardex:** clave `kardex:<empresa>:lot:<id>`.
- **Filtros de URL invalidos** (`?lotId=abc`, `?from=hola`…): 400 claro (`common/query.util.ts`: `idDeQuery`, `fechaDeQuery`). **Fecha futura** de recepcion (mas de 1 dia): 400. Cerrar una recepcion anulada: 400.
- **Super admin sin empresa:** `CacaoEmpresaInterceptor` en los controladores de Cacao responde 403 con mensaje (no probado de punta a punta).
- **Listas (frontend):** clase `filter-bar--cacao` + `pages/cacao/cacao-tablas.css` (barra usable a 390 px); el estado de Liquidaciones y Lotes se filtra solo por la cabecera. «Pagar» del gerente abre `SoloAdminDialog`.
- **Decisiones abiertas:** `kardex/KardexList.tsx` es codigo muerto (publicar o borrar); que el servidor aplique el precio fijo de la calidad al crear la recepcion.

## Ronda 2 (2026-12-18, hallazgos de revision como admin de Mikacao)
- Marca por empresa: Inicio (tarjeta «Refiere un cliente» solo con `tieneModulo('VENTAS')`, nombre de la empresa), Proyectos/Nueva tarea (cabecera con `useCompany().theme.name`), chat (`ChatDrawer.nombreAgente`: «Agente <empresa>» salvo Gemeseg; `ai.service.nombreMarcaDeEmpresa` hace lo mismo en el texto que recibe el modelo), Oficina de agentes (`ia-oficina.service.ts` filtra `areas` con `SECCION_DE_AREA`).
- «Reportar a Sistemas»: `SistemasDriveService.uploadFile` nunca falla por configuracion: carpeta propia → subcarpeta con el nombre de la empresa dentro de la carpeta de Sistemas de Gemeseg → `StoredFile` (`/api/sistemas/adjuntos/<uuid>.<ext>`, controlador `sistemas-adjuntos.controller.ts`, publico con nombre aleatorio). Sin credenciales de Drive en local solo se probo la ultima via.
- Proveedores arranca sin «Condiciones» ni «Banco» para que quepa con Acciones a 1530 px. Mi Empresa: grids `auto-fit` y `PanelConfig` con acciones que envuelven (cabe a 390 px); la vista previa del logo ya no lo pinta blanco con `filter`.

## Ordenar para lanzar con Mikacao (2026-12-21)
- **Ticket sin proveedor.** `CacaoSupplier.esGenerico` (boolean, default false; columna creada al arrancar + indice unico parcial por empresa): cada empresa tiene, cuando lo necesita, un proveedor «Sin proveedor» (`common/proveedor-generico.util.ts`, `proveedorSinProveedor`). `POST /cacao/receptions` acepta `sinProveedor: true` (sin `supplierId`); elegir el generico a mano da 400. El generico **no sale** en `GET /cacao/suppliers` (ni en los selectores), no se edita ni se elimina, no recibe anticipos, y **no se liquida** (`create` y `available-lots` dan 400 con «Asignale el proveedor real…»). `POST /cacao/receptions/:id/proveedor { supplierId }` (ADMIN o MANAGER) lo asigna: solo si el ticket sigue en el generico y no esta anulado; guarda `proveedorAsignadoAt/By`; cambia el proveedor de la recepcion y asi el lote pasa a ser liquidable por ese proveedor. Pantalla: casilla «Sin proveedor todavia» en Nueva recepcion; etiqueta «Sin proveedor» + boton «Asignar» en Recepciones y un aviso con el conteo arriba de la lista. El Excel de tickets acepta la identificacion vacia (queda sin proveedor). El Dashboard cuenta los «Top proveedores» con el generico incluido (sale como «Sin proveedor»); los «Primeros pasos» no lo cuentan.
- **Calificacion %** (un solo porcentaje por ticket que descuenta peso, como en el sistema anterior): `CacaoReception.calificacionPct` (nullable = 0) y `CacaoSettlementLot.ratingPct`. `calcularLoteLiquidacion(..., ratingPct = 0)`: descuento kg = humedad + impurezas + calificacion; la suma de los tres porcentajes debe ser < 100. La liquidacion propone la del ticket (`measured.ratingPct`, promedio ponderado por peso) y se edita por lote; el «castigo $/kg» sigue aparte. No hay configuracion por calidad (decision: lo mas simple). Excel de tickets: columna «Calificacion (%)».
- **Cliente con RUC o cedula:** `CacaoClient.idType` (RUC|CEDULA|PASAPORTE|OTRO) e `idNumber` (mayusculas, unico por empresa: 409 con el nombre del otro; vacio = sin dato). Los selectores de proveedor y cliente muestran «nombre · identificacion». Tambien se corrigio que un cliente sin correo daba un error generico (el correo vacio ahora se acepta).
- **Carga de arranque** (preparada, NO ejecutada en produccion): `backend/scripts/cargar-mikacao-agrosoft.mjs` lee los .tsv exportados desde fuera del repo (`--datos`) y es idempotente (calidades por nombre, proveedores y clientes por identificacion, tickets por numero, anticipos por referencia `SALDO-INICIAL-AGROSOFT`). `--vista-previa` escribe md+csv sin tocar base; sin `--aplicar` es un ensayo que se deshace; con `--aplicar` guarda todo en una transaccion. Los tickets abiertos entran **sin precio** (costo $0, se pone despues con «Poner precio»), con origen del sistema anterior y los de «Consumidor final» sin proveedor. Probado contra una copia local con una empresa EJEMPLO: dos corridas no duplican nada.
- Pendiente de decidir: aplicar `system-guide.util.ts` (bloque CACAO) con lo de arriba (archivo compartido, no se toco); precio de los 28 tickets; si se cargan los 4 anticipos de proveedores de servicios (`--con-servicios`).

## Rediseño UX/UI (2026-12-21)
- **Sistema visual propio del módulo:** `pages/cacao/ui.tsx` (Seccion, Rejilla de 12 columnas, Campo, Calculado, Casilla, ResumenItem, Ficha/Par, Tarjeta, Estado, Codigo) + `cacao-ux.css` (clases `cc-*`). Toda pantalla nueva de Cacao las usa; no volver a `status-badge` con colores inline, emojis ni títulos en mayúsculas.
- **Formularios = ventana:** `FormModal` con `className="cc-modal"` (campos de 40 px, cuerpo con scroll, cabecera y botones fijos) y `resumen` (dato calculado fijo junto a los botones; prop aditiva de `FormModal`). Nueva recepción, nueva liquidación y nuevo embarque son ventanas sobre su lista; las rutas viejas `/cacao/*/new` redirigen a la lista con `?nueva=1`.
- **Tablas:** ids/códigos con `<Codigo>` (monoespaciada, sin sangría); cifras con `derecha: true` (derecha + números tabulares) y `formatNum` (en-US: 1,234.5). Estados con `<Estado tono>`; `estadoLiquidacion`/`estadoCuenta` traen `tono`. «Exportar» (sin la palabra Excel).
- **Precio en $/qq o $/kg** (`precioUnidad.tsx`): se elige en el campo (recordado por navegador, por defecto $/qq) y se muestra la conversión; SIEMPRE se guarda $/kg. Usado en Nueva recepción, «Poner precio» y liquidación.
- **Báscula sin ser administrador:** `POST /cacao/receptions` solo exige CACAO escritura (antes rol ADMIN). Sin CACAO_PAGOS el servidor sigue quitando precio y diferencial.
- **Compra del periodo e Inventario valorado** = lo que se paga: peso neto × (1 − humedad − impurezas − calificación medidas) × costo (`descuentoMedidoPct`, mismo cálculo que pre-llena la liquidación). El precio promedio por quintal sigue siendo el pactado. «Valor» de Lotes usa `valorPagableLote` para coincidir. El kárdex (costo contable) no cambia.

### Ronda 2 (2026-12-21, tras revisión independiente)
- **Precio $/qq:** `aKg` redondea a 4 decimales y `SetReceptionPriceDto` redondea en el servidor (antes se rechazaba como «datos no válidos»). Los DTO de recepción y liquidación llevan mensajes en español que nombran el campo.
- **Promedios y valorización:** los promedios de precio del tablero (KPI, por proveedor, gráfica por periodo) cuentan SOLO entregas con precio. Reportes → Inventario usa la misma fórmula que el tablero (`valorPagableLote`), y su costo promedio solo cuenta los lotes con precio.
- **Piezas nuevas:** `SelectorCacao` (lista en portal, nunca se corta en una ventana; opciones deshabilitadas con motivo; no se abre al recibir foco), `useAvisoExito()` en `ui.tsx` (aviso de éxito único), `.cc-casilla`, sin flechitas numéricas en `.cc-modal`/`.cc-sin-flechas`.
- **Tablas:** `useTablaCacao` fija la columna de acciones a la derecha (`cc-tabla`) y en ≤640 px muestra tarjetas. Las columnas secundarias van con `ocultaPorDefecto`.
- **Textos:** «Cerrar entrega» → «No liquidar» (estado «No se liquida»); «Monto total» → «Valor del cacao» / «A pagar (descontado el anticipo)».
- **Permisos (compartido):** un EMPLEADO sin fila de permiso ya no entra a Administración ni a Mi Empresa (`empleadoSinFilaEnSeccionBase`, en el servicio y en el guard). Una pantalla sin acceso muestra «No tienes acceso…» y una dirección inexistente muestra «Esta pantalla no existe», ambas dentro del menú. Quien de los módulos de trabajo solo tiene Cacao arranca en `/cacao`.

### Ronda 3 (2026-12-21)
- **Botones por rol:** cada pantalla muestra solo lo que el servidor permite.
  - Proveedores, clientes y configuración se editan solo con rol ADMIN.
  - Recepciones: Asignar, No liquidar y Reabrir los usan admin y gerente; Poner precio y Liquidar, un admin con Pagos; Corregir, Anular e Importar, admin.
  - Los datos bancarios del proveedor están en `CLAVES_DE_DINERO`: sin CACAO_PAGOS no se ven ni se guardan.
- **Cédula / RUC:** 10 o 13 dígitos cuando el tipo es Cédula o RUC; los clientes con país distinto de Ecuador quedan exentos. La regla vive en `common/identificacion.util.ts` y en `pages/cacao/identificacion.ts`.
- **Compra del periodo y precio promedio:** descuentan el castigo que aplicó la liquidación vigente (`castigoPorLote`, en `common/liquidado.util.ts`).
- **Recepciones:**
  - la acción principal de cada fila es la que falta (Asignar → Poner precio → Liquidar); «Liquidar» abre la liquidación con el proveedor, el lote y el periodo ya puestos;
  - la ventana Nueva recepción muestra el descuento real que se aplicará al liquidar.
- **Nombres:** Margen → «Ganancia sobre costo» (venta ÷ costo − 1). Pagar / Historial.
- **Arranque:** `usePermissions` marca a quién pertenecen los permisos cargados; justo después de iniciar sesión cuenta como «cargando», así que la báscula arranca en Cacao.

### Ronda 4 (2026-12-21)
- **Valor del lote — una sola fuente** (`common/valor-lote.util.ts`): lo ya liquidado vale lo que dice la liquidación (con su castigo y sus descuentos); lo que falta liquidar se valora provisional (peso × (1 − descuentos medidos) × precio).
  - El costo por kg recibido valora el saldo en bodega (`valorActual`) y reparte la «Compra del periodo» entre las entregas (`compraReal`).
  - Lo usan el tablero, Lotes y Reportes. `valorEstado` (LIQUIDADO/PARCIAL/PROVISIONAL) rotula la cifra.
- **Báscula (sin CACAO_PAGOS):** no ve ni lee Clientes, Embarques ni Configuración (`SoloConPagos.tsx` y `@Section('CACAO_PAGOS')` en esas lecturas).
  - Calidades, unidades y puntos siguen abiertos para registrar.
- **Ayudas:** `Ayuda` es un globo propio que se abre al tocarla o al pasar el ratón, no un `title`.
- **Tabla:** la columna de acciones se oculta cuando ninguna fila tiene acciones; en el celular las tarjetas ya no van dentro de otra caja.
- **Arranque:** en una empresa con Cacao activo, todo el que ve Cacao arranca en /cacao, excepto el super administrador.

## Ronda 5 de UX (2026-12-21)
- **Regla única de valor:** cada kg de un lote vale `costoKg` de `common/valor-lote.util.ts` (lo liquidado = monto de la liquidación; lo pendiente = precio × peso pagable, sin humedad, impurezas ni calificación medidas). El lote, el kárdex (`valorarKardex`, se recalcula al leer; las filas guardadas no cambian), el costo y la ganancia de los embarques (findAll y create), el inventario del panel y Reportes → Inventario usan ese número. Verificado: 30 lotes, 0 descuadres lote/kárdex.
- Inventario: el panel y Reportes dicen «Valorado: X kg de Y kg · Z kg sin precio todavía»; Reportes por calidad tiene la columna «Sin precio» y el costo promedio solo de kg con precio.
- Embarques: no se pueden elegir lotes sin precio o sin proveedor (front + `validarLotesEmbarcables` en servidor); el detalle avisa si la ganancia no es real; unidad por defecto qq; calidad por lote.
- Báscula (sin Pagos) aterriza en /cacao/receptions; ve el lote creado y «Para corregir una entrega, pide al administrador».
- Liquidar: desde/hasta se proponen con las fechas de los lotes elegidos (solo filtran si la persona los escribe).
- RUC repetido se avisa al salir del campo (lista cargada). Anticipo anulado muestra su motivo.
- UI: `Ayuda` se pega al icono y no tapa el pie del modal; botones de fila mín. 100 px; Pagar/Historial en casillas fijas; sin sombra en la columna fija; Guía y detalles dejan 52 px para los botones flotantes; pesos con `formatKg`; gráfica de precio con eje desde el mínimo (`ejeDesdeMinimo`).

## Ronda 6 de UX (2026-12-22)
- **Costo real del lote** = `costoKgReal` (6 decimales, de valor-lote.util): es el que se muestra en Lotes y en el detalle del lote, y Valor = kg × costo real. El precio acordado se muestra aparte como «Precio pactado» (columna oculta en Lotes). Un lote sin precio dice «Sin precio», no «$0.00».
- **Ganancia sobre costo:** una sola fórmula, `common/ganancia.util.ts` (servidor) y `gananciaSobreCosto` en `utils.ts` (navegador), con montos al centavo por línea. `valorarEmbarques` se usa en la lista de embarques y en «Últimos embarques» del panel; Reportes toma `totalSale`/`totalCost` de la lista. El formulario calcula igual que el servidor.
- **Quintal:** un solo factor (`KG_POR_QUINTAL` = 45.359237, igual en el frontend y en el backend), que en pantalla siempre se muestra como «45.36 kg». `aKg` redondea a 10 decimales (con 4, $260/qq daba $2,599.99). «Usar todo» redondea a 2 decimales; si lo pedido cae a menos de media centésima de unidad del saldo, el servidor embarca el lote entero.
- El inventario del panel suma cada lote ya redondeado al centavo, igual que Reportes (antes había 1 centavo de diferencia).
- **Botones flotantes (decisión de Leidy):** no se mueven ni se esconden. Las páginas de Cacao dejan 110 px libres abajo (90 px en el celular).
- La báscula (sin Pagos) ve el panel en kg y no ve «Proyectos» en el menú (`esBasculaCacao` en Sidebar.tsx). Anticipo descontado: «Descontado en LIQ-…» (`advances.service` list, reparto en orden de antigüedad, solo informativo).
- **Pendiente:** el 404 de `/companies/domain/<dominio>` en el login cuando la empresa no tiene dominio. Toca el módulo companies, que es compartido.

## Ronda 7 de UX (2026-12-22)
- **El costo por kg va con 4 decimales en la fuente** (`calcularValorLote`). Toda cifra en dinero es kg × ese costo, al centavo: lote, kárdex, embarque, panel y Reportes. Así cualquier fila cuadra a mano. Contra: un lote liquidado puede diferir de su liquidación en centavos (LOTE-22: 9,030.78 frente a 9,030.84).
- **Kárdex:** el unitario sale con `formatUnitario` (4 decimales) y los kg con 4 decimales.
- **Precio pactado frente a costo real:**
  - Lotes: costo real, con «pactado» debajo.
  - Recepciones: columna «Precio pactado», con una ayuda.
  - Selector de lote del embarque: «costo real … (pactado …)».
  - Detalle del embarque: columnas Costo real, Costo, Venta y Ganancia por lote.
  - El quintal se muestra siempre como 45.3592 kg.
- **Embarques:** la lista muestra Venta, Costo y Ganancia en $, con el % debajo; Peso pasó a columna oculta. EMB-0033, que da $2,599.99, es un dato de antes del arreglo de la ronda 6 y se deja tal cual.
- **Liquidación:** calificación y rebaja van en una sola columna, «Calidad»; las cantidades se rotulan «Peso bruto» y «Peso pagable».
- **Panel, «Precios por fijar»:** si no hay fijaciones, dice cuántos kg están sin precio y cuántos tienen precio provisional (`inventoryKgSinPrecio` e `inventoryKgProvisional`).
- **Regla de Leidy para las tablas:** con su encabezado ocupan como máximo el alto de la pantalla (`cc-tabla-caja`, cabecera fija). Si hay más filas, se desliza dentro de la tabla. El margen inferior es solo el que hace falta para los flotantes.
- **Corregir recepción** (solo admin), desde el menú «⋯» de la fila. Se puede cambiar peso bruto, tara, humedad, impurezas, calidad y proveedor, siempre con motivo.
  - Queda en el historial; los datos nuevos van en la columna `extra` de CacaoReceptionCorrection, que se crea al arrancar.
  - Se bloquea si la recepción ya está liquidada (hay que rechazar o anular la liquidación), si el lote ya salió en un embarque o tiene una fijación, o si el ticket se pesó por tandas.
- La liquidación pagada se rotula «Pago #N · Pagado», y el historial del pago muestra el anticipo descontado. Calidades muestra 0 % como «Sin descuento». «Saldo en bodega» es el peso actual del lote.
- Los diálogos de motivo muestran «Falta: Motivo» y traen ejemplos. Las gráficas usan `formatoEje` (separador de miles). El formato de números es en-US, igual que en Contabilidad y Ventas.

### Ajuste post ronda 7 (2026-12-22): lote liquidado = lo pagado al centavo
- `ValorLote` lleva `costoKg` (4 decimales, para mostrar) y `costoKgExacto`. `costoKgValorar`/`valorSaldo` (valor-lote.util): un lote LIQUIDADO se valora con el exacto (lote, panel, embarques); los demás siguen con el de 4 decimales.
- `valorarKardex`: en un lote liquidado, la última línea (la de saldo) absorbe los centavos: su saldo es el valor exacto y su movimiento la diferencia con el saldo anterior.
- Comprobado por API: 10 lotes liquidados, valor = total de la liquidación (con salidas: pagado − salidas = saldo); Σ lotes = Σ kárdex = panel = 136,242.82.
- `GET /companies/domain/:d` responde 200 con `null` si ninguna empresa usa el dominio (antes 404 en el login); `getCompanyByDomain` devuelve `Company | null`.

### Ronda 8 (2026-12-22)
- **Centavos:** el precio por kg se guarda con 10 decimales (set-price DTO; la pantalla ya mandaba 10) y el castigo de la liquidación también. Monto = kg pagables × $/kg exacto, redondeado al centavo una sola vez (= kg ÷ 45.359237 × $/qq). Todo lote (liquidado o no) se valora con `costoKgExacto` (`costoKgValorar`); el de 4 decimales solo se muestra. Kárdex: movimientos y saldos con el costo exacto; la última fila (por id) absorbe los centavos. Kárdex ordenado por id (orden en que se calcularon los saldos; la fecha del embarque no lleva hora).
- Lotes expone `costoKgEmbarque` (6 decimales, el que guarda shipments.service); el borrador del embarque lo usa y aplica la misma regla de «lote completo», así borrador = guardado.
- Datos guardados no se reescribieron. Cambian solo valores calculados al leer: lotes provisionales LOTE-03 (+0.06), 10 (+0.25), 18 (−0.02), 36 (−0.01).
- **Kárdex sin precio:** «Sin precio» y «—» (`unitarioKardex`/`valorKardex` en utils). Inventario: `textoSinPrecio` («sin contar N kg sin precio») en panel, Lotes (línea nueva) y Reportes; Reportes suma lotes al centavo como el panel.
- **RUC/cédula:** `common/identificacion.util.ts` y su copia del front: cédula módulo 10, RUC persona natural (cédula + establecimiento), sociedades solo forma (provincia, tercer dígito, establecimiento ≠ 000; el módulo 11 NO se exige porque el SRI emite RUC nuevos que no lo cumplen). Repetido → 409 «Este RUC ya es de X», junto al campo.
- **Unidad de precio:** `useUnidadPrecio` = cómo se VEN los precios (preferencia por usuario `columnas:cacao-unidad-precio`), `useUnidadEscritura` = unidad de un formulario. `SelectorUnidadPrecio` en Recepciones, Lotes y Embarques; la liquidación usa la de escritura.
- Estados: «En aprobación» (liquidación PENDING, `porAprobarKg`/`valorEnAprobacion`), «Excluida» (antes «No liquidar» como estado).
- Gerente: sigue viendo Administración y Permisos (decisión de Leidy de la ronda 5); no se cambió.

### Ronda 9 (2026-12-22)
- **Liquidación al centésimo:** `calcularLoteLiquidacion` guarda el peso pagable redondeado a 2 decimales y los descuentos = bruto − pagable (antes 4 decimales y descuentos sumados). Mismo cálculo en `SettlementForm.getLotBreakdown`. Liquidaciones viejas no se reescribieron; el detalle muestra descuentos = bruto − neto ya redondeados.
- `formatKg` muestra siempre 2 decimales fijos («884.50 kg»); pesadas del lote y neto de la recepción también.
- **Precio en la unidad pactada:** `unidadPactada`/`precioPactadoPartes` en `precioUnidad.tsx`: si el $/kg es redondo al centavo se pactó por kilo y se muestra «$4.40/kg ≈ $199.58/qq»; si lo redondo es el $/qq, al revés. Detalle y formulario de liquidación.
- **Fijaciones:** la fijación nace FIJADA en un paso; `GET /cacao/price-fixings/por-fijar` = lotes abiertos con precio provisional, sin liquidar, sin fijación vigente y de calidad sin precio fijo. El servidor rechaza fijar lotes liquidados/pagados/por aprobar. Vistas Por fijar / Fijadas / Borradas / Todas, selector $/qq–$/kg, un solo botón de ICE. El panel («por fijar») se calcula con la misma regla desde los lotes (ya no hay fijaciones OPEN nuevas). La fijación del LOTE-48 (pagado) quedó borrada con motivo.
- **Tablas:** `cc-tabla` usa `table-layout: auto` (los anchos son preferencia, no tope): ninguna columna queda bajo la de Acciones fija.
- **RUC:** aviso ámbar no bloqueante de dígito verificador (módulo 11) en sociedades/públicas; el repetido sale bajo el campo al escribir. Solo front.
- Desplegables nativos → `SelectorCacao` (modo `sinBusqueda`); «Anular recepción» apagado si está liquidada; Proveedores con title/aria-label; kárdex en celular a dos columnas.

### Ronda 10 (2026-12-22)
- **Guía repetida:** mismo proveedor + misma guía (sin mayúsculas ni espacios, recepción no anulada) → 409 salvo `confirmDuplicateGuide: true`; también al corregir o asignar proveedor. `GET /cacao/receptions/guia-repetida` avisa al escribir. No bloquea (una guía puede venir en dos pesadas).
- **Validación numérica:** `receptions/validacionRecepcion.ts` valida antes de enviar con el límite en el campo; DTO con mensajes en español. Humedad e impurezas hasta 100 % (antes 30/20 en pantalla); descuentos > 100 % rechazados; precio ≤ $30/kg; diferencial ±100000 $/T. `apiErrorMessage` muestra los mensajes en español del servidor.
- **Fijación:** `diferencia` = (fijado − liquidado con rebaja) × kg a pagar de sus liquidaciones vigentes; informativa. `/price-fixings/por-fijar/excluidos` da el motivo de los lotes que no se ofrecen (`SelectorCacao` prop `soloAlBuscar`). `por-fijar` trae `valorInventario` (valorSaldo) = misma base que el panel; la lista tiene columna «Valor» con total. Clave de tabla `fijaciones-3`.
- **Nombres:** «Peso neto» = bruto − tara de báscula; «Peso a pagar» = después de humedad, impurezas y calificación (antes «pagable»/«neto»). El PDF es la impresión del detalle.
- **Pagar** pide fecha (`DateInput`, hoy por defecto, no futura); se guarda como `createdAt` del pago al mediodía UTC (no hay columna aparte).
- **Tablas:** si las columnas no caben, la caja se limita al alto visible (84 px libres para los flotantes) para que la barra horizontal se vea, con sombra en Acciones. Páginas de cacao con 124 px abajo en el celular.
- Kárdex: kg con 2 decimales, unitario con 4; el total sale del costo exacto y la ayuda lo explica (kg × unitario visible puede diferir unos centavos).
- Pendiente ajeno: ColumnPickerMenu (columna que vuelve se va al final) se corrige en la rama de RRHH; no se tocó aquí.

### Ronda 11 (2026-12-22)
- **Umbrales en un solo lugar:** `common/limites.ts` (backend) y `pages/cacao/limites.ts` (front), deben coincidir: peso habitual ≤ 50,000 kg, precio ≥ $50/qq, tope duro 1,000,000 kg. Fuera de lo habitual → 409 `VALOR_INUSUAL` salvo `confirmUnusual: true` (nueva, corregir, poner precio; no compara calidades de precio fijo). Aviso en `receptions/valorInusual.tsx`.
- **Ir al primer error:** `pages/cacao/irAlPrimerError.ts` (`useIrAlPrimerError`) en los 9 formularios de cacao: al pulsar guardar apagado o Enter, centra y enfoca el primer campo inválido.
- Ayuda única de «Precio pactado» en `pages/cacao/textos.ts`.
- **Pagos:** fecha no anterior a la de la liquidación (`validarPagoNoAnterior` en `payment.dto.ts`, `payables/fechaMinimaPago.ts`). «Pagar» solo para ADMIN en la pantalla (el servidor ya lo exigía); el gerente solicita/autoriza.
- **Embarque:** al cambiar la unidad convierte el precio (guarda el $/kg exacto, el total no cambia) y también las cantidades de los lotes, con aviso.
- **Tablas:** sombra visible `data-hay-mas` mientras hay columnas a la derecha; cabeceras con ancho mínimo 92 px y el ⓘ pegado a la última palabra. Fijaciones `fijaciones-4` («Frente a lo liquidado» oculta por defecto); el total por fijar solo en «Por fijar» y «Todas».
