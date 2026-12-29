import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { Search, Upload } from 'lucide-react';
import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import ClearFiltersButton from '../common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../common/FiltrarOrdenarMovil';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import ExportTableButton from '../common/ExportTableButton';
import EntregarModal from '../contratacion-publica/EntregarModal';
import AvisoExito from '../../pages/operaciones/inventario/AvisoExito';
import RevisionPanel from '../contratacion-publica/RevisionPanel';
import RowActionsMenu from '../common/RowActionsMenu';
import { AplicaCelda, MarcaRepite } from './AplicaCelda';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import './biblioteca/documentos.css';
import { useSortableTable } from '../../hooks/useSortableTable';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { formatoFecha, tituloMes } from '../../utils/entregasCp';
import { getMisEntregados } from '../../services/contratacion-publica.service';
import { aRevisable, aplicaDe, avisoFecha, diasDesdeHoy, prioridad, textoAplica } from './documentosComun';

type Foco = 'atrasados' | 'semana' | null;

/** Estado de lo que me pidieron: atrasado (pasó la fecha), rechazado (hay que volver a entregarlo) o pendiente; en
 * «Entregados», por revisar o aprobado. */
const estadoParaMi = (f: CPDocumentoBandeja) =>
  f.estado === 'APROBADO' ? { clave: 'APROBADO', texto: 'Aprobado', bg: '#c6f6d5', fg: '#276749' }
  : f.estado === 'ENTREGADO' ? { clave: 'ENTREGADO', texto: 'Por revisar', bg: '#bee3f8', fg: '#2a4365' }
  : f.vencida ? { clave: 'ATRASADO', texto: 'Atrasado', bg: '#fed7d7', fg: '#c53030' }
    : f.estado === 'RECHAZADO' ? { clave: 'RECHAZADO', texto: 'Rechazado', bg: '#fed7d7', fg: '#c53030' }
      : { clave: 'PENDIENTE', texto: 'Pendiente', bg: '#edf2f7', fg: '#4a5568' };

const pidio = (f: CPDocumentoBandeja) => f.pedidoPorNombre ?? '—';
/** Pedido en los últimos 3 días y aún sin entregar: lleva la marca «Nuevo». */
const esNuevo = (f: CPDocumentoBandeja) => f.estado === 'PENDIENTE' && !!f.pedidoAt && Date.now() - new Date(f.pedidoAt).getTime() < 3 * 86_400_000;
const areaPidio = (f: CPDocumentoBandeja) => (f.areaPide === 'Sin área' ? '' : f.areaPide || 'Contratación Pública');

/**
 * Pestaña «Para mí» de Documentos (maqueta v4, 2026-12-18): todo lo que le pidieron a la persona, de cualquier tipo y área.
 * Cifras que filtran (Atrasados, Vencen esta semana, Pendientes), «Aplica a» y la marca «Cada mes» de lo que se repite.
 * Se entrega con un archivo, un enlace o una nota; lo rechazado se vuelve a entregar desde aquí.
 */
