import './contabilidad-ux.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Pencil, Receipt, UserPlus } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import ErrorBanner from '../../components/common/ErrorBanner';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../../components/common/FiltrarOrdenarMovil';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ExportTableButton from '../../components/common/ExportTableButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import ProveedorFormModal from '../../components/contabilidad/ProveedorFormModal';
import FiltroEmpresas from '../../components/contabilidad/FiltroEmpresas';
import { useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { Contador, KpiFila, dinero } from '../../components/ventas/dashboard/DashboardBits';
import { usePermissions } from '../../hooks/usePermissions';
import { useToast } from '../../contexts/ToastContext';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useTablaTarjetas } from '../../hooks/useTablaTarjetas';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { getProveedores, type Proveedor } from '../../services/contabilidad-gastos.service';
import { TIPO_ID_PROVEEDOR_LABEL, useCatalogosGastos } from '../../utils/gastos';
import { mensajeDe, textoDia } from '../../utils/facturacion';

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const COLUMNAS: { key: string; label: string }[] = [
  { key: 'identificacion', label: 'RUC o cédula' },
  { key: 'categoria', label: 'Categoría habitual' },
  { key: 'gastos', label: 'Gastos' },
  { key: 'totalGastado', label: 'Total comprado' },
  { key: 'saldo', label: 'Por pagar' },
  { key: 'vencido', label: 'Vencido' },
  { key: 'ultimoGasto', label: 'Último gasto' },
  { key: 'diasCredito', label: 'Días de crédito' },
  { key: 'contacto', label: 'Correo y teléfono' },
  { key: 'estado', label: 'Estado' },
];
// «Categoría habitual» sale vacía casi siempre: no entra por defecto (cada usuario la agrega desde «Columnas»).
const POR_DEFECTO = ['identificacion', 'gastos', 'totalGastado', 'saldo', 'vencido', 'ultimoGasto'];
const ANCHO: Record<string, number> = {
  identificacion: 150, categoria: 190, gastos: 105, totalGastado: 140, saldo: 125, vencido: 115, ultimoGasto: 125, diasCredito: 100, contacto: 220, estado: 95,
};
const NUM = new Set(['gastos', 'totalGastado', 'saldo', 'vencido', 'diasCredito']);

/**
 * Proveedores (Contabilidad, Lote 1): maestro propio con RUC validado, lo que se le ha comprado y lo que se le debe.
 * Los proveedores son de TODA la cuenta (no de una empresa): la lista siempre es completa. El filtro «Empresas» solo
 * cambia las cifras de compras y saldo (gastos de las empresas marcadas), por eso no hay columna «Empresa».
 */
