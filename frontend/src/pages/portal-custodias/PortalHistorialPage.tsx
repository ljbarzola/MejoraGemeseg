import { conUnidad } from '../../utils/plural';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { Eye, History } from 'lucide-react';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ErrorBanner from '../../components/common/ErrorBanner';
import ViajeDetalleModal from '../../components/custodias/portal/ViajeDetalleModal';
import {
  ETIQUETA_TIPO_PORTAL, ORDEN_ESTADOS_PORTAL, ORDEN_TIPOS_PORTAL, estadoPortal, useColumnasPortal,
} from '../../components/custodias/portal/comun';
import { ETIQUETA_CLAVE_ESTADO_VIAJE, claveEstadoViaje, useAhoraMinuto, type ClaveEstadoViaje } from '../../utils/estadoViaje';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { getViajesPortal, mensajePortal } from '../../services/custodiaPortal.service';
import { fechaHoraEC } from '../../utils/formatoCampo';
import type { ViajePortalLista } from '../../types/custodiaPortal';

// Columnas que se pueden mostrar u ocultar; la guía va siempre primera y fija.
const COLUMNAS: { key: string; label: string }[] = [
  { key: 'guiaCliente', label: 'Guía del cliente' },
  { key: 'tipo', label: 'Tipo' },
  { key: 'estado', label: 'Estado' },
  { key: 'salida', label: 'Salida' },
  { key: 'llegada', label: 'Llegada' },
  { key: 'ruta', label: 'Ruta' },
  { key: 'placa', label: 'Placa' },
  { key: 'fotos', label: 'Fotos' },
];
const POR_DEFECTO = COLUMNAS.map((c) => c.key).filter((k) => k !== 'fotos');
const ANCHO: Record<string, number> = { guiaCliente: 140, tipo: 105, estado: 150, salida: 140, llegada: 140, ruta: 210, placa: 100, fotos: 80 };

// El servidor entrega hasta 200 viajes por página. Se piden de corrido hasta este tope para que los filtros de columna
// y el buscador trabajen sobre todo el historial; si hay más, queda «Cargar más».
const POR_PAGINA = 200;
const PAGINAS_DE_GOLPE = 5;

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const vacio = <span style={{ color: '#a0aec0' }}>—</span>;

/**
 * Portal › Historial: todos los viajes del cliente, con filtros en la cabecera de cada columna (como el resto de las
 * tablas de la app). Al pulsar una fila se abre el viaje con su mapa, fotos y los PDF de la guía y de trazabilidad.
 */
