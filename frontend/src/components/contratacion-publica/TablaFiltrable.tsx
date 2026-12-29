import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import '../common/chevronFila.css';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import type { ColumnaFiltro, FiltrosColumna } from '../../utils/columnFilters';
import '../common/chevronFila.css';
import './tablaInforme.css';

// Tabla del informe de Contratación Pública (2026-12-15) con el formato de las demás: filtro y orden en la cabecera de cada
// columna (botón único), chips de filtros activos y «Limpiar filtros». Cada columna dice cómo se filtra y cómo se pinta.

export interface ColumnaTabla<T> {
  key: string;
  etiqueta: string;
  filtro: Omit<ColumnaFiltro<T>, 'key' | 'etiqueta'>;
  celda: (f: T) => ReactNode;
  derecha?: boolean;
  /** Ancho inicial en px (la usuaria lo cambia arrastrando el borde de la cabecera y se recuerda). Sin él, la columna reparte lo que sobra. */
  ancho?: number;
  /** Columna del total: negrita azul marino con una línea a la izquierda. */
  total?: boolean;
  /** El texto de la columna no se parte en dos líneas. */
  nowrap?: boolean;
  /** El título puede partirse en dos líneas (por sus espacios) en vez de cortarse con «…»: para títulos largos de columnas angostas. */
  envolverTitulo?: boolean;
  /** Columna de acciones: sin botón de filtro y con el título solo para lectores de pantalla. */
  sinFiltro?: boolean;
}

/** Fila que cuelga de otra (p. ej. una ciudad bajo su provincia): una celda por columna, con la misma alineación que la tabla. */
export interface FilaDetalle {
  clave: string | number;
  celdas: Record<string, ReactNode>;
  onClick?: () => void;
  title?: string;
}

/** Ancho inicial de una columna: el que pide la pantalla o, si no, uno que deja ver el título (letras + el botón de filtro). */
const anchoInicial = (c: { key: string; etiqueta: string; ancho?: number }) => c.ancho ?? (c.key === 'entidad' ? 200 : Math.min(190, Math.max(72, Math.round(c.etiqueta.length * 7.6 + 52))));

