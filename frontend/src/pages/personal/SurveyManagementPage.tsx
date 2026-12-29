import { useState, useEffect, useRef } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { Plus, BarChart3, Link2, LinkIcon, Copy, Lock, Unlock, Trash2, Send, Pencil } from 'lucide-react';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useSortableTable } from '../../hooks/useSortableTable';
import RowActionsMenu from '../../components/common/RowActionsMenu';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { getSurveys, closeSurvey, reopenSurvey, deleteSurvey, setSurveyPublicLink, publishSurvey, type Survey } from '../../services/personal.service';
import { buildPublicSurveyUrl } from '../../services/publicSurvey.service';
import { usePerm } from '../../contexts/PermissionsContext';
import SurveyBuilderModal from '../../components/personal/SurveyBuilderModal';
import SurveyResultsModal from '../../components/personal/SurveyResultsModal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import RrhhPageHeader from '../../components/personal/RrhhPageHeader';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';

const STATUS_LABEL: Record<string, string> = { DRAFT: 'Borrador', PUBLISHED: 'Activa', CLOSED: 'Cerrada' };
const STATUS_COLOR: Record<string, { bg: string; fg: string }> = {
  DRAFT: { bg: '#edf2f7', fg: '#718096' },
  PUBLISHED: { bg: '#c6f6d5', fg: '#276749' },
  CLOSED: { bg: '#fed7d7', fg: '#c53030' },
};

// «Encuesta» siempre se ve; el resto cada persona lo elige con «Columnas», en el orden que prefiera.
const COLUMNAS_ENCUESTA = [
  { key: 'canal', label: 'Llega por' },
  { key: 'estado', label: 'Estado' },
  { key: 'respuestas', label: 'Respuestas' },
  { key: 'creada', label: 'Creada el' },
  { key: 'creador', label: 'Creada por' },
];
const COLUMNAS_ENCUESTA_DEFECTO = ['canal', 'estado', 'respuestas'];
const ANCHO_ENCUESTA: Record<string, number> = { canal: 140, estado: 120, respuestas: 150, creada: 130, creador: 170 };

