import { useEffect, useRef } from 'react';

/**
 * Aviso ámbar dentro del formulario cuando el peso o el precio están muy fuera de lo habitual (ronda 11): no bloquea,
 * pregunta «¿Seguro?» y deja elegir entre guardar igual o revisar. Los umbrales viven en `../limites.ts`.
 * Se trae a la vista solo, porque la persona suele estar abajo, en el botón.
 */
export function AvisoValorInusual({ mensaje, guardando, onConfirmar, onRevisar, textoConfirmar = 'Sí, está bien: guardar' }: {
  mensaje: string; guardando?: boolean; onConfirmar: () => void; onRevisar: () => void; textoConfirmar?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [mensaje]);
  return (
    <div ref={ref} className="cc-aviso cc-aviso--inusual" role="alert">
      <strong>Valor fuera de lo habitual</strong>
      <span style={{ flex: '1 1 100%' }}>{mensaje}</span>
      <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
        <button type="button" className="auth-btn" disabled={guardando} onClick={onConfirmar}>{guardando ? 'Guardando…' : textoConfirmar}</button>
        <button type="button" className="btn-secondary" disabled={guardando} onClick={onRevisar}>Revisar</button>
      </span>
    </div>
  );
}
