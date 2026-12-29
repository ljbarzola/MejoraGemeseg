import { useMemo, useState } from 'react';
import { History, Pencil, Plus, Trash2 } from 'lucide-react';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../common/ColumnFilter';
import ColumnPickerMenu from '../../common/ColumnPickerMenu';
import ConfirmDialog from '../../common/ConfirmDialog';
import ErrorBanner from '../../common/ErrorBanner';
import RowActionsMenu from '../../common/RowActionsMenu';
import SoloAdminDialog from '../../common/SoloAdminDialog';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useSortableTable } from '../../../hooks/useSortableTable';
import { deleteCotInstall, deleteCotKit, deleteCotProduct } from '../../../services/cotizador.service';
import { getUser } from '../../../services/auth.service';
import { apiError, money } from '../../../utils/cotizador/format';
import { compareCodes, serviceCost } from '../../../utils/cotizador/pricing';
import type { CotInstall, CotKit, CotProduct } from '../../../utils/cotizador/types';
import { InstallFormModal, ProductFormModal } from './CatalogForms';
import HistorialCatalogoModal from './HistorialCatalogoModal';
import FichasTab from './FichasTab';
import KitEditorModal from './KitEditorModal';

type Tab = 'productos' | 'instalaciones' | 'kits' | 'fichas';

const KIND_LABEL: Record<CotProduct['kind'], string> = { EQUIPO: 'Equipos', MATERIAL: 'Materiales', SERVICIO: 'Servicios' };

const COLS_PROD = [
  { key: 'tipo', label: 'Tipo' },
  { key: 'nombre', label: 'Nombre' },
  { key: 'modelo', label: 'Modelo' },
  { key: 'subcategoria', label: 'Subcategoría' },
  { key: 'unidad', label: 'Unidad' },
  { key: 'costo', label: 'Costo' },
  { key: 'margenes', label: 'Márgenes' },
  { key: 'proveedor', label: 'Proveedor' },
  { key: 'minimo', label: 'Precio mínimo' },
  { key: 'descripcion', label: 'Descripción' },
  { key: 'notas', label: 'Notas' },
  { key: 'actualizado', label: 'Actualizado' },
];
const DEF_PROD = ['tipo', 'nombre', 'subcategoria', 'costo', 'unidad', 'proveedor'];
const ANCHO_PROD: Record<string, number> = {
  codigo: 108, tipo: 96, nombre: 290, modelo: 140, subcategoria: 160, unidad: 90, costo: 104, margenes: 168, proveedor: 140, minimo: 118,
  descripcion: 260, notas: 220, actualizado: 120, acciones: 64,
};

/** Fecha de una edición (ISO) en día de Ecuador; vacío si el registro no la trae. */
const fechaEc = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('es-EC', { timeZone: 'America/Guayaquil', day: '2-digit', month: '2-digit', year: 'numeric' }) : '';
/** Día de Ecuador (AAAA-MM-DD) para el filtro de fecha de la cabecera. */
const diaEc = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Guayaquil' }) : null);

interface Props {
  products: CotProduct[];
  installs: CotInstall[];
  kits: CotKit[];
  byCode: ReadonlyMap<string, CotProduct>;
  canWrite: boolean;
  onClose: () => void;
  /** Después de crear/editar/eliminar algo: vuelve a cargar el catálogo. */
  onChanged: (aviso?: string) => void;
}

