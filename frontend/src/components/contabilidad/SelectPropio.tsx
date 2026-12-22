import {
  Children, Fragment, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type KeyboardEvent as TeclaReact, type ReactElement, type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import './select-propio.css';

/** Lo único que las pantallas leen del evento de un `<select>`: `e.target.value`. */
export interface CambioSelect { target: { value: string } }

interface Opcion { valor: string; texto: string; deshabilitada: boolean; grupo?: string }

/** Aplana los `<option>` / `<optgroup>` (también los que vienen dentro de un `map` o de un fragmento). */
function leerOpciones(hijos: ReactNode, grupo?: string, salida: Opcion[] = []): Opcion[] {
  Children.forEach(hijos, (h) => {
    if (!isValidElement(h)) return;
    const el = h as ReactElement<{ value?: string | number; disabled?: boolean; label?: string; children?: ReactNode }>;
    if (el.type === 'option') {
      const texto = Children.toArray(el.props.children).filter((x) => typeof x === 'string' || typeof x === 'number').join('');
      salida.push({ valor: el.props.value === undefined ? texto : String(el.props.value), texto, deshabilitada: !!el.props.disabled, grupo });
    } else if (el.type === 'optgroup') {
      leerOpciones(el.props.children, el.props.label, salida);
    } else if (el.type === Fragment || el.props?.children) {
      leerOpciones(el.props.children, grupo, salida);
    }
  });
  return salida;
}

/**
 * Lista desplegable PROPIA de la app para Contabilidad: reemplaza al `<select>` del navegador (cuya lista se ve distinta en cada
 * sistema y no se puede estilizar). Se usa igual que un `<select>`: `value`, `onChange` (lee `e.target.value`) y `<option>` adentro.
 * Teclado: flechas, Inicio/Fin, Enter o espacio para elegir, Esc para cerrar (sin cerrar la ventana que la contiene).
 */
export default function SelectPropio({
  value, onChange, children, id, className, style, disabled, title, name, 'aria-label': ariaLabel, buscable = false, placeholderBusqueda = 'Buscar...',
}: {
  value?: string | number | null;
  onChange?: (e: CambioSelect) => void;
  children?: ReactNode;
  id?: string;
  className?: string;
  style?: CSSProperties;
  disabled?: boolean;
  required?: boolean;
  title?: string;
  name?: string;
  'aria-label'?: string;
  /** Pone un buscador arriba de la lista (para listas largas: proveedores, clientes). Busca sin tildes ni mayúsculas. */
  buscable?: boolean;
  placeholderBusqueda?: string;
}) {
  const opciones = useMemo(() => leerOpciones(children), [children]);
  const actual = String(value ?? '');
  const elegida = opciones.find((o) => o.valor === actual);
  const [abierta, setAbierta] = useState(false);
  const [foco, setFoco] = useState(0);
  const [filtro, setFiltro] = useState('');
  const buscador = useRef<HTMLInputElement>(null);
  const [caja, setCaja] = useState<{ left: number; top: number; width: number; arriba: boolean; alto: number } | null>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLUListElement>(null);
  const listaId = useId();

  const medir = useCallback(() => {
    const r = boton.current?.getBoundingClientRect();
    if (!r) return;
    const debajo = window.innerHeight - r.bottom - 12;
    const encima = r.top - 12;
    const arriba = debajo < 200 && encima > debajo;
    setCaja({ left: r.left, top: arriba ? r.top - 4 : r.bottom + 4, width: Math.max(r.width, 180), arriba, alto: Math.min(340, Math.max(120, arriba ? encima : debajo)) });
  }, []);

  useLayoutEffect(() => { if (abierta) medir(); }, [abierta, medir]);
  useEffect(() => {
    if (!abierta) return;
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node;
      if (boton.current?.contains(t) || lista.current?.contains(t)) return;
      setAbierta(false);
    };
    const cerrarPorDesplazamiento = (e: Event) => { if (!lista.current?.contains(e.target as Node)) setAbierta(false); };
    document.addEventListener('mousedown', fuera);
    window.addEventListener('scroll', cerrarPorDesplazamiento, true);
    window.addEventListener('resize', medir);
    return () => {
      document.removeEventListener('mousedown', fuera);
      window.removeEventListener('scroll', cerrarPorDesplazamiento, true);
      window.removeEventListener('resize', medir);
    };
  }, [abierta, medir]);
  // La opción activa siempre queda a la vista dentro de la lista.
  useEffect(() => {
    if (abierta) lista.current?.querySelector<HTMLElement>('[data-activa="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [abierta, foco, caja]);

  const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const visibles = useMemo(() => {
    const t = sinTildes(filtro.trim());
    return buscable && t ? opciones.filter((o) => o.valor !== '' && sinTildes(o.texto).includes(t)) : opciones;
  }, [opciones, buscable, filtro]);
  // Al abrir una lista con buscador, el cursor queda en el buscador.
  useEffect(() => { if (abierta && buscable) setTimeout(() => buscador.current?.focus(), 0); }, [abierta, buscable]);

  const abrir = () => {
    if (disabled) return;
    setFiltro('');
    setFoco(Math.max(0, opciones.findIndex((o) => o.valor === actual)));
    setAbierta(true);
  };
  const elegir = (o: Opcion) => {
    if (o.deshabilitada) return;
    setAbierta(false);
    boton.current?.focus();
    if (o.valor !== actual) {
      onChange?.({ target: { value: o.valor } });
      // Avisa a la ventana que contiene la lista que la persona tocó algo (FormModal lo usa para preguntar «¿Descartar?»).
      boton.current?.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };
  const mover = (paso: number) => {
    if (visibles.length === 0) return;
    let i = foco;
    for (let n = 0; n < visibles.length; n++) {
      i = (i + paso + visibles.length) % visibles.length;
      if (!visibles[i].deshabilitada) break;
    }
    setFoco(i);
  };

  const alTeclear = (e: TeclaReact<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'Escape') {
      if (abierta) { e.preventDefault(); e.stopPropagation(); setAbierta(false); }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!abierta) abrir(); else mover(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Home' && abierta) { e.preventDefault(); setFoco(0); }
    else if (e.key === 'End' && abierta) { e.preventDefault(); setFoco(visibles.length - 1); }
    else if (e.key === 'Enter' || e.key === ' ') {
      if (abierta) { e.preventDefault(); if (visibles[foco]) elegir(visibles[foco]); }
      else if (e.key === ' ') { e.preventDefault(); abrir(); }
      // Enter con la lista cerrada deja que el formulario se envíe como siempre.
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      // Escribir una letra salta a la primera opción que empieza con ella.
      const letra = e.key.toLowerCase();
      const desde = abierta ? foco + 1 : Math.max(0, visibles.findIndex((o) => o.valor === actual)) + 1;
      const idx = [...visibles.keys()].map((k) => (k + desde) % visibles.length).find((k) => !visibles[k].deshabilitada && visibles[k].texto.toLowerCase().startsWith(letra));
      if (idx !== undefined) {
        if (abierta) setFoco(idx); else onChange?.({ target: { value: visibles[idx].valor } });
      }
    }
  };

  const textoVisible = elegida?.texto || opciones.find((o) => o.valor === '')?.texto || '';
  const vacio = !elegida || elegida.valor === '';

  return (
    <>
      <button
        ref={boton} type="button" id={id} name={name} title={title} disabled={disabled}
        className={`sel-propio${className ? ` ${className}` : ''}${vacio ? ' sel-propio--vacio' : ''}`}
        style={style} aria-haspopup="listbox" aria-expanded={abierta} aria-controls={abierta ? listaId : undefined} aria-label={ariaLabel}
        onClick={() => (abierta ? setAbierta(false) : abrir())} onKeyDown={alTeclear}
      >
        <span className="sel-propio-t">{textoVisible || '\u00a0'}</span>
        <ChevronDown size={16} aria-hidden="true" className="sel-propio-flecha" />
      </button>
      {abierta && caja && createPortal(
        <ul
          ref={lista} id={listaId} role="listbox" className="sel-propio-lista" aria-label={ariaLabel}
          style={{ left: caja.left, width: caja.width, maxHeight: caja.alto, ...(caja.arriba ? { bottom: window.innerHeight - caja.top } : { top: caja.top }) }}
        >
          {buscable && (
            <li role="presentation" className="sel-propio-buscar">
              <input ref={buscador} type="text" value={filtro} placeholder={placeholderBusqueda} aria-label="Buscar en la lista" autoComplete="off"
                onChange={(e) => { setFiltro(e.target.value); setFoco(0); }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setAbierta(false); boton.current?.focus(); }
                  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); mover(e.key === 'ArrowDown' ? 1 : -1); }
                  else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (visibles[foco]) elegir(visibles[foco]); }
                }} />
            </li>
          )}
          {buscable && visibles.length === 0 && <li role="presentation" className="sel-propio-vacia">No hay resultados</li>}
          {visibles.map((o, i) => {
            const primeraDelGrupo = o.grupo && visibles[i - 1]?.grupo !== o.grupo;
            return (
              <Fragment key={`${o.valor}-${i}`}>
                {primeraDelGrupo && <li role="presentation" className="sel-propio-grupo">{o.grupo}</li>}
                <li
                  role="option" aria-selected={o.valor === actual} aria-disabled={o.deshabilitada || undefined} data-activa={i === foco}
                  className={`sel-propio-opc${i === foco ? ' sel-propio-opc--activa' : ''}${o.valor === actual ? ' sel-propio-opc--elegida' : ''}${o.deshabilitada ? ' sel-propio-opc--off' : ''}`}
                  onMouseEnter={() => setFoco(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => elegir(o)}
                >
                  <span>{o.texto || '\u00a0'}</span>
                  {o.valor === actual && <Check size={14} aria-hidden="true" />}
                </li>
              </Fragment>
            );
          })}
        </ul>,
        document.body,
      )}
    </>
  );
}

