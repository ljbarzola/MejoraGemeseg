import { useMemo, type ReactNode } from 'react';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import type { ColumnaFiltro, FiltrosColumna } from '../../utils/columnFilters';
import './tablaInforme.css';

// Tabla del informe de Contratación Pública (2026-12-15) con el formato de las demás: filtro y orden en la cabecera de cada
// columna (botón único), chips de filtros activos y «Limpiar filtros». Cada columna dice cómo se filtra y cómo se pinta.

export interface ColumnaTabla<T> {
  key: string;
  etiqueta: string;
  filtro: Omit<ColumnaFiltro<T>, 'key' | 'etiqueta'>;
  celda: (f: T) => ReactNode;
  derecha?: boolean;
  ancho?: number;
}

export default function TablaFiltrable<T>({
  filas, columnas, visibles, vacio, pie, clave, titulo, inicial,
}: {
  filas: T[];
  columnas: ColumnaTabla<T>[];
  /** Keys visibles (si la pantalla deja elegir columnas); por defecto todas. */
  visibles?: string[];
  vacio: string;
  pie?: ReactNode;
  clave: (f: T) => string | number;
  titulo?: string;
  /** Filtros con los que abre la tabla (enlaces del Dashboard). Solo cuentan en el primer render. */
  inicial?: FiltrosColumna;
}) {
  const defs = useMemo(() => columnas.map((c) => ({ key: c.key, etiqueta: c.etiqueta, ...c.filtro }) as ColumnaFiltro<T>), [columnas]);
  const cf = useColumnFilters<T>(filas, defs, inicial ? { inicial } : undefined);
  const cols = visibles ? visibles.map((k) => columnas.find((c) => c.key === k)).filter((c): c is ColumnaTabla<T> => !!c) : columnas;
  return (
    <div className="tabla-informe">
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>
        <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
      </div>
      <ChipsFiltros cf={cf} />
      <div className="tasks-table-wrapper">
        <table className="tasks-table" aria-label={titulo}>
          <thead>
            <tr>
              {cols.map((c) => (
                <th key={c.key} style={{ textAlign: c.derecha ? 'right' : undefined, minWidth: c.ancho }}>
                  {c.etiqueta} <ColumnFilter cf={cf} col={c.key} orden={cf.ordenDe(c.key)} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cf.filas.length === 0 ? (
              <FilaSinResultados columnas={cols.length} mensaje={filas.length === 0 ? vacio : 'Ningún dato coincide con los filtros.'} onLimpiar={filas.length === 0 ? undefined : cf.limpiar} />
            ) : (
              cf.filas.map((f) => (
                <tr key={clave(f)}>
                  {cols.map((c) => (<td key={c.key} style={{ textAlign: c.derecha ? 'right' : undefined }}>{c.celda(f)}</td>))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {pie}
    </div>
  );
}
