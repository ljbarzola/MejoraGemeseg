import type { CSSProperties } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { filtroDeValores } from '../../../utils/columnFilters';
import { MinusCircle, PackagePlus, Pencil, Power, Send, SlidersHorizontal, Undo2 } from 'lucide-react';
import { actualizarArticulo, getArticulos, getCaducidad } from '../../../services/inventario.service';
import type { Articulo, TipoMovimiento } from '../../../types/inventario';
import { ESTADO_STOCK_LABEL, TIPO_ARTICULO_LABEL } from '../../../types/inventario';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import RowActionsMenu from '../../../components/common/RowActionsMenu';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import ArticuloModal from './ArticuloModal';
import Reparto from './Reparto';
import { COLOR_STOCK, mensajeError, pluralUnidad } from './inventarioUi';

const ORDEN_ESTADO = ['SIN_STOCK', 'BAJO_MINIMO', 'NORMAL', 'SOBRE_MAXIMO'];

// El artículo siempre se ve (columna fija); el resto lo elige cada persona con «Columnas».
// Acciones pegadas al contenido de la fila (no flotando al borde derecho); solo en Inventario.
const ACC: CSSProperties = { width: 150, textAlign: 'left' };
const ACC_FILA: CSSProperties = { justifyContent: 'flex-start', flexWrap: 'nowrap' };

const COLUMNAS = [
  { key: 'tipo', label: 'Tipo' },
  { key: 'existencia', label: 'Existencia' },
  { key: 'minimo', label: 'Mínimo' },
  { key: 'estado', label: 'Estado' },
];
const DEFAULT_VISIBLE = COLUMNAS.map((c) => c.key);
// En px: el título de cada columna cabe entero a 1530 px; «Artículo» se queda con el resto.
// En % (no en px): con anchos fijos, a 1280 px la columna «Artículo» se quedaba sin sitio y el nombre salía cortado letra a letra.
const ANCHO: Record<string, string> = { tipo: '11.5%', existencia: '26.5%', minimo: '10.5%', estado: '13%' };

/**
 * Dotación: cada artículo (uniforme por talla, chaleco, radio, munición…) con cuánto hay en total, cuánto está en el rastrillo,
 * cuánto está entregado a guardias o puestos y si toca reponer. Las armas van aparte, en «Armas», porque se controlan por serie.
 */
