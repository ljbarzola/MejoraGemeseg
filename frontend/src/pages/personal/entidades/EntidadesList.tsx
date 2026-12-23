import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Plus, Pencil, Trash2, X, Building2, Check, GitMerge, AlertTriangle, Link2, ExternalLink } from 'lucide-react';
import { getUser } from '../../../services/auth.service';
import CedulaMergeModal from './CedulaMergeModal';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import FormModal from '../../../components/common/FormModal';
import RrhhPageHeader from '../../../components/personal/RrhhPageHeader';
import { DuracionRequisitoField, RequisitoRow } from '../../../components/personal/RequisitosGenerales';
import {
  getEntidades,
  enlazarEntidad,
  getEntidadesCpParaEnlazar,
  updateEntidad,
  deleteEntidad,
  getRequisitos,
  createRequisito,
  updateRequisito,
  deleteRequisito,
  type Entidad,
  type EntidadCpOpcion,
  type EntidadTipo,
  type RequisitoDocumento,
  type DuracionUnidad,
} from '../../../services/entidades.service';
import { usePerm } from '../../../contexts/PermissionsContext';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../../../components/common/FiltrarOrdenarMovil';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import AvisoCorto from '../../../components/personal/AvisoCorto';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useEsCelular } from '../../../hooks/useEsCelular';
import '../../../styles/lista-tarjetas.css';
import { filtroDeValores } from '../../../utils/columnFilters';

const CLAVE_TABLA = 'rrhh-entidades';
const COLUMNAS = [
  { key: 'catalogo', label: 'Catálogo' },
  { key: 'tipo', label: 'Tipo' },
  { key: 'estado', label: 'Estado' },
  { key: 'requisitos', label: 'Requisitos específicos' },
];
const COLUMNAS_POR_DEFECTO = ['catalogo', 'tipo', 'estado', 'requisitos'];
const ANCHO_COLUMNA: Record<string, number> = { catalogo: 185, tipo: 110, estado: 120, requisitos: 225 };

const TIPO_LABEL: Record<EntidadTipo, string> = { PUBLICA: 'Pública', PRIVADA: 'Privada' };
const TIPO_COLOR: Record<EntidadTipo, { bg: string; fg: string }> = {
  PUBLICA: { bg: '#bfdbfe', fg: '#1d4ed8' },
  PRIVADA: { bg: '#e9d8fd', fg: '#6b46c1' },
};


