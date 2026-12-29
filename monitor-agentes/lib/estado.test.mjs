import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aplicarEvento, areaDeRuta, areaDeRama, estadoInicial, vistaPublica, limpiarTerminados, retirarViejos } from './estado.mjs';

const R = 'C:/repo';

test('área según la carpeta del archivo', () => {
  assert.equal(areaDeRuta(`${R}/backend/src/modules/ventas/x.ts`), 'Ventas');
  assert.equal(areaDeRuta(`${R}\\frontend\\src\\pages\\custodias\\Y.tsx`), 'Custodias');
  assert.equal(areaDeRuta(`${R}/.agents/modules/recursos-humanos.md`), 'RRHH');
  assert.equal(areaDeRuta(`${R}/extension-bitacora/src/lib.js`), 'Sistemas');
  assert.equal(areaDeRuta(`${R}/README.md`), undefined);
});

test('sesión: pregunta → trabajando, permiso → espera, fin → libre', () => {
  const e = estadoInicial();
  const b = { session_id: 's1', cwd: R };
  aplicarEvento(e, { ...b, hook_event_name: 'UserPromptSubmit', prompt: 'hola' }, 1);
  assert.equal(e.agentes.s1.estado, 'trabajando');
  aplicarEvento(e, { ...b, hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'permiso' }, 2);
  assert.equal(e.agentes.s1.estado, 'espera');
  assert.match(vistaPublica(e).agentes.find((a) => a.id === 's1').tarea, /Te espera/);
  aplicarEvento(e, { ...b, hook_event_name: 'PostToolUse', tool_name: 'Bash' }, 3);
  assert.equal(e.agentes.s1.estado, 'trabajando');
  aplicarEvento(e, { ...b, hook_event_name: 'Stop', last_assistant_message: 'listo' }, 4);
  assert.equal(e.agentes.s1.estado, 'libre');
  assert.equal(e.agentes.s1.ultimoMensaje, 'listo');
});

test('la base del equipo lleva su nombre fijo, la tarea en el tipo y el área de sus archivos', () => {
  const e = estadoInicial();
  const b = { session_id: 's1', cwd: R };
  aplicarEvento(e, { ...b, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { description: 'Arreglar cacao' } }, 1);
  aplicarEvento(e, { ...b, hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'gemeseg-cacao' }, 2);
  aplicarEvento(e, { ...b, agent_id: 'a1', hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: `${R}/backend/src/modules/cacao/c.ts` } }, 3);
  const sub = vistaPublica(e).agentes.find((a) => a.id === 's1:a1');
  assert.equal(sub.nombre, 'Base Cacao');
  assert.equal(sub.tipo, 'Agente base · Arreglar cacao');
  assert.equal(sub.area, 'Cacao');
  assert.deepEqual(sub.archivos, [`${R}/backend/src/modules/cacao/c.ts`]);
  aplicarEvento(e, { ...b, hook_event_name: 'SubagentStop', agent_id: 'a1', last_assistant_message: 'ok' }, 4);
  assert.equal(e.agentes['s1:a1'].estado, 'libre');
  limpiarTerminados(e);
  assert.equal(e.agentes['s1:a1'], undefined);
  assert.ok(e.agentes.s1);
});

test('fallo de la API y retiro de sesiones viejas', () => {
  const e = estadoInicial();
  aplicarEvento(e, { session_id: 's1', hook_event_name: 'StopFailure', error: 'rate_limit' }, 1);
  assert.equal(e.agentes.s1.estado, 'fallo');
  assert.equal(retirarViejos(e, 13 * 60 * 60_000), true);
  assert.equal(Object.keys(e.agentes).length, 0);
});

test('fin de sesión quita a la sesión y sus subagentes; eventos raros se ignoran', () => {
  const e = estadoInicial();
  aplicarEvento(e, { session_id: 's1', hook_event_name: 'SubagentStart', agent_id: 'a1' }, 1);
  assert.equal(Object.keys(e.agentes).length, 2);
  aplicarEvento(e, { session_id: 's1', hook_event_name: 'SessionEnd' }, 2);
  assert.equal(Object.keys(e.agentes).length, 0);
  assert.equal(aplicarEvento(e, { hook_event_name: 'Stop' }, 3), false);
  assert.equal(aplicarEvento(e, null, 3), false);
});

