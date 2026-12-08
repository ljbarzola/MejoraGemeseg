import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { MessageSquare, MessageSquareWarning } from 'lucide-react';

export type TonoNovedad = 'gris' | 'ambar' | 'rojo';

const ANCHO_GLOBO = 300;
const MARGEN = 8;

/**
 * Ícono de novedad de un puesto (Operaciones › Resumen › Hoy): gris si no hay nada nuevo, ámbar si hay novedad y rojo solo
 * si hay alerta de pánico. El detalle sale en un globo al pasar el ratón, al tocarlo (celular) o con Enter (teclado).
 * El globo se pinta en el `<body>` con `position: fixed` y se acomoda para no cortarse con el borde de la pantalla (UX §26).
 */
export default function NovedadGlobo({
  tono,
  ariaLabel,
  textoMovil,
  children,
}: {
  tono: TonoNovedad;
  ariaLabel: string;
  /** Texto corto al lado del ícono; solo se ve en el celular, donde la fila es una tarjeta. */
  textoMovil: string;
  children: ReactNode;
}) {
  const id = useId();
  const botonRef = useRef<HTMLButtonElement>(null);
  const globoRef = useRef<HTMLDivElement>(null);
  const [encima, setEncima] = useState(false);
  const [fijo, setFijo] = useState(false);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const visible = encima || fijo;
  const Icono = tono === 'gris' ? MessageSquare : MessageSquareWarning;

  const colocar = () => {
    const b = botonRef.current;
    const g = globoRef.current;
    if (!b || !g) return;
    const r = b.getBoundingClientRect();
    const ancho = Math.min(ANCHO_GLOBO, window.innerWidth - MARGEN * 2);
    const alto = g.offsetHeight;
    let left = r.left + r.width / 2 - ancho / 2;
    left = Math.max(MARGEN, Math.min(left, window.innerWidth - ancho - MARGEN));
    // Debajo del ícono si cabe; si no, encima.
    const cabeAbajo = r.bottom + 8 + alto <= window.innerHeight - MARGEN;
    const top = cabeAbajo ? r.bottom + 8 : Math.max(MARGEN, r.top - 8 - alto);
    setPos({ left, top });
  };

  useLayoutEffect(() => {
    if (!visible) { setPos(null); return; }
    colocar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, children]);

  useEffect(() => {
    if (!visible) return;
    const reubicar = () => colocar();
    window.addEventListener('scroll', reubicar, true);
    window.addEventListener('resize', reubicar);
    return () => {
      window.removeEventListener('scroll', reubicar, true);
      window.removeEventListener('resize', reubicar);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Fijado con un toque: se cierra con Escape o tocando fuera.
  useEffect(() => {
    if (!fijo) return;
    const fuera = (e: PointerEvent) => {
      const t = e.target as Node;
      if (botonRef.current?.contains(t) || globoRef.current?.contains(t)) return;
      setFijo(false);
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { setFijo(false); botonRef.current?.focus(); } };
    document.addEventListener('pointerdown', fuera);
    document.addEventListener('keydown', tecla);
    return () => { document.removeEventListener('pointerdown', fuera); document.removeEventListener('keydown', tecla); };
  }, [fijo]);

  return (
    <>
      <button
        ref={botonRef}
        type="button"
        className={`ph-novedad ph-novedad--${tono}`}
        aria-label={ariaLabel}
        aria-expanded={fijo}
        aria-describedby={visible ? id : undefined}
        data-testid="guardia-hoy-ultima"
        onClick={() => setFijo((v) => !v)}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') setEncima(true); }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') setEncima(false); }}
      >
        <Icono size={16} aria-hidden />
        <span className="ph-novedad-movil">{textoMovil}</span>
      </button>
      {visible && createPortal(
        <div
          ref={globoRef}
          id={id}
          role="tooltip"
          className={`ph-globo ph-globo--${tono}`}
          style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, width: Math.min(ANCHO_GLOBO, window.innerWidth - MARGEN * 2), visibility: pos ? 'visible' : 'hidden' }}
        >
          {children}
        </div>,
        document.body,
      )}
    </>
  );
}
