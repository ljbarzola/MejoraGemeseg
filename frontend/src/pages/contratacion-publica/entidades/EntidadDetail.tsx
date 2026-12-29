import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, Plus, Pencil, Trash2, X, Send, Upload, FolderOpen, Search, BellRing, Users,
} from 'lucide-react';
import {
  getSolicitudesDeEntidad,
  getSolicitud,
  createSolicitud,
  deleteSolicitud,
  enviarSolicitud,
  recordarDocumento,
  addDocumentoSolicitud,
  updateDocumentoSolicitud,
  deleteDocumentoSolicitud,
  aprobarDocumento,
  rechazarDocumento,
} from '../../../services/contratacion-publica.service';
import { getUsers, type AdminUser } from '../../../services/user.service';
import type {
  CPSolicitudesDeEntidad,
  CPSolicitudResumen,
  CPSolicitudMensual,
  CPEntregaDocumento,
} from '../../../types/contratacion-publica';
import { MESES_ES } from '../../../types/contratacion-publica';
import { usePerm } from '../../../contexts/PermissionsContext';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import AQuienDelPedidoModal from '../../../components/documentos/AQuienDelPedidoModal';
import AvisoBorrador from '../../../components/documentos/AvisoBorrador';
import ChipNoEnviado from '../../../components/documentos/ChipNoEnviado';
import ErrorBanner from '../../../components/common/ErrorBanner';
import CPPageHeader from '../../../components/contratacion-publica/CPPageHeader';
import EntregarModal from '../../../components/contratacion-publica/EntregarModal';
import RevisionPanel, { type DocumentoRevisable } from '../../../components/contratacion-publica/RevisionPanel';
import { formatFechaHoraSync } from '../../../utils/formatFechaHora';
import {
  ESTADO_COLOR,
  ESTADO_LABEL,
  formatoFecha,
  mensajeError,
  tituloMes,
} from '../../../utils/entregasCp';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useSortableTable } from '../../../hooks/useSortableTable';
import PageTabs from '../../../components/common/PageTabs';
import DocumentoModal from '../../../components/contratacion-publica/DocumentoModal';
import EntidadResumen from './EntidadResumen';
import NuevoDocumentoModal from '../../../components/documentos/NuevoDocumentoModal';
import { getTiposDocumento } from '../../../services/documentos.service';
import type { TipoDocumento } from '../../../types/documentos';

// Columnas de la tabla de documentos que cada persona puede mostrar u ocultar.
// "Documento" y "Acciones" son fijas. Área arranca oculta: casi nunca se llena
// y le quitaba lugar a "Entrega" (el botón de revisar salía cortado).
const COLUMNAS_DOCUMENTO = [
  { key: 'area', label: 'Área' },
  { key: 'responsables', label: 'Responsables' },
  { key: 'fechaLimite', label: 'Fecha límite' },
  { key: 'estado', label: 'Estado' },
  { key: 'entrega', label: 'Entrega' },
];
const COLUMNAS_DOCUMENTO_VISIBLES = ['responsables', 'fechaLimite', 'estado', 'entrega'];
const ANCHO_COLUMNA_DOCUMENTO: Record<string, string> = {
  area: '10%',
  responsables: '16%',
  fechaLimite: '12%',
  estado: '14%',
  entrega: '22%',
};

