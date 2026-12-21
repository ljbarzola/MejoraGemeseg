import { useMemo, useState } from 'react';
import { Search, Upload } from 'lucide-react';
import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import ClearFiltersButton from '../common/ClearFiltersButton';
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
import { aRevisable, aplicaDe, avisoFecha, diasDesdeHoy, prioridad, textoAplica } from './documentosComun';

type Foco = 'atrasados' | 'semana' | null;

/** Estado de lo que me pidieron: atrasado (pasó la fecha), rechazado (hay que volver a entregarlo) o pendiente. */
const estadoParaMi = (f: CPDocumentoBandeja) =>
  f.vencida ? { clave: 'ATRASADO', texto: 'Atrasado', bg: '#fed7d7', fg: '#c53030' }
    : f.estado === 'RECHAZADO' ? { clave: 'RECHAZADO', texto: 'Rechazado', bg: '#fed7d7', fg: '#c53030' }
      : { clave: 'PENDIENTE', texto: 'Pendiente', bg: '#edf2f7', fg: '#4a5568' };

const pidio = (f: CPDocumentoBandeja) => f.pedidoPorNombre ?? '—';
const areaPidio = (f: CPDocumentoBandeja) => (f.areaPide === 'Sin área' ? '' : f.areaPide || 'Contratación Pública');

/**
 * Pestaña «Para mí» de Documentos (maqueta v4, 2026-12-18): todo lo que le pidieron a la persona, de cualquier tipo y área.
 * Cifras que filtran (Atrasados, Vencen esta semana, Pendientes), «Aplica a» y la marca «Cada mes» de lo que se repite.
 * Se entrega con un archivo, un enlace o una nota; lo rechazado se vuelve a entregar desde aquí.
 */
export default function PorEntregarTabla({
  filas,
  loading,
  onRecargar,
}: {
  filas: CPDocumentoBandeja[];
  loading: boolean;
  onRecargar: () => void;
}) {
  const tablaRef = useResizableColumns('doc-para-mi');
  const [search, setSearch] = useState('');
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
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['ATRASADO', 'RECHAZADO', 'PENDIENTE'], getValues: (f) => ({ valor: estadoParaMi(f).clave, etiqueta: estadoParaMi(f).texto }) },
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

  return (
    <>
      {aviso && <AvisoExito texto={aviso} onCerrar={() => setAviso('')} />}
      <div className="dash-kpis doc-kpis" role="group" aria-label="Filtrar lo que te pidieron">
        {kpi('atrasados', 'Atrasados', cifras.atrasados, cifras.atrasados ? 'Pasó la fecha límite' : 'Nada atrasado', 'rojo')}
        {kpi('semana', 'Vencen esta semana', cifras.semana, 'Fecha límite en 7 días o menos', 'ambar')}
        {kpi(null, 'Pendientes', filas.length, filas.length ? 'Todo lo que te pidieron' : 'No te han pedido nada', '')}
      </div>

      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por documento, tipo, a qué aplica o quién lo pidió..."
            aria-label="Buscar en lo que te pidieron"
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.9rem' }}
          />
        </div>
        <div className="filter-bar-actions">
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
          <ExportTableButton titulo="Documentos para mí" columns={COLS} defaultKeys={COLS.map((c) => c.key)} rows={ordenadas} getValue={textoExportar} />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando tus documentos...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">
            No tienes documentos por entregar. Cuando alguien te pida uno, aparecerá aquí con su fecha límite.
            Para pedirle uno a otra persona, pulsa <strong>«Pedir documento»</strong>.
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table doc-tabla" ref={tablaRef}>
              <thead>
                <tr>
                  <th {...thProps('nombre')} style={{ width: '280px' }}>Documento <ColumnFilter cf={cf} col="nombre" orden={ordenDe('nombre')} /></th>
                  <th {...thProps('aplica')} style={{ width: '196px' }}>Aplica a <ColumnFilter cf={cf} col="cual" tambien="aplica" etiqueta="Aplica a" orden={ordenDe('aplica')} /></th>
                  <th {...thProps('pidio')} style={{ width: '160px' }}>Lo pidió <ColumnFilter cf={cf} col="pidio" orden={ordenDe('pidio')} /></th>
                  <th {...thProps('fechaLimite')} style={{ width: '150px' }}>Fecha límite <ColumnFilter cf={cf} col="fechaLimite" orden={ordenDe('fechaLimite')} /></th>
                  <th {...thProps('prioridad')} style={{ width: '140px' }}>Estado <ColumnFilter cf={cf} col="estado" orden={ordenDe('prioridad')} /></th>
                  <th className="col-acciones doc-col-acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {ordenadas.length === 0 && (
                  <FilaSinResultados columnas={6} mensaje="No hay documentos que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                )}
                {ordenadas.map((f) => {
                  const est = estadoParaMi(f);
                  const aviso = avisoFecha(f.fechaLimite, true);
                  const sub = f.renovacion && !f.primeraVez ? 'Renovación' : f.tipoNombre ?? (f.tipoPedido === 'ENTIDAD' ? tituloMes(f.anio, f.mes, f.periodoCiclo) : null);
                  return (
                    <tr key={f.id}>
                      <td className="doc-nombre">
                        <button type="button" className="doc-nombre-boton" onClick={() => setEntregando(f)} title={f.descripcion ?? 'Ver el pedido y entregarlo'}>{f.nombre}</button>
                        <div className="doc-subnombre">{sub && <span>{sub}</span>}<MarcaRepite cadaMeses={f.repiteCadaMeses} /></div>
                      </td>
                      <td><AplicaCelda f={f} /></td>
                      <td>
                        <span className="truncate" title={pidio(f)}>{pidio(f)}</span>
                        {areaPidio(f) && <span className="doc-sub truncate">{areaPidio(f)}</span>}
                      </td>
                      <td>
                        {formatoFecha(f.fechaLimite)}
                        {aviso && <span className={`doc-sub doc-tono-${aviso.tono}`}>{aviso.texto}</span>}
                      </td>
                      <td>
                        <span className="status-badge" style={{ background: est.bg, color: est.fg }}>{est.texto}</span>
                        {f.estado === 'RECHAZADO' && f.motivoRechazo && <span className="doc-sub doc-partir" style={{ color: '#c53030' }}>{f.motivoRechazo}</span>}
                      </td>
                      <td className="col-acciones doc-col-acciones">
                        <div className="doc-acciones">
                          <button type="button" className="auth-btn btn-compacto doc-accion" onClick={() => setEntregando(f)} title={f.estado === 'RECHAZADO' ? 'Entregar de nuevo' : undefined}>
                            <Upload size={14} /> Entregar
                          </button>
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
          onEntregada={() => { setAviso(`Entregaste «${entregando.nombre}». Quien lo pidió ya puede revisarlo.`); setEntregando(null); onRecargar(); }}
        />
      )}
    </>
  );
}
