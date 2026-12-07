import { useState } from 'react';
import type { InputHTMLAttributes } from 'react';
import { Eye, EyeOff } from 'lucide-react';

/**
 * Campo de contraseña con ojito para mostrar/ocultar lo escrito. Recibe los
 * mismos atributos que un <input> (value, onChange, autoComplete, className…);
 * el `type` lo maneja él. Pensado para ir dentro de un `.form-group`.
 * `nombreDato` es lo que se oculta o muestra, para el lector de pantalla y el tooltip («PIN», por defecto «contraseña»).
 * Si la pantalla necesita mostrarlo por su cuenta (p. ej. al generar un PIN), controla el ojito con `visible` y `onVisibleChange`.
 */
export default function PasswordInput(
  { nombreDato = 'contraseña', visible: visibleExterno, onVisibleChange, ...props }:
  Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { nombreDato?: string; visible?: boolean; onVisibleChange?: (v: boolean) => void },
) {
  const [visibleInterno, setVisibleInterno] = useState(false);
  const visible = visibleExterno ?? visibleInterno;
  const setVisible = (fn: (v: boolean) => boolean) => {
    const siguiente = fn(visible);
    setVisibleInterno(siguiente);
    onVisibleChange?.(siguiente);
  };
  return (
    <div className="password-field">
      <input {...props} type={visible ? 'text' : 'password'} />
      <button
        type="button"
        className="password-field-toggle"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? `Ocultar ${nombreDato}` : `Mostrar ${nombreDato}`}
        aria-pressed={visible}
        title={visible ? `Ocultar ${nombreDato}` : `Mostrar ${nombreDato}`}
      >
        {visible ? <EyeOff size={18} /> : <Eye size={18} />}
      </button>
    </div>
  );
}
