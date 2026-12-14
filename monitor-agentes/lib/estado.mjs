// Lógica pura del monitor: convierte eventos de hooks de Claude Code en
// «personitas» con estado y área. Sin E/S, para poder probarla con node --test.

const MIN = 60_000;
const RETIRO_SUBAGENTE = 30 * MIN; // un subagente terminado se va a los 30 min
const RETIRO_SESION = 12 * 60 * MIN; // una sesión sin eventos en 12 h se retira

// Carpeta del repositorio → área de la oficina (mismas áreas que la app).
const AREA_POR_CARPETA = {
  ventas: 'Ventas',
  'whatsapp-bot': 'Ventas',
  cotizador: 'Ventas',
  operaciones: 'Operaciones',
  'operaciones-inventario': 'Operaciones',
  'operaciones-resumen': 'Operaciones',
  custodias: 'Custodias',
  'custodias-clientes': 'Custodias',
  'custodias-portal': 'Custodias',
  campo: 'Custodias',
  'app-custodio-android': 'Custodias',
  cacao: 'Cacao',
  personal: 'RRHH',
  rrhh: 'RRHH',
  'recursos-humanos': 'RRHH',
  reclutamiento: 'RRHH',
  'movimientos-personal': 'RRHH',
  contabilidad: 'Contabilidad',
  'contabilidad-facturacion': 'Contabilidad',
  'contratacion-publica': 'Contratación pública',
  marketing: 'Marketing',
  sistemas: 'Sistemas',
  agents: 'Sistemas',
  ai: 'Sistemas',
  'agents-ai': 'Sistemas',
  'mejora-continua': 'Sistemas',
  'knowledge-base': 'Sistemas',
  tools: 'Sistemas',
  bitacora: 'Sistemas',
  'extension-bitacora': 'Sistemas',
  'monitor-agentes': 'Sistemas',
};

export function areaDeRuta(ruta) {
  if (!ruta) return undefined;
  const partes = String(ruta).replace(/\\/g, '/').toLowerCase().split('/');
  for (let i = 0; i < partes.length; i++) {
    const p = partes[i];
    const sig = (partes[i + 1] || '').replace(/\.(md|tsx?|jsx?)$/, '');
    if (['modules', 'pages', 'components', 'services', 'utils', 'hooks'].includes(p) && AREA_POR_CARPETA[sig]) return AREA_POR_CARPETA[sig];
  }
  // Carpetas de primer nivel del repo (extension-bitacora, app-custodio-android, monitor-agentes).
  for (const p of partes) if (['extension-bitacora', 'app-custodio-android', 'monitor-agentes'].includes(p)) return AREA_POR_CARPETA[p];
  return undefined;
}

function rutasDeHerramienta(input) {
  if (!input || typeof input !== 'object') return [];
  const r = [input.file_path, input.notebook_path, input.path].filter((x) => typeof x === 'string');
  return r;
}

function resumenHerramienta(nombre, input) {
  if (!input || typeof input !== 'object') return nombre;
  const archivo = rutasDeHerramienta(input)[0];
  if (archivo) return `${nombre} · ${String(archivo).replace(/\\/g, '/').split('/').slice(-2).join('/')}`;
  if (typeof input.description === 'string') return `${nombre} · ${input.description.slice(0, 80)}`;
  if (typeof input.pattern === 'string') return `${nombre} · ${input.pattern.slice(0, 60)}`;
  return nombre;
}

function recorta(s, n) {
  if (typeof s !== 'string') return undefined;
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1) + '…' : t;
}

function carpetaCorta(cwd) {
  if (!cwd) return 'Sesión';
  const p = String(cwd).replace(/\\/g, '/').split('/').filter(Boolean);
  const i = p.indexOf('worktrees');
  return i >= 0 && p[i + 1] ? p[i + 1] : p[p.length - 1];
}

export function estadoInicial() {
  return { agentes: {}, pendientes: {} };
}

function asegurarSesion(est, ev, ahora) {
  const id = ev.session_id;
  if (!est.agentes[id]) {
    est.agentes[id] = {
      id,
      sesion: id,
      tipo: 'Sesión principal',
      nombre: carpetaCorta(ev.cwd),
      estado: 'libre',
      desde: ahora,
      ultimaActividad: ahora,
      carpeta: ev.cwd,
      areas: {},
      archivos: [],
    };
  }
  const ag = est.agentes[id];
  if (ev.cwd) ag.carpeta = ev.cwd;
  if (ev.session_title) ag.titulo = recorta(ev.session_title, 60);
  return ag;
}

