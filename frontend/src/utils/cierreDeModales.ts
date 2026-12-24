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

/** Marca como «con cambios» la ventana que contiene a este elemento (para controles propios que no son un <input>). */
export function marcarCambiosEn(el: Element | null) {
  const fondo = el?.closest<HTMLElement>(FONDO);
  if (fondo) fondo.dataset.sucio = '1';
}

/** La ventana ya guardó lo escrito y sigue abierta: cerrarla no debe preguntar «¿Descartar?». */
export function limpiarCambiosEn(el: Element | null) {
  const fondo = el?.closest<HTMLElement>(FONDO);
  if (fondo) fondo.dataset.sucio = '';
}

/** Botones que cierran la ventana sin guardar: la «✕», «Cancelar» y «Cerrar» de su cabecera o de su pie. */
function esBotonDeCierre(btn: HTMLElement): boolean {
  if (btn.matches('.modal-close, [aria-label="Cerrar"]')) return true;
  if (!btn.closest('.modal-header, .modal-actions, .modal-footer')) return false;
  const texto = (btn.textContent ?? '').replace(/\s+/g, ' ').trim();
  return texto === 'Cancelar' || texto === 'Cerrar';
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

/** Esc dentro de un panel flotante (p. ej. el filtro de una columna, que se pinta fuera de la ventana) solo cierra ese panel. */
function esDePanelFlotante(t: EventTarget | null) {
  return t instanceof Element && !t.closest(FONDO) && !!t.closest('[role="dialog"]');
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

  // «✕», «Cancelar» y «Cerrar» con datos escritos: la misma pregunta que con el clic afuera. Si la persona elige
  // «Descartar», se repite el clic de ese mismo botón (así un «Cancelar» de un paso interno sigue haciendo lo suyo).
  document.addEventListener(
    'click',
    (e) => {
      if (omitirFondo) return;
      const t = e.target;
      // El clic puede caer en el ícono (un <svg>/<path> dentro del botón), que no es un HTMLElement.
      if (!(t instanceof Element)) return;
      const btn = t.closest<HTMLElement>('button');
      const fondo = btn?.closest<HTMLElement>(FONDO);
      if (!btn || !fondo || !esBotonDeCierre(btn) || !hayCambios(fondo) || fondo.dataset.sinEsc !== undefined) return;
      if (btn.hasAttribute('disabled')) return;
      e.stopPropagation();
      e.preventDefault();
      window.dispatchEvent(new CustomEvent<DetalleDescartar>(EVENTO_DESCARTAR, {
        detail: {
          continuar: () => {
            fondo.dataset.sucio = '';
            if (!btn.isConnected) return;
            omitirFondo = true;
            try { btn.click(); } finally { omitirFondo = false; }
          },
        },
      }));
    },
    true,
  );

  // Esc con cambios escritos: pregunta antes de que la ventana se cierre por su cuenta.
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || dialogoAbierto) return;
      // Esc dentro de una lista desplegada (selector, buscador) solo la cierra.
      if (e.target instanceof Element && e.target.closest('[aria-expanded="true"]')) return;
      if (esDePanelFlotante(e.target)) return;
      const fondo = ventanaDeArriba();
      if (!fondo || fondo.dataset.sinEsc !== undefined || !hayCambios(fondo)) return;
      e.stopPropagation();
      e.preventDefault();
      pedirCierre(fondo);
    },
    true,
  );

  // Esc: cierra la ventana de encima si nadie más lo hizo.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || dialogoAbierto) return;
    if (esDePanelFlotante(e.target)) return;
    if (e.target instanceof Element && e.target.closest('[aria-expanded="true"]')) return;
    const fondo = ventanaDeArriba();
    if (!fondo || fondo.dataset.sinEsc !== undefined) return;
    window.setTimeout(() => {
      if (fondo.isConnected && fondo === ventanaDeArriba()) pedirCierre(fondo);
    }, 0);
  });
}
