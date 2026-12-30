import { Fragment, useState, useRef, useEffect, useLayoutEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, MoreHorizontal } from 'lucide-react';

export interface RowAction {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
  /** Rojo, para acciones destructivas (eliminar). */
  danger?: boolean;
  /** Texto de ayuda bajo la etiqueta, para acciones cuyo efecto no es obvio. */
  hint?: string;
  disabled?: boolean;
  /** Línea fina antes de esta acción: separa las acciones que se deshacen de las que no (Eliminar / Anular). */
  separadorAntes?: boolean;
  /** Título pequeño que abre un bloque del menú (ej. «Configuración»). Se pone en la primera acción de cada bloque. */
  grupo?: string;
}

/**
 * Menú compacto de acciones secundarias de una fila.
 *
 * Existe porque una fila con cuatro o cinco botones sueltos deja de leerse:
 * no se distingue la acción principal de las ocasionales, y la columna crece
 * hasta empujar el resto de la tabla. Aquí la pantalla deja visible solo su
 * acción principal y mete las demás detrás de este botón.
 *
 * Se cierra al hacer clic fuera o con Escape, y devuelve el foco al botón,
 * para que también funcione con teclado.
 */
export default function RowActionsMenu({
  actions,
  label = 'Más acciones',
  boton,
  nota,
}: {
  actions: RowAction[];
  /** Aviso corto arriba del menú (ej. por qué hay acciones apagadas). */
  nota?: string;
  label?: string;
  /**
   * Por defecto el menú se abre con el botón «⋯». Con `boton` se abre con un botón con texto y una flecha
   * (ej. «Nuevo documento ▾» en el encabezado de Documentación, con sus dos formas de crear uno).
   * `className` es el del botón: `auth-btn` para el principal, `btn-secondary` por defecto.
   */
  boton?: { texto: ReactNode; className?: string; title?: string };
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; maxHeight: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // La tabla vive en un contenedor con overflow, así que un menú absoluto
  // se recorta y solo se ve una franja blanca. Se pinta en el body, pegado
  // al botón, y se abre hacia arriba cuando abajo no cabe.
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
      const menuHeight = menu.offsetHeight;
      const menuWidth = menu.offsetWidth;
      const gap = 4;
      const spaceBelow = window.innerHeight - rect.bottom - gap;
      const spaceAbove = rect.top - gap;
      const openUp = spaceBelow < menuHeight && spaceAbove > spaceBelow;
      const maxHeight = Math.max(120, Math.min(360, openUp ? spaceAbove : spaceBelow));
      const top = openUp
        ? Math.max(8, rect.top - gap - Math.min(menuHeight, maxHeight))
        : rect.bottom + gap;
      let left = rect.right - menuWidth;
      left = Math.max(8, Math.min(left, window.innerWidth - menuWidth - 8));
      setCoords({ top, left, maxHeight });
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, actions.length]);

  useEffect(() => {
    if (!open) return;
    const onClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClickOutside);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (actions.length === 0) return null;

  return (
    <div ref={ref} style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        ref={btnRef}
        type="button"
        className={boton?.className ?? 'btn-secondary'}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={boton ? undefined : label}
        title={boton?.title ?? label}
        style={boton ? { display: 'inline-flex', alignItems: 'center', gap: 6 } : { padding: '6px 9px', display: 'flex', alignItems: 'center' }}
      >
        {boton ? <>{boton.texto}<ChevronDown size={15} aria-hidden /></> : <MoreHorizontal size={16} />}
      </button>

      {open && createPortal(
        <div
          ref={menuRef}
          role="menu"
          style={{
            position: 'fixed',
            top: coords?.top ?? -9999,
            left: coords?.left ?? -9999,
            minWidth: 224,
            maxHeight: coords?.maxHeight,
            overflowY: 'auto',
            background: '#fff',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
            boxShadow: '0 10px 30px rgba(0,0,0,0.12)',
            // Por encima de las ventanas (1100-1200): el menú también se abre desde tablas dentro de un modal.
            zIndex: 1300,
            padding: '4px',
            visibility: coords ? 'visible' : 'hidden',
          }}
        >
          {nota && (
            <div role="note" style={{ maxWidth: 260, margin: '2px 2px 4px', padding: '8px 10px', borderRadius: 7, background: '#fffaf0', color: '#8a4b12', fontSize: '0.76rem', lineHeight: 1.4 }}>
              {nota}
            </div>
          )}
          {actions.map((a, i) => (
            <Fragment key={a.label}>
            {a.separadorAntes && <div role="separator" style={{ height: 1, background: '#e2e8f0', margin: '4px 6px' }} />}
            {a.grupo && (
              <div
                role="presentation"
                style={{
                  padding: '8px 10px 4px', fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#8a96a8',
                  ...(i > 0 && !a.separadorAntes ? { marginTop: 4, borderTop: '1px solid #edf2f7' } : {}),
                }}
              >
                {a.grupo}
              </div>
            )}
            <button
              type="button"
              role="menuitem"
              disabled={a.disabled}
              onClick={() => {
                setOpen(false);
                a.onClick();
              }}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                padding: '8px 10px',
                border: 'none',
                borderRadius: 7,
                background: 'none',
                textAlign: 'left',
                fontFamily: 'inherit',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: a.disabled ? 'default' : 'pointer',
                opacity: a.disabled ? 0.45 : 1,
                color: a.danger ? '#c53030' : '#2d3748',
              }}
              onMouseEnter={(e) => {
                if (!a.disabled) e.currentTarget.style.background = a.danger ? '#fff5f5' : '#f1f5f9';
              }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'none'; }}
            >
              {a.icon && <span style={{ display: 'flex', marginTop: 1 }}>{a.icon}</span>}
              <span>
                {a.label}
                {a.hint && (
                  <span style={{ display: 'block', fontWeight: 400, fontSize: '0.74rem', color: '#718096', marginTop: 1 }}>
                    {a.hint}
                  </span>
                )}
              </span>
            </button>
            </Fragment>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
