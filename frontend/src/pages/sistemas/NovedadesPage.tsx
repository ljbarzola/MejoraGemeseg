import { useEffect, useRef, useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import RowActionsMenu from '../../components/common/RowActionsMenu';
import { usePermissions } from '../../hooks/usePermissions';
import PageHeader from '../../components/common/PageHeader';
import {
  getNovedades,
  getSeccionesNovedad,
  previewNovedad,
  type DestinatarioNovedad,
  type ExcluidoNovedad,
  publicarNovedad,
  editarNovedad,
  eliminarNovedad,
  type NovedadApp,
} from '../../services/sistemas.service';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useSortableTable } from '../../hooks/useSortableTable';

export default function NovedadesPage() {
  const [novedades, setNovedades] = useState<NovedadApp[]>([]);
  const [secciones, setSecciones] = useState<{ key: string; label: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [detalle, setDetalle] = useState<NovedadApp | null>(null);
  const [editando, setEditando] = useState<NovedadApp | null>(null);
  const [borrando, setBorrando] = useState<NovedadApp | null>(null);
  const { canWrite } = usePermissions();
  const puedeEscribir = canWrite('SISTEMAS');

  const borrar = async (n: NovedadApp) => {
    setBorrando(null);
    try {
      await eliminarNovedad(n.id);
      setError('');
      load();
    } catch (err: any) {
      console.error(err);
      setError(err.response?.data?.message || 'No se pudo eliminar la novedad.');
    }
  };

  const tablaRef = useResizableColumns('sistemas-novedades');
  const labelDe = (key: string) => secciones.find((s) => s.key === key)?.label || key;
  // Los filtros viven en la cabecera de cada columna. Una novedad puede avisar de varios módulos a la vez.
  const cf = useColumnFilters<NovedadApp>(novedades, [
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', getValue: (n) => n.createdAt },
    { key: 'titulo', etiqueta: 'Novedad', tipo: 'texto', getValue: (n) => `${n.titulo} ${n.descripcion}` },
    {
      key: 'modulos', etiqueta: 'Módulos', tipo: 'valores', vacio: 'Sin módulo',
      getValues: (n) => n.secciones.map((s) => ({ valor: s, etiqueta: labelDe(s) })),
    },
    { key: 'autor', etiqueta: 'Publicada por', tipo: 'valores', vacio: 'Sin dato', getValues: (n) => n.createdByNombre },
    { key: 'destinatarios', etiqueta: 'Recibieron', tipo: 'numero', getValue: (n) => n.destinatarios, formato: (n) => String(n) },
  ]);
  const { filas, thProps, ordenDe } = useSortableTable(
    cf.filas,
    {
      fecha: (n) => new Date(n.createdAt).getTime(),
      titulo: (n) => n.titulo,
      modulos: (n) => n.secciones.map(labelDe).join(', '),
      autor: (n) => n.createdByNombre,
      destinatarios: (n) => n.destinatarios,
    },
    'fecha',
    'desc',
  );

  const load = () => {
    setLoading(true);
    Promise.all([getNovedades(), getSeccionesNovedad()])
      .then(([n, s]) => {
        setNovedades(n);
        setSecciones(s);
      })
      .catch((err: any) => setError(err.response?.data?.message || 'No se pudieron cargar las novedades.'))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Sistemas"
        title="Novedades de la app"
        description="Avisa de un cambio en la app. Llega como notificación en la app (no por correo) a quienes tienen acceso a los módulos que elijas."
        actions={
          puedeEscribir && (
            <button className="auth-btn" onClick={() => setShowForm(true)} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Plus size={16} /> Nueva novedad
            </button>
          )
        }
      />

      {error && <div className="form-error" style={{ marginBottom: '14px' }}>{error}</div>}

      {loading ? (
        <div className="loading-state">Cargando novedades...</div>
      ) : novedades.length === 0 ? (
        <div className="admin-section">
          <div className="empty-state">Todavía no se ha publicado ninguna novedad.</div>
        </div>
      ) : (
        <>
        <div className="filter-bar">
          <div className="filter-bar-fields" />
          <div className="filter-bar-actions">
            <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />
          </div>
        </div>
        <ChipsFiltros cf={cf} />
        <div className="admin-section">
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaRef}>
              <thead>
                <tr>
                  <th {...thProps('fecha')}>Fecha <ColumnFilter cf={cf} col="fecha" orden={ordenDe('fecha')} /></th>
                  <th {...thProps('titulo')}>Novedad <ColumnFilter cf={cf} col="titulo" orden={ordenDe('titulo')} /></th>
                  <th {...thProps('modulos')}>Módulos <ColumnFilter cf={cf} col="modulos" orden={ordenDe('modulos')} /></th>
                  <th {...thProps('autor')}>Publicada por <ColumnFilter cf={cf} col="autor" orden={ordenDe('autor')} /></th>
                  <th {...thProps('destinatarios')}>Recibieron <ColumnFilter cf={cf} col="destinatarios" orden={ordenDe('destinatarios')} /></th>
                  {puedeEscribir && <th className="col-acciones" style={{ width: 70 }}><span className="visually-hidden">Acciones</span></th>}
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados columnas={puedeEscribir ? 6 : 5} mensaje="No hay novedades que coincidan con los filtros." onLimpiar={cf.limpiar} />
                )}
                {filas.map((n) => (
                  <tr key={n.id} onClick={() => setDetalle(n)} style={{ cursor: 'pointer' }}>
                    <td>{new Date(n.createdAt).toLocaleString('es-EC')}</td>
                    <td>
                      <button type="button" className="enlace-tabla" style={{ background: 'none', border: 0, padding: 0, font: 'inherit', fontWeight: 700, textAlign: 'left', cursor: 'pointer' }} onClick={(e) => { e.stopPropagation(); setDetalle(n); }}>
                        {n.titulo}
                      </button>
                    </td>
                    <td>{n.secciones.map(labelDe).join(', ')}</td>
                    <td>{n.createdByNombre}</td>
                    <td>{n.destinatarios}</td>
                    {puedeEscribir && (
                      <td className="col-acciones" onClick={(e) => e.stopPropagation()}>
                        <RowActionsMenu
                          label={`Acciones de ${n.titulo}`}
                          actions={[
                            { label: 'Editar', icon: <Pencil size={16} />, onClick: () => setEditando(n) },
                            { label: 'Eliminar', icon: <Trash2 size={16} />, danger: true, onClick: () => setBorrando(n) },
                          ]}
                        />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        </>
      )}

      {detalle && (
        <div className="modal-overlay" onClick={() => setDetalle(null)}>
          <div className="modal modal-ventas-md" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{detalle.titulo}</h3>
              <button className="modal-close" onClick={() => setDetalle(null)} aria-label="Cerrar"><X size={16} /></button>
            </div>
            <div className="modal-body">
              <div style={{ fontSize: '0.82rem', color: '#718096', marginBottom: 12 }}>
                {new Date(detalle.createdAt).toLocaleString('es-EC')} · Publicada por {detalle.createdByNombre} · La recibieron {detalle.destinatarios} {detalle.destinatarios === 1 ? 'persona' : 'personas'}
              </div>
              <div style={{ fontSize: '0.9rem', color: '#2d3748', whiteSpace: 'pre-wrap', lineHeight: 1.55, overflowWrap: 'anywhere' }}>{detalle.descripcion}</div>
              <div style={{ marginTop: 14, display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {detalle.secciones.map((k) => <span key={k} className="agent-scope-badge">{labelDe(k)}</span>)}
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setDetalle(null)}>Cerrar</button>
            </div>
          </div>
        </div>
      )}

      {(showForm || editando) && (
        <NovedadModal
          secciones={secciones}
          novedad={editando ?? undefined}
          onClose={() => { setShowForm(false); setEditando(null); }}
          onPublished={() => {
            setShowForm(false);
            setEditando(null);
            load();
          }}
        />
      )}

      {borrando && (
        <ConfirmDialog
          title="Eliminar novedad"
          message={`«${borrando.titulo}» sale de esta lista y no se puede recuperar. Los avisos que ya llegaron a la campana no se quitan.`}
          confirmLabel="Eliminar"
          onConfirm={() => borrar(borrando)}
          onCancel={() => setBorrando(null)}
        />
      )}
    </div>
  );
}

function NovedadModal({ secciones, novedad, onClose, onPublished }: {
  /** Con una novedad se corrige (no se vuelve a avisar); sin ella se publica una nueva. */
  novedad?: NovedadApp;
  secciones: { key: string; label: string }[];
  onClose: () => void;
  onPublished: () => void;
}) {
  const [titulo, setTitulo] = useState(novedad?.titulo ?? '');
  const [descripcion, setDescripcion] = useState(novedad?.descripcion ?? '');
  const [elegidas, setElegidas] = useState<string[]>(novedad?.secciones ?? []);
  const [personas, setPersonas] = useState<DestinatarioNovedad[] | null>(null);
  const [noRecibiran, setNoRecibiran] = useState<ExcluidoNovedad[]>([]);
  const destinatarios = personas ? personas.length : null;
  const [confirmando, setConfirmando] = useState(false);
  const [publicando, setPublicando] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  // El aviso de error vive dentro de un modal con scroll: hay que llevarlo a la vista.
  const mostrarError = (msg: string) => {
    setError(msg);
    setTimeout(() => errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
  };

  const toggle = (key: string) =>
    setElegidas((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));

  // Cuántas personas lo recibirían con los módulos marcados.
  useEffect(() => {
    if (novedad || elegidas.length === 0) {
      setPersonas(null);
      setNoRecibiran([]);
      return;
    }
    let vigente = true;
    setPersonas(null);
    previewNovedad(elegidas)
      .then((r) => { if (vigente) { setPersonas(r.personas); setNoRecibiran(r.noRecibiran ?? []); } })
      .catch(() => { if (vigente) setPersonas(null); });
    return () => {
      vigente = false;
    };
  }, [elegidas, novedad]);

  const handlePublicar = async () => {
    setConfirmando(false);
    setPublicando(true);
    setError('');
    try {
      await publicarNovedad({ titulo: titulo.trim(), descripcion: descripcion.trim(), secciones: elegidas });
      onPublished();
    } catch (err: any) {
      mostrarError(err.response?.data?.message || 'No se pudo publicar la novedad.');
    } finally {
      setPublicando(false);
    }
  };

  const guardar = async () => {
    if (!novedad) return;
    setPublicando(true);
    setError('');
    try {
      await editarNovedad(novedad.id, { titulo: titulo.trim(), descripcion: descripcion.trim(), secciones: elegidas });
      onPublished();
    } catch (err: any) {
      console.error(err);
      mostrarError(err.response?.data?.message || 'No se pudo guardar la novedad.');
    } finally {
      setPublicando(false);
    }
  };

  const completo = titulo.trim() && descripcion.trim() && elegidas.length > 0;

  // El diálogo de confirmar es HERMANO del fondo de esta ventana, no hijo: si fuera hijo en el DOM, un clic en
  // su fondo oscuro burbujearía hasta el `onClick={onClose}` de abajo y cerraría también esta ventana.
  return (
    <>
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '520px' }}>
        <div className="modal-header">
          <h3>{novedad ? 'Editar novedad' : 'Nueva novedad'}</h3>
          <button className="modal-close" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          {error && <div ref={errorRef} className="form-error" style={{ marginBottom: '10px' }}>{error}</div>}

          <label style={{ display: 'block', marginBottom: '12px', fontSize: '0.85rem', fontWeight: 600, color: '#4a5568' }}>
            Título
            <input
              type="text"
              value={titulo}
              maxLength={150}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Ej. Nuevo filtro de fechas en Clientes"
              style={{ display: 'block', width: '100%', marginTop: '6px', padding: '10px', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '0.88rem', boxSizing: 'border-box' }}
            />
          </label>

          <label style={{ display: 'block', marginBottom: '12px', fontSize: '0.85rem', fontWeight: 600, color: '#4a5568' }}>
            Qué cambió
            <textarea
              value={descripcion}
              maxLength={1000}
              rows={4}
              onChange={(e) => setDescripcion(e.target.value)}
              placeholder="Explica el cambio con palabras simples, como lo leería quien usa el módulo."
              style={{ display: 'block', width: '100%', marginTop: '6px', padding: '10px', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '0.88rem', boxSizing: 'border-box', resize: 'vertical' }}
            />
          </label>

          <div style={{ fontSize: '0.85rem', fontWeight: 600, color: '#4a5568', marginBottom: '6px' }}>
            Módulos afectados
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '6px', marginBottom: '12px' }}>
            {secciones.map((s) => (
              <label key={s.key} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem' }}>
                <input type="checkbox" checked={elegidas.includes(s.key)} onChange={() => toggle(s.key)} />
                {s.label}
              </label>
            ))}
          </div>

          <p style={{ fontSize: '0.82rem', color: '#718096', margin: '0 0 8px' }}>
            {novedad
              ? 'Se corrige lo que se ve en esta lista. No se vuelve a avisar y los avisos que ya llegaron no cambian.'
              : elegidas.length === 0
              ? 'Marca al menos un módulo para ver a cuántas personas llegará.'
              : destinatarios === null
                ? 'Calculando destinatarios...'
                : `Llegará a ${destinatarios} ${destinatarios === 1 ? 'persona' : 'personas'} (sin contarte a ti):`}
          </p>

          {personas && personas.length > 0 && (
            <ul
              style={{
                listStyle: 'none', margin: '0 0 14px', padding: '6px 10px', maxHeight: '180px',
                overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '8px',
              }}
            >
              {personas.map((p) => (
                <li
                  key={p.id}
                  style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', padding: '4px 0', fontSize: '0.82rem', borderBottom: '1px solid #f1f5f9' }}
                >
                  <span>
                    <strong style={{ color: '#2d3748' }}>{p.nombre}</strong>
                    <span style={{ color: '#718096' }}> · {p.email}</span>
                  </span>
                  <span style={{ color: '#94a3b8', whiteSpace: 'nowrap' }}>{p.empresa || 'Sin empresa'}</span>
                </li>
              ))}
            </ul>
          )}
          {noRecibiran.length > 0 && (
            <details style={{ margin: '0 0 14px', fontSize: '0.82rem' }}>
              <summary style={{ cursor: 'pointer', color: '#718096' }}>
                No la recibirán ({noRecibiran.length}) — ver por qué
              </summary>
              <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: '6px 10px', maxHeight: '150px', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '8px' }}>
                {noRecibiran.map((p) => (
                  <li key={p.id} style={{ padding: '4px 0', borderBottom: '1px solid #f1f5f9' }}>
                    <strong style={{ color: '#2d3748' }}>{p.nombre}</strong>
                    <span style={{ color: '#718096' }}> · {p.email}{p.empresa ? ` · ${p.empresa}` : ''}</span>
                    <div style={{ color: '#c05621' }}>{p.motivo}</div>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {personas && personas.length === 0 && (
            <p style={{ fontSize: '0.82rem', color: '#c05621', margin: '0 0 14px' }}>
              Nadie tiene acceso a los módulos marcados, así que no se puede publicar.
            </p>
          )}

          <div style={{ display: 'flex', gap: '8px' }}>
            <button className="btn-secondary" onClick={onClose} style={{ flex: 1 }}>Cancelar</button>
            <button
              className="auth-btn"
              onClick={() => (novedad ? guardar() : setConfirmando(true))}
              disabled={!completo || publicando || destinatarios === 0}
              style={{ flex: 1 }}
            >
              {novedad ? (publicando ? 'Guardando...' : 'Guardar cambios') : publicando ? 'Publicando...' : 'Publicar'}
            </button>
          </div>
        </div>
      </div>
    </div>

      {confirmando && (
        <ConfirmDialog
          title="Publicar novedad"
          message={`Se enviará una notificación a ${destinatarios ?? 0} ${destinatarios === 1 ? 'persona' : 'personas'}. No se puede deshacer.`}
          confirmLabel="Publicar"
          onConfirm={handlePublicar}
          onCancel={() => setConfirmando(false)}
        />
      )}
    </>
  );
}