export default function PortalHistorialPage() {
  const [viajes, setViajes] = useState<ViajePortalLista[]>([]);
  const [total, setTotal] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [abierto, setAbierto] = useState<ViajePortalLista | null>(null);
  // Próxima página por pedir (la 1 es la primera). Solo la mueve una carga que de verdad se aplicó.
  const proxima = useRef(1);

  const traer = useCallback(async (desde: number, paginas: number) => {
    let total = 0;
    let pagina = desde;
    const nuevos: ViajePortalLista[] = [];
    for (let i = 0; i < paginas; i++) {
      const r = await getViajesPortal({ pagina, limite: POR_PAGINA });
      nuevos.push(...r.items);
      total = r.total;
      pagina += 1;
      if (r.items.length < POR_PAGINA || (pagina - 1) * POR_PAGINA >= r.total) break;
    }
    return { nuevos, total, siguiente: pagina };
  }, []);

  useEffect(() => {
    let vigente = true;
    setCargando(true);
    traer(1, PAGINAS_DE_GOLPE)
      .then((r) => {
        if (!vigente) return;
        proxima.current = r.siguiente;
        setViajes(r.nuevos);
        setTotal(r.total);
        setError('');
      })
      .catch((err) => { if (vigente) setError(mensajePortal(err, 'No se pudo cargar tu historial de viajes. Inténtalo de nuevo.')); })
      .finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; };
  }, [traer]);

  async function cargarMas() {
    setCargandoMas(true);
    setError('');
    try {
      const r = await traer(proxima.current, PAGINAS_DE_GOLPE);
      proxima.current = r.siguiente;
      setViajes((v) => [...v, ...r.nuevos]);
      setTotal(r.total);
    } catch (err) {
      setError(mensajePortal(err, 'No se pudieron cargar más viajes. Inténtalo de nuevo.'));
    } finally {
      setCargandoMas(false);
    }
  }

  const prefs = useColumnasPortal('historial', POR_DEFECTO);
  const visibles = prefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('portal-historial', ['guia', ...visibles, 'acciones']);

  // Los filtros viven en la cabecera de cada columna; el buscador general se suma después.
  // La etiqueta del estado depende de la hora de salida: se recalcula cada minuto (y con ella el filtro de la columna).
  const ahoraMin = useAhoraMinuto();
  const viajesVista = useMemo(
    () => viajes.map((v) => ({ ...v, estadoClave: claveEstadoViaje(v.estado, v.fechaHoraSalida, ahoraMin) })),
    [viajes, ahoraMin],
  );
  const cf = useColumnFilters<ViajePortalLista & { estadoClave: string }>(viajesVista, [
    { key: 'guia', etiqueta: 'Guía', tipo: 'texto', getValue: (v) => v.numeroGuia },
    { key: 'guiaCliente', etiqueta: 'Guía del cliente', tipo: 'texto', getValue: (v) => v.numeroGuiaCliente },
    {
      key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: ORDEN_TIPOS_PORTAL,
      getValues: (v) => ({ valor: v.tipo, etiqueta: ETIQUETA_TIPO_PORTAL[v.tipo] ?? v.tipo }),
    },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ORDEN_ESTADOS_PORTAL,
      getValues: (v) => ({ valor: v.estadoClave, etiqueta: ETIQUETA_CLAVE_ESTADO_VIAJE[v.estadoClave as ClaveEstadoViaje] ?? v.estado }),
    },
    { key: 'salida', etiqueta: 'Salida', tipo: 'fecha', getValue: (v) => v.fechaHoraSalida },
    { key: 'llegada', etiqueta: 'Llegada', tipo: 'fecha', getValue: (v) => v.fechaHoraLlegada },
    { key: 'ruta', etiqueta: 'Ruta', tipo: 'texto', getValue: (v) => v.ruta },
    { key: 'placa', etiqueta: 'Placa', tipo: 'texto', getValue: (v) => v.placa },
    { key: 'fotos', etiqueta: 'Fotos', tipo: 'numero', getValue: (v) => v.fotos },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };

  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((v) => sinTildes([v.numeroGuia, v.numeroGuiaCliente, v.placa, v.ruta].filter(Boolean).join(' ')).includes(q));
  }, [cf.filas, busqueda]);

  const celda = (k: string, v: ViajePortalLista) => {
    switch (k) {
      case 'guiaCliente': return v.numeroGuiaCliente || vacio;
      case 'tipo': return ETIQUETA_TIPO_PORTAL[v.tipo] ?? v.tipo;
      case 'estado': {
        const e = estadoPortal(v.estado, v.fechaHoraSalida, ahoraMin);
        return <span className="pc-chip-estado" style={{ background: e.color }}>{e.texto}</span>;
      }
      case 'salida': return v.fechaHoraSalida ? fechaHoraEC(v.fechaHoraSalida) : vacio;
      case 'llegada': return v.fechaHoraLlegada ? fechaHoraEC(v.fechaHoraLlegada) : vacio;
      case 'ruta': return v.ruta ? <span className="truncate" title={v.ruta}>{v.ruta}</span> : vacio;
      case 'placa': return v.placa ? <span style={{ fontFamily: 'monospace' }}>{v.placa}</span> : vacio;
      case 'fotos': return v.fotos;
      default: return null;
    }
  };

  return (
    <>
      <h1 className="pc-titulo-pagina">Historial de viajes</h1>
      <p className="pc-ayuda">Todos tus viajes de custodia. Pulsa uno para ver su recorrido, sus fotos y descargar la guía o el reporte de trazabilidad.</p>
      <ErrorBanner mensaje={error} />

      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Ej: 000123, ABC-1234"
            aria-label="Buscar por guía, guía del cliente, placa o ruta"
            style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }}
          />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={prefs.visible}
            fixedLabel="Guía"
            onApply={(keys) => prefs.aplicar(keys)}
          />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {cargando ? (
          <div className="loading-state">Cargando tu historial…</div>
        ) : viajes.length === 0 ? (
          <div className="pc-vacio" style={{ border: 'none' }}>
            <History size={36} color="#a0aec0" aria-hidden="true" />
            <strong>Todavía no tienes viajes registrados</strong>
            <span>Cuando se te preste un servicio de custodia, el viaje aparecerá aquí.</span>
          </div>
        ) : (
          <>
            <div className="tasks-table-wrapper">
              <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={1}>
                <thead>
                  <tr>
                    <th style={{ width: 130 }}>Guía <ColumnFilter cf={cf} col="guia" orden={cf.ordenDe('guia')} /></th>
                    {visibles.map((k) => (
                      <th key={k} style={{ width: ANCHO[k] }}>
                        {COLUMNAS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                      </th>
                    ))}
                    <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filas.length === 0 && (
                    <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay viajes que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                  )}
                  {filas.map((v) => (
                    <tr key={v.id} className="pc-fila-clic" onClick={() => setAbierto(v)}>
                      <td>
                        <a
                          href="#viaje" className="enlace-tabla truncate" style={{ fontWeight: 700 }} title={`Abrir la guía ${v.numeroGuia}`}
                          onClick={(e) => { e.preventDefault(); e.stopPropagation(); setAbierto(v); }}
                        >
                          {v.numeroGuia}
                        </a>
                      </td>
                      {visibles.map((k) => <td key={k}>{celda(k, v)}</td>)}
                      <td className="col-acciones">
                        <button
                          type="button" className="btn-secondary icon-btn" title="Ver el viaje" aria-label={`Ver el viaje ${v.numeroGuia}`}
                          onClick={(e) => { e.stopPropagation(); setAbierto(v); }}
                        >
                          <Eye size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="pc-tabla-pie">
              <span>
                {hayFiltros ? `${filas.length} de ${viajes.length} viajes cargados` : `${viajes.length} ${viajes.length === 1 ? 'viaje' : 'viajes'}`}
                {total > viajes.length && ` · hay ${total} en total`}
              </span>
              {total > viajes.length && (
                <button type="button" className="btn-secondary" onClick={cargarMas} disabled={cargandoMas}>
                  {cargandoMas ? 'Cargando…' : `Cargar más (${conUnidad(total - viajes.length, 'restante', 'restantes')})`}
                </button>
              )}
            </div>
          </>
        )}
      </div>

      {abierto && <ViajeDetalleModal viajeId={abierto.id} resumen={abierto} onClose={() => setAbierto(null)} />}
    </>
  );
}
