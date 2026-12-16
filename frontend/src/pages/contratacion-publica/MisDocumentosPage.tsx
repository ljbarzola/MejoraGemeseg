import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Plus, Search, Upload, X } from 'lucide-react';
import { usePerm } from '../../contexts/PermissionsContext';
import { getMisDocumentos, getSolicitudesSinRegistrar } from '../../services/contratacion-publica.service';
import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import EntregarModal from '../../components/contratacion-publica/EntregarModal';
import NuevoDocumentoModal, { type DocumentoCreado } from '../../components/contratacion-publica/NuevoDocumentoModal';
import RevisionPanel, { type DocumentoRevisable } from '../../components/contratacion-publica/RevisionPanel';
import CPPageHeader from '../../components/contratacion-publica/CPPageHeader';
import SinRegistrarTag from '../../components/contratacion-publica/SinRegistrarTag';
import SolicitudSinRegistrarModal from '../../components/contratacion-publica/SolicitudSinRegistrarModal';
import PedidosSinRegistrarModal from '../../components/contratacion-publica/PedidosSinRegistrarModal';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useSortableTable } from '../../hooks/useSortableTable';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { ESTADO_COLOR, ESTADO_LABEL, formatoFecha, mensajeError, tituloMes } from '../../utils/entregasCp';

const aRevisable = (f: CPDocumentoBandeja): DocumentoRevisable => ({
  id: f.id,
  nombre: f.nombre,
  descripcion: f.descripcion,
  entidadNombre: f.entidadNombre,
  periodo: tituloMes(f.anio, f.mes, f.periodoCiclo),
  estado: f.estado,
  fechaLimite: f.fechaLimite,
  vencida: f.vencida,
  origen: f.origen ?? null,
  url: f.url ?? null,
  motivoRechazo: f.motivoRechazo,
  entregadoPorNombre: f.entregadoPorNombre ?? null,
  entregadoAt: f.entregadoAt ?? null,
  revisadoPorNombre: f.revisadoPorNombre ?? null,
  revisadoAt: f.revisadoAt ?? null,
});

// Rechazados primero, luego vencidos, luego el resto por fecha límite.
const prioridad = (f: CPDocumentoBandeja) =>
  (f.estado === 'RECHAZADO' ? 0 : f.vencida ? 1 : 2) * 1e13 + Date.parse(f.fechaLimite);

/**
 * "Por entregar" (ruta /mis-documentos): todo lo que le asignaron a quien entrega, de cualquier
 * entidad, en un solo lugar. Evita tener que adivinar en qué entidad y mes está
 * cada cosa que falta.
 */