export default function PorEntregarTabla({
  filas: pendientes,
  loading,
  onRecargar,
  vacio,
  filtroTipo,
}: {
  /** «Tipo: públicos / privados», junto al buscador. */
  filtroTipo?: ReactNode;
  filas: CPDocumentoBandeja[];
  loading: boolean;
  onRecargar: () => void;
  /** Mensaje cuando la tabla quedó vacía por un filtro de la página (no porque no haya nada). */
  vacio?: string | null;
}) {
  const tablaRef = useResizableColumns('doc-para-mi');
  // «Entregados (esperando revisión)» (ronda 12): lo que ya entregaste, para ver si está por revisar o aprobado.
  const [vista, setVista] = useEstadoRecordado<'pendientes' | 'entregados'>('vista', 'pendientes');
  const [entregados, setEntregados] = useState<CPDocumentoBandeja[]>([]);
  const [cargandoEnt, setCargandoEnt] = useState(false);
  const cargarEntregados = useCallback(() => {
    setCargandoEnt(true);
    getMisEntregados().then(setEntregados).catch((err) => { console.error(err); setEntregados([]); }).finally(() => setCargandoEnt(false));
  }, []);
  useEffect(() => { cargarEntregados(); }, [cargarEntregados]);
  const verEntregados = vista === 'entregados';
  const filas = verEntregados ? entregados : pendientes;
  const [search, setSearch] = useEstadoRecordado('search', '');
  const [foco, setFoco] = useState<Foco>(null);
  const [entregando, setEntregando] = useState<CPDocumentoBandeja | null>(null);
  const [aviso, setAviso] = useState('');
  const [viendoId, setViendoId] = useState<number | null>(null);

  const enSemana = (f: CPDocumentoBandeja) => !f.vencida && diasDesdeHoy(f.fechaLimite) <= 7;
  const cifras = useMemo(() => ({
    atrasados: filas.filter((f) => f.vencida).length,
    semana: filas.filter(enSemana).length,
  }), [filas]);

  const cf = useColumnFilters<CPDocumentoBandeja>(filas, [
    { key: 'nombre', etiqueta: 'Documento', tipo: 'texto', getValue: (f) => f.nombre },
    { key: 'aplica', etiqueta: 'Aplica a', tipo: 'valores', getValues: (f) => ({ valor: aplicaDe(f).clase, etiqueta: aplicaDe(f).clase }) },
    { key: 'cual', etiqueta: 'Cuál', tipo: 'valores', vacio: 'General', getValues: (f) => aplicaDe(f).cual || null },
    { key: 'pidio', etiqueta: 'Lo pidió', tipo: 'valores', getValues: (f) => pidio(f) },
    { key: 'fechaLimite', etiqueta: 'Fecha límite', tipo: 'fecha', soloDia: true, getValue: (f) => f.fechaLimite },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['ATRASADO', 'RECHAZADO', 'PENDIENTE', 'ENTREGADO', 'APROBADO'], getValues: (f) => ({ valor: estadoParaMi(f).clave, etiqueta: estadoParaMi(f).texto }) },
  ]);

  const q = search.trim().toLowerCase();
  const filtradas = cf.filas.filter((f) =>
    (foco === 'atrasados' ? f.vencida : foco === 'semana' ? enSemana(f) : true)
    && (!q || `${f.nombre} ${f.tipoNombre ?? ''} ${textoAplica(f)} ${pidio(f)} ${f.descripcion ?? ''}`.toLowerCase().includes(q)));

  const { filas: ordenadas, thProps, ordenDe } = useSortableTable(
    filtradas,
    { nombre: (f) => f.nombre, aplica: (f) => textoAplica(f), pidio, fechaLimite: (f) => f.fechaLimite, prioridad },
    'prioridad',
  );

  const hayFiltros = !!search || cf.hayFiltros || foco !== null;
  const limpiarTodo = () => { setSearch(''); setFoco(null); cf.limpiar(); };
  const kpi = (clave: Foco, titulo: string, valor: number, detalle: string, tono: '' | 'rojo' | 'ambar') => {
    const activo = foco === clave;
    return (
      <button type="button" className={`dash-kpi${valor > 0 && tono ? ` doc-kpi--${tono}` : ''}${activo ? ' doc-kpi--activo' : ''}`} aria-pressed={activo} onClick={() => setFoco(activo ? null : clave)}>
        <span className="dash-kpi-t">{titulo}</span>
        <span className="dash-kpi-v">{valor}</span>
        <span className="dash-kpi-d">{detalle}</span>
      </button>
    );
  };
  const textoExportar = (f: CPDocumentoBandeja, k: string): string =>
    k === 'nombre' ? f.nombre : k === 'aplica' ? textoAplica(f) : k === 'pidio' ? pidio(f) : k === 'fechaLimite' ? f.fechaLimite : k === 'estado' ? estadoParaMi(f).texto : '';
  const COLS = [{ key: 'nombre', label: 'Documento' }, { key: 'aplica', label: 'Aplica a' }, { key: 'pidio', label: 'Lo pidió' }, { key: 'fechaLimite', label: 'Fecha límite' }, { key: 'estado', label: 'Estado' }];
  // «Columnas» (ronda 6): el Documento siempre se ve; las demás se eligen y se guardan en la cuenta.
  const COLUMNAS_OPCIONALES = COLS.filter((c) => c.key !== 'nombre');
  const columnPrefs = useColumnPreferences('documentos-por-entregar-v1', COLUMNAS_OPCIONALES.map((c) => c.key));
  const columnasVisibles = columnPrefs.visible.filter((k) => COLUMNAS_OPCIONALES.some((c) => c.key === k));
  const ver = (k: string) => columnasVisibles.includes(k);

  return (
    <>
      {aviso && <AvisoExito texto={aviso} onCerrar={() => setAviso('')} />}
      <div className="doc-seg doc-seg--vista" role="group" aria-label="Qué ver">
        <button type="button" aria-pressed={!verEntregados} onClick={() => setVista('pendientes')}>Por entregar ({pendientes.length})</button>
        <button type="button" aria-pressed={verEntregados} onClick={() => setVista('entregados')}>Entregados ({entregados.length})</button>
      </div>
      {verEntregados ? (
        <p className="doc-nota-vista">Lo que ya entregaste (tú u otra persona a quien también se lo pidieron): <b>Por revisar</b> mientras quien lo pidió lo revisa, <b>Aprobado</b> cuando lo acepta. Si te lo devuelven, vuelve a «Por entregar» con el motivo.</p>
      ) : (
      <div className="dash-kpis doc-kpis" role="group" aria-label="Filtrar lo que te pidieron">
        {kpi('atrasados', 'Atrasados', cifras.atrasados, cifras.atrasados ? 'Pasó la fecha límite' : 'Nada atrasado', 'rojo')}
        {kpi('semana', 'Vencen esta semana', cifras.semana, 'Fecha límite en 7 días o menos', 'ambar')}
        {kpi(null, 'Pendientes', filas.length, filas.length ? 'Todo lo que te pidieron' : 'No te han pedido nada', '')}
      </div>
      )}

      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por documento, tipo, a qué aplica o quién lo pidió..."
            aria-label="Buscar en lo que te pidieron"
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.9rem' }}
          />
          {filtroTipo}
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS_OPCIONALES}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Documento"
            onApply={async (keys, fijas) => {
              const guardado = await columnPrefs.set(keys, fijas);
              if (!guardado) setAviso('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.');
            }}
          />
          <FiltrarOrdenarMovil cf={cf} ordenDe={(k) => ordenDe(k, k === 'prioridad' ? ['Más urgente primero', 'Menos urgente primero'] : undefined)} ordenables={['nombre', 'aplica', 'pidio', 'fechaLimite', { key: 'prioridad', etiqueta: 'Estado' }]} resultados={ordenadas.length} />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
          <ExportTableButton titulo="Documentos para mí" columns={COLS} defaultKeys={COLS.map((c) => c.key)} rows={ordenadas} getValue={textoExportar} />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {(verEntregados ? cargandoEnt : loading) ? (
          <div className="loading-state">Cargando tus documentos...</div>
        ) : verEntregados && filas.length === 0 ? (
          <div className="empty-state">Todavía no has entregado nada. Lo que entregues aparecerá aquí mientras lo revisan.</div>
        ) : filas.length === 0 && vacio ? (
          <div className="empty-state">{vacio}</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">
            No tienes documentos por entregar. Cuando alguien te pida uno, aparecerá aquí con su fecha límite.
            Para pedirle uno a otra persona, pulsa <strong>«Pedir documento»</strong>.
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table doc-tabla" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th {...thProps('nombre')} style={{ width: '280px' }}>Documento <ColumnFilter cf={cf} col="nombre" orden={ordenDe('nombre')} /></th>
                  {ver('aplica') && <th {...thProps('aplica')} style={{ width: '196px' }}>Aplica a <ColumnFilter cf={cf} col="cual" tambien="aplica" etiqueta="Aplica a" orden={ordenDe('aplica')} /></th>}
                  {ver('pidio') && <th {...thProps('pidio')} style={{ width: '160px' }}>Lo pidió <ColumnFilter cf={cf} col="pidio" orden={ordenDe('pidio')} /></th>}
                  {ver('fechaLimite') && <th {...thProps('fechaLimite')} style={{ width: '150px' }}>Fecha límite <ColumnFilter cf={cf} col="fechaLimite" orden={ordenDe('fechaLimite')} /></th>}
                  {ver('estado') && <th {...thProps('prioridad')} style={{ width: '140px' }}>Estado <ColumnFilter cf={cf} col="estado" orden={ordenDe('prioridad')} /></th>}
                  <th className="col-acciones doc-col-acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {ordenadas.length === 0 && (
                  <FilaSinResultados columnas={columnasVisibles.length + 2} mensaje="No hay documentos que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                )}
                {ordenadas.map((f) => {
                  const est = estadoParaMi(f);
                  const aviso = avisoFecha(f.fechaLimite, true);
                  const sub = f.renovacion && !f.primeraVez ? 'Renovación' : f.tipoNombre ?? (f.tipoPedido === 'ENTIDAD' ? tituloMes(f.anio, f.mes, f.periodoCiclo) : null);
                  return (
                    <tr key={f.id}>
                      <td className="doc-nombre" data-label="Documento">
                        <button type="button" className="doc-nombre-boton" onClick={() => (verEntregados ? setViendoId(f.id) : setEntregando(f))} title={f.descripcion ?? (verEntregados ? 'Ver lo entregado' : 'Ver el pedido y entregarlo')}>{f.nombre}</button>
                        {esNuevo(f) && <span className="doc-nuevo-marca">Nuevo</span>}
                        <div className="doc-subnombre">{sub && <span>{sub}</span>}<MarcaRepite cadaMeses={f.repiteCadaMeses} /></div>
                      </td>
                      {ver('aplica') && <td data-label="Aplica a"><AplicaCelda f={f} /></td>}
                      {ver('pidio') && <td data-label="Lo pidió">
                        <span className="truncate" title={pidio(f)}>{pidio(f)}</span>
                        {areaPidio(f) && <span className="doc-sub truncate">{areaPidio(f)}</span>}
                      </td>}
                      {ver('fechaLimite') && <td data-label="Fecha límite">
                        {formatoFecha(f.fechaLimite)}
                        {!verEntregados && aviso && <span className={`doc-sub doc-tono-${aviso.tono}`}>{aviso.texto}</span>}
                      </td>}
                      {ver('estado') && <td data-label="Estado" className="doc-td-estado">
                        <span className="status-badge" style={{ background: est.bg, color: est.fg }}>{est.texto}</span>
                        {verEntregados && f.entregadoPorNombre && <span className="doc-sub doc-partir">Lo entregó {f.entregadoPorNombre}{f.revisadoPorNombre && f.estado === 'APROBADO' ? ` · aprobó ${f.revisadoPorNombre}` : ''}</span>}
                        {f.estado === 'RECHAZADO' && f.motivoRechazo && <span className="doc-sub doc-partir" style={{ color: '#c53030' }}>{f.motivoRechazo}</span>}
                      </td>}
                      <td className="col-acciones doc-col-acciones">
                        <div className="doc-acciones">
                          {verEntregados ? (
                            <button type="button" className="btn-secondary btn-compacto doc-accion" onClick={() => setViendoId(f.id)}>
                              <Search size={14} /> Ver
                            </button>
                          ) : (
                          <button type="button" className="auth-btn btn-compacto doc-accion" onClick={() => setEntregando(f)} title={f.estado === 'RECHAZADO' ? 'Entregar de nuevo' : undefined}>
                            <Upload size={14} /> Entregar
                          </button>
                          )}
                          <span className="doc-accion-hueco" aria-hidden="true" />
                          {f.url || f.origen === 'NOTA'
                            ? <RowActionsMenu actions={[{ label: 'Ver lo entregado', icon: <Search size={14} />, onClick: () => setViendoId(f.id) }]} />
                            : <span className="doc-accion-hueco" aria-hidden="true" />}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {viendoId !== null && (
        <RevisionPanel
          items={filas.filter((f) => f.url || f.origen === 'NOTA').map(aRevisable)}
          inicioId={viendoId}
          puedeRevisar={false}
          conIA={false}
          onClose={() => setViendoId(null)}
          onAprobar={async () => undefined}
          onRechazar={async () => undefined}
        />
      )}

      {entregando && (
        <EntregarModal
          entrega={entregando}
          onCancel={() => setEntregando(null)}
          onEntregada={() => { setAviso(`Entregaste «${entregando.nombre}». Quien lo pidió ya puede revisarlo; lo sigues en «Entregados».`); setEntregando(null); onRecargar(); cargarEntregados(); }}
        />
      )}
    </>
  );
}
