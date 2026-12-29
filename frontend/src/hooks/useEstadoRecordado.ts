import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { claveDeVista, guardarVista, leerVista } from '../utils/memoriaVista';

/**
 * `useState` que se recuerda al volver a la pantalla (búsqueda, filtros, orden, página, pestaña). Ver `utils/memoriaVista.ts`.
 * `nombre` distingue los estados de una misma ruta. `recordar: false` para tablas dentro de una ventana (cada vez que
 * se abre puede ser de otra cosa).
 */
export function useEstadoRecordado<T>(
  nombre: string,
  inicial: T | (() => T),
  { recordar = true }: { recordar?: boolean } = {},
): [T, Dispatch<SetStateAction<T>>] {
  // La clave se fija al montar: si la URL cambia con la pantalla aún puesta, no se escribe en la de otra.
  const [clave] = useState(() => (recordar ? claveDeVista(nombre) : null));
  const [valor, setValor] = useState<T>(() => {
    const guardado = clave ? leerVista<T>(clave) : null;
    if (guardado) return guardado.v;
    return typeof inicial === 'function' ? (inicial as () => T)() : inicial;
  });
  const busqueda = window.location.search;
  useEffect(() => {
    if (clave && claveDeVista(nombre) === clave) guardarVista(clave, valor);
  }, [clave, nombre, valor, busqueda]);
  return [valor, setValor];
}
