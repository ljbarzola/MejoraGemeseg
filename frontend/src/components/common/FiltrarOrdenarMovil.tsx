import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, ChevronDown, SlidersHorizontal, X } from 'lucide-react';
import type { ColumnFilters } from '../../hooks/useColumnFilters';
import type { ControlOrden } from '../../hooks/useSortableTable';
import { nombresDeOrden, PanelFecha, PanelNumero, PanelTexto, PanelValores } from './ColumnFilter';
import SelectorPropio from './SelectorPropio';
import '../../styles/filtrarOrdenarMovil.css';

/**
 * «FILTRAR Y ORDENAR» EN EL CELULAR (≤ 768 px).
 *
 * En escritorio cada columna tiene en su cabecera un botón único de ordenar y filtrar (`<ColumnFilter>`). En el celular las
 * tablas se ven como tarjetas y la cabecera desaparece: este botón lleva todo eso a una hoja que sube desde abajo.
 * Usa EL MISMO estado que la cabecera (`useColumnFilters` y el orden de la pantalla), así que lo que se filtra aquí se ve
 * igual al pasar a escritorio, y al revés. En pantalla ancha el botón no se dibuja.
 *
 * Uso: dentro de `.filter-bar-actions`, junto a «Columnas» y «Limpiar filtros»:
 *
 *   <FiltrarOrdenarMovil cf={cf} resultados={filas.length} />
 *
 * Si la pantalla ordena con `useSortableTable` (no con `cf.ordenDe`), pasa su `ordenDe` y las columnas que ordenan:
 *
 *   <FiltrarOrdenarMovil cf={cf} ordenDe={ordenDe} ordenables={['numero', 'cliente']} resultados={filas.length} />
 *
 *  - `ordenables`: claves de `ordenDe` (o `{ key, etiqueta }` si la columna no tiene filtro). Por defecto, las columnas con filtro.
 *    Sin `ordenDe` ni `ordenables` y con `soloFiltros`, la hoja no ofrece «Ordenar por» (pantallas que no ordenan).
 *  - `filtrables`: claves con filtro que se listan. Por defecto, todas las declaradas en `useColumnFilters`.
 *  - `resultados`: cuántas filas quedan en pantalla (con la búsqueda incluida); por defecto, las de `cf.filas`.
 *  - `abierto` / `onCerrar` (modo controlado): la pantalla pone su propio botón y solo usa la hoja (ver `HojaFiltrarOrdenar`).
 */

type ControlHoja = Pick<ColumnFilters<unknown>,
  'tiene' | 'columnas' | 'etiqueta' | 'tipo' | 'filtro' | 'fijar' | 'opciones' | 'rango' | 'describir' | 'hayFiltros' | 'limpiar' | 'ordenDe'> & {
  sinFecha?: ColumnFilters<unknown>['sinFecha'];
  filas: readonly unknown[];
  chips: readonly unknown[];
};

export interface OrdenableMovil { key: string; etiqueta?: string }

interface Props {
  cf: ControlHoja;
  ordenDe?: (key: string) => ControlOrden;
  ordenables?: (string | OrdenableMovil)[];
  filtrables?: string[];
  resultados?: number;
  soloFiltros?: boolean;
}

