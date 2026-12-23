import { Children, Fragment, isValidElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { marcarCambiosEn } from '../../utils/cierreDeModales';
import './controlesPropios.css';

/**
 * Lista desplegable PROPIA (2026-12-22): reemplaza al `<select>` del navegador, que se ve distinto en cada equipo, no
 * respeta la paleta y se corta dentro de las ventanas con scroll. Es un cambio directo: se escriben las mismas
 * `<option>` (y `<optgroup>`) como hijos y `onChange` recibe un evento con `target.value` y `target.name`, así que un
 * `<select>` se cambia por `<Selector>` sin tocar el resto del código.
 *
 * Teclado: ↑ ↓ Inicio Fin mueven, Enter o Espacio eligen, Esc cierra, una letra salta a la opción que empieza así.
 *
 * Dos formas de usarlo (integración de General y Custodias, 2026-12):
 *  - Como un `<select>`: `<Selector value onChange={(e) => …e.target.value}>` con `<option>` / `<optgroup>` de hijos.
 *  - Con una lista: `<Selector value options={[{ value, label, detalle? }]} onChange={(valor) => …} />`, donde `onChange` recibe
 *    directamente el valor elegido.
 * Al elegir, la ventana que lo contiene queda marcada «con cambios» (aviso «¿Descartar lo que escribiste?»).
 */
interface Opcion { value: string; label: string; disabled: boolean; grupo?: string; detalle?: string }

/** Opción de la forma `options` (lista en vez de `<option>`). */
export interface OpcionSelector {
  value: string;
  label: string;
  /** Línea pequeña bajo la etiqueta (opcional). */
  detalle?: string;
}

function leerOpciones(hijos: ReactNode, grupo?: string, salida: Opcion[] = []): Opcion[] {
  Children.forEach(hijos, (h) => {
    if (!isValidElement(h)) return;
    const el = h as ReactElement<{ value?: string | number; disabled?: boolean; label?: string; children?: ReactNode }>;
    if (el.type === Fragment) { leerOpciones(el.props.children, grupo, salida); return; }
    if (el.type === 'optgroup') { leerOpciones(el.props.children, String(el.props.label ?? ''), salida); return; }
    if (el.type === 'option') {
      const texto = Children.toArray(el.props.children).filter((x) => typeof x === 'string' || typeof x === 'number').join('');
      salida.push({ value: el.props.value === undefined ? texto : String(el.props.value), label: texto, disabled: !!el.props.disabled, grupo });
    }
  });
  return salida;
}

interface SelectorBase {
  value: string | number;
  id?: string;
  name?: string;
  disabled?: boolean;
  className?: string;
  style?: CSSProperties;
  title?: string;
  'aria-label'?: string;
  'aria-invalid'?: boolean;
  onBlur?: () => void;
  /** Texto cuando no hay nada elegido (solo con `options`; con `<option>` se usa la opción de valor vacío). */
  placeholder?: string;
}
interface SelectorConHijos extends SelectorBase {
  onChange: (e: { target: { value: string; name: string } }) => void;
  children: ReactNode;
  options?: undefined;
}
interface SelectorConLista extends SelectorBase {
  onChange: (valor: string) => void;
  options: OpcionSelector[];
  children?: undefined;
}
export type SelectorProps = SelectorConHijos | SelectorConLista;

const ALTO_MAX = 280;
const MARGEN = 8;

// Sobrecargas: así TypeScript sabe, según uses `options` o `<option>`, qué recibe `onChange`.
function Selector(props: SelectorConHijos): ReactElement;
function Selector(props: SelectorConLista): ReactElement;
function Selector(props: SelectorProps): ReactElement {
  const { value, id, name = '', disabled, className, style, title, onBlur, placeholder, options, children, onChange, ...aria } = props;
  const opciones = useMemo<Opcion[]>(
    () => (options ? options.map((o) => ({ value: o.value, label: o.label, disabled: false, detalle: o.detalle })) : leerOpciones(children)),
    [options, children],
  );
  const actual = opciones.find((o) => o.value === String(value));
  const [abierto, setAbierto] = useState(false);
  const [activa, setActiva] = useState(-1);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; alto: number } | null>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLUListElement>(null);
  const busqueda = useRef({ texto: '', t: 0 });

  const abrir = useCallback(() => {
    if (disabled) return;
    const i = opciones.findIndex((o) => o.value === String(value));
    setActiva(i >= 0 ? i : opciones.findIndex((o) => !o.disabled));
    setAbierto(true);
  }, [disabled, opciones, value]);
  const cerrar = useCallback(() => { setAbierto(false); boton.current?.focus(); }, []);

  const colocar = useCallback(() => {
    const r = boton.current?.getBoundingClientRect();
    if (!r) return;
    const vh = window.innerHeight;
    const abajo = vh - r.bottom - MARGEN;
    const arriba = r.top - MARGEN;
    const alto = Math.min(ALTO_MAX, Math.max(abajo >= 160 || abajo >= arriba ? abajo : arriba, 120));
    const sube = abajo < 160 && arriba > abajo;
    setPos({
      top: sube ? Math.max(MARGEN, r.top - alto - 4) : r.bottom + 4,
      left: Math.max(MARGEN, Math.min(r.left, window.innerWidth - Math.max(r.width, 160) - MARGEN)),
      width: Math.max(r.width, 160),
      alto,
    });
  }, []);

  useLayoutEffect(() => { if (abierto) colocar(); }, [abierto, colocar]);
  useEffect(() => {
    if (!abierto) return;
    const alMover = (e: Event) => { if (!(e.target instanceof Node && lista.current?.contains(e.target))) colocar(); };
    const alClic = (e: MouseEvent) => {
      const t = e.target as Node;
      if (lista.current?.contains(t) || boton.current?.contains(t)) return;
      setAbierto(false);
    };
    window.addEventListener('resize', colocar);
    window.addEventListener('scroll', alMover, true);
    document.addEventListener('mousedown', alClic);
    return () => {
      window.removeEventListener('resize', colocar);
      window.removeEventListener('scroll', alMover, true);
      document.removeEventListener('mousedown', alClic);
    };
  }, [abierto, colocar]);
  useEffect(() => {
    if (abierto && activa >= 0) lista.current?.querySelector<HTMLElement>(`[data-i="${activa}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [abierto, activa]);

  function elegir(o: Opcion) {
    if (o.disabled) return;
    setAbierto(false);
    boton.current?.focus();
    if (o.value !== String(value)) {
      if (options) (onChange as (v: string) => void)(o.value);
      else (onChange as (e: { target: { value: string; name: string } }) => void)({ target: { value: o.value, name } });
      marcarCambiosEn(boton.current);
    }
  }

  function mover(desde: number, paso: number) {
    for (let i = desde + paso; i >= 0 && i < opciones.length; i += paso) if (!opciones[i].disabled) return i;
    return desde;
  }

  function alTeclear(e: React.KeyboardEvent) {
    if (e.key === 'Tab') { setAbierto(false); return; }
    if (!abierto) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); abrir(); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar(); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiva((a) => mover(a, 1)); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActiva((a) => mover(a, -1)); return; }
    if (e.key === 'Home') { e.preventDefault(); setActiva(mover(-1, 1)); return; }
    if (e.key === 'End') { e.preventDefault(); setActiva(mover(opciones.length, -1)); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const o = opciones[activa]; if (o) elegir(o); return; }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      const b = busqueda.current;
      const ahora = Date.now();
      b.texto = ahora - b.t > 700 ? e.key.toLowerCase() : b.texto + e.key.toLowerCase();
      b.t = ahora;
      const i = opciones.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(b.texto));
      if (i >= 0) setActiva(i);
    }
  }

  const idLista = id ? `${id}-lista` : undefined;
  return (
    <>
      <button
        ref={boton}
        type="button"
        id={id}
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={abierto}
        aria-controls={idLista}
        disabled={disabled}
        title={title}
        className={`selector-propio${abierto ? ' selector-propio--abierto' : ''}${className ? ` ${className}` : ''}`}
        style={style}
        onClick={() => (abierto ? setAbierto(false) : abrir())}
        onKeyDown={alTeclear}
        onBlur={() => { if (!abierto) onBlur?.(); }}
        {...aria}
      >
        <span className={`selector-propio-texto${actual && actual.value !== '' ? '' : ' selector-propio-texto--vacio'}`}>{actual?.label || (!actual || actual.value === '' ? placeholder : undefined) || '\u00a0'}</span>
        <ChevronDown size={16} aria-hidden="true" className="selector-propio-flecha" />
      </button>
      {abierto && pos && createPortal(
        <ul
          ref={lista}
          id={idLista}
          role="listbox"
          className="selector-propio-lista"
          style={{ top: pos.top, left: pos.left, minWidth: pos.width, maxHeight: pos.alto }}
        >
          {opciones.map((o, i) => (
            <Fragment key={`${o.value}-${i}`}>
              {o.grupo !== undefined && o.grupo !== opciones[i - 1]?.grupo && <li role="presentation" className="selector-propio-grupo">{o.grupo}</li>}
              <li
                role="option"
                data-i={i}
                aria-selected={o.value === String(value)}
                aria-disabled={o.disabled || undefined}
                className={`selector-propio-opcion${i === activa ? ' selector-propio-opcion--activa' : ''}${o.value === String(value) ? ' selector-propio-opcion--elegida' : ''}${o.disabled ? ' selector-propio-opcion--inactiva' : ''}`}
                onMouseEnter={() => !o.disabled && setActiva(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => elegir(o)}
              >
                <span className="selector-propio-opcion-texto">
                  <span>{o.label || '\u00a0'}</span>
                  {o.detalle && <small>{o.detalle}</small>}
                </span>
                {o.value === String(value) && <Check size={14} aria-hidden="true" />}
              </li>
            </Fragment>
          ))}
        </ul>,
        document.body,
      )}
    </>
  );
}

export default Selector;
