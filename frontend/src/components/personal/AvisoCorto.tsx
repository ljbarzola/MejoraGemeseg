import { useId, useState, type ReactNode } from 'react';
import { Info } from 'lucide-react';

/**
 * Recuadro azul de ayuda con UNA frase y, si hace falta, un «Más información» que despliega el resto (2026-12-22).
 * Antes eran párrafos largos siempre abiertos; así lo esencial se lee de un vistazo y el detalle queda a un clic.
 */
export default function AvisoCorto({ children, detalle }: { children: ReactNode; detalle?: ReactNode }) {
  const [abierto, setAbierto] = useState(false);
  const id = useId();
  return (
    <div
      role="note"
      style={{
        background: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: '10px', padding: '8px 14px',
        margin: '12px 0', fontSize: '0.82rem', color: '#2a4365',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px 10px', flexWrap: 'wrap' }}>
        <Info size={15} aria-hidden="true" style={{ flex: 'none', color: '#2b6cb0' }} />
        <span>{children}</span>
        {detalle && (
          <button
            type="button"
            aria-expanded={abierto}
            aria-controls={id}
            onClick={() => setAbierto((v) => !v)}
            style={{ background: 'none', border: 'none', padding: 0, color: '#1d4ed8', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', fontSize: 'inherit' }}
          >
            {abierto ? 'Menos información' : 'Más información'}
          </button>
        )}
      </div>
      {detalle && abierto && (
        <div id={id} style={{ marginTop: '8px', lineHeight: 1.5 }}>{detalle}</div>
      )}
    </div>
  );
}
