import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { BellRing, RepeatOff, Search, Send, Trash2 } from 'lucide-react';
import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import { aprobarDocumento, dejarDeRepetirPedido, eliminarPedido, enviarSolicitud, getRevisionesIA, recordarDocumento, rechazarDocumento } from '../../services/contratacion-publica.service';
import { REVISION_IA_COLOR, REVISION_IA_ETIQUETA } from '../contratacion-publica/RevisionIA';
import type { CPEstadoRevisionIA } from '../../types/contratacion-publica';
import ClearFiltersButton from '../common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../common/FiltrarOrdenarMovil';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import ConfirmDialog from '../common/ConfirmDialog';
import ErrorBanner from '../common/ErrorBanner';
import RowActionsMenu, { type RowAction } from '../common/RowActionsMenu';
import RevisionPanel from '../contratacion-publica/RevisionPanel';
import ExportTableButton from '../common/ExportTableButton';
import { AplicaCelda, MarcaRepite } from './AplicaCelda';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { getUser } from '../../services/auth.service';
import './biblioteca/documentos.css';
import { useSortableTable } from '../../hooks/useSortableTable';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { formatoFecha, mensajeError, tituloMes } from '../../utils/entregasCp';
import { aRevisable, aplicaDe, avisoFecha, cuandoCorto, diasPedido, paraDe, pidioDe, textoAplica } from './documentosComun';

type Foco = 'revisar' | 'esperando' | 'atrasados' | null;
const abierto = (f: CPDocumentoBandeja) => !f.borrador && (f.estado === 'PENDIENTE' || f.estado === 'RECHAZADO');
const porRevisarDe = (f: CPDocumentoBandeja) => f.estado === 'ENTREGADO' && !f.borrador;

/** Estado de lo que pedí: por revisar (ya llegó), esperando, atrasado, rechazado, aprobado o borrador sin enviar. */
const estadoPedido = (f: CPDocumentoBandeja) =>
  f.borrador ? { clave: 'BORRADOR', texto: 'No enviado', bg: '#feebc8', fg: '#975a16' }
    : f.estado === 'ENTREGADO' ? { clave: 'ENTREGADO', texto: 'Por revisar', bg: '#bee3f8', fg: '#2a4365' }
      : f.estado === 'APROBADO' ? { clave: 'APROBADO', texto: 'Aprobado', bg: '#c6f6d5', fg: '#276749' }
        : f.vencida ? { clave: 'ATRASADO', texto: 'Atrasado', bg: '#fed7d7', fg: '#c53030' }
          : f.estado === 'RECHAZADO' ? { clave: 'RECHAZADO', texto: 'Rechazado', bg: '#fed7d7', fg: '#c53030' }
            : { clave: 'PENDIENTE', texto: 'Esperando', bg: '#edf2f7', fg: '#4a5568' };

/** Debajo de «Lo debe»: cuándo entregó o desde cuándo se espera (y el último recordatorio a mano). */
const seguimiento = (f: CPDocumentoBandeja): string => {
  if (f.estado === 'ENTREGADO' || f.estado === 'APROBADO') return f.entregadoAt ? `Lo entregó ${cuandoCorto(f.entregadoAt)}` : '';
  const dias = diasPedido(f.pedidoAt);
  const desde = dias === null ? '' : dias <= 0 ? 'Pedido hoy' : dias === 1 ? 'Pedido ayer' : `Pedido hace ${dias} días`;
  const recordado = f.recordadoAt ? `recordado ${cuandoCorto(f.recordadoAt).replace(/^(\d)/, 'el $1')}` : '';
  return [desde, recordado].filter(Boolean).join(', ');
};
const debe = (f: CPDocumentoBandeja) => (f.responsablesNombres ?? []).join(', ') || '—';

