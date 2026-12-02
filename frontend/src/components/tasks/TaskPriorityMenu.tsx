import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { PRIORITY_LABELS, PRIORITY_COLORS } from '../../types/task';

const PRIORIDADES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;

/**
 * Insignia de prioridad de una tarea que, al hacer clic, abre un menú con las demás prioridades:
 * se cambia sin entrar a la tarea, guardar y salir. Igual que `TaskStatusMenu`, el padre decide
 * cómo guardar (`onChange`) y pinta el cambio al instante; si falla, vuelve a la prioridad anterior.
 *
 * El menú se pinta en el body (como RowActionsMenu): las tablas viven en un contenedor con scroll
 * propio y un menú absoluto quedaría recortado.
 */
export default function TaskPriorityMenu({
  priority,
  onChange,
  disabled,
  disabledTitle,
}: {
  priority: string;
  onChange: (nuevo: string) => void;
  disabled?: boolean;
  disabledTitle?: string;
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const color = PRIORITY_COLORS[priority] ?? '#6b7280';
  const etiqueta = PRIORITY_LABELS[priority] ?? priority;

  useLayoutEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    const place = () => {
      const btn = btnRef.current;
      const menu = menuRef.current;
      if (!btn || !menu) return;
      const rect = btn.getBoundingClientRect();
      const alto = menu.offsetHeight;
      const ancho = menu.offsetWidth;
      const hayEspacioAbajo = window.innerHeight - rect.bottom - 8 >= alto;
      const top = hayEspacioAbajo ? rect.bottom + 4 : Math.max(8, rect.top - 4 - alto);
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - ancho - 8));
      setCoords({ top, left });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', tecla);
    return () => {
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('keydown', tecla);
    };
  }, [open]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="status-badge task-status-btn"
        style={{ backgroundColor: color + '22', color }}
        disabled={disabled}
        title={disabled ? disabledTitle : 'Cambiar prioridad'}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setOpen((v) => !v);
        }}
      >
        <span className="priority-dot" style={{ backgroundColor: color }} aria-hidden />
        {etiqueta}
        {!disabled && <ChevronDown size={12} aria-hidden />}
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            className="task-status-menu"
            style={{ top: coords?.top ?? -9999, left: coords?.left ?? -9999, visibility: coords ? 'visible' : 'hidden' }}
            onClick={(e) => e.stopPropagation()}
          >
            {PRIORIDADES.map((p) => (
              <button
                key={p}
                type="button"
                role="menuitem"
                className="task-status-option"
                onClick={() => {
                  setOpen(false);
                  if (p !== priority) onChange(p);
                }}
              >
                <span className="status-dot" style={{ backgroundColor: PRIORITY_COLORS[p] }} />
                <span style={{ flex: 1 }}>{PRIORITY_LABELS[p]}</span>
                {p === priority && <Check size={14} aria-hidden />}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
