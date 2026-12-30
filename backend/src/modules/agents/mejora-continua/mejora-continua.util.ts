/**
 * Reglas puras del Agente de Mejora Continua (sin base de datos, fáciles de probar).
 */

export const TIPOS_PROPUESTA = ['AUTOMATIZAR_ACTUAL', 'IDEA_NUEVA'] as const;
export type TipoPropuesta = (typeof TIPOS_PROPUESTA)[number];

export const ESTADOS_PROPUESTA = [
  'PENDIENTE',
  'PLAN_APROBADO',
  'CAMBIOS_PEDIDOS',
  'RECHAZADA',
  'MAS_TARDE',
  'EN_CURSO',
  'HECHA',
  // Ejecución automática (aprobar → Claude trabaja solo en la nube → merge si pasan las compuertas).
  'EN_CURSO_AUTO',
  'NECESITA_AYUDA',
] as const;
export type EstadoPropuesta = (typeof ESTADOS_PROPUESTA)[number];

export type AccionDecision = 'APROBAR' | 'PEDIR_CAMBIOS' | 'RECHAZAR' | 'MAS_TARDE';
export const ACCIONES_DECISION: AccionDecision[] = [
  'APROBAR',
  'PEDIR_CAMBIOS',
  'RECHAZAR',
  'MAS_TARDE',
];

/** Presupuesto semanal: cuántas propuestas aprobadas o en curso a la vez (pedido por Leidy). */
export const LIMITE_APROBADAS_A_LA_VEZ = 2;

/** Estados desde los que todavía se puede decidir. */
export const ESTADOS_DECIDIBLES: EstadoPropuesta[] = [
  'PENDIENTE',
  'MAS_TARDE',
  'CAMBIOS_PEDIDOS',
  'PLAN_APROBADO',
  // Tras un fallo se puede reintentar (aprobar de nuevo) o rechazar.
  'NECESITA_AYUDA',
];

/**
 * Estados que ocupan un lugar del presupuesto semanal. «Necesita tu ayuda» NO ocupa: la propuesta
 * atascada libera su lugar, y para reintentarla (aprobar de nuevo) hace falta un cupo libre.
 */
export const ESTADOS_QUE_OCUPAN_CUPO: EstadoPropuesta[] = ['PLAN_APROBADO', 'EN_CURSO', 'EN_CURSO_AUTO'];

/** Horas sin noticias tras las que la pantalla avisa que la ejecución automática parece muerta. */
export const HORAS_SIN_NOTICIAS = 6;

/** Datos de la ejecución automática de una propuesta (columna `ejecucion` de AgentPropuesta). */
export interface Ejecucion {
  sesionId?: string | null;
  sesionUrl?: string | null;
  disparadoEn?: string | null;
  intentos?: number;
  prUrl?: string | null;
  compuertasOk?: boolean;
  riesgoAlto?: boolean;
  motivosRiesgo?: string[];
  motivoFallo?: string | null;
  /** Cuándo se fusionó: desde ahí se está publicando y revisando en producción. */
  fusionadaEn?: string | null;
}

/** Eventos que la acción de GitHub y la rutina reportan sobre una ejecución automática. */
export const EVENTOS_REPORTE = ['PR_ABIERTO', 'LISTA_PARA_FUSIONAR', 'FUSIONADA', 'VERIFICADA', 'FALLO'] as const;
export type EventoReporte = (typeof EVENTOS_REPORTE)[number];

/**
 * Qué estado sigue a cada evento. Solo una propuesta cuyo plan Leidy aprobó con el botón
 * (EN_CURSO_AUTO) admite reportes: así una rama «claude/mejora-N» sin aprobación detrás nunca se
 * fusiona. `null` en `siguiente` = el estado no cambia.
 */
