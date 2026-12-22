import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, Eye, Pencil, Trash2, FileSpreadsheet, CheckCircle2, RotateCcw } from 'lucide-react';
import ContratoFormModal from './ContratoFormModal';
import ImportarContratoModal from './ImportarContratoModal';
import { fechaCorta } from '../../../utils/bitacoras';
import { getContratos } from '../../../services/contratacion-publica.service';
import EliminarContratoModal from './EliminarContratoModal';
import CambiarEstadoContratoModal from './CambiarEstadoContratoModal';
import { TIPO_ENTIDAD_LABEL, type CPContrato } from '../../../types/contratacion-publica';
import EnlaceEntidad from '../../../components/contratacion-publica/EnlaceEntidad';
import OperacionesPageHeader from '../../../components/operaciones/OperacionesPageHeader';
import AvisoDatosPendientes from '../../../components/datos-pendientes/AvisoDatosPendientes';
import CPComoFunciona from '../../../components/contratacion-publica/CPComoFunciona';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { filtrosDeEnlace, idsDeEnlace } from '../../../utils/enlacesDashboardCP';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useSortableTable } from '../../../hooks/useSortableTable';
import { useModuloContratos } from '../../../hooks/useModuloContratos';

const ESTADO_LABEL: Record<string, string> = { ACTIVO: 'Activo', FINALIZADO: 'Finalizado', FINALIZADO_SIN_FECHAS: 'Finalizado · faltan fechas', BAJA: 'Baja por mutuo acuerdo' };
/** Cerrado pero sin fechas reales: no se muestra solo «Finalizado» junto a «Sin fechas» (Leidy, 2026-12-21). */
// Una sola fuente (2026-12-21): dada de baja en «Datos de la orden» dice «Baja por mutuo acuerdo», igual que el Dashboard.
const estadoDe = (c: { estado: string; sinFechas?: boolean; baja?: boolean }) => (c.baja ? 'BAJA' : c.estado === 'FINALIZADO' && c.sinFechas ? 'FINALIZADO_SIN_FECHAS' : c.estado);
const ESTADO_COLOR: Record<string, { bg: string; fg: string }> = {
  ACTIVO: { bg: '#c6f6d5', fg: '#276749' },
  FINALIZADO: { bg: '#e2e8f0', fg: '#4a5568' },
  FINALIZADO_SIN_FECHAS: { bg: '#fffbeb', fg: '#92400e' },
  BAJA: { bg: '#fff5f5', fg: '#c53030' },
};

const formatFecha = (date: string) => fechaCorta(date);
const REGION_LABEL: Record<string, string> = { COSTA: 'Costa', SIERRA: 'Sierra', AMAZONIA: 'Amazonía', INSULAR: 'Insular' };

