import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { fijarLlegada } from '../../utils/memoriaVista';

// Va dentro del router y ANTES de las rutas: anota cómo se llegó a cada pantalla y repone el scroll al regresar.

interface Posicion { y: number; tablas: Record<number, [number, number]> }

const posiciones = new Map<string, Posicion>();
const TABLAS = '.tasks-table-wrapper';
const MENU = '.sidebar, [role="tablist"], .page-tabs';
let ultimoClic = { cuando: 0, menu: false, volver: false };

function anotarClic(e: MouseEvent) {
  const el = e.target instanceof Element ? e.target : null;
  if (!el) return;
  const boton = el.closest('a, button');
  ultimoClic = {
    cuando: Date.now(),
    menu: !!el.closest(MENU),
    volver: /volver|regresar/i.test(`${boton?.textContent ?? ''} ${boton?.getAttribute('aria-label') ?? ''}`),
  };
}

function anotarScroll(e: Event) {
  const ruta = window.location.pathname;
  const p = posiciones.get(ruta) ?? { y: 0, tablas: {} };
  if (e.target === document) p.y = window.scrollY;
  else if (e.target instanceof HTMLElement && e.target.matches(TABLAS)) {
    const i = Array.from(document.querySelectorAll(TABLAS)).indexOf(e.target);
    p.tablas[i] = [e.target.scrollTop, e.target.scrollLeft];
  } else return;
  posiciones.set(ruta, p);
}

/** Espera a que la lista vuelva a cargar (hasta 5 s) y la deja donde estaba. Si la persona mueve algo, se deja de insistir. */
function reponerScroll(meta: Posicion): () => void {
  const fin = Date.now() + 5000;
  let reloj = 0;
  const soltar = () => {
    window.clearInterval(reloj);
    for (const t of ['wheel', 'touchstart', 'mousedown', 'keydown']) window.removeEventListener(t, soltar);
  };
  for (const t of ['wheel', 'touchstart', 'mousedown', 'keydown']) window.addEventListener(t, soltar, { passive: true });
  const pendientes = new Set(Object.keys(meta.tablas).map(Number));
  let pagina = meta.y > 0;
  reloj = window.setInterval(() => {
    const tablas = document.querySelectorAll<HTMLElement>(TABLAS);
    for (const i of pendientes) {
      const w = tablas[i];
      const [top, left] = meta.tablas[i];
      if (!w || w.scrollHeight - w.clientHeight < top || w.scrollWidth - w.clientWidth < left) continue;
      w.scrollTop = top;
      w.scrollLeft = left;
      pendientes.delete(i);
    }
    if (pagina && document.documentElement.scrollHeight - window.innerHeight >= meta.y) {
      window.scrollTo(0, meta.y);
      pagina = false;
    }
    if ((!pagina && pendientes.size === 0) || Date.now() > fin) soltar();
  }, 100);
  return soltar;
}

export default function MemoriaVista() {
  const { pathname, key } = useLocation();
  const tipo = useNavigationType();
  const anterior = useRef<{ key: string; ruta: string } | null>(null);
  const meta = useRef<Posicion | null>(null);

  // En el render, no en un efecto: las pantallas leen lo guardado al montar, justo después.
  // La primera entrada del historial no trae clave propia («default»): por eso se mira también la ruta.
  if (anterior.current?.key !== key || anterior.current.ruta !== pathname) {
    const antes = anterior.current?.ruta;
    const reciente = Date.now() - ultimoClic.cuando < 2000;
    const pop = tipo === 'POP';
    const regreso = pop || (antes !== undefined && antes.startsWith(`${pathname}/`)) || (reciente && ultimoClic.volver);
    const menu = reciente && ultimoClic.menu && !pop;
    const mismaRuta = antes === pathname;
    fijarLlegada({ pop, regreso, recuperar: regreso || mismaRuta || menu, mismaRuta, menu, push: tipo === 'PUSH' });
    meta.current = null;
    if (antes !== pathname) {
      const guardada = posiciones.get(pathname);
      if (regreso && guardada) meta.current = { y: guardada.y, tablas: { ...guardada.tablas } };
      else posiciones.delete(pathname);
    }
    anterior.current = { key, ruta: pathname };
  }

  useEffect(() => {
    document.addEventListener('click', anotarClic, true);
    document.addEventListener('scroll', anotarScroll, true);
    return () => {
      document.removeEventListener('click', anotarClic, true);
      document.removeEventListener('scroll', anotarScroll, true);
    };
  }, []);

  useLayoutEffect(() => (meta.current ? reponerScroll(meta.current) : undefined), [pathname]);

  return null;
}
