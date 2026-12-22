import { useEffect, useState, type CSSProperties } from 'react';

/**
 * Hora en formato de 24 horas «HH:MM» (2026-12-22). Reemplaza al `<input type="time">` del navegador, que según el
 * equipo muestra «02:30 p. m.» y confunde. `value` y `onChange` usan el mismo texto «HH:MM» (o '' si está vacío).
 * Se puede escribir «1430» o «14:30»; al salir del campo se completa y, si no es una hora real, vuelve al último valor bueno.
 */
function normalizar(texto: string): string | null {
  const t = texto.trim();
  if (!t) return '';
  const m = /^(\d{1,2})[:.hH]?(\d{2})$/.exec(t.replace(/\s/g, ''));
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
}

export default function HoraInput({
  value, onChange, id, name, className, style, disabled,
}: {
  value: string;
  onChange: (hhmm: string) => void;
  id?: string;
  name?: string;
  className?: string;
  style?: CSSProperties;
  disabled?: boolean;
}) {
  const [texto, setTexto] = useState(value);
  const [malo, setMalo] = useState(false);
  useEffect(() => { setTexto(value); setMalo(false); }, [value]);

  function terminar() {
    const n = normalizar(texto);
    if (n === null) { setMalo(true); return; }
    setMalo(false);
    setTexto(n);
    if (n !== value) onChange(n);
  }

  return (
    <input
      id={id}
      name={name}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      maxLength={5}
      placeholder="HH:MM (24 h)"
      title="Hora en formato de 24 horas, por ejemplo 14:30"
      disabled={disabled}
      className={[className, malo ? 'input-error' : ''].filter(Boolean).join(' ') || undefined}
      style={{ maxWidth: 150, ...style }}
      value={texto}
      aria-invalid={malo || undefined}
      onChange={(e) => {
        const crudo = e.target.value.replace(/[^\d:.]/g, '');
        setTexto(crudo);
        setMalo(false);
        const n = normalizar(crudo);
        if (n !== null && crudo.length >= 4) onChange(n);
      }}
      onBlur={terminar}
    />
  );
}

export { normalizar as normalizarHora };