function asegurarSubagente(est, ev, ahora) {
  const id = `${ev.session_id}:${ev.agent_id}`;
  if (!est.agentes[id]) {
    const padre = asegurarSesion(est, ev, ahora);
    const cola = est.pendientes[ev.session_id] || [];
    const desc = cola.shift();
    est.agentes[id] = {
      id,
      sesion: ev.session_id,
      padre: padre.id,
      tipo: ev.agent_type ? `Subagente (${ev.agent_type})` : 'Subagente',
      nombre: recorta(desc?.descripcion, 40) || ev.agent_type || 'Subagente',
      tarea: desc?.tarea,
      estado: 'trabajando',
      desde: ahora,
      ultimaActividad: ahora,
      carpeta: ev.cwd,
      areas: {},
      archivos: [],
    };
  }
  return est.agentes[id];
}

function sumarArea(ag, area) {
  if (!area) return;
  ag.areas[area] = (ag.areas[area] || 0) + 1;
}

// Devuelve true si cambió algo que haya que mostrar.
export function aplicarEvento(est, ev, ahora) {
  if (!ev || typeof ev !== 'object' || !ev.session_id || !ev.hook_event_name) return false;
  const esSub = Boolean(ev.agent_id) && ev.hook_event_name !== 'SessionStart';
  const nombreEv = ev.hook_event_name;

  switch (nombreEv) {
    case 'SessionStart': {
      const ag = asegurarSesion(est, ev, ahora);
      if (ev.model) ag.modelo = ev.model;
      ag.ultimaActividad = ahora;
      return true;
    }
    case 'SessionEnd': {
      for (const [k, a] of Object.entries(est.agentes)) if (a.sesion === ev.session_id) delete est.agentes[k];
      delete est.pendientes[ev.session_id];
      return true;
    }
    case 'UserPromptSubmit': {
      const ag = asegurarSesion(est, ev, ahora);
      ag.estado = 'trabajando';
      ag.tarea = recorta(ev.prompt, 300);
      ag.desde = ahora;
      ag.ultimaActividad = ahora;
      ag.mensajeEspera = undefined;
      return true;
    }
    case 'SubagentStart': {
      const ag = asegurarSubagente(est, ev, ahora);
      ag.estado = 'trabajando';
      ag.ultimaActividad = ahora;
      return true;
    }
    case 'SubagentStop': {
      const ag = asegurarSubagente(est, ev, ahora);
      ag.estado = 'libre';
      ag.terminado = ahora;
      ag.ultimaActividad = ahora;
      ag.ultimoMensaje = recorta(ev.last_assistant_message, 1500);
      return true;
    }
    case 'PreToolUse':
    case 'PostToolUse':
    case 'PostToolUseFailure': {
      const ag = esSub ? asegurarSubagente(est, ev, ahora) : asegurarSesion(est, ev, ahora);
      ag.estado = 'trabajando';
      ag.ultimaActividad = ahora;
      ag.mensajeEspera = undefined;
      if (nombreEv === 'PreToolUse') {
        ag.herramienta = resumenHerramienta(ev.tool_name, ev.tool_input);
        for (const r of rutasDeHerramienta(ev.tool_input)) {
          sumarArea(ag, areaDeRuta(r));
          const corta = String(r).replace(/\\/g, '/');
          if (['Edit', 'Write', 'NotebookEdit', 'MultiEdit'].includes(ev.tool_name) && !ag.archivos.includes(corta)) {
            ag.archivos.push(corta);
            if (ag.archivos.length > 30) ag.archivos.shift();
          }
        }
        // El líder lanza un subagente: guardar su descripción para nombrarlo.
        if (ev.tool_name === 'Agent' || ev.tool_name === 'Task') {
          const cola = (est.pendientes[ev.session_id] ||= []);
          cola.push({ descripcion: ev.tool_input?.description, tarea: recorta(ev.tool_input?.prompt, 300) });
          if (cola.length > 20) cola.shift();
        }
      }
      return true;
    }
    case 'Notification': {
      const ag = esSub ? asegurarSubagente(est, ev, ahora) : asegurarSesion(est, ev, ahora);
      const tipo = ev.notification_type;
      if (['permission_prompt', 'elicitation_dialog', 'elicitation_url_dialog', 'agent_needs_input'].includes(tipo)) {
        ag.estado = 'espera';
        ag.mensajeEspera = recorta(ev.message, 200);
        ag.ultimaActividad = ahora;
        return true;
      }
      if (tipo === 'idle_prompt' && ag.estado !== 'fallo') {
        ag.estado = 'libre';
        ag.ultimaActividad = ahora;
        return true;
      }
      return false;
    }
    case 'Stop': {
      const ag = asegurarSesion(est, ev, ahora);
      ag.estado = 'libre';
      ag.ultimaActividad = ahora;
      ag.ultimoMensaje = recorta(ev.last_assistant_message, 1500);
      return true;
    }
    case 'StopFailure': {
      const ag = asegurarSesion(est, ev, ahora);
      ag.estado = 'fallo';
      ag.ultimaActividad = ahora;
      ag.ultimoMensaje = recorta(ev.error_details || ev.error, 500);
      return true;
    }
    default:
      return false;
  }
}

