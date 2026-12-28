import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const ANCHO = 280;

/**
 * Ícono con explicación visible al instante: sale al pasar el ratón, al enfocarlo con el teclado o al tocarlo. El `title` del
 * navegador tarda o no aparece sobre un dibujo; aquí el texto flota sobre toda la pantalla (no lo recorta la tabla).
 */
export default function PistaIcono({ texto, children }: { texto: string; children: ReactNode }) {
  const id = useId();
  const boton = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; arriba: boolean } | null>(null);

  const mostrar = () => {
    const r = boton.current?.getBoundingClientRect();
    if (!r) return;
    const arriba = r.bottom + 110 > window.innerHeight;
    setPos({ left: Math.max(8, Math.min(r.left - 8, window.innerWidth - ANCHO - 8)), top: arriba ? r.top - 8 : r.bottom + 8, arriba });
  };
  const ocultar = () => setPos(null);

  // La posición es fija: si la página o la tabla se desplazan, se cierra.
  useEffect(() => {
    if (!pos) return;
    window.addEventListener('scroll', ocultar, true);
    window.addEventListener('resize', ocultar);
    return () => { window.removeEventListener('scroll', ocultar, true); window.removeEventListener('resize', ocultar); };
  }, [pos]);

  return (
    <>
      <button
        ref={boton}
        type="button"
        className="pista-icono"
        aria-label={texto}
        aria-describedby={pos ? id : undefined}
        onMouseEnter={mostrar}
        onMouseLeave={ocultar}
        onFocus={mostrar}
        onBlur={ocultar}
        onClick={mostrar}
        onKeyDown={(e) => { if (e.key === 'Escape') ocultar(); }}
      >
        {children}
      </button>
      {pos && createPortal(
        <div
          id={id}
          role="tooltip"
          className="pista-flotante"
          style={{ left: pos.left, top: pos.top, width: ANCHO, transform: pos.arriba ? 'translateY(-100%)' : undefined }}
        >
          {texto}
        </div>,
        document.body,
      )}
    </>
  );
}
