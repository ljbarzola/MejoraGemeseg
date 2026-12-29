import { Children, isValidElement, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { Search } from 'lucide-react';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import ExportTableButton, { type ExportableColumn } from '../../components/common/ExportTableButton';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import FiltrarOrdenarMovil from '../../components/common/FiltrarOrdenarMovil';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { usePerm } from '../../contexts/PermissionsContext';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useSortableTable } from '../../hooks/useSortableTable';
import type { ColumnaFiltro } from '../../utils/columnFilters';
import { exportarExcel, type CeldaExcel, type TipoColumnaExcel } from './exportarExcel';
import { Ayuda } from './ui';
import './cacao-tablas.css';
import './cacao-ux.css';

/**
 * Las tablas de listado de Cacao (proveedores, recepciones, lotes, liquidaciones…) comparten
 * la misma receta de la app: botón «Columnas», botón único de ordenar y filtrar en cada encabezado
 * (`filtro`), ancho de columnas que se arrastra, búsqueda y exportación a Excel. Se arma aquí una sola vez para que
 * las pantallas se comporten igual y no copien 60 líneas cada una.
 *
 * Uso: la pantalla define sus columnas, pone `buscador`, `selectorColumnas` y `botonExportar`
 * en su barra de filtros y `tabla` donde iba su <table>. `limpiarBusqueda` / `hayBusqueda`
 * son para su botón de limpiar filtros.
 */
export interface ColumnaCacao<T> {
  key: string;
  label: string;
  /** Valor por el que se ordena al pulsar el encabezado. Sin él, la columna no ordena. */
  orden?: (fila: T) => string | number | null | undefined;
  /**
   * Filtro de la columna en su encabezado (el botón único de ordenar y filtrar, igual que en las demás tablas
   * de la app). Se declara como en `useColumnFilters` sin `key` ni `etiqueta`: salen de la columna. Sin él, la
   * columna solo ordena (si tiene `orden`).
   */
  filtro?: Omit<ColumnaFiltro<T>, 'key' | 'etiqueta'>;
  /** Lo que se pinta en la celda. */
  celda: (fila: T) => ReactNode;
  /** Clase extra de la celda (p. ej. `tasks-table-title` en la columna principal). */
  clase?: string;
  /** Alinea el encabezado y las celdas a la derecha (cifras). */
  derecha?: boolean;
  /**
   * Es dinero (costo, precio, valor, margen): solo se muestra a quien tiene el permiso «Cacao · Pagos y cobros»
   * (CACAO_PAGOS). Para el resto la columna no existe: ni se ve, ni sale en «Columnas», ni en el Excel.
   */
  dinero?: boolean;
  /** Una línea simple que explica el término de la cabecera (Tara, Castigo…): sale como icono «?» con title junto al nombre. */
  ayuda?: string;
  /** La cabecera nunca se parte en dos líneas: la columna se ensancha lo justo para el texto (p. ej. «31–60 días»). */
  unaLinea?: boolean;
  /** El ancho de `ancho` manda aunque el nombre sea largo: la cabecera baja a dos líneas en vez de ensanchar la columna. */
  anchoExacto?: boolean;
  /** Arranca oculta (cada persona la puede mostrar con «Columnas»). */
  ocultaPorDefecto?: boolean;
  /** Ancho inicial en px (por defecto 110). Con `table-layout: fixed`, una columna sin ancho queda aplastada por las que sí lo tienen. */
  ancho?: number;
  /**
   * Cómo sale en el Excel. Sin esto se usa el valor de `orden` (los números como número, el texto
   * como texto). `tipo: 'fecha'` convierte una marca de tiempo en fecha; `valor` sirve cuando lo
   * que se ordena no es lo que se quiere ver (un código, una etiqueta). `titulo` agrega la unidad.
   */
  excel?: { tipo?: TipoColumnaExcel; titulo?: string; valor?: (fila: T) => CeldaExcel };
}

const ANCHO_POR_DEFECTO = 110;

