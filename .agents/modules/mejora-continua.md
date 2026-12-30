# Mejora continua (agente de agentes) — Sistemas

Pantalla: Sistemas → Mejora continua (`/sistemas/mejora-continua`, sección `SISTEMAS`).

## Qué es
Ciclo semanal para acercar la plataforma a «un Grok que aprende» sin reentrenar modelos:
- **Lunes 9:00 (Guayaquil):** una rutina de Claude lee los .md del repo, la memoria de decisiones y datos AGREGADOS de uso real, y deja de 3 a 5 propuestas (al menos 2 de «automatizar lo actual» y al menos 1 «idea nueva»).
- **Leidy decide** en la pantalla (o desde una sesión de Claude): Aprobar plan · Pedir cambios (el agente reescribe el plan) · Rechazar (motivo obligatorio) · Más tarde.
- **Plan aprobado:** con la rutina de ejecución conectada, el botón es **«Aprobar y ejecutar»** y Claude trabaja solo en la nube hasta fusionar si pasan las compuertas (ver «Ejecución automática»). Sin esa rutina (o con una decisión hecha desde una sesión de Claude), queda en «Plan aprobado» y se usa «Copiar brief para Claude» en una sesión nueva, con rama propia y sin commit/push hasta que ella pruebe y diga «ok».
- **Viernes 17:00:** otra rutina cierra la semana: mejorado / faltó / rechazado (con motivos) / aprendido / horas ahorradas estimadas / foco del lunes.
- «Human in the loop»: nada pasa de propuesta a trabajo sin que ella apruebe el plan. **Desde 2026-12-07 pulsar «Aprobar y ejecutar» también autoriza el merge y el deploy de ESA propuesta** si pasan todas las compuertas (decisión explícita de Leidy, que sustituye para este camino su regla de «push/PR/merge nunca sin autorización»); correo real y borrados de datos siguen prohibidos para la rutina. Lo rechazado (con motivo) no se repite sin contexto nuevo y lo aprobado orienta lo siguiente.

## Dónde vive cada cosa
- **El «cerebro»** está fuera de la app, en rutinas de Claude en la nube (orquestador Opus, subagentes Sonnet, repo clonado, sin conectores). Su prompt es corto y apunta a `.agents/mejora-continua/prompt-lunes.md` y `prompt-viernes.md` (rama `main`): mejorar esos archivos cambia el comportamiento sin tocar las rutinas. Se administran en claude.ai/code/routines (crons en UTC: lunes `0 14 * * 1`, viernes `0 22 * * 5`). La app solo guarda el libro, avisa y muestra.
- **Backend** (`backend/src/modules/agents/mejora-continua/`): `mejora-continua.service.ts` (libro, reglas, avisos), `.controller.ts` (dos controladores), `.util.ts` (semana ISO de Ecuador, validación de propuestas, brief), `.schema.ts` (DDL).
- **Tablas** `AgentPropuesta` (libro) y `AgentMejoraInforme` (notas del lunes y cierre del viernes), creadas al arrancar, SIN modelo en `schema.prisma` (SQL parametrizado). Cada corrida queda en `AgentRun` (agente «Agente de Mejora Continua», acciones `PROPONER_MEJORAS` y `CIERRE_SEMANAL`).
- **Frontend:** `pages/sistemas/MejoraContinuaPage.tsx`, `services/mejora-continua.service.ts`, tarjeta en `SistemasDashboardPage.tsx`, entrada en el menú de Sistemas.

## Seguridad: tres llaves, tres papeles
| Quién | Cómo entra | Qué puede |
|---|---|---|
| Persona de Sistemas | Sesión normal, sección `SISTEMAS` (`view` ver, `write` decidir) | Ver, aprobar, pedir cambios, rechazar, marcar en curso/hecha, copiar brief |
| Rutinas lunes y viernes, rutina ejecutora y acciones de GitHub | Cabecera `x-mejora-key` = `MEJORA_CONTINUA_KEY` | Leer memoria, guardar propuestas y cierre, reescribir un plan, **reportar** sobre una propuesta que ya está en ejecución automática. **No puede aprobar ni rechazar** |
| Sesión interactiva de Claude | Cabecera `x-mejora-decision-key` = `MEJORA_CONTINUA_DECISION_KEY` | Decidir una propuesta y leer su brief. **Esta clave no se le da a ninguna rutina**, para que el «human in the loop» no se salte |

