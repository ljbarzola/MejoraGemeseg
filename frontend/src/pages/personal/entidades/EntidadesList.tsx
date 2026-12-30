import { conUnidad } from '../../../utils/plural';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { useNavigate, useLocation } from 'react-router-dom';
import { Plus, Pencil, Trash2, X, Building2, Check, GitMerge, AlertTriangle, Link2, ExternalLink } from 'lucide-react';
import RowActionsMenu, { type RowAction } from '../../../components/common/RowActionsMenu';
import BuscadorSelect from '../../../components/common/BuscadorSelect';
import PistaIcono from '../../../components/common/PistaIcono';
import ChipTipoEntidad from '../../../components/entidades/ChipTipoEntidad';
import EntidadFormModal from '../../../components/entidades/EntidadFormModal';
import { getEntidadPublica } from '../../../services/contratacion-publica.service';
import type { CPEntidadPublica } from '../../../types/contratacion-publica';
import ContratosVigencia from './ContratosVigencia';
import AvisoExito from '../../operaciones/inventario/AvisoExito';
import { getUser } from '../../../services/auth.service';
import CedulaMergeModal from './CedulaMergeModal';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import FormModal from '../../../components/common/FormModal';
import RrhhPageHeader from '../../../components/personal/RrhhPageHeader';
import { DuracionRequisitoField, RequisitoRow } from '../../../components/personal/RequisitosGenerales';
import {
  getEntidades,
  getAsignaciones,
  enlazarEntidad,
  getEntidadesCpParaEnlazar,
  updateEntidad,
  deleteEntidad,
  getRequisitos,
  createRequisito,
  updateRequisito,
  deleteRequisito,
  getSugerenciasEnlace,
  type SugerenciaEnlace,
  type Entidad,
  type EntidadCpOpcion,
  type EntidadTipo,
  type RequisitoDocumento,
  type DuracionUnidad,
} from '../../../services/entidades.service';
import { usePerm } from '../../../contexts/PermissionsContext';
import { getPadron, getRepartoPuestos } from '../../../services/padron.service';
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
import '../../../components/personal/rrhh-pantallas.css';
import { filtroDeValores } from '../../../utils/columnFilters';

// v2: se sumaron «Guardias» y «Por cubrir»; con la preferencia guardada anterior no aparecerían.
const CLAVE_TABLA = 'rrhh-entidades-v2';
const COLUMNAS = [
  { key: 'tipo', label: 'Tipo' },
  { key: 'estado', label: 'Estado' },
  { key: 'guardias', label: 'Guardias' },
  { key: 'porCubrir', label: 'Por cubrir' },
  { key: 'requisitos', label: 'Requisitos específicos' },
];
const COLUMNAS_POR_DEFECTO = ['tipo', 'estado', 'guardias', 'porCubrir', 'requisitos'];
const ANCHO_COLUMNA: Record<string, number> = { tipo: 110, estado: 120, guardias: 130, porCubrir: 140, requisitos: 225 };
/** La misma clave que usa la columna «Entidad actual» de Guardias, para que la cifra abra exactamente esas personas. */
const claveGuardias = (e: Entidad): string => (e.cpEntidadId != null ? `op-${e.cpEntidadId}` : `rrhh-${e.id}`);
const AVISO_SIN_ENLAZAR = 'Leída de la carpeta de Drive; no está enlazada con una entidad de Contratación Pública.';
const COMO_ENLAZAR = 'Usa «Enlazar» en el menú «…».';

const TIPO_LABEL: Record<EntidadTipo, string> = { PUBLICA: 'Pública', PRIVADA: 'Privada' };

