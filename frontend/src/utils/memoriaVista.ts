// Las listas conservan filtros, búsqueda, orden, página y scroll al volver de un detalle (2026-12-29, Leidy: «el filtro se había borrado»).
// Se guarda en sessionStorage (dura lo que la pestaña) por usuario, ruta y tabla. Quien manda:
//  - un enlace con filtros (?estado=…, ?ids=…, o `state` de la navegación) gana a lo guardado, salvo al volver con «atrás» a esa misma URL;
//  - el menú, las pestañas, «Volver», «atrás», F5 y regresar desde un detalle de la propia lista recuperan lo guardado;
//  - cualquier otro enlace (una cifra de un tablero) abre la lista limpia, para que cuadre con el número que se pulsó.

/** Parámetros de la URL que no filtran nada (eligen pestaña o abren una ventana). */
const NEUTROS = new Set(['pestana', 'tab', 'vista', 'seccion', 'tarea', 'editar', 'nuevo']);
/** Claves de `location.state` que solo dicen de dónde se vino. */
const ESTADOS_NEUTROS = new Set(['from', 'volverA']);

export interface Llegada {
  /** «atrás»/«adelante» del navegador, o F5. */
  pop: boolean;
  /** Vuelve a la misma pantalla (atrás, «Volver» o desde un detalle de esta ruta): también se recupera el scroll. */
  regreso: boolean;
  /** Se recupera lo guardado (regreso, menú, pestañas o la misma ruta). */
  recuperar: boolean;
}

let llegada: Llegada = { pop: true, regreso: true, recuperar: true };

export const fijarLlegada = (l: Llegada) => { llegada = l; };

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

const aTexto = (_k: string, v: unknown) => (v instanceof Set ? { __set: [...v] } : v);
const deTexto = (_k: string, v: any) => (v && typeof v === 'object' && Array.isArray(v.__set) ? new Set(v.__set) : v);

/** Lo guardado que corresponde a esta llegada, o `null` si hay que empezar de cero. */
export function leerVista<T>(clave: string): { v: T } | null {
  try {
    const crudo = sessionStorage.getItem(clave);
    if (crudo === null) return null;
    const g = JSON.parse(crudo, deTexto) as { s: string; v: T };
    const vale = hayEnlace() ? llegada.pop && g.s === window.location.search : llegada.recuperar;
    return vale ? { v: g.v } : null;
  } catch {
    return null;
  }
}

export function guardarVista(clave: string, valor: unknown) {
  try {
    sessionStorage.setItem(clave, JSON.stringify({ s: window.location.search, v: valor }, aTexto));
  } catch { /* sin almacenamiento: no se recuerda */ }
}