- Sin la variable el endpoint responde 404 (mismo patrón que `CRON_SECRET`); clave equivocada, 401 (`timingSafeEqual`).
- Las claves viven solo en Secret Manager (listadas en `--set-secrets` de `cloudbuild.yaml`) y en un archivo local fuera del repo; nunca en el repo. Rotar: nueva versión del secreto, redeploy y actualizar el prompt de las rutinas / el archivo local.
- Las propuestas pertenecen a la empresa `MEJORA_CONTINUA_COMPANY_ID`; sin la variable el servidor deduce la empresa (la única con equipo de Sistemas con «Escribir» explícito; si hay varias, definirla en `cloudbuild.yaml`). Otra empresa nunca las ve; el super admin ve todo. **Sin empresa** solo las ve el super admin y no hay aviso en la campana (las notificaciones exigen empresa).

## API
- Pantalla (JWT): `GET /api/admin/mejora-continua` (incluye `ejecucionAutomatica`: si la rutina está conectada), `GET .../tarjeta`, `POST .../:id/decision` `{accion: APROBAR|PEDIR_CAMBIOS|RECHAZAR|MAS_TARDE, motivo?, comentario?}` (APROBAR desde aquí dispara la rutina si está conectada), `POST .../:id/progreso` `{estado: EN_CURSO|HECHA|NECESITA_AYUDA, horasAhorradasMes?}`, `GET .../:id/brief`.
- Rutinas (`x-mejora-key`): `GET /api/mejora-continua/memoria`, `POST .../propuestas` (`?dryRun=true` valida sin guardar), `POST .../cierre` (idem), `POST .../propuestas/:id/revision`, `POST .../propuestas/:id/reporte` `{evento: PR_ABIERTO|LISTA_PARA_FUSIONAR|FUSIONADA|VERIFICADA|FALLO, prUrl?, motivo?, riesgoAlto?, motivosRiesgo?}` (solo si la propuesta está en `EN_CURSO_AUTO`; si no, 403).
- Sesión de Claude (`x-mejora-decision-key`): `POST .../propuestas/:id/decision`, `GET .../propuestas/:id/brief`.

## Reglas del libro
- Estados: PENDIENTE · PLAN_APROBADO · CAMBIOS_PEDIDOS · RECHAZADA · MAS_TARDE · EN_CURSO · HECHA · **EN_CURSO_AUTO** (Claude trabajando solo) · **NECESITA_AYUDA** (se detuvo; se puede reintentar, rechazar, copiar el brief o marcar hecha a mano). El historial (quién, cuándo, motivo) va en la columna `historial`; los datos de la ejecución (sesión, PR, riesgo, fallo, intentos) en `ejecucion` (JSONB).
- Presupuesto: máximo 2 propuestas aprobadas o en curso a la vez (`LIMITE_APROBADAS_A_LA_VEZ`; ocupan lugar PLAN_APROBADO, EN_CURSO y EN_CURSO_AUTO; una propuesta en NECESITA_AYUDA libera su lugar y reintentarla pide un cupo libre); aprobar una tercera da mensaje claro. La memoria informa los cupos libres.
- Rechazar exige motivo; pedir cambios exige comentario; sin **evidencia** (archivo y sección, o dato de uso) y sin plan no se acepta una propuesta.
- Mismo título en la misma semana no se duplica (reintentos de la rutina).
- Datos de uso solo agregados (corridas de agentes, tickets de soporte por tipo/estado y títulos de «mejora» sin resolver, acciones por módulo de la Bitácora); nunca nombres ni contenido de personas.
- Avisos: campana al equipo de Sistemas de la empresa (personas con «Escribir» explícito; sin duplicar el título en 24 h) y correo SOLO a las direcciones de `MEJORA_CONTINUA_CORREO` (separadas por coma; la cuenta de Sistemas está en `cloudbuild.yaml`). Sin la variable no sale correo (correos reales solo a cuentas que Leidy designe).