// Orden por defecto (2026-12-18, Leidy): entregados por aprobar → borradores por enviar → pendientes atrasados → pendientes
// → aprobados. Lo rechazado vuelve a estar pendiente. Dentro de cada grupo, la fecha límite más cercana primero.
const prioridadPedido = (f: CPDocumentoBandeja) => {
  const abierto = f.estado === 'PENDIENTE' || f.estado === 'RECHAZADO';
  const grupo = f.estado === 'ENTREGADO' && !f.borrador ? 0 : f.borrador ? 1 : abierto && f.vencida ? 2 : abierto ? 3 : 4;
  return grupo * 1e13 + Date.parse(f.fechaLimite);
};

/**
 * Acciones de una fila de pedidos (regla de la app: el siguiente paso visible y lo demás en «⋯»).
 * Revisar lo entregado > enviar un borrador > recordar a quien lo debe > ver lo entregado.
 */
function AccionesPedido({ f, onVer, onEnviar, onRecordar, onEliminar, onNoRepetir }: { f: CPDocumentoBandeja; onVer: () => void; onEnviar: () => void; onRecordar: () => void; onEliminar: () => void; onNoRepetir: () => void }) {
  const tieneDetalle = !!f.url || f.origen === 'NOTA';
  const porRevisar = tieneDetalle && f.estado === 'ENTREGADO' && f.puedeRevisar;
  const recordable = f.puedeRevisar && !f.borrador && (f.estado === 'PENDIENTE' || f.estado === 'RECHAZADO');
  const todas: (RowAction & { clave: string })[] = [];
  if (porRevisar) todas.push({ clave: 'revisar', label: 'Revisar', icon: <Search size={14} />, onClick: onVer });
  if (f.borrador) todas.push({ clave: 'enviar', label: 'Enviar ahora', icon: <Send size={14} />, onClick: onEnviar, hint: 'Le llega a quien debe entregarlo' });
  if (recordable) todas.push({ clave: 'recordar', label: 'Recordar', icon: <BellRing size={14} />, onClick: onRecordar });
  if (tieneDetalle && !porRevisar) todas.push({ clave: 'ver', label: 'Ver detalle', icon: <Search size={14} />, onClick: onVer });
  const [principal, ...resto] = todas;
  // «Eliminar» y «Dejar de repetir» siempre van en «⋯»: nunca son el botón visible.
  if (f.puedeEliminar && f.repiteCadaMeses) resto.push({ clave: 'norepetir', label: 'Dejar de repetir', icon: <RepeatOff size={14} />, onClick: onNoRepetir, hint: 'No se vuelve a pedir solo' });
  if (f.puedeEliminar) resto.push({ clave: 'eliminar', label: 'Eliminar', icon: <Trash2 size={14} />, onClick: onEliminar, danger: true, separadorAntes: resto.length > 0 });
  if (!principal && resto.length === 0) return null;
  return (
    <div className="doc-acciones">
      {principal ? (
        <button type="button" className={principal.clave === 'revisar' || principal.clave === 'enviar' ? 'auth-btn btn-compacto doc-accion' : 'btn-secondary btn-compacto doc-accion'} onClick={principal.onClick} title={principal.hint}>
          {principal.icon} {principal.label}
        </button>
      ) : <span className="doc-accion-hueco" aria-hidden="true" />}
      {resto.length > 0 ? <RowActionsMenu actions={resto} /> : <span className="doc-accion-hueco" aria-hidden="true" />}
    </div>
  );
}

/**
 * Lista de pedidos: «Pedidos por mí» (lo que pedí yo, de cualquier área) y la vista de Contratación Pública (todo lo
 * pedido desde CP). Se ve el estado de cada uno, se aprueba o rechaza lo entregado (con motivo) y se recuerda a quien
 * lo debe. Los pedidos de una entidad o de un proceso se abren desde la columna «Para» (`onAbrirPedido`).
 */
