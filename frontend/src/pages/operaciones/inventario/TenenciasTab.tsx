import { useEffect, useState } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { getArmas, getTenencias } from '../../../services/inventario.service';
import type { Arma, Tenencia, TipoArticulo } from '../../../types/inventario';
import { TIPO_ARTICULO_LABEL } from '../../../types/inventario';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import FiltroTipoEntidad from '../../../components/common/FiltroTipoEntidad';
import { useFiltroPuesto } from '../../../hooks/useTipoEntidad';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import { filtroDeValores } from '../../../utils/columnFilters';
import { COLOR_PERMISO, formatoFecha, hoyEcuador, mensajeError, nombreArticulo, pluralUnidad } from './inventarioUi';
import { cedulaMostrable } from '../../../utils/postulacionValidacion';

/** Una fila de «Asignaciones»: material entregado por cantidad o un arma asignada por serie. */
interface Fila {
  clave: string;
  nombre: string;
  cedula: string | null;
  puestoId?: number | null;
  tenedorTipo: 'GUARDIA' | 'PUESTO';
  /** Nombre del artículo, o «Arma · serie». */
  articulo: string;
  detalle: string | null;
  tipo: 'ARMA' | TipoArticulo;
  cantidad: number;
  unidad: string;
  /** Fecha de la última entrega de la dotación o de la asignación del arma. */
  desde: string | null;
  /** Caducidad del lote que tiene (solo material que caduca). */
  caduca: string | null;
  vencidas: number;
  arma?: Arma;
}

const ESTADO_CADUCA: Record<string, string> = { VENCIDO: 'Vencido', POR_VENCER: 'Vigente, vence pronto (menos de 90 días)', VIGENTE: 'Vigente', NO: 'No caduca' };

const situacionCaduca = (f: Fila, hoy: string): string => {
  if (!f.caduca) return 'NO';
  if (f.caduca < hoy || f.vencidas > 0) return 'VENCIDO';
  const dias = Math.round((new Date(`${f.caduca}T00:00:00Z`).getTime() - new Date(`${hoy}T00:00:00Z`).getTime()) / 86400000);
  return dias <= 90 ? 'POR_VENCER' : 'VIGENTE';
};

const COLOR_CADUCA: Record<string, { bg: string; fg: string }> = {
  VENCIDO: { bg: '#fed7d7', fg: '#c53030' },
  POR_VENCER: { bg: '#feebc8', fg: '#c05621' },
  VIGENTE: { bg: '#c6f6d5', fg: '#276749' },
};

// Quién lo tiene siempre se ve (columna fija); el resto lo elige cada persona con «Columnas».
const COLUMNAS = [
  { key: 'tipoTenedor', label: 'Guardia o puesto' },
  { key: 'articulo', label: 'Qué tiene' },
  { key: 'tipo', label: 'Tipo' },
  { key: 'cantidad', label: 'Cantidad' },
  { key: 'desde', label: 'Desde' },
  { key: 'caduca', label: 'Caduca' },
];
// «Guardia o puesto» va como segunda línea de «Lo tiene» (sobra como columna aparte a 1280 px); quien quiera filtrar por eso
// la agrega con «Columnas».
const DEFAULT_VISIBLE = COLUMNAS.map((c) => c.key).filter((k) => k !== 'tipoTenedor');
const ANCHO: Record<string, string> = { tipoTenedor: '14%', articulo: '24%', tipo: '10%', cantidad: '12.5%', desde: '11%', caduca: '12.5%' };

/**
 * Asignaciones: lo entregado y todavía no devuelto, por guardia o por puesto. Junta la dotación (por cantidad) y las armas
 * asignadas (por serie), para ver de una vez todo lo que lleva cada persona.
 */
