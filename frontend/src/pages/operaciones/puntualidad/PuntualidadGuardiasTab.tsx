import { useEffect, useRef, useState } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { getPuntualidadResumen } from '../../../services/llegadas.service';
import type { FilaPuntualidadGuardia, PuntualidadResumen } from '../../../types/llegadas';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import FiltroTipoEntidad from '../../../components/common/FiltroTipoEntidad';
import { useTipoEntidad } from '../../../hooks/useTipoEntidad';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import DateInput from '../../../components/common/DateInput';
import FilterField from '../../../components/common/FilterField';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { hoyEcuador, sumarDias } from '../../../utils/bitacoraFechas';
import { rangoLargo } from '../../../utils/bitacoras';
import { mensajeError } from '../../../utils/entregasCp';
import { cedulaMostrable } from '../../../utils/postulacionValidacion';

const COLUMNAS = [
  { key: 'puestos', label: 'Puestos' },
  { key: 'turnos', label: 'Turnos' },
  { key: 'aTiempo', label: 'A tiempo' },
  { key: 'tarde', label: 'Tarde' },
  { key: 'noLlego', label: 'No llegó' },
  { key: 'retraso', label: 'Retraso promedio' },
  { key: 'sinUbicacion', label: 'Sin ubicación' },
  { key: 'fueraDelRadio', label: 'Fuera del radio' },
  { key: 'puntualidad', label: 'Puntualidad' },
];
const DEFAULT_VISIBLE = ['turnos', 'aTiempo', 'tarde', 'noLlego', 'sinUbicacion', 'puntualidad'];
const ANCHO: Record<string, number | string> = { guardia: '22%', turnos: 125, aTiempo: 145, tarde: 175, noLlego: 140, retraso: 190, sinUbicacion: 170, fueraDelRadio: 175, puntualidad: 160 };

const cero = <span style={{ color: '#a0aec0' }}>—</span>;
const n = (v: number) => (v > 0 ? v : cero);

