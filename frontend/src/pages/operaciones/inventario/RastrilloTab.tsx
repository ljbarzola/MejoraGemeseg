import { useEffect, useState } from 'react';
import { getRastrilloCP } from '../../../services/inventario.service';
import type { ArmaRastrillo } from '../../../types/inventario';
import { CLASE_ARMA_LABEL } from '../../../types/inventario';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { mensajeError } from './inventarioUi';
import '../../../components/common/chevronFila.css';
import './inventario-contratos.css';

// Rastrillo (2026-12-18): las armas libres en la armería de Gemeseg, para mirar desde Contratación Pública. Solo lectura. Usa la misma
// lectura de armas de Operaciones (endpoint `rastrillo`), así que «operativas» cuadra con «Libres en rastrillo» del Dashboard.

const COLUMNAS = [
  { key: 'tipo', label: 'Tipo' },
  { key: 'marca', label: 'Marca' },
  { key: 'modelo', label: 'Modelo' },
  { key: 'calibre', label: 'Calibre' },
  { key: 'estado', label: 'Estado' },
];
const VISIBLES = ['tipo', 'marca', 'calibre', 'estado'];
const ANCHO: Record<string, string> = { tipo: '15%', marca: '20%', modelo: '20%', calibre: '15%', estado: '22%' };
const cero = <span style={{ color: '#a0aec0' }}>—</span>;
const inputBusca: React.CSSProperties = { flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' };

const estadoDe = (a: ArmaRastrillo) => (a.operativa ? 'Operativa' : a.motivos.some((m) => /mantenim/i.test(m)) ? 'En mantenimiento' : 'No operativa');

export default function RastrilloTab() {
  const prefs = useColumnPreferences('inv-rastrillo-v1', VISIBLES);
  const visibles = prefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('inv-rastrillo-v1', ['serie', ...visibles]);
  const [armas, setArmas] = useState<ArmaRastrillo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [errorPrefs, setErrorPrefs] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    getRastrilloCP()
      .then((d) => { setArmas(d ?? []); setError(''); })
      .catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudo cargar el rastrillo.')); })
      .finally(() => setLoading(false));
  }, []);

  const cf = useColumnFilters<ArmaRastrillo>(armas, [
    { key: 'serie', etiqueta: 'Serie', tipo: 'texto', getValue: (a) => a.serie },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', getValues: (a) => ({ valor: a.clase, etiqueta: CLASE_ARMA_LABEL[a.clase] ?? a.clase }) },
    { key: 'marca', etiqueta: 'Marca', tipo: 'valores', vacio: 'Sin marca', getValues: (a) => (a.marca ? { valor: a.marca, etiqueta: a.marca } : null) },
    { key: 'modelo', etiqueta: 'Modelo', tipo: 'valores', vacio: 'Sin modelo', getValues: (a) => (a.modelo ? { valor: a.modelo, etiqueta: a.modelo } : null) },
    { key: 'calibre', etiqueta: 'Calibre', tipo: 'valores', vacio: 'Sin calibre', getValues: (a) => (a.calibre ? { valor: a.calibre, etiqueta: a.calibre } : null) },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', getValues: (a) => { const e = estadoDe(a); return { valor: e, etiqueta: e }; } },
  ]);

  const q = search.trim().toLowerCase();
  const filas = cf.filas.filter((a) => !q || `${a.serie} ${a.marca ?? ''} ${a.modelo ?? ''} ${a.calibre ?? ''} ${CLASE_ARMA_LABEL[a.clase] ?? ''}`.toLowerCase().includes(q));
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };
  const etiqueta = (k: string) => COLUMNAS.find((c) => c.key === k)?.label ?? k;
  const operativas = armas.filter((a) => a.operativa).length;
  const fuera = armas.length - operativas;

  const celda = (k: string, a: ArmaRastrillo) => {
    switch (k) {
      case 'tipo': return <span style={{ fontSize: '0.85rem', whiteSpace: 'nowrap' }}>{CLASE_ARMA_LABEL[a.clase] ?? a.clase}</span>;
      case 'marca': return a.marca ? <span style={{ fontSize: '0.85rem' }}>{a.marca}</span> : cero;
      case 'modelo': return a.modelo ? <span style={{ fontSize: '0.85rem' }}>{a.modelo}</span> : cero;
      case 'calibre': return a.calibre ? <span style={{ fontSize: '0.85rem', whiteSpace: 'nowrap' }}>{a.calibre}</span> : cero;
      case 'estado': return (
        <span className={`status-badge inv-vigencia ${a.operativa ? 'inv-vigencia--vigente' : 'inv-vigencia--pendiente'}`} title={a.motivos.length ? a.motivos.join(', ') : undefined}>
          {estadoDe(a)}
        </span>
      );
      default: return null;
    }
  };

  return (
    <>
      {(error || errorPrefs) && <div className="form-error" style={{ marginBottom: 16 }}>{error || errorPrefs}</div>}
      <p className="inv-ayuda-pestana">
        <span>
          Armas libres en la armería de Gemeseg, listas para entregar a un puesto.
          {!loading && !error && <> <strong>{operativas}</strong> {operativas === 1 ? 'operativa' : 'operativas'}{fuera > 0 ? ` y ${fuera} fuera de servicio` : ''}. Solo para ver: Operaciones las entrega.</>}
        </span>
      </p>
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar por serie, marca, modelo o calibre..." aria-label="Buscar armas del rastrillo" style={inputBusca} />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={prefs.visible}
            pinned={prefs.pinned}
            maxPinned={prefs.maxPinned}
            fixedLabel="Serie"
            onApply={async (keys, fijas) => {
              const guardado = await prefs.set(keys, fijas);
              setErrorPrefs(guardado ? '' : 'Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.');
            }}
          />
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando el rastrillo...</div>
        ) : armas.length === 0 ? (
          <div className="empty-state">No hay armas libres en el rastrillo.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table cf-pegado" ref={tablaRef} data-fijas={prefs.fijas} aria-label="Armas libres en el rastrillo">
              <thead>
                <tr>
                  <th style={{ width: 170 }}>Serie <ColumnFilter cf={cf} col="serie" orden={cf.ordenDe('serie')} /></th>
                  {visibles.map((k) => <th key={k} style={{ width: ANCHO[k] }}>{etiqueta(k)} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} /></th>)}
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && <FilaSinResultados columnas={visibles.length + 1} mensaje="No hay armas que coincidan con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />}
                {filas.map((a) => (
                  <tr key={a.id}>
                    <td style={{ fontWeight: 500, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{a.serie}</td>
                    {visibles.map((k) => <td key={k}>{celda(k, a)}</td>)}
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