export default function TenenciasTab({
  recarga,
  filtroInicial,
  onVerArma,
}: {
  recarga: number;
  /** «vencidos»: abre con el filtro de lo vencido (viene del Resumen → «Ver quién las tiene»). */
  filtroInicial?: string;
  /** Abre la ficha del arma en la pestaña «Armas». */
  onVerArma?: (serie: string) => void;
}) {
  const columnPrefs = useColumnPreferences('op-inventario-tenencias2', DEFAULT_VISIBLE);
  const columnasVisibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns('op-inventario-tenencias3', ['quien', ...columnasVisibles]);
  const [filas, setFilas] = useState<Fila[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useEstadoRecordado('search', '');
  const hoy = hoyEcuador();

  useEffect(() => {
    setLoading(true);
    // Las armas son un extra de esta pantalla: si fallan, la dotación se sigue viendo (y se avisa).
    Promise.all([getTenencias(), getArmas().then((a) => ({ ok: true as const, a })).catch(() => ({ ok: false as const, a: [] as Arma[] }))])
      .then(([material, armas]) => {
        const deMaterial: Fila[] = material.map((t: Tenencia) => ({
          clave: `M|${t.articuloId}|${t.tenedor}`,
          nombre: t.nombre,
          cedula: t.cedula,
          tenedorTipo: t.tenedorTipo,
          articulo: nombreArticulo(t.articulo, t.variante),
          detalle: null,
          tipo: t.tipoArticulo,
          puestoId: t.puestoId ?? null,
          cantidad: t.cantidad,
          unidad: t.unidad,
          desde: t.ultimaFecha,
          caduca: t.caduca ?? null,
          vencidas: t.vencidas ?? 0,
        }));
        const deArmas: Fila[] = armas.a
          .filter((a) => a.estado === 'ASIGNADA' && (a.guardiaNombre || a.puestoNombre))
          .map((a) => ({
            clave: `A|${a.id}`,
            nombre: a.guardiaNombre || a.puestoNombre || '',
            cedula: a.guardiaCedula,
            tenedorTipo: a.guardiaNombre ? ('GUARDIA' as const) : ('PUESTO' as const),
            articulo: a.serie,
            detalle: [a.marca, a.modelo].filter(Boolean).join(' ') || null,
            tipo: 'ARMA' as const,
            puestoId: a.puestoId,
            cantidad: 1,
            unidad: 'arma',
            desde: a.asignadaAt ? a.asignadaAt.slice(0, 10) : null,
            caduca: null,
            vencidas: 0,
            arma: a,
          }));
        setFilas([...deMaterial, ...deArmas].sort((x, y) => x.nombre.localeCompare(y.nombre, 'es') || x.articulo.localeCompare(y.articulo, 'es')));
        setError(armas.ok ? '' : 'No se pudieron cargar las armas asignadas; por ahora ves solo la dotación.');
      })
      .catch((err) => setError(mensajeError(err, 'No se pudo cargar lo entregado.')))
      .finally(() => setLoading(false));
  }, [recarga]);

  const porTipo = useFiltroPuesto();
  const delTipo = porTipo.tipo ? filas.filter((t) => porTipo.coincide(t.puestoId)) : filas;
  const cf = useColumnFilters<Fila>(delTipo, [
    { key: 'quien', etiqueta: 'Lo tiene', tipo: 'texto', getValue: (t) => t.nombre },
    { key: 'tipoTenedor', etiqueta: 'Guardia o puesto', tipo: 'valores', getValues: (t) => ({ valor: t.tenedorTipo, etiqueta: t.tenedorTipo === 'GUARDIA' ? 'Guardia' : 'Puesto' }) },
    { key: 'articulo', etiqueta: 'Qué tiene', tipo: 'texto', getValue: (t) => `${t.articulo} ${t.detalle ?? ''}` },
    {
      key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: ['ARMA', 'UNIFORME', 'IMPLEMENTO', 'MUNICION'],
      getValues: (t) => ({ valor: t.tipo, etiqueta: t.tipo === 'ARMA' ? 'Arma' : TIPO_ARTICULO_LABEL[t.tipo] }),
    },
    { key: 'cantidad', etiqueta: 'Cantidad', tipo: 'numero', getValue: (t) => t.cantidad },
    { key: 'desde', etiqueta: 'Desde', tipo: 'texto', getValue: (t) => t.desde ?? '' },
    {
      key: 'caduca', etiqueta: 'Caduca', tipo: 'valores', orden: ['VENCIDO', 'POR_VENCER', 'VIGENTE', 'NO'], etiquetasConocidas: ESTADO_CADUCA,
      getValues: (t) => { const s = situacionCaduca(t, hoy); return { valor: s, etiqueta: ESTADO_CADUCA[s] }; },
    },
  ]);

  // Enlace del Resumen («Ver quién las tiene»): abre ya filtrado a lo vencido.
  const { fijarVarios } = cf;
  useEffect(() => {
    if (filtroInicial === 'vencidos') fijarVarios({ caduca: filtroDeValores(['VENCIDO']) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtroInicial]);

  const q = search.trim().toLowerCase();
  const visibles = cf.filas.filter((t) => !q || `${t.nombre} ${t.cedula ?? ''} ${t.articulo} ${t.detalle ?? ''}`.toLowerCase().includes(q));
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };

  const celda = (k: string, t: Fila) => {
    switch (k) {
      case 'tipoTenedor':
        return t.tenedorTipo === 'GUARDIA' ? 'Guardia' : 'Puesto';
      case 'articulo':
        return t.arma ? (
          <>
            {onVerArma ? (
              <button type="button" className="enlace-tabla" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', fontFamily: 'monospace', fontWeight: 700 }} title="Abrir el arma en la pestaña Armas" onClick={() => onVerArma(t.arma!.serie)}>
                {t.arma.serie}
              </button>
            ) : (
              <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{t.arma.serie}</span>
            )}
            {t.detalle && <div style={{ fontSize: '0.75rem', color: '#718096' }}>{t.detalle}</div>}
            {t.arma.permiso === 'VENCIDO' && (
              <span className="status-badge" style={{ background: COLOR_PERMISO.VENCIDO.bg, color: COLOR_PERMISO.VENCIDO.fg, marginTop: 2 }}>Permiso vencido</span>
            )}
          </>
        ) : t.articulo;
      case 'tipo':
        return t.tipo === 'ARMA' ? 'Arma' : TIPO_ARTICULO_LABEL[t.tipo];
      case 'cantidad':
        return <span style={{ fontWeight: 700 }}>{t.cantidad} <span style={{ fontWeight: 400, color: '#718096', fontSize: '0.78rem' }}>{pluralUnidad(t.unidad, t.cantidad)}</span></span>;
      case 'desde':
        return <span style={{ fontSize: '0.82rem', whiteSpace: 'nowrap' }}>{formatoFecha(t.desde)}</span>;
      case 'caduca': {
        const sit = situacionCaduca(t, hoy);
        return t.caduca ? (
          <>
            <span className="status-badge" style={{ background: COLOR_CADUCA[sit].bg, color: COLOR_CADUCA[sit].fg }}>
              {sit === 'VENCIDO' ? 'Vencido' : 'Vence'} {formatoFecha(t.caduca)}
            </span>
            {t.vencidas > 0 && t.vencidas < t.cantidad && <div style={{ fontSize: '0.72rem', color: '#c53030', marginTop: 2 }}>{t.vencidas} de {t.cantidad} vencidas</div>}
          </>
        ) : <span style={{ color: '#a0aec0' }}>—</span>;
      }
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
            placeholder="Buscar por guardia, puesto, artículo o serie..."
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' }}
          />
          <FiltroTipoEntidad value={porTipo.tipo} onChange={porTipo.setTipo} />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Lo tiene"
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
          <div className="loading-state">Cargando...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">Nada entregado todavía. Cuando entregues uniformes, implementos o municiones, o asignes un arma, aparecerán aquí hasta que se devuelvan.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table inv-tabla" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: '22%' }}>Lo tiene <ColumnFilter cf={cf} col="quien" orden={cf.ordenDe('quien')} /></th>
                  {columnasVisibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k] }} title={k === 'desde' ? 'Última entrega de la dotación o fecha en que se asignó el arma' : undefined}>
                      {COLUMNAS.find((c) => c.key === k)?.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visibles.length === 0 && <FilaSinResultados columnas={columnasVisibles.length + 1} mensaje="Nada coincide con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />}
                {visibles.map((t) => (
                  <tr key={t.clave}>
                    <td style={{ fontWeight: 600 }}>
                      {t.nombre}
                      {/* Segunda línea: si es guardia o puesto (cuando esa columna no se ve) y la cédula del guardia. */}
                      {(() => {
                        const sub = [!columnasVisibles.includes('tipoTenedor') && (t.tenedorTipo === 'GUARDIA' ? 'Guardia' : 'Puesto'), cedulaMostrable(t.cedula)].filter(Boolean).join(' · ');
                        return sub ? <div style={{ fontSize: '0.75rem', color: '#718096', fontWeight: 400 }}>{sub}</div> : null;
                      })()}
                    </td>
                    {columnasVisibles.map((k) => <td key={k}>{celda(k, t)}</td>)}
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
