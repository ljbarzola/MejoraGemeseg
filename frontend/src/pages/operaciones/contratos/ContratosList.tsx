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
import FiltrarOrdenarMovil from '../../../components/common/FiltrarOrdenarMovil';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import FiltroTipoEntidad from '../../../components/common/FiltroTipoEntidad';
import { useFiltroEntidad } from '../../../hooks/useTipoEntidad';
import { filtrosDeEnlace, idsDeEnlace } from '../../../utils/enlacesDashboardCP';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import { useSortableTable } from '../../../hooks/useSortableTable';
import { useModuloContratos } from '../../../hooks/useModuloContratos';
import { estadoDeContrato, ETIQUETA_ESTADO_CONTRATO, ORDEN_ESTADO_CONTRATO } from '../../../utils/estadoContrato';

// Estado en palabras de pantalla: la misma regla del Dashboard (Vigente, Por iniciar, Terminado, Sin fechas); ver utils/estadoContrato.ts.
// «Activo / Finalizado» sigue siendo el dato de gestión: decide si se puede finalizar o reactivar.
const estadoDe = (c: { estado: string; sinFechas?: boolean; baja?: boolean; fechaInicio?: string | null; fechaFin?: string | null; numero?: string | null; objeto?: string | null }) => estadoDeContrato(c);

const formatFecha = (date: string) => fechaCorta(date);
const REGION_LABEL: Record<string, string> = { COSTA: 'Costa', SIERRA: 'Sierra', AMAZONIA: 'Amazonía', INSULAR: 'Insular' };

// Columnas que cada persona puede mostrar, ocultar y ordenar con «Columnas». «Número» va siempre primera y «Acciones» siempre al final.
const COLUMNAS_ELEGIBLES = [
  { key: 'entidad', label: 'Entidad' },
  { key: 'tipo', label: 'Tipo' },
  { key: 'objeto', label: 'Objeto' },
  { key: 'provincia', label: 'Provincia' },
  { key: 'puestos', label: 'Puestos' },
  { key: 'fechaInicio', label: 'Fecha de inicio' },
  { key: 'fechaFin', label: 'Fecha de fin' },
  { key: 'estado', label: 'Estado' },
];
// Al abrir se ven pocas, para que las acciones y el estado siempre se vean completos en pantallas de 1440 px; «Objeto», «Tipo» y «Provincia» se agregan desde «Columnas».
const COLUMNAS_POR_DEFECTO = ['entidad', 'puestos', 'fechaInicio', 'fechaFin', 'estado'];

