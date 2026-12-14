import { useEffect, useState } from 'react';
import { AlertTriangle, ClipboardCheck, History, Pencil, UserPlus } from 'lucide-react';
import { getArmas } from '../../../services/inventario.service';
import type { Arma } from '../../../types/inventario';
import { CATEGORIA_ARMA_LABEL, CLASE_ARMA_LABEL, ESTADO_ARMA_LABEL, ESTADO_MANTENIMIENTO_LABEL, ESTADO_PERMISO_LABEL } from '../../../types/inventario';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import RowActionsMenu from '../../../components/common/RowActionsMenu';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { AccionArmaModal, ArmaModal, AsignarArmaModal, HistorialArmaModal, MantenimientoArmaModal, type AccionArma } from './ArmaModales';
import { COLOR_ARMA, COLOR_MANTENIMIENTO, COLOR_PERMISO, COLOR_RESULTADO, formatoFecha, mensajeError } from './inventarioUi';

const ORDEN_ESTADO = ['DISPONIBLE', 'ASIGNADA', 'MANTENIMIENTO', 'BAJA'];
const ORDEN_PERMISO = ['VENCIDO', 'POR_VENCER', 'VIGENTE', 'SIN_PERMISO'];
const ORDEN_MANTENIMIENTO = ['VENCIDO', 'POR_VENCER', 'AL_DIA', 'SIN_REGISTRO'];
const ORDEN_CATEGORIA = ['LETAL', 'LETAL_MOVIL', 'TRAUMATICA', 'FOGUEO'];

// La serie siempre se ve (columna fija); el resto lo elige cada persona con «Columnas».
const COLUMNAS = [
  { key: 'clase', label: 'Clase' },
  { key: 'estado', label: 'Estado' },
  { key: 'categoria', label: 'Categoría' },
  { key: 'uso', label: 'Se usa para' },
  { key: 'tiene', label: 'La tiene' },
  { key: 'permiso', label: 'Permiso' },
  { key: 'mantenimiento', label: 'Último mantenimiento' },
  { key: 'municiones', label: 'Municiones' },
  { key: 'ciudad', label: 'Ciudad' },
  { key: 'revision', label: 'Revisión' },
];
// Ancho de cada columna (en %): sin esto todas se reparten igual y «La tiene» y el estado quedaban cortados.
const ANCHO_COLUMNA: Record<string, string> = { clase: '9.5%', estado: '12.3%', categoria: '12.3%', uso: '13%', tiene: '10.5%', permiso: '12.5%', mantenimiento: '20.5%', municiones: '10%', ciudad: '11%', revision: '11%' };
// «Se usa para» casi siempre está vacío y «Revisión» solo marca las armas por corregir: se agregan con «Columnas».
// Con «Último mantenimiento» (cabecera larga) no caben más a 1530 px sin cortar los títulos.
const DEFAULT_VISIBLE = ['clase', 'estado', 'categoria', 'tiene', 'permiso', 'mantenimiento'];

