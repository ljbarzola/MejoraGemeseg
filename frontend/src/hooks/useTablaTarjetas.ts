import { useEffect, useRef } from 'react';

/**
 * En el celular las tablas de Contabilidad se ven como tarjetas (una por fila). Para eso cada celda necesita saber el
 * nombre de su columna: se copia del encabezado en cada pintado. Uso: `<div className="tasks-table-wrapper tabla-tarjetas" ref={ref}>`.
 */
export function useTablaTarjetas() {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const cont = ref.current;
    if (!cont) return;
    const etiquetas = Array.from(cont.querySelectorAll('thead th')).map((th) => {
      const clon = th.cloneNode(true) as HTMLElement;
      clon.querySelectorAll('button, .visually-hidden, svg').forEach((n) => n.remove());
      return (clon.textContent ?? '').replace(/\s+/g, ' ').trim();
    });
    cont.querySelectorAll('tbody tr').forEach((tr) => {
      Array.from(tr.children).forEach((td, i) => {
        if (td instanceof HTMLElement && etiquetas[i] !== undefined && td.dataset.label !== etiquetas[i]) td.dataset.label = etiquetas[i];
      });
    });
  });
  return ref;
}
