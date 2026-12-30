import { createContext, useCallback, useState } from 'react';
import type { FaltaFormulario } from './FaltaLista';

/** Cada `DateInput` con una fecha imposible o a medias se apunta aquí (con `null` se quita). Lo provee `FormModal`. */
export type RegistroFechas = (clave: string, falta: FaltaFormulario | null) => void;
export const RegistroFechasContext = createContext<RegistroFechas | null>(null);

/**
 * Para los formularios con botón propio (fuera de `FormModal`): envolver el formulario en
 * `<RegistroFechasContext.Provider value={fechas.registrar}>` y desactivar el botón con `fechas.hay`.
 * Sin esto una fecha opcional mal escrita llegaría vacía y se guardaría sin avisar.
 */
export function useFechasInvalidas() {
  const [malas, setMalas] = useState<Record<string, FaltaFormulario>>({});
  const registrar = useCallback<RegistroFechas>((clave, falta) => {
    setMalas((actual) => {
      const resto = { ...actual };
      delete resto[clave];
      return falta ? { ...resto, [clave]: falta } : resto;
    });
  }, []);
  return { malas, registrar, hay: Object.keys(malas).length > 0 };
}

/** Lo que falta del formulario más las fechas inválidas; la fecha inválida manda sobre un «Falta:» del mismo campo. */
export function conFechasInvalidas(faltan: FaltaFormulario[], fechas: Record<string, FaltaFormulario>): FaltaFormulario[] {
  const malas = Object.values(fechas);
  if (malas.length === 0) return faltan;
  const ids = new Set(malas.map((f) => f.id));
  return [...faltan.filter((f) => !ids.has(f.id)), ...malas];
}
