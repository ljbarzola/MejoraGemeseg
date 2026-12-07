/**
 * Lleva a la persona hasta un campo de un formulario (dentro de una ventana con desplazamiento o en la página):
 * lo centra en pantalla y, un instante después, le pone el cursor. Sirve para validar «mostrando exactamente qué
 * falta» (UX §2) en lugar de dejarla arriba con un mensaje general.
 *
 * `id` puede ser el de un `<input>`, `<select>` o `<textarea>`, o el de un contenedor (p. ej. un selector hecho de
 * varias piezas): en ese caso el cursor va al primer campo editable de dentro. Devuelve false si no existe.
 */
export function irAlCampo(id: string): boolean {
  const el = document.getElementById(id);
  if (!el) return false;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const objetivo = el.matches('input, select, textarea, button')
    ? el
    : el.querySelector<HTMLElement>(
        'input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])',
      );
  // El enfoque llega cuando el desplazamiento suave ya va avanzando; `preventScroll` evita que lo corte.
  window.setTimeout(() => objetivo?.focus({ preventScroll: true }), 350);
  return true;
}
