import { useEffect, useState } from 'react';

/**
 * ¿Pantalla de celular (hasta 640 px de ancho)? Las tablas de listado se dibujan como tarjetas (una por fila) en vez de
 * columnas diminutas: ver `styles/lista-tarjetas.css`. Es el mismo criterio que usan las tablas de Cacao.
 */
export function useEsCelular(): boolean {
  const consulta = '(max-width: 640px)';
  const [es, setEs] = useState(() => typeof window !== 'undefined' && window.matchMedia(consulta).matches);
  useEffect(() => {
    const mq = window.matchMedia(consulta);
    const cambio = () => setEs(mq.matches);
    mq.addEventListener('change', cambio);
    return () => mq.removeEventListener('change', cambio);
  }, []);
  return es;
}
