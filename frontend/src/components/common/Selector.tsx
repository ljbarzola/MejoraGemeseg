import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { marcarCambiosEn } from '../../utils/cierreDeModales';

export interface OpcionSelector {
  value: string;
  label: string;
  /** Línea pequeña bajo la etiqueta (opcional). */
  detalle?: string;
}

interface Props {
  value: string;
  options: OpcionSelector[];
  onChange: (valor: string) => void;
  /** Texto cuando no hay nada elegido. */
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  'aria-label'?: string;
}

/**
 * Lista desplegable propia (sin el menú del navegador) para elegir UNA opción entre pocas. Mismo borde, radio y color de
 * foco que los campos de la app. Si hay muchas opciones y hace falta buscar escribiendo, usar `BuscadorSelect`.
 * Teclado: flechas, Inicio/Fin, Enter para elegir y Esc para cerrar la lista (sin cerrar la ventana de debajo).
 */
export default function Selector({ value, options, onChange, placeholder = 'Elige una opción', id, disabled, 'aria-label': ariaLabel }: Props) {
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  const botonRef = useRef<HTMLButtonElement>(null);
  const listaRef = useRef<HTMLDivElement>(null);
  const listaId = useId();

  const elegida = options.find((o) => o.value === value);

  const abrir = () => {
    if (disabled) return;
    setActivo(Math.max(0, options.findIndex((o) => o.value === value)));
    setAbierto(true);
  };
  const cerrar = (devolverFoco = true) => {
    setAbierto(false);
    if (devolverFoco) botonRef.current?.focus();
  };
  const elegir = (v: string) => {
    if (v !== value) {
      onChange(v);
      marcarCambiosEn(botonRef.current);
    }
    cerrar();
  };

  // La lista vive en el body (la ventana con scroll la recortaría) y se pega al botón; abre hacia arriba si abajo no cabe.
  useLayoutEffect(() => {
    if (!abierto) { setCoords(null); return; }
    const poner = () => {
      const b = botonRef.current?.getBoundingClientRect();
      if (!b) return;
      const abajo = window.innerHeight - b.bottom - 12;
      const arriba = b.top - 12;
      const alto = Math.min(280, Math.max(abajo, arriba));
      const haciaArriba = abajo < Math.min(180, options.length * 40 + 8) && arriba > abajo;
      setCoords({
        top: haciaArriba ? Math.max(8, b.top - alto - 4) : b.bottom + 4,
        left: b.left,
        width: b.width,
        maxHeight: alto,
      });
    };
    poner();
    window.addEventListener('resize', poner);
    return () => window.removeEventListener('resize', poner);
  }, [abierto, options.length]);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node;
      if (botonRef.current?.contains(t) || listaRef.current?.contains(t)) return;
      setAbierto(false);
    };
    // Si algo de atrás se desplaza, la lista se cierra en vez de quedar flotando donde no toca.
    const alDesplazar = (e: Event) => { if (!listaRef.current?.contains(e.target as Node)) setAbierto(false); };
    document.addEventListener('mousedown', fuera);
    window.addEventListener('scroll', alDesplazar, true);
    return () => {
      document.removeEventListener('mousedown', fuera);
      window.removeEventListener('scroll', alDesplazar, true);
    };
  }, [abierto]);

  useEffect(() => {
    if (!abierto) return;
    listaRef.current?.querySelector<HTMLElement>('[data-activa="1"]')?.scrollIntoView({ block: 'nearest' });
  }, [abierto, activo]);

  const alTeclear = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!abierto) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); abrir(); }
      return;
    }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActivo((a) => Math.min(a + 1, options.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActivo((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Home') { e.preventDefault(); setActivo(0); }
    else if (e.key === 'End') { e.preventDefault(); setActivo(options.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (options[activo]) elegir(options[activo].value); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar(); }
    else if (e.key === 'Tab') setAbierto(false);
  };

  return (
    <>
      <button
        ref={botonRef}
        id={id}
        type="button"
        className={`selector-propio${abierto ? ' abierto' : ''}${elegida ? '' : ' vacio'}`}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={abierto}
        aria-controls={abierto ? listaId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (abierto ? cerrar(false) : abrir())}
        onKeyDown={alTeclear}
      >
        <span className="selector-propio-texto">{elegida?.label ?? placeholder}</span>
        <ChevronDown size={15} aria-hidden="true" className="selector-propio-flecha" />
      </button>
      {abierto && coords && createPortal(
        <div
          ref={listaRef}
          id={listaId}
          role="listbox"
          className="selector-propio-lista"
          style={{ top: coords.top, left: coords.left, width: coords.width, maxHeight: coords.maxHeight }}
        >
          {options.length === 0 && <div className="selector-propio-vacio">No hay opciones</div>}
          {options.map((o, i) => (
            <div
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              data-activa={i === activo ? '1' : undefined}
              className={`selector-propio-opcion${i === activo ? ' activa' : ''}${o.value === value ? ' elegida' : ''}`}
              onMouseEnter={() => setActivo(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => elegir(o.value)}
            >
              <span className="selector-propio-opcion-texto">
                <span>{o.label}</span>
                {o.detalle && <small>{o.detalle}</small>}
              </span>
              {o.value === value && <Check size={15} aria-hidden="true" />}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