export default function ContratosList() {
  const navigate = useNavigate();
  const { enCP, base, modulo, puedeEditar: canEdit } = useModuloContratos();
  // v2 (2026-12-16): cambiaron las columnas (Provincia, Fecha de inicio y Fecha de fin): los anchos guardados por posición ya no sirven.

  const columnPrefs = useColumnPreferences(enCP ? 'cp-contratos-v5' : 'op-contratos-v5', COLUMNAS_POR_DEFECTO);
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
  const porTipo = useFiltroEntidad();
  const contratosBase = (delDashboard ? contratos.filter((c) => delDashboard.ids.has(c.id)) : contratos)
    .filter((c) => porTipo.coincide({ tipo: c.entidad?.tipo ?? 'PUBLICA' }));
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
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ORDEN_ESTADO_CONTRATO, getValues: (c) => { const e = estadoDe(c); return { valor: e.clave, etiqueta: ETIQUETA_ESTADO_CONTRATO[e.clave] }; } },
  ], { inicial: filtrosDeEnlace(searchParams) });

  // Columnas a la vista: las que eligió la persona, en su orden; una columna oculta que tiene un filtro puesto se muestra para que se vea qué filtra.
  const columnasVisibles = columnPrefs.visible
    .map((key) => COLUMNAS_ELEGIBLES.find((c) => c.key === key))
    .filter((c): c is { key: string; label: string } => !!c);
  for (const c of COLUMNAS_ELEGIBLES) {
    if (cf.filtro(c.key) && !columnasVisibles.some((v) => v.key === c.key)) columnasVisibles.push(c);
  }
  const tablaRef = useResizableColumns(enCP ? 'cp-contratos-v5' : 'op-contratos-v5', ['numero', ...columnasVisibles.map((c) => c.key), 'acciones']);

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
      estado: (c) => ORDEN_ESTADO_CONTRATO.indexOf(estadoDe(c).clave),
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
                  <FileSpreadsheet size={16} /> <span>Importar <span className="txt-solo-escritorio">desde </span>Excel</span>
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
          <FiltroTipoEntidad value={porTipo.tipo} onChange={porTipo.setTipo} />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS_ELEGIBLES}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Número"
            onApply={async (keys, fijas) => {
              const guardado = await columnPrefs.set(keys, fijas);
              if (!guardado) setError('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.');
            }}
          />
          <FiltrarOrdenarMovil cf={cf} ordenDe={ordenDe} ordenables={['numero', 'entidad', 'tipo', 'objeto', 'provincia', 'puestos', 'fechaInicio', 'fechaFin', 'estado']} resultados={filas.length} />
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
            <table className="tasks-table resizable-table contratos-tabla" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th {...thProps('numero')}>Número <ColumnFilter cf={cf} col="numero" orden={ordenDe('numero')} /></th>
                  {columnasVisibles.map((c) => (
                    <th key={c.key} {...thProps(c.key)}>{c.label} <ColumnFilter cf={cf} col={c.key} orden={ordenDe(c.key)} /></th>
                  ))}
                  <th className="col-acciones col-acciones--ancha" title="Acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados
                    columnas={columnasVisibles.length + 2}
                    mensaje="No hay contratos que coincidan con los filtros."
                    onLimpiar={hayFiltros ? limpiarTodo : undefined}
                  />
                )}
                {filas.map((c) => (
                  <tr key={c.id} onClick={() => navigate(`${base}/${c.id}`)} style={{ cursor: 'pointer' }}>
                    <td data-label="Número" title={c.numero} style={{ fontFamily: 'monospace', fontWeight: 700, color: '#2b6cb0' }}>{c.numero}</td>
                    {columnasVisibles.map((col) => {
                      switch (col.key) {
                        case 'entidad': return <td key={col.key} data-label="Entidad" title={c.entidad?.nombre}><EnlaceEntidad entidadId={c.entidadId} nombre={c.entidad?.nombre} /></td>;
                        case 'tipo': return <td key={col.key} data-label="Tipo">{TIPO_ENTIDAD_LABEL[c.entidad?.tipo ?? 'PUBLICA']}</td>;
                        case 'objeto': return <td key={col.key} data-label="Objeto" title={c.objeto}><span className="truncate">{c.objeto}</span></td>;
                        case 'provincia': return <td key={col.key} data-label="Provincia">{c.provinciaServicio ?? <span style={{ color: '#a0aec0' }}>—</span>}</td>;
                        case 'puestos': return <td key={col.key} data-label="Puestos">{c._count?.puestos ?? 0}</td>;
                        case 'fechaInicio': return c.sinFechas
                          ? <td key={col.key} data-label="Fecha de inicio" style={{ fontSize: '0.82rem' }}><span className="status-badge" style={{ background: '#fffbeb', color: '#92400e', whiteSpace: 'normal' }}>Sin fechas, por completar</span></td>
                          : <td key={col.key} data-label="Fecha de inicio" style={{ fontSize: '0.82rem', whiteSpace: 'nowrap' }}>{formatFecha(c.fechaInicio)}</td>;
                        case 'fechaFin': return c.sinFechas
                          ? <td key={col.key} data-label="Fecha de fin" style={{ color: '#a0aec0' }}>—</td>
                          : <td key={col.key} data-label="Fecha de fin" style={{ fontSize: '0.82rem', whiteSpace: 'nowrap' }}>{formatFecha(c.fechaFin)}</td>;
                        case 'estado': return (
                          <td key={col.key} data-label="Estado">
                            <span className="status-badge" style={{ background: estadoDe(c).bg, color: estadoDe(c).fg }} title={estadoDe(c).ayuda}>
                              {estadoDe(c).texto}
                            </span>
                          </td>
                        );
                        default: return null;
                      }
                    })}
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
