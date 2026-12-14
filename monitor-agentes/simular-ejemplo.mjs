// Envía al monitor eventos inventados (prefijo EJEMPLO) para ver la oficina llena
// sin depender de sesiones reales. Uso: node simular-ejemplo.mjs  (con el monitor abierto)
// Para quitarlos: node simular-ejemplo.mjs --borrar

const URL_HOOKS = `http://127.0.0.1:${process.env.PUERTO || 4821}/hooks`;
// La carpeta del repo, calculada desde este archivo (monitor-agentes/ está en la raíz).
const REPO = decodeURIComponent(new URL('..', import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1').replace(/\/$/, '');
const S1 = 'EJEMPLO-sesion-lider-0001';
const S2 = 'EJEMPLO-sesion-ventas-0002';
const S3 = 'EJEMPLO-sesion-falla-0003';

const enviar = (ev) =>
  fetch(URL_HOOKS, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ev) });

if (process.argv.includes('--borrar')) {
  for (const s of [S1, S2, S3]) await enviar({ session_id: s, hook_event_name: 'SessionEnd', reason: 'other' });
  console.log('Datos EJEMPLO quitados del monitor.');
  process.exit(0);
}

const base1 = { session_id: S1, cwd: REPO };
const base2 = { session_id: S2, cwd: `${REPO}/.claude/worktrees/EJEMPLO-ventas` };
const base3 = { session_id: S3, cwd: REPO };

const eventos = [
  { ...base1, hook_event_name: 'SessionStart', source: 'startup', model: 'claude-opus-5-5', session_title: 'EJEMPLO Líder: oficina de agentes' },
  { ...base1, hook_event_name: 'UserPromptSubmit', prompt: 'EJEMPLO: construir la oficina de agentes en Sistemas → Agentes' },
  { ...base1, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { description: 'EJEMPLO Registro IA', prompt: 'Crear la tabla de llamadas de IA' } },
  { ...base1, hook_event_name: 'SubagentStart', agent_id: 'ej-a1', agent_type: 'general-purpose' },
  { ...base1, agent_id: 'ej-a1', hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: `${REPO}/backend/src/modules/ai/ia-llamadas.service.ts` } },
  { ...base1, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { description: 'EJEMPLO Verificador', prompt: 'Probar la pantalla a 1530x740' } },
  { ...base1, hook_event_name: 'SubagentStart', agent_id: 'ej-a2', agent_type: 'gemeseg-verificador' },
  { ...base1, agent_id: 'ej-a2', hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: `${REPO}/frontend/src/pages/sistemas/AgentesPage.tsx` } },
  { ...base1, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { description: 'EJEMPLO Custodias alertas', prompt: 'Revisar alertas de Monitoreo' } },
  { ...base1, hook_event_name: 'SubagentStart', agent_id: 'ej-a3', agent_type: 'gemeseg-operaciones' },
  { ...base1, agent_id: 'ej-a3', hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: `${REPO}/backend/src/modules/custodias/custodias-seguimiento.service.ts` } },
  { ...base1, agent_id: 'ej-a3', hook_event_name: 'SubagentStop', last_assistant_message: 'EJEMPLO: listo, las alertas de parada ya respetan la tolerancia.' },
  { ...base2, hook_event_name: 'SessionStart', source: 'startup', model: 'claude-sonnet-5-5', session_title: 'EJEMPLO Ventas: plantilla de sucursales' },
  { ...base2, hook_event_name: 'UserPromptSubmit', prompt: 'EJEMPLO: sucursales dentro de la plantilla de contrato' },
  { ...base2, hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: `${REPO}/backend/src/modules/ventas/ventas-contratos.service.ts` } },
  { ...base2, hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'EJEMPLO: Claude necesita permiso para usar Bash' },
  { ...base3, hook_event_name: 'SessionStart', source: 'startup', session_title: 'EJEMPLO Contabilidad: extractos' },
  { ...base3, hook_event_name: 'UserPromptSubmit', prompt: 'EJEMPLO: leer extractos del banco' },
  { ...base3, hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: `${REPO}/backend/src/modules/contabilidad/extractos.service.ts` } },
  { ...base3, hook_event_name: 'StopFailure', error: 'EJEMPLO: se acabó el tiempo de la API' },
];

for (const ev of eventos) {
  const r = await enviar(ev);
  if (!r.ok) throw new Error(`El monitor respondió ${r.status}`);
}
console.log(`Enviados ${eventos.length} eventos EJEMPLO. Abre http://127.0.0.1:4821`);