## Ejecución automática: «Aprobar y ejecutar» (2026-12-07)

Decisión de Leidy: que aprobar baste para que Claude implemente, pruebe y fusione solo si todo pasa, **sin excepciones por tipo de cambio** (a cambio se le avisa de lo riesgoso). Aprobar equivale a desplegar: el merge a `main` dispara Cloud Build.

**Flujo:** Aprobar → el servidor gana un `UPDATE ... WHERE estado = <anterior>` (dos clics o dos pestañas no disparan dos veces, porque el disparador de rutinas no tiene clave de idempotencia) → `POST https://api.anthropic.com/v1/claude_code/routines/{id}/fire` con el brief (`armarBriefAutomatico`, solo lo propio de la propuesta; las reglas generales están en `.agents/mejora-continua/prompt-implementar.md`) → la rutina, en una sesión en la nube con el repo clonado, trabaja en la rama `claude/mejora-<id>-<título>`, escribe pruebas, compila, se autorrevisa y abre el PR `[Mejora #<id>] <título>` → GitHub corre `compuertas.yml` → al terminar, `fusionar.yml` decide.

**Dos revisiones obligatorias (Leidy, 2026-12-30):**
- **Antes de fusionar, con una copia de los datos de producción** (check `REVISION-DATOS` de Cloud Build, `cloudbuild-revision.yaml` y `scripts/revision-produccion/`, ver su `LEEME.md`): el servidor de `main` y el de la rama arrancan cada uno contra su copia y se comparan datos, rutas y pantallas. Corre en Cloud Build y no en GitHub Actions porque los registros de este repo son públicos. Si no pasa o no llega a correr, no se fusiona.
- **Después de publicar, en producción:** `fusionar.yml` espera el despliegue (check `ACTIVATOR-MEJORA`), comprueba que la app responda (`revisar-produccion.mjs`) y reporta `VERIFICADA`. Con ese aviso el servidor compara la foto de cantidades que guardó al dar permiso (`AgentMejoraFoto`: tablas, columnas y número de filas, nunca contenido) con la de ahora. Si falta una tabla o columna, una tabla quedó vacía o perdió más de 20 filas y más del 10 %, la propuesta pasa a «Necesita tu ayuda» con aviso urgente. Pérdidas menores no se detectan aquí (la gente también borra cosas mientras se publica). `FUSIONADA` ya no es `HECHA`: solo `VERIFICADA` lo es. **No hay vuelta atrás automática**, y una propuesta ya fusionada no se puede reintentar. Mientras haya una propuesta en marcha, la pantalla se actualiza sola cada 15 s.

**Quién fusiona y por qué es seguro:** la fusión NO la hace la sesión de Claude sino `.github/workflows/fusionar.yml`, un `workflow_run` (usa el archivo de `main`, no el del PR). Fusiona solo si: (1) las compuertas pasaron; (2) la rama es `claude/mejora-<id>`, del mismo repositorio y del dueño; (3) **la app responde 200 a `LISTA_PARA_FUSIONAR`**, es decir, una persona aprobó esa propuesta con el botón (una rama sin aprobación detrás recibe 403 y no se fusiona; sin el secreto del repo tampoco); (4) el PR no toca las reglas que lo aprueban (`.github/`, `scripts/revision-produccion/`, `cloudbuild-revision.yaml`) y pasó `REVISION-DATOS`; (5) nadie empujó cambios después de las pruebas (`--match-head-commit`). Si falla algo, avisa `FALLO` y la propuesta pasa a «Necesita tu ayuda» con notificación en la app.

**Compuertas** (`compuertas.yml`, sin secretos, en todo PR a main): build y pruebas del backend, build y pruebas del frontend, pruebas de la extensión de Bitácora y del detector de riesgo, gitleaks (el repo es público) y «dependencias: no empeorar» (compara altas+críticas con `main`; hoy el backend ya trae 3 críticas y 27 altas heredadas, por eso no exige cero). **No hay compuerta de lint** (el lint del backend ya fallaba antes por formato) ni revisión de código por IA en GitHub (necesitaría una API key de pago): esa revisión la hace la propia sesión (skills `code-review` y `security-review`).

