// Las listas conservan filtros, búsqueda, orden, página y scroll al volver de un detalle (2026-12-29, Leidy: «el filtro se había borrado»).
// Se guarda en sessionStorage (dura lo que la pestaña) por usuario, ruta y tabla. Quien manda:
//  - un enlace con filtros (?estado=…, ?ids=…, o `state` de la navegación) gana a lo guardado, salvo al volver con «atrás» a esa misma URL;
//  - el menú, las pestañas, «Volver», «atrás», F5 y regresar desde un detalle de la propia lista recuperan lo guardado;
//  - cualquier otro enlace (una cifra de un tablero) abre la lista limpia, para que cuadre con el número que se pulsó.
// Lo que pone un enlace vale SOLO para esa visita (y para volver a ella desde una ficha): se guarda aparte y no pisa lo que la
// persona eligió por su cuenta, que es lo que reaparece al entrar por el menú.

/** Parámetros de la URL que no filtran nada (eligen pestaña o abren una ventana). */
const NEUTROS = new Set(['pestana', 'tab', 'vista', 'seccion', 'tarea', 'editar', 'nuevo', 'caja']);
/** Claves de `location.state` que solo dicen de dónde se vino. */
const ESTADOS_NEUTROS = new Set(['from', 'volverA']);

export interface Llegada {
  /** «atrás»/«adelante» del navegador, o F5. */
  pop: boolean;
  /** Vuelve a la misma pantalla (atrás, «Volver» o desde un detalle de esta ruta): también se recupera el scroll. */
  regreso: boolean;
  /** Se recupera lo guardado (regreso, menú, pestañas o la misma ruta). */
  recuperar: boolean;
  /** Se navegó sin salir de la pantalla (pestañas, parámetros). */
  mismaRuta?: boolean;
  /** Se pulsó en el menú o en las pestañas. */
  menu?: boolean;
  /** Navegación nueva (ni «atrás» ni un reemplazo de la URL que hace la propia pantalla). */
  push?: boolean;
}

let llegada: Llegada = { pop: true, regreso: true, recuperar: true };

/** 0 = lo que la persona elige por su cuenta; otro número = la visita que abrió un enlace (se guarda aparte). */
let visita = 0;

function hayEnlace(): boolean {
  for (const k of new URLSearchParams(window.location.search).keys()) if (!NEUTROS.has(k)) return true;
  const usr = (window.history.state as { usr?: unknown } | null)?.usr;
  return !!usr && typeof usr === 'object' && Object.keys(usr).some((k) => !ESTADOS_NEUTROS.has(k));
}

export function claveDeVista(nombre: string): string {
  let quien = '';
  try {
    const u = JSON.parse(localStorage.getItem('user') || 'null');
    if (u) quien = `${u.id}.${u.companyId ?? ''}`;
  } catch { /* sin sesión */ }
  return `vista:${quien}:${window.location.pathname}:${nombre}`;
}

/** Qué visita quedó puesta en esta pantalla (para «atrás», «Volver» y F5). */
const claveVisita = () => claveDeVista('~visita');

function visitaGuardada(): { n: number; s: string } | null {
  try {
    return JSON.parse(sessionStorage.getItem(claveVisita()) || 'null');
  } catch {
    return null;
  }
}

function anotarVisita() {
  try {
    sessionStorage.setItem(claveVisita(), JSON.stringify({ n: visita, s: window.location.search }));
  } catch { /* sin almacenamiento */ }
}

const otraVisita = () => Date.now() + Math.random();

export function fijarLlegada(l: Llegada) {
  llegada = l;
  if (l.mismaRuta) {
    // Un aviso o una tarjeta que filtra la pantalla en la que ya se está.
    if (l.push && !l.menu && !visita && hayEnlace()) visita = otraVisita();
  } else if ((l.regreso || l.pop) && !l.menu) {
    const g = visitaGuardada();
    visita = g && (!hayEnlace() || g.s === window.location.search) ? g.n : hayEnlace() ? otraVisita() : 0;
  } else {
    visita = hayEnlace() || !l.recuperar ? otraVisita() : 0;
  }
  anotarVisita();
}

const aTexto = (_k: string, v: unknown) => (v instanceof Set ? { __set: [...v] } : v);
const deTexto = (_k: string, v: any) => (v && typeof v === 'object' && Array.isArray(v.__set) ? new Set(v.__set) : v);

/** Lo guardado que corresponde a esta llegada, o `null` si hay que empezar de cero. */
export function leerVista<T>(clave: string): { v: T } | null {
  try {
    const crudo = sessionStorage.getItem(visita ? `${clave}~enlace` : clave);
    if (crudo === null) return null;
    const g = JSON.parse(crudo, deTexto) as { s: string; v: T; n?: number };
    const enSuUrl = g.s === window.location.search;
    const vale = visita ? g.n === visita && (!hayEnlace() || enSuUrl) : hayEnlace() ? llegada.pop && enSuUrl : llegada.recuperar;
    return vale ? { v: g.v } : null;
  } catch {
    return null;
  }
}

export function guardarVista(clave: string, valor: unknown) {
  try {
    const dato = { s: window.location.search, v: valor, n: visita || undefined };
    sessionStorage.setItem(visita ? `${clave}~enlace` : clave, JSON.stringify(dato, aTexto));
    anotarVisita();
  } catch { /* sin almacenamiento: no se recuerda */ }
}
