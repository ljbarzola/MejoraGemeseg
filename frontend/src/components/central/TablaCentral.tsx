import { Fragment, useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import ExportTableButton from '../common/ExportTableButton';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import type { ColumnaFiltro } from '../../utils/columnFilters';
import '../../styles/central.css';
import '../../styles/central-cuentas.css';

export interface ColumnaCentral<T> {
  key: string;
  label: string;
  ancho: number;
  /** No se ve de entrada; se activa en «Columnas». */
  oculta?: boolean;
  /** Cómo se filtra y ordena (tipo y de dónde sale el dato). */
  filtro: Omit<ColumnaFiltro<T>, 'key' | 'etiqueta'>;
  render: (fila: T) => ReactNode;
}

/** Casillas en la primera columna. Las acciones reciben solo lo marcado que además está a la vista (con los filtros puestos). */
export interface SeleccionCentral<T> {
  ids: Set<number>;
  onCambio: (ids: Set<number>) => void;
  puede: (f: T) => boolean;
  nombre: (f: T) => string;
  acciones: (marcadas: T[]) => ReactNode;
}

function Casilla({ filas, ids, idFila, etiqueta, onCambio }: { filas: number[]; ids: Set<number>; idFila?: number; etiqueta: string; onCambio: (ids: Set<number>) => void }) {
  const objetivo = idFila !== undefined ? [idFila] : filas;
  const marcadas = objetivo.filter((i) => ids.has(i)).length;
  const todas = objetivo.length > 0 && marcadas === objetivo.length;
  return (
    <input type="checkbox" className="central-check" aria-label={etiqueta} title={objetivo.length ? undefined : 'No hay nada que puedas marcar'} disabled={objetivo.length === 0} checked={todas}
      ref={(el) => { if (el) el.indeterminate = marcadas > 0 && !todas; }}
      onClick={(e) => e.stopPropagation()}
      onChange={() => { const n = new Set(ids); objetivo.forEach((i) => (todas ? n.delete(i) : n.add(i))); onCambio(n); }} />
  );
}

/** Filas que se pintan de entrada y con cada «Mostrar más». */
const TRAMO = 200;

/**
 * La tabla de la Central, con las piezas comunes de la app: filtro y orden en cada cabecera, «Columnas», limpiar
 * filtros y anchos ajustables. La primera columna siempre se ve.
 *
 * Solo se pintan las filas por tramos; filtrar, ordenar, agrupar, marcar y exportar trabajan sobre todas.
 */
export default function TablaCentral<T>(props: {
  clave: string;
  filas: T[];
  columnas: ColumnaCentral<T>[];
  idFila: (f: T) => number;
  buscar: (f: T) => string;
  ejemploBusqueda: string;
  vacio: string;
  acciones?: (f: T) => ReactNode;
  claseFila?: (f: T) => string;
  onFila?: (f: T) => void;
  /** Controles extra junto al buscador (p. ej. un chip de enlace). */
  barra?: ReactNode;
  /** Agrupa las filas; los grupos salen en el orden en que aparece su primera fila. */
  grupo?: (f: T) => { clave: string; etiqueta: string };
  resumenGrupo?: (filas: T[]) => string;
  seleccion?: SeleccionCentral<T>;
  /** Botón «Exportar» con las filas que se ven; `valor` da el texto de cada celda. */
  exportar?: { titulo: string; valor: (f: T, key: string) => string | number | null | undefined };
  /** '' = un botón de icono; 'col-acciones--dos' = dos iconos o un botón corto. */
  anchoAcciones?: '' | 'col-acciones--dos' | 'col-acciones--ancha';
}) {
  const {
    clave, filas, columnas, idFila, buscar, ejemploBusqueda, vacio, acciones, claseFila, onFila, barra, grupo, resumenGrupo, seleccion, exportar, anchoAcciones = 'col-acciones--ancha',
  } = props;
  const [busqueda, setBusqueda] = useState('');
  const [fija, ...elegibles] = columnas;
  const prefs = useColumnPreferences(clave, elegibles.filter((c) => !c.oculta).map((c) => c.key));
  const visibles = prefs.visible.map((k) => elegibles.find((c) => c.key === k)).filter((c): c is ColumnaCentral<T> => !!c);
  const mostradas = [fija, ...visibles];
  const tablaRef = useResizableColumns(clave, mostradas.map((c) => c.key));
  const cf = useColumnFilters<T>(filas, columnas.map((c) => ({ key: c.key, etiqueta: c.label, ...c.filtro })));
  const buscado = useDeferredValue(busqueda);
  const resultado = useMemo(() => {
    const q = buscado.trim().toLowerCase();
    return q ? cf.filas.filter((f) => buscar(f).toLowerCase().includes(q)) : cf.filas;
  }, [cf.filas, buscado, buscar]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiar = () => { setBusqueda(''); cf.limpiar(); };
  const total = mostradas.length + (acciones ? 1 : 0);
  const [plegados, setPlegados] = useState<Set<string>>(new Set());
  const grupos = useMemo(() => {
    if (!grupo) return null;
    const m = new Map<string, { etiqueta: string; filas: T[] }>();
    for (const f of resultado) {
      const g = grupo(f);
      const ya = m.get(g.clave);
      if (ya) ya.filas.push(f);
      else m.set(g.clave, { etiqueta: g.etiqueta, filas: [f] });
    }
    return [...m.entries()];
  }, [resultado, grupo]);
  const marcables = (fs: T[]) => (seleccion ? fs.filter(seleccion.puede).map(idFila) : []);
  const marcadas = seleccion ? resultado.filter((f) => seleccion.puede(f) && seleccion.ids.has(idFila(f))) : [];
  const plegar = (clave: string) => setPlegados((p) => { const n = new Set(p); if (!n.delete(clave)) n.add(clave); return n; });

  // Al cambiar la búsqueda o los filtros se vuelve al primer tramo; un refresco de datos no lo cambia.
  const firma = `${buscado}|${JSON.stringify(cf.filtros)}`;
  const [tramos, setTramos] = useState({ firma, limite: TRAMO });
  const limite = tramos.firma === firma ? tramos.limite : TRAMO;
  const desplegadas = grupos ? grupos.reduce((n, [c, g]) => n + (plegados.has(c) ? 0 : g.filas.length), 0) : resultado.length;

  const pintar = (f: T) => (
    <tr key={idFila(f)} className={`${claseFila?.(f) ?? ''}${onFila ? ' central-fila-clic' : ''}`} onClick={onFila ? () => onFila(f) : undefined}>
      {mostradas.map((c, i) => (
        <td key={c.key}>
          {seleccion && i === 0 ? (
            <span className="central-con-check">
              <Casilla filas={[]} idFila={seleccion.puede(f) ? idFila(f) : undefined} ids={seleccion.ids} etiqueta={`Marcar ${seleccion.nombre(f)}`} onCambio={seleccion.onCambio} />
              {c.render(f)}
            </span>
          ) : c.render(f)}
        </td>
      ))}
      {acciones && <td className={`col-acciones ${anchoAcciones}`} onClick={(e) => e.stopPropagation()}>{acciones(f)}</td>}
    </tr>
  );

  const pintarCuerpo = () => {
    if (!grupos) return resultado.slice(0, limite).map(pintar);
    let quedan = limite;
    return grupos.map(([clave, g]) => {
      // Agotado el tramo no se pintan más grupos: salen con «Mostrar más».
      if (quedan <= 0) return null;
      const abierto = !plegados.has(clave);
      const parte = abierto ? g.filas.slice(0, quedan) : [];
      quedan -= parte.length;
      return (
        <Fragment key={clave}>
          <tr className="central-grupo">
            <td colSpan={total}>
              <span className="central-con-check">
                {seleccion && <Casilla filas={marcables(g.filas)} ids={seleccion.ids} etiqueta={`Marcar el grupo ${g.etiqueta}`} onCambio={seleccion.onCambio} />}
                <button type="button" className="central-grupo-boton" aria-expanded={abierto} onClick={() => plegar(clave)}>
                  {abierto ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
                  <strong>{g.etiqueta}</strong>
                  <span className="central-grupo-cuenta">{g.filas.length}</span>
                  {resumenGrupo && <span className="central-grupo-resumen">{resumenGrupo(g.filas)}</span>}
                </button>
              </span>
            </td>
          </tr>
          {parte.map(pintar)}
        </Fragment>
      );
    });
  };
  // Escribir en el buscador no repinta las filas: solo cuando cambia lo que muestran (`props` cambia si repinta quien usa la tabla).
  const columnasVisibles = prefs.visible.join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cuerpo = useMemo(pintarCuerpo, [props, resultado, grupos, limite, plegados, columnasVisibles]);

  return (
    <>
      <div className="filter-bar central-barra">
        <div className="filter-bar-fields">
          <input className="central-buscar" value={busqueda} onChange={(e) => setBusqueda(e.target.value)}
            placeholder={ejemploBusqueda} aria-label="Buscar en la tabla" />
          {barra}
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu columns={elegibles} visible={prefs.visible} pinned={prefs.pinned} maxPinned={prefs.maxPinned}
            fixedLabel={fija.label} onApply={(keys, fijas) => prefs.set(keys, fijas)} />
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
          {exportar && (
            <ExportTableButton titulo={exportar.titulo} columns={columnas.map((c) => ({ key: c.key, label: c.label }))}
              defaultKeys={mostradas.map((c) => c.key)} rows={resultado} getValue={exportar.valor} ruta="/central/exportar-tabla" />
          )}
        </div>
      </div>
      <ChipsFiltros cf={cf} />
      {seleccion && marcadas.length > 0 && (
        <div className="central-lote" role="region" aria-label="Eventos marcados">
          <strong>{marcadas.length} {marcadas.length === 1 ? 'marcado' : 'marcados'}</strong>
          {seleccion.acciones(marcadas)}
          <button type="button" className="btn-secondary" onClick={() => seleccion.onCambio(new Set())}>Quitar marcas</button>
        </div>
      )}
      <div className="admin-section central-tarjeta">
        {filas.length === 0 ? (
          <div className="empty-state"><div>{vacio}</div></div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table central-tabla" ref={tablaRef} data-fijas={prefs.fijas}>
              <thead>
                <tr>
                  {mostradas.map((c, i) => (
                    <th key={c.key} style={{ width: c.ancho }}>{seleccion && i === 0 && <Casilla filas={marcables(resultado)} ids={seleccion.ids} etiqueta="Marcar todo lo que cumple la búsqueda y los filtros" onCambio={seleccion.onCambio} />}{c.label} <ColumnFilter cf={cf} col={c.key} orden={cf.ordenDe(c.key)} /></th>
                  ))}
                  {acciones && <th className={`col-acciones ${anchoAcciones}`}><span className="visually-hidden">Acciones</span></th>}
                </tr>
              </thead>
              <tbody>
                {resultado.length === 0 && (
                  <FilaSinResultados columnas={total} mensaje="Nada coincide con la búsqueda o los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />
                )}
                {cuerpo}
              </tbody>
            </table>
            {desplegadas > limite && (
              <div className="central-mas">
                <span className="central-nota">Se muestran {limite} de {desplegadas} filas.</span>
                <button type="button" className="btn-secondary" onClick={() => setTramos({ firma, limite: limite + TRAMO })}>Mostrar más</button>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
