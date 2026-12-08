import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

/**
 * Las hojas y paneles se pintan en document.body (con las variables de la app del guardia): si se quedaran dentro de la barra
 * inferior (que tiene `transform`), `position: fixed` se pegaría a la barra y no a la pantalla, y los botones quedarían fuera.
 */
function EnCapa({ children }: { children: ReactNode }) {
  return createPortal(<div className="gd-raiz gd-capa">{children}</div>, document.body);
}

/**
 * Hoja que sube desde abajo (formularios de la app del guardia). El error se pinta arriba del contenido y, como la
 * hoja tiene scroll, se lleva a la vista cada vez que cambia (si no, el guardia que bajó al botón cree que no pasó nada).
 */
export function Hoja({
  titulo, onCerrar, error, children, pie, testId,
}: {
  titulo: string;
  onCerrar: () => void;
  error?: string;
  children: ReactNode;
  pie?: ReactNode;
  testId?: string;
}) {
  const errorRef = useRef<HTMLDivElement>(null);
  const hojaRef = useRef<HTMLDivElement>(null);
  const cerrarRef = useRef(onCerrar);
  cerrarRef.current = onCerrar;

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  useEffect(() => {
    hojaRef.current?.focus();
    const alTecla = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrarRef.current(); };
    document.addEventListener('keydown', alTecla);
    const antes = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', alTecla); document.body.style.overflow = antes; };
  }, []);

  return (
    <EnCapa>
    <div className="gd-velo" role="presentation">
      <div className="gd-hoja" role="dialog" aria-modal="true" aria-label={titulo} tabIndex={-1} ref={hojaRef} data-testid={testId}>
        <header className="gd-hoja-cab">
          <h2 className="gd-hoja-titulo">{titulo}</h2>
          <button type="button" className="gd-icono-btn" aria-label="Cerrar" onClick={onCerrar}><X size={24} /></button>
        </header>
        <div className="gd-hoja-cuerpo">
          {error && <div ref={errorRef} className="gd-msg gd-msg--error" role="alert">{error}</div>}
          {children}
        </div>
        {pie && <footer className="gd-hoja-pie">{pie}</footer>}
      </div>
    </div>
    </EnCapa>
  );
}

/** Panel corto centrado para confirmar (reemplaza a `window.confirm`). */
export function Panel({
  titulo, children, acciones, tono = 'normal', onCerrar,
}: {
  titulo: string;
  children?: ReactNode;
  acciones: ReactNode;
  tono?: 'normal' | 'alerta';
  onCerrar?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cerrarRef = useRef(onCerrar);
  cerrarRef.current = onCerrar;
  useEffect(() => {
    ref.current?.focus();
    const alTecla = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrarRef.current?.(); };
    document.addEventListener('keydown', alTecla);
    return () => document.removeEventListener('keydown', alTecla);
  }, []);
  return (
    <EnCapa>
    <div className="gd-velo gd-velo--centro" role="presentation">
      <div className={`gd-panel${tono === 'alerta' ? ' gd-panel--alerta' : ''}`} role="alertdialog" aria-modal="true" aria-label={titulo} tabIndex={-1} ref={ref}>
        <h2 className="gd-panel-titulo">{titulo}</h2>
        {children}
        <div className="gd-panel-acciones">{acciones}</div>
      </div>
    </div>
    </EnCapa>
  );
}

/** Etiqueta + campo. */
export function Campo({ id, etiqueta, children, opcional, error }: { id: string; etiqueta: string; children: ReactNode; opcional?: boolean; error?: string }) {
  return (
    <div className="gd-campo">
      <label htmlFor={id} className="gd-etiqueta">
        {etiqueta}
        {opcional && <span className="gd-opcional"> (opcional)</span>}
      </label>
      {children}
      {error && <p className="gd-campo-error">{error}</p>}
    </div>
  );
}