export default function MisDocumentosPage() {
  const navigate = useNavigate();
  const { canWrite } = usePerm();
  // Pedir un documento nuevo es de quien trabaja en Contratación Pública (permiso de escribir).
  const puedePedir = canWrite('CONTRATACION_PUBLICA');
  const tablaRef = useResizableColumns('cp-mis-documentos');

  const [filas, setFilas] = useState<CPDocumentoBandeja[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [entregando, setEntregando] = useState<CPDocumentoBandeja | null>(null);
  const [viendoId, setViendoId] = useState<number | null>(null);
  const [nuevoAbierto, setNuevoAbierto] = useState(false);
  const [creado, setCreado] = useState<DocumentoCreado | null>(null);
  // Pedidos a nombre de entidades sin registrar: se abren aquí (no hay ficha de entidad), también desde el enlace de un aviso.
  const [searchParams, setSearchParams] = useSearchParams();
  const solicitudAbierta = Number(searchParams.get('solicitud')) || null;
  const abrirPedido = (id: number | null) => setSearchParams(id ? { solicitud: String(id) } : {}, { replace: !id });
  const [listaPedidos, setListaPedidos] = useState(false);
  const [hayPedidosLibres, setHayPedidosLibres] = useState(false);
  const cargarPedidosLibres = () => {
    if (puedePedir) getSolicitudesSinRegistrar().then((r) => setHayPedidosLibres(r.length > 0)).catch(() => setHayPedidosLibres(false));
  };
  useEffect(() => { cargarPedidosLibres(); }, [puedePedir]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = (silencioso = false) => {
    if (!silencioso) setLoading(true);
    setError('');
    getMisDocumentos()
      .then(setFilas)
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar tus documentos.')))
      .finally(() => setLoading(false));
  };
  useEffect(() => load(), []);

  // Filtros en la cabecera de cada columna.
  const cf = useColumnFilters<CPDocumentoBandeja>(filas, [
    { key: 'nombre', etiqueta: 'Documento', tipo: 'texto', getValue: (f) => f.nombre },
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'valores', getValues: (f) => ({ valor: f.entidadId === null ? `sin-registrar:${f.entidadNombre}` : String(f.entidadId), etiqueta: f.entidadNombre }) },
    { key: 'mes', etiqueta: 'Mes', tipo: 'fecha', soloDia: true, getValue: (f) => `${f.anio}-${String(f.mes).padStart(2, '0')}-01` },
    { key: 'fechaLimite', etiqueta: 'Fecha límite', tipo: 'fecha', soloDia: true, getValue: (f) => f.fechaLimite },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: Object.keys(ESTADO_LABEL), getValues: (f) => ({ valor: f.estado, etiqueta: ESTADO_LABEL[f.estado] }) },
  ]);

  const filtradas = cf.filas.filter((f) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return f.nombre.toLowerCase().includes(q) || f.entidadNombre.toLowerCase().includes(q);
  });

  const { filas: ordenadas, thProps, ordenDe } = useSortableTable(
    filtradas,
    {
      nombre: (f) => f.nombre,
      entidad: (f) => f.entidadNombre,
      mes: (f) => f.anio * 100 + f.mes,
      fechaLimite: (f) => f.fechaLimite,
      prioridad,
    },
    'prioridad',
  );

  const hayFiltros = !!search || cf.hayFiltros;
  const limpiarTodo = () => { setSearch(''); cf.limpiar(); };

  const rechazados = filas.filter((f) => f.estado === 'RECHAZADO').length;
  const vencidos = filas.filter((f) => f.vencida).length;

  return (
    <div className="page-container">
      <CPPageHeader
        pantalla="por-entregar"
        title="Por entregar"
        description={
          <>
            Aquí están los documentos que te pidieron, de cualquier entidad, con su fecha límite: entrégalos con un archivo o un enlace.{puedePedir && <> Si necesitas pedir uno nuevo a otra área, usa <strong>«Nuevo documento»</strong>.</>}
            {!loading && filas.length > 0 && (
              <>
                {' '}<strong>{filas.length} por entregar</strong>
                {rechazados > 0 && <> · <strong style={{ color: '#c53030' }}>{rechazados} rechazado(s)</strong></>}
                {vencidos > 0 && <> · <strong style={{ color: '#c53030' }}>{vencidos} vencido(s)</strong></>}
              </>
            )}
          </>
        }
        actions={
          puedePedir && (
            <button className="auth-btn" onClick={() => setNuevoAbierto(true)}>
              <Plus size={16} /> Nuevo documento
            </button>
          )
        }
      />

      {creado && (
        <div style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <CheckCircle2 size={16} />
          <span style={{ flex: '1 1 260px' }}>
            Documento agregado a la solicitud de <strong>{creado.periodo}</strong> de <strong>{creado.entidadNombre}</strong>.
            {creado.enviada ? ' Los responsables ya recibieron el aviso.' : ' Sigue en borrador: los responsables lo verán cuando envíes la solicitud desde la entidad.'}
          </span>
          <button className="btn-secondary" style={{ padding: '4px 12px', fontSize: '0.8rem' }} onClick={() => (creado.entidadId === null ? abrirPedido(creado.solicitudId) : navigate(`/contratacion-publica/entidades/${creado.entidadId}?solicitud=${creado.solicitudId}`))}>
            Abrir la solicitud
          </button>
          <button type="button" className="btn-icon-toolbar" title="Cerrar aviso" aria-label="Cerrar aviso" onClick={() => setCreado(null)}><X size={14} /></button>
        </div>
      )}

      {error && (
        <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{error}</div>
      )}

      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por documento o entidad..."
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.9rem' }}
          />
        </div>
        <div className="filter-bar-actions">
          {puedePedir && hayPedidosLibres && (
            <button type="button" className="btn-secondary" onClick={() => setListaPedidos(true)} title="Pedidos hechos a nombre de una entidad que no está registrada">
              Entidades sin registrar
            </button>
          )}
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando tus documentos...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state">
            No tienes documentos pendientes por entregar. Cuando otra área o Contratación Pública te pida uno, aparecerá aquí con su fecha límite.
            {puedePedir && <> Para pedir uno tú, pulsa <strong>«Nuevo documento»</strong>.</>}
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaRef}>
              <thead>
                <tr>
                  <th {...thProps('nombre')} style={{ width: '22%' }}>Documento <ColumnFilter cf={cf} col="nombre" orden={ordenDe('nombre')} /></th>
                  <th {...thProps('entidad')} style={{ width: '18%' }}>Entidad <ColumnFilter cf={cf} col="entidad" orden={ordenDe('entidad')} /></th>
                  <th {...thProps('mes')} style={{ width: '12%' }}>Mes <ColumnFilter cf={cf} col="mes" orden={ordenDe('mes')} /></th>
                  <th {...thProps('fechaLimite')} style={{ width: '11%' }}>Fecha límite <ColumnFilter cf={cf} col="fechaLimite" orden={ordenDe('fechaLimite')} /></th>
                  <th {...thProps('prioridad')} style={{ width: '15%' }}>Estado <ColumnFilter cf={cf} col="estado" orden={ordenDe('prioridad')} /></th>
                  <th style={{ textAlign: 'right', width: '22%' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {ordenadas.length === 0 && (
                  <FilaSinResultados
                    columnas={6}
                    mensaje="No hay documentos que coincidan con los filtros."
                    onLimpiar={hayFiltros ? limpiarTodo : undefined}
                  />
                )}
                {ordenadas.map((f) => (
                  <tr key={f.id}>
                    <td>
                      <span className="truncate" title={f.nombre} style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{f.nombre}</span>
                      {f.descripcion && <div style={{ fontSize: '0.75rem', color: '#718096' }}>{f.descripcion}</div>}
                    </td>
                    <td>
                      <span className="truncate" title={f.entidadNombre}>
                        <a
                          className="enlace-tabla"
                          href={f.entidadId === null ? `/contratacion-publica/mis-documentos?solicitud=${f.solicitudId}` : `/contratacion-publica/entidades/${f.entidadId}?solicitud=${f.solicitudId}`}
                          onClick={(e) => { e.preventDefault(); if (f.entidadId === null) abrirPedido(f.solicitudId); else navigate(`/contratacion-publica/entidades/${f.entidadId}?solicitud=${f.solicitudId}`); }}
                        >
                          {f.entidadNombre}
                        </a>
                      </span>
                      {f.sinRegistrar && <SinRegistrarTag motivo={f.motivoPedido} />}
                    </td>
                    <td><span className="truncate">{tituloMes(f.anio, f.mes, f.periodoCiclo)}</span></td>
                    <td>
                      {formatoFecha(f.fechaLimite)}
                      {f.vencida && <div style={{ color: '#c53030', fontWeight: 700, fontSize: '0.72rem' }}>Vencido</div>}
                    </td>
                    <td>
                      <span className="status-badge" style={{ background: ESTADO_COLOR[f.estado].bg, color: ESTADO_COLOR[f.estado].fg }}>
                        {ESTADO_LABEL[f.estado]}
                      </span>
                      {f.estado === 'RECHAZADO' && f.motivoRechazo && (
                        <div style={{ fontSize: '0.72rem', color: '#c53030', marginTop: 2 }}>{f.motivoRechazo}</div>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'stretch' }}>
                        {f.url && (
                          <button className="btn-secondary" style={{ padding: '6px 10px', fontSize: '0.8rem', whiteSpace: 'nowrap', justifyContent: 'center' }} onClick={() => setViendoId(f.id)}>
                            <Search size={13} /> Ver detalle
                          </button>
                        )}
                        <button className="auth-btn" style={{ padding: '6px 10px', fontSize: '0.8rem', whiteSpace: 'nowrap', justifyContent: 'center' }} onClick={() => setEntregando(f)}>
                          <Upload size={13} /> {f.estado === 'RECHAZADO' ? 'Entregar de nuevo' : 'Entregar'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {viendoId !== null && (
        <RevisionPanel
          items={filas.filter((f) => f.url).map(aRevisable)}
          inicioId={viendoId}
          puedeRevisar={false}
          onClose={() => setViendoId(null)}
          onAprobar={async () => undefined}
          onRechazar={async () => undefined}
        />
      )}

      {nuevoAbierto && (
        <NuevoDocumentoModal
          onCancel={() => setNuevoAbierto(false)}
          onCreado={(r) => { setNuevoAbierto(false); setCreado(r); load(true); cargarPedidosLibres(); }}
        />
      )}

      {entregando && (
        <EntregarModal
          entrega={{ ...entregando, soloEnlace: !!entregando.sinRegistrar }}
          onCancel={() => setEntregando(null)}
          onEntregada={() => { setEntregando(null); load(true); }}
        />
      )}

      {listaPedidos && (
        <PedidosSinRegistrarModal
          onClose={() => setListaPedidos(false)}
          onAbrir={(id) => { setListaPedidos(false); abrirPedido(id); }}
        />
      )}

      {solicitudAbierta && (
        <SolicitudSinRegistrarModal
          solicitudId={solicitudAbierta}
          onClose={() => abrirPedido(null)}
          onCambio={() => { load(true); cargarPedidosLibres(); }}
        />
      )}
    </div>
  );
}