export default function TablaFiltrable<T>({
  filas, columnas, visibles, vacio, pie, clave, titulo, inicial, detalle, nombreDetalle = 'detalle', nombreFila, cerradoAlInicio = false, margenFlotante = false, ocultarDetalleSiUno = false, altoMax, claveAncho, acciones, fijas = 1, recordar = true,
}: {
  filas: T[];
  columnas: ColumnaTabla<T>[];
  /** Keys visibles (si la pantalla deja elegir columnas); por defecto todas. */
  visibles?: string[];
  vacio: string;
  pie?: ReactNode;
  clave: (f: T) => string | number;
  titulo?: string;
  /** Si se da, cada fila se puede abrir y muestra esto debajo (p. ej. las ciudades de una provincia). Empieza abierto. */
  detalle?: (f: T) => FilaDetalle[];
  /** Cómo se llama lo que se abre, para el botón «Ocultar todo el …» (p. ej. «ciudades»). */
  nombreDetalle?: string;
  /** Nombre de cada fila para los lectores de pantalla («Ocultar ciudades de Guayas»). */
  nombreFila?: (f: T) => string;
  /** Las filas con detalle empiezan cerradas (por defecto, abiertas). */
  cerradoAlInicio?: boolean;
  /** Deja 80 px libres a la derecha de la última columna para que los botones flotantes no tapen cifras. */
  margenFlotante?: boolean;
  /** Una fila con un solo detalle no lleva flecha ni lo muestra (repetiría lo mismo; p. ej. una provincia con una sola ciudad). */
  ocultarDetalleSiUno?: boolean;
  /** Alto máximo (CSS, p. ej. '440px'): la tabla se desplaza por dentro con la cabecera fija. Usa la pieza común utils/tablasVivas.ts aun dentro de una tarjeta. */
  altoMax?: string;
  /** Nombre con el que se recuerdan los anchos de columna de esta tabla (por defecto, el título). */
  claveAncho?: string;
  /** Botones propios de la barra de la tabla («Columnas»…): van en la MISMA línea que «Limpiar filtros», a su izquierda. */
  acciones?: ReactNode;
  /** Cuántas columnas se quedan a la izquierda al desplazar (la principal y, si se fijó otra, dos). */
  fijas?: number;
  /** Filtros con los que abre la tabla (enlaces del Dashboard). Solo cuentan en el primer render. */
  inicial?: FiltrosColumna;
  /** `false` dentro de una ventana: los filtros no se recuerdan. */
  recordar?: boolean;
}) {
  const defs = useMemo(() => columnas.map((c) => ({ key: c.key, etiqueta: c.etiqueta, ...c.filtro }) as ColumnaFiltro<T>), [columnas]);
  const nombreTabla = `informe:${claveAncho ?? titulo ?? 'tabla'}`;
  const cf = useColumnFilters<T>(filas, defs, { inicial, clave: nombreTabla, recordar });
  // `cerradas` guarda las filas que cambiaron respecto de lo que se ve al inicio (abiertas, o cerradas si `cerradoAlInicio`).
  const [cerradas, setCerradas] = useEstadoRecordado<Set<string | number>>(`cerradas:${nombreTabla}`, () => new Set(), { recordar });
  const [todasCerradas, setTodasCerradas] = useEstadoRecordado(`todasCerradas:${nombreTabla}`, cerradoAlInicio, { recordar });
  const alternar = (k: string | number) => setCerradas((prev) => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const alternarTodas = () => {
    // Abrir todas = nada cambiado si se empieza abierto; todas cambiadas si se empieza cerrado (y al revés para cerrar).
    const todas = new Set(cf.filas.map(clave));
    if (todasCerradas) setCerradas(cerradoAlInicio ? todas : new Set());
    else setCerradas(cerradoAlInicio ? new Set() : todas);
    setTodasCerradas(!todasCerradas);
  };
  const cols = visibles ? visibles.map((k) => columnas.find((c) => c.key === k)).filter((c): c is ColumnaTabla<T> => !!c) : columnas;
  // Anchos arrastrables como en las demás tablas de la app (useResizableColumns); la columna de la flecha no se arrastra (se oculta su tirador por CSS).
  const refHook = useResizableColumns(`cp-informe:${claveAncho ?? titulo ?? 'tabla'}`, [...(detalle ? ['_flecha'] : []), ...cols.map((c) => c.key)]);
  const [tablaEl, setTablaEl] = useState<HTMLTableElement | null>(null);
  const tablaRef = useCallback((n: HTMLTableElement | null) => { refHook(n); setTablaEl(n); }, [refHook]);
  // Con `table-layout: fixed` y ancho 100%, achicar una columna reparte lo que sobra entre las demás y parece que no pasó nada. Al empezar a
  // arrastrar se fijan los anchos reales y la tabla pasa a medir la suma de sus columnas: achicar la achica, ensanchar la ensancha
  // (y si pasa del recuadro, se desplaza de lado dentro de él).
  useEffect(() => {
    if (!tablaEl) return;
    const cabeceras = () => Array.from(tablaEl.querySelectorAll<HTMLElement>('thead th'));
    const ajustar = () => { tablaEl.style.width = `${cabeceras().reduce((n, th) => n + (parseFloat(th.style.width) || th.getBoundingClientRect().width), 0)}px`; };
    const alBajar = (e: MouseEvent) => {
      if (!(e.target instanceof Element) || !e.target.closest('.col-resizer')) return;
      // Primero se mide todo y después se fija: fijar de a una movería las demás.
      const ths = cabeceras();
      const anchos = ths.map((th) => th.getBoundingClientRect().width);
      tablaEl.style.width = `${tablaEl.getBoundingClientRect().width}px`;
      ths.forEach((th, i) => { th.style.width = `${anchos[i]}px`; });
      ajustar();
    };
    const mirador = new MutationObserver(() => { if (tablaEl.style.width) ajustar(); });
    const thead = tablaEl.querySelector('thead');
    if (thead) mirador.observe(thead, { attributes: true, attributeFilter: ['style'], subtree: true });
    tablaEl.addEventListener('mousedown', alBajar, true);
    return () => { mirador.disconnect(); tablaEl.removeEventListener('mousedown', alBajar, true); };
  }, [tablaEl]);
  return (
    <div className={`tabla-informe${margenFlotante ? ' tabla-informe--margen' : ''}`}>
      <div className="barra-tabla" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginBottom: 6 }}>
        {acciones}
        {detalle && <button type="button" className="btn-secondary cp3-boton-ir" onClick={alternarTodas} title={`${todasCerradas ? 'Abrir' : 'Cerrar'} todos los ${nombreDetalle}`}>{todasCerradas ? 'Abrir todos' : 'Cerrar todos'}</button>}
        <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
      </div>
      <ChipsFiltros cf={cf} />
      {/* La tarjeta del Dashboard apaga las «tablas vivas»: data-viva-en-modal las activa aquí (columnas fijas y arrastre), sin tocar el alto. */}
      <div className="tasks-table-wrapper" data-viva-en-modal="" style={altoMax ? { maxHeight: altoMax } : undefined}>
        {/* La columna de la flecha cuenta como fija: sin sumarla, quedaría fija la flecha y no el nombre. */}
        <table className="tasks-table resizable-table" aria-label={titulo} ref={tablaRef} data-fijas={Math.min(2, fijas + (detalle ? 1 : 0))}>
          <thead>
            <tr>
              {detalle && <th className="col-flecha" style={{ width: 48 }} aria-label="Abrir o cerrar" />}
              {cols.map((c) => (
                <th key={c.key} className={`${c.total ? 'col-total' : ''}${c.envolverTitulo ? ' th-envolver' : ''}`.trim() || undefined} title={c.etiqueta} style={{ textAlign: c.derecha ? 'right' : undefined, width: anchoInicial(c) + (margenFlotante && c === cols[cols.length - 1] ? 80 : 0) }}>
                  {c.sinFiltro ? <span className="visually-hidden">{c.etiqueta}</span> : <>{c.etiqueta} <ColumnFilter cf={cf} col={c.key} orden={cf.ordenDe(c.key)} /></>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cf.filas.length === 0 ? (
              <FilaSinResultados columnas={cols.length + (detalle ? 1 : 0)} mensaje={filas.length === 0 ? vacio : 'Ningún dato coincide con los filtros.'} onLimpiar={filas.length === 0 ? undefined : cf.limpiar} />
            ) : (
              cf.filas.map((f) => {
                const k = clave(f);
                const filasDetalle = detalle ? detalle(f) : [];
                const hayDetalle = !!detalle && !(ocultarDetalleSiUno && filasDetalle.length <= 1);
                const abierta = hayDetalle && (cerradas.has(k) ? cerradoAlInicio : !cerradoAlInicio);
                return (
                  <Fragment key={k}>
                    <tr className={hayDetalle ? 'fila-desplegable' : undefined} onClick={hayDetalle ? (e) => { if (!(e.target as HTMLElement).closest('a, input, select, textarea, button:not(.fila-chevron)')) alternar(k); } : undefined}>
                      {detalle && (
                        <td style={{ width: 48, paddingRight: 0 }}>
                          {/* El clic sube a la fila, que es la que abre y cierra; el botón queda para el teclado y los lectores de pantalla. */}
                          {!hayDetalle ? <span className="fila-chevron-hueco" aria-hidden="true" /> : <button type="button" className="fila-chevron" aria-expanded={abierta} aria-label={`${abierta ? 'Ocultar' : 'Mostrar'} ${nombreDetalle}${nombreFila ? ` de ${nombreFila(f)}` : ''}`} title={`${abierta ? 'Ocultar' : 'Mostrar'} ${nombreDetalle}${nombreFila ? ` de ${nombreFila(f)}` : ''}`}>
                            {abierta ? <ChevronDown size={18} aria-hidden /> : <ChevronRight size={18} aria-hidden />}
                          </button>}
                        </td>
                      )}
                      {cols.map((c) => (<td key={c.key} className={`${c.total ? 'col-total' : ''}${c.nowrap ? ' col-nowrap' : ''}`.trim() || undefined} style={{ textAlign: c.derecha ? 'right' : undefined }}>{c.celda(f)}</td>))}
                    </tr>
                    {abierta && filasDetalle.map((d) => (
                      <tr key={d.clave} className={`tabla-informe-subfila${d.onClick ? ' tabla-informe-subfila--clic' : ''}`} onClick={d.onClick} title={d.title}>
                        <td />
                        {cols.map((c) => (<td key={c.key} className={`${c.total ? 'col-total' : ''}${c.nowrap ? ' col-nowrap' : ''}`.trim() || undefined} style={{ textAlign: c.derecha ? 'right' : undefined }}>{d.celdas[c.key] ?? ''}</td>))}
                      </tr>
                    ))}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {pie}
    </div>
  );
}