test("área por la rama cuando aún no hay archivos", () => {
  assert.equal(areaDeRama("claude/es-custodio"), "Custodias");
  assert.equal(areaDeRama(undefined, "C:\\x\\MejoraGemeseg-conta-emp"), "Contabilidad");
  assert.equal(areaDeRama("main", "C:/x/MejoraGemeseg"), undefined);
});

test('equipo fijo: dormido en su sala, despierta al llamarlo y su ayudante se sienta al lado', () => {
  const est = estadoInicial();
  const t = 1_000;
  const base = { session_id: 'S', cwd: 'C:/repo' };
  aplicarEvento(est, { ...base, hook_event_name: 'UserPromptSubmit', prompt: 'mejora cacao' }, t);
  let v = vistaPublica(est).agentes;
  const cacao = v.find((a) => a.id === 'equipo:gemeseg-cacao');
  assert.equal(cacao.estado, 'libre');
  assert.equal(cacao.area, 'Cacao');
  assert.equal(v.filter((a) => a.fijo).length, 8);

  // El líder llama a la base de Cacao.
  aplicarEvento(est, { ...base, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { description: 'Arreglar lotes', subagent_type: 'gemeseg-cacao' } }, t + 1);
  aplicarEvento(est, { ...base, hook_event_name: 'SubagentStart', agent_id: 'B1', agent_type: 'gemeseg-cacao' }, t + 2);
  // La base lanza un ayudante.
  aplicarEvento(est, { ...base, hook_event_name: 'PreToolUse', agent_id: 'B1', agent_type: 'gemeseg-cacao', tool_name: 'Agent', tool_input: { description: 'Buscar liquidaciones', subagent_type: 'Explore' } }, t + 3);
  aplicarEvento(est, { ...base, hook_event_name: 'SubagentStart', agent_id: 'H1', agent_type: 'Explore' }, t + 4);
  v = vistaPublica(est).agentes;
  assert.equal(v.find((a) => a.id === 'equipo:gemeseg-cacao'), undefined);
  const b1 = v.find((a) => a.id === 'S:B1');
  const h1 = v.find((a) => a.id === 'S:H1');
  assert.equal(b1.nombre, 'Base Cacao');
  assert.equal(b1.estado, 'trabajando');
  assert.equal(h1.area, 'Cacao');
  assert.equal(h1.padreNombre, 'Base Cacao');
  assert.equal(v.indexOf(h1), v.indexOf(b1) + 1);

  // Termina: vuelve a dormir con su informe, sin salir dos veces.
  aplicarEvento(est, { ...base, hook_event_name: 'SubagentStop', agent_id: 'H1', agent_type: 'Explore' }, t + 5);
  aplicarEvento(est, { ...base, hook_event_name: 'SubagentStop', agent_id: 'B1', agent_type: 'gemeseg-cacao', last_assistant_message: 'Listo' }, t + 6);
  v = vistaPublica(est).agentes;
  const dormida = v.filter((a) => a.area === 'Cacao' && a.fijo);
  assert.equal(dormida.length, 1);
  assert.equal(dormida[0].tareaCorta, 'Dormido');
  assert.equal(dormida[0].ultimoMensaje, 'Listo');
});

test('el último archivo manda: se cambia de sala con cada archivo de otra área y un comando no lo mueve', () => {
  const e = estadoInicial();
  const b = { session_id: 'paseo', cwd: R, agent_id: 'p1' };
  const area = () => vistaPublica(e).agentes.find((a) => a.id.includes('p1'))?.area;
  aplicarEvento(e, { ...b, hook_event_name: 'SubagentStart', agent_type: 'general-purpose' }, 1);
  const leer = (archivo, t) => aplicarEvento(e, { ...b, hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: `${R}/.agents/modules/${archivo}` } }, t);
  leer('ventas-contratos.md', 2);
  assert.equal(area(), 'Ventas');
  leer('cacao.md', 3);
  assert.equal(area(), 'Cacao');
  leer('documentos.md', 4);
  assert.equal(area(), 'Contratación pública');
  aplicarEvento(e, { ...b, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'sleep 12' } }, 5);
  leer('frontend-ui.md', 6);
  assert.equal(area(), 'Contratación pública');
  leer('ventas-cotizador.md', 7);
  assert.equal(area(), 'Ventas');
});
