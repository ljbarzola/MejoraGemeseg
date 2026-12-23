import { useEffect } from 'react';

/**
 * Regla de los formularios de Cacao (2026-12-22, ronda 11): al intentar guardar con errores, la vista va al PRIMER campo
 * con error y le pone el cursor. Antes la persona veía el botón apagado y el error quedaba fuera de pantalla, más arriba o
 * más abajo dentro de la ventana con desplazamiento.
 *
 * Cómo se usa: cada formulario de Cacao llama `useIrAlPrimerError()` una vez (en el componente que pinta la ventana o en su
 * página). No hay que pasarle nada: mira la ventana que está encima, busca el primer campo marcado con error y lo trae.
 *
 * Qué cuenta como «intentar guardar»:
 *  · pulsar el botón principal cuando está apagado (porque hay algo por corregir) o tocarlo en el celular;
 *  · pulsar Enter dentro de un campo mientras el botón está apagado.
 *
 * Qué cuenta como «campo con error» (en este orden de búsqueda, el primero que aparezca en la pantalla):
 *  · `[aria-invalid="true"]`, `.cc-campo-error`, `.input-error` (el campo mismo) o `.field-error` (el texto bajo el campo).
 *  · Si no hay ninguno marcado pero «Falta: …» lista algo obligatorio vacío, se pulsa el primer nombre de la lista, que ya
 *    sabe llevar hasta su campo.
 */

const MARCAS_DE_ERROR = '[aria-invalid="true"], .cc-campo-error, .input-error, .field-error';
const CAMPOS = 'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])';

const esVisible = (el: HTMLElement) => el.getClientRects().length > 0;

/** El campo que hay que mirar a partir de lo que marca el error (el campo mismo o el texto de error bajo él). */
function campoDe(marca: HTMLElement): HTMLElement {
  if (marca.matches('input, select, textarea')) return marca;
  const contenedor = marca.closest<HTMLElement>('.form-group, .cc-filas, .form-row') ?? marca.parentElement;
  const propio = contenedor?.querySelector<HTMLElement>('input.input-error, [aria-invalid="true"], .cc-campo-error');
  return propio ?? contenedor?.querySelector<HTMLElement>(CAMPOS) ?? marca;
}

/** Lleva la vista al primer campo con error de la ventana (o de `raiz`) y le pone el cursor. Devuelve false si no hay nada que mostrar. */
export function irAlPrimerError(raiz?: ParentNode | null): boolean {
  const base: ParentNode | null = raiz ?? Array.from(document.querySelectorAll<HTMLElement>('.modal')).pop() ?? document;
  const marca = Array.from(base.querySelectorAll<HTMLElement>(MARCAS_DE_ERROR)).find(esVisible);
  if (marca) {
    const campo = campoDe(marca);
    campo.scrollIntoView({ behavior: 'smooth', block: 'center' });
    // El cursor llega cuando el desplazamiento suave ya va avanzando; `preventScroll` evita que lo corte.
    window.setTimeout(() => {
      if (campo.matches(CAMPOS)) campo.focus({ preventScroll: true });
      else campo.querySelector<HTMLElement>(CAMPOS)?.focus({ preventScroll: true });
    }, 350);
    return true;
  }
  // Nada marcado en rojo: lo que falta es un dato obligatorio vacío; «Falta: …» sabe llevar hasta él.
  const falta = Array.from(base.querySelectorAll<HTMLElement>('.form-falta-item')).find(esVisible);
  if (falta) { falta.click(); return true; }
  return false;
}

/** El botón principal de la ventana, si está apagado (hay algo por corregir). */
const botonApagado = (ventana: Element | null) => ventana?.querySelector<HTMLButtonElement>('.modal-actions button[type="submit"]:disabled') ?? null;

// Un solo par de oyentes para toda la aplicación, aunque varios formularios llamen al hook a la vez.
let usuarios = 0;
let quitar: (() => void) | null = null;

function instalar() {
  const alTeclear = (e: KeyboardEvent) => {
    if (e.key !== 'Enter' || e.defaultPrevented) return;
    const t = e.target as HTMLElement | null;
    if (!t || !t.matches('input:not([type="checkbox"]):not([type="radio"]):not([type="button"]), select')) return;
    const ventana = t.closest('.modal');
    if (botonApagado(ventana)) irAlPrimerError(ventana);
  };
  // Un botón apagado no avisa del toque en todos los navegadores: se mira con el puntero y se comprueba si cayó encima de él.
  const alPulsar = (e: PointerEvent) => {
    const t = e.target as HTMLElement | null;
    const ventana = t?.closest?.('.modal') ?? null;
    const boton = botonApagado(ventana);
    if (!boton) return;
    const r = boton.getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) irAlPrimerError(ventana);
  };
  document.addEventListener('keydown', alTeclear, true);
  document.addEventListener('pointerdown', alPulsar, true);
  return () => {
    document.removeEventListener('keydown', alTeclear, true);
    document.removeEventListener('pointerdown', alPulsar, true);
  };
}

/** Úsalo una vez en cada formulario de Cacao: ver el comentario del archivo. */
export function useIrAlPrimerError() {
  useEffect(() => {
    if (usuarios === 0) quitar = instalar();
    usuarios += 1;
    return () => {
      usuarios -= 1;
      if (usuarios === 0) { quitar?.(); quitar = null; }
    };
  }, []);
}
