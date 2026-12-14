import type { ReactNode } from 'react';
import './ficha-persona.css';

/**
 * Nombre de una persona como enlace que abre su ficha (2026-12-14): cursor de mano y subrayado punteado, igual en RRHH, Operaciones,
 * Custodias y Contratación Pública. Es un botón (se alcanza con el teclado), no un enlace de navegación.
 */
export default function NombreFichaEnlace({
  children, onClick, title, disabled = false,
}: {
  children: ReactNode;
  onClick: () => void;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <button type="button" className="nombre-ficha-enlace truncate" onClick={onClick} disabled={disabled} title={title ?? 'Abrir la ficha de la persona'}>
      {children}
    </button>
  );
}