export default function CatalogManager({ products, installs, kits, byCode, canWrite, onClose, onChanged }: Props) {
  const [tab, setTab] = useState<Tab>('productos');
  const [error, setError] = useState('');
  const [soloAdmin, setSoloAdmin] = useState<string | null>(null);
  const [historial, setHistorial] = useState(false);

  // Formularios
  const [productForm, setProductForm] = useState<{ product: CotProduct | null } | null>(null);
  const [installForm, setInstallForm] = useState<{ install: CotInstall | null } | null>(null);
  const [kitForm, setKitForm] = useState<{ kit: CotKit | null } | null>(null);
  const [aEliminar, setAEliminar] = useState<{ tipo: Tab; id: number; texto: string } | null>(null);

  const pedir = (accion: string, fn: () => void) => (canWrite ? fn() : setSoloAdmin(accion));
  // Solo administradores y gerentes fijan el precio mínimo de un producto (el servidor también lo exige)
  const rolUsuario = getUser()?.role;
  const esAdminOGerente = rolUsuario === 'ADMIN' || rolUsuario === 'MANAGER';

  const subcats = useMemo(
    () => [...new Set(products.map((p) => p.subcategory).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
    [products],
  );
  const suppliers = useMemo(
    () => [...new Set(products.map((p) => p.supplier).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')),
    [products],
  );

  const confirmarEliminar = async () => {
    if (!aEliminar) return;
    const { tipo, id } = aEliminar;
    setAEliminar(null);
    setError('');
    try {
      if (tipo === 'productos') await deleteCotProduct(id);
      else if (tipo === 'instalaciones') await deleteCotInstall(id);
      else await deleteCotKit(id);
      onChanged(tipo === 'kits' ? 'Kit eliminado' : 'Eliminado del catálogo');
    } catch (e) {
      setError(apiError(e, 'No se pudo eliminar. Intenta de nuevo.'));
    }
  };

  // Las ventanas hijas (editar producto/servicio/kit, confirmar, historial) se dibujan como HERMANAS del
  // fondo del catálogo, no dentro de él: si fueran hijas en el DOM, un clic en su fondo oscuro burbujearía
  // hasta el `onClick={onClose}` del catálogo y lo cerraría también (corregido 2026-11-13).
  return (
    <>
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="modal modal-ventas-xl cot-cat-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cot-cm-title"
      >
        <div className="modal-header">
          <h3 id="cot-cm-title">📦 Catálogo del Cotizador</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">
            ✕
          </button>
        </div>
        <div className="modal-body cot-cat-body">
          <ErrorBanner mensaje={error} />
          <div className="cot-tabs">
            <button type="button" className={`cot-tab ${tab === 'productos' ? 'active' : ''}`} onClick={() => setTab('productos')}>
              Productos ({products.length})
            </button>
            <button type="button" className={`cot-tab ${tab === 'instalaciones' ? 'active' : ''}`} onClick={() => setTab('instalaciones')}>
              Instalaciones ({installs.length})
            </button>
            <button type="button" className={`cot-tab ${tab === 'kits' ? 'active' : ''}`} onClick={() => setTab('kits')}>
              Kits ({kits.length})
            </button>
            <button type="button" className={`cot-tab ${tab === 'fichas' ? 'active' : ''}`} onClick={() => setTab('fichas')} title="Explican cada producto o familia, sin precios, para el equipo y el bot de WhatsApp">
              Fichas
            </button>
            <button
              type="button"
              className="cot-tab cot-tab-extra"
              onClick={() => setHistorial(true)}
              title="Ver quién cambió qué en el catálogo"
            >
              <History size={14} /> Historial
            </button>
          </div>

          {tab === 'productos' && (
            <ProductsTab
              products={products}
              onNew={() => pedir('agregue productos al catálogo', () => setProductForm({ product: null }))}
              onEdit={(p) => pedir('edite productos del catálogo', () => setProductForm({ product: p }))}
              onDelete={(p) =>
                pedir('elimine productos del catálogo', () =>
                  setAEliminar({ tipo: 'productos', id: p.id, texto: `${p.code} — ${p.name.slice(0, 60)}` }),
                )
              }
            />
          )}
          {tab === 'instalaciones' && (
            <InstallsTab
              installs={installs}
              onNew={() => pedir('agregue servicios de instalación', () => setInstallForm({ install: null }))}
              onEdit={(i) => pedir('edite servicios de instalación', () => setInstallForm({ install: i }))}
              onDelete={(i) =>
                pedir('elimine servicios de instalación', () =>
                  setAEliminar({ tipo: 'instalaciones', id: i.id, texto: `${i.code} — ${i.name.slice(0, 60)}` }),
                )
              }
            />
          )}
          {tab === 'fichas' && <FichasTab products={products} pedir={pedir} />}
          {tab === 'kits' && (
            <KitsTab
              kits={kits}
              byCode={byCode}
              onNew={() => pedir('cree kits', () => setKitForm({ kit: null }))}
              onEdit={(k) => pedir('edite kits', () => setKitForm({ kit: k }))}
              onDelete={(k) => pedir('elimine kits', () => setAEliminar({ tipo: 'kits', id: k.id, texto: k.name }))}
            />
          )}
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>
    </div>

      {productForm && (
        <ProductFormModal
          product={productForm.product}
          subcategories={subcats}
          suppliers={suppliers}
          puedeFijarMinimo={esAdminOGerente}
          onClose={() => setProductForm(null)}
          onSaved={(p, creado) => {
            setProductForm(null);
            onChanged(creado ? `Producto creado: ${p.code}` : `Producto actualizado: ${p.code}`);
          }}
        />
      )}
      {installForm && (
        <InstallFormModal
          install={installForm.install}
          categories={[...new Set(installs.map((i) => i.category).filter(Boolean))]}
          subcategories={[...new Set(installs.map((i) => i.subcategory).filter(Boolean))]}
          onClose={() => setInstallForm(null)}
          onSaved={(i) => {
            setInstallForm(null);
            onChanged(`Servicio guardado: ${i.code}`);
          }}
        />
      )}
      {kitForm && (
        <KitEditorModal
          kit={kitForm.kit}
          products={products}
          byCode={byCode}
          onClose={() => setKitForm(null)}
          onSaved={() => {
            setKitForm(null);
            onChanged('Kit guardado');
          }}
        />
      )}
      {aEliminar && (
        <ConfirmDialog
          title={aEliminar.tipo === 'kits' ? 'Eliminar kit' : 'Eliminar del catálogo'}
          message={
            aEliminar.tipo === 'kits'
              ? `¿Eliminar el kit "${aEliminar.texto}"?`
              : `¿Eliminar "${aEliminar.texto}"? Dejará de aparecer en el catálogo, pero las cotizaciones que ya lo usaron no cambian en nada.`
          }
          confirmLabel="Eliminar"
          danger
          onConfirm={confirmarEliminar}
          onCancel={() => setAEliminar(null)}
        />
      )}
      {soloAdmin && <SoloAdminDialog accion={soloAdmin} onClose={() => setSoloAdmin(null)} />}
      {historial && <HistorialCatalogoModal onClose={() => setHistorial(false)} />}
    </>
  );
}

// ---------------------------------------------------------------------------
// Productos
// ---------------------------------------------------------------------------

function ProductsTab({
  products,
  onNew,
  onEdit,
  onDelete,
}: {
  products: CotProduct[];
  onNew: () => void;
  onEdit: (p: CotProduct) => void;
  onDelete: (p: CotProduct) => void;
}) {
  const [q, setQ] = useState('');
  // Los filtros de tipo, subcategoría, unidad, proveedor… viven en la cabecera de cada columna.
  const cf = useColumnFilters<CotProduct>(products, [
    { key: 'codigo', etiqueta: 'Código', tipo: 'texto', getValue: (p) => p.code },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: Object.keys(KIND_LABEL), getValues: (p) => ({ valor: p.kind, etiqueta: KIND_LABEL[p.kind] }) },
    { key: 'nombre', etiqueta: 'Nombre', tipo: 'texto', getValue: (p) => p.name },
    { key: 'modelo', etiqueta: 'Modelo', tipo: 'texto', getValue: (p) => p.model },
    { key: 'subcategoria', etiqueta: 'Subcategoría', tipo: 'valores', vacio: 'Sin subcategoría', getValues: (p) => p.subcategory },
    { key: 'unidad', etiqueta: 'Unidad', tipo: 'valores', vacio: 'Sin unidad', getValues: (p) => p.unit },
    {
      key: 'costo', etiqueta: 'Costo', tipo: 'numero',
      getValue: (p) => (p.kind === 'SERVICIO' ? serviceCost(p) : p.unitCost), formato: money,
    },
    {
      key: 'margenes', etiqueta: 'Márgenes', tipo: 'valores', vacio: 'No aplica (servicio)', orden: ['ganancia', 'instalacion', 'sin'],
      getValues: (p) => {
        if (p.kind === 'SERVICIO') return null;
        const v = [];
        if (p.hasProfit) v.push({ valor: 'ganancia', etiqueta: 'Ganancia' });
        if (p.hasInstall) v.push({ valor: 'instalacion', etiqueta: 'Instalación' });
        return v.length > 0 ? v : { valor: 'sin', etiqueta: 'Sin margen' };
      },
    },
    { key: 'proveedor', etiqueta: 'Proveedor', tipo: 'valores', vacio: 'Sin proveedor', getValues: (p) => p.supplier },
    { key: 'minimo', etiqueta: 'Precio mínimo', tipo: 'numero', getValue: (p) => p.minPrice, formato: money },
    { key: 'descripcion', etiqueta: 'Descripción', tipo: 'texto', getValue: (p) => p.description },
    { key: 'notas', etiqueta: 'Notas', tipo: 'texto', getValue: (p) => p.notes },
    { key: 'actualizado', etiqueta: 'Actualizado', tipo: 'fecha', soloDia: true, getValue: (p) => diaEc(p.updatedAt) },
  ], { recordar: false });
  const prefs = useColumnPreferences('cotizador-catalogo', DEF_PROD);
  // Una columna oculta con filtro activo se muestra igual, para que se vea qué está filtrando.
  const visibles = useMemo(() => {
    const elegidas = prefs.visible.filter((k) => COLS_PROD.some((c) => c.key === k));
    return [...elegidas, ...COLS_PROD.map((c) => c.key).filter((k) => !elegidas.includes(k) && cf.filtro(k))];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cf.filtro lee los filtros de ese momento; se recalcula cuando cambian.
  }, [prefs.visible, cf.filtros]);
  const tablaRef = useResizableColumns('cotizador-catalogo', ['codigo', ...visibles, 'acciones']);

  // Los filtros de columna ya se aplicaron (cf.filas); aquí solo falta el buscador general.
  const filtrados = useMemo(() => {
    const t = q.toLowerCase().trim();
    return cf.filas.filter(
      (p) => !t || p.code.toLowerCase().includes(t) || p.name.toLowerCase().includes(t) || p.model.toLowerCase().includes(t),
    );
  }, [cf.filas, q]);
  const hayFiltros = !!q || cf.hayFiltros;
  const limpiarTodo = () => {
    setQ('');
    cf.limpiar();
  };

  const campos = useMemo(
    () => ({
      codigo: (p: CotProduct) => p.code,
      tipo: (p: CotProduct) => p.kind,
      nombre: (p: CotProduct) => p.name,
      modelo: (p: CotProduct) => p.model,
      subcategoria: (p: CotProduct) => p.subcategory,
      unidad: (p: CotProduct) => p.unit,
      costo: (p: CotProduct) => (p.kind === 'SERVICIO' ? serviceCost(p) : p.unitCost),
      margenes: (p: CotProduct) => (p.hasProfit ? 1 : 0) + (p.hasInstall ? 2 : 0),
      proveedor: (p: CotProduct) => p.supplier,
      minimo: (p: CotProduct) => p.minPrice ?? 0,
      descripcion: (p: CotProduct) => p.description,
      notas: (p: CotProduct) => p.notes,
      actualizado: (p: CotProduct) => p.updatedAt ?? '',
    }),
    [],
  );
  const ordenados = useMemo(() => [...filtrados].sort((a, b) => compareCodes(a.code, b.code)), [filtrados]);
  const { filas, thProps, ordenDe } = useSortableTable(ordenados, campos, 'codigo', undefined, { recordar: false });

  const th = (key: string, label: string) => (
    <th {...thProps(key)} className={`sortable-th${NUMERICAS.has(key) ? ' cot-num' : ''}`} style={{ width: ANCHO_PROD[key] }}>
      {label} <ColumnFilter cf={cf} col={key} orden={ordenDe(key)} />
    </th>
  );

  return (
    <>
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar por código, modelo o nombre..."
            aria-label="Buscar en el catálogo"
            className="cot-cat-search"
          />
          <span className="cot-cat-count">{filas.length} productos</span>
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLS_PROD}
            visible={visibles}
            fixedLabel="Código"
            pinned={prefs.pinned}
            maxPinned={prefs.maxPinned}
            onApply={(k, fijas) => prefs.set(k, fijas)}
          />
          <ClearFiltersButton disabled={!hayFiltros} onClear={limpiarTodo} />
          <button type="button" className="auth-btn cot-cat-new" onClick={onNew}>
            <Plus size={15} /> Nuevo producto
          </button>
        </div>
      </div>
      <ChipsFiltros cf={cf} />
      {products.length === 0 ? (
        <div className="cot-empty">
          <div className="cot-empty-icon">📦</div>
          Aún no hay productos en el catálogo.
        </div>
      ) : (
        <div className="tasks-table-wrapper cot-cat-wrap" data-viva-en-modal="">
          <table
            className="tasks-table resizable-table"
            ref={tablaRef}
            data-fijas={prefs.fijas}
            style={{ minWidth: sumaAnchos(ANCHO_PROD, ['codigo', ...visibles, 'acciones']) }}
          >
            <thead>
              <tr>
                {th('codigo', 'Código')}
                {visibles.map((k) => th(k, COLS_PROD.find((c) => c.key === k)!.label))}
                <th className="col-acciones" title="Acciones">
                  <span className="visually-hidden">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filas.length === 0 && (
                <FilaSinResultados
                  columnas={visibles.length + 2}
                  mensaje="No hay productos con esos filtros."
                  onLimpiar={hayFiltros ? limpiarTodo : undefined}
                />
              )}
              {filas.map((p) => (
                <tr key={p.id}>
                  <td className="cot-mono" style={{ fontSize: 12 }}>
                    {p.code}
                  </td>
                  {visibles.map((k) => {
                    switch (k) {
                      case 'tipo':
                        return <td key={k}>{KIND_LABEL[p.kind]}</td>;
                      case 'nombre':
                        return (
                          <td key={k} className="truncate" title={p.name}>
                            {p.name}
                          </td>
                        );
                      case 'modelo':
                        return <td key={k} className="truncate">{p.model}</td>;
                      case 'subcategoria':
                        return <td key={k} className="truncate">{p.subcategory}</td>;
                      case 'unidad':
                        return <td key={k}>{p.unit}</td>;
                      case 'costo':
                        return (
                          <td key={k} className="cot-num">
                            {money(p.kind === 'SERVICIO' ? serviceCost(p) : p.unitCost)}
                          </td>
                        );
                      case 'margenes':
                        return (
                          <td key={k}>
                            {p.kind === 'SERVICIO' ? (
                              '—'
                            ) : (
                              <span className="cot-cat-margenes">
                                {p.hasProfit && <span className="cot-chip sup">Ganancia</span>}
                                {p.hasInstall && <span className="cot-chip inst">Instalación</span>}
                                {!p.hasProfit && !p.hasInstall && <span className="cot-chip none">Sin margen</span>}
                              </span>
                            )}
                          </td>
                        );
                      case 'minimo':
                        return (
                          <td key={k} className="cot-num">
                            {p.minPrice != null ? money(p.minPrice) : '—'}
                          </td>
                        );
                      case 'descripcion':
                        return <td key={k} className="truncate" title={p.description}>{p.description || '—'}</td>;
                      case 'notas':
                        return <td key={k} className="truncate" title={p.notes}>{p.notes || '—'}</td>;
                      case 'actualizado':
                        return <td key={k}>{fechaEc(p.updatedAt) || '—'}</td>;
                      default:
                        return <td key={k} className="truncate">{p.supplier}</td>;
                    }
                  })}
                  <td className="col-acciones">
                    <RowActionsMenu
                      actions={[
                        { label: 'Editar', icon: <Pencil size={14} />, onClick: () => onEdit(p) },
                        { label: 'Eliminar', icon: <Trash2 size={14} />, danger: true, onClick: () => onDelete(p) },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Instalaciones
// ---------------------------------------------------------------------------

const COLS_INST = [
  { key: 'nombre', label: 'Servicio' },
  { key: 'categoria', label: 'Categoría' },
  { key: 'subcategoria', label: 'Subcategoría' },
  { key: 'costo', label: 'Costo' },
  { key: 'notas', label: 'Notas' },
  { key: 'actualizado', label: 'Actualizado' },
];
// Por defecto se ven las de siempre; Notas y Actualizado se agregan desde «Columnas».
const DEF_INST = ['nombre', 'categoria', 'subcategoria', 'costo'];
const ANCHO_INST: Record<string, number> = {
  codigo: 108, nombre: 360, categoria: 170, subcategoria: 190, costo: 104, notas: 240, actualizado: 120, acciones: 64,
};
const NUMERICAS = new Set(['costo', 'minimo']);
// Suma de los anchos declarados: la tabla nunca se encoge por debajo (así cabecera y contenido siguen alineados).
const sumaAnchos = (anchos: Record<string, number>, keys: string[]) => keys.reduce((t, k) => t + (anchos[k] ?? 120), 0);

function InstallsTab({
  installs,
  onNew,
  onEdit,
  onDelete,
}: {
  installs: CotInstall[];
  onNew: () => void;
  onEdit: (i: CotInstall) => void;
  onDelete: (i: CotInstall) => void;
}) {
  const [q, setQ] = useState('');
  const cf = useColumnFilters<CotInstall>(installs, [
    { key: 'codigo', etiqueta: 'Código', tipo: 'texto', getValue: (i) => i.code },
    { key: 'nombre', etiqueta: 'Servicio', tipo: 'texto', getValue: (i) => i.name },
    { key: 'categoria', etiqueta: 'Categoría', tipo: 'valores', vacio: 'Sin categoría', getValues: (i) => i.category },
    { key: 'subcategoria', etiqueta: 'Subcategoría', tipo: 'valores', vacio: 'Sin subcategoría', getValues: (i) => i.subcategory },
    { key: 'costo', etiqueta: 'Costo', tipo: 'numero', getValue: (i) => i.unitCost, formato: money },
    { key: 'notas', etiqueta: 'Notas', tipo: 'texto', getValue: (i) => i.notes },
    { key: 'actualizado', etiqueta: 'Actualizado', tipo: 'fecha', soloDia: true, getValue: (i) => diaEc(i.updatedAt) },
  ], { recordar: false });
  const prefs = useColumnPreferences('cotizador-instalaciones', DEF_INST);
  const visibles = useMemo(() => {
    const elegidas = prefs.visible.filter((k) => COLS_INST.some((c) => c.key === k));
    return [...elegidas, ...COLS_INST.map((c) => c.key).filter((k) => !elegidas.includes(k) && cf.filtro(k))];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cf.filtro lee los filtros de ese momento; se recalcula cuando cambian.
  }, [prefs.visible, cf.filtros]);
  const tablaRef = useResizableColumns('cotizador-instalaciones', ['codigo', ...visibles, 'acciones']);

  const filtradas = useMemo(() => {
    const t = q.toLowerCase().trim();
    return cf.filas.filter((i) => !t || i.code.toLowerCase().includes(t) || i.name.toLowerCase().includes(t));
  }, [cf.filas, q]);
  const hayFiltros = !!q || cf.hayFiltros;
  const limpiarTodo = () => {
    setQ('');
    cf.limpiar();
  };

  const campos = useMemo(
    () => ({
      codigo: (i: CotInstall) => i.code,
      nombre: (i: CotInstall) => i.name,
      categoria: (i: CotInstall) => i.category,
      subcategoria: (i: CotInstall) => i.subcategory,
      costo: (i: CotInstall) => i.unitCost,
      notas: (i: CotInstall) => i.notes,
      actualizado: (i: CotInstall) => i.updatedAt ?? '',
    }),
    [],
  );
  const { filas, thProps, ordenDe } = useSortableTable(filtradas, campos, 'codigo', undefined, { recordar: false });
  const th = (key: string, label: string) => (
    <th {...thProps(key)} className={`sortable-th${NUMERICAS.has(key) ? ' cot-num' : ''}`} style={{ width: ANCHO_INST[key] }}>
      {label} <ColumnFilter cf={cf} col={key} orden={ordenDe(key)} />
    </th>
  );

  return (
    <>
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Buscar servicio..."
            aria-label="Buscar servicio de instalación"
            className="cot-cat-search"
          />
          <span className="cot-cat-count">{filas.length} servicios</span>
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLS_INST}
            visible={visibles}
            fixedLabel="Código"
            pinned={prefs.pinned}
            maxPinned={prefs.maxPinned}
            onApply={(k, fijas) => prefs.set(k, fijas)}
          />
          <ClearFiltersButton disabled={!hayFiltros} onClear={limpiarTodo} />
          <button type="button" className="auth-btn cot-cat-new" onClick={onNew}>
            <Plus size={15} /> Nuevo servicio
          </button>
        </div>
      </div>
      <ChipsFiltros cf={cf} />
      {installs.length === 0 ? (
        <div className="cot-empty">
          <div className="cot-empty-icon">🔧</div>
          Aún no hay servicios de instalación.
        </div>
      ) : (
        <div className="tasks-table-wrapper cot-cat-wrap" data-viva-en-modal="">
          <table
            className="tasks-table resizable-table"
            ref={tablaRef}
            data-fijas={prefs.fijas}
            style={{ minWidth: sumaAnchos(ANCHO_INST, ['codigo', ...visibles, 'acciones']) }}
          >
            <thead>
              <tr>
                {th('codigo', 'Código')}
                {visibles.map((k) => th(k, COLS_INST.find((c) => c.key === k)!.label))}
                <th className="col-acciones" title="Acciones">
                  <span className="visually-hidden">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {filas.length === 0 && (
                <FilaSinResultados
                  columnas={visibles.length + 2}
                  mensaje="No hay servicios con ese filtro."
                  onLimpiar={hayFiltros ? limpiarTodo : undefined}
                />
              )}
              {filas.map((i) => (
                <tr key={i.id}>
                  <td className="cot-mono" style={{ fontSize: 12 }}>
                    {i.code}
                  </td>
                  {visibles.map((k) => {
                    if (k === 'nombre') return <td key={k} className="truncate" title={i.name}>{i.name}</td>;
                    if (k === 'categoria') return <td key={k} className="truncate">{i.category}</td>;
                    if (k === 'subcategoria') return <td key={k} className="truncate">{i.subcategory}</td>;
                    if (k === 'notas') return <td key={k} className="truncate" title={i.notes}>{i.notes || '—'}</td>;
                    if (k === 'actualizado') return <td key={k}>{fechaEc(i.updatedAt) || '—'}</td>;
                    return <td key={k} className="cot-num">{money(i.unitCost)}</td>;
                  })}
                  <td className="col-acciones">
                    <RowActionsMenu
                      actions={[
                        { label: 'Editar', icon: <Pencil size={14} />, onClick: () => onEdit(i) },
                        { label: 'Eliminar', icon: <Trash2 size={14} />, danger: true, onClick: () => onDelete(i) },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Kits
// ---------------------------------------------------------------------------

function KitsTab({
  kits,
  byCode,
  onNew,
  onEdit,
  onDelete,
}: {
  kits: CotKit[];
  byCode: ReadonlyMap<string, CotProduct>;
  onNew: () => void;
  onEdit: (k: CotKit) => void;
  onDelete: (k: CotKit) => void;
}) {
  return (
    <>
      <div className="filter-bar">
        <div className="filter-bar-fields" />
        <div className="filter-bar-actions">
          <button type="button" className="auth-btn cot-cat-new" onClick={onNew}>
            <Plus size={15} /> Nuevo kit
          </button>
        </div>
      </div>
      {kits.length === 0 ? (
        <div className="cot-empty">
          <div className="cot-empty-icon">📦</div>
          Aún no hay kits. Crea uno para agregar varios productos juntos a una cotización.
        </div>
      ) : (
        <div className="cot-cat-kits">
          {kits.map((k) => {
            const comps = k.components.filter((c) => c.included);
            const faltan = comps.filter((c) => !byCode.has(c.code)).length;
            return (
              <div className="cot-prod" key={k.id}>
                <div className="cot-prod-info">
                  <div className="cot-prod-name">📦 {k.name}</div>
                  <div className="cot-chips">
                    <span className="cot-chip">{comps.length} componente(s)</span>
                    {faltan > 0 && <span className="cot-warn">{faltan} ya no existe(n) en el catálogo</span>}
                    {comps.slice(0, 6).map((c) => (
                      <span key={c.code} className="cot-chip none">
                        {c.code} ×{c.qty}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="cot-prod-side" style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <button type="button" className="btn-secondary icon-btn" title="Editar kit" aria-label="Editar kit" onClick={() => onEdit(k)}>
                    <Pencil size={15} />
                  </button>
                  <button type="button" className="btn-secondary icon-btn" title="Eliminar kit" aria-label="Eliminar kit" onClick={() => onDelete(k)}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
