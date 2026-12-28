import type { MaterialRastrillo, TipoArticulo } from '../../../types/inventario';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { nombreArticulo, pluralUnidad } from './inventarioUi';

type Fila = MaterialRastrillo['material'][number];

/** Municiones, chalecos y demás material guardado en la armería. Solo lectura. */
export default function MaterialRastrilloTabla({ material, etiquetaTipo }: { material: Fila[]; etiquetaTipo: Record<TipoArticulo, string> }) {
  const tablaRef = useResizableColumns('inv-rastrillo-material', ['articulo', 'tipo', 'cantidad']);
  const cf = useColumnFilters<Fila>(material, [
    { key: 'articulo', etiqueta: 'Material', tipo: 'texto', getValue: (m) => nombreArticulo(m.nombre, m.variante) },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', getValues: (m) => ({ valor: m.tipo, etiqueta: etiquetaTipo[m.tipo] ?? m.tipo }) },
    { key: 'cantidad', etiqueta: 'Cantidad', tipo: 'numero', getValue: (m) => m.cantidad },
  ]);
  if (material.length === 0) return null;
  return (
    <div className="admin-section" style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 10 }}>
        <h3 style={{ margin: 0, fontSize: '1rem', color: 'var(--azul-oscuro)' }}>Municiones y material guardado</h3>
        <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
      </div>
      <ChipsFiltros cf={cf} />
      <div className="tasks-table-wrapper">
        <table className="tasks-table resizable-table cf-pegado" ref={tablaRef} aria-label="Material guardado en el rastrillo">
          <thead>
            <tr>
              <th style={{ width: '50%' }}>Material <ColumnFilter cf={cf} col="articulo" orden={cf.ordenDe('articulo')} /></th>
              <th style={{ width: '25%' }}>Tipo <ColumnFilter cf={cf} col="tipo" orden={cf.ordenDe('tipo')} /></th>
              <th style={{ width: '25%' }}>Cantidad <ColumnFilter cf={cf} col="cantidad" orden={cf.ordenDe('cantidad')} /></th>
            </tr>
          </thead>
          <tbody>
            {cf.filas.length === 0 && <FilaSinResultados columnas={3} mensaje="No hay material que coincida con los filtros." onLimpiar={cf.limpiar} />}
            {cf.filas.map((m) => (
              <tr key={m.id}>
                <td style={{ fontWeight: 500 }}>{nombreArticulo(m.nombre, m.variante)}</td>
                <td>{etiquetaTipo[m.tipo] ?? m.tipo}</td>
                <td>{m.cantidad} {pluralUnidad(m.unidad, m.cantidad)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
