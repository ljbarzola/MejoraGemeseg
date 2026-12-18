import { useState } from 'react';
import { BellRing, Search, Send } from 'lucide-react';
import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import { aprobarDocumento, enviarSolicitud, recordarDocumento, rechazarDocumento } from '../../services/contratacion-publica.service';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import ConfirmDialog from '../common/ConfirmDialog';
import ErrorBanner from '../common/ErrorBanner';
import RevisionPanel from '../contratacion-publica/RevisionPanel';
import ParaCelda from './ParaCelda';
import './biblioteca/documentos.css';
import TipoPedidoTag from '../contratacion-publica/TipoPedidoTag';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useSortableTable } from '../../hooks/useSortableTable';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { ESTADO_COLOR, ESTADO_LABEL, formatoFecha, mensajeError } from '../../utils/entregasCp';
import { aRevisable, paraDe, pidioDe } from './documentosComun';

// Entregados (por revisar) primero, luego rechazados, atrasados y pendientes; lo aprobado al final.
// Los borradores (falta enviarlos) van arriba de todo.
const prioridadPedido = (f: CPDocumentoBandeja) =>
  (f.borrador ? -1 : f.estado === 'ENTREGADO' ? 0 : f.estado === 'RECHAZADO' ? 1 : f.vencida ? 2 : f.estado === 'PENDIENTE' ? 3 : 4) * 1e13 + Date.parse(f.fechaLimite);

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
}: {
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
  const [search, setSearch] = useState('');
  const [viendoId, setViendoId] = useState<number | null>(null);
  const [recordando, setRecordando] = useState<CPDocumentoBandeja | null>(null);
  const [enviando, setEnviando] = useState<CPDocumentoBandeja | null>(null);
  const [aviso, setAviso] = useState('');
  const [error, setError] = useState('');

  const cf = useColumnFilters<CPDocumentoBandeja>(filas, [
    { key: 'nombre', etiqueta: 'Documento', tipo: 'texto', getValue: (f) => f.nombre },
    { key: 'para', etiqueta: 'Para', tipo: 'valores', getValues: (f) => ({ valor: paraDe(f), etiqueta: paraDe(f) }) },
    { key: 'pidio', etiqueta: 'Lo pidió', tipo: 'valores', getValues: (f) => ({ valor: pidioDe(f), etiqueta: pidioDe(f) }) },
    { key: 'responsables', etiqueta: 'Responsables', tipo: 'valores', getValues: (f) => (f.responsablesNombres ?? []).map((n) => ({ valor: n, etiqueta: n })) },
    { key: 'fechaLimite', etiqueta: 'Fecha límite', tipo: 'fecha', soloDia: true, getValue: (f) => f.fechaLimite },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['BORRADOR', ...Object.keys(ESTADO_LABEL)], getValues: (f) => (f.borrador ? { valor: 'BORRADOR', etiqueta: 'Borrador · falta enviar' } : { valor: f.estado, etiqueta: ESTADO_LABEL[f.estado] }) },
  ]);

  const filtradas = cf.filas.filter((f) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return f.nombre.toLowerCase().includes(q) || paraDe(f).toLowerCase().includes(q) || (f.responsablesNombres ?? []).join(' ').toLowerCase().includes(q);
  });

  const { filas: ordenadas, thProps, ordenDe } = useSortableTable(
    filtradas,
    {
      nombre: (f) => f.nombre,
      para: (f) => paraDe(f),
      pidio: (f) => pidioDe(f),
      responsables: (f) => (f.responsablesNombres ?? []).join(', '),
      fechaLimite: (f) => f.fechaLimite,
      prioridad: prioridadPedido,
    },
    'prioridad',
  );

  const hayFiltros = !!search || cf.hayFiltros;
  const limpiarTodo = () => { setSearch(''); cf.limpiar(); };
  const porRevisar = filas.filter((f) => f.estado === 'ENTREGADO' && f.puedeRevisar).length;
  const columnas = conPidio ? 7 : 6;

  return (
    <>
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por documento, entidad o persona..."
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.9rem' }}
          />
        </div>
        <div className="filter-bar-actions">
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
        </div>
      </div>

      <ChipsFiltros cf={cf} />
      <ErrorBanner mensaje={error} />
      {aviso && <div style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: 8, padding: '8px 12px', marginBottom: 12, fontSize: '0.85rem' }}>{aviso}</div>}

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando pedidos...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">{vacio}</div>
        ) : (
          <>
            {porRevisar > 0 && (
              <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: '#2a4365' }}>
                <strong>{porRevisar} documento{porRevisar === 1 ? '' : 's'} entregado{porRevisar === 1 ? '' : 's'}</strong> {porRevisar === 1 ? 'espera' : 'esperan'} tu decisión: ábre{porRevisar === 1 ? 'lo' : 'los'} con «Revisar» para aprobar{porRevisar === 1 ? 'lo' : 'los'} o rechazar{porRevisar === 1 ? 'lo' : 'los'}.
              </p>
            )}
            <div className="tasks-table-wrapper">
              <table className="tasks-table resizable-table" ref={tablaRef} style={{ minWidth: 860 }}>
                <thead>
                  <tr>
                    <th {...thProps('nombre')} style={{ width: conPidio ? '18%' : '23%' }}>Documento <ColumnFilter cf={cf} col="nombre" orden={ordenDe('nombre')} /></th>
                    <th {...thProps('para')} style={{ width: '15%' }}>Para <ColumnFilter cf={cf} col="para" orden={ordenDe('para')} /></th>
                    {conPidio && <th {...thProps('pidio')} style={{ width: '20%' }}>Lo pidió <ColumnFilter cf={cf} col="pidio" orden={ordenDe('pidio')} /></th>}
                    <th {...thProps('responsables')} style={{ width: conPidio ? '14%' : '18%' }}>Responsables <ColumnFilter cf={cf} col="responsables" orden={ordenDe('responsables')} /></th>
                    <th {...thProps('fechaLimite')} style={{ width: '10%' }}>Fecha límite <ColumnFilter cf={cf} col="fechaLimite" orden={ordenDe('fechaLimite')} /></th>
                    <th {...thProps('prioridad')} style={{ width: '13%' }}>Estado <ColumnFilter cf={cf} col="estado" orden={ordenDe('prioridad')} /></th>
                    <th style={{ textAlign: 'right', width: '16%' }}>Acciones</th>
                  </tr>
                </thead>
                <tbody>
                  {ordenadas.length === 0 && (
                    <FilaSinResultados columnas={columnas} mensaje="No hay pedidos que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                  )}
                  {ordenadas.map((f) => (
                    <tr key={f.id}>
                      <td>
                        <span className="truncate" title={f.nombre} style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{f.nombre}</span>{f.renovacion && <span className="doc-chip" title="Al aprobarlo pasa a ser el documento vigente">Renovación</span>}{f.tipoNombre && !f.renovacion && <span className="doc-chip" style={{ background: '#edf2f7', color: '#4a5568' }} title="Tipo de documento">{f.tipoNombre}</span>}
                        {f.descripcion && <div style={{ fontSize: '0.75rem', color: '#718096' }}>{f.descripcion}</div>}
                      </td>
                      <td>
                        {onAbrirPedido && f.tipoPedido !== 'GENERAL' ? (
                          <>
                            <span className="truncate" title={paraDe(f)}>
                              <a className="enlace-tabla" href="#abrir" onClick={(e) => { e.preventDefault(); onAbrirPedido(f); }}>{paraDe(f)}</a>
                            </span>
                            <TipoPedidoTag tipo={f.tipoPedido} conEntidad />
                          </>
                        ) : <ParaCelda f={f} />}
                      </td>
                      {conPidio && <td><span title={pidioDe(f)}>{pidioDe(f)}</span></td>}
                      <td><span className="truncate" title={(f.responsablesNombres ?? []).join(', ')}>{(f.responsablesNombres ?? []).join(', ') || '—'}</span></td>
                      <td>
                        {formatoFecha(f.fechaLimite)}
                        {f.vencida && <div style={{ color: '#c53030', fontWeight: 700, fontSize: '0.72rem' }}>Vencido</div>}
                      </td>
                      <td>
                        {f.borrador ? (
                          <span className="status-badge" style={{ background: '#fefcbf', color: '#975a16' }}>Borrador · falta enviar</span>
                        ) : (
                          <span className="status-badge" style={{ background: ESTADO_COLOR[f.estado].bg, color: ESTADO_COLOR[f.estado].fg }}>{ESTADO_LABEL[f.estado]}</span>
                        )}
                        {f.estado === 'RECHAZADO' && f.motivoRechazo && <div style={{ fontSize: '0.72rem', color: '#c53030', marginTop: 2 }}>{f.motivoRechazo}</div>}
                        {f.estado !== 'PENDIENTE' && f.entregadoPorNombre && <div style={{ fontSize: '0.72rem', color: '#718096', marginTop: 2 }}>Entregó {f.entregadoPorNombre}</div>}
                      </td>
                      <td>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'stretch' }}>
                          {(f.url || f.origen === 'NOTA') && (
                            <button className={f.estado === 'ENTREGADO' && f.puedeRevisar ? 'auth-btn' : 'btn-secondary'} style={{ padding: '6px 10px', fontSize: '0.8rem', whiteSpace: 'nowrap', justifyContent: 'center' }} onClick={() => setViendoId(f.id)}>
                              <Search size={13} /> {f.estado === 'ENTREGADO' && f.puedeRevisar ? 'Revisar' : 'Ver detalle'}
                            </button>
                          )}
                          {f.borrador && (
                            <button className="auth-btn" style={{ padding: '6px 10px', fontSize: '0.8rem', whiteSpace: 'nowrap', justifyContent: 'center' }} onClick={() => setEnviando(f)} title="Envía el pedido para que le llegue a quien debe entregarlo">
                              <Send size={13} /> Enviar
                            </button>
                          )}
                          {f.puedeRevisar && (f.estado === 'PENDIENTE' || f.estado === 'RECHAZADO') && (
                            <button className="btn-secondary" style={{ padding: '6px 10px', fontSize: '0.8rem', whiteSpace: 'nowrap', justifyContent: 'center' }} onClick={() => setRecordando(f)}>
                              <BellRing size={13} /> Recordar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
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
          message={`Se enviará todo el pedido de ${paraDe(enviando)} (${filas.filter((x) => x.solicitudId === enviando.solicitudId).length} documento(s)) y se avisará, dentro del sistema y por correo, a quien debe entregarlo. ¿Enviar?`}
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

      {recordando && (
        <ConfirmDialog
          title="Recordar al responsable"
          message={`Se enviará un recordatorio de "${recordando.nombre}", dentro del sistema y por correo, a: ${(recordando.responsablesNombres ?? []).join(', ')}. ¿Enviar?`}
          confirmLabel="Enviar recordatorio"
          onCancel={() => setRecordando(null)}
          onConfirm={async () => {
            const doc = recordando;
            setRecordando(null);
            setError('');
            try {
              await recordarDocumento(doc.id);
              setAviso(`Recordatorio enviado a ${(doc.responsablesNombres ?? []).join(', ')}.`);
            } catch (err) {
              setError(mensajeError(err, 'No se pudo enviar el recordatorio. Intenta de nuevo.'));
            }
          }}
        />
      )}
    </>
  );
}
