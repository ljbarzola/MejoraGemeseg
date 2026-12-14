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
| Personita | Una por sesión de Claude Code y una por subagente (`agent_id`). El nombre del subagente es la descripción con que lo lanzó el líder. |
| Estado | Pregunta o herramienta → trabajando; pedido de permiso o de respuesta → te espera; fin de turno → libre; error de la API → falló. |
| Área | La carpeta de los archivos que lee o edita (`backend/src/modules/<módulo>`, `frontend/src/pages/<módulo>`, `.agents/modules/<módulo>.md`). Sin archivos: el área de su líder o «Coordinación». |
| Retiro | Un subagente terminado se va a los 30 min (o con «Quitar terminados»); una sesión cerrada se va al instante; una sin eventos en 12 h, también. |

La lógica está en `lib/estado.mjs` (pruebas: `node --test lib/`). Las personitas y salas se dibujan con el archivo compartido de la app, que el servidor sirve en `/dibujo/`; `public/oficina.js` solo arma las salas.
