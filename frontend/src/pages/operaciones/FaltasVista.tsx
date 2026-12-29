import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import FiltrarOrdenarMovil from '../../components/common/FiltrarOrdenarMovil';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import { getAusencias } from '../../services/ausencias.service';
import { MOTIVO_AUSENCIA_LABEL, type AusenciaRegistrada } from '../../types/bitacoras';
import { filtroDeFecha, filtroDeValores, type FiltrosColumna } from '../../utils/columnFilters';
import { fechaCorta } from '../../utils/bitacoras';
import './listas-tarjetas.css';

/** Todo el historial: el servidor, sin esta fecha, solo entrega los últimos 30 días. */
const DESDE_SIEMPRE = '2000-01-01';

const COLUMNAS = [
  { key: 'guardia', label: 'Guardia' },
  { key: 'puesto', label: 'Puesto' },
  { key: 'contrato', label: 'Contrato' },
  { key: 'entidad', label: 'Entidad' },
  { key: 'motivo', label: 'Motivo' },
  { key: 'cubrio', label: 'Quién cubrió' },
  { key: 'registro', label: 'Registrada por' },
  { key: 'nota', label: 'Nota' },
];
const POR_DEFECTO = ['guardia', 'puesto', 'contrato', 'entidad', 'motivo', 'cubrio'];
const SIN_CUBRIR = 'Sin cubrir';

/** Filtros que trae un enlace (p. ej. la cifra «Faltas (30 días)» de Contratos): contrato y período. */
function delEnlace(p: URLSearchParams): FiltrosColumna {
  const f: FiltrosColumna = {};
  const contrato = p.get('contrato');
  if (contrato) f.contrato = filtroDeValores([contrato]);
  const desde = p.get('desde');
  const hasta = p.get('hasta');
  if (desde || hasta) f.fecha = filtroDeFecha({ atajo: 'personalizado', desde: desde ?? '', hasta: hasta ?? '' });
  return f;
}