/** Nombre del listado en la ventana de exportar y en el PDF; el resto sale de la `clave` de la tabla. */
const TITULOS_EXPORTAR: Record<string, string> = {
  'fijaciones-4': 'fijaciones de precio',
  'liquidacion-lineas': 'líneas de la liquidación',
  'dashboard-acopio-proveedores': 'proveedores por acopio',
  'dashboard-dinero-proveedores': 'proveedores por dinero',
  'embarque-lotes': 'lotes del embarque',
};

/** La celda como texto, para la vista previa, el PDF y el CSV (el Excel conserva números y fechas). */
function textoCelda(v: CeldaExcel, tipo?: TipoColumnaExcel): string | number {
  if (v === null || v === undefined) return '';
  // En UTC, igual que la fecha que queda escrita en el Excel.
  if (v instanceof Date) return v.toLocaleDateString('es-EC', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
  if (typeof v !== 'number') return v;
  if (tipo === 'moneda') return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (tipo === 'porcentaje') return `${v}%`;
  return v;
}

/** ¿Pantalla de celular? En el celular la tabla se ve como tarjetas (2026-12-21). */
function useEsCelular() {
  const consulta = '(max-width: 640px)';
  const [es, setEs] = useState(() => typeof window !== 'undefined' && window.matchMedia(consulta).matches);
  useEffect(() => {
    const mq = window.matchMedia(consulta);
    const cambio = () => setEs(mq.matches);
    mq.addEventListener('change', cambio);
    return () => mq.removeEventListener('change', cambio);
  }, []);
  return es;
}
/**
 * Caja de la tabla con muchas columnas (2026-12-22, ronda 10). Si las columnas elegidas no caben a lo ancho, la caja se desplaza de
 * lado y la columna fija de «Acciones» tapa lo que pasa por debajo. Para que eso no confunda:
 *  - la barra de desplazamiento horizontal tiene que estar a la vista sin bajar la página: la caja mide como máximo lo que queda de
 *    pantalla bajo ella (menos un margen para los botones flotantes, que no se mueven);
 *  - `data-hay-mas` marca que todavía hay columnas a la derecha: el CSS pone una sombra en el borde de «Acciones».
 */
const RESERVA_BOTONES_FLOTANTES = 84;
const ALTO_MINIMO_CAJA = 320;
function useCajaDesplazable(caja: HTMLElement | null) {
  useEffect(() => {
    if (!caja) return;
    const tabla = caja.querySelector('table');
    const ajustar = () => {
      const desborda = caja.scrollWidth > caja.offsetWidth - 1;
      caja.toggleAttribute('data-hay-mas', desborda && caja.scrollLeft + caja.clientWidth < caja.scrollWidth - 1);
      if (!desborda) {
        caja.style.removeProperty('max-height');
        return;
      }
      const arribaEnPagina = caja.getBoundingClientRect().top + window.scrollY;
      const alto = Math.max(ALTO_MINIMO_CAJA, window.innerHeight - arribaEnPagina - RESERVA_BOTONES_FLOTANTES);
      caja.style.maxHeight = `${Math.round(Math.min(alto, window.innerHeight - 110))}px`;
    };
    ajustar();
    const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(ajustar) : null;
    if (obs && tabla) obs.observe(tabla);
    window.addEventListener('resize', ajustar);
    caja.addEventListener('scroll', ajustar, { passive: true });
    return () => {
      obs?.disconnect();
      window.removeEventListener('resize', ajustar);
      caja.removeEventListener('scroll', ajustar);
      caja.removeAttribute('data-hay-mas');
      caja.style.removeProperty('max-height');
    };
  }, [caja]);
}

/** Cuántos datos (además del principal) muestra cada tarjeta del celular: las primeras columnas visibles. */
const DATOS_POR_TARJETA = 6;

/** Ancho mínimo para que el encabezado (en mayúsculas, con el icono de orden) no se corte. */
const anchoDe = (c: { label: string; ancho?: number; anchoExacto?: boolean; unaLinea?: boolean }) =>
  c.unaLinea ? Math.max(c.ancho ?? ANCHO_POR_DEFECTO, Math.ceil(c.label.length * 8.4 + 50)) : c.anchoExacto && c.ancho ? c.ancho : Math.max(c.ancho ?? ANCHO_POR_DEFECTO, Math.ceil((c.label.length + 2) * 11.2 + 22));

/**
 * ¿Lo que devolvió `acciones(fila)` está vacío? Null, false, texto vacío o un contenedor (div, fragmento) cuyo contenido
 * también lo está. Un componente (p. ej. el menú «…») cuenta como contenido: decide por sí mismo si pinta algo.
 */
function accionesVacias(nodo: ReactNode): boolean {
  if (nodo === null || nodo === undefined || typeof nodo === 'boolean' || nodo === '') return true;
  if (Array.isArray(nodo)) return nodo.every(accionesVacias);
  if (isValidElement<{ children?: ReactNode }>(nodo)) {
    const t = nodo.type;
    if ((typeof t === 'string' && t !== 'button' && t !== 'a' && t !== 'input') || typeof t === 'symbol') {
      return Children.toArray(nodo.props.children).every(accionesVacias);
    }
    return false;
  }
  return false;
}

/** Minúsculas y sin tildes, para que «cooperativa» encuentre «Cooperativa» y «rio» encuentre «Río». */
const normalizar = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function useTablaCacao<T>({
  clave,
  filas,
  principal,
  columnas: columnasEntrada,
  acciones: accionesEntrada,
  anchoAcciones,
  ordenInicial,
  direccionInicial = 'asc',
  idFila,
  estiloFila,
  pie,
  recordar = true,
}: {
  /** `false` en tablas dentro de una ventana: no se recuerdan búsqueda, filtros ni orden. */
  recordar?: boolean;
  /** Nombre único de la tabla: guarda por persona qué columnas ve (`columnas:cacao-<clave>`). */
  clave: string;
  filas: T[];
  /** Columna que siempre se ve y va primero (no se puede ocultar). */
  principal: ColumnaCacao<T>;
  /** Columnas que cada persona puede mostrar u ocultar, en su orden por defecto. */
  columnas: ColumnaCacao<T>[];
  /** Celda de acciones de la fila (botones). Sin ella no hay columna de acciones. */
  acciones?: (fila: T) => ReactNode;
  /** Ancho de la columna de acciones en px (por defecto 160): una lista con un solo botón corto («Ver») no necesita tanto. */
  anchoAcciones?: number;
  ordenInicial?: string;
  direccionInicial?: 'asc' | 'desc';
  idFila: (fila: T) => string | number;
  /** Estilo de toda la fila (p. ej. fondo verde en una fijación ya hecha). */
  estiloFila?: (fila: T) => CSSProperties | undefined;
  /**
   * Fila de totales al pie de la tabla (kárdex, líneas de una liquidación, lotes de un embarque). La etiqueta («Total»)
   * va en la columna principal y cada columna visible pinta lo que diga `celdas[key]` (vacío si no tiene). La función
   * recibe las filas que se ven (con búsqueda y filtros) y todas las filas: cada pantalla elige cuál sumar.
   */
  pie?: { etiqueta?: ReactNode; celdas: Record<string, (visibles: T[], todas: T[]) => ReactNode> };
}) {
  const verDinero = usePerm().canView('CACAO_PAGOS');
  // Si ninguna fila tiene acciones para esta persona (p. ej. la báscula), la columna no se pinta ni su sombra.
  const hayAcciones = !!accionesEntrada && filas.some((f) => !accionesVacias(accionesEntrada(f)));
  const acciones = hayAcciones ? accionesEntrada : undefined;
  const esCelular = useEsCelular();
  const [cajaTabla, setCajaTabla] = useState<HTMLDivElement | null>(null);
  useCajaDesplazable(cajaTabla);
  const columnas = useMemo(
    () => columnasEntrada.filter((c) => verDinero || !c.dinero),
    [columnasEntrada, verDinero],
  );
  const columnPrefs = useColumnPreferences(
    `cacao-${clave}`,
    columnas.filter((c) => !c.ocultaPorDefecto).map((c) => c.key),
  );

  // Las keys guardadas que ya no existen (columna quitada en una versión nueva) se descartan.
  const visibles = columnPrefs.visible
    .map((key) => columnas.find((c) => c.key === key))
    .filter((c): c is ColumnaCacao<T> => !!c);

  // Las columnas cambian con el botón «Columnas»: los anchos guardados se ligan a la key de cada
  // una (no a su posición), si no, al ocultar una columna su ancho pasaría a la vecina.
  const tablaRef = useResizableColumns(
    `cacao-${clave}`,
    [principal.key, ...visibles.map((c) => c.key), ...(acciones ? ['acciones'] : [])],
  );

  // ─── Búsqueda: texto en cualquier columna (visible o no) cuyo valor sea texto o número ───
  const [busqueda, setBusqueda] = useEstadoRecordado(`busqueda:cacao-${clave}`, '', { recordar });
  const consulta = normalizar(busqueda.trim());
  const todas = useMemo(() => [principal, ...columnas], [principal, columnas]);
  const filasBuscadas = useMemo(() => {
    if (!consulta) return filas;
    return filas.filter((f) =>
      todas.some((c) => {
        if (c.excel?.tipo === 'fecha') return false;
        const v = c.excel?.valor ? c.excel.valor(f) : c.orden?.(f);
        return (typeof v === 'string' || typeof v === 'number') && normalizar(String(v)).includes(consulta);
      }),
    );
  }, [filas, consulta, todas]);

  // ─── Filtros por columna (botón único de ordenar y filtrar): primero se filtra, luego se ordena ───
  const cf = useColumnFilters<T>(
    filasBuscadas,
    todas.filter((c) => c.filtro).map((c) => ({ key: c.key, etiqueta: c.label, ...c.filtro! }) as ColumnaFiltro<T>),
    { clave: `cacao-${clave}`, recordar },
  );

  const campos: Record<string, (f: T) => string | number | null | undefined> = {};
  for (const c of [principal, ...columnas]) {
    if (c.orden) campos[c.key] = c.orden;
  }
  const { filas: ordenadas, thProps, ordenDe } = useSortableTable(
    cf.filas,
    campos,
    ordenInicial,
    direccionInicial,
    { clave: `cacao-${clave}`, recordar },
  );

  // ─── Exportar a Excel: lo que se ve (columnas elegidas, filtro y orden actuales) ───
  const valorExcel = (c: ColumnaCacao<T>, f: T): CeldaExcel => {
    if (c.excel?.valor) return c.excel.valor(f);
    const v = c.orden?.(f);
    if (c.excel?.tipo === 'fecha' && typeof v === 'number') return new Date(v);
    return v;
  };

  const porClave = new Map(todas.map((c) => [c.key, c]));
  const exportarEnExcel = async (elegidas: ExportableColumn[]) => {
    const cols = elegidas.map((e) => porClave.get(e.key)!);
    const datos = ordenadas.map((f) => cols.map((c) => valorExcel(c, f)));
    await exportarExcel({
      nombre: clave,
      columnas: cols.map((c, i) => {
        const primero = datos.map((d) => d[i]).find((v) => v !== null && v !== undefined && v !== '');
        const inferido: TipoColumnaExcel = typeof primero === 'number' ? 'numero' : primero instanceof Date ? 'fecha' : 'texto';
        return { titulo: c.excel?.titulo ?? c.label, tipo: c.excel?.tipo ?? inferido };
      }),
      filas: datos,
    });
  };

  const encabezado = (c: ColumnaCacao<T>) => {
    const estilo = { width: anchoDe(c) };
    const clase = [c.derecha ? 'cc-num' : '', c.unaLinea ? 'cc-th-una' : c.anchoExacto ? 'cc-th-varias' : ''].filter(Boolean).join(' ') || undefined;
    const ayuda = c.ayuda ? <Ayuda texto={c.ayuda} /> : null;
    const filtro = c.orden || c.filtro ? <ColumnFilter cf={cf} col={c.key} etiqueta={c.label} orden={c.orden ? ordenDe(c.key) : undefined} /> : null;
    // El texto se parte en líneas por palabras, pero la última palabra va pegada al icono de ayuda (y, en las columnas de cifras, al del
    // filtro): así los iconos nunca quedan solos en otra línea ni se montan sobre el texto (2026-12-22, ronda 11).
    const palabras = c.label.split(' ');
    const ultima = palabras.pop() ?? '';
    const texto = (
      <>
        {palabras.length > 0 && <>{palabras.join(' ')} </>}
        <span className="cc-th-fin">{ultima}{ayuda}{c.derecha && filtro ? <> {filtro}</> : null}</span>
      </>
    );
    return c.orden ? (
      <th key={c.key} {...thProps(c.key)} className={[thProps(c.key).className, clase].filter(Boolean).join(' ') || undefined} style={estilo}>
        {texto}{!c.derecha && <> {filtro}</>}
      </th>
    ) : (
      <th key={c.key} className={clase} style={estilo}>{texto}{!c.derecha && filtro && <> {filtro}</>}</th>
    );
  };

  const buscador = (
    <label style={{ position: 'relative', flex: '1 1 260px', minWidth: 0, maxWidth: 420 }}>
      <span className="visually-hidden">Buscar en la tabla</span>
      <Search size={15} aria-hidden style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)', color: '#a0aec0' }} />
      <input
        type="search"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
        placeholder="Buscar…"
        style={{ width: '100%', padding: '8px 12px 8px 34px', border: '1.5px solid #e2e8f0', borderRadius: 10, fontSize: '0.88rem', background: '#fff' }}
      />
    </label>
  );

  // En el celular (≤ 768 px) «Filtrar y ordenar» va junto a «Columnas»: las tarjetas no tienen cabecera donde ordenar y filtrar.
  const selectorColumnas = (
    <>
      <FiltrarOrdenarMovil
        cf={cf}
        ordenDe={ordenDe}
        ordenables={[principal, ...columnas].filter((c) => c.orden).map((c) => ({ key: c.key, etiqueta: c.label }))}
        resultados={ordenadas.length}
      />
      <ColumnPickerMenu
        columns={columnas.map((c) => ({ key: c.key, label: c.label }))}
        visible={columnPrefs.visible}
        pinned={columnPrefs.pinned}
        maxPinned={columnPrefs.maxPinned}
        fixedLabel={principal.label}
        onApply={async (keys, fijas) => { await columnPrefs.set(keys, fijas); }}
      />
    </>
  );

  // Siempre visible (no aparece ni desaparece): se desactiva cuando no hay filas que exportar. Abre la ventana común:
  // vienen marcadas las columnas que se ven, en su orden; las ocultas se pueden agregar (las de dinero, solo con permiso).
  const botonExportar = (
    <ExportTableButton<T>
      etiqueta="Exportar"
      titulo={TITULOS_EXPORTAR[clave] ?? clave.replace(/-/g, ' ')}
      columns={todas.map((c) => ({ key: c.key, label: c.excel?.titulo ?? c.label }))}
      defaultKeys={[principal, ...visibles].map((c) => c.key)}
      rows={ordenadas}
      getValue={(f, key) => {
        const c = porClave.get(key);
        return c ? textoCelda(valorExcel(c, f), c.excel?.tipo) : '';
      }}
      excel={exportarEnExcel}
    />
  );

  const hayFiltrosActivos = consulta !== '' || cf.hayFiltros;
  const columnasTotales = 1 + visibles.length + (acciones ? 1 : 0);

  // Celular: una tarjeta por fila con el dato principal, las primeras columnas elegidas y las acciones siempre a la vista.
  const tarjetas = (
    <div className="cc-tarjetas">
      {ordenadas.length === 0 && filas.length > 0 && hayFiltrosActivos && (
        <div className="empty-state">
          Ningún registro coincide con la búsqueda y los filtros.{' '}
          <button type="button" className="enlace-tabla" onClick={() => { setBusqueda(''); cf.limpiar(); }}>Limpiar filtros</button>
        </div>
      )}
      {ordenadas.map((f) => (
        <article key={idFila(f)} className="cc-tarjeta" style={estiloFila?.(f)}>
          <div className="cc-tarjeta-cab">
            <span className="cc-tarjeta-etq">{principal.label}</span>
            <span className="cc-tarjeta-principal">{principal.celda(f)}</span>
          </div>
          <dl className="cc-tarjeta-datos">
            {visibles.slice(0, DATOS_POR_TARJETA).map((c) => (
              <div key={c.key} className="cc-tarjeta-par">
                <dt>{c.label}{c.ayuda && <Ayuda texto={c.ayuda} />}</dt>
                <dd className={c.derecha ? 'cc-num' : undefined}>{c.celda(f)}</dd>
              </div>
            ))}
          </dl>
          {acciones && <div className="cc-tarjeta-acciones">{acciones(f)}</div>}
        </article>
      ))}
      {pie && ordenadas.length > 0 && (
        <article className="cc-tarjeta">
          <div className="cc-tarjeta-cab">
            <span className="cc-tarjeta-etq">{pie.etiqueta ?? 'Total'}</span>
          </div>
          <dl className="cc-tarjeta-datos">
            {visibles.filter((c) => pie.celdas[c.key]).map((c) => (
              <div key={c.key} className="cc-tarjeta-par">
                <dt>{c.label}</dt>
                <dd className={c.derecha ? 'cc-num' : undefined}><strong>{pie.celdas[c.key](ordenadas, filas)}</strong></dd>
              </div>
            ))}
          </dl>
        </article>
      )}
    </div>
  );

  const tabla = esCelular ? (
    <>
      <ChipsFiltros cf={cf} />
      {tarjetas}
    </>
  ) : (
    <>
    <ChipsFiltros cf={cf} />
    <div className="tasks-table-wrapper cc-tabla-caja" ref={setCajaTabla}>
      <table className="tasks-table resizable-table cc-tabla" ref={tablaRef} data-fijas={columnPrefs.fijas}>
        <thead>
          <tr>
            {encabezado(principal)}
            {visibles.map(encabezado)}
            {acciones && (
              <th className="col-acciones col-acciones--ancha no-print" style={anchoAcciones ? { width: anchoAcciones } : undefined}>Acciones</th>
            )}
          </tr>
        </thead>
        <tbody>
          {ordenadas.length === 0 && filas.length > 0 && hayFiltrosActivos && (
            <FilaSinResultados
              columnas={columnasTotales}
              mensaje="Ningún registro coincide con la búsqueda y los filtros."
              onLimpiar={() => { setBusqueda(''); cf.limpiar(); }}
            />
          )}
          {ordenadas.map((f) => (
            <tr key={idFila(f)} style={estiloFila?.(f)}>
              <td className={[principal.clase, principal.derecha ? 'cc-num' : ''].filter(Boolean).join(' ') || undefined}>{principal.celda(f)}</td>
              {visibles.map((c) => (
                <td key={c.key} className={[c.clase, c.derecha ? 'cc-num' : ''].filter(Boolean).join(' ') || undefined}>{c.celda(f)}</td>
              ))}
              {acciones && <td className="col-acciones col-acciones--ancha no-print" style={anchoAcciones ? { width: anchoAcciones } : undefined}>{acciones(f)}</td>}
            </tr>
          ))}
        </tbody>
        {pie && ordenadas.length > 0 && (
          <tfoot>
            <tr>
              <td>{pie.etiqueta ?? 'Total'}</td>
              {visibles.map((c) => (
                <td key={c.key} className={c.derecha ? 'cc-num' : undefined}>{pie.celdas[c.key]?.(ordenadas, filas) ?? null}</td>
              ))}
              {acciones && <td className="col-acciones col-acciones--ancha no-print" />}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
    </>
  );

  return {
    tabla,
    selectorColumnas,
    buscador,
    botonExportar,
    /** Quita lo escrito en el buscador y los filtros de columna (para el botón de limpiar filtros de la pantalla). */
    limpiarBusqueda: () => { setBusqueda(''); cf.limpiar(); },
    /** ¿Hay algo escrito en el buscador o algún filtro de columna puesto? */
    hayBusqueda: busqueda.trim() !== '' || cf.hayFiltros,
    /** Cuántas filas quedan tras buscar; 0 con filtros activos significa «nada coincide». */
    filasVisibles: ordenadas.length,
    filasOrdenadas: ordenadas,
  };
}