export default function EntidadDetail() {
  const { id } = useParams();
  const entidadId = Number(id);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  // De dónde se abrió la ficha (un contrato, la lista de Contratos…): «Volver» regresa allí con sus filtros.
  const location = useLocation();
  const volverA = (location.state as { volverA?: string } | null)?.volverA;
  // Cambiar de pestaña dentro de la ficha no debe agregar pasos al historial ni olvidar el origen.
  const cambiarUrl = useCallback(
    (p: Record<string, string>, opciones?: { replace?: boolean }) => setSearchParams(p, volverA ? { replace: true, state: { volverA } } : opciones),
    [setSearchParams, volverA],
  );
  const { canWrite } = usePerm();
  const canEdit = canWrite('CONTRATACION_PUBLICA');
  const tablaMesesRef = useResizableColumns('cp-entregas-meses');
  const tablaDocsRef = useResizableColumns('cp-entregas-docs');

  const [lista, setLista] = useState<CPSolicitudesDeEntidad | null>(null);
  const [solicitud, setSolicitud] = useState<CPSolicitudMensual | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingSolicitud, setLoadingSolicitud] = useState(false);
  const [error, setError] = useState('');
  const [usuarios, setUsuarios] = useState<AdminUser[]>([]);

  const solicitudId = Number(searchParams.get('solicitud')) || null;
  // Quien trabaja en Contratación Pública abre la entidad en su «Resumen»; las solicitudes por mes son la otra pestaña
  // (y se abre sola al llegar con ?solicitud=, p. ej. desde un aviso). Quien solo entrega ve solo las solicitudes.
  const vista: 'resumen' | 'solicitudes' = !canEdit || solicitudId || searchParams.get('vista') === 'solicitudes' ? 'solicitudes' : 'resumen';

  // ---- carga ----
  const cargarLista = useCallback(() => {
    return getSolicitudesDeEntidad(entidadId)
      .then((data) => { setLista(data); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudo cargar la entidad.')))
      .finally(() => setLoading(false));
  }, [entidadId]);

  const cargarSolicitud = useCallback((sid: number) => {
    setLoadingSolicitud(true);
    return getSolicitud(sid)
      .then((data) => { setSolicitud(data); setError(''); })
      .catch((err) => {
        setSolicitud(null);
        setError(mensajeError(err, 'No se pudo abrir la solicitud.'));
      })
      .finally(() => setLoadingSolicitud(false));
  }, []);

  useEffect(() => { cargarLista(); }, [cargarLista]);

  useEffect(() => {
    if (solicitudId) cargarSolicitud(solicitudId);
    else setSolicitud(null);
  }, [solicitudId, cargarSolicitud]);

  useEffect(() => {
    if (canEdit) {
      getUsers({ isActive: 'true' }).then(setUsuarios).catch(() => setUsuarios([]));
    }
  }, [canEdit]);

  // Quien solo entrega y tiene una única solicitud, entra directo a ella.
  useEffect(() => {
    if (!canEdit && !solicitudId && lista?.solicitudes.length === 1) {
      cambiarUrl({ solicitud: String(lista.solicitudes[0].id) }, { replace: true });
    }
  }, [canEdit, solicitudId, lista, cambiarUrl]);

  const abrirSolicitud = (sid: number | null) => {
    if (sid) cambiarUrl({ solicitud: String(sid) });
    else cambiarUrl(canEdit ? { vista: 'solicitudes' } : {});
  };

  const refrescarTodo = async (sid?: number) => {
    await cargarLista();
    if (sid ?? solicitudId) await cargarSolicitud((sid ?? solicitudId) as number);
  };

  const aplicarSolicitud = (s: CPSolicitudMensual) => {
    setSolicitud(s);
    cargarLista();
  };

  const departamentos = useMemo(() => {
    const mapa = new Map<number, string>();
    usuarios.forEach((u) => { if (u.department) mapa.set(u.department.id, u.department.name); });
    return Array.from(mapa.entries()).map(([idDep, name]) => ({ id: idDep, name })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }, [usuarios]);

  // ---- tabla de meses ----
  const { filas: filasMeses, thProps: thMeses, SortIcon: SortMeses } = useSortableTable(
    lista?.solicitudes ?? [],
    {
      periodo: (s: CPSolicitudResumen) => s.anio * 100 + s.mes,
      estado: (s) => s.estado,
      avance: (s) => (s.total ? s.aprobadas / s.total : 0),
      vencidas: (s) => s.vencidas,
    },
    'periodo',
    'desc',
  );

  // ---- tabla de documentos ----
  const entregasMes = useMemo(() => solicitud?.entregas ?? [], [solicitud]);
  // Filtros en la cabecera de cada columna de los documentos del mes. Cada mes empieza sin filtros.
  const cfDocs = useColumnFilters<CPEntregaDocumento>(entregasMes, [
    { key: 'nombre', etiqueta: 'Documento', tipo: 'texto', getValue: (e) => e.nombre },
    { key: 'area', etiqueta: 'Área', tipo: 'valores', vacio: 'Sin área', getValues: (e) => (e.departmentId != null && e.departmentName ? { valor: String(e.departmentId), etiqueta: e.departmentName } : null) },
    { key: 'responsables', etiqueta: 'Responsable', tipo: 'valores', vacio: 'Sin responsable', getValues: (e) => e.responsables.map((r) => ({ valor: String(r.id), etiqueta: r.nombre })) },
    { key: 'fechaLimite', etiqueta: 'Fecha límite', tipo: 'fecha', soloDia: true, getValue: (e) => e.fechaLimite },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: Object.keys(ESTADO_LABEL), getValues: (e) => ({ valor: e.estado, etiqueta: ESTADO_LABEL[e.estado] }) },
  ]);
  const { limpiar: limpiarFiltrosDocs } = cfDocs;
  useEffect(() => { limpiarFiltrosDocs(); }, [solicitudId, limpiarFiltrosDocs]);

  const { filas: filasDocs, thProps: thDocs, ordenDe: ordenDocs } = useSortableTable(
    cfDocs.filas,
    {
      nombre: (e: CPEntregaDocumento) => e.nombre,
      area: (e) => e.departmentName,
      responsables: (e) => e.responsables.map((r) => r.nombre).join(', '),
      fechaLimite: (e) => e.fechaLimite,
      estado: (e) => e.estado,
    },
    'fechaLimite',
  );

  const columnPrefs = useColumnPreferences('cp-entregas-docs', COLUMNAS_DOCUMENTO_VISIBLES);
  const columnasDoc = columnPrefs.visible.filter((k) => COLUMNAS_DOCUMENTO.some((c) => c.key === k));
  // Una columna oculta con filtro activo se muestra, para que se vea qué está filtrando.
  for (const c of COLUMNAS_DOCUMENTO) {
    if (cfDocs.filtro(c.key) && !columnasDoc.includes(c.key)) columnasDoc.push(c.key);
  }

  // ---- diálogos ----
  const [mostrarNueva, setMostrarNueva] = useState(false);
  const [docModal, setDocModal] = useState<{ editando: CPEntregaDocumento | null } | null>(null);
  const [entregando, setEntregando] = useState<CPEntregaDocumento | null>(null);
  const [panel, setPanel] = useState<{ items: DocumentoRevisable[]; inicioId: number } | null>(null);
  const [confirmarEnviar, setConfirmarEnviar] = useState(false);
  // «A quién» de todo el borrador (responsables por petición, 2026-12-21).
  const [aQuien, setAQuien] = useState(false);
  const [confirmarEliminarSolicitud, setConfirmarEliminarSolicitud] = useState(false);
  const [confirmarQuitar, setConfirmarQuitar] = useState<CPEntregaDocumento | null>(null);
  const [confirmarRecordar, setConfirmarRecordar] = useState<CPEntregaDocumento | null>(null);
  const [avisoEnviado, setAvisoEnviado] = useState('');
  // El aviso aparece junto al mes que se envió: se lleva a la vista para que no parezca que «no pasó nada».
  const avisoRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (avisoEnviado) avisoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [avisoEnviado]);
  // «Nuevo documento» (maqueta v4, 2026-12-18): el mismo «Nuevo» de Documentos, con esta entidad ya elegida.
  const [nuevoDoc, setNuevoDoc] = useState(false);
  const [borradorRecien, setBorradorRecien] = useState<number | null>(null);
  const [tiposDoc, setTiposDoc] = useState<TipoDocumento[]>([]);
  const [recargarDocs, setRecargarDocs] = useState(0);
  useEffect(() => { if (nuevoDoc && !tiposDoc.length) getTiposDocumento().then(setTiposDoc).catch((err) => console.error(err)); }, [nuevoDoc, tiposDoc.length]);

  // El aviso de "recordatorio enviado" se quita solo.
  useEffect(() => {
    if (!avisoEnviado) return;
    const t = setTimeout(() => setAvisoEnviado(''), 8000);
    return () => clearTimeout(t);
  }, [avisoEnviado]);

  const ejecutar = async (accion: () => Promise<CPSolicitudMensual | void>, fallback: string) => {
    setError('');
    try {
      const res = await accion();
      if (res) aplicarSolicitud(res);
      else await refrescarTodo();
    } catch (err) {
      setError(mensajeError(err, fallback));
    }
  };

  const avance = useMemo(() => {
    const e = solicitud?.entregas ?? [];
    return { total: e.length, aprobadas: e.filter((x) => x.estado === 'APROBADO').length };
  }, [solicitud]);

  /** Abre el panel de revisión con los documentos entregados de este mes, en el orden de la tabla. */
  const abrirPanel = (e: CPEntregaDocumento) => {
    if (!solicitud) return;
    const items: DocumentoRevisable[] = filasDocs
      .filter((d) => d.url || d.origen === 'NOTA')
      .map((d) => ({
        id: d.id,
        nombre: d.nombre,
        descripcion: d.descripcion,
        entidadNombre: lista?.entidad.nombre ?? solicitud.entidadNombre,
        periodo: tituloMes(solicitud.anio, solicitud.mes, solicitud.periodoCiclo),
        estado: d.estado,
        fechaLimite: d.fechaLimite,
        vencida: d.vencida,
        origen: d.origen,
        url: d.url,
        nota: d.notaEntrega ?? null,
        renovacion: !!d.renovacion,
        motivoRechazo: d.motivoRechazo,
        entregadoPorNombre: d.entregadoPorNombre,
        entregadoAt: d.entregadoAt,
        revisadoPorNombre: d.revisadoPorNombre,
        revisadoAt: d.revisadoAt,
      }));
    setPanel({ items, inicioId: e.id });
  };

  type AccionDocumento = { label: string; icon: React.ReactNode; onClick: () => void; danger?: boolean };

  /**
   * Los 4 botones de icono de cada fila (Revisar vive en la columna "Entrega").
   * Cada uno tiene SU lugar fijo: si no aplica queda un hueco (null) en vez de
   * correr los demás, así los iconos quedan alineados de una fila a otra.
   */
  const accionesDocumento = (e: CPEntregaDocumento): (AccionDocumento | null)[] => [
    e.puedeEntregar
      ? {
          label: e.estado === 'PENDIENTE' ? 'Entregar' : 'Entregar de nuevo',
          icon: <Upload size={16} />,
          onClick: () => setEntregando(e),
        }
      : null,
    // Solo con la solicitud ya enviada: en borrador nadie ha sido avisado todavía.
    canEdit && solicitud?.estado === 'ENVIADA' && (e.estado === 'PENDIENTE' || e.estado === 'RECHAZADO') && e.responsables.length > 0
      ? { label: 'Recordar al responsable', icon: <BellRing size={16} />, onClick: () => setConfirmarRecordar(e) }
      : null,
    canEdit ? { label: 'Editar', icon: <Pencil size={16} />, onClick: () => setDocModal({ editando: e }) } : null,
    canEdit ? { label: 'Quitar', icon: <Trash2 size={16} />, danger: true, onClick: () => setConfirmarQuitar(e) } : null,
  ];

  /** Celda de una columna opcional de la tabla de documentos. */
  const celdaDocumento = (key: string, e: CPEntregaDocumento) => {
    switch (key) {
      case 'area':
        return <td key={key}><span className="truncate" title={e.departmentName ?? undefined}>{e.departmentName ?? '—'}</span></td>;
      case 'responsables':
        return (
          <td key={key}>
            <span className="truncate" title={e.responsables.map((r) => r.nombre).join(', ')}>{e.responsables.map((r) => r.nombre).join(', ') || '—'}</span>
          </td>
        );
      case 'fechaLimite':
        return (
          <td key={key}>
            {formatoFecha(e.fechaLimite)}
            {e.vencida && <div style={{ color: '#c53030', fontWeight: 700, fontSize: '0.72rem' }}>Vencido</div>}
          </td>
        );
      case 'estado':
        return (
          <td key={key}>
            <span className="status-badge" style={{ background: ESTADO_COLOR[e.estado].bg, color: ESTADO_COLOR[e.estado].fg }}>
              {ESTADO_LABEL[e.estado]}
            </span>
            {e.estado === 'RECHAZADO' && e.motivoRechazo && (
              <div style={{ fontSize: '0.72rem', color: '#c53030', marginTop: 2 }}>{e.motivoRechazo}</div>
            )}
          </td>
        );
      case 'entrega':
        return (
          <td key={key}>
            {e.url ? (
              <>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => abrirPanel(e)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', fontSize: '0.78rem', whiteSpace: 'nowrap' }}
                >
                  <Search size={13} /> {canEdit && e.estado === 'ENTREGADO' ? 'Revisar' : e.origen === 'ARCHIVO' ? 'Ver archivo' : 'Ver enlace'}
                </button>
                <div style={{ fontSize: '0.72rem', color: '#718096' }}>
                  {e.entregadoPorNombre ?? ''}{e.entregadoAt ? ` · ${formatoFecha(e.entregadoAt)}` : ''}
                </div>
                {e.revisadoAt && e.estado !== 'ENTREGADO' && (
                  <div style={{ fontSize: '0.72rem', color: '#718096' }} title={formatFechaHoraSync(e.revisadoAt)}>
                    Revisó {e.revisadoPorNombre ?? ''} · {formatoFecha(e.revisadoAt)}
                  </div>
                )}
              </>
            ) : '—'}
          </td>
        );
      default:
        return null;
    }
  };

  if (loading) return <div className="page-container"><div className="loading-state">Cargando entidad...</div></div>;

  return (
    <div className="page-container">
      <div className="page-header-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '10px' }}>
        <button className="cacao-back-btn" onClick={() => (volverA ? navigate(-1) : navigate('/contratacion-publica/entidades'))} style={{ alignSelf: 'flex-start' }}>
          <ArrowLeft size={16} strokeWidth={2.4} /> Volver
        </button>
        <CPPageHeader
          title={lista?.entidad.nombre ?? 'Entidad'}
          description={canEdit ? "Todo sobre esta entidad: sus datos, sus contratos, los documentos que faltan y lo último que pasó. Lo que se pide cada mes está en «Solicitudes por mes»." : "Los documentos que otras áreas deben entregar cada mes para esta entidad, con su responsable y su fecha límite."}
          actions={
            <>
              {canEdit && lista && (
                lista.entidad.driveFolderId ? (
                  <a
                    className="btn-secondary"
                    href={`https://drive.google.com/drive/folders/${lista.entidad.driveFolderId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ textDecoration: 'none' }}
                  >
                    <FolderOpen size={16} /> Carpeta en Drive
                  </a>
                ) : (
                  <button className="btn-secondary" disabled title="Esta entidad todavía no tiene carpeta. Créala desde Entidades → Sincronizar.">
                    <FolderOpen size={16} /> Sin carpeta en Drive
                  </button>
                )
              )}
              {canEdit && lista && (
                <button className="auth-btn" onClick={() => setMostrarNueva(true)} title="Pedir los documentos de un mes (puede copiar el mes anterior)">
                  <Plus size={16} /> Nueva solicitud
                </button>
              )}
            </>
          }
        />
      </div>

      {error && (
        <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{error}</div>
      )}

      {canEdit && (
        <PageTabs
          label="Vistas de la entidad"
          value={vista}
          onChange={(v) => cambiarUrl(v === 'resumen' ? {} : { vista: 'solicitudes' })}
          tabs={[
            { key: 'resumen', label: 'Resumen', title: 'Datos, contratos, documentos por resolver e historial' },
            { key: 'solicitudes', label: 'Solicitudes por mes', title: 'Los documentos que se piden cada mes, con su entrega y revisión' },
          ]}
        />
      )}

      {borradorRecien !== null && (
        <AvisoBorrador
          solicitudId={borradorRecien}
          onCerrar={() => setBorradorRecien(null)}
          onEnviado={(t) => { setBorradorRecien(null); setAvisoEnviado(t); setRecargarDocs((n) => n + 1); void cargarLista(); }}
        />
      )}
      {avisoEnviado && vista === 'resumen' && (
        <div role="status" style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: 8, padding: '10px 14px', marginBottom: 12, fontSize: '0.85rem' }}>{avisoEnviado}</div>
      )}
      {canEdit && vista === 'resumen' && (
        <EntidadResumen entidadId={entidadId} onAbrirSolicitud={abrirSolicitud} onCambio={() => { void cargarLista(); }} recargarDocs={recargarDocs} onNuevoDocumento={() => setNuevoDoc(true)} />
      )}

      {vista === 'solicitudes' && (<>
      {/* ---------------- meses ---------------- */}
      <div className="admin-section" style={{ marginBottom: '16px' }}>
        <h3 style={{ margin: '0 0 12px' }}>Solicitudes por mes</h3>
        {filasMeses.length === 0 ? (
          <div className="empty-state">
            {canEdit
              ? <>Esta entidad todavía no tiene solicitudes. Haz clic en <strong>"+ Nueva solicitud"</strong> para pedir los documentos de un mes.</>
              : 'No tienes documentos asignados en esta entidad.'}
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaMesesRef}>
              <thead>
                <tr>
                  <th {...thMeses('periodo')}>Mes <SortMeses campo="periodo" /></th>
                  <th {...thMeses('estado')}>Estado <SortMeses campo="estado" /></th>
                  <th {...thMeses('avance')}>Avance <SortMeses campo="avance" /></th>
                  <th {...thMeses('vencidas')}>Vencidos <SortMeses campo="vencidas" /></th>
                </tr>
              </thead>
              <tbody>
                {filasMeses.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => abrirSolicitud(s.id)}
                    style={{ cursor: 'pointer', background: s.id === solicitudId ? 'rgba(0,0,0,0.04)' : undefined }}
                  >
                    <td style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}><span className="truncate">{tituloMes(s.anio, s.mes, s.periodoCiclo)}</span></td>
                    <td>
                      {s.estado === 'ENVIADA'
                        ? <span className="status-badge" style={{ background: '#c6f6d5', color: '#276749' }}>Enviada</span>
                        : <ChipNoEnviado />}
                    </td>
                    <td>{s.total === 0 ? '—' : `${s.aprobadas} de ${s.total} aprobados`}</td>
                    <td>{s.vencidas > 0 ? <span style={{ color: '#c53030', fontWeight: 700 }}>{s.vencidas}</span> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ---------------- documentos del mes ---------------- */}
      {solicitudId && (
        <div className="admin-section">
          {loadingSolicitud && !solicitud ? (
            <div className="loading-state">Cargando solicitud...</div>
          ) : solicitud ? (
            <>
              <div className="page-title-row" style={{ marginBottom: '12px' }}>
                <div>
                  <h3 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>{tituloMes(solicitud.anio, solicitud.mes, solicitud.periodoCiclo)}{solicitud.estado === 'BORRADOR' && <ChipNoEnviado />}</h3>
                  <p style={{ margin: '4px 0 0', fontSize: '0.85rem', color: '#718096' }}>
                    {solicitud.estado === 'BORRADOR'
                      ? 'Borrador: todavía no le llega a nadie'
                      : `${avance.aprobadas} de ${avance.total} aprobados`}
                  </p>
                </div>
                <div className="header-actions">
                  {solicitud.entregas.length > 0 && (
                    <ColumnPickerMenu
                      columns={COLUMNAS_DOCUMENTO}
                      visible={columnPrefs.visible}
                      pinned={columnPrefs.pinned}
                      maxPinned={columnPrefs.maxPinned}
                      fixedLabel="Documento"
                      onApply={async (keys, fijas) => {
                        const guardado = await columnPrefs.set(keys, fijas);
                        if (!guardado) setError('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.');
                      }}
                    />
                  )}
                  {canEdit && (
                    <>
                      <button className="btn-secondary" onClick={() => setDocModal({ editando: null })}>
                        <Plus size={14} /> Agregar documento
                      </button>
                      {solicitud.estado === 'BORRADOR' && solicitud.entregas.length > 0 && (
                        <button type="button" className="btn-secondary" onClick={() => setAQuien(true)} title="Cambia las personas de todos los documentos de este pedido">
                          <Users size={14} /> A quién
                        </button>
                      )}
                      {solicitud.estado === 'BORRADOR' && (
                        <button className="auth-btn" onClick={() => setConfirmarEnviar(true)}>
                          <Send size={14} /> Enviar ahora
                        </button>
                      )}
                      <button type="button" className="btn-icon-toolbar" style={{ color: '#c53030' }} title="Eliminar solicitud" aria-label="Eliminar solicitud" onClick={() => setConfirmarEliminarSolicitud(true)}>
                        <Trash2 size={16} />
                      </button>
                    </>
                  )}
                </div>
              </div>

              {canEdit && solicitud.estado === 'BORRADOR' && (
                <div style={{ background: '#fffbeb', border: '1px solid #f6e05e', color: '#744210', borderRadius: 8, padding: '10px 14px', marginBottom: 12, fontSize: '0.85rem', lineHeight: 1.5 }}>
                  <strong>Esta solicitud es un borrador.</strong> Los responsables aún no la ven ni recibieron ningún aviso. Cuando los documentos estén listos, pulsa <strong>«Enviar ahora»</strong> para avisarles.
                </div>
              )}

              {avisoEnviado && (
                <div ref={avisoRef} role="status" style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: 8, padding: '10px 14px', marginBottom: 12, fontSize: '0.85rem' }}>
                  {avisoEnviado}
                </div>
              )}

              {solicitud.entregas.length > 0 && <ChipsFiltros cf={cfDocs} />}

              {solicitud.entregas.length === 0 ? (
                <div className="empty-state">
                  {canEdit
                    ? <>Esta solicitud no tiene documentos. Haz clic en <strong>"Agregar documento"</strong>.</>
                    : 'No tienes documentos asignados en este mes.'}
                </div>
              ) : (
                <div className="tasks-table-wrapper">
                  <table className="tasks-table resizable-table" ref={tablaDocsRef} data-fijas={columnPrefs.fijas}>
                    <thead>
                      <tr>
                        <th {...thDocs('nombre')} style={{ width: '22%' }}>Documento <ColumnFilter cf={cfDocs} col="nombre" orden={ordenDocs('nombre')} /></th>
                        {columnasDoc.map((key) => {
                          const etiqueta = COLUMNAS_DOCUMENTO.find((c) => c.key === key)?.label ?? key;
                          // "Entrega" no se ordena: es un botón con datos de quién y cuándo.
                          return key === 'entrega' ? (
                            <th key={key} style={{ width: ANCHO_COLUMNA_DOCUMENTO[key] }}>{etiqueta}</th>
                          ) : (
                            <th key={key} {...thDocs(key)} style={{ width: ANCHO_COLUMNA_DOCUMENTO[key] }}>{etiqueta} <ColumnFilter cf={cfDocs} col={key} orden={ordenDocs(key)} /></th>
                          );
                        })}
                        <th className="col-acciones col-acciones--iconos"><span className="visually-hidden">Acciones</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filasDocs.length === 0 && (
                        <FilaSinResultados
                          columnas={columnasDoc.length + 2}
                          mensaje="No hay documentos que coincidan con los filtros."
                          onLimpiar={cfDocs.limpiar}
                        />
                      )}
                      {filasDocs.map((e) => {
                        const acciones = accionesDocumento(e);
                        return (
                          <tr key={e.id}>
                            <td>
                              <span className="truncate" title={e.nombre} style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{e.nombre}</span>
                              {e.descripcion && <div style={{ fontSize: '0.75rem', color: '#718096' }}>{e.descripcion}</div>}
                            </td>
                            {columnasDoc.map((key) => celdaDocumento(key, e))}
                            <td className="col-acciones col-acciones--iconos">
                              <div className="acciones-iconos">
                                {acciones.map((a, i) =>
                                  a ? (
                                    <button
                                      key={a.label}
                                      type="button"
                                      className="btn-secondary icon-btn"
                                      style={a.danger ? { color: '#c53030' } : undefined}
                                      title={a.label}
                                      aria-label={a.label}
                                      onClick={a.onClick}
                                    >
                                      {a.icon}
                                    </button>
                                  ) : (
                                    <span key={`hueco-${i}`} className="icon-btn" aria-hidden="true" />
                                  ),
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          ) : null}
        </div>
      )}

      </>)}

      {/* ---------------- modales ---------------- */}
      {mostrarNueva && lista && (
        <NuevaSolicitudModal
          hayAnterior={lista.solicitudes.length > 0}
          onCancel={() => setMostrarNueva(false)}
          onCreada={(s) => {
            setMostrarNueva(false);
            cargarLista();
            abrirSolicitud(s.id);
          }}
          entidadId={entidadId}
        />
      )}

      {docModal && solicitud && (
        <DocumentoModal
          titulo={docModal.editando ? 'Editar documento' : 'Agregar documento'}
          textoGuardar={docModal.editando ? 'Guardar cambios' : 'Agregar documento'}
          editando={docModal.editando}
          anio={solicitud.anio}
          mes={solicitud.mes}
          enviada={solicitud.estado === 'ENVIADA'}
          usuarios={usuarios}
          departamentos={departamentos}
          onCancel={() => setDocModal(null)}
          onGuardar={async (p) => {
            const s = docModal.editando
              ? await updateDocumentoSolicitud(docModal.editando.id, p)
              : await addDocumentoSolicitud(solicitud.id, { ...p, departmentId: p.departmentId ?? undefined });
            setDocModal(null);
            aplicarSolicitud(s);
          }}
        />
      )}

      {entregando && (
        <EntregarModal
          entrega={entregando}
          onCancel={() => setEntregando(null)}
          onEntregada={(s) => { setEntregando(null); aplicarSolicitud(s); }}
        />
      )}

      {panel && (
        <RevisionPanel
          items={panel.items}
          inicioId={panel.inicioId}
          puedeRevisar={canEdit}
          onClose={() => setPanel(null)}
          onAprobar={async (docId, datos) => { aplicarSolicitud(await aprobarDocumento(docId, datos)); }}
          onRechazar={async (docId, motivo) => { aplicarSolicitud(await rechazarDocumento(docId, motivo)); }}
        />
      )}

      {aQuien && solicitud && (
        <AQuienDelPedidoModal solicitud={solicitud} onClose={() => setAQuien(false)} onGuardado={() => { setAQuien(false); cargarSolicitud(solicitud.id); }} />
      )}
      {confirmarEnviar && solicitud && (
        <ConfirmDialog
          title="Enviar solicitud"
          message={((nP: number, nD: number) => `Se avisará en la app a ${nP === 1 ? 'la persona responsable' : `las ${nP} personas responsables`} de ${nD === 1 ? 'el documento' : `los ${nD} documentos`} de ${tituloMes(solicitud.anio, solicitud.mes)}. ¿Enviar?`)(new Set(solicitud.entregas.flatMap((e) => e.responsables.map((r) => r.id))).size, solicitud.entregas.length)}
          confirmLabel="Enviar solicitud"
          onCancel={() => setConfirmarEnviar(false)}
          onConfirm={() => {
            setConfirmarEnviar(false);
            const nombres = [...new Set(solicitud.entregas.flatMap((e) => e.responsables.map((r) => r.nombre)))].join(', ');
            void ejecutar(async () => {
              const s = await enviarSolicitud(solicitud.id);
              setAvisoEnviado(`Se envió a ${nombres}: cada persona recibió su aviso.`);
              return s;
            }, 'No se pudo enviar la solicitud.');
          }}
        />
      )}

      {confirmarRecordar && (
        <ConfirmDialog
          title="Recordar al responsable"
          message={`Se enviará un recordatorio de "${confirmarRecordar.nombre}" (aviso en la app) a: ${confirmarRecordar.responsables.map((r) => r.nombre).join(', ')}. ¿Enviar?`}
          confirmLabel="Enviar recordatorio"
          onCancel={() => setConfirmarRecordar(null)}
          onConfirm={async () => {
            const doc = confirmarRecordar;
            setConfirmarRecordar(null);
            setError('');
            try {
              await recordarDocumento(doc.id);
              setAvisoEnviado(`Recordatorio enviado a ${doc.responsables.map((r) => r.nombre).join(', ')}.`);
            } catch (err) {
              setError(mensajeError(err, 'No se pudo enviar el recordatorio. Intenta de nuevo.'));
            }
          }}
        />
      )}

      {confirmarEliminarSolicitud && solicitud && (
        <ConfirmDialog
          title="Eliminar solicitud"
          danger
          message={`¿Eliminar la solicitud de ${tituloMes(solicitud.anio, solicitud.mes, solicitud.periodoCiclo)} con todos sus documentos y entregas? Esta acción no se puede deshacer.`}
          confirmLabel="Eliminar"
          onCancel={() => setConfirmarEliminarSolicitud(false)}
          onConfirm={async () => {
            setConfirmarEliminarSolicitud(false);
            try {
              await deleteSolicitud(solicitud.id);
              abrirSolicitud(null);
              await cargarLista();
            } catch (err) {
              setError(mensajeError(err, 'No se pudo eliminar la solicitud.'));
            }
          }}
        />
      )}

      {confirmarQuitar && (
        <ConfirmDialog
          title="Quitar documento"
          danger
          message={
            confirmarQuitar.estado === 'PENDIENTE'
              ? `¿Quitar "${confirmarQuitar.nombre}" de esta solicitud?`
              : `"${confirmarQuitar.nombre}" ya está en estado ${ESTADO_LABEL[confirmarQuitar.estado].toLowerCase()}. Si lo quitas se pierde esa entrega. ¿Quitarlo de todas formas?`
          }
          confirmLabel="Quitar"
          onCancel={() => setConfirmarQuitar(null)}
          onConfirm={() => {
            const e = confirmarQuitar;
            setConfirmarQuitar(null);
            ejecutar(() => deleteDocumentoSolicitud(e.id), 'No se pudo quitar el documento.');
          }}
        />
      )}
      {nuevoDoc && (
        <NuevoDocumentoModal
          tipos={tiposDoc}
          puedeGuardar={canWrite('OPERACIONES') || canEdit}
          puedeEntidad={canEdit}
          preset={{ modo: 'pido', entidadId, alcance: 'ENTIDAD' }}
          onClose={() => setNuevoDoc(false)}
          onTipoCreado={(t) => setTiposDoc((l) => [...l.filter((x) => x.id !== t.id), t])}
          onCreado={(r) => { setNuevoDoc(false); setBorradorRecien(r.borradorSolicitudId ?? null); setAvisoEnviado(r.borradorSolicitudId ? '' : r.aviso); setRecargarDocs((n) => n + 1); void cargarLista(); }}
        />
      )}
    </div>
  );
}

// ============================================================ nueva solicitud

function NuevaSolicitudModal({
  entidadId,
  hayAnterior,
  onCancel,
  onCreada,
}: {
  entidadId: number;
  hayAnterior: boolean;
  onCancel: () => void;
  onCreada: (s: CPSolicitudMensual) => void;
}) {
  const hoy = new Date();
  const [anio, setAnio] = useState(hoy.getFullYear());
  const [mes, setMes] = useState(hoy.getMonth() + 1);
  const [copiar, setCopiar] = useState(hayAnterior);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  const crear = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setGuardando(true);
    setError('');
    try {
      onCreada(await createSolicitud(entidadId, { anio, mes, copiarMesAnterior: copiar }));
    } catch (err) {
      setError(mensajeError(err, 'No se pudo crear la solicitud.'));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Nueva solicitud</h3>
          <button className="modal-close" onClick={onCancel}><X size={16} /></button>
        </div>
        <form onSubmit={crear}>
          <div className="modal-body">
            <ErrorBanner mensaje={error} />
            <div className="form-group">
              <label>Mes *</label>
              <select value={mes} onChange={(e) => setMes(Number(e.target.value))}>
                {MESES_ES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
            </div>
            <div className="form-group">
              <label>Año *</label>
              <input type="number" min={2000} max={2100} value={anio} onChange={(e) => setAnio(Number(e.target.value))} required />
            </div>
            <div className="form-group">
              <label>¿Cómo empieza?</label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}>
                <input type="radio" checked={!copiar} onChange={() => setCopiar(false)} /> En blanco
              </label>
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400, opacity: hayAnterior ? 1 : 0.5 }}>
                <input type="radio" checked={copiar} disabled={!hayAnterior} onChange={() => setCopiar(true)} />
                Copiando la solicitud anterior (documentos, fechas y personas; luego se edita lo que cambie)
              </label>
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onCancel}>Cancelar</button>
            <button type="submit" className="auth-btn" disabled={guardando}>{guardando ? 'Creando...' : 'Crear solicitud'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
