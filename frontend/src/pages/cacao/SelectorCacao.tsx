import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import './SelectorCacao.css';

export interface OpcionSelector {
  value: number | string;
  /** Texto principal (lo que se busca y se muestra). */
  label: string;
  /** Línea pequeña debajo: contexto que ayuda a distinguir opciones parecidas (RUC, saldo…). */
  detalle?: string;
  /** Se ve en gris y no se puede elegir. */
  deshabilitada?: boolean;
  /** Por qué no se puede elegir (segunda línea de una opción deshabilitada). */
  motivo?: string;
}

interface Props {
  value: number | string | '';
  options: OpcionSelector[];
  onChange: (v: number | string | '') => void;
  placeholder?: string;
  /** Texto de la opción «ninguna» (permite quitar lo elegido). */
  vacio?: string;
  /** Mensaje cuando no hay opciones. */
  sinOpciones?: string;
  id?: string;
  disabled?: boolean;
  invalido?: boolean;
  /** Lista corta de opciones fijas (tipo de cuenta, unidad…): no se escribe para buscar, solo se elige (y no abre el teclado del celular). */
  sinBusqueda?: boolean;
  /**
   * Opciones que NO se pueden elegir y solo salen al escribir algo que las coincida, en gris y con su motivo
   * (ej.: «LOTE-7 · ya está liquidado: no se puede fijar»). Así buscar algo que no está en la lista explica por qué.
   */
  soloAlBuscar?: OpcionSelector[];
  'aria-label'?: string;
}

const MARGEN = 8;
const ALTO_MAX = 280;

/** Dónde pintar la lista: debajo del campo si cabe, encima si no; recortada al ancho visible. */
function posicionLista(r: DOMRect, alto: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const abajo = vh - r.bottom - MARGEN - 4;
  const arriba = r.top - MARGEN - 4;
  const ancho = Math.min(Math.max(r.width, 220), vw - MARGEN * 2);
  const left = Math.max(MARGEN, Math.min(r.left, vw - ancho - MARGEN));
  const alturaMax = Math.min(ALTO_MAX, Math.max(abajo, arriba));
  const real = Math.min(alto, alturaMax);
  let top: number;
  if (abajo >= real || abajo >= arriba) top = r.bottom + 4;
  else top = r.top - real - 4;
  return { top, left, width: ancho, maxHeight: alturaMax };
}

/**
 * Lista con buscador para elegir proveedor, cliente, lote o método de pago dentro de las ventanas de Cacao.
 * Misma API que `BuscadorSelect`, pero la lista se pinta fuera de la ventana (portal en el <body>), así que
 * nunca queda cortada por el borde ni por el scroll de la ventana. Las opciones deshabilitadas se ven en gris
 * con su motivo y no se pueden elegir. Escape cierra solo la lista (no la ventana).
 */
