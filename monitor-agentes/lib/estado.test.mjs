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
  assert.match(vistaPublica(e).agentes[0].tarea, /Te espera/);
  aplicarEvento(e, { ...b, hook_event_name: 'PostToolUse', tool_name: 'Bash' }, 3);
  assert.equal(e.agentes.s1.estado, 'trabajando');
  aplicarEvento(e, { ...b, hook_event_name: 'Stop', last_assistant_message: 'listo' }, 4);
  assert.equal(e.agentes.s1.estado, 'libre');
  assert.equal(e.agentes.s1.ultimoMensaje, 'listo');
});

test('subagente toma el nombre de la descripción y el área de sus archivos', () => {
  const e = estadoInicial();
  const b = { session_id: 's1', cwd: R };
  aplicarEvento(e, { ...b, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { description: 'Arreglar cacao' } }, 1);
  aplicarEvento(e, { ...b, hook_event_name: 'SubagentStart', agent_id: 'a1', agent_type: 'gemeseg-cacao' }, 2);
  aplicarEvento(e, { ...b, agent_id: 'a1', hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: `${R}/backend/src/modules/cacao/c.ts` } }, 3);
  const sub = vistaPublica(e).agentes.find((a) => a.id === 's1:a1');
  assert.equal(sub.nombre, 'Arreglar cacao');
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
