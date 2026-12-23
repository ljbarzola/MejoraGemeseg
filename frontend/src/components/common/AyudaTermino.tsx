import { useEffect, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';

/**
 * Signo de pregunta junto a una palabra técnica («plantilla», «tenencia», «CUR»…): al pulsarlo (o pasar el ratón / el dedo) explica en
 * una o dos frases, en tono de oficina, qué significa. Se cierra al tocar fuera o con Esc. No va dentro de otro botón: en tarjetas que
 * ya son un botón, la explicación va en el `title` del texto.
 */
export default function AyudaTermino({ termino, texto }: { termino: string; texto: string }) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setAbierto(false); } };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', esc, true);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', esc, true); };
  }, [abierto]);

  return (
    <span ref={caja} style={{ position: 'relative', display: 'inline-flex', verticalAlign: 'middle', marginLeft: 4 }}>
      <button
        type="button"
        aria-label={`Qué significa «${termino}»`}
        aria-expanded={abierto}
        title={texto}
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); setAbierto((v) => !v); }}
        style={{ border: 'none', background: 'none', padding: 0, margin: 0, cursor: 'help', color: '#718096', display: 'inline-flex', lineHeight: 1 }}
      >
        <HelpCircle size={14} aria-hidden />
      </button>
      {abierto && (
        <span
          role="tooltip"
          style={{ position: 'absolute', zIndex: 60, top: '100%', left: -8, marginTop: 6, width: 260, maxWidth: '70vw', background: '#1a365d', color: '#fff', borderRadius: 8, padding: '8px 10px', fontSize: '0.78rem', fontWeight: 400, lineHeight: 1.45, boxShadow: '0 8px 24px rgba(0,0,0,.2)', textTransform: 'none', letterSpacing: 'normal', textAlign: 'left' }}
        >
          <strong style={{ display: 'block', marginBottom: 2 }}>{termino}</strong>
          {texto}
        </span>
      )}
    </span>
  );
}
