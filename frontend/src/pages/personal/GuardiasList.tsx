import { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { RefreshCw, Settings, Settings2, X, Users, Building2, Landmark, UserX, LogOut, IdCard, ArrowRightLeft, CalendarDays } from 'lucide-react';
import RrhhPageHeader from '../../components/personal/RrhhPageHeader';
import OperacionesPageHeader from '../../components/operaciones/OperacionesPageHeader';
import PonerCedulaModal from '../../components/custodias/PonerCedulaModal';
import GuardiaFechaIngresoModal from '../../components/personal/GuardiaFechaIngresoModal';
import { EVENTO_PERSONA_ACTUALIZADA } from '../../components/custodias/EmpleadoSelect';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { VACIO, filtroDeValores, type FiltrosColumna } from '../../utils/columnFilters';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import { useSortableTable } from '../../hooks/useSortableTable';
import {
  getGuardias,
  type GuardiaPadron,
  getAsignaciones,
  getEntidades,
  syncEntidadesFolder,
  moverGuardiaAEntidad,
  getAllGuardiaFichas,
  getPersonalFieldDefinitions,
  type AsignacionGuardia,
  type Entidad,
  type EntidadTipo,
  type SyncEntidadesResult,
  type GuardiaFichaPersonal,
  type PersonalFieldDefinition,
  type MoverGuardiaRequiereConfirmacion,
} from '../../services/entidades.service';
import GuardiasExportModal from '../../components/personal/GuardiasExportModal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import OpenFolderButton from '../../components/common/OpenFolderButton';
import { getDriveConfig, saveDriveConfig, testDriveConnection, quitarGuardiaFueraDeLista } from '../../services/personal.service';
import { registrarSalida, getCedulasFuera } from '../../services/movimiento-personal.service';
import GuardiaFichaModal from '../../components/personal/GuardiaFichaModal';
import MovimientoDetalleModal from '../../components/personal/MovimientoDetalleModal';
import PersonalFieldsConfigModal from '../../components/personal/PersonalFieldsConfigModal';
import { usePerm } from '../../contexts/PermissionsContext';
import { useToast } from '../../contexts/ToastContext';
import { cedulaVisible } from '../../utils/postulacionValidacion';
import { extractDriveFolderId, buildDriveFolderLink } from '../../utils/driveLink';
import { formatFechaHoraSync } from '../../utils/formatFechaHora';

interface GuardiaRow {
  name: string;
  apellidos: string;
  nombres: string;
  nombreSeparadoExacto: boolean;
  cedula: string;
  asignacion: AsignacionGuardia | null;
  entidad: Entidad | null;
  fuera: boolean;
  /** Creada por Operaciones desde un viaje: todavía sin carpeta en Drive. */
  sinCarpeta: boolean;
  /** Día de ingreso (AAAA-MM-DD) de su ficha; solo lo trae el padrón. */
  fechaIngreso?: string | null;
}

/** «AAAA-MM-DD» → «03/12/2026» sin pasar por zonas horarias (es un día, no un instante). */
const diaLegible = (iso?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '—';
};

const TIPO_LABEL: Record<EntidadTipo, string> = { PUBLICA: 'Pública', PRIVADA: 'Privada' };
const TIPO_COLOR: Record<EntidadTipo, { bg: string; fg: string }> = {
  PUBLICA: { bg: '#bfdbfe', fg: '#1d4ed8' },
  PRIVADA: { bg: '#e9d8fd', fg: '#6b46c1' },
};

function KpiCard({ icon, value, label, color }: { icon: React.ReactNode; value: number; label: string; color: string }) {
  return (
    <div style={{
      background: 'white', borderRadius: '16px', padding: '20px', boxShadow: '0 4px 12px rgba(0,0,0,0.08)',
      borderLeft: `4px solid ${color}`, display: 'flex', alignItems: 'center', gap: '14px',
    }}>
      <div style={{ color, display: 'flex' }}>{icon}</div>
      <div>
        <div style={{ fontSize: '1.8rem', fontWeight: 700, color }}>{value}</div>
        <div style={{ fontSize: '0.85rem', color: '#718096' }}>{label}</div>
      </div>
    </div>
  );
}

/**
 * Lista de guardias. En RRHH (`/rrhh/guardias`) trae todo: Drive, fichas, asignaciones y salidas. En el modo
 * Operaciones (`/operaciones/guardias` y `/custodias/guardias`, `modoOperaciones`) no llama a nada de RRHH (el usuario
 * puede no tener esa sección): muestra el padrón con su fecha de ingreso y su estado (solo lectura, lo marca RRHH) y
 * lo único que se puede escribir es la cédula de quien aparece «Sin cédula» y la fecha de ingreso.
 */
export default function GuardiasList({ modoOperaciones = false }: { modoOperaciones?: boolean } = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { canWrite } = usePerm();
  const { showToast } = useToast();
  const canEdit = !modoOperaciones && canWrite('RRHH');
  // «Poner cédula» y «Fecha de ingreso» escriben con el permiso de Operaciones, en el modo Operaciones.
  const puedePonerCedula = canWrite('OPERACIONES');
  const [poniendoCedula, setPoniendoCedula] = useState<GuardiaRow | null>(null);
  const [editandoIngreso, setEditandoIngreso] = useState<GuardiaRow | null>(null);

  // «Columnas»: Apellidos y Acciones van siempre; el resto cada quien lo muestra u oculta. En Operaciones (solo
  // consulta) no hay entidad ni tipo, así que tiene su propia lista y su propia preferencia guardada.
  const columnasElegibles = useMemo(
    () => modoOperaciones
      ? [{ key: 'nombres', label: 'Nombres' }, { key: 'cedula', label: 'Cédula' }, { key: 'ingreso', label: 'Fecha de ingreso' }, { key: 'situacion', label: 'Estado' }]
      : [{ key: 'nombres', label: 'Nombres' }, { key: 'cedula', label: 'Cédula' }, { key: 'entidad', label: 'Entidad actual' }, { key: 'tipo', label: 'Tipo' }],
    [modoOperaciones],
  );
  const columnPrefs = useColumnPreferences(modoOperaciones ? 'guardias-operaciones-v2' : 'guardias', columnasElegibles.map((c) => c.key));
  const visibles = columnPrefs.visible.filter((k) => columnasElegibles.some((c) => c.key === k));
  const hayAcciones = !modoOperaciones || puedePonerCedula;
  const tablaRef = useResizableColumns(modoOperaciones ? 'guardias-operaciones-v2' : 'guardias', ['apellidos', ...visibles, ...(hayAcciones ? ['acciones'] : [])]);
  const [guardias, setGuardias] = useState<GuardiaPadron[]>([]);
  const ultimaSincronizacion = guardias.reduce<string | undefined>((max, g) => {
    if (!g.lastSyncAt) return max;
    if (!max || new Date(g.lastSyncAt) > new Date(max)) return g.lastSyncAt;
    return max;
  }, undefined);
  const [asignaciones, setAsignaciones] = useState<AsignacionGuardia[]>([]);
  const [entidades, setEntidades] = useState<Entidad[]>([]);
  const [cedulasFuera, setCedulasFuera] = useState<string[]>([]);
  const [fichas, setFichas] = useState<GuardiaFichaPersonal[]>([]);
  const [fieldDefs, setFieldDefs] = useState<PersonalFieldDefinition[]>([]);
  const [showExportModal, setShowExportModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  // Permite llegar aquí con un filtro ya aplicado (ej. desde el KPI "Guardias
  // sin asignación" del Dashboard de Personal), en vez de solo mostrar el
  // número — ver PersonalDashboard.tsx. Se traduce al filtro de la columna «Entidad actual».
  // Igual que antes, la tabla abre sin los guardias que ya salieron: el filtro «Situación: En servicio».
  const [filtrosIniciales] = useState<FiltrosColumna>(() => {
    // Abre sin los guardias que ya salieron (Estado = Activo), en los dos modos. La entidad es de RRHH: Operaciones no la tiene.
    const inicial: FiltrosColumna = { situacion: filtroDeValores(['EN_SERVICIO']) };
    const pedido = (location.state as any)?.filtroEntidad;
    if (pedido === 'SIN_ASIGNAR') inicial.entidad = filtroDeValores([VACIO]);
    else if (pedido && pedido !== 'TODAS') inicial.entidad = filtroDeValores([String(pedido)]);
    return inicial;
  });

  const [fichaGuardia, setFichaGuardia] = useState<{ name: string; cedula: string } | null>(null);
  // Desde «Generar documento» → «Completar en la ficha del guardia»: la ficha se abre sola y, al
  // cerrarla, se vuelve al documento (que recupera lo escrito y relee los datos de la ficha).
  const volverA = (location.state as { volverA?: string } | null)?.volverA;
  useEffect(() => {
    const abrir = (location.state as { abrirFicha?: { name: string; cedula: string } } | null)?.abrirFicha;
    if (abrir?.cedula && !modoOperaciones) setFichaGuardia(abrir);
  }, []);
  const cerrarFicha = () => {
    setFichaGuardia(null);
    if (volverA) navigate(volverA);
  };
  const [salidaEnCurso, setSalidaEnCurso] = useState<string | null>(null);
  const [confirmandoSalida, setConfirmandoSalida] = useState<GuardiaRow | null>(null);
  const [confirmandoQuitar, setConfirmandoQuitar] = useState<GuardiaRow | null>(null);
  const [quitando, setQuitando] = useState(false);
  const [salidaError, setSalidaError] = useState('');
  const [quitarError, setQuitarError] = useState('');
  const salidaErrorRef = useRef<HTMLDivElement>(null);

  // La fila que dispara "Registrar salida" puede estar muy abajo en una
  // tabla larga; el banner de error se pinta arriba de la página, así que se
  // hace scrollIntoView para que RRHH no se lo pierda.
  useEffect(() => {
    if (salidaError) {
      salidaErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [salidaError]);
  const [movimientoDetalleId, setMovimientoDetalleId] = useState<number | null>(null);
  const [showFieldsConfig, setShowFieldsConfig] = useState(false);

  // Asignar/mover guardia a entidad (mueve la carpeta en Drive, ver
  // handleConfirmMover más abajo).
  const [moverGuardia, setMoverGuardia] = useState<GuardiaRow | null>(null);
  const [moverEntidadId, setMoverEntidadId] = useState<number | ''>('');
  const [moviendo, setMoviendo] = useState(false);
  const [moverError, setMoverError] = useState('');
  // Cuando la entidad destino no tiene carpeta de Drive vinculada y no se
  // encontró ninguna parecida, el backend pide confirmar antes de crearla
  // (ver handleConfirmMover) — este diálogo es independiente del modal de
  // "mover" de arriba, que se mantiene abierto detrás mientras se confirma.
  const [confirmarCrearCarpeta, setConfirmarCrearCarpeta] = useState<Pick<MoverGuardiaRequiereConfirmacion, 'entidadNombre' | 'tipoLabel'> | null>(null);

  // Sincronizar Drive
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<SyncEntidadesResult | null>(null);
  const [syncError, setSyncError] = useState('');

  // Configuración de la carpeta raíz (Público/Privado/Entidad/Guardia)
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [driveConfig, setDriveConfig] = useState<any>(null);
  const [configFolderId, setConfigFolderId] = useState('');
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [savingConfig, setSavingConfig] = useState(false);
  const [testingConfig, setTestingConfig] = useState(false);
  const [configTestResult, setConfigTestResult] = useState<any>(null);
  const [configError, setConfigError] = useState('');

  // Carpeta destino donde se archivan las carpetas de guardias tras una
  // salida completada (ver "Archivar carpeta" en el detalle del movimiento).
  const [archiveConfig, setArchiveConfig] = useState<any>(null);
  const [archiveFolderId, setArchiveFolderId] = useState('');
  const [savingArchiveConfig, setSavingArchiveConfig] = useState(false);
  const [archiveConfigError, setArchiveConfigError] = useState('');

  const load = () => {
    setLoading(true);
    setError('');
    if (modoOperaciones) {
      // Solo el padrón: asignaciones, entidades, fichas y salidas son de RRHH y darían «sin acceso» a Operaciones.
      getGuardias()
        .then((data) => setGuardias(Array.isArray(data) ? data : []))
        .catch((err: any) => setError(err.response?.data?.message || 'No se pudo cargar el listado de guardias.'))
        .finally(() => setLoading(false));
      return;
    }
    Promise.all([
      getGuardias().then((data) => (Array.isArray(data) ? data : [])),
      getAsignaciones({ activasOnly: true }),
      getEntidades(),
      getCedulasFuera(),
      getAllGuardiaFichas().catch(() => []),
      getPersonalFieldDefinitions('GUARDIA').catch(() => []),
    ])
      .then(([g, a, e, fuera, f, defs]) => {
        setGuardias(g);
        setAsignaciones(a || []);
        setEntidades(e || []);
        setCedulasFuera(fuera || []);
        setFichas(f || []);
        setFieldDefs(defs || []);
      })
      .catch((err: any) => setError(err.response?.data?.message || 'No se pudo cargar el listado de guardias.'))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  // Otra pantalla (un selector de viajes) le puso la cédula a alguien: se recarga la lista.
  useEffect(() => {
    window.addEventListener(EVENTO_PERSONA_ACTUALIZADA, load);
    return () => window.removeEventListener(EVENTO_PERSONA_ACTUALIZADA, load);
  }, []);

  // Doble validación antes de dar de baja: modal de confirmación propio (no
  // formulario) — cédula/nombre ya se conocen por la fila.
  const handleRegistrarSalida = (r: GuardiaRow) => {
    setSalidaError('');
    setConfirmandoSalida(r);
  };

  const confirmarQuitarDeLista = async () => {
    const r = confirmandoQuitar;
    if (!r) return;
    setConfirmandoQuitar(null);
    setQuitando(true);
    setQuitarError('');
    try {
      await quitarGuardiaFueraDeLista(r.cedula);
      load();
    } catch (err: any) {
      setQuitarError(err.response?.data?.message || 'No se pudo quitar de la lista.');
    } finally {
      setQuitando(false);
    }
  };

  const confirmarRegistrarSalida = async () => {
    const r = confirmandoSalida;
    if (!r) return;
    setConfirmandoSalida(null);
    setSalidaEnCurso(r.cedula);
    try {
      const movimiento = await registrarSalida({ cedula: r.cedula, nombreGuardia: r.name });
      setMovimientoDetalleId(movimiento.id);
    } catch (err: any) {
      setSalidaError(err.response?.data?.message || 'No se pudo registrar la salida.');
    } finally {
      setSalidaEnCurso(null);
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    setSyncError('');
    setSyncResult(null);
    try {
      const result = await syncEntidadesFolder();
      setSyncResult(result);
      load();
    } catch (err: any) {
      setSyncError(err.response?.data?.message || 'No se pudo sincronizar con Drive.');
    } finally {
      setSyncing(false);
    }
  };

  const openMoverModal = (r: GuardiaRow) => {
    setMoverGuardia(r);
    setMoverEntidadId(r.entidad?.id || '');
    setMoverError('');
  };

  const handleConfirmMover = async (confirmCrearCarpeta?: boolean) => {
    if (!moverGuardia || !moverEntidadId) return;
    setMoviendo(true);
    setMoverError('');
    try {
      const result = await moverGuardiaAEntidad(moverGuardia.cedula, moverEntidadId, confirmCrearCarpeta);
      if ('requiereConfirmacion' in result) {
        setConfirmarCrearCarpeta({ entidadNombre: result.entidadNombre, tipoLabel: result.tipoLabel });
        return;
      }
      setMoverGuardia(null);
      load();
    } catch (err: any) {
      setMoverError(err.response?.data?.message || 'No se pudo mover al guardia de entidad.');
    } finally {
      setMoviendo(false);
    }
  };

  // El guardia sigue sin moverse hasta que RRHH confirme — cancelar solo
  // cierra este diálogo, no toca el modal de "mover" que puede quedar abierto.
  const handleCancelarCrearCarpeta = () => {
    setConfirmarCrearCarpeta(null);
  };

  const handleConfirmarCrearCarpeta = () => {
    setConfirmarCrearCarpeta(null);
    handleConfirmMover(true);
  };

  const openConfigModal = () => {
    setShowConfigModal(true);
    setConfigError('');
    setConfigTestResult(null);
    setLoadingConfig(true);
    getDriveConfig()
      .then((data) => {
        if (data) {
          setDriveConfig(data);
          setConfigFolderId(data.driveFolderId ? (data.driveFolderLink || buildDriveFolderLink(data.driveFolderId)) : '');
        }
      })
      .catch((err: any) => setConfigError(err.response?.data?.message || 'No se pudo cargar la configuración de Drive.'))
      .finally(() => setLoadingConfig(false));
    setArchiveConfigError('');
    getDriveConfig('GUARDIAS_ARCHIVO')
      .then((data) => {
        if (data) {
          setArchiveConfig(data);
          setArchiveFolderId(data.driveFolderId ? (data.driveFolderLink || buildDriveFolderLink(data.driveFolderId)) : '');
        }
      })
      .catch(() => {});
  };

  const handleSaveArchiveConfig = async () => {
    const cleanId = extractDriveFolderId(archiveFolderId);
    if (!cleanId) { setArchiveConfigError('Pega el enlace completo de la carpeta.'); return; }
    setSavingArchiveConfig(true);
    setArchiveConfigError('');
    try {
      const saved = await saveDriveConfig({ driveFolderId: cleanId, type: 'GUARDIAS_ARCHIVO' });
      setArchiveConfig(saved);
    } catch (err: any) {
      setArchiveConfigError(err.response?.data?.message || 'Error al guardar.');
    } finally {
      setSavingArchiveConfig(false);
    }
  };

  const handleTestConfig = async () => {
    const cleanId = extractDriveFolderId(configFolderId);
    if (!cleanId) { setConfigError('Pega el enlace completo de la carpeta raíz para probar la conexión.'); return; }
    setTestingConfig(true);
    setConfigTestResult(null);
    setConfigError('');
    try {
      const result = await testDriveConnection({ driveFolderId: cleanId });
      setConfigTestResult(result);
    } catch (err: any) {
      setConfigTestResult({ success: false, message: err.response?.data?.message || 'Error al probar conexión.' });
    } finally {
      setTestingConfig(false);
    }
  };

  const handleSaveConfig = async () => {
    const cleanId = extractDriveFolderId(configFolderId);
    if (!cleanId) { setConfigError('Pega el enlace completo de la carpeta.'); return; }
    setSavingConfig(true);
    setConfigError('');
    try {
      const saved = await saveDriveConfig({ driveFolderId: cleanId });
      setDriveConfig(saved);
      setShowConfigModal(false);
      await handleSync();
    } catch (err: any) {
      setConfigError(err.response?.data?.message || 'Error al guardar.');
    } finally {
      setSavingConfig(false);
    }
  };

  const entidadPorId = useMemo(() => new Map(entidades.map((e) => [e.id, e])), [entidades]);
  const asignacionPorCedula = useMemo(() => new Map(asignaciones.map((a) => [a.cedula, a])), [asignaciones]);
  const fueraSet = useMemo(() => new Set(cedulasFuera), [cedulasFuera]);

  const rows: GuardiaRow[] = useMemo(
    () =>
      guardias.map((g) => {
        const asignacion = asignacionPorCedula.get(g.cedula) || null;
        const entidad = asignacion ? entidadPorId.get(asignacion.entidadId) || asignacion.entidad || null : null;
        // En el modo Operaciones el padrón ya dice si salió (no se piden las salidas de RRHH).
        return { ...g, asignacion, entidad, fuera: modoOperaciones ? !!g.fuera : fueraSet.has(g.cedula), sinCarpeta: !!g.sinCarpeta };
      }),
    [guardias, asignacionPorCedula, entidadPorId, fueraSet, modoOperaciones],
  );

  const rowsEnServicio = useMemo(() => rows.filter((r) => !r.fuera), [rows]);

  const kpis = useMemo(() => {
    const activos = rowsEnServicio.filter((r) => r.asignacion).length;
    const publicas = rowsEnServicio.filter((r) => r.entidad?.tipo === 'PUBLICA').length;
    const privadas = rowsEnServicio.filter((r) => r.entidad?.tipo === 'PRIVADA').length;
    const sinAsignar = rowsEnServicio.length - activos;
    return { activos, publicas, privadas, sinAsignar };
  }, [rowsEnServicio]);

  // Quien no tiene cédula de verdad (clave interna ID-…/SC-…) aparece «Sin cédula» y se le puede poner.
  const esSinCedula = (r: GuardiaRow) => cedulaVisible(r.cedula) === 'Sin cédula';

  // Los filtros viven en la cabecera de cada columna (useColumnFilters); el buscador general se suma después.
  const cf = useColumnFilters<GuardiaRow>(rows, [
    { key: 'apellidos', etiqueta: 'Apellidos', tipo: 'texto', getValue: (r) => r.apellidos },
    {
      key: 'situacion', etiqueta: modoOperaciones ? 'Estado' : 'Situación', tipo: 'valores', orden: ['EN_SERVICIO', 'FUERA'],
      getValues: (r) => (modoOperaciones
        ? (r.fuera ? { valor: 'FUERA', etiqueta: 'Inactivo' } : { valor: 'EN_SERVICIO', etiqueta: 'Activo' })
        : (r.fuera ? { valor: 'FUERA', etiqueta: 'Fuera (ya salió)' } : { valor: 'EN_SERVICIO', etiqueta: 'En servicio' })),
    },
    { key: 'ingreso', etiqueta: 'Fecha de ingreso', tipo: 'fecha', soloDia: true, getValue: (r) => r.fechaIngreso ?? null },
    { key: 'nombres', etiqueta: 'Nombres', tipo: 'texto', getValue: (r) => r.nombres },
    { key: 'cedula', etiqueta: 'Cédula', tipo: 'texto', getValue: (r) => cedulaVisible(r.cedula) },
    {
      key: 'entidad', etiqueta: 'Entidad actual', tipo: 'valores', vacio: 'Sin asignación',
      getValues: (r) => (r.asignacion
        ? { valor: String(r.asignacion.entidadId), etiqueta: r.entidad?.nombre ?? `Entidad ${r.asignacion.entidadId}` }
        : null),
    },
    {
      key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: ['PUBLICA', 'PRIVADA'], vacio: 'Sin entidad',
      getValues: (r) => (r.entidad ? { valor: r.entidad.tipo, etiqueta: TIPO_LABEL[r.entidad.tipo] } : null),
    },
  ], { inicial: filtrosIniciales });

  const filtered = cf.filas.filter((r) =>
    r.name.toLowerCase().includes(search.toLowerCase()) || (r.cedula && r.cedula.includes(search)));
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiarTodo = () => { setSearch(''); cf.limpiar(); };

  // Ordenar por cualquier columna, igual que el listado de tareas del Inicio.
  const { filas: filasOrdenadas, thProps, ordenDe } = useSortableTable(
    filtered,
    {
      apellidos: (r) => r.apellidos,
      nombres: (r) => r.nombres,
      cedula: (r) => r.cedula,
      entidad: (r) => r.entidad?.nombre,
      tipo: (r) => (r.entidad ? TIPO_LABEL[r.entidad.tipo] : ''),
      ingreso: (r) => r.fechaIngreso,
      situacion: (r) => (r.fuera ? 1 : 0),
    },
    'apellidos',
  );

  const fichaPorCedula = useMemo(() => new Map(fichas.map((f) => [f.cedula, f])), [fichas]);

  // Columnas disponibles para el modal de exportación: las de la tabla +
  // datos de la ficha personal + campos personalizados configurados para
  // guardias — se arma dinámicamente para no repetir la lista a mano en dos
  // sitios cuando alguien agrega un campo nuevo.
  const exportColumns = useMemo(() => {
    // En Operaciones solo hay padrón: sin entidad ni ficha (son datos de RRHH que esa pantalla no carga).
    if (modoOperaciones) return [{ key: 'name', label: 'Guardia' }, { key: 'cedula', label: 'Cédula' }, { key: 'fechaIngreso', label: 'Fecha de ingreso' }, { key: 'estado', label: 'Estado' }];
    const base = [
      { key: 'name', label: 'Guardia' },
      { key: 'cedula', label: 'Cédula' },
      { key: 'entidad', label: 'Entidad actual' },
      { key: 'tipo', label: 'Tipo' },
      { key: 'estado', label: 'Estado' },
      { key: 'telefono', label: 'Teléfono' },
      { key: 'email', label: 'Correo electrónico' },
      { key: 'direccion', label: 'Dirección' },
      { key: 'fechaNacimiento', label: 'Fecha de nacimiento' },
      { key: 'contactoEmergenciaNombre', label: 'Contacto de emergencia' },
      { key: 'contactoEmergenciaTelefono', label: 'Teléfono de emergencia' },
      { key: 'horario', label: 'Horario' },
      { key: 'puestoFormal', label: 'Puesto' },
      { key: 'salarioAcordado', label: 'Salario acordado' },
    ];
    const custom = fieldDefs.map((d) => ({ key: `custom_${d.key}`, label: d.label }));
    return [...base, ...custom];
  }, [fieldDefs, modoOperaciones]);

  const exportRows = useMemo(
    () =>
      filtered.map((r) => {
        const ficha = fichaPorCedula.get(r.cedula);
        const row: Record<string, string | number | null> = {
          name: r.name,
          cedula: cedulaVisible(r.cedula),
          entidad: r.entidad?.nombre || '',
          tipo: r.entidad ? TIPO_LABEL[r.entidad.tipo] : '',
          estado: r.fuera ? (modoOperaciones ? 'Inactivo' : 'Fuera') : 'Activo',
          fechaIngreso: r.fechaIngreso ? diaLegible(r.fechaIngreso) : '',
          telefono: ficha?.telefono || '',
          email: ficha?.email || '',
          direccion: ficha?.direccion || '',
          fechaNacimiento: ficha?.fechaNacimiento ? new Date(ficha.fechaNacimiento).toLocaleDateString('es-EC') : '',
          contactoEmergenciaNombre: ficha?.contactoEmergenciaNombre || '',
          contactoEmergenciaTelefono: ficha?.contactoEmergenciaTelefono || '',
          horario: ficha?.horario || '',
          puestoFormal: ficha?.puestoFormal || '',
          salarioAcordado: ficha?.salarioAcordado ?? '',
        };
        for (const d of fieldDefs) {
          row[`custom_${d.key}`] = ficha?.camposPersonalizados?.[d.key] || '';
        }
        return row;
      }),
    [filtered, fichaPorCedula, fieldDefs, modoOperaciones],
  );

  return (
    <div className="page-container">
      {modoOperaciones && (
        <OperacionesPageHeader
          eyebrow={location.pathname.startsWith('/custodias') ? 'Custodias' : 'Operaciones'}
          title="Guardias"
          description="Lista de los guardias de seguridad. Sus fichas las mantiene RRHH; aquí puedes corregir la fecha de ingreso y poner la cédula a quien aparece «Sin cédula»."
        />
      )}
      {!modoOperaciones && <RrhhPageHeader
        title="Guardias"
        description="Lista de los guardias de seguridad con su ficha, sus documentos y la entidad donde trabajan."
        actions={
          canEdit ? (
            <>
              <button
                type="button"
                className="btn-icon-toolbar"
                onClick={() => setShowFieldsConfig(true)}
                title="Campos de la ficha personal"
                aria-label="Campos de la ficha personal"
              >
                <Settings2 size={18} />
              </button>
              <button
                type="button"
                className="btn-icon-toolbar"
                onClick={openConfigModal}
                title="Carpeta de Drive"
                aria-label="Carpeta de Drive"
              >
                <Settings size={18} />
              </button>
              <button className="btn-secondary" onClick={handleSync} disabled={syncing}>
                <RefreshCw size={16} className={syncing ? 'spin' : undefined} /> {syncing ? 'Sincronizando...' : 'Sincronizar Drive'}
              </button>
            </>
          ) : undefined
        }
      />}
      {canEdit && ultimaSincronizacion && (
        <p style={{ fontSize: '0.75rem', color: '#718096', textAlign: 'right', margin: '4px 0 0' }}>
          Última sincronización: {formatFechaHoraSync(ultimaSincronizacion)}
        </p>
      )}

      {error && (
        <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{error}</div>
      )}

      {syncError && (
        <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{syncError}</div>
      )}

      {salidaError && (
        <div ref={salidaErrorRef} style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{salidaError}</div>
      )}
      {quitarError && (
        <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{quitarError}</div>
      )}

      {syncResult && (
        <div style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: '8px', padding: '12px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>
          <strong>Sincronización completada.</strong> {syncResult.guardiasActualizados} guardia(s) · {syncResult.documentos} documento(s) · {syncResult.fichasPersonales} ficha(s) personal(es)
          {syncResult.entidadesCreadas.length > 0 && <> · {syncResult.entidadesCreadas.length} entidad(es) nueva(s): {syncResult.entidadesCreadas.join(', ')}</>}
          {syncResult.entidadesRenombradas.length > 0 && <> · {syncResult.entidadesRenombradas.length} entidad(es) renombrada(s): {syncResult.entidadesRenombradas.join(', ')}</>}
          {syncResult.asignacionesAbiertas > 0 && <> · {syncResult.asignacionesAbiertas} asignación(es) nueva(s)</>}
          {syncResult.asignacionesCerradas > 0 && <> · {syncResult.asignacionesCerradas} cerrada(s) (guardia rotó o ya no aparece)</>}
          {syncResult.entidadesTipoDistinto.length > 0 && (
            <p style={{ margin: '8px 0 0', color: '#975a16' }}>
              ⚠ Tipo distinto al de la carpeta: {syncResult.entidadesTipoDistinto.join(' · ')}
            </p>
          )}
          {syncResult.entidadesColisionNombre.length > 0 && (
            <p style={{ margin: '8px 0 0', color: '#975a16' }}>
              ⚠ Nombres de entidad duplicados entre carpetas: {syncResult.entidadesColisionNombre.join(' · ')}
            </p>
          )}
          {syncResult.entidadesFormatoInvalido.length > 0 && (
            <p style={{ margin: '8px 0 0', color: '#975a16' }}>
              ⚠ Carpetas de entidad que no se pudieron leer como provincia y nombre (ej. GUAYAS - ZUMOCACAO): {syncResult.entidadesFormatoInvalido.join(', ')}
            </p>
          )}
          {syncResult.carpetasNoReconocidas.length > 0 && (
            <p style={{ margin: '8px 0 0', color: '#975a16' }}>
              ⚠ Carpetas de primer nivel no reconocidas (deben llamarse "Público" o "Privado"): {syncResult.carpetasNoReconocidas.join(', ')}
            </p>
          )}
          {syncResult.guardiasNoReconocidos.length > 0 && (
            <p style={{ margin: '8px 0 0', color: '#975a16' }}>
              ⚠ Carpetas de guardia no reconocidas (el nombre no es "Apellidos Nombres": tiene guion o está vacío). Mayúsculas y minúsculas valen igual. No se generó ningún registro para: {syncResult.guardiasNoReconocidos.join(', ')}
            </p>
          )}
          {/* Formato viejo: la carpeta SÍ se sincronizó, esto solo marca cuáles
              conviene renombrar en Drive. El sistema nunca renombra solo. */}
          {(syncResult.guardiasFormatoInvalido?.length ?? 0) > 0 && (
            <p style={{ margin: '8px 0 0', color: '#975a16' }}>
              ⚠ Estas carpetas se sincronizaron bien, pero su nombre no sigue el formato "Apellidos Nombres" (sin guion, sin cédula y sin puesto): {syncResult.guardiasFormatoInvalido.join(' · ')}
            </p>
          )}
          {syncResult.renombresIgnorados.length > 0 && (
            <p style={{ margin: '8px 0 0', color: '#975a16' }}>
              ⚠ Renombres de guardia no aplicados por seguridad (revisa si fueron intencionales): {syncResult.renombresIgnorados.join(' · ')}
            </p>
          )}
          {syncResult.guardiasFueraConCarpetaActiva.length > 0 && (
            <p style={{ margin: '8px 0 0', color: '#975a16' }}>
              ⚠ Ya registrados como salida en Historial, pero su carpeta sigue activa en Drive (no se les reabrió asignación): {syncResult.guardiasFueraConCarpetaActiva.join(', ')} — borra o mueve su carpeta, o si volvieron a trabajar registra su reingreso primero.
            </p>
          )}
          {syncResult.errors.length > 0 && (
            <p style={{ margin: '8px 0 0', color: '#c53030' }}>{syncResult.errors.join(' · ')}</p>
          )}
        </div>
      )}

      {!modoOperaciones && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '16px', marginBottom: '24px' }}>
        <KpiCard icon={<Users size={26} />} value={kpis.activos} label="Guardias activos (con asignación)" color="#276749" />
        <KpiCard icon={<Landmark size={26} />} value={kpis.publicas} label="En entidad pública" color="#1d4ed8" />
        <KpiCard icon={<Building2 size={26} />} value={kpis.privadas} label="En entidad privada" color="#6b46c1" />
        <KpiCard icon={<UserX size={26} />} value={kpis.sinAsignar} label="Sin asignación activa" color="#c53030" />
      </div>}

      <div className="admin-section">
        {/* Filtros a la izquierda, acciones SIEMPRE a la derecha. "Limpiar"
            no aparece y desaparece (eso empujaba "Exportar" a la línea de
            abajo al escribir en un filtro): está fijo y solo se deshabilita.
            Ver la sección LAYOUT ESTABLE en styles.css. */}
        <div className="filter-bar" style={{ marginBottom: '16px', alignItems: 'center' }}>
          <div className="filter-bar-fields">
            <input
              type="text"
              placeholder="Buscar por nombre o cédula..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ flex: '1 1 200px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.9rem' }}
            />
          </div>

          <div className="filter-bar-actions">
            <ColumnPickerMenu
              columns={columnasElegibles}
              visible={columnPrefs.visible}
              pinned={columnPrefs.pinned}
              maxPinned={columnPrefs.maxPinned}
              fixedLabel="Apellidos"
              onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
            />
            <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
            <button className="btn-secondary" onClick={() => setShowExportModal(true)} disabled={filtered.length === 0} style={{ whiteSpace: 'nowrap' }}>
              📤 Exportar
            </button>
          </div>
        </div>

        <ChipsFiltros cf={cf} />

        {loading ? (
          <div className="loading-state">Cargando guardias...</div>
        ) : rows.length === 0 ? (
          <div className="empty-state">No se encontraron guardias.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th {...thProps('apellidos')} style={{ width: '19%' }}>Apellidos {!modoOperaciones && <ColumnFilter cf={cf} col="situacion" segundo />}<ColumnFilter cf={cf} col="apellidos" orden={ordenDe('apellidos')} /></th>
                  {visibles.map((k) => (
                    <th key={k} {...thProps(k)}>{columnasElegibles.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={ordenDe(k)} /></th>
                  ))}
                  {hayAcciones && <th style={{ textAlign: 'right' }}>Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {filasOrdenadas.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 1 + Number(hayAcciones)} mensaje="No se encontraron guardias con estos filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                )}
                {filasOrdenadas.map((r) => (
                  <tr key={r.cedula || r.name} style={{ opacity: r.fuera ? 0.6 : 1 }}>
                    <td>
                      <div style={{ fontWeight: 700, color: 'var(--azul-oscuro)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span
                          className="truncate"
                          title={r.nombreSeparadoExacto ? r.apellidos : `${r.name} — la separación en apellidos y nombres es aproximada: esta persona no tiene guardado el formulario de postulación, así que se asumieron dos apellidos.`}
                          style={!r.nombreSeparadoExacto ? { borderBottom: '1px dotted #cbd5e1' } : undefined}
                        >
                          {r.apellidos || '—'}
                        </span>
                        {r.fuera && (
                          <span className="status-badge" style={{ background: '#edf2f7', color: '#718096', fontSize: '0.68rem', flex: '0 0 auto' }}>Fuera</span>
                        )}
                        {r.sinCarpeta && (
                          // Solo un icono (el chip de texto cortaba el apellido en la columna angosta); el detalle va en el tooltip.
                          <span
                            role="img"
                            aria-label="Sin carpeta en Drive"
                            title={modoOperaciones ? 'Sin carpeta en Drive: Operaciones la registró desde un viaje y RRHH aún no le crea su carpeta.' : 'Sin carpeta en Drive: Operaciones la registró desde un viaje. Crea su carpeta en Drive con el nombre «Apellidos Nombres» y sincroniza.'}
                            style={{ flex: '0 0 auto', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '20px', height: '20px', borderRadius: '6px', background: '#fef3c7', color: '#92400e', cursor: 'help' }}
                          >
                            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                              <path d="M4 4l16 16" />
                            </svg>
                          </span>
                        )}
                      </div>
                    </td>
                    {visibles.map((k) => {
                      if (k === 'nombres') return (
                        <td key={k}>
                          <span className="truncate" title={r.nombreSeparadoExacto ? r.nombres : r.name}>
                            {r.nombres || '—'}
                          </span>
                        </td>
                      );
                      if (k === 'cedula') return (
                        <td key={k} style={{ fontFamily: 'monospace', fontWeight: 600 }} title={esSinCedula(r) ? 'Esta carpeta no tiene una cédula de 10 dígitos. El identificador interno no es una cédula.' : undefined}>{cedulaVisible(r.cedula)}</td>
                      );
                      if (k === 'ingreso') return (
                        <td key={k}>{r.fechaIngreso ? diaLegible(r.fechaIngreso) : <span style={{ color: '#a0aec0' }}>—</span>}</td>
                      );
                      if (k === 'situacion') return (
                        <td key={k}>
                          <span className="status-badge" style={r.fuera ? { background: '#edf2f7', color: '#718096' } : { background: '#c6f6d5', color: '#276749' }}>
                            {r.fuera ? 'Inactivo' : 'Activo'}
                          </span>
                        </td>
                      );
                      if (k === 'entidad') return (
                        <td key={k}><span className="truncate" title={r.entidad?.nombre}>{r.entidad ? r.entidad.nombre : <span style={{ color: '#a0aec0' }}>Sin asignación</span>}</span></td>
                      );
                      return (
                        <td key={k}>
                          {r.entidad ? (
                            <span className="status-badge" style={{ background: TIPO_COLOR[r.entidad.tipo].bg, color: TIPO_COLOR[r.entidad.tipo].fg }}>
                              {TIPO_LABEL[r.entidad.tipo]}
                            </span>
                          ) : '—'}
                        </td>
                      );
                    })}
                    {hayAcciones && <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
                        {puedePonerCedula && esSinCedula(r) && (
                          <button
                            type="button"
                            onClick={() => setPoniendoCedula(r)}
                            title="Poner la cédula de esta persona"
                            className="btn-secondary"
                            style={{ padding: '6px 10px', display: 'flex', alignItems: 'center', fontSize: '0.78rem', fontWeight: 700, whiteSpace: 'nowrap' }}
                          >
                            Poner cédula
                          </button>
                        )}
                        {modoOperaciones && puedePonerCedula && (
                          <button
                            type="button"
                            onClick={() => setEditandoIngreso(r)}
                            title="Editar la fecha de ingreso"
                            aria-label={`Editar la fecha de ingreso de ${r.name}`}
                            className="btn-secondary"
                            style={{ padding: '6px 8px', display: 'flex', alignItems: 'center' }}
                          >
                            <CalendarDays size={15} />
                          </button>
                        )}
                        {canEdit && (
                          <button
                            onClick={() => setFichaGuardia({ name: r.name, cedula: r.cedula })}
                            disabled={!r.cedula}
                            title="Ficha personal"
                            className="btn-secondary"
                            style={{ padding: '6px 8px', display: 'flex', alignItems: 'center' }}
                          >
                            <IdCard size={15} />
                          </button>
                        )}
                        {canEdit && !r.fuera && (
                          <button
                            onClick={() => openMoverModal(r)}
                            disabled={!r.cedula}
                            title={r.entidad ? 'Mover a otra entidad' : 'Asignar a una entidad'}
                            className="btn-secondary"
                            style={{ padding: '6px 8px', display: 'flex', alignItems: 'center' }}
                          >
                            <ArrowRightLeft size={15} />
                          </button>
                        )}
                        {!modoOperaciones && !r.fuera && (
                          <button
                            onClick={() => handleRegistrarSalida(r)}
                            disabled={!r.cedula || salidaEnCurso === r.cedula}
                            title="Registrar salida"
                            className="btn-secondary"
                            style={{ padding: '6px 8px', display: 'flex', alignItems: 'center', color: '#c53030' }}
                          >
                            <LogOut size={15} />
                          </button>
                        )}
                        {canEdit && r.fuera && (
                          <button
                            onClick={() => { setQuitarError(''); setConfirmandoQuitar(r); }}
                            disabled={quitando}
                            title="Quitar de la lista"
                            className="btn-secondary"
                            style={{ padding: '6px 8px', display: 'flex', alignItems: 'center', color: '#c53030' }}
                          >
                            <X size={15} />
                          </button>
                        )}
                      </div>
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {poniendoCedula && (
        <PonerCedulaModal
          nombre={poniendoCedula.name}
          claveActual={poniendoCedula.cedula}
          onClose={() => setPoniendoCedula(null)}
          onGuardada={(p) => {
            setPoniendoCedula(null);
            // Recarga esta lista y avisa a los selectores de personal que haya abiertos.
            window.dispatchEvent(new CustomEvent(EVENTO_PERSONA_ACTUALIZADA, { detail: p }));
          }}
        />
      )}
      {editandoIngreso && (
        <GuardiaFechaIngresoModal
          nombre={editandoIngreso.name}
          cedula={editandoIngreso.cedula}
          fechaActual={editandoIngreso.fechaIngreso ?? null}
          fuera={editandoIngreso.fuera}
          onClose={() => setEditandoIngreso(null)}
          onGuardado={() => {
            showToast(`Fecha de ingreso de ${editandoIngreso.name} guardada.`, 'success');
            setEditandoIngreso(null);
            load();
          }}
        />
      )}
      {!modoOperaciones && <GuardiaFichaModal guardia={fichaGuardia} onClose={cerrarFicha} onSaved={load} />}
      {!modoOperaciones && <MovimientoDetalleModal movimientoId={movimientoDetalleId} onClose={() => setMovimientoDetalleId(null)} />}
      {showFieldsConfig && (
        <PersonalFieldsConfigModal scope="GUARDIA" onClose={() => setShowFieldsConfig(false)} onChanged={() => {}} />
      )}
      {showExportModal && (
        <GuardiasExportModal
          columns={exportColumns}
          rows={exportRows}
          onClose={() => setShowExportModal(false)}
        />
      )}

      {/* MODAL: CONFIGURAR CARPETA DE DRIVE (Público/Privado/Entidad/Guardia) */}
      {showConfigModal && (
        <div className="modal-overlay" onClick={() => setShowConfigModal(false)}>
          <div className="modal modal-lg" style={{ maxWidth: '640px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Settings size={17} /> Configurar Carpeta de Drive — Guardias
              </h3>
              <button className="modal-close" onClick={() => setShowConfigModal(false)}>
                <X size={16} />
              </button>
            </div>

            <div className="modal-body">
              <div style={{ background: '#ebf8ff', border: '1px solid #bee3f8', borderRadius: '10px', padding: '16px' }}>
                <p style={{ margin: '0 0 10px', fontSize: '0.85rem', color: '#2b6cb0' }}>
                  Esta carpeta alimenta el Listado de Guardias, Entidades y Requisitos, Asignaciones y Cumplimiento. Debe tener esta estructura exacta:
                </p>
                <pre style={{
                  margin: 0, padding: '12px', background: '#fff', border: '1px solid #bee3f8', borderRadius: '8px',
                  fontSize: '0.78rem', lineHeight: 1.6, color: '#1a202c', overflowX: 'auto',
                }}>
{`📁 (la carpeta raíz que configures abajo)
 ├── 📁 Público                          ← exactamente ese nombre
 │     └── 📁 <Provincia - Entidad>         ← ej. GUAYAS - ZUMOCACAO
 │            └── 📁 <Apellidos Nombres>  ← 1 carpeta por guardia
 │                   └── (sus documentos)
 ├── 📁 Privado                          ← exactamente ese nombre
 │     └── 📁 <Provincia - Entidad>
 │            └── 📁 <Apellidos Nombres>
 └── 📁 Sin Asignar                      ← recién contratados, aún sin entidad
       └── 📁 <Apellidos Nombres>`}
                </pre>
                <p style={{ margin: '10px 0 0', fontSize: '0.8rem', color: '#718096' }}>
                  Si el nombre de una carpeta de entidad no existe todavía en "Entidades y Requisitos", se crea automáticamente al sincronizar. Nunca se borra una entidad ni sus requisitos por borrar o mover una carpeta — el guardia solo queda "sin asignación" hasta que la carpeta reaparezca con el mismo nombre.
                </p>
                <p style={{ margin: '8px 0 0', fontSize: '0.8rem', color: '#718096' }}>
                  Cada sincronización también crea o actualiza, dentro de la carpeta de cada guardia, un archivo <code>Datos_Personales.json</code> con su ficha (editable con el ícono <IdCard size={12} style={{ verticalAlign: 'middle' }} /> "Ficha personal" de cada fila).
                </p>
                <p style={{ margin: '8px 0 0', fontSize: '0.8rem', color: '#718096' }}>
                  Abre la carpeta raíz en Drive y copia el enlace completo desde la barra de direcciones o con "Compartir → Copiar enlace".
                </p>
                <p style={{ margin: '8px 0 0', fontSize: '0.8rem', color: '#c53030', fontWeight: 600 }}>
                  IMPORTANTE: comparte esa carpeta como Editor (no solo Lector) con <code>drive-sync@agentes-504115.iam.gserviceaccount.com</code> — la sincronización necesita poder crear el archivo Datos_Personales.json en cada carpeta de guardia.
                </p>
              </div>

              {loadingConfig ? (
                <div className="loading-state">Cargando configuración...</div>
              ) : (
                <>
                  {configError && <div className="form-error" style={{ marginTop: '14px' }}>{configError}</div>}

                  <div className="form-group" style={{ marginTop: '14px' }}>
                    <label>Enlace de la carpeta raíz en Drive *</label>
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <input
                        type="text"
                        value={configFolderId}
                        onChange={(e) => { setConfigFolderId(e.target.value); setConfigTestResult(null); }}
                        placeholder="https://drive.google.com/drive/folders/1ABC123..."
                        style={{ flex: 1, minWidth: 0 }}
                      />
                      <OpenFolderButton value={configFolderId} />
                    </div>
                  </div>

                  {configTestResult && (
                    <div style={{
                      padding: '12px', borderRadius: '8px', marginTop: '10px',
                      background: configTestResult.success ? '#f0fff4' : '#fff5f5',
                      border: `1px solid ${configTestResult.success ? '#c6f6d5' : '#fed7d7'}`,
                    }}>
                      <p style={{ margin: 0, fontSize: '0.85rem', color: configTestResult.success ? '#276749' : '#c53030' }}>
                        {configTestResult.success
                          ? `✅ Conexión exitosa: ${configTestResult.folderName} (${configTestResult.folderId})`
                          : `❌ ${configTestResult.message}`}
                      </p>
                    </div>
                  )}

                  {driveConfig?.driveFolderId && (
                    <div style={{ padding: '12px', background: '#f7fafc', borderRadius: '8px', border: '1px solid #e2e8f0', marginTop: '10px' }}>
                      <p style={{ margin: 0, fontSize: '0.85rem', color: '#718096' }}>
                        <strong>Configuración actual:</strong> {driveConfig.driveFolderName} ({driveConfig.driveFolderId})
                      </p>
                    </div>
                  )}

                  <div style={{ marginTop: '20px', paddingTop: '16px', borderTop: '1px solid #e2e8f0' }}>
                    <p style={{ margin: '0 0 4px', fontSize: '0.85rem', fontWeight: 700, color: 'var(--azul-oscuro)' }}>
                      Carpeta de archivo (guardias fuera)
                    </p>
                    <p style={{ margin: '0 0 10px', fontSize: '0.78rem', color: '#718096' }}>
                      Destino del botón "Archivar carpeta" (detalle de una salida completada, en Historial). Independiente de la carpeta raíz de arriba.
                    </p>
                    {archiveConfigError && <div className="form-error" style={{ marginBottom: '10px' }}>{archiveConfigError}</div>}
                    <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                      <input
                        type="text"
                        value={archiveFolderId}
                        onChange={(e) => setArchiveFolderId(e.target.value)}
                        placeholder="https://drive.google.com/drive/folders/1XYZ789..."
                        style={{ flex: 1, minWidth: 0 }}
                      />
                      <OpenFolderButton value={archiveFolderId} title="Abrir carpeta de archivo" />
                      <button className="btn-secondary" onClick={handleSaveArchiveConfig} disabled={savingArchiveConfig}>
                        {savingArchiveConfig ? 'Guardando...' : 'Guardar'}
                      </button>
                    </div>
                    {archiveConfig?.driveFolderId && (
                      <p style={{ margin: '8px 0 0', fontSize: '0.8rem', color: '#718096' }}>
                        Actual: {archiveConfig.driveFolderName} ({archiveConfig.driveFolderId})
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>

            {!loadingConfig && (
              <div className="modal-actions">
                <button className="btn-secondary" onClick={handleTestConfig} disabled={testingConfig} style={{ opacity: testingConfig ? 0.6 : 1 }}>
                  {testingConfig ? 'Probando...' : 'Probar Conexión'}
                </button>
                <button className="auth-btn" onClick={handleSaveConfig} disabled={savingConfig} style={{ opacity: savingConfig ? 0.6 : 1 }}>
                  {savingConfig ? 'Guardando...' : 'Guardar y Sincronizar'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: ASIGNAR/MOVER GUARDIA A ENTIDAD */}
      {moverGuardia && (
        <div className="modal-overlay" onClick={() => !moviendo && setMoverGuardia(null)}>
          <div className="modal" style={{ maxWidth: '440px' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ArrowRightLeft size={17} /> {moverGuardia.entidad ? 'Mover de entidad' : 'Asignar a entidad'}
              </h3>
              <button className="modal-close" onClick={() => setMoverGuardia(null)} disabled={moviendo}>
                <X size={16} />
              </button>
            </div>

            <div className="modal-body">
              <p style={{ margin: '0 0 14px', fontSize: '0.88rem', color: '#4a5568' }}>
                Esto mueve la carpeta de Drive de <strong>{moverGuardia.name}</strong>
                {moverGuardia.entidad ? <> de <strong>{moverGuardia.entidad.nombre}</strong> a</> : ' a'} la entidad que elijas — no se borra ningún documento, y la asignación queda actualizada de inmediato.
              </p>

              {moverError && <div className="form-error" style={{ marginBottom: '12px' }}>{moverError}</div>}

              <div className="form-group">
                <label>Entidad destino *</label>
                <select
                  value={moverEntidadId}
                  onChange={(e) => setMoverEntidadId(e.target.value ? Number(e.target.value) : '')}
                  style={{ width: '100%' }}
                >
                  <option value="">Selecciona una entidad...</option>
                  {entidades.filter((e) => e.activo).map((e) => (
                    <option key={e.id} value={e.id} disabled={e.id === moverGuardia.entidad?.id}>
                      {e.nombre} ({TIPO_LABEL[e.tipo]})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setMoverGuardia(null)} disabled={moviendo}>
                Cancelar
              </button>
              <button className="auth-btn" onClick={() => handleConfirmMover()} disabled={moviendo || !moverEntidadId}>
                {moviendo ? 'Moviendo...' : 'Confirmar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmarCrearCarpeta && (
        <ConfirmDialog
          title="Crear carpeta de la entidad"
          message={`No se encontró ninguna carpeta parecida a "${confirmarCrearCarpeta.entidadNombre}" en ${confirmarCrearCarpeta.tipoLabel}. ¿Crearla en Drive y vincularla a esta entidad?`}
          confirmLabel="Sí, crear y vincular"
          onConfirm={handleConfirmarCrearCarpeta}
          onCancel={handleCancelarCrearCarpeta}
        />
      )}

      {confirmandoSalida && (
        <ConfirmDialog
          title="Registrar salida"
          message={`¿Seguro que deseas registrar la salida de ${confirmandoSalida.name}?`}
          confirmLabel="Sí, registrar salida"
          danger
          onConfirm={confirmarRegistrarSalida}
          onCancel={() => setConfirmandoSalida(null)}
        />
      )}
      {confirmandoQuitar && (
        <ConfirmDialog
          title="Quitar de la lista"
          message={`¿Quitar a ${confirmandoQuitar.name} de la lista? Su carpeta se manda a la papelera de Drive de quien es dueño, y no vuelve a aparecer al sincronizar. Desde esa papelera se puede restaurar.`}
          confirmLabel="Sí, quitar y enviar a la papelera"
          danger
          onConfirm={confirmarQuitarDeLista}
          onCancel={() => setConfirmandoQuitar(null)}
        />
      )}
    </div>
  );
}