/** Texto del triángulo junto al nombre, o null si no hay nada que avisar. */
const avisoDe = (e: Entidad, puedeEnlazar: boolean): string | null => {
  const formato = e.formatoValido === false ? 'El nombre no empieza por una provincia del Ecuador (ej. GUAYAS - ZUMOCACAO).' : null;
  if (e.enlazada === false) return [AVISO_SIN_ENLAZAR, puedeEnlazar ? COMO_ENLAZAR : null, formato].filter(Boolean).join(' ');
  return formato;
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
  const [sugerencias, setSugerencias] = useState<{ lista: SugerenciaEnlace[]; noParece: string | null } | null>(null);

  // Editar los datos de una entidad enlazada: la misma ventana de Contratación Pública.
  const [avisoGuardado, setAvisoGuardado] = useState('');
  const [editandoCp, setEditandoCp] = useState<{ cp: CPEntidadPublica; rrhhId: number } | null>(null);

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

  // Cuántos guardias tiene cada entidad y cuántos faltan. Es un apoyo: si falla, el catálogo se ve igual y las celdas quedan en «—».
  const [guardiasPorClave, setGuardiasPorClave] = useState<Map<string, number> | null>(null);
  const [cobertura, setCobertura] = useState<Map<number, { faltan: number; puestos: string[] }> | null>(null);
  useEffect(() => {
    let vivo = true;
    Promise.all([getPadron(), getAsignaciones({ activasOnly: true }), getEntidades()])
      .then(([p, asignaciones, lista]) => {
        if (!vivo) return;
        const porId = new Map((lista || []).map((e) => [e.id, e]));
        const asignada = new Map((asignaciones || []).map((a) => [a.cedula, a]));
        const mapa = new Map<string, number>();
        // La misma regla que Guardias: personal de seguridad en servicio; manda el puesto de Operaciones y, sin puesto, la asignación de RRHH.
        for (const x of p.personas) {
          if (x.areaOrg !== 'SEGURIDAD' || !x.activo) continue;
          const a = asignada.get(x.clave);
          const e = a ? porId.get(a.entidadId) || a.entidad : null;
          const clave = x.asignacion ? `op-${x.asignacion.entidadId}` : a ? (e?.cpEntidadId != null ? `op-${e.cpEntidadId}` : `rrhh-${a.entidadId}`) : null;
          if (clave) mapa.set(clave, (mapa.get(clave) ?? 0) + 1);
        }
        setGuardiasPorClave(mapa);
      })
      .catch((err) => console.error(err));
    getRepartoPuestos()
      .then((d) => {
        if (!vivo) return;
        setCobertura(new Map(d.porEntidad.map((x) => [x.entidadId, {
          faltan: x.faltan,
          puestos: d.detalle.filter((y) => y.entidad === x.entidad && y.faltan > 0).map((y) => `${y.puesto}: faltan ${y.faltan}`),
        }])));
      })
      .catch((err) => console.error(err));
    return () => { vivo = false; };
  }, []);
  const guardiasDe = (e: Entidad) => (guardiasPorClave ? guardiasPorClave.get(claveGuardias(e)) ?? 0 : null);
  const faltanDe = (e: Entidad) => (cobertura && e.cpEntidadId != null ? cobertura.get(e.cpEntidadId)?.faltan ?? null : null);
  const verGuardias = (e: Entidad) => navigate('/rrhh/guardias', {
    state: { filtrosGuardias: { entidad: filtroDeValores([claveGuardias(e)]), situacion: filtroDeValores(['EN_SERVICIO']) } },
  });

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
      key: 'catalogo', etiqueta: 'Enlace', tipo: 'valores', orden: ['CP', 'SIN_ENLAZAR'],
      getValues: (e) => (e.enlazada === false ? { valor: 'SIN_ENLAZAR', etiqueta: 'Sin enlazar' } : { valor: 'CP', etiqueta: 'Contratación Pública' }),
    },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: ['PUBLICA', 'PRIVADA'], getValues: (e) => ({ valor: e.tipo, etiqueta: TIPO_LABEL[e.tipo] }) },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['ACTIVA', 'INACTIVA'], etiquetasConocidas: { ACTIVA: 'Activa', INACTIVA: 'Inactiva' },
      getValues: (e) => (e.activo ? { valor: 'ACTIVA', etiqueta: 'Activa' } : { valor: 'INACTIVA', etiqueta: 'Inactiva' }),
    },
    { key: 'guardias', etiqueta: 'Guardias', tipo: 'numero', getValue: guardiasDe, formato: (n) => String(n) },
    { key: 'porCubrir', etiqueta: 'Por cubrir', tipo: 'numero', getValue: faltanDe, formato: (n) => String(n) },
    { key: 'requisitos', etiqueta: 'Requisitos específicos', tipo: 'numero', getValue: (e) => requisitosPorEntidad.get(e.id)?.length || 0, formato: (n) => String(n) },
  ], { inicial: { estado: filtroDeValores(['ACTIVA']) } });
  // Columnas a gusto de cada persona: «Entidad» va primero y las acciones al final.
  const columnPrefs = useColumnPreferences(CLAVE_TABLA, COLUMNAS_POR_DEFECTO);
  const visibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const tablaRef = useResizableColumns(CLAVE_TABLA, ['nombre', ...visibles, 'acciones']);
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const textoBusqueda = busqueda.trim().toLowerCase();
  // En el celular las 80 tarjetas hacían una página de ~19.000 px: se muestran de 15 en 15.
  const [verHasta, setVerHasta] = useEstadoRecordado('verHasta', 15);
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
    setOpcionesCp([]);
    setSugerencias(null);
    // La sugerencia es una ayuda: si falla, se elige a mano igual.
    getSugerenciasEnlace(e.id)
      .then((r) => setSugerencias({ lista: r.sugerencias ?? [], noParece: r.noParece ?? null }))
      .catch((err) => { console.error(err); setSugerencias({ lista: [], noParece: null }); });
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


  const abrirEditarDatos = (e: Entidad) => {
    if (!e.cpEntidadId) return;
    setEliminarEntidadError('');
    getEntidadPublica(e.cpEntidadId)
      .then((cp) => setEditandoCp({ cp, rrhhId: e.id }))
      .catch((err: any) => setEliminarEntidadError(err.response?.data?.message || 'No se pudieron abrir los datos de la entidad. Inténtalo de nuevo.'));
  };

  const accionesDe = (e: Entidad): RowAction[] => {
    if (!canEdit) return [];
    if (e.enlazada !== false) return [{ label: 'Editar datos', icon: <Pencil size={14} />, onClick: () => abrirEditarDatos(e) }];
    return [
      { label: 'Enlazar', icon: <Link2 size={14} />, onClick: () => abrirEnlazar(e), hint: 'Con una entidad de Contratación Pública' },
      { label: 'Editar', icon: <Pencil size={14} />, onClick: () => openEditEntidad(e) },
      { label: 'Eliminar', icon: <Trash2 size={14} />, onClick: () => handleDeleteEntidad(e), danger: true, separadorAntes: true },
    ];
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

      {avisoGuardado && <AvisoExito texto={avisoGuardado} onCerrar={() => setAvisoGuardado('')} />}

      {eliminarEntidadError && (
        <div ref={eliminarEntidadErrorRef} style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{eliminarEntidadError}</div>
      )}

      <AvisoCorto
        detalle={
          <>
            Las entidades se crean, archivan y eliminan en Contratación Pública; aquí aparecen solas. Sus datos se pueden corregir desde «⋯ → Editar datos» y aquí se agregan los <strong>documentos que exige</strong> cada una.
            Las que tienen un <strong>triángulo</strong> junto al nombre se leyeron de la carpeta de Drive y no están en ese listado: no se perdió nada, con «⋯ → Enlazar» quedan unidas a su entidad.
            La lectura no cambia nada en Drive.
          </>
        }
      >
        Las entidades son las mismas de Contratación Pública y Operaciones; aquí se agregan los documentos que exige cada una.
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
                      <div className="lista-tarjeta-nombre">{e.nombre} {avisoDe(e, canEdit) && <PistaIcono texto={avisoDe(e, canEdit)!}><AlertTriangle size={14} color="#d97706" aria-hidden /></PistaIcono>}</div>
                      <div className="lista-tarjeta-sub">{e.enlazada === false ? 'Sin enlazar con Contratación Pública' : 'Contratación Pública'}</div>
                    </div>
                    <span className="status-badge" style={{ background: e.activo ? '#c6f6d5' : '#fed7d7', color: e.activo ? '#276749' : '#c53030' }}>{e.activo ? 'Activa' : 'Inactiva'}</span>
                  </div>
                  <dl className="lista-tarjeta-datos">
                    <div className="lista-tarjeta-par"><dt>Tipo</dt><dd><ChipTipoEntidad tipo={e.tipo} /></dd></div>
                    <div className="lista-tarjeta-par"><dt>Guardias</dt><dd>{guardiasDe(e) ? <button type="button" className="rrhh-cifra-enlace" onClick={() => verGuardias(e)}>{guardiasDe(e)}</button> : guardiasDe(e) ?? '—'}{(faltanDe(e) ?? 0) > 0 ? ` · faltan ${faltanDe(e)}` : ''}</dd></div>
                    <div className="lista-tarjeta-par"><dt>Requisitos</dt><dd>{reqCount} requisito{reqCount === 1 ? '' : 's'}</dd></div>
                  </dl>
                  <div className="lista-tarjeta-acciones">
                    <RowActionsMenu actions={accionesDe(e)} label={`Acciones de ${e.nombre}`} />
                    <button type="button" className="auth-btn" onClick={() => setDetailEntidad(e)} style={{ padding: '8px 14px' }}>Requisitos</button>
                  </div>
                </article>
              );
            })}
            {visibleEntidades.length > verHasta && (
              <button type="button" className="btn-secondary" onClick={() => setVerHasta((n) => n + 15)} style={{ alignSelf: 'center' }}>
                Ver más ({conUnidad(visibleEntidades.length - verHasta, 'restante', 'restantes')})
              </button>
            )}
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table
              className="tasks-table resizable-table"
              ref={tablaRef}
              data-fijas={columnPrefs.fijas}
              style={{ minWidth: `${240 + visibles.reduce((t, k) => t + (ANCHO_COLUMNA[k] ?? 140), 0) + 112}px` }}
            >
              <thead>
                <tr>
                  <th style={{ width: '240px' }}>Entidad<ColumnFilter cf={cf} col="nombre" tambien="catalogo" etiqueta="Entidad" orden={cf.ordenDe('nombre')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: `${ANCHO_COLUMNA[k] ?? 140}px` }}>
                      {COLUMNAS.find((c) => c.key === k)!.label}<ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                  <th className="col-acc-fija" style={{ textAlign: 'right', width: '112px' }}>Acciones</th>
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
                          {avisoDe(e, canEdit) && (
                            <PistaIcono texto={avisoDe(e, canEdit)!}>
                              <AlertTriangle size={14} color="#d97706" aria-hidden />
                            </PistaIcono>
                          )}
                        </span>
                      </td>
                      {visibles.map((k) => {
                        switch (k) {
                          case 'tipo': return (
                            <td key={k}>
                              <ChipTipoEntidad tipo={e.tipo} />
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
                          case 'guardias': {
                            const n = guardiasDe(e);
                            return (
                              <td key={k}>
                                {!n ? <span style={{ color: '#a0aec0' }}>{n === 0 ? '0' : '—'}</span>
                                  : <button type="button" className="rrhh-cifra-enlace" title={`Ver en Guardias quiénes están en ${e.nombre}`} onClick={() => verGuardias(e)}>{n} guardia{n === 1 ? '' : 's'}</button>}
                              </td>
                            );
                          }
                          case 'porCubrir': {
                            const n = faltanDe(e);
                            return (
                              <td key={k} title={n ? cobertura!.get(e.cpEntidadId!)!.puestos.join('\n') : n === null ? 'Sin puestos en contratos activos' : 'Puestos completos'}>
                                {n === null ? <span style={{ color: '#a0aec0' }}>—</span> : <span style={n > 0 ? { color: '#c53030', fontWeight: 700 } : { color: '#276749' }}>{n > 0 ? `Faltan ${n}` : 'Completo'}</span>}
                              </td>
                            );
                          }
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
                        <RowActionsMenu actions={accionesDe(e)} label={`Acciones de ${e.nombre}`} />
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
              {detailEntidad.enlazada !== false && <ContratosVigencia key={detailEntidad.id} entidadId={detailEntidad.id} />}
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
          <div>
            <div style={{ fontWeight: 700, fontSize: '0.85rem', marginBottom: 6 }}>Sugerencias</div>
            {sugerencias === null ? (
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#718096' }}>Buscando la más parecida…</p>
            ) : sugerencias.lista.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#718096' }}>{sugerencias.noParece ? `${sugerencias.noParece}. Si aun así corresponde a una, elígela abajo.` : 'No encontramos una parecida. Búscala abajo.'}</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} role="group" aria-label="Sugerencias">
                {sugerencias.lista.map((s) => {
                  const elegida = cpElegida === String(s.id);
                  return (
                    <button key={s.id} type="button" disabled={!s.libre} aria-pressed={elegida} onClick={() => setCpElegida(String(s.id))}
                      style={{ textAlign: 'left', padding: '8px 12px', borderRadius: 10, border: elegida ? '2px solid var(--azul-oscuro)' : '2px solid #e2e8f0', background: elegida ? '#eef2ff' : '#fff', cursor: s.libre ? 'pointer' : 'default', opacity: s.libre ? 1 : 0.55, fontFamily: 'inherit' }}>
                      <span style={{ display: 'block', fontWeight: 700, fontSize: '0.86rem', color: 'var(--azul-oscuro)' }}>{s.nombre}</span>
                      <span style={{ display: 'block', fontSize: '0.76rem', color: '#718096' }}>{s.libre ? s.motivo : 'Ya tiene requisitos o guardias en RRHH'}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <div className="form-group" style={{ margin: 0 }}>
            <label htmlFor="enlace-cp">Entidad de Contratación Pública *</label>
            <BuscadorSelect
              id="enlace-cp"
              value={cpElegida ? Number(cpElegida) : ''}
              onChange={(v) => setCpElegida(v === '' ? '' : String(v))}
              placeholder="Escribe para buscar entre todas…"
              options={opcionesCp.filter((o) => o.libre).map((o) => ({ value: o.id, label: o.nombre, ...(o.archivada ? { detalle: 'Archivada' } : {}) }))}
            />
            <p style={{ margin: '6px 0 0', fontSize: '0.75rem', color: '#718096' }}>No aparecen las que ya tienen requisitos, guardias o carpeta propios en RRHH.</p>
          </div>
          {/* Sitio de sobra para que la lista del buscador no quede cortada dentro de la ventana. */}
          <div aria-hidden style={{ height: 120, flexShrink: 0 }} />
        </FormModal>
      )}

      {editandoCp && (
        <EntidadFormModal
          entidad={editandoCp.cp}
          onClose={() => setEditandoCp(null)}
          onSaved={(g) => { setEditandoCp(null); setAvisoGuardado(g.advertenciaDrive || 'Datos de la entidad guardados.'); load(); }}
          pie={<ContratosVigencia entidadId={editandoCp.rrhhId} />}
        />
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
