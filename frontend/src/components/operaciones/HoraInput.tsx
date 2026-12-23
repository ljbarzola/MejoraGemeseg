import type { CSSProperties } from 'react';

/** Pone los dos puntos sola mientras se escribe: «0700» → «07:00». */
export const horaEscrita = (v: string): string => {
  const d = v.replace(/\D/g, '').slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
};

export const HORA_VALIDA = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Hora en formato de 24 horas (HH:MM) escrita a mano. Reemplaza al reloj nativo del navegador, que sale con «AM/PM» según el
 * idioma del equipo (revisión de Operaciones, 2026-12-22). Mientras se escribe se arma sola con los dos puntos; una hora
 * incompleta o imposible se marca en rojo.
 */
export default function HoraInput({
  value, onChange, disabled, style, id, ariaLabel, placeholder = '07:00',
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  style?: CSSProperties;
  id?: string;
  ariaLabel?: string;
  placeholder?: string;
}) {
  const mala = value !== '' && !HORA_VALIDA.test(value);
  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      maxLength={5}
      autoComplete="off"
      placeholder={placeholder}
      value={value}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-invalid={mala || undefined}
      title={mala ? 'Escribe la hora completa en formato de 24 horas, por ejemplo 07:00 o 19:30.' : 'Formato de 24 horas (HH:MM)'}
      className={mala ? 'input-error' : undefined}
      onChange={(e) => onChange(horaEscrita(e.target.value))}
      style={{ width: 78, textAlign: 'center', ...style }}
    />
  );
}