export function limpiarTerminados(est) {
  for (const [k, a] of Object.entries(est.agentes)) if (a.padre && a.estado === 'libre') delete est.agentes[k];
}

export function retirarViejos(est, ahora) {
  let cambio = false;
  for (const [k, a] of Object.entries(est.agentes)) {
    const viejoSub = a.padre && a.terminado && ahora - a.terminado > RETIRO_SUBAGENTE;
    const viejaSesion = !a.padre && ahora - a.ultimaActividad > RETIRO_SESION;
    if (viejoSub || viejaSesion) {
      delete est.agentes[k];
      cambio = true;
    }
  }
  return cambio;
}

// Pistas en el nombre de la rama o del worktree (claude/es-custodio, MejoraGemeseg-conta-emp…).
const PISTAS_RAMA = [
  ['custodi', 'Custodias'],
  ['conta', 'Contabilidad'],
  ['factura', 'Contabilidad'],
  ['ventas', 'Ventas'],
  ['cotiz', 'Ventas'],
  ['whatsapp', 'Ventas'],
  ['rrhh', 'RRHH'],
  ['personal', 'RRHH'],
  ['reclut', 'RRHH'],
  ['cp-', 'Contratación pública'],
  ['contratacion', 'Contratación pública'],
  ['horario', 'Operaciones'],
  ['operacion', 'Operaciones'],
  ['inventario', 'Operaciones'],
  ['cacao', 'Cacao'],
  ['marketing', 'Marketing'],
  ['sistemas', 'Sistemas'],
  ['agente', 'Sistemas'],
  ['bitacora', 'Sistemas'],
  ['mejora-', 'Sistemas'],
];

export function areaDeRama(...textos) {
  for (const t of textos) {
    const s = String(t || '').toLowerCase().replace(/\\/g, '/').split('/').slice(-2).join('/');
    for (const [pista, area] of PISTAS_RAMA) if (s.includes(pista)) return area;
  }
  return undefined;
}

function masUsada(areas) {
  const e = Object.entries(areas || {});
  return e.length ? e.sort((a, b) => b[1] - a[1])[0][0] : undefined;
}

function areaPrincipal(ag, est) {
  const padre = ag.padre ? est.agentes[ag.padre] : undefined;
  return (
    masUsada(ag.areas) ||
    // Un subagente sin archivos aún se sienta en el área de su líder.
    (padre && masUsada(padre.areas)) ||
    areaDeRama(ag.rama, ag.carpeta) ||
    'Coordinación'
  );
}

export function vistaPublica(est) {
  const lista = Object.values(est.agentes).map((a) => ({
    id: a.id,
    nombre: a.padre ? a.nombre : a.titulo || a.nombre,
    tipo: a.tipo,
    estado: a.estado,
    area: areaPrincipal(a, est),
    tarea: a.estado === 'espera' && a.mensajeEspera ? `Te espera: ${a.mensajeEspera}` : a.tarea,
    tareaCorta: a.estado === 'espera' ? 'Te espera' : recorta(a.herramienta || a.tarea, 30),
    desde: a.desde,
    ultimaActividad: a.ultimaActividad,
    rama: a.rama,
    carpeta: a.carpeta,
    sesionCorta: String(a.sesion).slice(0, 8),
    padreNombre: a.padre ? est.agentes[a.padre]?.titulo || est.agentes[a.padre]?.nombre : undefined,
    herramienta: a.herramienta,
    archivos: a.archivos,
    ultimoMensaje: a.ultimoMensaje,
  }));
  // Primero los líderes, luego sus subagentes, por antigüedad.
  lista.sort((x, y) => (x.desde || 0) - (y.desde || 0));
  return { agentes: lista, generado: Date.now() };
}
