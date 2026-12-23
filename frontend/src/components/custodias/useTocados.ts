import { useCallback, useState } from 'react';

/**
 * «Validar al salir del campo» (2026-12-22): un campo muestra su error cuando la persona ya lo tocó y salió de él (o
 * intentó guardar), no mientras todavía lo está escribiendo. `visto(clave)` dice si ya toca mostrar el error de ese campo.
 */
export function useTocados() {
  const [tocados, setTocados] = useState<Record<string, boolean>>({});
  const [intentado, setIntentado] = useState(false);
  const tocar = useCallback((clave: string) => setTocados((t) => (t[clave] ? t : { ...t, [clave]: true })), []);
  const visto = (clave: string) => intentado || !!tocados[clave];
  return { tocar, visto, intentar: () => setIntentado(true) };
}
