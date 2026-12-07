import type { ReactNode } from 'react';

/** Asterisco rojo de «obligatorio». */
export function Req() {
  return <span className="cp-req" aria-hidden="true"> *</span>;
}

/**
 * Un campo de la pantalla de campo: etiqueta (con asterisco si es obligatorio), el control, una ayuda corta y, si falla,
 * el mensaje DEBAJO del propio campo. `id` es el del control: así se le lleva la vista y el cursor (`irAlCampo`).
 * `aviso` es una duda en ámbar (un número que no parece de Ecuador, por ejemplo): nunca impide guardar.
 */
export default function Campo({ id, etiqueta, obligatorio, error, aviso, ayuda, children }: {
  id: string;
  etiqueta: ReactNode;
  obligatorio?: boolean;
  error?: string;
  aviso?: string | null;
  ayuda?: string;
  children: ReactNode;
}) {
  const dudoso = !error && !!aviso;
  return (
    <div className={`cp-campo${error ? ' cp-campo--error' : ''}${dudoso ? ' cp-campo--aviso' : ''}`}>
      <label htmlFor={id}>{etiqueta}{obligatorio && <Req />}</label>
      {children}
      {error ? <span className="cp-campo-error" role="alert">{error}</span>
        : dudoso ? <span className="cp-campo-aviso" role="status">{aviso}</span>
        : ayuda ? <span className="cp-campo-ayuda">{ayuda}</span> : null}
    </div>
  );
}
