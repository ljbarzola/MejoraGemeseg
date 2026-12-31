# Central → Probar cámara: documento técnico

Estado al 2026-12-30: **banco de pruebas local**. Sirve para medir si un modelo puede decir qué pasa en las fotos de una alarma. No está en producción, no guarda fotos, no crea eventos en la Central y no se conecta con cámaras de clientes. El módulo general está en [`central.md`](central.md).

## Cómo funciona

1. **Entrada:** la cámara de la computadora, un video subido (se trata igual que la cámara) o una imagen subida.
2. **Movimiento:** se comparan cuadros en el navegador, sin IA (`frontend/src/utils/movimiento.ts`). En escenas oscuras se cuentan cambios más chicos. Si un video termina sin que se note nada, la pantalla lo dice.
3. **Detector:** MediaPipe (EfficientDet-Lite0) marca personas y objetos en el navegador, sin IA en la nube.
4. **Alarma:** al haber movimiento se toman 4 fotos separadas 0,7 s (una imagen subida da 1 foto) y la pantalla se detiene.
5. **Análisis, a pedido:** el botón manda las fotos al servidor, que pregunta a un modelo. Devuelve qué se ve, un nivel (normal, revisar, alarma), la respuesta a una pregunta extra opcional, el tiempo y el costo.

La pestaña del navegador tiene que estar **a la vista**: al esconderla, el navegador frena los temporizadores y la vigilancia deja de capturar (comprobado; la pantalla lo avisa). Una central real no puede depender de una pestaña abierta.

Los archivos subidos no salen del navegador; al servidor solo llegan las fotos de la alarma. Solo con la pestaña **Gemini** esas fotos van a Google (la pantalla lo avisa).

## Piezas

| Parte | Archivo |
|---|---|
| Pantalla (`/central/probar-camara`, solo con `import.meta.env.DEV`) | `frontend/src/pages/central/ProbarCamaraPage.tsx` |
| Cámara, video, imagen, movimiento y detector | `frontend/src/components/central/useCamaraPrueba.ts` |
| Llamadas | `frontend/src/services/central-prueba.service.ts` |
| API `central/prueba-camara/{estado,recursos,analizar}` (404 en producción) | `backend/src/modules/central/central-prueba-camara.*` |
| Archivos del detector (no van al repo) | `frontend/scripts/preparar-detector.mjs` |
| Historial local de pruebas | `backend/src/modules/central/central-prueba-historial.util.ts` |
| Energía de la tarjeta durante una consulta local | `backend/src/modules/central/central-prueba-energia.util.ts` |

## Modelos

| Opción en pantalla | Modelo | Dónde corre | Costo |
|---|---|---|---|
| En esta laptop → Rápido | `qwen3-vl:2b` (Ollama) | La computadora | Sin costo por consulta |
| En esta laptop → Piensa un poco | El mismo, con un borrador corto antes | La computadora | Sin costo por consulta |
| Gemini → Económico | `gemini-3.5-flash-lite` (Vertex AI) | Google | Por uso |
| Gemini → Fuerte | `gemini-3.8-flash` (Vertex AI) | Google | Por uso, unas 5 veces más |

Cada consulta a Gemini se anota en `IaLlamada`. Hay un tope de 100 al día (en memoria, se reinicia con el servidor).

### Particularidades del modelo local

- **Ignora `think: false`.** Para que no gaste todo el espacio pensando se le entrega el borrador ya cerrado: vacío en «Rápido»; en «Piensa un poco», lo que escribió en una primera llamada cortada en 400 tokens.
- **Describe regular, pero contesta bien un sí o no.** La foto de alguien trepando una reja la describía como «normal» y, preguntado, decía «sí». Por eso, después de describir, se le hacen seis preguntas (trepar, fuego o humo, forzar puerta, persona caída, pelea, choque) y un «sí» marca alarma, diciendo cuál. Van una por una: juntas en una sola consulta vio un choque donde había un camión estacionado.
- **Contexto 6144:** cada foto pesa de 1.050 a 1.250 tokens aunque se achique, y 4 fotos pasan de 4.700.
- **Ajuste de Ollama:** solo `OLLAMA_FLASH_ATTENTION=1` (variable de usuario y reiniciar Ollama). Afecta a todos los modelos de Ollama de esa computadora. Con él, mirar una foto nueva pasó de 7–9 s a 1,3–2,2 s. **No usar `OLLAMA_KV_CACHE_TYPE=q8_0`:** con esa memoria comprimida cada foto nueva tardaba unos 30 s.

