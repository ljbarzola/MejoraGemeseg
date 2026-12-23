import { useEffect, useState } from 'react';

/** true cuando la pantalla es de celular (por defecto ≤ 700 px, el mismo corte de `.solo-movil` en general-ux.css). */
export function useEsMovil(maxAncho = 700): boolean {
  const consulta = `(max-width: ${maxAncho}px)`;
  const [es, setEs] = useState(() => typeof window !== 'undefined' && window.matchMedia(consulta).matches);
  useEffect(() => {
    const mq = window.matchMedia(consulta);
    const alCambiar = () => setEs(mq.matches);
    alCambiar();
    mq.addEventListener('change', alCambiar);
    return () => mq.removeEventListener('change', alCambiar);
  }, [consulta]);
  return es;
}