export function transicionReporte(
  estado: EstadoPropuesta,
  evento: EventoReporte,
): { permitido: boolean; siguiente: EstadoPropuesta | null } {
  if (estado !== 'EN_CURSO_AUTO') return { permitido: false, siguiente: null };
  switch (evento) {
    case 'PR_ABIERTO':
    case 'LISTA_PARA_FUSIONAR':
    // Fusionada no es hecha: falta publicar y revisar producción.
    case 'FUSIONADA':
      return { permitido: true, siguiente: null };
    case 'VERIFICADA':
      return { permitido: true, siguiente: 'HECHA' };
    case 'FALLO':
      return { permitido: true, siguiente: 'NECESITA_AYUDA' };
  }
}

export interface ReporteEntrante {
  evento: EventoReporte;
  prUrl: string | null;
  motivo: string | null;
  riesgoAlto: boolean;
  motivosRiesgo: string[];
}

const PR_URL_RE = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/;

/** Valida el cuerpo de un reporte (la URL del PR solo puede ser de GitHub). */
export function normalizarReporte(
  raw: unknown,
): { ok: true; value: ReporteEntrante } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'No es un objeto' };
  const r = raw as Record<string, unknown>;
  const evento = typeof r.evento === 'string' ? r.evento.trim().toUpperCase() : '';
  if (!(EVENTOS_REPORTE as readonly string[]).includes(evento)) {
    return { ok: false, error: `Evento no válido (${EVENTOS_REPORTE.join(', ')})` };
  }
  const prUrl = texto(r.prUrl, 300);
  if (prUrl && !PR_URL_RE.test(prUrl)) return { ok: false, error: 'La URL del PR no es de GitHub' };
  const motivo = texto(r.motivo, 1500);
  if (evento === 'FALLO' && !motivo) return { ok: false, error: 'Un fallo necesita su motivo' };
  return {
    ok: true,
    value: {
      evento: evento as EventoReporte,
      prUrl,
      motivo,
      riesgoAlto: r.riesgoAlto === true,
      motivosRiesgo: listaDeTextos(r.motivosRiesgo, 8, 200),
    },
  };
}

export const SEMANA_RE = /^\d{4}-W\d{2}$/;

/** Semana ISO («2026-W46», lunes a domingo) según la hora de Ecuador (UTC-5, sin horario de verano). */
export function semanaEcuador(ahora: Date = new Date()): string {
  const local = new Date(ahora.getTime() - 5 * 3600 * 1000);
  const t = new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()),
  );
  const dia = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dia);
  const anio = t.getUTCFullYear();
  const inicio = new Date(Date.UTC(anio, 0, 1));
  const n = Math.ceil(((t.getTime() - inicio.getTime()) / 86400000 + 1) / 7);
  return `${anio}-W${String(n).padStart(2, '0')}`;
}

export interface PropuestaEntrante {
  tipo: TipoPropuesta;
  titulo: string;
  queSeAutomatiza: string | null;
  decisionHumana: string | null;
  plan: string[];
  impacto: string | null;
  esfuerzo: string | null;
  riesgo: string | null;
  lineaBlanca: boolean;
  evidencia: string;
  dependeDe: string | null;
  porQueAhora: string | null;
  comoProbarBarato: string | null;
  horasAhorradasMes: number | null;
}