export default function PedidosTabla({
  filas,
  loading,
  onRecargar,
  conPidio,
  conIA,
  vacio,
  onAbrirPedido,
  claveTabla,
  sinAvisoRevisar,
  sinCifras,
  filtroTipo,
  chip,
}: {
  /** Filtro que trae un enlace (p. ej. «Atrasados» del Dashboard): se ve como chip y se puede quitar. */
  chip?: { etiqueta: string; texto: string; onQuitar: () => void };
  /** «Tipo: públicos / privados», junto al buscador. */
  filtroTipo?: ReactNode;
  /** Sin la franja de cifras (la ficha de la entidad tiene la suya). */
  sinCifras?: boolean;
  /** No repetir la línea «N documentos esperan tu decisión» (Documentos ya la muestra en sus cifras). */
  sinAvisoRevisar?: boolean;
  filas: CPDocumentoBandeja[];
  loading: boolean;
  onRecargar: () => void;
  /** Mostrar la columna «Lo pidió» (la vista de CP junta a varias personas). */
  conPidio: boolean;
  /** Mostrar el agente revisor en el panel (solo personal de Contratación Pública). */
  conIA: boolean;
  vacio: string;
  onAbrirPedido?: (f: CPDocumentoBandeja) => void;
  claveTabla: string;
}) {
  const tablaRef = useResizableColumns(claveTabla);
  const [search, setSearch] = useEstadoRecordado('search', '');
  const [viendoId, setViendoId] = useState<number | null>(null);
  const [recordando, setRecordando] = useState<CPDocumentoBandeja | null>(null);
  const [enviando, setEnviando] = useState<CPDocumentoBandeja | null>(null);
  const [eliminando, setEliminando] = useState<CPDocumentoBandeja | null>(null);
  const [detener, setDetener] = useState(true);
  const [aviso, setAviso] = useState('');
  const [error, setError] = useState('');
  const [foco, setFoco] = useState<Foco>(null);
  // «Pidió X» solo cuando lo pidió otra persona (lo mío no necesita decirlo).
  const miNombre = getUser()?.fullName;
  // Lo que dijo el agente revisor de lo entregado (antes solo en «Por aprobar» de CP, que se unió aquí el 2026-12-18).
  const [notasIA, setNotasIA] = useState<Record<number, CPEstadoRevisionIA>>({});
  const idsEntregados = filas.filter((f) => f.estado === 'ENTREGADO').map((f) => f.id).join(',');
  useEffect(() => {
    if (!conIA || !idsEntregados) return;
    let vivo = true;
    getRevisionesIA(idsEntregados.split(',').map(Number))
      .then((n) => { if (vivo) setNotasIA(Object.fromEntries(n.map((x) => [x.entregaId, x.estado as CPEstadoRevisionIA]))); })
      .catch((err) => console.error(err));
    return () => { vivo = false; };
  }, [conIA, idsEntregados]);
  const cifras = useMemo(() => ({
    revisar: filas.filter(porRevisarDe).length,
    esperando: filas.filter((f) => abierto(f) && !f.vencida).length,
    atrasados: filas.filter((f) => abierto(f) && f.vencida).length,
  }), [filas]);

  const cf = useColumnFilters<CPDocumentoBandeja>(filas, [
    { key: 'nombre', etiqueta: 'Documento', tipo: 'texto', getValue: (f) => f.nombre },
    { key: 'aplica', etiqueta: 'Aplica a', tipo: 'valores', getValues: (f) => ({ valor: aplicaDe(f).clase, etiqueta: aplicaDe(f).clase }) },
    { key: 'cual', etiqueta: 'Cuál', tipo: 'valores', vacio: 'General', getValues: (f) => aplicaDe(f).cual || null },
    { key: 'pidio', etiqueta: 'Lo pidió', tipo: 'valores', getValues: (f) => ({ valor: pidioDe(f), etiqueta: pidioDe(f) }) },
    { key: 'responsables', etiqueta: 'Responsables', tipo: 'valores', getValues: (f) => (f.responsablesNombres ?? []).map((n) => ({ valor: n, etiqueta: n })) },
    { key: 'fechaLimite', etiqueta: 'Fecha límite', tipo: 'fecha', soloDia: true, getValue: (f) => f.fechaLimite },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['ENTREGADO', 'BORRADOR', 'ATRASADO', 'RECHAZADO', 'PENDIENTE', 'APROBADO'], getValues: (f) => ({ valor: estadoPedido(f).clave, etiqueta: estadoPedido(f).texto }) },
  ]);

  const filtradas = cf.filas.filter((f) => {
    if (foco === 'revisar' && !porRevisarDe(f)) return false;
    if (foco === 'esperando' && !(abierto(f) && !f.vencida)) return false;
    if (foco === 'atrasados' && !(abierto(f) && f.vencida)) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${f.nombre} ${f.tipoNombre ?? ''} ${textoAplica(f)} ${debe(f)} ${pidioDe(f)}`.toLowerCase().includes(q);
  });

  const { filas: ordenadas, thProps, ordenDe } = useSortableTable(
    filtradas,
    {
      nombre: (f) => f.nombre,
      aplica: (f) => textoAplica(f),
      pidio: (f) => pidioDe(f),
      responsables: (f) => (f.responsablesNombres ?? []).join(', '),
      fechaLimite: (f) => f.fechaLimite,
      prioridad: prioridadPedido,
    },
    'prioridad',
  );

  const hayFiltros = !!search || cf.hayFiltros || foco !== null || !!chip;
  const limpiarTodo = () => { setSearch(''); setFoco(null); cf.limpiar(); chip?.onQuitar(); };
  const porRevisar = filas.filter((f) => f.estado === 'ENTREGADO' && f.puedeRevisar).length;
  // «Columnas» (ronda 6): el Documento siempre se ve; las demás se eligen y se guardan en la cuenta.
  const OPCIONALES = [{ key: 'aplica', label: 'Aplica a' }, { key: 'debe', label: 'Lo debe' }, { key: 'fechaLimite', label: 'Fecha límite' }, { key: 'estado', label: 'Estado' }];
  const columnPrefs = useColumnPreferences('documentos-pedidos-v1', OPCIONALES.map((c) => c.key));
  const columnasVisibles = columnPrefs.visible.filter((k) => OPCIONALES.some((c) => c.key === k));
  const ver = (k: string) => columnasVisibles.includes(k);
  const columnas = columnasVisibles.length + 2;
  const kpi = (clave: Foco, titulo: string, valor: number, detalle: string, tono: '' | 'rojo' | 'azul') => {
    const activo = foco === clave;
    return (
      <button type="button" className={`dash-kpi${valor > 0 && tono ? ` doc-kpi--${tono}` : ''}${activo ? ' doc-kpi--activo' : ''}`} aria-pressed={activo} onClick={() => setFoco(activo ? null : clave)}>
        <span className="dash-kpi-t">{titulo}</span>
        <span className="dash-kpi-v">{valor}</span>
        <span className="dash-kpi-d">{detalle}</span>
      </button>
    );
  };
  const COLS = [{ key: 'nombre', label: 'Documento' }, { key: 'aplica', label: 'Aplica a' }, { key: 'debe', label: 'Lo debe' }, { key: 'pidio', label: 'Lo pidió' }, { key: 'fechaLimite', label: 'Fecha límite' }, { key: 'estado', label: 'Estado' }];
  const textoExportar = (f: CPDocumentoBandeja, k: string): string =>
    k === 'nombre' ? f.nombre : k === 'aplica' ? textoAplica(f) : k === 'debe' ? debe(f) : k === 'pidio' ? pidioDe(f) : k === 'fechaLimite' ? f.fechaLimite : k === 'estado' ? estadoPedido(f).texto : '';

  return (
    <>
      {!sinCifras && (
        <div className="dash-kpis doc-kpis" role="group" aria-label="Filtrar lo que pediste">
          {kpi('revisar', 'Por revisar', cifras.revisar, cifras.revisar ? 'Ya llegó: apruébalo o devuélvelo' : 'Nada espera tu revisión', 'azul')}
          {kpi('esperando', 'Esperando entrega', cifras.esperando, 'Lo pediste y aún no llega', '')}
          {kpi('atrasados', 'Atrasados', cifras.atrasados, cifras.atrasados ? 'Pasó la fecha y no lo entregan' : 'Nada atrasado', 'rojo')}
        </div>
      )}
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por documento, a qué aplica o quién lo debe..."
            aria-label="Buscar en lo que pediste"
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.9rem' }}
          />
          {filtroTipo}
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={OPCIONALES}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Documento"
            onApply={async (keys, fijas) => {
              const guardado = await columnPrefs.set(keys, fijas);
              if (!guardado) setError('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.');
            }}
          />
          <FiltrarOrdenarMovil cf={cf} ordenDe={(k) => ordenDe(k, k === 'prioridad' ? ['Más urgente primero', 'Menos urgente primero'] : undefined)} ordenables={['nombre', 'aplica', { key: 'responsables', etiqueta: 'Lo debe' }, 'fechaLimite', { key: 'prioridad', etiqueta: 'Estado' }]} resultados={ordenadas.length} />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
          <ExportTableButton titulo="Documentos pedidos" columns={COLS} defaultKeys={COLS.map((c) => c.key)} rows={ordenadas} getValue={textoExportar} />
        </div>
      </div>

      <ChipsFiltros cf={cf} extra={chip ? [{ id: 'enlace', ...chip }] : []} />
      <ErrorBanner mensaje={error} />
      {aviso && <div style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: 8, padding: '8px 12px', marginBottom: 12, fontSize: '0.85rem' }}>{aviso}</div>}

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando pedidos...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">{vacio}</div>
        ) : (
          <>
            {porRevisar > 0 && !sinAvisoRevisar && (
              <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: '#2a4365' }}>
                <strong>{porRevisar} documento{porRevisar === 1 ? '' : 's'} entregado{porRevisar === 1 ? '' : 's'}</strong> {porRevisar === 1 ? 'espera' : 'esperan'} tu decisión: ábre{porRevisar === 1 ? 'lo' : 'los'} con «Revisar» para aprobar{porRevisar === 1 ? 'lo' : 'los'} o rechazar{porRevisar === 1 ? 'lo' : 'los'}.
              </p>
            )}
            <div className="tasks-table-wrapper">
              <table className="tasks-table resizable-table doc-tabla" ref={tablaRef} data-fijas={columnPrefs.fijas}>
                <thead>
                  <tr>
                    <th {...thProps('nombre')} style={{ width: '256px' }}>Documento <ColumnFilter cf={cf} col="nombre" orden={ordenDe('nombre')} /></th>
                    {ver('aplica') && <th {...thProps('aplica')} style={{ width: '190px' }}>Aplica a <ColumnFilter cf={cf} col="cual" tambien="aplica" etiqueta="Aplica a" orden={ordenDe('aplica')} /></th>}
                    {ver('debe') && <th {...thProps('responsables')} style={{ width: '196px' }}>Lo debe <ColumnFilter cf={cf} col="responsables" orden={ordenDe('responsables')} /></th>}
                    {ver('fechaLimite') && <th {...thProps('fechaLimite')} style={{ width: '150px' }}>Fecha límite <ColumnFilter cf={cf} col="fechaLimite" orden={ordenDe('fechaLimite')} /></th>}
                    {ver('estado') && <th {...thProps('prioridad')} style={{ width: '152px' }}>Estado <ColumnFilter cf={cf} col="estado" orden={ordenDe('prioridad')} /></th>}
                    <th className="col-acciones doc-col-acciones"><span className="visually-hidden">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {ordenadas.length === 0 && (
                    <FilaSinResultados columnas={columnas} mensaje="No hay pedidos que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                  )}
                  {ordenadas.map((f) => {
                    const est = estadoPedido(f);
                    const aviso = avisoFecha(f.fechaLimite, abierto(f));
                    const sub = f.renovacion && !f.primeraVez ? (f.tipoNombre ? `${f.tipoNombre} · renovación` : 'Renovación') : f.tipoNombre ?? (f.tipoPedido === 'ENTIDAD' ? tituloMes(f.anio, f.mes, f.periodoCiclo) : null);
                    const abrir = f.url || f.origen === 'NOTA' ? () => setViendoId(f.id) : onAbrirPedido && f.tipoPedido !== 'GENERAL' ? () => onAbrirPedido(f) : null;
                    return (
                      <tr key={f.id}>
                        <td className="doc-nombre" data-label="Documento">
                          {/* El nombre abre el detalle: lo entregado o, si aún no hay entrega, el pedido de la entidad. */}
                          {abrir ? (
                            <button type="button" className="doc-nombre-boton" onClick={abrir} title={f.descripcion ?? 'Ver el detalle'}>{f.nombre}</button>
                          ) : (
                            <span className="doc-nombre-texto" title={f.descripcion ?? undefined}>{f.nombre}</span>
                          )}
                          <div className="doc-subnombre">{sub && <span>{sub}</span>}<MarcaRepite cadaMeses={f.repiteCadaMeses} />{conPidio && f.pedidoPorNombre && f.pedidoPorNombre !== miNombre && <span>Pidió {f.pedidoPorNombre}</span>}</div>
                        </td>
                        {ver('aplica') && <td data-label="Aplica a"><AplicaCelda f={f} /></td>}
                        {ver('debe') && <td data-label="Lo debe">
                          <span className="doc-partir">{debe(f)}</span>
                          {seguimiento(f) && <span className="doc-sub truncate" title={seguimiento(f)}>{seguimiento(f)}</span>}
                        </td>}
                        {ver('fechaLimite') && <td data-label="Fecha límite">
                          {formatoFecha(f.fechaLimite)}
                          {aviso && <span className={`doc-sub doc-tono-${aviso.tono}`}>{aviso.texto}</span>}
                        </td>}
                        {ver('estado') && <td data-label="Estado" className="doc-td-estado">
                          <span className="status-badge" style={{ background: est.bg, color: est.fg }}>{est.texto}</span>
                          {f.llegoTarde && <span className="doc-sub" style={{ color: '#c53030' }}>Llegó tarde</span>}
                          {f.estado === 'RECHAZADO' && f.motivoRechazo && <span className="doc-sub truncate" style={{ color: '#c53030' }} title={f.motivoRechazo}>{f.motivoRechazo}</span>}
                          {f.estado === 'ENTREGADO' && notasIA[f.id] && notasIA[f.id] !== 'NO_LEIDO' && (
                            <span className="doc-ia" title="Revisión automática: sugerencia del agente sobre firma, sello, vigencia y si se lee. Tú decides." style={{ background: REVISION_IA_COLOR[notasIA[f.id]].bg, color: REVISION_IA_COLOR[notasIA[f.id]].fg }}>{REVISION_IA_ETIQUETA[notasIA[f.id]]}</span>
                          )}
                        </td>}
                        <td className="col-acciones doc-col-acciones">
                          <AccionesPedido f={f} onVer={() => setViendoId(f.id)} onEnviar={() => setEnviando(f)} onRecordar={() => setRecordando(f)}
                            onEliminar={() => { setDetener(true); setEliminando(f); }}
                            onNoRepetir={async () => {
                              setError('');
                              try {
                                await dejarDeRepetirPedido(f.id);
                                setAviso(`«${f.nombre}» ya no se repite.`);
                                onRecargar();
                              } catch (err) {
                                console.error(err);
                                setError(mensajeError(err, 'No se pudo quitar la repetición. Inténtalo de nuevo.'));
                              }
                            }} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {viendoId !== null && (
        <RevisionPanel
          items={filas.filter((f) => f.url || f.origen === 'NOTA').map(aRevisable)}
          inicioId={viendoId}
          puedeRevisar={filas.find((f) => f.id === viendoId)?.puedeRevisar ?? false}
          conIA={conIA}
          onClose={() => { setViendoId(null); onRecargar(); }}
          onAprobar={async (id, datos) => { await aprobarDocumento(id, datos); }}
          onRechazar={async (id, motivo) => { await rechazarDocumento(id, motivo); }}
        />
      )}

      {enviando && (
        <ConfirmDialog
          title="Enviar el pedido"
          message={`Se enviará todo el pedido de ${paraDe(enviando)} (${((n) => n === 1 ? '1 documento' : `${n} documentos`)(filas.filter((x) => x.solicitudId === enviando.solicitudId).length)}) y se avisará en la app a quien debe entregarlo. ¿Enviar?`}
          confirmLabel="Enviar pedido"
          onCancel={() => setEnviando(null)}
          onConfirm={async () => {
            const doc = enviando;
            setEnviando(null);
            setError('');
            try {
              await enviarSolicitud(doc.solicitudId);
              setAviso('Pedido enviado. Ya se avisó a quien debe entregarlo.');
              onRecargar();
            } catch (err) {
              console.error(err);
              setError(mensajeError(err, 'No se pudo enviar el pedido. Inténtalo de nuevo.'));
            }
          }}
        />
      )}

      {eliminando && (
        <ConfirmDialog
          title="Eliminar el pedido"
          danger
          confirmLabel="Eliminar"
          message={
            <>
              <p style={{ margin: 0 }}>Se elimina el pedido «{eliminando.nombre}» de {paraDe(eliminando)}
                {eliminando.estado === 'ENTREGADO' ? ', junto con lo que ya entregaron' : eliminando.estado === 'APROBADO' ? ' y su historial. El documento guardado en «Documentos» se conserva' : ''}
                . Esto no se puede deshacer.</p>
              {eliminando.repiteCadaMeses ? (
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10 }}>
                  <input type="checkbox" className="cpm-check" checked={detener} onChange={(e) => setDetener(e.target.checked)} />
                  También dejar de repetirlo
                </label>
              ) : null}
            </>
          }
          onCancel={() => setEliminando(null)}
          onConfirm={async () => {
            const doc = eliminando;
            setEliminando(null);
            setError('');
            try {
              await eliminarPedido(doc.id, !!doc.repiteCadaMeses && detener);
              setAviso(`Pedido «${doc.nombre}» eliminado.`);
              onRecargar();
            } catch (err) {
              console.error(err);
              setError(mensajeError(err, 'No se pudo eliminar el pedido. Inténtalo de nuevo.'));
            }
          }}
        />
      )}

      {recordando && (
        <ConfirmDialog
          title="Recordar al responsable"
          message={`Le llegará un aviso en la app a ${(recordando.responsablesNombres ?? []).join(', ')} para que entregue «${recordando.nombre}». ¿Enviar el recordatorio?`}
          confirmLabel="Enviar recordatorio"
          onCancel={() => setRecordando(null)}
          onConfirm={async () => {
            const doc = recordando;
            setRecordando(null);
            setError('');
            try {
              await recordarDocumento(doc.id);
              setAviso(`Recordatorio enviado a ${(doc.responsablesNombres ?? []).join(', ')}.`);
              onRecargar();
            } catch (err) {
              console.error(err);
              setError(mensajeError(err, 'No se pudo enviar el recordatorio. Intenta de nuevo.'));
            }
          }}
        />
      )}
    </>
  );
}