export default function ProveedoresPage() {
  const { canWrite } = usePermissions();
  const puedeEscribir = canWrite('CONTABILIDAD');
  const { showToast } = useToast();
  const navigate = useNavigate();
  const cat = useCatalogosGastos();
  const { clave: claveEmpresas } = useEmpresasContab();

  const [lista, setLista] = useState<Proveedor[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [editando, setEditando] = useState<Proveedor | null | 'nuevo'>(null);

  const cargar = useCallback(() => {
    setLoading(true);
    getProveedores()
      .then((d) => { setLista(d); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar los proveedores. Inténtalo de nuevo.')))
      .finally(() => setLoading(false));
  }, [claveEmpresas]);
  useEffect(cargar, [cargar]);

  // Etapa 2: el ATS enlaza con ?proveedor=<id> para corregir su identificación: abre su ficha una vez cargada la lista.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const id = Number(params.get('proveedor'));
    if (!id || loading) return;
    const p = lista.find((x) => x.id === id);
    if (p && puedeEscribir) setEditando(p);
    else if (p) navigate(`/contabilidad/gastos?proveedor=${p.id}`);
    const sig = new URLSearchParams(params); sig.delete('proveedor'); setParams(sig, { replace: true });
  }, [params, loading, lista, puedeEscribir, navigate, setParams]);

  const etiquetaCat = (k: string) => (k ? cat?.categorias[k] ?? k : '');
  const columnPrefs = useColumnPreferences('contabilidad-proveedores', POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const refTarjetas = useTablaTarjetas();
  const tablaRef = useResizableColumns('contabilidad-proveedores', ['nombre', ...visibles, 'acciones']);

  const cf = useColumnFilters<Proveedor>(lista, [
    { key: 'nombre', etiqueta: 'Proveedor', tipo: 'texto', getValue: (p) => p.razonSocial },
    { key: 'identificacion', etiqueta: 'RUC o cédula', tipo: 'texto', getValue: (p) => p.identificacion },
    { key: 'categoria', etiqueta: 'Categoría habitual', tipo: 'valores', vacio: 'Sin categoría', getValues: (p) => (p.categoriaDefecto ? { valor: p.categoriaDefecto, etiqueta: etiquetaCat(p.categoriaDefecto) } : null) },
    { key: 'gastos', etiqueta: 'Gastos', tipo: 'numero', getValue: (p) => p.gastos ?? 0 },
    { key: 'totalGastado', etiqueta: 'Total comprado', tipo: 'numero', getValue: (p) => p.totalGastado ?? 0, formato: (n) => dinero(n) },
    { key: 'saldo', etiqueta: 'Por pagar', tipo: 'numero', getValue: (p) => p.saldo ?? 0, formato: (n) => dinero(n) },
    { key: 'vencido', etiqueta: 'Vencido', tipo: 'numero', getValue: (p) => p.vencido ?? 0, formato: (n) => dinero(n) },
    { key: 'ultimoGasto', etiqueta: 'Último gasto', tipo: 'fecha', soloDia: true, getValue: (p) => p.ultimoGasto ?? null },
    { key: 'diasCredito', etiqueta: 'Días de crédito', tipo: 'numero', getValue: (p) => p.diasCredito },
    { key: 'contacto', etiqueta: 'Correo y teléfono', tipo: 'texto', getValue: (p) => [p.email, p.telefono].filter(Boolean).join(' ') },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', getValues: (p) => ({ valor: p.activo ? 'A' : 'I', etiqueta: p.activo ? 'Activo' : 'Inactivo' }) },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };
  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((p) => sinTildes([p.razonSocial, p.nombreComercial, p.identificacion, p.email].join(' ')).includes(q));
  }, [cf.filas, busqueda]);

  const resumen = useMemo(() => ({
    total: filas.length,
    saldo: filas.reduce((s, p) => s + (p.saldo ?? 0), 0),
    vencido: filas.reduce((s, p) => s + (p.vencido ?? 0), 0),
    comprado: filas.reduce((s, p) => s + (p.totalGastado ?? 0), 0),
  }), [filas]);

  const valor = (p: Proveedor, k: string): string | number => {
    switch (k) {
      case 'nombre': return p.razonSocial;
      case 'identificacion': return p.identificacion;
      case 'tipo': return TIPO_ID_PROVEEDOR_LABEL[p.tipoIdentificacion];
      case 'categoria': return etiquetaCat(p.categoriaDefecto);
      case 'gastos': return p.gastos ?? 0;
      case 'totalGastado': return p.totalGastado ?? 0;
      case 'saldo': return p.saldo ?? 0;
      case 'vencido': return p.vencido ?? 0;
      case 'ultimoGasto': return textoDia(p.ultimoGasto);
      case 'diasCredito': return p.diasCredito ?? '';
      case 'contacto': return [p.email, p.telefono].filter(Boolean).join(' · ');
      case 'estado': return p.activo ? 'Activo' : 'Inactivo';
      default: return '';
    }
  };

  const acciones = (p: Proveedor): RowAction[] => [
    { label: 'Ver sus gastos', icon: <Receipt size={14} />, onClick: () => navigate(`/contabilidad/gastos?proveedor=${p.id}`) },
    ...(puedeEscribir ? [{ label: 'Editar', icon: <Pencil size={14} />, onClick: () => setEditando(p) }] : []),
  ];

  return (
    <div className="page-container contab-pagina">
      <PageHeader
        eyebrow="Contabilidad"
        title="Proveedores"
        description="A quién le compras. Con su RUC se registran sus facturas y se lleva lo que se le debe."
        actions={(
          <>
            <FiltroEmpresas />
            {puedeEscribir && (
              <button className="auth-btn" onClick={() => setEditando('nuevo')} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <UserPlus size={16} /> Nuevo proveedor
              </button>
            )}
          </>
        )}
      />
      <ErrorBanner mensaje={error} />

      <div style={{ marginTop: 16 }}>
        <KpiFila>
          <Contador titulo="Proveedores" valor={resumen.total} color="#2b6cb0" detalle={hayFiltros ? 'Con los filtros' : 'Registrados'} />
          <Contador titulo="Total comprado" valor={dinero(resumen.comprado)} color="#6b46c1" detalle="Gastos vigentes de las empresas marcadas, con IVA" />
          <Contador titulo="Por pagar" valor={dinero(resumen.saldo)} color="#b7791f" detalle="Saldo de hoy" />
          <Contador titulo="Vencido" valor={dinero(resumen.vencido)} color="#c53030" detalle="Ya pasó la fecha de pago" />
        </KpiFila>
      </div>

      <div className="filter-bar" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por nombre, RUC o correo..."
            style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }} />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu columns={COLUMNAS} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned}
            fixedLabel="Proveedor" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
          <FiltrarOrdenarMovil cf={cf} resultados={filas.length} />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
          <ExportTableButton titulo="Proveedores" columns={[{ key: 'nombre', label: 'Proveedor' }, { key: 'tipo', label: 'Tipo de identificación' }, ...COLUMNAS]}
            defaultKeys={['nombre', ...visibles]} rows={filas} getValue={valor} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading && lista.length === 0 ? (
          <div className="loading-state">Cargando proveedores...</div>
        ) : lista.length === 0 ? (
          <div className="empty-state"><div>Todavía no hay proveedores. Créalos con «Nuevo proveedor» o al importar el XML de una factura.</div></div>
        ) : (
          <div className="tasks-table-wrapper tabla-tarjetas" ref={refTarjetas}>
            <table className="tasks-table resizable-table tabla-compacta" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 290 }}>Proveedor <ColumnFilter cf={cf} col="nombre" orden={cf.ordenDe('nombre')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k], textAlign: NUM.has(k) ? 'right' : undefined }}>
                      {COLUMNAS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                  <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay proveedores que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />}
                {filas.map((p) => (
                  <tr key={p.id} style={p.activo ? undefined : { opacity: 0.6 }}>
                    <td>
                      <button type="button" className="gasto-inline-btn" style={{ fontSize: 13, textDecoration: 'none', color: '#2b6cb0', fontWeight: 600, textAlign: 'left', display: 'block', maxWidth: '100%' }}
                        onClick={() => (puedeEscribir ? setEditando(p) : navigate(`/contabilidad/gastos?proveedor=${p.id}`))}>
                        <span className="truncate" title={p.razonSocial}>{p.razonSocial}</span>
                      </button>
                      {p.nombreComercial && <div style={{ fontSize: 11, color: '#718096' }} className="truncate">{p.nombreComercial}</div>}
                    </td>
                    {visibles.map((k) => {
                      const v = valor(p, k);
                      if (k === 'saldo' || k === 'vencido' || k === 'totalGastado') {
                        const n = v as number;
                        return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace', color: k === 'vencido' && n > 0 ? '#c53030' : undefined, fontWeight: k === 'saldo' && n > 0 ? 700 : undefined }}>{n ? dinero(n) : '—'}</td>;
                      }
                      if (k === 'identificacion') return <td key={k} style={{ fontFamily: 'monospace' }} title={TIPO_ID_PROVEEDOR_LABEL[p.tipoIdentificacion]}>{p.identificacion}</td>;
                      return <td key={k} style={NUM.has(k) ? { textAlign: 'right' } : undefined}><span className="truncate">{v === '' ? '—' : v}</span></td>;
                    })}
                    <td className="col-acciones"><RowActionsMenu actions={acciones(p)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editando && (
        <ProveedorFormModal
          proveedor={editando === 'nuevo' ? null : editando}
          onClose={() => setEditando(null)}
          onGuardado={() => { const nuevo = editando === 'nuevo'; setEditando(null); showToast(nuevo ? 'Proveedor creado' : 'Proveedor actualizado', 'success'); cargar(); }}
        />
      )}
    </div>
  );
}
