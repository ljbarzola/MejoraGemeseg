import { useEffect } from 'react';

/**
 * Esc cierra la ventana de arriba en las pantallas de Recursos Humanos (2026-12-22). Antes solo algunas ventanas lo hacían.
 * No cierra «a la fuerza»: pulsa el botón de cerrar (✕) de la ventana más alta, así cada ventana sigue su propio camino
 * (por ejemplo, la pregunta «¿Descartar?» si había algo escrito). Una ventana sin ✕ (los avisos de confirmar) se cierra
 * como si se pulsara fuera de ella. Si hay un menú abierto (Columnas, acciones) o un desplegable, Esc cierra primero eso.
 */
export function useEscCierraVentanas() {
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (document.querySelector('[role="menu"], [role="listbox"]')) return;
      const ventanas = document.querySelectorAll<HTMLElement>('.modal-overlay');
      const arriba = ventanas[ventanas.length - 1];
      if (!arriba) return;
      const cerrar = arriba.querySelector<HTMLButtonElement>('.modal-close');
      if (cerrar) { if (!cerrar.disabled) cerrar.click(); return; }
      arriba.click();
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, []);
}
