import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check } from 'lucide-react';

/** Colores de uso común para marcas: se elige con un clic; para uno exacto se escribe su código al lado. */
const PALETA = [
  '#100F31', '#12375F', '#0B5394', '#1E40AF', '#2563EB', '#0E7490', '#047857', '#15803D',
  '#65A30D', '#CA8A04', '#EA580C', '#EE3B1B', '#DC2626', '#BE185D', '#7E22CE', '#4F46E5',
  '#1E293B', '#475569', '#94A3B8', '#E2E8F0', '#F8FAFC', '#FFFFFF', '#FEF3C7', '#DCFCE7',
];

interface Props {
  value: string;
  onChange: (hex: string) => void;
  /** Para bloquear el cambio (solo lectura): se llama en lugar de abrir la paleta. */
  onBloqueado?: (e: React.SyntheticEvent) => void;
  bloqueado?: boolean;
  'aria-label': string;
}

/** Selector de color propio (sin la ventana de color del navegador): una muestra que abre una paleta. */
export default function SelectorColor({ value, onChange, onBloqueado, bloqueado, 'aria-label': ariaLabel }: Props) {
  const [abierto, setAbierto] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const botonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const abrir = (e: React.SyntheticEvent) => {
    if (bloqueado) { onBloqueado?.(e); return; }
    const r = botonRef.current?.getBoundingClientRect();
    if (!r) return;
    const alto = 200;
    const top = r.bottom + 6 + alto > window.innerHeight ? Math.max(8, r.top - alto - 6) : r.bottom + 6;
    setPos({ top, left: Math.min(r.left, window.innerWidth - 232) });
    setAbierto(true);
  };

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !botonRef.current?.contains(t)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); setAbierto(false); botonRef.current?.focus(); }
    };
    const cerrar = () => setAbierto(false);
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla, true);
    window.addEventListener('resize', cerrar);
    // El desplazamiento que el propio navegador hace al enfocar el botón no debe cerrar la paleta recién abierta.
    const alDesplazar = window.setTimeout(() => window.addEventListener('scroll', cerrar, true), 250);
    return () => {
      window.clearTimeout(alDesplazar);
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('keydown', tecla, true);
      window.removeEventListener('scroll', cerrar, true);
      window.removeEventListener('resize', cerrar);
    };
  }, [abierto]);

  return (
    <>
      <button
        ref={botonRef}
        type="button"
        className="selector-color"
        aria-label={ariaLabel}
        aria-expanded={abierto}
        aria-haspopup="dialog"
        onClick={abrir}
      >
        <span className="selector-color-muestra" style={{ background: value }} />
      </button>
      {abierto && pos && createPortal(
        <div ref={panelRef} className="selector-color-panel" role="dialog" aria-label={ariaLabel} style={{ top: pos.top, left: pos.left }}>
          {PALETA.map((c) => {
            const elegido = c.toLowerCase() === value.toLowerCase();
            return (
              <button
                key={c}
                type="button"
                className={`selector-color-opcion${elegido ? ' elegido' : ''}`}
                style={{ background: c }}
                title={c}
                aria-label={c}
                onClick={() => { onChange(c); setAbierto(false); botonRef.current?.focus(); }}
              >
                {elegido && <Check size={14} aria-hidden="true" color={['#FFFFFF', '#F8FAFC', '#E2E8F0', '#FEF3C7', '#DCFCE7'].includes(c) ? '#1e293b' : '#fff'} />}
              </button>
            );
          })}
          <p className="selector-color-ayuda">¿Otro color? Escribe su código al lado.</p>
        </div>,
        document.body,
      )}
    </>
  );
}
