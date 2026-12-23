import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './ayuda-termino.css';

/**
 * «?» junto a un término técnico (ATS, CUR, sustento tributario, «Sin IVA»…) con su explicación corta. Se abre al pasar el
 * mouse, al enfocarlo con el teclado y al TOCARLO (en el celular no existe el «pasar el mouse»); se cierra al tocar fuera o con Esc.
 *
 *   <label>Sustento tributario <AyudaTermino titulo="Sustento tributario">Para qué sirve este comprobante ante el SRI…</AyudaTermino></label>
 */
export default function AyudaTermino({ titulo, children }: { titulo: string; children: ReactNode }) {
  const [abierta, setAbierta] = useState(false);
  const [fijada, setFijada] = useState(false); // abierta con un toque o clic: no se cierra al salir el mouse
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const globo = useRef<HTMLDivElement>(null);
  const id = useId();

  useLayoutEffect(() => {
    if (!abierta) return;
    const r = boton.current?.getBoundingClientRect();
    if (!r) return;
    const ancho = Math.min(320, window.innerWidth - 24);
    const left = Math.min(Math.max(12, r.left + r.width / 2 - ancho / 2), window.innerWidth - ancho - 12);
    setPos({ left, top: r.bottom + 8 });
  }, [abierta]);
  // Si no cabe debajo, el globo pasa arriba del botón.
  useLayoutEffect(() => {
    if (!abierta || !pos || !globo.current || !boton.current) return;
    const alto = globo.current.offsetHeight;
    const r = boton.current.getBoundingClientRect();
    if (pos.top + alto > window.innerHeight - 8 && r.top - alto - 8 > 8) setPos((p) => (p ? { ...p, top: r.top - alto - 8 } : p));
  }, [abierta, pos]);
  useEffect(() => {
    if (!abierta) return;
    const fuera = (e: Event) => {
      const t = e.target as Node;
      if (boton.current?.contains(t) || globo.current?.contains(t)) return;
      setAbierta(false); setFijada(false);
    };
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setAbierta(false); setFijada(false); } };
    const cerrar = () => { setAbierta(false); setFijada(false); };
    document.addEventListener('pointerdown', fuera);
    document.addEventListener('keydown', tecla, true);
    window.addEventListener('scroll', cerrar, true);
    return () => {
      document.removeEventListener('pointerdown', fuera);
      document.removeEventListener('keydown', tecla, true);
      window.removeEventListener('scroll', cerrar, true);
    };
  }, [abierta]);

  return (
    <span className="ayuda-termino">
      <button
        ref={boton} type="button" className="ayuda-termino-btn" aria-label={`Qué significa: ${titulo}`} aria-expanded={abierta} aria-describedby={abierta ? id : undefined}
        onMouseEnter={() => setAbierta(true)} onMouseLeave={() => { if (!fijada) setAbierta(false); }}
        onFocus={() => setAbierta(true)} onBlur={() => { if (!fijada) setAbierta(false); }}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); if (abierta && fijada) { setAbierta(false); setFijada(false); } else { setAbierta(true); setFijada(true); } }}
      >?</button>
      {abierta && pos && createPortal(
        <div ref={globo} id={id} role="tooltip" className="ayuda-termino-pop" style={{ left: pos.left, top: pos.top }}><strong>{titulo}.</strong> {children}</div>,
        document.body,
      )}
    </span>
  );
}
