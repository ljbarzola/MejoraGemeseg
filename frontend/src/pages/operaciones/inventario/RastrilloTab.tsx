import { useEffect, useState } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { getMaterialRastrillo, getRastrilloCP } from '../../../services/inventario.service';
import type { ArmaRastrillo, MaterialRastrillo } from '../../../types/inventario';
import { CATEGORIA_ARMA_LABEL, CLASE_ARMA_LABEL, ESTADO_PERMISO_LABEL, SITUACION_MANTENIMIENTO_LABEL, TIPO_ARTICULO_LABEL } from '../../../types/inventario';
import MaterialRastrilloTabla from './MaterialRastrilloTabla';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { mensajeError } from './inventarioUi';
import { InsigniaMantenimiento, InsigniaPermiso } from './EstadoArmaInsignias';
import '../../../components/common/chevronFila.css';
import './inventario-contratos.css';

// Rastrillo (2026-12-18): las armas libres y el material de la armería de Gemeseg, para mirar desde Contratación Pública. Solo lectura.
// Usa la misma lectura de armas de Operaciones (endpoint `rastrillo`), así que «sin novedades» cuadra con «Libres en rastrillo» del Dashboard.

const COLUMNAS = [
  { key: 'tipo', label: 'Tipo' },
  { key: 'marca', label: 'Marca' },
  { key: 'calibre', label: 'Calibre' },
  { key: 'categoria', label: 'Categoría' },
  { key: 'permiso', label: 'Permiso' },
  { key: 'municiones', label: 'Municiones' },
  { key: 'mantenimiento', label: 'Mantenimiento' },
  { key: 'uso', label: 'Se usa para' },
  { key: 'ciudad', label: 'Ciudad' },
  { key: 'modelo', label: 'Modelo' },
];
const VISIBLES = ['tipo', 'marca', 'calibre', 'categoria', 'permiso', 'municiones', 'mantenimiento'];
const ANCHO: Record<string, number> = { tipo: 95, marca: 108, calibre: 112, categoria: 134, permiso: 120, municiones: 146, uso: 146, mantenimiento: 172, ciudad: 120, modelo: 120 };
const NOMBRE_TIPO: Record<string, [string, string]> = { PISTOLA: ['pistola', 'pistolas'], REVOLVER: ['revólver', 'revólveres'], ESCOPETA: ['escopeta', 'escopetas'], OTRA: ['otra', 'otras'] };
const cero = <span style={{ color: '#a0aec0' }}>—</span>;
const inputBusca: React.CSSProperties = { flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' };

export default function RastrilloTab() {
  const prefs = useColumnPreferences('inv-rastrillo-v6', VISIBLES);
  const visibles = prefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('inv-rastrillo-v6', ['serie', ...visibles]);
  const [armas, setArmas] = useState<ArmaRastrillo[]>([]);
  const [extra, setExtra] = useState<MaterialRastrillo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [errorPrefs, setErrorPrefs] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', '');

  useEffect(() => {
    Promise.all([getRastrilloCP(), getMaterialRastrillo()])
      .then(([d, m]) => { setArmas(d ?? []); setExtra(m); setError(''); })
      .catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudo cargar el rastrillo.')); })
      .finally(() => setLoading(false));
  }, []);

  const cf = useColumnFilters<ArmaRastrillo>(armas, [
    { key: 'serie', etiqueta: 'Serie', tipo: 'texto', getValue: (a) => a.serie },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', getValues: (a) => ({ valor: a.clase, etiqueta: CLASE_ARMA_LABEL[a.clase] ?? a.clase }) },
    { key: 'marca', etiqueta: 'Marca', tipo: 'valores', vacio: 'Sin marca', getValues: (a) => (a.marca ? { valor: a.marca, etiqueta: a.marca } : null) },
    { key: 'modelo', etiqueta: 'Modelo', tipo: 'valores', vacio: 'Sin modelo', getValues: (a) => (a.modelo ? { valor: a.modelo, etiqueta: a.modelo } : null) },
    { key: 'calibre', etiqueta: 'Calibre', tipo: 'valores', vacio: 'Sin calibre', getValues: (a) => (a.calibre ? { valor: a.calibre, etiqueta: a.calibre } : null) },
    { key: 'categoria', etiqueta: 'Categoría', tipo: 'valores', vacio: 'Sin categoría', getValues: (a) => (a.categoria ? { valor: a.categoria, etiqueta: CATEGORIA_ARMA_LABEL[a.categoria] ?? a.categoria } : null) },
    { key: 'permiso', etiqueta: 'Permiso', tipo: 'valores', orden: ['VENCIDO', 'POR_VENCER', 'VIGENTE', 'SIN_PERMISO'], getValues: (a) => ({ valor: a.permiso, etiqueta: ESTADO_PERMISO_LABEL[a.permiso] }) },
    { key: 'municiones', etiqueta: 'Municiones', tipo: 'numero', getValue: (a) => a.municiones },
    { key: 'uso', etiqueta: 'Se usa para', tipo: 'valores', vacio: 'Sin uso indicado', getValues: (a) => (a.uso ? { valor: a.uso, etiqueta: a.uso } : null) },
    { key: 'ciudad', etiqueta: 'Ciudad', tipo: 'valores', vacio: 'Sin ciudad', getValues: (a) => (a.ciudad ? { valor: a.ciudad, etiqueta: a.ciudad } : null) },
    { key: 'mantenimiento', etiqueta: 'Mantenimiento', tipo: 'valores', getValues: (a) => ({ valor: a.situacionMantenimiento, etiqueta: SITUACION_MANTENIMIENTO_LABEL[a.situacionMantenimiento] }) },
  ]);

  const q = search.trim().toLowerCase();
  const filas = cf.filas.filter((a) => !q || `${a.serie} ${a.marca ?? ''} ${a.modelo ?? ''} ${a.calibre ?? ''} ${CLASE_ARMA_LABEL[a.clase] ?? ''}`.toLowerCase().includes(q));
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };
  const etiqueta = (k: string) => COLUMNAS.find((c) => c.key === k)?.label ?? k;
  const porTipo = (['PISTOLA', 'REVOLVER', 'ESCOPETA', 'OTRA'] as const)
    .map((k) => ({ k, n: armas.filter((a) => a.clase === k).length }))
    .filter((x) => x.n > 0 || x.k !== 'OTRA');
  const vencidas = armas.filter((a) => a.permiso === 'VENCIDO').length;
  const porVencer = armas.filter((a) => a.permiso === 'POR_VENCER').length;
  const sinFecha = armas.filter((a) => !a.permisoVence).length;
  const municion = (extra?.material ?? []).filter((m) => m.tipo === 'MUNICION').reduce((n, m) => n + m.cantidad, 0);
  const tarjeta = (titulo: string, valor: number, detalle: string, color: string) => (
    <div className="dash-kpi" style={{ ['--kpi' as string]: color }}>
      <span className="dash-kpi-t">{titulo}</span>
      <span className="dash-kpi-v">{valor}</span>
      <span className="dash-kpi-d" title={detalle}>{detalle}</span>
    </div>
  );

  const celda = (k: string, a: ArmaRastrillo) => {
    switch (k) {
      case 'tipo': return <span style={{ fontSize: '0.85rem', whiteSpace: 'nowrap' }}>{CLASE_ARMA_LABEL[a.clase] ?? a.clase}</span>;
      case 'marca': return a.marca ? <span style={{ fontSize: '0.85rem' }}>{a.marca}</span> : cero;
      case 'modelo': return a.modelo ? <span style={{ fontSize: '0.85rem' }}>{a.modelo}</span> : cero;
      case 'calibre': return a.calibre ? <span style={{ fontSize: '0.85rem', whiteSpace: 'nowrap' }}>{a.calibre}</span> : cero;
      case 'categoria': return a.categoria ? <span style={{ fontSize: '0.85rem' }}>{CATEGORIA_ARMA_LABEL[a.categoria] ?? a.categoria}</span> : cero;
      case 'permiso': return <InsigniaPermiso permiso={a.permiso} dias={a.diasParaVencer} vence={a.permisoVence} />;
      case 'municiones': return a.municiones != null ? <span style={{ fontSize: '0.85rem' }}>{a.municiones}</span> : cero;
      case 'uso': return a.uso ? <span style={{ fontSize: '0.85rem' }}>{a.uso}</span> : cero;
      case 'ciudad': return a.ciudad ? <span style={{ fontSize: '0.85rem' }}>{a.ciudad}</span> : cero;
      case 'mantenimiento': return <InsigniaMantenimiento situacion={a.situacionMantenimiento} />;
      default: return null;
    }
  };

  return (
    <>
      {(error || errorPrefs) && <div className="form-error" style={{ marginBottom: 16 }}>{error || errorPrefs}</div>}
      <p className="inv-ayuda-pestana"><span>Armas libres y material guardado en la armería de Gemeseg. Solo para ver: Operaciones los entrega.</span></p>
      {!loading && !error && (
        <div className="dash-kpis inv-kpis-rastrillo" style={{ marginBottom: 14 }}>
          {tarjeta('Armas libres', armas.length, porTipo.filter((x) => x.n > 0).map((x) => `${x.n} ${NOMBRE_TIPO[x.k][x.n === 1 ? 0 : 1]}`).join(' · ') || 'Ninguna en el rastrillo', '#1e4fa3')}
          {tarjeta('Permiso vencido', vencidas, porVencer > 0 ? `${porVencer} ${porVencer === 1 ? 'vence' : 'vencen'} en 90 días` : 'Ninguna vence en 90 días', '#c0392b')}
          {tarjeta('Sin fecha de permiso', sinFecha, 'Armas libres sin caducidad anotada', '#a86b12')}
          {tarjeta('Municiones', municion, 'Guardadas en la armería', '#1f7a4d')}
        </div>
      )}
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

      {!loading && !error && <MaterialRastrilloTabla material={extra?.material ?? []} etiquetaTipo={TIPO_ARTICULO_LABEL} />}
    </>
  );
}