### Consumo del modelo local (2026-12-31)

Solo cifras medidas, nunca simuladas ni proyectadas (pedido de Leidy). Cada respuesta local devuelve `consumo`, sumando todas sus llamadas: tokens de entrada (y cuántos se reutilizaron sin volver a procesar), de salida, tokens por segundo, vatios medios y Wh.

- **Tokens:** los cuenta Ollama (`prompt_eval_count`, `prompt_eval_cached_count`, `eval_count`). Cada modelo corta los tokens a su manera: no comparar uno a uno con Gemini.
- **Energía:** `nvidia-smi` leído cada 250 ms mientras dura la consulta. Es **solo la tarjeta gráfica**, no toda la laptop. Sin `nvidia-smi` queda vacía.
- **Memoria de la tarjeta:** casi no cambia entre preguntas porque el modelo la reserva al cargarse y la suelta a los 5 minutos (`keep_alive`). Medido el 2026-12-31: 90 MB sin el modelo, 2.981 MB cargado, 3.128 MB ya usado con fotos; Ollama informa 71% del modelo en la tarjeta.

Ejemplo (una foto de una persona en una reja, modo rápido, modelo cargado): 7 llamadas, 7.619 tokens de entrada (6.257 reutilizados), 105 de salida, 6,9 s, 0,043 Wh (22 W de media). La misma foto en Gemini económico: 1.254 y 38 tokens, 2,3 s, US$ 0,00047; esa vez dijo «normal», y en cuatro pruebas anteriores había dicho «alarma».

### Historial de pruebas

Cada consulta se anota en `backend/historial-prueba-camara/` (o en la carpeta de `PRUEBA_CAMARA_HISTORIAL`; no va al repo): `historial.jsonl` y una página `historial.html` con el resumen por versión y modo. Guarda texto, nunca las fotos. Si junto a ellos hay `esperado.json` (nivel esperado por nombre de archivo) cuenta los aciertos, y si hay `hitos.txt` lista los cambios hechos.

## Ponerlo en marcha en otra computadora

1. `npm install` en `backend/` y `frontend/`, base local (`docker compose up -d db redis`, ver `CLAUDE.md`).
2. `node scripts/preparar-detector.mjs` dentro de `frontend/`.
3. Instalar Ollama, `ollama pull qwen3-vl:2b` (1,9 GB) y el ajuste de arriba.
4. Para Gemini: `GOOGLE_VERTEX_PROJECT` y credenciales de Google en el backend. Sin ellas solo funciona el modelo local.
5. Activar la sección Central para la empresa (`node scripts/central-ejemplo.mjs --activar` en `backend/`, solo base local).
6. `npm run start:dev` en `backend/` y `npm run dev` en `frontend/`.

## Recursos con los que se trabajó

| Recurso | Detalle |
|---|---|
| Computadora | Laptop con Ryzen 7 5800H, 14 GB de RAM utilizable y NVIDIA RTX 3050 Ti de 4 GB, Windows 11 |
| Modelo local | Ollama 0.40.25 con `qwen3-vl:2b` |
| Detector | MediaPipe Tasks Vision (unos 21 MB, gratis) |
| Nube | Vertex AI, con el proyecto de Google que ya usa la app |
| Programas | React + Vite, NestJS, PostgreSQL local |

## Mediciones

Con la computadora de la tabla anterior y el modelo ya cargado. La primera consulta suma unos 10 s de carga.

| Caso | Tiempo | Costo |
|---|---|---|
| Local rápido, 1 foto | 4 a 6 s | 0 |
| Local rápido, 4 fotos | 13 a 17 s | 0 |
| Local «Piensa un poco», 1 foto | 10 a 15 s | 0 |
| Local «Piensa un poco», 4 fotos | 23 a 40 s | 0 |
| Gemini económico, 1 foto | unos 2 s | US$ 0,0005 |
| Gemini económico, 4 fotos | 2 a 3 s | US$ 0,0014 |
| Gemini fuerte, 1 foto | unos 4 s | US$ 0,0022 (precio desde 2027) |