/** El botón de la barra (con el contador de filtros) y su hoja. */
export default function FiltrarOrdenarMovil({ cf, ordenDe, ordenables, filtrables, resultados, soloFiltros }: Props) {
  const [abierto, setAbierto] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  const n = cf.chips.length;
  return (
    <span className="fo-raiz">
      <button
        ref={boton}
        type="button"
        className={`btn-secondary fo-boton${n > 0 ? ' fo-boton--activo' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={abierto}
        aria-label={n > 0 ? `Filtrar y ordenar (${n} ${n === 1 ? 'filtro activo' : 'filtros activos'})` : 'Filtrar y ordenar'}
        title="Filtrar y ordenar"
        onClick={() => setAbierto(true)}
      >
        <SlidersHorizontal size={16} aria-hidden />
        <span className="fo-boton-txt">Filtros{n > 0 ? ` · ${n}` : ''}</span>
      </button>
      {abierto && (
        <HojaFiltrarOrdenar
          cf={cf}
          ordenDe={ordenDe}
          ordenables={ordenables}
          filtrables={filtrables}
          resultados={resultados}
          soloFiltros={soloFiltros}
          onCerrar={() => { setAbierto(false); boton.current?.focus(); }}
        />
      )}
    </span>
  );
}

/** La hoja que sube desde abajo: «Ordenar por», una sección plegable por columna filtrable y los botones de abajo. */
export function HojaFiltrarOrdenar({ cf, ordenDe, ordenables, filtrables, resultados, soloFiltros, onCerrar }: Props & { onCerrar: () => void }) {
  const titulo = useId();
  const hoja = useRef<HTMLDivElement>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const cuerpo = useRef<HTMLDivElement>(null);
  // Al abrir una columna se desplaza la lista para que su contenido quede a la vista (si no, se abre debajo del borde y parece que no pasó nada).
  useEffect(() => {
    if (!abierta) return;
    const el = cuerpo.current?.querySelector<HTMLElement>('.fo-filtro--abierto');
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [abierta]);
  // Sube al limpiar: los campos de mínimo/máximo y de texto guardan lo escrito y hay que reiniciarlos.
  const [reinicio, setReinicio] = useState(0);

  // Esc cierra; la página de atrás no se desplaza mientras la hoja está abierta; el foco entra a la hoja.
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar(); };
    document.addEventListener('keydown', alTeclear);
    const previo = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    hoja.current?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('keydown', alTeclear);
      document.body.style.overflow = previo;
    };
    // Solo al abrir y cerrar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const columnas = cf.columnas();
  const clavesFiltro = (filtrables ?? columnas.map((c) => c.key)).filter((k) => cf.tiene(k));
  const dirDe = ordenDe ?? ((k: string) => cf.ordenDe(k));
  const listaOrden: { key: string; etiqueta: string }[] = soloFiltros && !ordenables
    ? []
    : (ordenables ?? columnas.map((c) => c.key)).map((o) => {
      const key = typeof o === 'string' ? o : o.key;
      return { key, etiqueta: (typeof o === 'string' ? undefined : o.etiqueta) ?? (cf.tiene(key) ? cf.etiqueta(key) : key) };
    });
  const activa = listaOrden.find((o) => dirDe(o.key).activo);
  const ordenActivo = activa ? dirDe(activa.key) : null;
  const nombres = nombresDeOrden(activa && cf.tiene(activa.key) ? cf.tipo(activa.key) : undefined, ordenActivo ?? undefined);

  const elegirColumna = (key: string) => {
    if (!key) { ordenActivo?.fijar(null); return; }
    dirDe(key).fijar(ordenActivo?.activo ?? 'asc');
  };
  const total = resultados ?? cf.filas.length;

  return createPortal(
    <div className="fo-capa" onMouseDown={onCerrar}>
      <div
        ref={hoja}
        className="fo-hoja"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titulo}
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="fo-asa" aria-hidden />
        <header className="fo-cabecera">
          <h2 id={titulo} className="fo-titulo">{listaOrden.length > 0 ? 'Filtrar y ordenar' : 'Filtrar'}</h2>
          <button type="button" className="fo-cerrar" onClick={onCerrar} aria-label="Cerrar">
            <X size={18} aria-hidden />
          </button>
        </header>

        <div className="fo-cuerpo" ref={cuerpo}>
          {listaOrden.length > 0 && (
            <section className="fo-seccion" aria-label="Ordenar">
              <h3 className="fo-seccion-titulo">Ordenar por</h3>
              <SelectorPropio
                value={activa?.key ?? ''}
                onChange={elegirColumna}
                vacio="Sin ordenar"
                placeholder="Sin ordenar"
                options={listaOrden.map((o) => ({ value: o.key, label: o.etiqueta }))}
              />
              <div className="fo-direccion" role="group" aria-label="Dirección del orden">
                {(['asc', 'desc'] as const).map((dir, i) => (
                  <button
                    key={dir}
                    type="button"
                    className={`fo-dir${ordenActivo?.activo === dir ? ' fo-dir--activo' : ''}`}
                    aria-pressed={ordenActivo?.activo === dir}
                    disabled={!ordenActivo}
                    onClick={() => ordenActivo?.fijar(dir)}
                  >
                    {dir === 'asc' ? <ArrowUp size={15} aria-hidden /> : <ArrowDown size={15} aria-hidden />}
                    <span>{nombres[i]}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {clavesFiltro.length > 0 && (
            <section className="fo-seccion" aria-label="Filtros">
              {listaOrden.length > 0 && <h3 className="fo-seccion-titulo">Filtros</h3>}
              <div className="fo-filtros">
                {clavesFiltro.map((key) => {
                  const filtro = cf.filtro(key);
                  const tipo = cf.tipo(key);
                  const etiqueta = cf.etiqueta(key);
                  const esta = abierta === key;
                  return (
                    <div key={key} className={`fo-filtro${filtro ? ' fo-filtro--activo' : ''}${esta ? ' fo-filtro--abierto' : ''}`}>
                      <button
                        type="button"
                        className="fo-filtro-cab"
                        aria-expanded={esta}
                        onClick={() => setAbierta(esta ? null : key)}
                      >
                        <span className="fo-filtro-nombre">{etiqueta}</span>
                        {filtro && <span className="fo-filtro-estado">{cf.describir(key)}</span>}
                        <ChevronDown size={16} aria-hidden className="fo-filtro-flecha" />
                      </button>
                      {esta && (
                        <div className="fo-filtro-cuerpo">
                          {tipo === 'valores' && <PanelValores key={reinicio} cf={cf} col={key} />}
                          {tipo === 'fecha' && <PanelFecha key={reinicio} cf={cf} col={key} etiqueta={etiqueta} />}
                          {tipo === 'numero' && <PanelNumero key={reinicio} cf={cf} col={key} etiqueta={etiqueta} />}
                          {tipo === 'texto' && <PanelTexto key={reinicio} cf={cf} col={key} etiqueta={etiqueta} cerrar={() => setAbierta(null)} />}
                          {filtro && (
                            <button type="button" className="cf-link fo-quitar" onClick={() => { cf.fijar(key, null); setReinicio((v) => v + 1); }}>
                              Quitar este filtro
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        <footer className="fo-pie">
          <button type="button" className="btn-secondary fo-limpiar" disabled={!cf.hayFiltros} onClick={() => { cf.limpiar(); setReinicio((v) => v + 1); }}>
            Limpiar
          </button>
          <button type="button" className="auth-btn fo-ver" onClick={onCerrar}>
            Ver {total.toLocaleString('es-EC')} {total === 1 ? 'resultado' : 'resultados'}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