export default function EntidadesList() {
  const navigate = useNavigate();
  const location = useLocation();
  const esCelular = useEsCelular();
  const { canWrite, canView } = usePerm();
  const canEdit = canWrite('RRHH');
  // El botón lleva a Contratación Pública: sin acceso ahí la ruta lo rechaza.
  const puedeIrACP = canView('CONTRATACION_PUBLICA');
  const isAdmin = getUser()?.role === 'ADMIN';
  const [showMergeModal, setShowMergeModal] = useState(false);

  const [entidades, setEntidades] = useState<Entidad[]>([]);
  const [requisitos, setRequisitos] = useState<RequisitoDocumento[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Cambiar estado activo/inactivo de una entidad
  const [toggleActivoError, setToggleActivoError] = useState('');
  const toggleActivoErrorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (toggleActivoError) toggleActivoErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [toggleActivoError]);

  // Eliminar entidad
  const [confirmandoEliminarEntidad, setConfirmandoEliminarEntidad] = useState<Entidad | null>(null);
  const [eliminarEntidadError, setEliminarEntidadError] = useState('');
  const eliminarEntidadErrorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (eliminarEntidadError) eliminarEntidadErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [eliminarEntidadError]);

  // Quitar requisito (específico de entidad o de nivel general)
  const [confirmandoQuitarRequisito, setConfirmandoQuitarRequisito] = useState<number | null>(null);
  const [quitarRequisitoError, setQuitarRequisitoError] = useState('');
  const quitarRequisitoErrorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (quitarRequisitoError) quitarRequisitoErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [quitarRequisitoError]);

  // Modal crear/editar entidad
  const [showEntidadModal, setShowEntidadModal] = useState(false);
  const [editingEntidad, setEditingEntidad] = useState<Entidad | null>(null);
  const [formNombre, setFormNombre] = useState('');
  const [formTipo, setFormTipo] = useState<EntidadTipo>('PRIVADA');
  const [savingEntidad, setSavingEntidad] = useState(false);
  const [entidadError, setEntidadError] = useState('');

  // Enlazar una entidad vieja de RRHH con una de Contratación Pública (catálogo único)
  const [enlazando, setEnlazando] = useState<Entidad | null>(null);
  const [opcionesCp, setOpcionesCp] = useState<EntidadCpOpcion[]>([]);
  const [cpElegida, setCpElegida] = useState('');
  const [enlazandoError, setEnlazandoError] = useState('');
  const [guardandoEnlace, setGuardandoEnlace] = useState(false);

  // Panel de requisitos específicos de una entidad
  const [detailEntidad, setDetailEntidad] = useState<Entidad | null>(null);
  const [editingReqId, setEditingReqId] = useState<number | null>(null);
  const [nuevoReqNombre, setNuevoReqNombre] = useState('');
  const [nuevoReqDuracionValor, setNuevoReqDuracionValor] = useState('');
  const [nuevoReqDuracionUnidad, setNuevoReqDuracionUnidad] = useState<DuracionUnidad>('MESES');
  const [savingReq, setSavingReq] = useState(false);
  const [reqError, setReqError] = useState('');

  const load = () => {
    setLoading(true);
    setError('');
    Promise.all([getEntidades(), getRequisitos()])
      .then(([e, r]) => {
        setEntidades(e || []);
        setRequisitos(r || []);
      })
      .catch((err: any) => setError(err.response?.data?.message || 'No se pudieron cargar las entidades.'))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const requisitosPorEntidad = useMemo(() => {
    const map = new Map<number, RequisitoDocumento[]>();
    requisitos
      .filter((r) => r.aplicaA === 'ENTIDAD' && r.entidadId != null)
      .forEach((r) => {
        const list = map.get(r.entidadId!) || [];
        list.push(r);
        map.set(r.entidadId!, list);
      });
    return map;
  }, [requisitos]);

  // Los filtros viven en la cabecera de cada columna (useColumnFilters). Igual que antes, la tabla abre mostrando
  // solo las entidades activas: el filtro «Estado: Activa» reemplaza al botón «Mostrar inactivas».
  const cf = useColumnFilters<Entidad>(entidades, [
    { key: 'nombre', etiqueta: 'Entidad', tipo: 'texto', getValue: (e) => e.nombre },
    {
      key: 'catalogo', etiqueta: 'Catálogo', tipo: 'valores', orden: ['CP', 'SIN_ENLAZAR'],
      getValues: (e) => (e.enlazada === false ? { valor: 'SIN_ENLAZAR', etiqueta: 'Sin enlazar' } : { valor: 'CP', etiqueta: 'Contratación Pública' }),
    },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: ['PUBLICA', 'PRIVADA'], getValues: (e) => ({ valor: e.tipo, etiqueta: TIPO_LABEL[e.tipo] }) },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['ACTIVA', 'INACTIVA'],
      getValues: (e) => (e.activo ? { valor: 'ACTIVA', etiqueta: 'Activa' } : { valor: 'INACTIVA', etiqueta: 'Inactiva' }),
    },
    { key: 'requisitos', etiqueta: 'Requisitos específicos', tipo: 'numero', getValue: (e) => requisitosPorEntidad.get(e.id)?.length || 0, formato: (n) => String(n) },
  ], { inicial: { estado: filtroDeValores(['ACTIVA']) } });
  // Columnas a gusto de cada persona: «Entidad» va primero y las acciones al final.
  const columnPrefs = useColumnPreferences(CLAVE_TABLA, COLUMNAS_POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns(CLAVE_TABLA, ['nombre', ...visibles, 'acciones']);
  const [busqueda, setBusqueda] = useState('');
  const textoBusqueda = busqueda.trim().toLowerCase();
  // En el celular las 80 tarjetas hacían una página de ~19.000 px: se muestran de 15 en 15.
  const [verHasta, setVerHasta] = useState(15);
  useEffect(() => { setVerHasta(15); }, [busqueda]);
  const visibleEntidades = textoBusqueda ? cf.filas.filter((e) => e.nombre.toLowerCase().includes(textoBusqueda)) : cf.filas;
  const limpiarTodo = () => { cf.limpiar(); setBusqueda(''); };

  const resetEntidadForm = () => {
    setFormNombre('');
    setFormTipo('PRIVADA');
    setEntidadError('');
  };

  const abrirEnlazar = (e: Entidad) => {
    setEnlazando(e);
    setCpElegida('');
    setEnlazandoError('');
    getEntidadesCpParaEnlazar()
      .then((o) => setOpcionesCp(Array.isArray(o) ? o : []))
      .catch((err: any) => setEnlazandoError(err.response?.data?.message || 'No se pudo cargar la lista de Contratación Pública. Cierra la ventana e inténtalo de nuevo.'));
  };

  const confirmarEnlace = async () => {
    if (!enlazando || !cpElegida) return;
    setGuardandoEnlace(true);
    setEnlazandoError('');
    try {
      await enlazarEntidad(enlazando.id, Number(cpElegida));
      setEnlazando(null);
      load();
    } catch (err: any) {
      setEnlazandoError(err.response?.data?.message || 'No se pudo enlazar la entidad. Inténtalo de nuevo.');
    } finally {
      setGuardandoEnlace(false);
    }
  };


  const openEditEntidad = (e: Entidad) => {
    setEditingEntidad(e);
    setFormNombre(e.nombre);
    setFormTipo(e.tipo);
    setEntidadError('');
    setShowEntidadModal(true);
  };

  const handleSubmitEntidad = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!formNombre.trim()) {
      setEntidadError('El nombre de la entidad es obligatorio.');
      return;
    }
    setSavingEntidad(true);
    setEntidadError('');
    try {
      if (editingEntidad) await updateEntidad(editingEntidad.id, { nombre: formNombre.trim(), tipo: formTipo });
      setShowEntidadModal(false);
      resetEntidadForm();
      load();
    } catch (err: any) {
      setEntidadError(err.response?.data?.message || 'No se pudo guardar la entidad.');
    } finally {
      setSavingEntidad(false);
    }
  };

  const handleToggleActivo = async (e: Entidad) => {
    setToggleActivoError('');
    try {
      await updateEntidad(e.id, { activo: !e.activo });
      load();
    } catch (err: any) {
      setToggleActivoError(err.response?.data?.message || 'No se pudo cambiar el estado de la entidad.');
    }
  };

  const handleDeleteEntidad = (e: Entidad) => {
    setEliminarEntidadError('');
    setConfirmandoEliminarEntidad(e);
  };

  const confirmarEliminarEntidad = async () => {
    const e = confirmandoEliminarEntidad;
    if (!e) return;
    setConfirmandoEliminarEntidad(null);
    try {
      await deleteEntidad(e.id);
      load();
    } catch (err: any) {
      setEliminarEntidadError(err.response?.data?.message || 'No se pudo eliminar la entidad.');
    }
  };

  const resetReqForm = () => {
    setEditingReqId(null);
    setNuevoReqNombre('');
    setNuevoReqDuracionValor('');
    setNuevoReqDuracionUnidad('MESES');
    setReqError('');
  };

  const startEditReq = (r: RequisitoDocumento) => {
    setEditingReqId(r.id);
    setNuevoReqNombre(r.nombre);
    setNuevoReqDuracionValor(r.duracionValor != null ? String(r.duracionValor) : '');
    setNuevoReqDuracionUnidad(r.duracionUnidad || 'MESES');
    setReqError('');
  };

  const handleAddRequisitoEntidad = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!detailEntidad) return;
    if (!nuevoReqNombre.trim()) {
      setReqError('El nombre del requisito es obligatorio.');
      return;
    }
    setSavingReq(true);
    setReqError('');
    try {
      const vence = nuevoReqDuracionValor.trim() !== '';
      const payload = {
        nombre: nuevoReqNombre.trim(),
        duracionValor: vence ? Number(nuevoReqDuracionValor) : null,
        duracionUnidad: vence ? nuevoReqDuracionUnidad : null,
        // Si no vence, la anticipación no tiene efecto (nunca avisa) — se
        // guarda el default en vez del último valor que haya quedado en el
        // formulario, para no dejar un número "fantasma" sin sentido.
      };
      if (editingReqId) {
        await updateRequisito(editingReqId, payload);
      } else {
        await createRequisito({ ...payload, aplicaA: 'ENTIDAD', entidadId: detailEntidad.id });
      }
      resetReqForm();
      load();
    } catch (err: any) {
      setReqError(err.response?.data?.message || 'No se pudo guardar el requisito.');
    } finally {
      setSavingReq(false);
    }
  };

  const handleRemoveRequisito = (id: number) => {
    setQuitarRequisitoError('');
    setConfirmandoQuitarRequisito(id);
  };

  const confirmarQuitarRequisito = async () => {
    const id = confirmandoQuitarRequisito;
    if (id == null) return;
    setConfirmandoQuitarRequisito(null);
    try {
      await deleteRequisito(id);
      if (editingReqId === id) resetReqForm();
      load();
    } catch (err: any) {
      setQuitarRequisitoError(err.response?.data?.message || 'No se pudo quitar el requisito.');
    }
  };

  // Mantiene el detalle abierto sincronizado tras crear/quitar requisitos (load() reemplaza la referencia de `entidades`).
  useEffect(() => {
    if (detailEntidad) {
      const fresh = entidades.find((e) => e.id === detailEntidad.id);
      if (fresh) setDetailEntidad(fresh);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entidades]);

  return (
    <div className="page-container">
      <RrhhPageHeader
        title="Entidades y Requisitos"
        description="Cumplimiento: las entidades donde trabajan los guardias y los documentos específicos que exige cada una."
        actions={
          isAdmin && (
            <button className="btn-secondary" onClick={() => setShowMergeModal(true)}>
              <GitMerge size={16} /> Fusionar cédulas duplicadas
            </button>
          )
        }
      />

      {error && (
        <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{error}</div>
      )}

      {toggleActivoError && (
        <div ref={toggleActivoErrorRef} style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{toggleActivoError}</div>
      )}

      {eliminarEntidadError && (
        <div ref={eliminarEntidadErrorRef} style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{eliminarEntidadError}</div>
      )}

      <AvisoCorto
        detalle={
          <>
            El nombre, el tipo y si está activa se cambian en Contratación Pública; aquí aparecen solas y en RRHH solo se agregan los <strong>documentos que exige</strong> cada entidad.
            Las marcadas <strong>«Sin enlazar»</strong> son entidades que RRHH ya tenía y no coinciden con ninguna de ese catálogo: no se perdió nada, enlázalas con su entidad para que quede un solo listado.
            Una carpeta nueva de Drive (Público o Privado) también puede crear una entidad sin enlazar.
          </>
        }
      >
        Las entidades son las mismas de Contratación Pública y Operaciones; aquí solo se agregan los documentos que exige cada una.
      </AvisoCorto>

      <div className="admin-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
          <h2 style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '1rem', fontWeight: 700, color: 'var(--azul-oscuro)', margin: 0 }}>
            <Building2 size={16} /> Catálogo de Entidades ({visibleEntidades.length})
          </h2>
          <div className="barra-lista-movil" style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              type="text"
              aria-label="Buscar entidad"
              placeholder="Buscar entidad..."
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              style={{ minWidth: '200px', padding: '8px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.85rem' }}
            />
            {!esCelular && <ColumnPickerMenu
              columns={COLUMNAS}
              visible={columnPrefs.visible}
              pinned={columnPrefs.pinned}
              maxPinned={columnPrefs.maxPinned}
              fixedLabel="Entidad"
              onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
            />}
            <FiltrarOrdenarMovil cf={cf} resultados={visibleEntidades.length} />
            <ClearFiltersButton onClear={limpiarTodo} disabled={!cf.hayFiltros && !busqueda} />
            {puedeIrACP && (
              <button className="btn-secondary" style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '6px 14px', fontSize: '0.78rem' }} onClick={() => navigate('/contratacion-publica/entidades', { state: { from: location.pathname } })} title="Las entidades nuevas se crean en Contratación Pública">
                <ExternalLink size={15} /> Crear entidad en Contratación Pública
              </button>
            )}
          </div>
        </div>

        <ChipsFiltros cf={cf} />

        {loading ? (
          <div className="loading-state">Cargando entidades...</div>
        ) : entidades.length === 0 ? (
          <div className="empty-state">
            No hay entidades. Se crean en <strong>Contratación Pública &gt; Entidades</strong> y aquí aparecen solas.
          </div>
        ) : esCelular ? (
          <div className="lista-tarjetas">
            {visibleEntidades.length === 0 && (
              <div className="empty-state">
                No hay entidades que coincidan con la búsqueda o los filtros.
                <button type="button" className="btn-secondary" onClick={limpiarTodo} style={{ marginTop: 8 }}>Limpiar</button>
              </div>
            )}
            {visibleEntidades.slice(0, verHasta).map((e) => {
              const reqCount = requisitosPorEntidad.get(e.id)?.length || 0;
              return (
                <article key={e.id} className="lista-tarjeta" style={{ opacity: e.activo ? 1 : 0.7 }}>
                  <div className="lista-tarjeta-cab">
                    <div className="lista-tarjeta-titulo">
                      <div className="lista-tarjeta-nombre">{e.nombre}</div>
                      <div className="lista-tarjeta-sub">{e.enlazada === false ? 'Sin enlazar con Contratación Pública' : 'Contratación Pública'}</div>
                    </div>
                    <span className="status-badge" style={{ background: e.activo ? '#c6f6d5' : '#fed7d7', color: e.activo ? '#276749' : '#c53030' }}>{e.activo ? 'Activa' : 'Inactiva'}</span>
                  </div>
                  <dl className="lista-tarjeta-datos">
                    <div className="lista-tarjeta-par"><dt>Tipo</dt><dd>{TIPO_LABEL[e.tipo]}</dd></div>
                    <div className="lista-tarjeta-par"><dt>Requisitos</dt><dd>{reqCount} requisito{reqCount === 1 ? '' : 's'}</dd></div>
                  </dl>
                  <div className="lista-tarjeta-acciones">
                    {canEdit && e.enlazada === false && (
                      <>
                        <button type="button" className="btn-secondary" onClick={() => abrirEnlazar(e)}><Link2 size={14} /> Enlazar</button>
                        <button type="button" className="btn-secondary" onClick={() => openEditEntidad(e)} aria-label={`Editar ${e.nombre}`}><Pencil size={14} /> Editar</button>
                        <button type="button" className="btn-secondary" style={{ color: '#c53030' }} onClick={() => handleDeleteEntidad(e)} aria-label={`Eliminar ${e.nombre}`}><Trash2 size={14} /></button>
                      </>
                    )}
                    <button type="button" className="auth-btn" onClick={() => setDetailEntidad(e)} style={{ padding: '8px 14px' }}>Requisitos</button>
                  </div>
                </article>
              );
            })}
            {visibleEntidades.length > verHasta && (
              <button type="button" className="btn-secondary" onClick={() => setVerHasta((n) => n + 15)} style={{ alignSelf: 'center' }}>
                Ver más ({visibleEntidades.length - verHasta} restantes)
              </button>
            )}
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table
              className="tasks-table resizable-table"
              ref={tablaRef}
              data-fijas={columnPrefs.fijas}
              style={{ minWidth: `${240 + visibles.reduce((t, k) => t + (ANCHO_COLUMNA[k] ?? 140), 0) + 170}px` }}
            >
              <thead>
                <tr>
                  <th style={{ width: '240px' }}>Entidad<ColumnFilter cf={cf} col="nombre" orden={cf.ordenDe('nombre')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: `${ANCHO_COLUMNA[k] ?? 140}px` }}>
                      {COLUMNAS.find((c) => c.key === k)!.label}<ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                  <th className="col-acc-fija" style={{ textAlign: 'right', width: '170px' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {visibleEntidades.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay entidades que coincidan con la búsqueda o los filtros." onLimpiar={limpiarTodo} />
                )}
                {visibleEntidades.map((e) => {
                  const reqCount = requisitosPorEntidad.get(e.id)?.length || 0;
                  return (
                    <tr key={e.id} style={{ opacity: e.activo ? 1 : 0.6 }}>
                      <td style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          {e.nombre}
                          {e.formatoValido === false && (
                            <span
                              title='El nombre no empieza por una provincia del Ecuador (ej. GUAYAS - ZUMOCACAO). El espacio alrededor del guion da igual.'
                              style={{ display: 'inline-flex' }}
                            >
                              <AlertTriangle size={14} color="#d97706" />
                            </span>
                          )}
                        </span>
                      </td>
                      {visibles.map((k) => {
                        switch (k) {
                          case 'catalogo': return (
                            <td key={k}>
                              {e.enlazada === false ? (
                                <span className="status-badge" style={{ background: '#feebc8', color: '#975a16' }} title="RRHH ya la tenía y no coincide con ninguna entidad de Contratación Pública">Sin enlazar</span>
                              ) : (
                                <span className="status-badge" style={{ background: '#e6fffa', color: '#2c7a7b' }} title={e.nombreRrhh ? `En RRHH (Drive) se llamaba «${e.nombreRrhh}»` : 'Es la misma entidad de Contratación Pública y Operaciones'}>Contratación Pública</span>
                              )}
                            </td>
                          );
                          case 'tipo': return (
                            <td key={k}>
                              <span className="status-badge" style={{ background: TIPO_COLOR[e.tipo].bg, color: TIPO_COLOR[e.tipo].fg }}>
                                {TIPO_LABEL[e.tipo]}
                              </span>
                            </td>
                          );
                          case 'estado': return (
                            <td key={k}>
                              <button
                                onClick={() => canEdit && e.enlazada === false && handleToggleActivo(e)}
                                disabled={!canEdit || e.enlazada !== false}
                                title={e.enlazada !== false ? 'El estado se cambia en Contratación Pública (archivar o reactivar)' : canEdit ? 'Clic para cambiar el estado' : undefined}
                                className="status-badge"
                                style={{
                                  border: 'none', cursor: canEdit && e.enlazada === false ? 'pointer' : 'default', fontFamily: 'inherit',
                                  background: e.activo ? '#c6f6d5' : '#fed7d7',
                                  color: e.activo ? '#276749' : '#c53030',
                                }}
                              >
                                ● {e.activo ? 'Activa' : 'Inactiva'}
                              </button>
                            </td>
                          );
                          case 'requisitos': return (
                            <td key={k}>
                              <button
                                onClick={() => setDetailEntidad(e)}
                                style={{ background: 'none', border: '1px solid #e2e8f0', borderRadius: '8px', padding: '4px 10px', cursor: 'pointer', fontSize: '0.8rem', color: 'var(--azul-oscuro)', fontWeight: 600 }}
                              >
                                {reqCount} requisito{reqCount === 1 ? '' : 's'}
                              </button>
                            </td>
                          );
                          default: return <td key={k} />;
                        }
                      })}
                      <td style={{ textAlign: 'right' }}>
                        {canEdit && e.enlazada === false && (
                          <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                            <button onClick={() => abrirEnlazar(e)} style={{ background: 'none', border: '1px solid #e2e8f0', borderRadius: '8px', color: 'var(--azul-oscuro)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px', padding: '3px 8px', fontSize: '0.78rem', fontWeight: 600 }} title="Enlazar con una entidad de Contratación Pública">
                              <Link2 size={14} /> Enlazar
                            </button>
                            <button onClick={() => openEditEntidad(e)} style={{ background: 'none', border: 'none', color: '#3b82f6', cursor: 'pointer', display: 'flex', padding: '4px' }} title="Editar entidad" aria-label={`Editar ${e.nombre}`}>
                              <Pencil size={15} />
                            </button>
                            <button onClick={() => handleDeleteEntidad(e)} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', display: 'flex', padding: '4px' }} title="Eliminar entidad" aria-label={`Eliminar ${e.nombre}`}>
                              <Trash2 size={15} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL CREAR / EDITAR ENTIDAD */}
      {showEntidadModal && (
        <div className="modal-overlay" onClick={() => setShowEntidadModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Editar Entidad</h3>
              <button className="modal-close" onClick={() => setShowEntidadModal(false)}>
                <X size={16} />
              </button>
            </div>
            <form onSubmit={handleSubmitEntidad}>
              <div className="modal-body">
                {entidadError && <div className="form-error">{entidadError}</div>}
                <div className="form-group">
                  <label>Nombre de la Entidad *</label>
                  <input type="text" value={formNombre} onChange={(e) => setFormNombre(e.target.value)} placeholder="Ej: Banco Pichincha - Sucursal Norte" required />
                </div>
                <div className="form-group">
                  <label>Tipo *</label>
                  <select value={formTipo} onChange={(e) => setFormTipo(e.target.value as EntidadTipo)}>
                    <option value="PRIVADA">Privada</option>
                    <option value="PUBLICA">Pública</option>
                  </select>
                  <p style={{ margin: '6px 0 0', fontSize: '0.75rem', color: '#718096' }}>
                    El tipo determina qué requisitos mínimos (además de los Globales) aplican a esta entidad. Si esta entidad tiene carpeta en Drive, elige el mismo tipo que su carpeta (Público/Privado) para que coincidan al sincronizar — si no coinciden, "Sincronizar Drive" seguirá avisándote en cada sincronización.
                  </p>
                </div>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setShowEntidadModal(false)}>Cancelar</button>
                <button type="submit" className="auth-btn" disabled={savingEntidad}>
                  {savingEntidad ? 'Guardando...' : 'Guardar Cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PANEL DETALLE: REQUISITOS ESPECÍFICOS DE UNA ENTIDAD */}
      {detailEntidad && (
        <div className="modal-overlay" onClick={() => setDetailEntidad(null)}>
          <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Requisitos de {detailEntidad.nombre}</h3>
                <p style={{ margin: '2px 0 0', color: '#718096', fontSize: '0.82rem' }}>
                  Estos requisitos son <strong>específicos de esta entidad</strong> — no afectan a ninguna otra.
                </p>
              </div>
              <button className="modal-close" onClick={() => setDetailEntidad(null)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div style={{ background: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: '10px', padding: '12px 16px', marginBottom: '16px', fontSize: '0.82rem', color: '#2b6cb0' }}>
                Además de los que agregues aquí, a esta entidad ya le aplican automáticamente los requisitos <strong>Globales</strong> y los de tipo <strong>{TIPO_LABEL[detailEntidad.tipo]}</strong> (se configuran en <button type="button" onClick={() => navigate('/rrhh/configuracion?pestana=requisitos')} style={{ background: 'none', border: 'none', padding: 0, color: '#1d4ed8', fontWeight: 700, cursor: 'pointer', textDecoration: 'underline', fontSize: 'inherit' }}>Configuración → Requisitos generales</button>).
              </div>

              {quitarRequisitoError && <div ref={quitarRequisitoErrorRef} className="form-error">{quitarRequisitoError}</div>}

              {reqError && <div className="form-error" role="alert">{reqError}</div>}

              {canEdit && (
                <form onSubmit={handleAddRequisitoEntidad} style={{ display: 'flex', flexDirection: 'column', gap: '14px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '14px', padding: '16px 18px', marginBottom: '18px', boxShadow: '0 1px 3px rgba(0,0,0,0.04)' }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label>Nombre del requisito</label>
                    <input
                      type="text"
                      value={nuevoReqNombre}
                      onChange={(e) => { setNuevoReqNombre(e.target.value); if (reqError) setReqError(''); }}
                      placeholder="Ej: Carnet de acceso a bóveda"
                    />
                  </div>
                  <DuracionRequisitoField
                    duracionValor={nuevoReqDuracionValor}
                    duracionUnidad={nuevoReqDuracionUnidad}
                    onDuracionValorChange={setNuevoReqDuracionValor}
                    onDuracionUnidadChange={setNuevoReqDuracionUnidad}
                  />
                  <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                    {editingReqId && (
                      <button type="button" className="btn-secondary" onClick={resetReqForm}>
                        Cancelar
                      </button>
                    )}
                    <button type="submit" className="auth-btn" disabled={savingReq} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {editingReqId ? <Check size={16} /> : <Plus size={16} />} {savingReq ? 'Guardando...' : editingReqId ? 'Guardar cambios' : 'Agregar requisito'}
                    </button>
                  </div>
                </form>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {(requisitosPorEntidad.get(detailEntidad.id) || []).map((r) => (
                  <RequisitoRow
                    key={r.id}
                    requisito={r}
                    tint={{ bg: '#eef2f7', fg: '#475569', border: '#e2e8f0' }}
                    editing={editingReqId === r.id}
                    canEdit={canEdit}
                    onEdit={() => startEditReq(r)}
                    onRemove={() => handleRemoveRequisito(r.id)}
                  />
                ))}
                {(requisitosPorEntidad.get(detailEntidad.id) || []).length === 0 && (
                  <p style={{ fontSize: '0.82rem', color: '#718096', margin: 0 }}>No hay requisitos específicos para esta entidad todavía.</p>
                )}
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => { setDetailEntidad(null); resetReqForm(); }}>Cerrar</button>
            </div>
          </div>
        </div>
      )}

      {enlazando && (
        <FormModal
          title={`Enlazar «${enlazando.nombre}»`}
          descripcion="Elige la entidad de Contratación Pública que es la misma. Esta entidad conserva sus requisitos y el historial de sus guardias; desde ahora su nombre, tipo y estado serán los de Contratación Pública."
          onClose={() => setEnlazando(null)}
          onSubmit={() => void confirmarEnlace()}
          submitLabel="Enlazar"
          saving={guardandoEnlace}
          error={enlazandoError}
          faltan={cpElegida ? [] : [{ id: 'enlace-cp', etiqueta: 'Entidad de Contratación Pública' }]}
        >
          <div className="form-group">
            <label htmlFor="enlace-cp">Entidad de Contratación Pública *</label>
            <select id="enlace-cp" value={cpElegida} onChange={(ev) => setCpElegida(ev.target.value)}>
              <option value="">Selecciona una entidad…</option>
              {opcionesCp.map((o) => (
                <option key={o.id} value={o.id} disabled={!o.libre}>{o.nombre}{o.archivada ? ' (archivada)' : ''}{o.libre ? '' : ' — ya tiene requisitos o guardias en RRHH'}</option>
              ))}
            </select>
          </div>
        </FormModal>
      )}

      {showMergeModal && <CedulaMergeModal onClose={() => setShowMergeModal(false)} />}

      {confirmandoEliminarEntidad && (
        <ConfirmDialog
          title="Eliminar entidad"
          message={`¿Eliminar la entidad "${confirmandoEliminarEntidad.nombre}"? Esto también elimina sus requisitos específicos.`}
          confirmLabel="Eliminar"
          danger
          onConfirm={confirmarEliminarEntidad}
          onCancel={() => setConfirmandoEliminarEntidad(null)}
        />
      )}

      {confirmandoQuitarRequisito != null && (
        <ConfirmDialog
          title="Quitar requisito"
          message={`¿Quitar el requisito «${requisitos.find((r) => r.id === confirmandoQuitarRequisito)?.nombre ?? 'seleccionado'}»?`}
          confirmLabel="Quitar"
          danger
          onConfirm={confirmarQuitarRequisito}
          onCancel={() => setConfirmandoQuitarRequisito(null)}
        />
      )}
    </div>
  );
}
