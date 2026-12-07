import { useCallback, useState } from 'react';

/**
 * Lleva la vista y el cursor al campo que falla: el aviso arriba de una hoja larga no lo ve quien ya bajó hasta el
 * botón. Busca por `id` (el del control o del bloque) y no hace nada si no lo encuentra.
 */
export function irAlCampo(id: string): void {
  const el = document.getElementById(id);
  if (!el) return;
  try { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch { /* navegador viejo */ }
  try { el.focus({ preventScroll: true }); } catch { /* no se puede enfocar */ }
}

export interface Fallo { id: string; mensaje: string }

/**
 * Errores por campo de un formulario del celular. `fallar` marca todos los campos que fallan, deja cada mensaje
 * debajo de su campo y lleva la vista al PRIMERO. `limpiar` quita el aviso de un campo cuando la persona lo toca.
 */
export function useErrores() {
  const [errores, setErrores] = useState<Record<string, string>>({});
  const limpiar = useCallback((id: string) => {
    setErrores((e) => {
      if (!e[id]) return e;
      const resto = { ...e };
      delete resto[id];
      return resto;
    });
  }, []);
  const limpiarTodos = useCallback(() => setErrores({}), []);
  /** Siempre devuelve false para poder escribir `return fallar([...])`. */
  const fallar = useCallback((lista: Fallo[], enfocar = true): false => {
    setErrores(Object.fromEntries(lista.map((f) => [f.id, f.mensaje])));
    if (enfocar && lista[0]) window.setTimeout(() => irAlCampo(lista[0].id), 30);
    return false;
  }, []);
  return { errores, limpiar, limpiarTodos, fallar };
}