export default function SelectorCacao({ value, options, onChange, placeholder = 'Buscar…', vacio, sinOpciones = 'No hay opciones', id, disabled, invalido, sinBusqueda, soloAlBuscar, 'aria-label': ariaLabel }: Props) {
  const [abierto, setAbierto] = useState(false);
  const [q, setQ] = useState('');
  const [activo, setActivo] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  const caja = useRef<HTMLDivElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);

  const elegida = options.find((o) => String(o.value) === String(value));
  const visibles = useMemo(() => {
    const t = q.toLowerCase().trim();
    if (!t) return options;
    const coincide = options.filter((o) => `${o.label} ${o.detalle ?? ''}`.toLowerCase().includes(t));
    // Las que no se pueden elegir van al final y solo si lo escrito coincide con su nombre.
    const aparte = (soloAlBuscar ?? [])
      .filter((o) => o.label.toLowerCase().includes(t))
      .slice(0, 6)
      .map((o) => ({ ...o, deshabilitada: true }));
    return [...coincide, ...aparte];
  }, [options, q, soloAlBuscar]);

  const recolocar = useCallback(() => {
    if (!caja.current) return;
    const alto = lista.current?.scrollHeight ?? ALTO_MAX;
    setPos(posicionLista(caja.current.getBoundingClientRect(), alto));
  }, []);

  useLayoutEffect(() => {
    if (!abierto) { setPos(null); return; }
    recolocar();
    const alMover = (e: Event) => {
      // El scroll dentro de la propia lista no debe recolocarla.
      if (e.target instanceof Node && lista.current?.contains(e.target)) return;
      recolocar();
    };
    window.addEventListener('scroll', alMover, true);
    window.addEventListener('resize', recolocar);
    return () => {
      window.removeEventListener('scroll', alMover, true);
      window.removeEventListener('resize', recolocar);
    };
  }, [abierto, recolocar]);

  // Al cambiar lo que se ve (búsqueda), la lista cambia de alto: se vuelve a colocar.
  useLayoutEffect(() => { if (abierto) recolocar(); }, [visibles.length, abierto, recolocar]);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node;
      if (caja.current?.contains(t) || lista.current?.contains(t)) return;
      setAbierto(false);
      setQ('');
    };
    // Escape cierra solo la lista: se atiende en captura y se corta antes de que llegue a la ventana.
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      setAbierto(false);
      setQ('');
    };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('mousedown', fuera);
      document.removeEventListener('keydown', escape, true);
    };
  }, [abierto]);

  // La opción marcada se mantiene a la vista al moverse con el teclado.
  useEffect(() => {
    if (!abierto) return;
    lista.current?.querySelector<HTMLElement>('[data-activo="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [activo, abierto]);

  const cerrar = () => { setAbierto(false); setQ(''); };
  const elegir = (v: number | string | '') => { onChange(v); cerrar(); };

  const abrir = () => {
    if (disabled) return;
    setAbierto(true);
    const i = visibles.findIndex((o) => String(o.value) === String(value));
    setActivo(i >= 0 ? i : Math.max(0, visibles.findIndex((o) => !o.deshabilitada)));
  };

  const mover = (paso: 1 | -1) => {
    if (visibles.length === 0) return;
    let i = activo;
    for (let n = 0; n < visibles.length; n++) {
      i = (i + paso + visibles.length) % visibles.length;
      if (!visibles[i].deshabilitada) break;
    }
    setActivo(i);
  };

  const alTeclear = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!abierto) abrir(); else mover(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (abierto) mover(-1); }
    else if (e.key === 'Enter' && !abierto) { e.preventDefault(); abrir(); }
    else if (e.key === 'Enter' && abierto) {
      e.preventDefault();
      const o = visibles[activo];
      if (o && !o.deshabilitada) elegir(o.value);
    } else if (e.key === 'Tab' && abierto) cerrar();
  };

  return (
    <div ref={caja} className="cc-selector">
      <input
        ref={campo}
        id={id}
        type="text"
        role="combobox"
        aria-expanded={abierto}
        aria-label={ariaLabel}
        autoComplete="off"
        disabled={disabled}
        className={`cc-selector-campo${invalido ? ' input-error' : ''}`}
        readOnly={sinBusqueda}
        value={abierto && !sinBusqueda ? q : elegida?.label ?? ''}
        placeholder={elegida ? (abierto ? elegida.label : undefined) : placeholder}
        onClick={() => { if (!abierto) abrir(); }}
        onChange={(e) => { setQ(e.target.value); setAbierto(true); setActivo(0); }}
        onKeyDown={alTeclear}
      />
      <ChevronDown size={16} className="cc-selector-flecha" aria-hidden />
      {abierto && createPortal(
        <div
          ref={lista}
          role="listbox"
          className="cc-selector-lista"
          style={pos ? { top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxHeight } : { visibility: 'hidden', top: 0, left: 0 }}
          onMouseDown={(e) => e.preventDefault()}
        >
          {vacio && (
            <button type="button" className="cc-selector-op cc-selector-op--vacio" onClick={() => elegir('')}>{vacio}</button>
          )}
          {options.length === 0 && visibles.length === 0 && <div className="cc-selector-nota">{sinOpciones}</div>}
          {options.length > 0 && visibles.length === 0 && <div className="cc-selector-nota">Nada coincide con «{q}».</div>}
          {visibles.map((o, i) => (
            <button
              key={o.value}
              type="button"
              role="option"
              aria-selected={String(o.value) === String(value)}
              aria-disabled={o.deshabilitada || undefined}
              data-activo={i === activo}
              className={`cc-selector-op${o.deshabilitada ? ' cc-selector-op--off' : ''}${i === activo && !o.deshabilitada ? ' cc-selector-op--activa' : ''}${String(o.value) === String(value) ? ' cc-selector-op--elegida' : ''}`}
              onMouseEnter={() => { if (!o.deshabilitada) setActivo(i); }}
              onClick={() => { if (!o.deshabilitada) elegir(o.value); }}
            >
              <span className="cc-selector-op-t">{o.label}</span>
              {o.deshabilitada && o.motivo
                ? <span className="cc-selector-op-d cc-selector-op-d--motivo">{o.motivo}</span>
                : o.detalle && <span className="cc-selector-op-d">{o.detalle}</span>}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}
