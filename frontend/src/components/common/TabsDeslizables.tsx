import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import './tabsDeslizables.css';

/**
 * Pestañas en UNA sola línea (2026-12-23). En el celular (≤ 768 px) las pestañas no se apilan en tres filas: se desplazan
 * de lado, con el nombre completo, y un degradado con una flecha en el borde avisa que hay más hacia ese lado. Al entrar
 * (o al cambiar de pestaña) la elegida se centra sola. En pantalla ancha no hace nada: el envoltorio es `display: contents`
 * y las pestañas se ven exactamente como antes.
 *
 * <PageTabs> ya lo usa por dentro: no hace falta envolverlo. Se exporta para quien arme pestañas a mano.
 */
export default function TabsDeslizables({ children, style }: { children: ReactNode; style?: CSSProperties }) {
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

  // La pestaña elegida queda a la vista (centrada) al entrar y cada vez que cambia. Se mueve solo la franja, nunca la página.
  useEffect(() => {
    const el = caja.current;
    const activa = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!el || !activa || el.scrollWidth <= el.clientWidth) return;
    const izq = activa.offsetLeft - el.offsetLeft;
    el.scrollLeft = Math.max(0, izq - (el.clientWidth - activa.offsetWidth) / 2);
    medir();
  });

  return (
    <div className="tabs-desliz" style={style}>
      <div className="tabs-desliz-franja" ref={caja}>{children}</div>
      {masIzq && <span className="tabs-desliz-borde tabs-desliz-borde--izq" aria-hidden="true"><ChevronLeft size={18} /></span>}
      {masDer && <span className="tabs-desliz-borde tabs-desliz-borde--der" aria-hidden="true"><ChevronRight size={18} /></span>}
    </div>
  );
}
