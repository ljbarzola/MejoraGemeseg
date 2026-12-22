import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import '../listas/listas.css';

/**
 * Las pestañas en una sola línea: en el celular se desplazan de lado, y un degradado con una flecha en el borde avisa
 * que hay más pestañas hacia ese lado (2026-12-22). En pantalla ancha no se nota.
 */
export default function TabsDeslizables({ children, style }: { children: ReactNode; style?: React.CSSProperties }) {
  const caja = useRef<HTMLDivElement>(null);
  const [masIzq, setMasIzq] = useState(false);
  const [masDer, setMasDer] = useState(false);

  const medir = useCallback(() => {
    const el = caja.current;
    if (!el) return;
    setMasIzq(el.scrollLeft > 4);
    setMasDer(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    medir();
    const el = caja.current;
    if (!el) return undefined;
    el.addEventListener('scroll', medir, { passive: true });
    window.addEventListener('resize', medir);
    const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(medir) : null;
    obs?.observe(el);
    return () => { el.removeEventListener('scroll', medir); window.removeEventListener('resize', medir); obs?.disconnect(); };
  }, [medir]);

  return (
    <div className="tabs-desliz" style={style}>
      <div className="tabs-una-linea" ref={caja} style={{ marginBottom: 0 }}>{children}</div>
      {masIzq && <span className="tabs-desliz-borde tabs-desliz-borde--izq" aria-hidden="true"><ChevronLeft size={18} /></span>}
      {masDer && <span className="tabs-desliz-borde tabs-desliz-borde--der" aria-hidden="true"><ChevronRight size={18} /></span>}
    </div>
  );
}
