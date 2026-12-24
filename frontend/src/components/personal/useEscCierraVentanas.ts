import { useEffect } from 'react';

/**
 * Esc cierra la ventana de arriba en las pantallas de Recursos Humanos (2026-12-22). Antes solo algunas ventanas lo hacían.
 * No cierra «a la fuerza»: pulsa el botón de cerrar (✕) de la ventana más alta, así cada ventana sigue su propio camino
 * (por ejemplo, la pregunta «¿Descartar?» si había algo escrito). Una ventana sin ✕ (los avisos de confirmar) se cierra
 * como si se pulsara fuera de ella. Si hay un menú abierto (Columnas, acciones) o un desplegable, Esc cierra primero eso.
 */
export function useEscCierraVentanas() {
  useEffect(() => {
    // Se mira ANTES de que el menú o el filtro se cierren solos (fase de captura): si había uno abierto, ese Esc era suyo.
    let habiaAlgoAbierto = false;
    const antes = (e: KeyboardEvent) => {
      if (e.key === 'Escape') habiaAlgoAbierto = !!document.querySelector('[aria-haspopup][aria-expanded="true"], .cf-panel');
    };
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (habiaAlgoAbierto || document.querySelector('[role="menu"], [role="listbox"]')) return;
      // La de arriba es la de mayor capa (z-index); a igual capa, la última dibujada. Así un aviso de confirmar (capa 1100)
      // gana aunque en la página esté escrito antes que la ventana que lo abrió.
      let arriba: HTMLElement | undefined;
      let capaArriba = -Infinity;
      for (const v of Array.from(document.querySelectorAll<HTMLElement>('.modal-overlay'))) {
        const capa = parseInt(getComputedStyle(v).zIndex, 10) || 0;
        if (capa >= capaArriba) { arriba = v; capaArriba = capa; }
      }
      if (!arriba) return;
      const cerrar = arriba.querySelector<HTMLButtonElement>('.modal-close');
      if (cerrar) { if (!cerrar.disabled) cerrar.click(); return; }
      // El guard de clics de la app (overlayClickGuard) descarta un clic sobre el fondo que no empezó ahí: se simula la pulsación completa.
      arriba.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      arriba.click();
    };
    window.addEventListener('keydown', antes, true);
    window.addEventListener('keydown', alTeclear);
    return () => {
      window.removeEventListener('keydown', antes, true);
      window.removeEventListener('keydown', alTeclear);
    };
  }, []);
}
