# Oficina de agentes · Desarrollo

Página local que muestra a los agentes de Claude Code de este PC como personitas sentadas en las áreas del sistema (Ventas, Operaciones, Custodias…). Es la versión de desarrollo de la pestaña «Oficina» de Sistemas → Agentes en la app, con el mismo dibujo (`frontend/src/components/sistemas/oficina/dibujo/`).

- **Nada sale del equipo:** el servidor escucha solo en `127.0.0.1:4821` y guarda su estado en `datos/` (ignorado por git).
- **Sin dependencias:** solo Node (22 o superior).
- **No ve** las rutinas en la nube (Mejora continua) ni las sesiones de claude.ai/code: esas se ven en la app.

## Cómo se usa

```powershell
node monitor-agentes/server.mjs
```
Abrir http://127.0.0.1:4821. Si dice que el puerto está ocupado, el monitor ya está abierto: no hay que cerrarlo.

Para ver la oficina llena sin sesiones reales: `node monitor-agentes/simular-ejemplo.mjs` (agentes con prefijo EJEMPLO). Para quitarlos: `node monitor-agentes/simular-ejemplo.mjs --borrar`.

## Conectar Claude Code

Claude Code avisa cada evento (pregunta, herramienta, subagente, permiso, fin) por un hook HTTP. Copiar el bloque `hooks` de `hooks-ejemplo.json` en los ajustes de usuario `%USERPROFILE%\.claude\settings.json` (no en los del repo, que es público). Vale para todos los worktrees.

- El servidor responde siempre `200` vacío y rápido: no cambia lo que hace Claude.
- Si el monitor está cerrado, Claude sigue funcionando; puede mostrar un aviso de hook fallido.

## Cómo decide cada cosa

| Qué | Cómo |
|---|---|
| Equipo fijo | Las 8 bases (`~/.claude/agents/gemeseg-*.md`: Operaciones, Cacao, Contabilidad, Marketing, Contratación Pública, RRHH, Ventas y el Verificador en Sistemas) están siempre en su sala. Dormidas hasta que el líder llama a una; al terminar vuelven a dormir con su último informe en la ficha. |
| Ayudantes de una base | Se sientan junto a su base («Ayudante de Base Cacao»): el monitor sabe quién los lanzó porque el aviso de la herramienta Agent trae el `agent_id` de quien la usa. |
| Personita | Una por sesión de Claude Code y una por subagente (`agent_id`). El nombre del subagente es la descripción con que lo lanzó el líder. |
| Estado | Pregunta o herramienta → trabajando; pedido de permiso o de respuesta → te espera; fin de turno → libre; error de la API → falló. |
| Área | La carpeta de los archivos que lee o edita (`backend/src/modules/<módulo>`, `frontend/src/pages/<módulo>`, `.agents/modules/<módulo>.md`). Sin archivos: el área de su líder o «Coordinación». |
| Retiro | Un subagente terminado, o sin noticias, se va a los 30 min (o con «Quitar terminados»); una sesión cerrada se va al instante; una sin eventos en 12 h, también. |

## Equipo de agentes base (configuración del usuario, 2026-12-15)

Fuera del repo, en los ajustes de usuario de Claude Code (no se suben):
- **Agentes base** `~/.claude/agents/gemeseg-*.md`: `memory: local` (libreta propia en `MejoraGemeseg/.claude/agent-memory-local/<agente>/MEMORY.md`; se cargan sus primeras 200 líneas al empezar) y la regla de repartir lo pesado a ayudantes `Explore` con `model: haiku`. Respaldo previo en `~/.claude/agents-respaldo-2026-12-15/`.
- **Profundidad** `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH=2` en `~/.claude/settings.json` → `env`: líder → base → ayudantes; los ayudantes no crean más.
- **Tope** `~/.claude/hooks/tope-ayudantes.mjs` (hooks `PreToolUse`/`PostToolUse`/`PostToolUseFailure` con matcher `Agent|Task` y `SubagentStop`): máximo 3 ayudantes a la vez por base (`TOPE_AYUDANTES`) y una base no llama a otra base. Bloquea con exit 2; si falla, deja pasar. Bitácora en `~/.claude/hooks/tope-ayudantes.log`; con `TOPE_AYUDANTES_CRUDO=1` guarda los campos de cada aviso. Respaldo de los ajustes en `~/.claude/settings.json.antes-tope-2026-12-15`.

La lógica está en `lib/estado.mjs` (pruebas: `npm test`). Cuando un agente cambia de área, su personita camina por el pasillo hasta la sala nueva (`dibujo/caminata.js`; con «reducir movimiento» salta directo). Las personitas y salas se dibujan con el archivo compartido de la app, que el servidor sirve en `/dibujo/`; `public/oficina.js` solo arma las salas.