**Aviso de riesgo alto** (`.github/scripts/riesgo-alto.mjs`): etiqueta y línea en la notificación si el PR toca esquema o tablas de arranque, `cloudbuild`/Dockerfile/`firebase.json`, permisos o guards, auth, correo o WhatsApp, o agrega borrados/`ADD COLUMN`/envío de correos. **No bloquea** (cero excepciones), solo avisa; la notificación llega antes del merge.

**Puesta en marcha (lo que falta y es de Leidy, no está hecho):**
1. Crear la rutina en claude.ai/code/routines con el contenido de `prompt-implementar.md`, repo `ljbarzola/MejoraGemeseg`, disparador por API, variable `MEJORA_CONTINUA_KEY`, y generar su token (se muestra una vez).
2. Crear en Secret Manager `MEJORA_CONTINUA_RUTINA_TOKEN` (el token) y definir `MEJORA_CONTINUA_RUTINA_ID` (el `trig_...`); **solo después** añadirlos a `cloudbuild.yaml` (`--set-secrets` / `--set-env-vars`): un secreto que no existe rompe todo el deploy del backend. Sin ambas variables la app se comporta como antes («Aprobar plan» + «Copiar brief»).
3. En GitHub, secreto del repo `MEJORA_CONTINUA_KEY` (el mismo valor que ya usan las rutinas) y, si hace falta, variable `MEJORA_CONTINUA_URL`. Sin el secreto, `fusionar.yml` nunca fusiona (falla cerrado).
4. Los workflows `workflow_run` y `pull_request_target` solo funcionan una vez que están en `main`: el primer PR que los trae hay que fusionarlo a mano, y la primera prueba real debe ser una propuesta trivial «EJEMPLO».
5. Revisión con copia de datos (`REVISION-DATOS`): usuario de base de solo lectura, secreto `DATABASE_URL_LECTURA`, cuenta de servicio `cloudbuild-revision` y disparador con el YAML pegado EN LÍNEA (nunca leído de la rama). Pasos exactos en `scripts/revision-produccion/LEEME.md`. Mientras no exista, `fusionar.yml` no fusiona nada (falla cerrado a los 50 min). Probada solo en la PC, no en Cloud Build.
6. Quitar de las reglas de rama de `main` cualquier exigencia de revisión humana, o el merge automático fallará (la fusión reporta `FALLO`).

**Límites conocidos:** el disparador de rutinas es experimental (preview), 30 disparos/hora por rutina y 100 por cuenta, y gasta la suscripción de la cuenta que creó la rutina; la rutina y los commits salen con el usuario de GitHub de esa cuenta; la sesión no ve la pantalla con datos reales (eso lo comprueba después `REVISION-DATOS`, que detecta pantallas rotas pero no si el cambio quedó como Leidy lo quería); si la sesión muere sin avisar, la propuesta queda en «Claude trabajando» y a las 6 h la pantalla avisa y ofrece «Marcar como atascada»; si el servidor nuevo no arranca, el aviso a la app tampoco sale (queda el fallo en GitHub Actions y Cloud Build); las pruebas del backend y la compuerta no se corrieron todavía en CI (el backend ya tenía un error de tipos en `bitacora-registro.util.spec.ts` que puede hacerla fallar de entrada).

## Modelos
Decisión de Leidy (2026-12-30): **el orquestador es Opus y los subagentes son Sonnet, siempre los más recientes**, en las tres rutinas (lunes, viernes y ejecutora). Los subagentes usan el alias `sonnet`, que se actualiza solo. El modelo del orquestador se fija en la configuración de cada rutina con su versión exacta: al salir un Opus nuevo hay que cambiarlo ahí. Cada corrida informa `modelosUsados`.