export default function ContratosList() {
  const navigate = useNavigate();
  const { enCP, base, modulo, puedeEditar: canEdit } = useModuloContratos();
  // v2 (2026-12-16): cambiaron las columnas (Provincia, Fecha de inicio y Fecha de fin): los anchos guardados por posición ya no sirven.
  const tablaRef = useResizableColumns('cp-contratos-v4', ['numero', 'entidad', 'tipo', 'objeto', 'provincia', 'puestos', 'fechaInicio', 'fechaFin', 'estado', 'acciones']);

  const [contratos, setContratos] = useState<CPContrato[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
  // «Finalizar contrato» / «Reactivar contrato» con su propia confirmación.
  const [cambiandoEstado, setCambiandoEstado] = useState<{ contrato: CPContrato; accion: 'finalizar' | 'reactivar' } | null>(null);
  // Ventana de crear/editar. `?nuevo=1` la abre sola (es lo que hace la dirección vieja `/contratos/nuevo`).
  const [searchParams, setSearchParams] = useSearchParams();
  const [formAbierto, setFormAbierto] = useState(searchParams.get('nuevo') === '1');
  const [editando, setEditando] = useState<CPContrato | null>(null);
  const [importando, setImportando] = useState(false);

  const cerrarForm = () => {
    setFormAbierto(false);
    setEditando(null);
    if (searchParams.has('nuevo')) {
      const resto = new URLSearchParams(searchParams);
      resto.delete('nuevo');
      setSearchParams(resto, { replace: true });
    }
  };

  const load = () => {
    setLoading(true);
    setError('');
    getContratos()
      .then(setContratos)
      .catch((err) => setError(err.response?.data?.message || 'No se pudieron cargar los contratos.'))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  // Filtros en la cabecera de cada columna (antes eran dos selects que pedían la lista filtrada al servidor).
  // «Fecha de inicio» y «Fecha de fin» van en columnas separadas (pedido de Leidy, 2026-12-16), cada una con su filtro de fechas.
  // «Región» y «Vigente en» no tienen columna: los pone un enlace del Dashboard y se ven (y se quitan) como chips.
  // Enlace desde el Dashboard con las órdenes exactas que cuenta una cifra (?ids=1,2,3&que=texto): se ve como un chip más.
  // Se aplica ANTES de los filtros de columna, para que los conteos de cada filtro cuadren con lo que se ve (2026-12-17).
  const [delDashboard, setDelDashboard] = useState(() => idsDeEnlace(searchParams));
  const contratosBase = delDashboard ? contratos.filter((c) => delDashboard.ids.has(c.id)) : contratos;
  const cf = useColumnFilters<CPContrato>(contratosBase, [
    { key: 'numero', etiqueta: 'Número', tipo: 'texto', getValue: (c) => c.numero },
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'valores', vacio: 'Sin entidad', getValues: (c) => (c.entidad ? { valor: String(c.entidadId), etiqueta: c.entidad.nombre } : null) },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: ['PUBLICA', 'PRIVADA'], getValues: (c) => { const t = c.entidad?.tipo ?? 'PUBLICA'; return { valor: t, etiqueta: TIPO_ENTIDAD_LABEL[t] }; } },
    { key: 'objeto', etiqueta: 'Objeto', tipo: 'texto', getValue: (c) => c.objeto },
    { key: 'provincia', etiqueta: 'Provincia', tipo: 'valores', vacio: 'Sin provincia', getValues: (c) => (c.provinciaServicio ? { valor: c.provinciaServicio, etiqueta: c.provinciaServicio } : null) },
    { key: 'region', etiqueta: 'Región', tipo: 'valores', vacio: 'Sin región', orden: Object.keys(REGION_LABEL), getValues: (c) => (c.regionServicio ? { valor: c.regionServicio, etiqueta: REGION_LABEL[c.regionServicio] ?? c.regionServicio } : null) },
    { key: 'puestos', etiqueta: 'Puestos', tipo: 'numero', getValue: (c) => c._count?.puestos ?? 0 },
    { key: 'fechaInicio', etiqueta: 'Fecha de inicio', tipo: 'fecha', sinFecha: 'Sin fechas', getValue: (c) => (c.sinFechas ? null : c.fechaInicio) },
    { key: 'fechaFin', etiqueta: 'Fecha de fin', tipo: 'fecha', sinFecha: 'Sin fechas', getValue: (c) => (c.sinFechas ? null : c.fechaFin) },
    // «Vigente en»: el contrato cuenta si estuvo en pie en algún momento del periodo.
    { key: 'vigenteEn', etiqueta: 'Vigente en', tipo: 'fecha', getValue: (c) => (c.sinFechas ? null : c.fechaInicio), getFin: (c) => c.fechaFin },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: Object.keys(ESTADO_LABEL), getValues: (c) => { const e = estadoDe(c); return { valor: e, etiqueta: ESTADO_LABEL[e] || e }; } },
  ], { inicial: filtrosDeEnlace(searchParams) });

  const quitarDelDashboard = () => {
    setDelDashboard(null);
    const resto = new URLSearchParams(searchParams);
    resto.delete('ids');
    resto.delete('que');
    setSearchParams(resto, { replace: true });
  };

  const filtered = cf.filas.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.numero.toLowerCase().includes(q) ||
      c.objeto.toLowerCase().includes(q) ||
      (c.entidad?.nombre || '').toLowerCase().includes(q)
    );
  });

  const { filas, thProps, ordenDe } = useSortableTable(
    filtered,
    {
      numero: (c) => c.numero,
      entidad: (c) => c.entidad?.nombre,
      tipo: (c) => TIPO_ENTIDAD_LABEL[c.entidad?.tipo ?? 'PUBLICA'],
      objeto: (c) => c.objeto,
      provincia: (c) => c.provinciaServicio ?? undefined,
      puestos: (c) => c._count?.puestos ?? 0,
      fechaInicio: (c) => c.fechaInicio,
      fechaFin: (c) => c.fechaFin,
      estado: (c) => ESTADO_LABEL[c.estado] || c.estado,
    },
    'fechaFin',
    'desc',
  );

  const hayFiltros = !!search || cf.hayFiltros || !!delDashboard;
  const limpiarTodo = () => { setSearch(''); cf.limpiar(); if (delDashboard) quitarDelDashboard(); };

  return (
    <div className="page-container">
      <OperacionesPageHeader
        pantalla={enCP ? undefined : 'contratos'}
        eyebrow={modulo}
        title="Contratos"
        description="Los contratos de seguridad con cada entidad. Dentro de cada uno están sus puestos con los guardias, adendas, adjuntos, horarios e informes."
        actions={
          (enCP || canEdit) && (
            <>
              {enCP && <CPComoFunciona pantalla="contratos" />}
              {canEdit && !enCP && (
                <button className="btn-secondary" onClick={() => setImportando(true)}>
                  <FileSpreadsheet size={16} /> Importar desde Excel
                </button>
              )}
              {canEdit && (
                <button className="auth-btn" onClick={() => setFormAbierto(true)}>
                  <Plus size={16} /> Nuevo Contrato
                </button>
              )}
            </>
          )
        }
      />

      <AvisoDatosPendientes area={enCP ? 'CONTRATACION_PUBLICA' : 'OPERACIONES'} />

      {error && (
        <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{error}</div>
      )}

      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por número, objeto o entidad..."
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.9rem' }}
          />
        </div>
        <div className="filter-bar-actions">
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
        </div>
      </div>

      <ChipsFiltros cf={cf} visibles={filtered.length} extra={delDashboard ? [{ id: 'dashboard', etiqueta: 'Del Dashboard', texto: delDashboard.que, onQuitar: quitarDelDashboard }] : []} />

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando contratos...</div>
        ) : contratos.length === 0 ? (
          <div className="empty-state">No hay contratos registrados.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table contratos-tabla" ref={tablaRef}>
              <thead>
                <tr>
                  <th {...thProps('numero')}>Número <ColumnFilter cf={cf} col="numero" orden={ordenDe('numero')} /></th>
                  <th {...thProps('entidad')}>Entidad <ColumnFilter cf={cf} col="entidad" orden={ordenDe('entidad')} /></th>
                  <th {...thProps('tipo')}>Tipo <ColumnFilter cf={cf} col="tipo" orden={ordenDe('tipo')} /></th>
                  <th {...thProps('objeto')}>Objeto <ColumnFilter cf={cf} col="objeto" orden={ordenDe('objeto')} /></th>
                  <th {...thProps('provincia')}>Provincia <ColumnFilter cf={cf} col="provincia" orden={ordenDe('provincia')} /></th>
                  <th {...thProps('puestos')}>Puestos <ColumnFilter cf={cf} col="puestos" orden={ordenDe('puestos')} /></th>
                  <th {...thProps('fechaInicio')}>Fecha de inicio <ColumnFilter cf={cf} col="fechaInicio" orden={ordenDe('fechaInicio')} /></th>
                  <th {...thProps('fechaFin')}>Fecha de fin <ColumnFilter cf={cf} col="fechaFin" orden={ordenDe('fechaFin')} /></th>
                  <th {...thProps('estado')}>Estado <ColumnFilter cf={cf} col="estado" orden={ordenDe('estado')} /></th>
                  <th className="col-acciones col-acciones--ancha" title="Acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados
                    columnas={10}
                    mensaje="No hay contratos que coincidan con los filtros."
                    onLimpiar={hayFiltros ? limpiarTodo : undefined}
                  />
                )}
                {filas.map((c) => (
                  <tr key={c.id} onClick={() => navigate(`${base}/${c.id}`)} style={{ cursor: 'pointer' }}>
                    <td title={c.numero} style={{ fontFamily: 'monospace', fontWeight: 700, color: '#2b6cb0' }}>{c.numero}</td>
                    <td title={c.entidad?.nombre}><EnlaceEntidad entidadId={c.entidadId} nombre={c.entidad?.nombre} /></td>
                    <td>{TIPO_ENTIDAD_LABEL[c.entidad?.tipo ?? 'PUBLICA']}</td>
                    <td title={c.objeto}><span className="truncate">{c.objeto}</span></td>
                    <td>{c.provinciaServicio ?? <span style={{ color: '#a0aec0' }}>—</span>}</td>
                    <td>{c._count?.puestos ?? 0}</td>
                    {c.sinFechas ? (
                      <td colSpan={2} style={{ fontSize: '0.82rem' }}><span className="status-badge" style={{ background: '#fffbeb', color: '#92400e', whiteSpace: 'normal' }}>Sin fechas, por completar</span></td>
                    ) : (
                      <>
                        <td style={{ fontSize: '0.82rem', whiteSpace: 'nowrap' }}>{formatFecha(c.fechaInicio)}</td>
                        <td style={{ fontSize: '0.82rem', whiteSpace: 'nowrap' }}>{formatFecha(c.fechaFin)}</td>
                      </>
                    )}
                    <td>
                      <span className="status-badge" style={{ background: ESTADO_COLOR[estadoDe(c)]?.bg, color: ESTADO_COLOR[estadoDe(c)]?.fg }}>
                        {ESTADO_LABEL[estadoDe(c)] || c.estado}
                      </span>
                    </td>
                    <td className="col-acciones col-acciones--ancha" onClick={(e) => e.stopPropagation()}>
                      <div className="acciones-iconos">
                        <button type="button" className="btn-secondary icon-btn" title="Ver detalle" aria-label="Ver detalle" onClick={() => navigate(`${base}/${c.id}`)}>
                          <Eye size={16} />
                        </button>
                        {canEdit && (
                          <>
                            <button type="button" className="btn-secondary icon-btn" title="Editar" aria-label="Editar" onClick={() => setEditando(c)}>
                              <Pencil size={16} />
                            </button>
                            {/* Un contrato FINALIZADO se puede reactivar. */}
                            {c.estado === 'FINALIZADO' && (
                              <button type="button" className="btn-secondary icon-btn" title="Reactivar contrato" aria-label="Reactivar contrato" onClick={() => setCambiandoEstado({ contrato: c, accion: 'reactivar' })}>
                                <RotateCcw size={16} />
                              </button>
                            )}
                            {/* Papelera solo si el contrato está vacío; con puestos, horarios, informes o renovaciones se ofrece Finalizar. */}
                            {c.puedeEliminar ? (
                              <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} title="Eliminar" aria-label="Eliminar" onClick={() => setPendingDeleteId(c.id)}>
                                <Trash2 size={16} />
                              </button>
                            ) : c.estado === 'ACTIVO' ? (
                              <button type="button" className="btn-secondary icon-btn" title="Finalizar contrato" aria-label="Finalizar contrato" onClick={() => setCambiandoEstado({ contrato: c, accion: 'finalizar' })}>
                                <CheckCircle2 size={16} />
                              </button>
                            ) : null}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {importando && (
        <ImportarContratoModal
          onClose={() => setImportando(false)}
          onCreado={load}
          onAbrir={(ruta) => { setImportando(false); navigate(ruta); }}
        />
      )}

      {(formAbierto || editando) && (
        <ContratoFormModal
          contrato={editando}
          onClose={cerrarForm}
          onSaved={(guardado) => {
            const eraNuevo = !editando;
            cerrarForm();
            // Un contrato nuevo se abre para agregarle puestos; uno editado solo recarga la lista.
            if (eraNuevo) navigate(`${base}/${guardado.id}`);
            else load();
          }}
        />
      )}

      {cambiandoEstado && (
        <CambiarEstadoContratoModal
          contrato={cambiandoEstado.contrato}
          accion={cambiandoEstado.accion}
          onClose={() => setCambiandoEstado(null)}
          onDone={() => { setCambiandoEstado(null); load(); }}
        />
      )}

      {pendingDeleteId != null && (
        <EliminarContratoModal
          contratoId={pendingDeleteId}
          onClose={() => setPendingDeleteId(null)}
          onDone={() => { setPendingDeleteId(null); load(); }}
        />
      )}
    </div>
  );
}