export default function ExistenciasTab({
  puedeEscribir,
  recarga,
  crearAbierto,
  onCrearCerrado,
  onMovimiento,
  onCambio,
  onAviso,
}: {
  puedeEscribir: boolean;
  /** Cambia cuando otra parte de la pantalla registró algo: vuelve a cargar. */
  recarga: number;
  crearAbierto: boolean;
  onCrearCerrado: () => void;
  onMovimiento: (articuloId: number, tipo: TipoMovimiento) => void;
  onCambio: () => void;
  onAviso?: (texto: string) => void;
}) {
  const columnPrefs = useColumnPreferences('op-inventario-dotacion', DEFAULT_VISIBLE);
  const columnasVisibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('op-inventario-dotacion2', ['nombre', ...columnasVisibles]);
  const [articulos, setArticulos] = useState<Articulo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', '');
  const [editando, setEditando] = useState<Articulo | null>(null);
  // Unidades vencidas por artículo (de los lotes con caducidad). Es un extra: si falla, la tabla sigue sin el aviso.
  const [vencidas, setVencidas] = useState<Map<number, number>>(new Map());

  const cargar = () => {
    setLoading(true);
    getCaducidad()
      .then((p) => setVencidas(new Map(p.articulos.filter((x) => x.vencidas > 0).map((x) => [x.id, x.vencidas]))))
      .catch(() => setVencidas(new Map()));
    getArticulos()
      .then((a) => { setArticulos(a); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudo cargar la dotación.')))
      .finally(() => setLoading(false));
  };
  useEffect(cargar, [recarga]);

  const cf = useColumnFilters<Articulo>(articulos, [
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: ['UNIFORME', 'IMPLEMENTO', 'MUNICION'], getValues: (a) => ({ valor: a.tipo, etiqueta: TIPO_ARTICULO_LABEL[a.tipo] }) },
    { key: 'nombre', etiqueta: 'Artículo', tipo: 'texto', getValue: (a) => `${a.nombre} ${a.variante}` },
    { key: 'existencia', etiqueta: 'Existencia', tipo: 'numero', getValue: (a) => a.total },
    { key: 'minimo', etiqueta: 'Mínimo', tipo: 'numero', getValue: (a) => a.stockMinimo },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ORDEN_ESTADO, etiquetasConocidas: { ...ESTADO_STOCK_LABEL, INACTIVO: 'Desactivado' }, getValues: (a) => ({ valor: a.activo ? a.estado : 'INACTIVO', etiqueta: a.activo ? ESTADO_STOCK_LABEL[a.estado] : 'Desactivado' }) },
  ]);

  // Enlace desde el Resumen: ?filtro=reponer deja solo los artículos agotados o por reponer.
  const [searchParams] = useSearchParams();
  const filtroUrl = searchParams.get('filtro');
  useEffect(() => {
    if (filtroUrl !== 'reponer' || articulos.length === 0) return;
    // Solo los estados que hay de verdad (si no, el chip mostraría el código interno).
    const hay = ['SIN_STOCK', 'BAJO_MINIMO'].filter((e) => articulos.some((x) => x.estado === e));
    if (hay.length > 0) cf.fijarVarios({ estado: filtroDeValores(hay) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtroUrl, articulos.length > 0]);

  const q = search.trim().toLowerCase();
  const filas = cf.filas.filter((a) => !q || `${a.nombre} ${a.variante}`.toLowerCase().includes(q));
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };
  const etiqueta = (k: string) => COLUMNAS.find((c) => c.key === k)?.label ?? k;

  const alternarActivo = async (a: Articulo) => {
    try {
      await actualizarArticulo(a.id, { activo: !a.activo });
      cargar();
      onCambio();
      onAviso?.(a.activo ? `Desactivado: ${a.nombre}. Su historial se conserva.` : `Activado otra vez: ${a.nombre}.`);
    } catch (err) {
      setError(mensajeError(err, 'No se pudo cambiar el artículo.'));
    }
  };

  const celda = (k: string, a: Articulo) => {
    const venc = vencidas.get(a.id) ?? 0;
    switch (k) {
      case 'tipo':
        return TIPO_ARTICULO_LABEL[a.tipo];
      case 'existencia': {
        // «entregadas» si la unidad es femenina (cajas); si no, «entregados».
        const entregados = /as$/.test(pluralUnidad(a.unidad, 2)) ? 'entregadas' : 'entregados';
        return (
          <>
            <Reparto
              total={a.total}
              partes={[
                { n: a.enBodega, texto: 'en el rastrillo', sitio: 'rastrillo' },
                { n: a.entregado, texto: a.entregado === 1 ? entregados.slice(0, -1) : entregados, sitio: 'entregado' },
              ]}
            />
            {venc > 0 && <div style={{ fontWeight: 600, color: '#c53030', fontSize: '0.75rem', marginTop: 2 }} title="Unidades vencidas, en el rastrillo o entregadas" data-testid="existencias-vencidas">{venc} {venc === 1 ? 'vencida' : 'vencidas'}</div>}
          </>
        );
      }
      case 'minimo':
        return <span style={{ fontSize: '0.85rem', color: '#4a5568' }} title={a.stockMaximo != null ? `Máximo: ${a.stockMaximo}` : undefined}>{a.stockMinimo}</span>;
      case 'estado':
        return a.activo ? (
          <>
            <span className="status-badge" style={{ background: COLOR_STOCK[a.estado].bg, color: COLOR_STOCK[a.estado].fg }}>{ESTADO_STOCK_LABEL[a.estado]}</span>
            {a.reponer > 0 && <div style={{ fontSize: '0.75rem', color: '#c05621', marginTop: 2 }}>Reponer {a.reponer} {pluralUnidad(a.unidad, a.reponer)}</div>}
          </>
        ) : (
          <span className="status-badge" style={{ background: '#e2e8f0', color: '#4a5568' }}>Desactivado</span>
        );
      default:
        return null;
    }
  };

  return (
    <>
      {error && <div className="form-error" style={{ marginBottom: 16 }}>{error}</div>}

      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nombre o talla..."
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' }}
          />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Artículo"
            onApply={async (keys, fijas) => {
              const guardado = await columnPrefs.set(keys, fijas);
              if (!guardado) setError('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.');
            }}
          />
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando dotación...</div>
        ) : articulos.length === 0 ? (
          <div className="empty-state">
            Todavía no hay dotación. Con «Nuevo artículo» creas cada uniforme (una talla = un artículo), chaleco, radio o munición; luego registras su primera entrada.
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table inv-tabla" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: '22%' }}>Artículo <ColumnFilter cf={cf} col="nombre" orden={cf.ordenDe('nombre')} /></th>
                  {columnasVisibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k] }}>{etiqueta(k)} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} /></th>
                  ))}
                  {puedeEscribir && <th className="col-acciones col-acciones--ancha" style={ACC} title="Acciones"><span className="visually-hidden">Acciones</span></th>}
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados columnas={columnasVisibles.length + (puedeEscribir ? 2 : 1)} mensaje="No hay artículos que coincidan con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />
                )}
                {filas.map((a) => (
                  <tr key={a.id} style={a.activo ? undefined : { opacity: 0.55 }}>
                    <td>
                      <span title={a.nombre} style={{ fontWeight: 600, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{a.nombre}</span>
                      {a.variante && <div style={{ color: '#718096', fontSize: '0.8rem' }}>{a.variante}</div>}
                    </td>
                    {columnasVisibles.map((k) => <td key={k}>{celda(k, a)}</td>)}
                    {puedeEscribir && (
                      <td className="col-acciones col-acciones--ancha" style={ACC}>
                        <div className="acciones-iconos" style={ACC_FILA}>
                          {a.activo && (
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{ padding: '6px 10px', fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                              title="Registrar lo que llega al rastrillo: compra o reposición"
                              onClick={() => onMovimiento(a.id, 'ENTRADA')}
                            >
                              <PackagePlus size={14} /> Entrada
                            </button>
                          )}
                          {/* Sin explicaciones largas (Leidy, 2026-12-15): lo que no se puede hacer no sale, en vez de salir apagado. */}
                          <RowActionsMenu
                            actions={[
                              ...(a.activo
                                ? [
                                    ...(a.enBodega > 0 ? [{ label: 'Entregar', icon: <Send size={14} />, onClick: () => onMovimiento(a.id, 'ENTREGA') }] : []),
                                    ...(a.entregado > 0 ? [{ label: 'Devolución', icon: <Undo2 size={14} />, onClick: () => onMovimiento(a.id, 'DEVOLUCION') }] : []),
                                    { label: 'Ajustar conteo', icon: <SlidersHorizontal size={14} />, onClick: () => onMovimiento(a.id, 'AJUSTE') },
                                    { label: 'Dar de baja', icon: <MinusCircle size={14} />, onClick: () => onMovimiento(a.id, 'BAJA'), danger: true },
                                  ]
                                : []),
                              { label: 'Editar', icon: <Pencil size={14} />, onClick: () => setEditando(a) },
                              { label: a.activo ? 'Desactivar' : 'Activar', icon: <Power size={14} />, onClick: () => alternarActivo(a) },
                            ]}
                          />
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(crearAbierto || editando) && (
        <ArticuloModal
          articulo={editando}
          onClose={() => { setEditando(null); onCrearCerrado(); }}
          onSaved={(texto) => { setEditando(null); onCrearCerrado(); cargar(); onCambio(); onAviso?.(texto); }}
        />
      )}
    </>
  );
}