function texto(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

/** ALTO / MEDIO / BAJO a partir de lo que escriba el agente («alta», «Media»...). */
export function normalizarNivel(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
  if (t.startsWith('ALT')) return 'ALTO';
  if (t.startsWith('MED')) return 'MEDIO';
  if (t.startsWith('BAJ')) return 'BAJO';
  return null;
}

/**
 * Valida una propuesta que llega de una rutina. Regla de Leidy: sin evidencia (el
 * .md y la sección, o el dato de uso que la motiva) no se acepta.
 */
export function normalizarPropuesta(
  raw: unknown,
): { ok: true; value: PropuestaEntrante } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'No es un objeto' };
  const r = raw as Record<string, unknown>;
  const titulo = texto(r.titulo, 200);
  if (!titulo) return { ok: false, error: 'Falta el título' };
  const tipo = typeof r.tipo === 'string' ? r.tipo.trim().toUpperCase() : '';
  if (!(TIPOS_PROPUESTA as readonly string[]).includes(tipo)) {
    return { ok: false, error: `«${titulo}»: el tipo debe ser AUTOMATIZAR_ACTUAL o IDEA_NUEVA` };
  }
  const evidencia = texto(r.evidencia, 1500);
  if (!evidencia) return { ok: false, error: `«${titulo}»: falta la evidencia` };
  const plan = Array.isArray(r.plan)
    ? r.plan
        .map((p) => texto(p, 400))
        .filter((p): p is string => !!p)
        .slice(0, 10)
    : [];
  if (plan.length === 0) {
    return { ok: false, error: `«${titulo}»: falta el plan (pasos «pantalla → acción → resultado»)` };
  }
  let horas: number | null = null;
  if (typeof r.horasAhorradasMes === 'number' && Number.isFinite(r.horasAhorradasMes)) {
    horas = Math.min(Math.max(r.horasAhorradasMes, 0), 1000);
  }
  return {
    ok: true,
    value: {
      tipo: tipo as TipoPropuesta,
      titulo,
      queSeAutomatiza: texto(r.queSeAutomatiza, 2000),
      decisionHumana: texto(r.decisionHumana, 2000),
      plan,
      impacto: normalizarNivel(r.impacto),
      esfuerzo: normalizarNivel(r.esfuerzo),
      riesgo: normalizarNivel(r.riesgo),
      lineaBlanca: r.lineaBlanca === true,
      evidencia,
      dependeDe: texto(r.dependeDe, 500),
      porQueAhora: texto(r.porQueAhora, 1000),
      comoProbarBarato: texto(r.comoProbarBarato, 1000),
      horasAhorradasMes: horas,
    },
  };
}

/** Lista de textos cortos (alertas, «mejorado», «faltó»...) de un informe. */
export function listaDeTextos(v: unknown, max = 15, largo = 500): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => texto(x, largo))
    .filter((x): x is string => !!x)
    .slice(0, max);
}

export function esSemanaValida(v: unknown): v is string {
  return typeof v === 'string' && SEMANA_RE.test(v);
}

export interface PropuestaParaBrief {
  id: number;
  tipo: string;
  titulo: string;
  semana: string;
  queSeAutomatiza: string | null;
  decisionHumana: string | null;
  plan: string[];
  impacto: string | null;
  esfuerzo: string | null;
  riesgo: string | null;
  lineaBlanca: boolean;
  evidencia: string | null;
  dependeDe: string | null;
  comentarioCambios: string | null;
}

/**
 * Texto autocontenido para abrir una sesión de Claude con una propuesta cuyo plan
 * ya aprobó Leidy. Repite sus reglas de trabajo porque la sesión nueva no
 * conoce esta conversación (aunque el repo trae su propio CLAUDE.md).
 */