De los tiempos locales, unos 3 s por foto (más con 4) son las seis preguntas de alarma.

## Resultados con material de prueba

Doce archivos libres de Wikimedia Commons (8 fotos y 4 videos), subidos por la pantalla. «Acierto» es que el nivel coincida con el que anotó quien probó; con material dudoso ese criterio es discutible.

| Modo | Fotos (8) | Videos (4) | Total |
|---|---|---|---|
| Local rápido | 8 | 1 | 9 de 12 |
| Local «Piensa un poco» | 8 | 1 | 9 de 12 |
| Gemini económico | 8 | 2 | 10 de 12 |

- Antes de los cambios del día, el modelo local acertaba 6 de 8 fotos (no veía a la persona trepando ni daba alarma por el humo).
- **Las seis preguntas se ajustaron mirando estas mismas 8 fotos**, así que ese 8 de 8 es optimista. La prueba de verdad es con material que no se haya usado.
- Videos que fallan en local: una persona junto a un vehículo de noche (dice «normal», se esperaba «revisar»), un auto que derriba un buzón (dice «normal», se esperaba «alarma») y una práctica de combate (unas veces «normal», otras «alarma por pelea»). Gemini acierta el choque.
- El mismo video puede dar resultados distintos entre una vez y otra, porque las 4 fotos se toman en instantes diferentes.
- Gemini fuerte se probó una sola vez (la reja) y dijo «revisar».

## Limitaciones conocidas

- Mide con fotos sueltas: no entiende el video como secuencia, y el modelo local es flojo con lo que pasa en el tiempo (un choque, un movimiento).
- Las 4 fotos se toman al primer movimiento; si lo importante pasa después, no queda en ellas.
- Con la cámara tapada o muy a oscuras el modelo local puede responder «normal». Conviene detectarlo sin IA (no está hecho).
- Vigila solo con la pestaña a la vista.
- El detector reconoce personas y objetos, no acciones, y a veces se equivoca (un mapache como «gato»).
- El acierto con cámaras reales no está medido: no se ha probado con cámaras de clientes ni de la oficina. La cámara de la computadora solo se probó con una señal simulada.
- El tope diario de Gemini y el consumo medido son de una sola computadora.

## Qué haría falta para trabajar mejor

Revisión **por encima** de precios del 2026-12-30, para orientar. **No es una decisión ni una cotización**: no incluye impuestos, envío, instalación ni soporte, y los precios cambian.

| Opción | Para qué serviría | Precio aproximado (US$) |
|---|---|---|
| Seguir con Gemini por uso | No exige equipo | Unos 9 al mes con 200 alarmas diarias (económico); unos 42 con el fuerte |
| Tarjeta de 16 GB | Modelos locales medianos (unos 8B) | 700 a 1.100 |
| Tarjeta de 24 GB (usada) | Modelos locales grandes (unos 30B), justo | 1.500 a 2.000 |
| PC completo con tarjeta de 16 GB | Equipo fijo para una central | 1.400 a 1.900 (estimado) |
| Caja pequeña NVIDIA Jetson Orin Nano Super (8 GB) | Equipo en el local, modelos pequeños | Unos 400 |
| Tarjeta en la nube (Cloud Run con L4) siempre encendida | Modelo propio sin comprar equipo | 750 a 1.050 al mes |

Referencias: [precios de Vertex AI](https://cloud.google.com/vertex-ai/generative-ai/pricing), [tamaños de qwen3-vl](https://ollama.com/library/qwen3-vl/tags), [Cloud Run](https://cloud.google.com/run/pricing), [Jetson](https://developer.nvidia.com/embedded/faq). Los precios de tarjetas salen de tiendas y prensa, varias sin existencias; son los menos firmes.

## Pendiente

- Probar con la cámara real y con acciones actuadas (forzar una puerta, caída, pelea), con permiso de quien aparezca.
- Comparar local contra Gemini con unas 200 fotos reales.
- Probar otro modelo local que no «piense».
- Decidir cómo llegarían las fotos desde las cámaras reales (no existe todavía).