export default function SurveyManagementPage() {
  const { canWrite } = usePerm();
  const canManage = canWrite('RRHH');

  const columnPrefs = useColumnPreferences('encuestas-gestion', COLUMNAS_ENCUESTA_DEFECTO);
  const columnasVisibles = columnPrefs.visible.filter((k) => COLUMNAS_ENCUESTA.some((c) => c.key === k));
  const tablaRef = useResizableColumns('encuestas', ['titulo', ...columnasVisibles, 'acciones']);
  const [surveys, setSurveys] = useState<Survey[]>([]);
  const [search, setSearch] = useEstadoRecordado('search', '');
  const [loading, setLoading] = useState(true);
  const [showBuilder, setShowBuilder] = useState(false);
  const [resultsId, setResultsId] = useState<number | null>(null);
  const [editId, setEditId] = useState<number | null>(null);

  const [confirmandoCerrar, setConfirmandoCerrar] = useState<Survey | null>(null);
  const [confirmandoReabrir, setConfirmandoReabrir] = useState<Survey | null>(null);
  const [cerrarError, setCerrarError] = useState('');
  const cerrarErrorRef = useRef<HTMLDivElement>(null);

  // Aviso corto tras copiar el enlace o cambiarle el estado, para no dejar el
  // clic sin respuesta visible.
  const [enlaceMsg, setEnlaceMsg] = useState('');
  const [enlaceError, setEnlaceError] = useState('');
  const [confirmandoEliminar, setConfirmandoEliminar] = useState<Survey | null>(null);
  const [eliminarError, setEliminarError] = useState('');
  const eliminarErrorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (cerrarError) {
      cerrarErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [cerrarError]);

  useEffect(() => {
    if (eliminarError) {
      eliminarErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [eliminarError]);

  const load = () => {
    setLoading(true);
    getSurveys().then(setSurveys).finally(() => setLoading(false));
  };

  useEffect(load, []);

  const handleClose = (s: Survey) => {
    setCerrarError('');
    setConfirmandoCerrar(s);
  };

  const confirmarCerrar = async () => {
    const s = confirmandoCerrar;
    if (!s) return;
    setConfirmandoCerrar(null);
    try {
      await closeSurvey(s.id);
      load();
    } catch (err: any) {
      setCerrarError(err.response?.data?.message || 'No se pudo cerrar.');
    }
  };

  const confirmarReabrir = async () => {
    const s = confirmandoReabrir;
    if (!s) return;
    setConfirmandoReabrir(null);
    try {
      await reopenSurvey(s.id);
      load();
    } catch (err: any) {
      setCerrarError(err.response?.data?.message || 'No se pudo volver a abrir.');
    }
  };

  const handleDelete = (s: Survey) => {
    setEliminarError('');
    setConfirmandoEliminar(s);
  };

  const confirmarEliminar = async () => {
    const s = confirmandoEliminar;
    if (!s) return;
    setConfirmandoEliminar(null);
    try {
      await deleteSurvey(s.id);
      load();
    } catch (err: any) {
      setEliminarError(err.response?.data?.message || 'No se pudo eliminar.');
    }
  };

  const publicar = async (s: Survey) => {
    setEnlaceError('');
    try {
      await publishSurvey(s.id);
      setEnlaceMsg(`"${s.title}" fue publicada y ya puede recibir respuestas.`);
      setTimeout(() => setEnlaceMsg(''), 6000);
      load();
    } catch (err: any) {
      setEnlaceError(err.response?.data?.message || 'No se pudo publicar la encuesta.');
    }
  };

  const copiarEnlace = async (s: Survey) => {
    if (!s.publicToken) return;
    const url = buildPublicSurveyUrl(s.publicToken);
    try {
      await navigator.clipboard.writeText(url);
      setEnlaceMsg('Enlace copiado. Ya puedes pegarlo donde lo vayas a compartir.');
    } catch {
      // Sin permiso de portapapeles (o navegador viejo): al menos se muestra
      // el enlace completo para copiarlo a mano.
      setEnlaceMsg(`Copia el enlace manualmente: ${url}`);
    }
    setTimeout(() => setEnlaceMsg(''), 6000);
  };

  const cambiarEnlace = async (s: Survey, enabled: boolean) => {
    setEnlaceError('');
    try {
      await setSurveyPublicLink(s.id, enabled);
      setEnlaceMsg(enabled ? 'Enlace público activado.' : 'Enlace público desactivado. Quien lo tenga ya no podrá responder.');
      setTimeout(() => setEnlaceMsg(''), 6000);
      load();
    } catch (err: any) {
      setEnlaceError(err.response?.data?.message || 'No se pudo cambiar el enlace público.');
    }
  };

  // Filtrado en memoria: son pocas encuestas por empresa, no hace falta pedirle al servidor que filtre.
  // Los filtros viven en la cabecera de cada columna (useColumnFilters); el buscador general se suma después.
  const cf = useColumnFilters<Survey>(surveys, [
    { key: 'titulo', etiqueta: 'Encuesta', tipo: 'texto', getValue: (s) => `${s.title} ${s.description || ''}` },
    {
      key: 'canal', etiqueta: 'Llega por', tipo: 'valores', orden: ['APP', 'ENLACE'], vacio: 'Ninguno',
      getValues: (s) => [
        ...((s._count?.recipients ?? 0) > 0 ? [{ valor: 'APP', etiqueta: 'App (con destinatarios)' }] : []),
        ...(s.publicEnabled ? [{ valor: 'ENLACE', etiqueta: 'Enlace público' }] : []),
      ],
    },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['PUBLISHED', 'CLOSED', 'DRAFT'],
      getValues: (s) => ({ valor: s.status, etiqueta: STATUS_LABEL[s.status] ?? s.status }),
    },
    { key: 'respuestas', etiqueta: 'Respuestas', tipo: 'numero', getValue: (s) => s._count?.responses ?? 0, formato: (n) => String(n) },
    { key: 'creada', etiqueta: 'Creada el', tipo: 'fecha', getValue: (s) => s.createdAt },
    { key: 'creador', etiqueta: 'Creada por', tipo: 'valores', vacio: 'Sin dato', getValues: (s) => (s.creator ? { valor: String(s.creator.id), etiqueta: s.creator.fullName } : []) },
  ]);
  const filtradas = cf.filas.filter((s) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return (
      s.title.toLowerCase().includes(term) ||
      (s.description || '').toLowerCase().includes(term)
    );
  });
  const hayFiltros = Boolean(search) || cf.hayFiltros;
  const limpiarTodo = () => { setSearch(''); cf.limpiar(); };

  const { filas: filasOrdenadas, thProps, ordenDe } = useSortableTable(
    filtradas,
    {
      titulo: (s) => s.title,
      canal: (s) => (s.publicEnabled ? 'Enlace' : (s._count?.recipients ?? 0) > 0 ? 'App' : ''),
      estado: (s) => STATUS_LABEL[s.status],
      respuestas: (s) => s._count?.responses ?? 0,
      creada: (s) => new Date(s.createdAt).getTime(),
      creador: (s) => s.creator?.fullName ?? '',
    },
    'titulo',
  );

  if (!canManage) return null;
  // Las acciones de una encuesta: las usan la tabla (escritorio) y las tarjetas (celular).
  const accionesDe = (s: Survey) => [
                  {
                    label: 'Editar encuesta',
                    icon: <Pencil size={14} />,
                    hint: s.status === 'DRAFT'
                      ? 'Cambia preguntas, destinatarios o enlace'
                      : 'Los cambios aplican a quien responda desde ahora',
                    onClick: () => setEditId(s.id),
                  },
                  ...(s.status === 'DRAFT'
                    ? [{
                        label: 'Publicar encuesta',
                        icon: <Send size={14} />,
                        hint: 'Recién ahí empieza a recibir respuestas',
                        onClick: () => publicar(s),
                      }]
                    : []),
                  ...(s.publicEnabled && s.publicToken
                    ? [{
                        label: 'Copiar enlace público',
                        icon: <Copy size={14} />,
                        hint: 'Para compartirlo con quien no tiene cuenta',
                        onClick: () => copiarEnlace(s),
                      }]
                    : []),
                  ...(s.status === 'PUBLISHED'
                    ? [{
                        label: s.publicEnabled ? 'Desactivar enlace público' : 'Activar enlace público',
                        icon: <LinkIcon size={14} />,
                        hint: s.publicEnabled
                          ? 'Quien ya lo tenga dejará de poder responder'
                          : 'Permite responder sin cuenta ni contraseña',
                        onClick: () => cambiarEnlace(s, !s.publicEnabled),
                      }]
                    : []),
                  ...(s.status === 'PUBLISHED'
                    ? [{
                        label: 'Cerrar encuesta',
                        icon: <Lock size={14} />,
                        hint: 'Deja de aceptar respuestas, conserva las recibidas',
                        onClick: () => handleClose(s),
                      }]
                    : []),
                  ...(s.status === 'CLOSED'
                    ? [{
                        label: 'Volver a abrir',
                        icon: <Unlock size={14} />,
                        hint: 'Vuelve a aceptar respuestas. Las ya recibidas se quedan',
                        onClick: () => { setCerrarError(''); setConfirmandoReabrir(s); },
                      }]
                    : []),
                  ...((s._count?.responses ?? 0) === 0
                    ? [{
                        label: 'Eliminar encuesta',
                        icon: <Trash2 size={14} />,
                        danger: true,
                        onClick: () => handleDelete(s),
                      }]
                    : []),
  ];

  // Contenido de cada columna elegible de la tabla.
  // Canal de la encuesta: antes la URL completa del enlace se imprimía dentro del título y partía la fila en varias
  // líneas. Aquí es una insignia; la URL se copia desde el menú de acciones. «App» cuenta solo a los destinatarios
  // asignados (x / y); el enlace público no tiene total, así que va aparte.
  const celdaEncuesta = (k: string, s: Survey) => {
    const conApp = (s._count?.recipients ?? 0) > 0;
    if (k === 'canal') {
      return (
        <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
          {conApp && (
            <span className="status-badge" style={{ background: '#e2e8f0', color: '#475569', fontSize: '0.7rem' }}>App</span>
          )}
          {s.publicEnabled && (
            <span
              className="status-badge"
              style={{ background: '#bee3f8', color: '#2b6cb0', fontSize: '0.7rem', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
              title={s.publicToken ? buildPublicSurveyUrl(s.publicToken) : undefined}
            >
              <Link2 size={11} /> Enlace
            </span>
          )}
          {!conApp && !s.publicEnabled && <span style={{ fontSize: '0.75rem', color: '#a0aec0' }}>—</span>}
        </div>
      );
    }
    if (k === 'estado') {
      return (
        <span className="status-badge" style={{ background: STATUS_COLOR[s.status].bg, color: STATUS_COLOR[s.status].fg }}>
          {STATUS_LABEL[s.status]}
        </span>
      );
    }
    if (k === 'respuestas') {
      return (
        <>
          {conApp && <div>App: {s.recipientsResponded ?? 0} / {s._count?.recipients}</div>}
          {s.publicEnabled && <div>Enlace: {s.publicResponses ?? 0}</div>}
          {!conApp && !s.publicEnabled && '—'}
        </>
      );
    }
    if (k === 'creada') return new Date(s.createdAt).toLocaleDateString('es-EC');
    if (k === 'creador') return s.creator?.fullName ?? '—';
    return null;
  };

  if (loading) return <div className="loading-state">Cargando encuestas...</div>;

  return (
    <div className="page-container">
      <RrhhPageHeader
        title="Gestionar encuestas"
        description="Crea encuestas y envíalas a empleados con cuenta en la app, a un enlace público que responde cualquiera sin iniciar sesión (proveedores, clientes, postulantes), o a los dos a la vez."
        actions={
          <button className="auth-btn" onClick={() => setShowBuilder(true)}>
            <Plus size={16} /> Nueva encuesta
          </button>
        }
      />

      {/* Un solo carril de avisos: antes eran cuatro bloques independientes
          apilados uno bajo otro, que empujaban la tabla hacia abajo. */}
      {enlaceMsg && (
        <div style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem', wordBreak: 'break-all' }}>{enlaceMsg}</div>
      )}
      {(enlaceError || cerrarError || eliminarError) && (
        <div
          ref={cerrarError ? cerrarErrorRef : eliminarError ? eliminarErrorRef : undefined}
          style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}
        >
          {enlaceError || cerrarError || eliminarError}
        </div>
      )}

      <div className="admin-section">
        {/* Mismo patrón de barra estable que Guardias: filtros a la izquierda,
            acciones fijas a la derecha (ver LAYOUT ESTABLE en styles.css). */}
        <div className="filter-bar" style={{ marginBottom: '16px', alignItems: 'center' }}>
          <div className="filter-bar-fields">
            <input
              type="text"
              placeholder="Buscar por título o descripción..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ flex: '1 1 200px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.9rem' }}
            />
          </div>
          <div className="filter-bar-actions">
            <ColumnPickerMenu
              columns={COLUMNAS_ENCUESTA}
              visible={columnPrefs.visible}
              pinned={columnPrefs.pinned}
              maxPinned={columnPrefs.maxPinned}
              fixedLabel="Encuesta"
              onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
            />
            <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
            <span style={{ fontSize: '0.78rem', color: '#718096', whiteSpace: 'nowrap' }}>
              {filtradas.length} de {surveys.length}
            </span>
          </div>
        </div>

        <ChipsFiltros cf={cf} />

        {surveys.length === 0 ? (
          <div className="empty-state">No hay encuestas creadas todavía.</div>
        ) : (
          <>
          <div className="tasks-table-wrapper solo-escritorio">
            <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th {...thProps('titulo')} style={{ width: 340 }}>Encuesta <ColumnFilter cf={cf} col="titulo" orden={ordenDe('titulo')} /></th>
                  {columnasVisibles.map((k) => (
                    <th key={k} {...thProps(k)} style={{ width: ANCHO_ENCUESTA[k] }}>
                      {COLUMNAS_ENCUESTA.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={ordenDe(k)} />
                    </th>
                  ))}
                  <th className="col-acciones col-acciones--ancha"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filasOrdenadas.length === 0 && (
                  <FilaSinResultados columnas={columnasVisibles.length + 2} mensaje="Ninguna encuesta coincide con estos filtros." onLimpiar={limpiarTodo} />
                )}
                {filasOrdenadas.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{s.title}</div>
                      {s.description && <div style={{ fontSize: '0.78rem', color: '#718096' }}>{s.description}</div>}
                    </td>
                    {columnasVisibles.map((k) => <td key={k} style={k === 'respuestas' ? { fontSize: '0.8rem', lineHeight: 1.5 } : undefined}>{celdaEncuesta(k, s)}</td>)}
                    {/* Solo la acción principal queda a la vista; el resto
                        vive en el menú. Antes había hasta cinco botones
                        sueltos por fila y no se distinguía cuál era cuál. */}
                    <td className="col-acciones col-acciones--ancha">
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end', alignItems: 'center' }}>
                        <button className="btn-secondary" style={{ padding: '6px 10px', display: 'flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' }} onClick={() => setResultsId(s.id)}>
                          <BarChart3 size={14} /> Resultados
                        </button>
                        <RowActionsMenu
                          label={`Más acciones de "${s.title}"`}
                          actions={accionesDe(s)}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* Celular: cada encuesta es una tarjeta con su estado, sus respuestas y «Resultados». */}
          <div className="tarjetas-movil solo-movil">
            {filasOrdenadas.length === 0 && <div className="tarjeta-movil-vacia">Ninguna encuesta coincide con estos filtros.</div>}
            {filasOrdenadas.map((s) => (
              <div key={s.id} className="tarjeta-movil">
                <div className="tarjeta-movil-cab">
                  <div className="tarjeta-movil-titulo">{s.title}</div>
                  <RowActionsMenu label={`Más acciones de "${s.title}"`} actions={accionesDe(s)} />
                </div>
                {s.description && <div className="tarjeta-movil-sub">{s.description}</div>}
                <div className="tarjeta-movil-fichas">
                  <span className="status-badge" style={{ background: STATUS_COLOR[s.status].bg, color: STATUS_COLOR[s.status].fg }}>{STATUS_LABEL[s.status]}</span>
                  {(s._count?.recipients ?? 0) > 0 && <span className="status-badge" style={{ background: '#e2e8f0', color: '#475569', fontSize: '0.7rem' }}>App</span>}
                  {s.publicEnabled && <span className="status-badge" style={{ background: '#bee3f8', color: '#2b6cb0', fontSize: '0.7rem', display: 'inline-flex', alignItems: 'center', gap: '3px' }}><Link2 size={11} /> Enlace</span>}
                </div>
                <dl className="tarjeta-movil-datos">
                  {(s._count?.recipients ?? 0) > 0 && <><dt>Por la app</dt><dd>{s.recipientsResponded ?? 0} de {s._count?.recipients}</dd></>}
                  {s.publicEnabled && <><dt>Por enlace</dt><dd>{s.publicResponses ?? 0}</dd></>}
                </dl>
                <div className="tarjeta-movil-acciones">
                  <button className="btn-secondary" style={{ padding: '8px 12px', display: 'flex', alignItems: 'center', gap: '4px' }} onClick={() => setResultsId(s.id)}>
                    <BarChart3 size={14} /> Resultados
                  </button>
                </div>
              </div>
            ))}
          </div>
          </>
        )}
      </div>

      {showBuilder && <SurveyBuilderModal onClose={() => setShowBuilder(false)} onCreated={load} />}
      {editId !== null && <SurveyBuilderModal surveyId={editId} onClose={() => setEditId(null)} onCreated={load} />}
      {resultsId !== null && <SurveyResultsModal surveyId={resultsId} onClose={() => setResultsId(null)} onChanged={load} />}

      {confirmandoCerrar && (
        <ConfirmDialog
          title="Cerrar encuesta"
          message={`¿Cerrar la encuesta "${confirmandoCerrar.title}"? Ya no aceptará más respuestas.`}
          confirmLabel="Sí, cerrar"
          onConfirm={confirmarCerrar}
          onCancel={() => setConfirmandoCerrar(null)}
        />
      )}

      {confirmandoReabrir && (
        <ConfirmDialog
          title="Volver a abrir"
          message={`¿Volver a abrir la encuesta "${confirmandoReabrir.title}"? Aceptará respuestas otra vez. Las que ya llegaron se conservan, y quien ya respondió no puede hacerlo de nuevo.`}
          confirmLabel="Sí, abrir"
          onConfirm={confirmarReabrir}
          onCancel={() => setConfirmandoReabrir(null)}
        />
      )}

      {confirmandoEliminar && (
        <ConfirmDialog
          title="Eliminar encuesta"
          message={`¿Eliminar la encuesta "${confirmandoEliminar.title}"?`}
          confirmLabel="Sí, eliminar"
          danger
          onConfirm={confirmarEliminar}
          onCancel={() => setConfirmandoEliminar(null)}
        />
      )}
    </div>
  );
}