/** Resumen por guardia en un rango (máx. 62 días): cuántos turnos llegó a tiempo, tarde o no llegó. */
export default function PuntualidadGuardiasTab() {
  const tablaRef = useResizableColumns('op-puntualidad-guardias');
  const columnPrefs = useColumnPreferences('op-puntualidad-guardias', DEFAULT_VISIBLE);
  const [hasta, setHasta] = useEstadoRecordado('hasta', () => hoyEcuador());
  const [desde, setDesde] = useEstadoRecordado('desde', () => sumarDias(hoyEcuador(), -6));
  const [datos, setDatos] = useState<PuntualidadResumen | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', '');
  const pedido = useRef(0);
  const [tipo, setTipo] = useTipoEntidad();

  useEffect(() => {
    if (!desde || !hasta) return;
    const mio = ++pedido.current;
    setCargando(true);
    getPuntualidadResumen(desde, hasta, tipo)
      .then((d) => { if (mio === pedido.current) { setDatos(d); setError(''); } })
      .catch((err) => { if (mio === pedido.current) setError(mensajeError(err, 'No se pudo cargar el resumen por guardia.')); })
      .finally(() => { if (mio === pedido.current) setCargando(false); });
  }, [desde, hasta, tipo]);

  const cf = useColumnFilters<FilaPuntualidadGuardia>(datos?.filas ?? [], [
    { key: 'guardia', etiqueta: 'Guardia', tipo: 'texto', getValue: (f) => f.guardiaNombre },
    { key: 'puestos', etiqueta: 'Puestos', tipo: 'valores', getValues: (f) => f.puestos.map((p) => ({ valor: p, etiqueta: p })) },
    { key: 'turnos', etiqueta: 'Turnos', tipo: 'numero', getValue: (f) => f.turnos },
    { key: 'aTiempo', etiqueta: 'A tiempo', tipo: 'numero', getValue: (f) => f.aTiempo },
    { key: 'tarde', etiqueta: 'Tarde', tipo: 'numero', getValue: (f) => f.tarde },
    { key: 'noLlego', etiqueta: 'No llegó', tipo: 'numero', getValue: (f) => f.noLlego },
    { key: 'retraso', etiqueta: 'Retraso promedio', tipo: 'numero', getValue: (f) => f.retrasoPromedioMin },
    { key: 'sinUbicacion', etiqueta: 'Sin ubicación', tipo: 'numero', getValue: (f) => f.sinUbicacion },
    { key: 'fueraDelRadio', etiqueta: 'Fuera del radio', tipo: 'numero', getValue: (f) => f.fueraDelRadio },
    { key: 'puntualidad', etiqueta: 'Puntualidad', tipo: 'numero', getValue: (f) => f.puntualidad },
  ]);

  const q = search.trim().toLowerCase();
  const filas = cf.filas.filter((f) => !q || `${f.guardiaNombre} ${f.cedula} ${f.puestos.join(' ')}`.toLowerCase().includes(q));
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };
  const columnasVisibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const etiqueta = (k: string) => COLUMNAS.find((c) => c.key === k)?.label ?? k;

  const celda = (k: string, f: FilaPuntualidadGuardia) => {
    switch (k) {
      case 'puestos': return <span className="truncate" title={f.puestos.join(', ')}>{f.puestos.join(', ')}</span>;
      case 'turnos': return f.turnos;
      case 'aTiempo': return n(f.aTiempo);
      case 'tarde': return f.tarde > 0
        ? <span style={{ color: '#c05621', fontWeight: 600 }} title="Retraso promedio cuando llegó tarde">{f.tarde}{f.retrasoPromedioMin != null ? <span style={{ fontWeight: 400 }}> · {f.retrasoPromedioMin} min prom.</span> : null}</span>
        : cero;
      case 'noLlego': return f.noLlego > 0 ? <span style={{ color: '#c53030', fontWeight: 600 }}>{f.noLlego}</span> : cero;
      case 'retraso': return f.retrasoPromedioMin != null ? `${f.retrasoPromedioMin} min` : cero;
      case 'sinUbicacion': return n(f.sinUbicacion);
      case 'fueraDelRadio': return n(f.fueraDelRadio);
      case 'puntualidad': {
        if (f.puntualidad == null) return <span style={{ color: '#a0aec0' }} title="Aún no hay turnos terminados para juzgar">Sin datos</span>;
        const c = f.puntualidad >= 90 ? { bg: '#c6f6d5', fg: '#276749' } : f.puntualidad >= 70 ? { bg: '#feebc8', fg: '#c05621' } : { bg: '#fed7d7', fg: '#c53030' };
        return <span className="status-badge" style={{ background: c.bg, color: c.fg }}>{f.puntualidad} %</span>;
      }
      default: return null;
    }
  };

  return (
    <>
      {error && <div className="form-error" style={{ marginBottom: 16 }}>{error}</div>}
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar guardia, cédula o puesto..."
            style={{ flex: '1 1 240px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' }}
          />
          <FilterField label="Desde">
            <div className="filtro-fecha-dateinput">
              <DateInput className="filtro-fecha-dia" value={desde} onChange={setDesde} max={hasta || undefined} />
            </div>
          </FilterField>
          <FilterField label="Hasta">
            <div className="filtro-fecha-dateinput">
              <DateInput className="filtro-fecha-dia" value={hasta} onChange={setHasta} min={desde || undefined} max={hoyEcuador()} />
            </div>
          </FilterField>
          <FiltroTipoEntidad value={tipo} onChange={setTipo} />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned} fixedLabel="Guardia"
            onApply={async (keys, fijas) => {
              const ok = await columnPrefs.set(keys, fijas);
              if (!ok) setError('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.');
            }}
          />
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />
      {datos && (
        <p style={{ margin: '0 0 8px', fontSize: '0.82rem', color: '#718096' }}>
          {rangoLargo(datos.desde, datos.hasta)} · Puntualidad = turnos a tiempo entre turnos ya juzgados (a tiempo, tarde y no llegó). Los de hoy que aún no pasan la tolerancia no cuentan.
        </p>
      )}
      <div className="admin-section">
        {cargando && !datos ? (
          <div className="loading-state">Cargando resumen…</div>
        ) : !datos || datos.filas.length === 0 ? (
          <div className="empty-state">No hay turnos de trabajo en ese rango según los horarios.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: ANCHO.guardia }}>Guardia <ColumnFilter cf={cf} col="guardia" orden={cf.ordenDe('guardia')} /></th>
                  {columnasVisibles.map((k) => (
                    <th key={k} style={ANCHO[k] ? { width: ANCHO[k] } : undefined}>{etiqueta(k)} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} /></th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados columnas={columnasVisibles.length + 1} mensaje="No hay guardias que coincidan con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />
                )}
                {filas.map((f) => (
                  <tr key={f.cedula}>
                    <td><span className="truncate" title={cedulaMostrable(f.cedula) || 'Sin cédula'} style={{ fontWeight: 600 }}>{f.guardiaNombre}</span></td>
                    {columnasVisibles.map((k) => <td key={k}>{celda(k, f)}</td>)}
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