## Carpeta de Drive como fuente de ideas (2026-12-30)
La rutina del lunes saca al menos una propuesta de la carpeta de Drive y al menos una idea propia. **Se gasta poco porque cada documento se lee una vez:** la rutina guarda un resumen corto (máx. 1.600 caracteres) en `AgentDriveResumen` y solo vuelve a él si cambió su fecha en Drive; entonces recibe solo las líneas nuevas y el resumen anterior (`huellas`; `?completo=1` da el documento entero). Los enlaces a apps, webs y reels se conservan (Markdown, no texto simple) y pasan al resumen como «Referencias»: son fuente de ideas (Leidy, 2026-12-30).
- **Quién lee:** el servidor (`mejora-continua.drive.ts`) con la cuenta de servicio y permiso de SOLO LECTURA; la rutina nunca toca Drive ni recibe credenciales. Solo abre documentos de la carpeta de `MEJORA_CONTINUA_DRIVE_CARPETA` (id o enlace) y sus subcarpetas.
- **Qué lee:** documentos de Google y .docx. No lee presentaciones, hojas de cálculo, PDF ni imágenes, ni las carpetas que empiezan por «HISTÓRICO», «POR PREGUNTAR» o «PRESENTACIONES» (Leidy, 2026-12-30). Las presentaciones van en su carpeta de informes mensuales, no aquí.
- **Topes:** la primera corrida lee hasta 40 documentos (toda la carpeta de una vez); las siguientes, hasta 12 nuevos o cambiados. Los documentos de más de 24.000 caracteres se piden por partes (`?parte=2`), sin perder texto.
- **API (`x-mejora-key`):** `GET /api/mejora-continua/drive` (resúmenes y `porLeer`), `GET .../drive/{id}/texto`, `POST .../drive/resumenes` `{resumenes:[{id, modificado, resumen}]}`.
- **Configuración (2026-12-30):** `MEJORA_CONTINUA_DRIVE_CARPETA` en `cloudbuild.yaml` apunta a «MÓDULOS», la subcarpeta de MEJORA GEMESEG que Leidy compartió como «Lector» con la cuenta de servicio de `GOOGLE_SERVICE_ACCOUNT_JSON`. Lo que quede fuera de MÓDULOS no se lee. Si la carpeta deja de estar compartida, responde `disponible: false` y el lunes sigue sin Drive.
- **Privacidad:** el repo es público; lo que sale de Drive va en la evidencia (solo visible en la app), nunca en el título, el plan, el código ni el PR.
- **Probar en local sin Drive:** `MEJORA_CONTINUA_DRIVE_SIMULADO=<archivo.json>` (se ignora en producción).

## Memoria y lectura
- **Los .md se leen solo por sus cambios** (Leidy, 2026-12-30): las líneas nuevas desde la última corrida (`git diff -U0`), nunca el archivo completo, y sin relectura mensual. Medido el 2026-12-30 en una semana: 54.000 letras en vez de 775.000. A cambio, un pendiente viejo que nadie toque no vuelve a aparecer solo.
- **Memoria de decisiones** (aprobado, rechazado y por qué): en la BASE DE DATOS (`AgentPropuesta`), privada, tras sesión o claves; NO en GitHub. Las rutinas la leen por `GET /api/mejora-continua/memoria`.
- **Lo que el agente LEE** (los .md) sale del repo público de GitHub, rama `main`: lo no subido no se ve, los .md no están en la imagen de Cloud Run (el Dockerfile no los copia) y todo lo escrito en ellos es público. Si el repo pasa a privado, la rutina necesita un token de solo lectura.
- **Verificación obligatoria:** una corrida sin verificar contra los archivos reales no envía nada (el verificador cazó afirmaciones falsas, citas inventadas y pasos sobre pantallas inexistentes).

## Pendiente / decisiones abiertas
- «Abrir sesión en Claude» desde la pantalla es «Copiar brief» + pegar en una sesión nueva; desde una sesión se puede pedir «abre la sesión para la propuesta N» (lee el brief con la clave de decisiones).
- Fase 2: el mismo ciclo dentro de la app con Gemini y Cloud Scheduler propio, como función vendible a otras empresas (línea blanca); qué «lee» el agente de un cliente está sin definir.
- Pruebas unitarias: solo las de la ejecución automática (`mejora-continua.ejecucion.spec.ts`, escritas el 2026-12-07 y **todavía sin correr**) y las reglas puras (`mejora-continua.util.spec.ts`); el resto del servicio no tiene.
- «Lista para quitar» mensual: descartada como relectura completa (Leidy, 2026-12-30: la rutina lee solo cambios); el vigilante de .md desactualizados ya va en el prompt (`mdDesactualizados`).
