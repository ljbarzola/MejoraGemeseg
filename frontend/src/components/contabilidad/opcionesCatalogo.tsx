import { Fragment } from 'react';

/** Sustento tributario: primero los de uso diario (01 y 02), luego el resto. Nunca se elige solo (cambia el IVA por pagar). */
export function opcionesSustento(sustentos: Record<string, string>) {
  const frecuentes = ['01', '02'].filter((k) => sustentos[k]);
  const otros = Object.keys(sustentos).filter((k) => !frecuentes.includes(k));
  return (
    <Fragment>
      <optgroup label="Los más usados">
        {frecuentes.map((k) => <option key={k} value={k}>{`${k} · ${sustentos[k]}`}</option>)}
      </optgroup>
      <optgroup label="Otros casos">
        {otros.map((k) => <option key={k} value={k}>{`${k} · ${sustentos[k]}`}</option>)}
      </optgroup>
    </Fragment>
  );
}

/** Tipos de comprobante para elegir. «99 · Sin comprobante (cargo del banco)» lo crea solo Conciliación: no se ofrece, salvo al editar uno que ya lo es. */
export const tiposElegibles = (tipos: Record<string, string>, actual?: string) =>
  Object.entries(tipos).filter(([k]) => k !== '99' || actual === '99');