/** Armas por número de serie: quién la tiene, si el permiso está vigente y todo lo que le ha pasado. */
export default function ArmasTab({
  puedeEscribir,
  puestos,
  recarga,
  crearAbierto,
  onCrearCerrado,
  onCambio,
}: {
  puedeEscribir: boolean;
  puestos: { id: number; texto: string }[];
  recarga: number;
  crearAbierto: boolean;
  onCrearCerrado: () => void;
  onCambio: () => void;
}) {
  const columnPrefs = useColumnPreferences('op-inventario-armas', DEFAULT_VISIBLE);
  // Los anchos guardados se ligan a la clave de cada columna (no a su posición): las columnas se pueden quitar y poner.
  const tablaRef = useResizableColumns('op-inventario-armas', ['serie', ...columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k))]);
  const [armas, setArmas] = useState<Arma[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [editando, setEditando] = useState<Arma | null>(null);
  const [asignando, setAsignando] = useState<Arma | null>(null);
  const [accion, setAccion] = useState<{ arma: Arma; tipo: AccionArma } | null>(null);
  const [historial, setHistorial] = useState<Arma | null>(null);
  const [mantenimiento, setMantenimiento] = useState<{ arma: Arma; modo: 'REGISTRO' | 'VUELTA' } | null>(null);

  const cargar = () => {
    setLoading(true);
    getArmas()
      .then((a) => { setArmas(a); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar las armas.')))
      .finally(() => setLoading(false));
  };
  useEffect(cargar, [recarga]);

  const cf = useColumnFilters<Arma>(armas, [
    { key: 'serie', etiqueta: 'Serie', tipo: 'texto', getValue: (a) => `${a.serie} ${a.marca ?? ''} ${a.modelo ?? ''}` },
    { key: 'clase', etiqueta: 'Clase', tipo: 'valores', getValues: (a) => ({ valor: a.clase, etiqueta: CLASE_ARMA_LABEL[a.clase] }) },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ORDEN_ESTADO, getValues: (a) => ({ valor: a.estado, etiqueta: ESTADO_ARMA_LABEL[a.estado] }) },
    {
      key: 'categoria', etiqueta: 'Categoría', tipo: 'valores', orden: ORDEN_CATEGORIA, vacio: 'Sin categoría',
      getValues: (a) => (a.categoria ? { valor: a.categoria, etiqueta: CATEGORIA_ARMA_LABEL[a.categoria] } : null),
    },
    { key: 'uso', etiqueta: 'Se usa para', tipo: 'valores', vacio: 'Sin uso indicado', getValues: (a) => (a.uso ? { valor: a.uso, etiqueta: a.uso } : null) },
    { key: 'tiene', etiqueta: 'La tiene', tipo: 'texto', getValue: (a) => `${a.guardiaNombre ?? ''} ${a.puestoNombre ?? ''}` },
    { key: 'permiso', etiqueta: 'Permiso', tipo: 'valores', orden: ORDEN_PERMISO, getValues: (a) => ({ valor: a.permiso, etiqueta: ESTADO_PERMISO_LABEL[a.permiso] }) },
    {
      key: 'mantenimiento', etiqueta: 'Último mantenimiento', tipo: 'valores', orden: ORDEN_MANTENIMIENTO,
      getValues: (a) => ({ valor: a.mantenimiento, etiqueta: ESTADO_MANTENIMIENTO_LABEL[a.mantenimiento] }),
    },
    { key: 'municiones', etiqueta: 'Municiones', tipo: 'numero', getValue: (a) => a.municiones },
    { key: 'ciudad', etiqueta: 'Ciudad', tipo: 'valores', vacio: 'Sin ciudad', getValues: (a) => (a.ciudad ? { valor: a.ciudad, etiqueta: a.ciudad } : null) },
    {
      key: 'revision', etiqueta: 'Revisión', tipo: 'valores', orden: ['SI', 'NO'],
      getValues: (a) => (a.requiereCorreccion ? { valor: 'SI', etiqueta: 'Por corregir' } : { valor: 'NO', etiqueta: 'Sin observación' }),
    },
  ]);

  const q = search.trim().toLowerCase();
  const filas = cf.filas.filter(
    (a) => !q || `${a.serie} ${a.marca ?? ''} ${a.modelo ?? ''} ${a.guardiaNombre ?? ''} ${a.puestoNombre ?? ''} ${a.ciudad ?? ''} ${a.uso ?? ''}`.toLowerCase().includes(q),
  );
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };

  const columnasVisibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const etiqueta = (k: string) => COLUMNAS.find((c) => c.key === k)?.label ?? k;

  const terminado = () => {
    setEditando(null);
    setAsignando(null);
    setAccion(null);
    setMantenimiento(null);
    onCrearCerrado();
    cargar();
    onCambio();
  };

  const celda = (k: string, a: Arma) => {
    switch (k) {
      case 'clase':
        return CLASE_ARMA_LABEL[a.clase];
      case 'estado':
        return <span className="status-badge" style={{ background: COLOR_ARMA[a.estado].bg, color: COLOR_ARMA[a.estado].fg }}>{ESTADO_ARMA_LABEL[a.estado]}</span>;
      case 'categoria':
        return a.categoria ? CATEGORIA_ARMA_LABEL[a.categoria] : '—';
      case 'uso':
        return a.uso ?? '—';
      case 'tiene':
        return (
          <div style={{ fontSize: '0.85rem' }}>
            {a.estado === 'ASIGNADA' ? (
              <>
                {a.guardiaNombre && <div>{a.guardiaNombre}</div>}
                {a.puestoNombre && <div style={{ color: '#718096', fontSize: '0.78rem' }}>{a.puestoNombre}</div>}
              </>
            ) : '—'}
          </div>
        );
      case 'permiso':
        return (
          <>
            <span className="status-badge" title={ESTADO_PERMISO_LABEL[a.permiso]} style={{ background: COLOR_PERMISO[a.permiso].bg, color: COLOR_PERMISO[a.permiso].fg }}>{a.permiso === 'SIN_PERMISO' ? 'Sin registro' : ESTADO_PERMISO_LABEL[a.permiso]}</span>
            {a.permisoVence && (
              <div style={{ fontSize: '0.75rem', color: '#718096', marginTop: 2 }}>
                {formatoFecha(a.permisoVence)}
                {a.diasParaVencer != null && a.permiso === 'POR_VENCER' && ` · faltan ${a.diasParaVencer} día${a.diasParaVencer === 1 ? '' : 's'}`}
              </div>
            )}
          </>
        );
      case 'mantenimiento': {
        if (!a.ultimoMantenimiento) return '—';
        const c = COLOR_MANTENIMIENTO[a.mantenimiento];
        const dias = a.diasParaMantenimiento;
        return (
          <>
            <span style={{ fontWeight: 700, color: a.mantenimiento === 'AL_DIA' ? undefined : c.fg }}>{formatoFecha(a.ultimoMantenimiento)}</span>
            <div style={{ marginTop: 3, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              <span className="status-badge" style={{ background: c.bg, color: c.fg }}>{ESTADO_MANTENIMIENTO_LABEL[a.mantenimiento]}</span>
              {a.ultimoResultadoMantenimiento === 'NO_APTA' && (
                <span className="status-badge" title="El último mantenimiento salió «No apta, requiere reparación»" style={{ background: COLOR_RESULTADO.NO_APTA.bg, color: COLOR_RESULTADO.NO_APTA.fg }}>No apta</span>
              )}
            </div>
            {a.mantenimiento !== 'AL_DIA' && dias != null && (
              <div style={{ fontSize: '0.75rem', color: c.fg, marginTop: 2 }}>
                {a.mantenimiento === 'VENCIDO' ? `Vencido hace ${-dias} día${dias === -1 ? '' : 's'}` : `Faltan ${dias} día${dias === 1 ? '' : 's'}`}
              </div>
            )}
          </>
        );
      }
      case 'municiones':
        return a.municiones ?? '—';
      case 'ciudad':
        return a.ciudad ?? '—';
      case 'revision':
        return a.requiereCorreccion ? (
          <div title={a.notas ?? undefined}>
            <span className="status-badge" style={{ background: '#feebc8', color: '#c05621', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <AlertTriangle size={12} /> Por corregir
            </span>
            {a.notas && (
              <div style={{ fontSize: '0.75rem', color: '#718096', marginTop: 2, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                {a.notas}
              </div>
            )}
          </div>
        ) : '—';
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
            placeholder="Buscar por serie, marca, guardia, puesto o ciudad..."
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' }}
          />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Serie"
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
          <div className="loading-state">Cargando armas...</div>
        ) : armas.length === 0 ? (
          <div className="empty-state">Todavía no hay armas registradas.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: '11.5%' }}>Serie <ColumnFilter cf={cf} col="serie" orden={cf.ordenDe('serie')} /></th>
                  {columnasVisibles.map((k) => (
                    <th key={k} style={{ width: ANCHO_COLUMNA[k] }}>{etiqueta(k)} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} /></th>
                  ))}
                  <th className="col-acciones col-acciones--dos" title="Acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados columnas={columnasVisibles.length + 2} mensaje="No hay armas que coincidan con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />
                )}
                {filas.map((a) => (
                  <tr key={a.id} style={a.estado === 'BAJA' ? { opacity: 0.55 } : undefined}>
                    <td>
                      <span style={{ fontFamily: 'monospace', fontWeight: 700 }}>{a.serie}</span>
                      <div style={{ fontSize: '0.78rem', color: '#718096' }}>{[a.marca, a.modelo, a.calibre].filter(Boolean).join(' · ') || '—'}</div>
                    </td>
                    {columnasVisibles.map((k) => <td key={k}>{celda(k, a)}</td>)}
                    <td className="col-acciones col-acciones--dos">
                      <div className="acciones-iconos">
                        {puedeEscribir && a.estado === 'DISPONIBLE' ? (
                          <button type="button" className="btn-secondary icon-btn" title="Asignar" aria-label="Asignar" onClick={() => setAsignando(a)}>
                            <UserPlus size={16} />
                          </button>
                        ) : (
                          <button type="button" className="btn-secondary icon-btn" title="Ver ficha e historial" aria-label="Ver ficha e historial" onClick={() => setHistorial(a)}>
                            <History size={16} />
                          </button>
                        )}
                        <RowActionsMenu
                          actions={[
                            { label: 'Ver ficha e historial', icon: <History size={14} />, onClick: () => setHistorial(a) },
                            ...(puedeEscribir && a.estado !== 'BAJA'
                              ? [
                                  { label: 'Registrar mantenimiento', icon: <ClipboardCheck size={14} />, onClick: () => setMantenimiento({ arma: a, modo: 'REGISTRO' }) },
                                  { label: 'Editar datos', icon: <Pencil size={14} />, onClick: () => setEditando(a) },
                                  ...(a.estado === 'ASIGNADA' ? [{ label: 'Devolver al rastrillo', onClick: () => setAccion({ arma: a, tipo: 'DEVOLVER' as AccionArma }) }] : []),
                                  ...(a.estado === 'DISPONIBLE' ? [{ label: 'Enviar a mantenimiento', onClick: () => setAccion({ arma: a, tipo: 'MANTENIMIENTO' as AccionArma }) }] : []),
                                  ...(a.estado === 'MANTENIMIENTO' ? [{ label: 'Volvió del mantenimiento', onClick: () => setMantenimiento({ arma: a, modo: 'VUELTA' }) }] : []),
                                  ...(a.estado !== 'ASIGNADA' ? [{ label: 'Dar de baja', danger: true, onClick: () => setAccion({ arma: a, tipo: 'BAJA' as AccionArma }) }] : []),
                                ]
                              : []),
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(crearAbierto || editando) && <ArmaModal arma={editando} onClose={() => { setEditando(null); onCrearCerrado(); }} onSaved={terminado} />}
      {asignando && <AsignarArmaModal arma={asignando} puestos={puestos} onClose={() => setAsignando(null)} onSaved={terminado} />}
      {accion && <AccionArmaModal arma={accion.arma} accion={accion.tipo} onClose={() => setAccion(null)} onSaved={terminado} />}
      {mantenimiento && <MantenimientoArmaModal arma={mantenimiento.arma} modo={mantenimiento.modo} onClose={() => setMantenimiento(null)} onSaved={terminado} />}
      {historial && <HistorialArmaModal arma={historial} puedeEscribir={puedeEscribir} onClose={() => setHistorial(null)} onCambio={() => { cargar(); onCambio(); }} />}
    </>
  );
}
