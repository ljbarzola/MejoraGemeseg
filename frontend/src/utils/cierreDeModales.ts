/**
 * Cierre común de las ventanas (modales) de la app (2026-12-22). Se instala UNA vez en main.tsx, igual que
 * `overlayClickGuard`, y cubre las ~170 ventanas sin tocar cada una:
 *
 *  1. Esc cierra la ventana de encima. Las que ya manejaban Esc por su cuenta se cierran solas; este código solo actúa
 *     si, tras ese instante, la ventana sigue abierta.
 *  2. Si la persona escribió o cambió algo dentro de la ventana, un clic afuera (o Esc) NO la cierra de golpe: pide
 *     «¿Descartar lo que escribiste?» con el diálogo propio de la app (`DescartarCambiosGlobal`).
 *
 * El cierre se hace con un clic al fondo de la ventana (lo que cada una ya espera) y, si no cierra, con su botón «✕».
 * Una ventana que no se puede cerrar a propósito (sin clic afuera ni «✕») sigue igual. Para excluir un campo de la
 * detección de cambios (buscadores), marcarlo con `data-sin-cambios`; para excluir una ventana entera de Esc,
 * `data-sin-esc` en su `.modal-overlay`.
 */
export const EVENTO_DESCARTAR = 'gemeseg:descartar-cambios';

export interface DetalleDescartar {
  /** Cierra la ventana de todos modos (la persona eligió «Descartar»). */
  continuar: () => void;
}

const FONDO = '.modal-overlay';
let omitirFondo = false; // true mientras se hace el clic de cierre que ya fue autorizado
let dialogoAbierto = false;

export function marcarDialogoDescartar(abierto: boolean) {
  dialogoAbierto = abierto;
}

function ventanaDeArriba(): HTMLElement | null {
  const todas = Array.from(document.querySelectorAll<HTMLElement>(FONDO)).filter((e) => e.getClientRects().length > 0);
  return todas.length ? todas[todas.length - 1] : null;
}

function hayCambios(fondo: HTMLElement) {
  return fondo.dataset.sucio === '1';
}

function cerrarFondo(fondo: HTMLElement) {
  omitirFondo = true;
  try {
    fondo.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    fondo.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    // Si el clic al fondo no la cerró (esa ventana no cierra por fuera), se prueba con su «✕».
    if (fondo.isConnected) fondo.querySelector<HTMLElement>('.modal-close, [aria-label="Cerrar"]')?.click();
  } finally {
    omitirFondo = false;
  }
}

function pedirCierre(fondo: HTMLElement) {
  if (!hayCambios(fondo)) {
    cerrarFondo(fondo);
    return;
  }
  const detalle: DetalleDescartar = {
    continuar: () => {
      fondo.dataset.sucio = '';
      if (fondo.isConnected) cerrarFondo(fondo);
    },
  };
  window.dispatchEvent(new CustomEvent<DetalleDescartar>(EVENTO_DESCARTAR, { detail: detalle }));
}

export function installCierreDeModales() {
  let bajoElMouse: EventTarget | null = null;

  document.addEventListener('mousedown', (e) => { bajoElMouse = e.target; }, true);

  // Lo escrito o cambiado dentro de una ventana la marca como «con cambios».
  const marcar = (e: Event) => {
    const t = e.target;
    if (!(t instanceof HTMLElement)) return;
    if (!t.matches('input, textarea, select') || t.closest('[data-sin-cambios]')) return;
    if (t instanceof HTMLInputElement && (t.type === 'search' || t.type === 'file')) return;
    const fondo = t.closest<HTMLElement>(FONDO);
    if (fondo) fondo.dataset.sucio = '1';
  };
  document.addEventListener('input', marcar, true);
  document.addEventListener('change', marcar, true);

  // Clic afuera con cambios: se pregunta antes de cerrar. (El guard de overlayClickGuard ya descarta los clics que
  // no empezaron en el fondo; aquí se repite la comprobación para no depender del orden de registro.)
  document.addEventListener(
    'click',
    (e) => {
      if (omitirFondo) return;
      const t = e.target;
      if (!(t instanceof HTMLElement) || !t.matches(FONDO) || bajoElMouse !== t) return;
      if (!hayCambios(t) || t.dataset.sinEsc !== undefined) return;
      e.stopPropagation();
      e.preventDefault();
      pedirCierre(t);
    },
    true,
  );

  // Esc: cierra la ventana de encima si nadie más lo hizo.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || dialogoAbierto) return;
    const fondo = ventanaDeArriba();
    if (!fondo || fondo.dataset.sinEsc !== undefined) return;
    window.setTimeout(() => {
      if (fondo.isConnected && fondo === ventanaDeArriba()) pedirCierre(fondo);
    }, 0);
  });
}