/** Pestaña «Faltas» del Resumen de Operaciones: cada «No llegó» registrado, con quién cubrió. */
export default function FaltasVista() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [faltas, setFaltas] = useState<AusenciaRegistrada[] | null>(null);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('faltas-busqueda', '');
  const prefs = useColumnPreferences('op-faltas', POR_DEFECTO);

  const cargar = useCallback(() => {
    setError('');
    getAusencias(DESDE_SIEMPRE)
      .then(setFaltas)
      .catch((err) => { console.error(err); setError('No se pudieron cargar las faltas.'); });
  }, []);
  useEffect(cargar, [cargar]);

  const cubrio = (a: AusenciaRegistrada) => a.reemplazoNombre ?? SIN_CUBRIR;
  const cf = useColumnFilters<AusenciaRegistrada>(faltas ?? [], [
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', soloDia: true, getValue: (a) => a.fecha },
    { key: 'guardia', etiqueta: 'Guardia', tipo: 'valores', getValues: (a) => ({ valor: a.cedula, etiqueta: a.guardiaNombre }) },
    { key: 'puesto', etiqueta: 'Puesto', tipo: 'valores', getValues: (a) => ({ valor: String(a.puestoId), etiqueta: a.puestoNombre }) },
    { key: 'contrato', etiqueta: 'Contrato', tipo: 'valores', getValues: (a) => ({ valor: String(a.contratoId), etiqueta: a.contratoNumero }) },
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'valores', getValues: (a) => ({ valor: a.entidadNombre, etiqueta: a.entidadNombre }) },
    { key: 'motivo', etiqueta: 'Motivo', tipo: 'valores', getValues: (a) => ({ valor: a.motivo, etiqueta: MOTIVO_AUSENCIA_LABEL[a.motivo] ?? a.motivo }) },
    { key: 'cubrio', etiqueta: 'Quién cubrió', tipo: 'valores', getValues: (a) => ({ valor: cubrio(a), etiqueta: cubrio(a) }) },
    { key: 'registro', etiqueta: 'Registrada por', tipo: 'valores', getValues: (a) => ({ valor: a.registradaPorNombre, etiqueta: a.registradaPorNombre }) },
    { key: 'nota', etiqueta: 'Nota', tipo: 'texto', getValue: (a) => a.nota },
  ], { clave: 'faltas', inicial: delEnlace(params) });

  const texto = busqueda.trim().toLowerCase();
  const filas = texto
    ? cf.filas.filter((a) => `${a.guardiaNombre} ${a.cedula} ${a.puestoNombre} ${a.contratoNumero} ${a.entidadNombre} ${a.reemplazoNombre ?? ''}`.toLowerCase().includes(texto))
    : cf.filas;
  const hayFiltros = cf.hayFiltros || texto !== '';
  const limpiar = () => { cf.limpiar(); setBusqueda(''); };

  const visibles = prefs.visible.map((k) => COLUMNAS.find((c) => c.key === k)).filter((c): c is (typeof COLUMNAS)[number] => !!c);
  for (const c of COLUMNAS) if (cf.filtro(c.key) && !visibles.some((v) => v.key === c.key)) visibles.push(c);
  const tablaRef = useResizableColumns('op-faltas-v1', ['fecha', ...visibles.map((c) => c.key)]);
  const sinCubrir = filas.filter((a) => !a.reemplazoNombre).length;

  const celda = (a: AusenciaRegistrada, key: string) => {
    switch (key) {
      case 'guardia': return <div>{a.guardiaNombre}<div style={{ fontSize: '0.75rem', color: '#718096' }}>{a.cedula}</div></div>;
      case 'puesto': return a.puestoNombre;
      case 'contrato': return (
        <Link to={`/operaciones/contratos/${a.contratoId}`} className="enlace-tabla" style={{ fontFamily: 'monospace', fontWeight: 600 }} onClick={(e) => e.stopPropagation()}>
          {a.contratoNumero}
        </Link>
      );
      case 'entidad': return a.entidadNombre;
      case 'motivo': return <div>{MOTIVO_AUSENCIA_LABEL[a.motivo] ?? a.motivo}{a.hora ? <div style={{ fontSize: '0.75rem', color: '#718096' }}>a las {a.hora}</div> : null}</div>;
      case 'cubrio': return a.reemplazoNombre ?? <span className="status-badge" style={{ background: '#fffbeb', color: '#92400e' }}>{SIN_CUBRIR}</span>;
      case 'registro': return a.registradaPorNombre;
      case 'nota': return a.nota ?? <span style={{ color: '#a0aec0' }}>—</span>;
      default: return null;
    }
  };

  if (error) {
    return (
      <div className="empty-state">
        {error} <button type="button" className="btn-secondary" onClick={cargar}>Reintentar</button>
      </div>
    );
  }
  if (!faltas) return <div className="loading-state">Cargando faltas…</div>;

  return (
    <>
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por guardia, cédula, puesto, contrato, entidad o quien cubrió..."
            className="filtro-buscar"
            aria-label="Buscar faltas"
          />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={prefs.visible}
            fixedLabel="Fecha"
            onApply={async (keys) => { await prefs.set(keys); }}
          />
          <FiltrarOrdenarMovil cf={cf} ordenDe={cf.ordenDe} ordenables={['fecha', ...visibles.map((c) => c.key)]} resultados={filas.length} />
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} visibles={filas.length} />

      <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: '#4a5568' }}>
        <b>{filas.length}</b> {filas.length === 1 ? 'falta' : 'faltas'}{filas.length > 0 && <>, <b>{sinCubrir}</b> sin cubrir</>}. Las faltas se registran con «No llegó» en la pestaña Hoy.
      </p>

      <div className="admin-section">
        {faltas.length === 0 ? (
          <div className="empty-state">Todavía no hay faltas registradas.</div>
        ) : (
          <div className="tasks-table-wrapper op-tarjetas">
            <table className="tasks-table resizable-table" ref={tablaRef}>
              <thead>
                <tr>
                  <th>Fecha <ColumnFilter cf={cf} col="fecha" orden={cf.ordenDe('fecha', ['Más antiguas primero', 'Más recientes primero'])} /></th>
                  {visibles.map((c) => (
                    <th key={c.key}>{c.label} <ColumnFilter cf={cf} col={c.key} orden={cf.ordenDe(c.key)} /></th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && <FilaSinResultados columnas={visibles.length + 1} mensaje="No hay faltas con esos filtros." onLimpiar={hayFiltros ? limpiar : undefined} />}
                {filas.map((a) => (
                  <tr key={a.id} onClick={() => navigate(`/operaciones/contratos/${a.contratoId}`)} style={{ cursor: 'pointer' }}>
                    <td data-label="Fecha" style={{ whiteSpace: 'nowrap' }}>{fechaCorta(a.fecha)}</td>
                    {visibles.map((c) => <td key={c.key} data-label={c.label}>{celda(a, c.key)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