export function armarBrief(p: PropuestaParaBrief): string {
  const pasos = p.plan.map((s, i) => `${i + 1}. ${s}`).join('\n');
  return [
    `Implementar la propuesta de mejora continua #${p.id} («${p.titulo}», semana ${p.semana}), cuyo plan YA fue aprobado por Leidy en Sistemas → Mejora continua.`,
    '',
    `Tipo: ${p.tipo === 'IDEA_NUEVA' ? 'idea nueva' : 'automatizar lo actual'}. Impacto: ${p.impacto ?? '—'} · Esfuerzo: ${p.esfuerzo ?? '—'} · Riesgo: ${p.riesgo ?? '—'} · Sirve para línea blanca: ${p.lineaBlanca ? 'sí' : 'no'}.`,
    p.queSeAutomatiza ? `\nQué se automatiza: ${p.queSeAutomatiza}` : null,
    p.decisionHumana ? `\nDecisión humana que desaparece: ${p.decisionHumana}` : null,
    `\nPlan aprobado (pantalla → acción → resultado):\n${pasos}`,
    p.evidencia ? `\nEvidencia de la que salió: ${p.evidencia}` : null,
    p.dependeDe ? `\nDepende de: ${p.dependeDe}` : null,
    p.comentarioCambios
      ? `\nCorrecciones que pidió Leidy antes de aprobar (ya reflejadas en el plan): ${p.comentarioCambios}`
      : null,
    '',
    'Reglas de Leidy para esta sesión (también están en el CLAUDE.md del repo):',
    '- Empieza leyendo AGENTS.md y el .md del módulo que toques; explica las decisiones técnicas en español y con contexto.',
    '- Trabaja en una rama o worktree propio. Nada a main, y NO hagas commit, push, PR ni npm test hasta que ella pruebe en local y diga «ok».',
    '- Implementa, comprueba que compila y entrégalo para que lo pruebe. Si un archivo cambió en disco es trabajo ajeno: móntate encima, nunca lo reviertas.',
    '- Si hay más de un comportamiento razonable, pregunta antes de asumir. Nada de datos de una empresa concreta en el código (línea blanca).',
    '- Al terminar, resume qué cambió y qué no pudiste verificar; ella marcará la propuesta como hecha en Sistemas → Mejora continua.',
  ]
    .filter((l): l is string => l !== null)
    .join('\n');
}

/** Nombre de rama que la rutina debe usar: la acción de GitHub saca el id de aquí. */
export function ramaDePropuesta(id: number, titulo: string): string {
  const slug = titulo
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  return `claude/mejora-${id}${slug ? `-${slug}` : ''}`;
}

/**
 * Texto que se envía a la rutina en la nube cuando Leidy pulsa «Aprobar y ejecutar». Solo lleva lo
 * propio de ESTA propuesta; las reglas generales viven en `.agents/mejora-continua/prompt-implementar.md`
 * (así se afinan sin tocar la rutina). La clave `x-mejora-key` va en la configuración de la rutina, nunca aquí.
 */
export function armarBriefAutomatico(p: PropuestaParaBrief): string {
  const pasos = p.plan.map((s, i) => `${i + 1}. ${s}`).join('\n');
  const rama = ramaDePropuesta(p.id, p.titulo);
  return [
    `EJECUCIÓN AUTOMÁTICA de la propuesta de mejora continua #${p.id} («${p.titulo}», semana ${p.semana}). Leidy aprobó el plan con el botón «Aprobar y ejecutar»: eso autoriza que el cambio se fusione solo si pasan todas las compuertas (incluida la revisión con una copia de los datos de producción).`,
    'Sigue al pie de la letra `.agents/mejora-continua/prompt-implementar.md` (rama main del repo).',
    '',
    `ID de la propuesta: ${p.id}`,
    `Rama a usar: ${rama}`,
    `Título del PR: [Mejora #${p.id}] ${p.titulo}`,
    `Tipo: ${p.tipo === 'IDEA_NUEVA' ? 'idea nueva' : 'automatizar lo actual'}. Impacto: ${p.impacto ?? '—'} · Esfuerzo: ${p.esfuerzo ?? '—'} · Riesgo: ${p.riesgo ?? '—'} · Sirve para línea blanca: ${p.lineaBlanca ? 'sí' : 'no'}.`,
    p.queSeAutomatiza ? `\nQué se automatiza: ${p.queSeAutomatiza}` : null,
    p.decisionHumana ? `\nDecisión humana que desaparece: ${p.decisionHumana}` : null,
    `\nPlan aprobado (pantalla → acción → resultado):\n${pasos}`,
    p.evidencia ? `\nEvidencia de la que salió: ${p.evidencia}` : null,
    p.dependeDe ? `\nDepende de: ${p.dependeDe}` : null,
    p.comentarioCambios
      ? `\nCorrecciones que pidió Leidy antes de aprobar (ya reflejadas en el plan): ${p.comentarioCambios}`
      : null,
  ]
    .filter((l): l is string => l !== null)
    .join('\n');
}
