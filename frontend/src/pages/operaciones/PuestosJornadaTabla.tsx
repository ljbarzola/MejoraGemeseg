import { Link, useNavigate } from 'react-router-dom';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import FiltrarOrdenarMovil from '../../components/common/FiltrarOrdenarMovil';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import type { PuestoDeJornada } from '../../services/contratacion-publica.service';
import './listas-tarjetas.css';

const COLUMNAS = [
  { key: 'contrato', label: 'Contrato' },
  { key: 'entidad', label: 'Entidad' },
  { key: 'guardias', label: 'Guardias requeridos' },
];
const POR_DEFECTO = COLUMNAS.map((c) => c.key);

/** Los puestos que cuenta la tarjeta de jornada elegida en Resumen › Puestos. */
export default function PuestosJornadaTabla({ titulo, puestos }: { titulo: string; puestos: PuestoDeJornada[] }) {
  const navigate = useNavigate();
  const [busqueda, setBusqueda] = useEstadoRecordado('jornada-busqueda', '');
  const prefs = useColumnPreferences('op-puestos-jornada', POR_DEFECTO);
  const cf = useColumnFilters<PuestoDeJornada>(puestos, [
    { key: 'puesto', etiqueta: 'Puesto', tipo: 'texto', getValue: (p) => p.nombre },
    { key: 'contrato', etiqueta: 'Contrato', tipo: 'valores', getValues: (p) => ({ valor: String(p.contratoId), etiqueta: p.contratoNumero }) },
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'valores', getValues: (p) => ({ valor: p.entidadNombre, etiqueta: p.entidadNombre }) },
    { key: 'guardias', etiqueta: 'Guardias requeridos', tipo: 'numero', getValue: (p) => p.guardias },
  ], { clave: 'puestos-jornada' });

  const texto = busqueda.trim().toLowerCase();
  const filas = texto
    ? cf.filas.filter((p) => `${p.nombre} ${p.contratoNumero} ${p.entidadNombre}`.toLowerCase().includes(texto))
    : cf.filas;
  const hayFiltros = cf.hayFiltros || texto !== '';
  const limpiar = () => { cf.limpiar(); setBusqueda(''); };
  const visibles = prefs.visible.map((k) => COLUMNAS.find((c) => c.key === k)).filter((c): c is (typeof COLUMNAS)[number] => !!c);
  for (const c of COLUMNAS) if (cf.filtro(c.key) && !visibles.some((v) => v.key === c.key)) visibles.push(c);
  const tablaRef = useResizableColumns('op-puestos-jornada-v1', ['puesto', ...visibles.map((c) => c.key)]);
  const guardias = filas.reduce((s, p) => s + p.guardias, 0);

  return (
    <section aria-label={titulo}>
      <h3 style={{ margin: '4px 0 10px', fontSize: '1rem', color: 'var(--azul-oscuro)' }}>
        {titulo}: {filas.length} {filas.length === 1 ? 'puesto' : 'puestos'}, {guardias} {guardias === 1 ? 'guardia requerido' : 'guardias requeridos'}
      </h3>
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por puesto, contrato o entidad..." className="filtro-buscar" aria-label="Buscar puestos" />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu columns={COLUMNAS} visible={prefs.visible} fixedLabel="Puesto" onApply={async (keys) => { await prefs.set(keys); }} />
          <FiltrarOrdenarMovil cf={cf} ordenDe={cf.ordenDe} ordenables={['puesto', ...visibles.map((c) => c.key)]} resultados={filas.length} />
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} visibles={filas.length} />
      <div className="admin-section">
        <div className="tasks-table-wrapper op-tarjetas">
          <table className="tasks-table resizable-table" ref={tablaRef}>
            <thead>
              <tr>
                <th>Puesto <ColumnFilter cf={cf} col="puesto" orden={cf.ordenDe('puesto')} /></th>
                {visibles.map((c) => <th key={c.key}>{c.label} <ColumnFilter cf={cf} col={c.key} orden={cf.ordenDe(c.key)} /></th>)}
              </tr>
            </thead>
            <tbody>
              {filas.length === 0 && <FilaSinResultados columnas={visibles.length + 1} mensaje="No hay puestos con esos filtros." onLimpiar={hayFiltros ? limpiar : undefined} />}
              {filas.map((p) => (
                <tr key={p.id} onClick={() => navigate(`/operaciones/contratos/${p.contratoId}`)} style={{ cursor: 'pointer' }}>
                  <td data-label="Puesto">{p.nombre}</td>
                  {visibles.map((c) => (
                    <td key={c.key} data-label={c.label}>
                      {c.key === 'contrato' ? (
                        <Link to={`/operaciones/contratos/${p.contratoId}`} className="enlace-tabla" style={{ fontFamily: 'monospace', fontWeight: 600 }} onClick={(e) => e.stopPropagation()}>{p.contratoNumero}</Link>
                      ) : c.key === 'entidad' ? p.entidadNombre : p.guardias}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
