import { useState, useEffect, useMemo, useRef } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useLocation, useNavigate } from 'react-router-dom';
import { RefreshCw, Settings, Settings2, X, LogOut, IdCard, ArrowRightLeft, CalendarDays, UserPlus, RotateCcw, FolderSync, FileSpreadsheet } from 'lucide-react';
import RrhhPageHeader from '../../components/personal/RrhhPageHeader';
import OperacionesPageHeader from '../../components/operaciones/OperacionesPageHeader';
import GuardiaFechaIngresoModal from '../../components/personal/GuardiaFechaIngresoModal';
import { EVENTO_PERSONA_ACTUALIZADA } from '../../components/custodias/EmpleadoSelect';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../../components/common/FiltrarOrdenarMovil';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import type { ColumnaFiltro } from '../../utils/columnFilters';
import { VACIO, filtroDeValores, type FiltrosColumna } from '../../utils/columnFilters';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useEsCelular } from '../../hooks/useEsCelular';
import '../../styles/lista-tarjetas.css';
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
import ExportTableButton from '../../components/common/ExportTableButton';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import PersonaFichaModal from '../../components/personal/padron/PersonaFichaModal';
import NombreFichaEnlace from '../../components/personal/padron/NombreFichaEnlace';
import FranjaKpisGuardias from '../../components/personal/padron/FranjaKpisGuardias';
import ImportarGuardiasModal from '../../components/personal/padron/ImportarGuardiasModal';
import SalidaPersonaModal from '../../components/personal/padron/SalidaPersonaModal';
import CarpetaDriveCelda, { DocumentosCarpetaModal } from '../../components/personal/padron/CarpetaDriveCelda';
import LecturaDriveAviso, { LecturaDriveDetalleModal } from '../../components/personal/padron/LecturaDriveAviso';
import AvisoDatosPendientes from '../../components/datos-pendientes/AvisoDatosPendientes';
import { useLecturaDrive, progresoLectura } from '../../components/personal/padron/useLecturaDrive';
import {
  CAMPOS_FICHA_RETIRADOS, ENTRENAMIENTO_COLOR, ENTRENAMIENTO_ETIQUETA, RANGOS_ANTIGUEDAD, RANGOS_EDAD,
  diaLegible, edadEn, fechaDia, estadoEntrenamiento, hoyEcuador, mesesCompletos, mesesLegibles, rangoAntiguedad, rangoEdad,
} from '../../components/personal/padron/fechas';

/** Etiquetas del orden de las columnas calculadas: no se leen como A → Z. */
const ORDEN_CALCULADAS: Record<string, [string, string]> = { edad: ['Menor primero', 'Mayor primero'], antiguedad: ['Menos antigüedad primero', 'Más antigüedad primero'] };

/** Edad en años de la persona (de la fecha de nacimiento de su ficha); null si no la tiene. */
const edadDeFila = (r: { persona?: { fechaNacimiento: string | null } }): number | null => edadEn(r.persona?.fechaNacimiento);
/** Antigüedad en meses: desde el ingreso del periodo vigente hasta hoy (quien ya salió, hasta su salida). Un reingreso reinicia la cuenta. */
const antiguedadDeFila = (r: { fechaIngreso?: string | null; fuera: boolean; fechaSalida?: string | null }): number | null =>
  mesesCompletos(r.fechaIngreso, r.fuera ? r.fechaSalida : hoyEcuador());
import { mensajeDeError } from '../../components/custodias/ClienteSelect';
import {
  getPadron, reactivarPersonaPadron,
  type AreaOrg, type PersonaPadron,
} from '../../services/padron.service';
import OpenFolderButton from '../../components/common/OpenFolderButton';
import { getDriveConfig, saveDriveConfig, testDriveConnection, quitarGuardiaFueraDeLista } from '../../services/personal.service';
import MovimientoDetalleModal from '../../components/personal/MovimientoDetalleModal';
import PersonalFieldsConfigModal from '../../components/personal/PersonalFieldsConfigModal';
import { usePerm } from '../../contexts/PermissionsContext';
import { useToast } from '../../contexts/ToastContext';
import { cedulaVisible } from '../../utils/postulacionValidacion';
import { extractDriveFolderId, buildDriveFolderLink } from '../../utils/driveLink';

interface GuardiaRow {
  name: string;
  apellidos: string;
  nombres: string;
  nombreSeparadoExacto: boolean;
  /** Clave con la que RRHH identifica a la persona (ficha, asignaciones, movimientos). Puede ser interna: no se muestra. */
  cedula: string;
  /** Lo que se MUESTRA: la cédula de verdad o «Sin cédula». */
  cedulaTexto: string;
  sinCedula: boolean;
  /** Asignación VIEJA de RRHH (tabla de entidades por carpeta de Drive). Solo sirve para «Mover a otra entidad» y como respaldo. */
  asignacion: AsignacionGuardia | null;
  entidad: Entidad | null;
  /**
   * Dónde trabaja HOY, lo que muestran la franja, la columna Entidad y los filtros: el puesto que Operaciones le dio (entidad,
   * contrato y tipo público/privado); si no tiene puesto, la asignación vieja de RRHH.
   */
  ubic: UbicacionFila | null;
  fuera: boolean;
  /** Creada por Operaciones desde un viaje: todavía sin carpeta en Drive. */
  sinCarpeta: boolean;
  /** Día de ingreso (AAAA-MM-DD) de su ficha; solo lo trae el padrón. */
  fechaIngreso?: string | null;
  /** Solo en el padrón único de RRHH (no en el modo Operaciones). */
  persona?: PersonaPadron;
  cargo?: string | null;
  areaOrg?: AreaOrg;
  fechaSalida?: string | null;
  motivoSalida?: string | null;
  carpetaEstado?: 'ENCONTRADA' | 'SIN_CARPETA' | 'SIN_LEER';
}

interface UbicacionFila {
  /** Clave del filtro: «op-<id>» (entidad de Operaciones) o «rrhh-<id>» (entidad de la tabla vieja). */
  clave: string;
  nombre: string;
  tipo: EntidadTipo;
  contrato: string | null;
  origen: 'PUESTO' | 'RRHH';
}

/**
 * Ancho inicial (px) de cada columna: el justo para que la cabecera (con el botón de ordenar y filtrar) y los valores se lean
 * completos, sin «N…» ni «EN SERVI». Quien arrastre un borde manda (ese ancho se recuerda).
 */
const ANCHO_APELLIDOS = 190;
const ANCHO_ACCIONES = 104;
const ANCHO_COLUMNA: Record<string, number> = {
  nombres: 190, cedula: 125, cargo: 115, entidad: 200, tipo: 110, situacion: 150, ingreso: 125, edad: 100, antiguedad: 140,
  bachiller: 125, entrenamiento: 200, nivelI: 105, nivelII: 105, salida: 190, motivo: 200, carpeta: 190, faltantes: 220, sexo: 100, estadoCivil: 125, residencia: 170,
};
const anchoDeColumna = (k: string): number => (k === 'apellidos' ? ANCHO_APELLIDOS : k === 'acciones' ? ANCHO_ACCIONES : k.startsWith('campo:') ? 170 : ANCHO_COLUMNA[k] ?? 140);

/** Lo mínimo que puede medir cada columna sin perder su cabecera, cuando las elegidas no caben en la pantalla. */
const ANCHO_MINIMO_COLUMNA: Record<string, number> = {
  apellidos: 150, nombres: 135, cedula: 108, cargo: 96, entidad: 150, tipo: 96, situacion: 122, ingreso: 112, edad: 80, antiguedad: 120,
  bachiller: 105, entrenamiento: 152, nivelI: 90, nivelII: 90, salida: 150, motivo: 150, carpeta: 150, faltantes: 150, sexo: 85, estadoCivil: 110, residencia: 130, acciones: 84,
};

/**
 * Anchos de las columnas visibles: los de siempre si caben; si no, se encogen parejo hasta su mínimo, para que con una o dos
 * columnas añadidas no haya que desplazar la tabla de lado ni quede recortada la última.
 */
function anchosQueCaben(claves: string[], disponible: number): { de: Record<string, number>; total: number; apretada: boolean } {
  const normal = claves.map(anchoDeColumna);
  const minimo = claves.map((k, i) => Math.min(normal[i], ANCHO_MINIMO_COLUMNA[k] ?? 130));
  const suma = (v: number[]) => v.reduce((t, x) => t + x, 0);
  const sobra = suma(normal) - suma(minimo);
  const apretada = disponible > 0 && suma(normal) > disponible;
  const t = !apretada || sobra <= 0 ? 1 : Math.max(0, (disponible - suma(minimo)) / sobra);
  const anchos = normal.map((n, i) => Math.floor(minimo[i] + (n - minimo[i]) * t));
  return { de: Object.fromEntries(claves.map((k, i) => [k, anchos[i]])), total: suma(anchos), apretada };
}

const TIPO_LABEL: Record<EntidadTipo, string> = { PUBLICA: 'Pública', PRIVADA: 'Privada' };
const TIPO_COLOR: Record<EntidadTipo, { bg: string; fg: string }> = {
  PUBLICA: { bg: '#bfdbfe', fg: '#1d4ed8' },
  PRIVADA: { bg: '#e9d8fd', fg: '#6b46c1' },
};

// Gerencia, administrativo, etc. no entran en entrenamiento (Configuración de RRHH → Cargos).
const cuentaEntr = (r: GuardiaRow) => r.persona?.cuentaEntrenamiento !== false;
const NO_APLICA = { valor: 'NO_APLICA', etiqueta: 'No aplica' };

/**
 * Listado de personal. En RRHH (`/rrhh/guardias`) lee el PADRÓN ÚNICO (`getPadron`, con cargo, salida y carpeta de Drive) más asignaciones y fichas, y
 * muestra SOLO personal de seguridad (los administrativos tienen su submódulo); abre en «En servicio». En el modo
 * Operaciones (`/operaciones/guardias` y `/custodias/guardias`, `modoOperaciones`) no llama a nada de RRHH (el usuario
 * puede no tener esa sección): muestra el padrón con su fecha de ingreso y su estado (solo lectura, lo marca RRHH) y
 * lo único que se puede escribir es la cédula de quien aparece «Sin cédula» y la fecha de ingreso.
 */
// Columnas que vienen marcadas en la ventana de exportar; las demás se agregan allí.
const COLUMNAS_EXPORTAR_MARCADAS = ['name', 'cedula', 'entidad', 'tipo', 'estado'];

export default function GuardiasList({ modoOperaciones = false }: { modoOperaciones?: boolean } = {}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { canWrite } = usePerm();
  const { showToast } = useToast();
  const canEdit = !modoOperaciones && canWrite('RRHH');
  // «Fecha de ingreso» escribe con el permiso de Operaciones, en el modo Operaciones. La cédula se pone en la ficha de la persona.
  const puedePonerCedula = canWrite('OPERACIONES');
  const [editandoIngreso, setEditandoIngreso] = useState<GuardiaRow | null>(null);

  // «Columnas»: Apellidos y Acciones van siempre; el resto cada quien lo muestra u oculta. En Operaciones (solo
  // consulta) no hay entidad ni tipo, así que tiene su propia lista y su propia preferencia guardada.
  // Las fichas y los campos que RRHH agrega (también los de «Entrenamientos») viven arriba porque alimentan columnas y filtros.
  const [fichas, setFichas] = useState<GuardiaFichaPersonal[]>([]);
  const [fieldDefs, setFieldDefs] = useState<PersonalFieldDefinition[]>([]);
  const [importando, setImportando] = useState(false);
  const camposExtra = useMemo(() => fieldDefs.filter((d) => !CAMPOS_FICHA_RETIRADOS.includes(d.key) && d.key !== 'fecha_ingreso'), [fieldDefs]);
  const fichaPorCedula = useMemo(() => new Map(fichas.map((f) => [f.cedula, f])), [fichas]);
  const columnasElegibles = useMemo(
    () => modoOperaciones
      ? [{ key: 'nombres', label: 'Nombres' }, { key: 'cedula', label: 'Cédula' }, { key: 'ingreso', label: 'Fecha de ingreso' }, { key: 'situacion', label: 'Estado' }]
      : [
        { key: 'nombres', label: 'Nombres' }, { key: 'cedula', label: 'Cédula' }, { key: 'cargo', label: 'Cargo' },
        { key: 'entidad', label: 'Entidad actual' }, { key: 'tipo', label: 'Tipo' }, { key: 'situacion', label: 'Situación' }, { key: 'ingreso', label: 'Fecha de ingreso' },
        { key: 'edad', label: 'Edad' }, { key: 'antiguedad', label: 'Antigüedad' },
        { key: 'bachiller', label: 'Bachiller' }, { key: 'entrenamiento', label: 'Reentrenamiento' }, { key: 'nivelI', label: 'Nivel I' }, { key: 'nivelII', label: 'Nivel II' },
        { key: 'salida', label: 'Salida' }, { key: 'motivo', label: 'Motivo de salida' },
        { key: 'carpeta', label: 'Carpeta en Drive' }, { key: 'faltantes', label: 'Documentos que faltan' },
        { key: 'sexo', label: 'Sexo' }, { key: 'estadoCivil', label: 'Estado civil' }, { key: 'residencia', label: 'Lugar de residencia' },
        ...camposExtra.map((d) => ({ key: `campo:${d.key}`, label: d.label })),
      ],
    [modoOperaciones, camposExtra],
  );
  // Por defecto (RRHH, 2026-12-22) se ve solo lo del día a día y todo cabe sin cortarse: Nombres, Cédula, Cargo, Situación y
  // Reentrenamiento. Lo demás (fecha de ingreso, entidad, tipo, carpeta de Drive, bachiller, niveles, salida, edad, antigüedad, datos
  // personales y los campos que agrega RRHH) se activa desde «Columnas».
  const PRINCIPALES_RRHH = ['nombres', 'cedula', 'cargo', 'situacion', 'entrenamiento'];
  const columnasPorDefecto = modoOperaciones
    ? columnasElegibles.map((c) => c.key)
    : columnasElegibles.map((c) => c.key).filter((k) => PRINCIPALES_RRHH.includes(k));
  // v6: la lista por defecto cambió (menos columnas); con la preferencia anterior guardada seguiría viéndose la tabla apretada.
  const claveTabla = modoOperaciones ? 'guardias-operaciones-v2' : 'guardias-v6';
  const columnPrefs = useColumnPreferences(claveTabla, columnasPorDefecto);
  const visibles = columnPrefs.visible.filter((k) => columnasElegibles.some((c) => c.key === k));
  const hayAcciones = modoOperaciones ? puedePonerCedula : (canEdit || puedePonerCedula);
  const esCelular = useEsCelular();
  // Modo Operaciones: el padrón viejo (getGuardias). Modo RRHH: el padrón único (getPadron).
  const [guardias, setGuardias] = useState<GuardiaPadron[]>([]);
  const [personas, setPersonas] = useState<PersonaPadron[]>([]);
  const personaPorClave = useMemo(() => new Map(personas.map((x) => [x.clave, x])), [personas]);
  // Correo y teléfono son los del listado compartido; la ficha queda de respaldo si ahí están vacíos.
  const valorCampoExtra = (cedula: string, key: string): string => {
    const persona = key === 'email' || key === 'telefono' ? personaPorClave.get(cedula) : undefined;
    const delListado = key === 'email' ? persona?.correo : persona?.telefono;
    return delListado || (fichaPorCedula.get(cedula)?.camposPersonalizados?.[key] ?? '');
  };
  const [asignaciones, setAsignaciones] = useState<AsignacionGuardia[]>([]);
  const [entidades, setEntidades] = useState<Entidad[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useEstadoRecordado('search', '');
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
    // Cifras de otras pantallas (Dashboard, Entidades): llegan con la lista ya filtrada. Si piden «todos», traen su propia situación.
    const desde = (location.state as { filtrosGuardias?: FiltrosColumna } | null)?.filtrosGuardias;
    return desde ? { ...inicial, ...desde } : inicial;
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
  const [salidaDe, setSalidaDe] = useState<GuardiaRow | null>(null);
  const [confirmandoReactivar, setConfirmandoReactivar] = useState<GuardiaRow | null>(null);
  const [reactivando, setReactivando] = useState(false);
  // Alta / edición de una persona del padrón y lista de documentos de su carpeta.
  const [modalPersona, setModalPersona] = useState<{ persona: PersonaPadron | null } | null>(null);
  const [docsDe, setDocsDe] = useState<PersonaPadron | null>(null);
  const [verDetalleLectura, setVerDetalleLectura] = useState(false);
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

  // «Sincronizar Drive» = LECTURA de solo lectura (nunca escribe en Drive). La sincronización completa de entidades
  // (que sí revisa y crea cosas) queda como acción secundaria del menú junto al botón.
  const lectura = useLecturaDrive(!modoOperaciones, () => load());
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
      getPadron().then((data) => (Array.isArray(data?.personas) ? data.personas : [])),
      getAsignaciones({ activasOnly: true }),
      getEntidades(),
      getAllGuardiaFichas().catch(() => []),
      getPersonalFieldDefinitions('GUARDIA').catch(() => []),
    ])
      .then(([p, a, e, f, defs]) => {
        setPersonas(p);
        setAsignaciones(a || []);
        setEntidades(e || []);
        setFichas(f || []);
        setFieldDefs(defs || []);
      })
      .catch((err: any) => setError(mensajeDeError(err, 'No se pudo cargar el listado de personal.')))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  // Otra pantalla (un selector de viajes) le puso la cédula a alguien: se recarga la lista.
  useEffect(() => {
    window.addEventListener(EVENTO_PERSONA_ACTUALIZADA, load);
    return () => window.removeEventListener(EVENTO_PERSONA_ACTUALIZADA, load);
  }, []);

  // «Registrar salida» abre un formulario propio con la fecha real y el motivo (SalidaPersonaModal).
  const handleRegistrarSalida = (r: GuardiaRow) => {
    setSalidaError('');
    setSalidaDe(r);
  };

  const confirmarReactivar = async () => {
    const r = confirmandoReactivar;
    if (!r?.persona) return;
    setConfirmandoReactivar(null);
    setReactivando(true);
    setSalidaError('');
    try {
      await reactivarPersonaPadron(r.persona.id);
      showToast(`${r.name} volvió a estar en servicio.`, 'success');
      load();
    } catch (err: any) {
      setSalidaError(mensajeDeError(err, 'No se pudo reactivar a la persona. Inténtalo de nuevo.'));
    } finally {
      setReactivando(false);
    }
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
      setQuitarError(mensajeDeError(err, 'No se pudo quitar de la lista.'));
    } finally {
      setQuitando(false);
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
      setSyncError(mensajeDeError(err, 'No se pudo actualizar desde Drive. Inténtalo de nuevo en unos minutos.'));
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
      // La carpeta raíz cambió: se vuelve a leer TODO (solo lectura; no escribe en Drive).
      lectura.iniciar(true);
    } catch (err: any) {
      setConfigError(err.response?.data?.message || 'Error al guardar.');
    } finally {
      setSavingConfig(false);
    }
  };

  const entidadPorId = useMemo(() => new Map(entidades.map((e) => [e.id, e])), [entidades]);
  const asignacionPorCedula = useMemo(() => new Map(asignaciones.map((a) => [a.cedula, a])), [asignaciones]);

  const rows: GuardiaRow[] = useMemo(() => {
    if (modoOperaciones) {
      // En el modo Operaciones el padrón viejo ya dice si salió (no se piden las salidas de RRHH).
      return guardias.map((g) => {
        const cedulaTexto = cedulaVisible(g.cedulaReal || g.cedula);
        return { ...g, cedulaTexto, sinCedula: cedulaTexto === 'Sin cédula', asignacion: null, entidad: null, ubic: null, fuera: !!g.fuera, sinCarpeta: !!g.sinCarpeta };
      });
    }
    // Guardias es solo personal de seguridad: el personal administrativo tiene su propio submódulo.
    return personas.filter((p) => p.areaOrg === 'SEGURIDAD').map((p) => {
      const asignacion = asignacionPorCedula.get(p.clave) || null;
      const entidad = asignacion ? entidadPorId.get(asignacion.entidadId) || asignacion.entidad || null : null;
      // La asignación es la de Operaciones (el puesto); la de RRHH solo entra si la persona no tiene puesto.
      const ubic: UbicacionFila | null = p.asignacion
        ? { clave: `op-${p.asignacion.entidadId}`, nombre: p.asignacion.entidad, tipo: p.asignacion.tipo, contrato: p.asignacion.contrato, origen: 'PUESTO' }
        : asignacion
          // Una entidad vieja de RRHH enlazada al catálogo de Contratación Pública ES esa misma entidad: usa su misma clave que
          // la de los puestos, para que el filtro «Entidad actual» no la muestre dos veces (p. ej. «Kia»).
          ? { clave: entidad?.cpEntidadId != null ? `op-${entidad.cpEntidadId}` : `rrhh-${asignacion.entidadId}`, nombre: entidad?.nombre ?? `Entidad ${asignacion.entidadId}`, tipo: entidad?.tipo ?? 'PUBLICA', contrato: null, origen: 'RRHH' }
          : null;
      return {
        name: p.nombre,
        apellidos: p.apellidos,
        nombres: p.nombres,
        nombreSeparadoExacto: p.nombreSeparadoExacto,
        cedula: p.clave,
        cedulaTexto: p.cedula || 'Sin cédula',
        sinCedula: !p.cedula,
        asignacion,
        entidad,
        ubic,
        fuera: !p.activo,
        // En RRHH el estado de la carpeta tiene su propia columna; el icono junto al apellido es solo de Operaciones.
        sinCarpeta: false,
        fechaIngreso: p.fechaIngreso,
        persona: p,
        cargo: p.cargo,
        areaOrg: p.areaOrg,
        fechaSalida: p.fechaSalida,
        motivoSalida: p.motivoSalida,
        carpetaEstado: p.carpeta.estado,
      };
    });
  }, [guardias, personas, asignacionPorCedula, entidadPorId, modoOperaciones]);

  const rowsEnServicio = useMemo(() => rows.filter((r) => !r.fuera), [rows]);

  // Las cifras de arriba son de los guardias (personal de seguridad): los administrativos no se asignan a entidades.
  const kpis = useMemo(() => {
    const base = rowsEnServicio.filter((r) => modoOperaciones || r.areaOrg === 'SEGURIDAD');
    const activos = base.filter((r) => r.ubic).length;
    const publicas = base.filter((r) => r.ubic?.tipo === 'PUBLICA').length;
    const privadas = base.filter((r) => r.ubic?.tipo === 'PRIVADA').length;
    const sinAsignar = base.length - activos;
    const reentrenar = base.filter(cuentaEntr).filter((r) => { const e = estadoEntrenamiento(r.persona?.entrenamientoVence); return e === 'VENCIDO' || e === 'POR_VENCER'; }).length;
    return { activos, publicas, privadas, sinAsignar, reentrenar };
  }, [rowsEnServicio, modoOperaciones]);

  // Quien no tiene cédula de verdad aparece «Sin cédula» y se le puede poner.
  const esSinCedula = (r: GuardiaRow) => r.sinCedula;

  // Los filtros viven en la cabecera de cada columna (useColumnFilters); el buscador general se suma después.
  const cf = useColumnFilters<GuardiaRow>(rows, [
    { key: 'apellidos', etiqueta: 'Apellidos', tipo: 'texto', getValue: (r) => r.apellidos },
    {
      key: 'situacion', etiqueta: modoOperaciones ? 'Estado' : 'Situación', tipo: 'valores', orden: ['EN_SERVICIO', 'FUERA'], etiquetasConocidas: modoOperaciones ? { EN_SERVICIO: 'Activo', FUERA: 'Inactivo' } : { EN_SERVICIO: 'En servicio', FUERA: 'Fuera (ya salió)' },
      getValues: (r) => (modoOperaciones
        ? (r.fuera ? { valor: 'FUERA', etiqueta: 'Inactivo' } : { valor: 'EN_SERVICIO', etiqueta: 'Activo' })
        : (r.fuera ? { valor: 'FUERA', etiqueta: 'Fuera (ya salió)' } : { valor: 'EN_SERVICIO', etiqueta: 'En servicio' })),
    },
    { key: 'ingreso', etiqueta: 'Fecha de ingreso', tipo: 'fecha', soloDia: true, sinFecha: 'Sin fecha', getValue: (r) => r.fechaIngreso ?? null },
    { key: 'nombres', etiqueta: 'Nombres', tipo: 'texto', getValue: (r) => r.nombres },
    { key: 'cedula', etiqueta: 'Cédula', tipo: 'texto', getValue: (r) => r.cedulaTexto },
    ...(modoOperaciones ? [] : [
      {
        key: 'cargo', etiqueta: 'Cargo', tipo: 'valores' as const, vacio: 'Sin cargo',
        getValues: (r: GuardiaRow) => (r.cargo ? { valor: r.cargo, etiqueta: r.cargo } : null),
      },
      { key: 'salida', etiqueta: 'Salida', tipo: 'fecha' as const, soloDia: true, sinFecha: 'Sin fecha', getValue: (r: GuardiaRow) => r.fechaSalida ?? null },
      {
        key: 'bachiller', etiqueta: 'Bachiller', tipo: 'valores' as const, orden: ['SI', 'NO'], vacio: 'Sin dato',
        getValues: (r: GuardiaRow) => (r.persona?.bachiller === true ? { valor: 'SI', etiqueta: 'Sí' } : r.persona?.bachiller === false ? { valor: 'NO', etiqueta: 'No' } : null),
      },
      {
        key: 'nivelI', etiqueta: 'Nivel I', tipo: 'valores' as const, orden: ['SI', 'NO', 'NO_APLICA'], vacio: 'Sin dato',
        getValues: (r: GuardiaRow) => (!cuentaEntr(r) ? NO_APLICA : r.persona?.nivelI === true ? { valor: 'SI', etiqueta: 'Sí' } : r.persona?.nivelI === false ? { valor: 'NO', etiqueta: 'No' } : null),
      },
      {
        key: 'nivelII', etiqueta: 'Nivel II', tipo: 'valores' as const, orden: ['SI', 'NO', 'NO_APLICA'], vacio: 'Sin dato',
        getValues: (r: GuardiaRow) => (!cuentaEntr(r) ? NO_APLICA : r.persona?.nivelII === true ? { valor: 'SI', etiqueta: 'Sí' } : r.persona?.nivelII === false ? { valor: 'NO', etiqueta: 'No' } : null),
      },
      {
        key: 'entrenamiento', etiqueta: 'Reentrenamiento', tipo: 'valores' as const, orden: ['VIGENTE', 'POR_VENCER', 'VENCIDO', 'SIN_DATO', 'NO_APLICA'], etiquetasConocidas: { ...ENTRENAMIENTO_ETIQUETA, NO_APLICA: NO_APLICA.etiqueta },
        getValues: (r: GuardiaRow) => {
          if (!cuentaEntr(r)) return NO_APLICA;
          const e = estadoEntrenamiento(r.persona?.entrenamientoVence);
          return { valor: e, etiqueta: ENTRENAMIENTO_ETIQUETA[e] };
        },
      },
      {
        key: 'edad', etiqueta: 'Edad', tipo: 'valores' as const, orden: RANGOS_EDAD, vacio: 'Sin dato',
        getValues: (r: GuardiaRow) => { const e = edadDeFila(r); return e === null ? null : { valor: rangoEdad(e), etiqueta: rangoEdad(e) }; },
      },
      {
        key: 'antiguedad', etiqueta: 'Antigüedad', tipo: 'valores' as const, orden: RANGOS_ANTIGUEDAD, vacio: 'Sin dato',
        getValues: (r: GuardiaRow) => { const m = antiguedadDeFila(r); return m === null ? null : { valor: rangoAntiguedad(m), etiqueta: rangoAntiguedad(m) }; },
      },
      {
        key: 'sexo', etiqueta: 'Sexo', tipo: 'valores' as const, vacio: 'Sin dato',
        getValues: (r: GuardiaRow) => (r.persona?.sexo ? { valor: r.persona.sexo, etiqueta: r.persona.sexo } : null),
      },
      {
        key: 'estadoCivil', etiqueta: 'Estado civil', tipo: 'valores' as const, vacio: 'Sin dato',
        getValues: (r: GuardiaRow) => (r.persona?.estadoCivil ? { valor: r.persona.estadoCivil, etiqueta: r.persona.estadoCivil } : null),
      },
      { key: 'residencia', etiqueta: 'Lugar de residencia', tipo: 'texto' as const, getValue: (r: GuardiaRow) => r.persona?.lugarResidencia ?? '' },
      {
        key: 'carpeta', etiqueta: 'Carpeta en Drive', tipo: 'valores' as const, orden: ['CON', 'SIN', 'SIN_LEER'], etiquetasConocidas: { CON: 'Con carpeta', SIN: 'Sin carpeta', SIN_LEER: 'Sin leer' },
        getValues: (r: GuardiaRow) => (r.carpetaEstado === 'ENCONTRADA' ? { valor: 'CON', etiqueta: 'Con carpeta' }
          : r.carpetaEstado === 'SIN_CARPETA' ? { valor: 'SIN', etiqueta: 'Sin carpeta' }
          : { valor: 'SIN_LEER', etiqueta: 'Sin leer' }),
      },
    ]),
    {
      key: 'motivo', etiqueta: 'Motivo de salida', tipo: 'valores', vacio: 'Sin motivo',
      getValues: (r) => (r.motivoSalida ? { valor: r.motivoSalida, etiqueta: r.motivoSalida } : null),
    },
    {
      // Solo quien tiene carpeta leída: sin carpeta no se sabe qué le falta (se filtra en «Carpeta en Drive»).
      key: 'faltantes', etiqueta: 'Documentos que faltan', tipo: 'valores', vacio: 'Sin carpeta leída',
      getValues: (r) => {
        if (r.carpetaEstado !== 'ENCONTRADA') return null;
        const faltan = r.persona?.carpeta.faltantes ?? [];
        return faltan.length ? faltan.map((x) => ({ valor: x, etiqueta: x })) : { valor: 'NADA', etiqueta: 'No le falta ninguno' };
      },
    },
    {
      key: 'entidad', etiqueta: 'Entidad actual', tipo: 'valores', vacio: 'Sin asignación',
      getValues: (r) => (r.ubic ? { valor: r.ubic.clave, etiqueta: r.ubic.nombre } : null),
    },
    ...(modoOperaciones ? [] : camposExtra.map((d): ColumnaFiltro<GuardiaRow> => {
      const key = `campo:${d.key}`;
      if (d.type === 'BOOLEAN') return { key, etiqueta: d.label, tipo: 'valores', orden: ['SI', 'NO'], vacio: 'Sin dato', getValues: (r) => { const v = valorCampoExtra(r.cedula, d.key); return v === 'true' ? { valor: 'SI', etiqueta: 'Sí' } : v === 'false' ? { valor: 'NO', etiqueta: 'No' } : null; } };
      if (d.type === 'LIST') return { key, etiqueta: d.label, tipo: 'valores', orden: d.options ?? undefined, vacio: 'Sin dato', getValues: (r) => { const v = valorCampoExtra(r.cedula, d.key); return v ? { valor: v, etiqueta: v } : null; } };
      if (d.type === 'DATE') return { key, etiqueta: d.label, tipo: 'fecha', soloDia: true, getValue: (r) => valorCampoExtra(r.cedula, d.key).slice(0, 10) || null };
      return { key, etiqueta: d.label, tipo: 'texto', getValue: (r) => valorCampoExtra(r.cedula, d.key) };
    })),
    {
      key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: ['PUBLICA', 'PRIVADA'], vacio: 'Sin entidad',
      getValues: (r) => (r.ubic ? { valor: r.ubic.tipo, etiqueta: TIPO_LABEL[r.ubic.tipo] } : null),
    },
  ], { inicial: filtrosIniciales });

  const filtered = cf.filas.filter((r) =>
    r.name.toLowerCase().includes(search.toLowerCase()) || (!r.sinCedula && r.cedulaTexto.includes(search.trim())));
  const hayFiltros = !!search || cf.hayFiltros;
  // Una columna filtrada se ve siempre (si llegaron desde una cifra, el dato que se pidió está en la tabla y no solo en el chip).
  // No se guarda como preferencia: al quitar el filtro vuelven las columnas de cada quien.
  const conFiltro = Object.keys(cf.filtros).filter((k) => k !== 'situacion' && k !== 'apellidos');
  if (conFiltro.includes('tipo')) conFiltro.push('entidad');
  // Se ponen junto a la cédula para que se vean sin desplazar la tabla de lado.
  const extras = columnasElegibles.map((c) => c.key).filter((k) => conFiltro.includes(k) && !visibles.includes(k));
  const despues = Math.max(visibles.indexOf('nombres'), visibles.indexOf('cedula')) + 1;
  const columnasVista = [...visibles.slice(0, despues), ...extras, ...visibles.slice(despues)];
  const clavesTabla = ['apellidos', ...columnasVista, ...(hayAcciones ? ['acciones'] : [])];
  const tablaRef = useResizableColumns(claveTabla, clavesTabla);
  // Cuánto mide la caja de la tabla, para repartir los anchos.
  const [cajaTabla, setCajaTabla] = useState<HTMLDivElement | null>(null);
  const [anchoCaja, setAnchoCaja] = useState(0);
  useEffect(() => {
    if (!cajaTabla) return;
    const medir = () => setAnchoCaja(cajaTabla.clientWidth);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(cajaTabla);
    return () => observador.disconnect();
  }, [cajaTabla]);
  const anchos = anchosQueCaben(clavesTabla, anchoCaja);
  // La cifra «Reentrenamiento vencido o por vencer» es un atajo al filtro de esa columna.
  const filtroReent = cf.filtro('entrenamiento');
  const soloReentrenar = filtroReent?.tipo === 'valores' && filtroReent.incluir.length === 2 && filtroReent.incluir.includes('VENCIDO') && filtroReent.incluir.includes('POR_VENCER');
  const limpiarTodo = () => { setSearch(''); cf.limpiar(); };
  // «Con asignación», «pública», «privada» y «sin asignación»: el mismo filtro sobre la columna «Tipo» (solo en servicio).
  const filtroTipo = cf.filtro('tipo');
  const tipoEs = (valores: string[]) => filtroTipo?.tipo === 'valores' && filtroTipo.incluir.length === valores.length && valores.every((v) => filtroTipo.incluir.includes(v));
  // Una cifra de arriba cuenta a todos los guardias en servicio: al pulsarla se quitan los otros filtros, para que la lista cuadre.
  const verSolo = (filtros: FiltrosColumna) => {
    setSearch('');
    cf.limpiar();
    cf.fijarVarios({ ...filtros, situacion: filtroDeValores(['EN_SERVICIO']) });
  };
  const alternarTipo = (valores: string[]) => {
    if (tipoEs(valores)) cf.quitar('tipo');
    else verSolo({ tipo: filtroDeValores(valores) });
  };

  // Ordenar por cualquier columna, igual que el listado de tareas del Inicio.
  const { filas: filasOrdenadas, thProps, ordenDe } = useSortableTable(
    filtered,
    {
      apellidos: (r) => r.apellidos,
      nombres: (r) => r.nombres,
      cedula: (r) => r.cedulaTexto,
      cargo: (r) => r.cargo,
      salida: (r) => r.fechaSalida,
      motivo: (r) => r.motivoSalida,
      faltantes: (r) => (r.carpetaEstado === 'ENCONTRADA' ? r.persona?.carpeta.faltantes.length ?? 0 : null),
      entrenamiento: (r) => (cuentaEntr(r) ? r.persona?.entrenamientoVence : null),
      bachiller: (r) => (r.persona?.bachiller === true ? 1 : r.persona?.bachiller === false ? 0 : null),
      nivelI: (r) => (!cuentaEntr(r) ? null : r.persona?.nivelI === true ? 1 : r.persona?.nivelI === false ? 0 : null),
      nivelII: (r) => (!cuentaEntr(r) ? null : r.persona?.nivelII === true ? 1 : r.persona?.nivelII === false ? 0 : null),
      ...Object.fromEntries(camposExtra.map((d) => [`campo:${d.key}`, (r: GuardiaRow) => valorCampoExtra(r.cedula, d.key) || null])),
      edad: (r) => edadDeFila(r),
      antiguedad: (r) => antiguedadDeFila(r),
      sexo: (r) => r.persona?.sexo,
      estadoCivil: (r) => r.persona?.estadoCivil,
      residencia: (r) => r.persona?.lugarResidencia,
      carpeta: (r) => ({ ENCONTRADA: 0, SIN_CARPETA: 1, SIN_LEER: 2 }[r.carpetaEstado ?? 'SIN_LEER']),
      entidad: (r) => r.ubic?.nombre,
      tipo: (r) => (r.ubic ? TIPO_LABEL[r.ubic.tipo] : ''),
      ingreso: (r) => r.fechaIngreso,
      situacion: (r) => (r.fuera ? 1 : 0),
    },
    'apellidos',
  );

  // Columnas disponibles para el modal de exportación: las de la tabla +
  // datos de la ficha personal + campos personalizados configurados para
  // guardias — se arma dinámicamente para no repetir la lista a mano en dos
  // sitios cuando alguien agrega un campo nuevo.
  const exportColumns = useMemo(() => {
    // En Operaciones solo hay padrón: sin entidad ni ficha (son datos de RRHH que esa pantalla no carga).
    if (modoOperaciones) return [{ key: 'name', label: 'Guardia' }, { key: 'cedula', label: 'Cédula' }, { key: 'fechaIngreso', label: 'Fecha de ingreso' }, { key: 'estado', label: 'Estado' }];
    const base = [
      { key: 'name', label: 'Nombre' },
      { key: 'cedula', label: 'Cédula' },
      { key: 'cargo', label: 'Cargo' },
      { key: 'entidad', label: 'Entidad actual' },
      { key: 'contrato', label: 'Contrato' },
      { key: 'tipo', label: 'Tipo' },
      { key: 'estado', label: 'Estado' },
      { key: 'fechaIngreso', label: 'Fecha de ingreso' },
      { key: 'fechaSalida', label: 'Fecha de salida' },
      { key: 'motivoSalida', label: 'Motivo de salida' },
      { key: 'carpeta', label: 'Carpeta en Drive' },
      { key: 'faltantes', label: 'Documentos que faltan' },
      { key: 'sexo', label: 'Sexo' },
      { key: 'edad', label: 'Edad (años)' },
      { key: 'antiguedad', label: 'Antigüedad' },
      { key: 'estadoCivil', label: 'Estado civil' },
      { key: 'lugarResidencia', label: 'Lugar de residencia' },
      { key: 'bachiller', label: 'Bachiller' },
      { key: 'nivelI', label: 'Nivel I' },
      { key: 'nivelIFecha', label: 'Nivel I: fecha' },
      { key: 'nivelII', label: 'Nivel II' },
      { key: 'nivelIIFecha', label: 'Nivel II: fecha' },
      { key: 'ultimoEntrenamiento', label: 'Reentrenamiento: última fecha' },
      { key: 'entrenamientoVence', label: 'Reentrenamiento: vence' },
      { key: 'entrenamiento', label: 'Reentrenamiento: estado' },
      { key: 'telefono', label: 'Teléfono' },
      { key: 'email', label: 'Correo electrónico' },
      { key: 'direccion', label: 'Dirección' },
      { key: 'fechaNacimiento', label: 'Fecha de nacimiento' },
      { key: 'contactoEmergenciaNombre', label: 'Contacto de emergencia' },
      { key: 'contactoEmergenciaTelefono', label: 'Teléfono de emergencia' },
      { key: 'salarioAcordado', label: 'Salario acordado' },
    ];
    // «Horario» y «Puesto formal» ya no son datos de la ficha (el contrato los saca del turno y del cargo): tampoco salen en el Excel.
    // Los campos de la ficha que ya salen arriba como columna fija no se repiten (en la empresa existen con estas claves).
    const yaEnBase = ['fecha_ingreso', 'telefono', 'email', 'direccion', 'fecha_nacimiento', 'contacto_emergencia_nombre', 'contacto_emergencia_telefono', 'salario_acordado'];
    const custom = fieldDefs.filter((d) => !CAMPOS_FICHA_RETIRADOS.includes(d.key) && !yaEnBase.includes(d.key)).map((d) => ({ key: `custom_${d.key}`, label: d.label }));
    return [...base, ...custom];
  }, [fieldDefs, modoOperaciones]);

  const exportRows = useMemo(
    () =>
      filtered.map((r) => {
        const ficha = fichaPorCedula.get(r.cedula);
        const row: Record<string, string | number | null> = {
          name: r.name,
          cedula: r.cedulaTexto,
          cargo: r.cargo || '',
          fechaSalida: r.fechaSalida ? diaLegible(r.fechaSalida) : '',
          motivoSalida: r.motivoSalida || '',
          sexo: r.persona?.sexo || '',
          edad: edadDeFila(r),
          antiguedad: mesesLegibles(antiguedadDeFila(r)) === '—' ? '' : mesesLegibles(antiguedadDeFila(r)),
          estadoCivil: r.persona?.estadoCivil || '',
          lugarResidencia: r.persona?.lugarResidencia || '',
          bachiller: r.persona?.bachiller === true ? 'Sí' : r.persona?.bachiller === false ? 'No' : '',
          nivelI: !cuentaEntr(r) ? 'No aplica' : r.persona?.nivelI === true ? 'Sí' : r.persona?.nivelI === false ? 'No' : '',
          nivelIFecha: cuentaEntr(r) && r.persona?.nivelIFecha ? diaLegible(r.persona.nivelIFecha) : '',
          nivelII: !cuentaEntr(r) ? 'No aplica' : r.persona?.nivelII === true ? 'Sí' : r.persona?.nivelII === false ? 'No' : '',
          nivelIIFecha: cuentaEntr(r) && r.persona?.nivelIIFecha ? diaLegible(r.persona.nivelIIFecha) : '',
          ultimoEntrenamiento: cuentaEntr(r) && r.persona?.ultimoEntrenamiento ? diaLegible(r.persona.ultimoEntrenamiento) : '',
          entrenamientoVence: cuentaEntr(r) && r.persona?.entrenamientoVence ? diaLegible(r.persona.entrenamientoVence) : '',
          entrenamiento: cuentaEntr(r) ? ENTRENAMIENTO_ETIQUETA[estadoEntrenamiento(r.persona?.entrenamientoVence)] : 'No aplica',
          faltantes: r.carpetaEstado === 'ENCONTRADA' ? r.persona?.carpeta.faltantes.join(', ') || 'Ninguno' : '',
          carpeta: r.carpetaEstado === 'ENCONTRADA' ? 'Con carpeta' : r.carpetaEstado === 'SIN_CARPETA' ? 'Sin carpeta' : r.carpetaEstado ? 'Sin leer' : '',
          entidad: r.ubic?.nombre || '',
          contrato: r.ubic?.contrato || '',
          tipo: r.ubic ? TIPO_LABEL[r.ubic.tipo] : '',
          estado: r.fuera ? (modoOperaciones ? 'Inactivo' : 'Fuera') : 'Activo',
          fechaIngreso: r.fechaIngreso ? diaLegible(r.fechaIngreso) : '',
          telefono: valorCampoExtra(r.cedula, 'telefono') || ficha?.telefono || '',
          email: valorCampoExtra(r.cedula, 'email') || ficha?.email || '',
          direccion: ficha?.direccion || '',
          fechaNacimiento: ficha?.fechaNacimiento ? fechaDia(ficha.fechaNacimiento) : '',
          contactoEmergenciaNombre: ficha?.contactoEmergenciaNombre || '',
          contactoEmergenciaTelefono: ficha?.contactoEmergenciaTelefono || '',
          salarioAcordado: ficha?.salarioAcordado ?? '',
        };
        for (const d of fieldDefs) {
          row[`custom_${d.key}`] = ficha?.camposPersonalizados?.[d.key] || '';
        }
        return row;
      }),
    [filtered, fichaPorCedula, personaPorClave, fieldDefs, modoOperaciones],
  );

  // Botón «Sincronizar Drive»: muestra el avance de la lectura sin bloquear la pantalla.
  const leyendo = lectura.enCurso || lectura.iniciando;
  const progreso = lectura.estado?.actual?.estado === 'EN_CURSO' ? lectura.estado.actual : null;
  const textoBotonSync = syncing
    ? 'Sincronizando...'
    : leyendo
      ? `Leyendo Drive… ${progreso && progreso.carpetasTotal > 0 ? `${progreso.carpetasLeidas + progreso.carpetasSinCambios} de ${progreso.carpetasTotal}` : ''}`.trim()
      : 'Sincronizar Drive';
  const accionesSync: RowAction[] = [
    {
      label: 'Volver a leer todas las carpetas',
      icon: <RefreshCw size={14} />,
      disabled: leyendo || syncing,
      onClick: () => lectura.iniciar(true),
    },
    {
      label: 'Actualizar entidades y documentos de cumplimiento',
      icon: <FolderSync size={14} />,
      disabled: leyendo || syncing,
      onClick: handleSync,
    },
  ];

  // Acciones de una fila: el siguiente paso (poner cédula, ficha) va visible; lo demás, en este menú.
  const accionesDeFila = (r: GuardiaRow): RowAction[] => {
    const acciones: RowAction[] = [];
    if (!r.fuera && r.areaOrg === 'SEGURIDAD') {
      acciones.push({
        label: r.entidad ? 'Mover a otra entidad' : 'Asignar a una entidad',
        icon: <ArrowRightLeft size={14} />,
        disabled: !r.cedula,
        onClick: () => openMoverModal(r),
      });
    }
    if (!r.fuera && r.persona) acciones.push({ label: 'Registrar salida', icon: <LogOut size={14} />, danger: true, onClick: () => handleRegistrarSalida(r) });
    if (r.fuera && r.persona) acciones.push({ label: 'Reactivar', icon: <RotateCcw size={14} />, disabled: reactivando, onClick: () => { setSalidaError(''); setConfirmandoReactivar(r); } });
    if (r.fuera) acciones.push({ label: 'Quitar de la lista', icon: <X size={14} />, danger: true, disabled: quitando, onClick: () => { setQuitarError(''); setConfirmandoQuitar(r); } });
    return acciones;
  };

  // En el celular los botones de la cabecera se pliegan en un menú «Acciones»; solo «Nueva persona» queda a la vista.
  // Criterio de los encabezados de RRHH: una sola acción principal («Nueva persona»), lo de uso diario con texto (Sincronizar) y todo
  // lo demás en un solo menú «Más acciones», en bloques. Ningún botón suelto solo con icono.
  const accionesMas: RowAction[] = [
    { grupo: 'Personas', label: 'Importar desde Excel', icon: <FileSpreadsheet size={14} />, onClick: () => setImportando(true) },
    { grupo: 'Drive', label: 'Volver a leer todas las carpetas', icon: <RefreshCw size={14} />, disabled: leyendo || syncing, onClick: () => lectura.iniciar(true) },
    { label: accionesSync[1].label, icon: <FolderSync size={14} />, disabled: leyendo || syncing, onClick: handleSync },
    { grupo: 'Configuración', label: 'Campos de la ficha personal', icon: <Settings2 size={14} />, onClick: () => setShowFieldsConfig(true) },
    { label: 'Carpeta de Drive', icon: <Settings size={14} />, onClick: openConfigModal },
  ];
  const accionesCabeceraMovil: RowAction[] = [
    { grupo: 'Drive', label: textoBotonSync, icon: <RefreshCw size={14} />, disabled: leyendo || syncing, onClick: () => lectura.iniciar(false) },
    ...accionesMas,
  ];

  const tarjetaDe = (r: GuardiaRow) => {
    const e = estadoEntrenamiento(r.persona?.entrenamientoVence);
    const vence = r.persona?.entrenamientoVence;
    const abrirFicha = () => (r.persona ? setModalPersona({ persona: r.persona }) : setFichaGuardia({ name: r.name, cedula: r.cedula }));
    return (
      <article key={r.cedula || r.name} className="lista-tarjeta" style={{ opacity: r.fuera ? 0.7 : 1 }}>
        <div className="lista-tarjeta-cab">
          <div className="lista-tarjeta-titulo">
            <div className="lista-tarjeta-nombre">
              <NombreFichaEnlace disabled={!r.persona && !r.cedula} onClick={abrirFicha} title={`Abrir la ficha de ${r.name}`}>{r.name}</NombreFichaEnlace>
            </div>
            <div className="lista-tarjeta-sub">
              {esSinCedula(r) ? 'Sin cédula' : <span style={{ fontFamily: 'monospace', fontWeight: 600 }}>{r.cedulaTexto}</span>}
              {r.cargo && <> · {r.cargo}</>}
            </div>
          </div>
          <span className="status-badge" style={r.fuera ? { background: '#edf2f7', color: '#718096' } : { background: '#c6f6d5', color: '#276749' }}>
            {r.fuera ? (modoOperaciones ? 'Inactivo' : 'Fuera') : (modoOperaciones ? 'Activo' : 'En servicio')}
          </span>
        </div>
        <dl className="lista-tarjeta-datos">
          {!modoOperaciones && cuentaEntr(r) && (
            <div className="lista-tarjeta-par">
              <dt>Reentrenamiento</dt>
              <dd>
                {vence ? (
                  <>
                    <span className="status-badge" style={{ background: ENTRENAMIENTO_COLOR[e].bg, color: ENTRENAMIENTO_COLOR[e].fg, letterSpacing: 0, padding: '3px 8px', marginRight: '8px' }}>{ENTRENAMIENTO_ETIQUETA[e]}</span>
                    {diaLegible(vence)}
                  </>
                ) : <span style={{ color: '#a0aec0' }}>Sin fecha</span>}
              </dd>
            </div>
          )}
          <div className="lista-tarjeta-par"><dt>Fecha de ingreso</dt><dd>{r.fechaIngreso ? diaLegible(r.fechaIngreso) : <span style={{ color: '#a0aec0' }}>—</span>}</dd></div>
          {!modoOperaciones && <div className="lista-tarjeta-par"><dt>Entidad</dt><dd>{r.ubic ? r.ubic.nombre : <span style={{ color: '#a0aec0' }}>Sin asignación</span>}</dd></div>}
        </dl>
        {hayAcciones && (
          <div className="lista-tarjeta-acciones">
            {modoOperaciones && puedePonerCedula && (
              <button type="button" onClick={() => setEditandoIngreso(r)} title="Editar la fecha de ingreso" aria-label={`Editar la fecha de ingreso de ${r.name}`} className="btn-secondary" style={{ padding: '6px 10px', display: 'flex', alignItems: 'center', gap: 6 }}>
                <CalendarDays size={15} /> Ingreso
              </button>
            )}
            {canEdit && (
              <button type="button" onClick={abrirFicha} disabled={!r.persona && !r.cedula} aria-label={`Ficha de ${r.name}`} className="btn-secondary" style={{ padding: '6px 12px', display: 'flex', alignItems: 'center', gap: 6 }}>
                <IdCard size={15} /> Ver ficha
              </button>
            )}
            {canEdit && <RowActionsMenu label={`Más acciones de ${r.name}`} actions={accionesDeFila(r)} />}
          </div>
        )}
      </article>
    );
  };

  return (
    <div className={`page-container${modoOperaciones ? '' : ' guardias-compacto'}`}>
      {modoOperaciones && (
        <OperacionesPageHeader
          eyebrow={location.pathname.startsWith('/custodias') ? 'Custodias' : 'Operaciones'}
          title="Guardias"
          description="Lista de los guardias de seguridad. Sus fichas las mantiene RRHH; aquí puedes corregir la fecha de ingreso y poner la cédula a quien aparece «Sin cédula»."
        />
      )}
      {!modoOperaciones && <RrhhPageHeader
        title="Guardias"
        description="Personal de seguridad en servicio. El personal administrativo está en su propio submódulo."
        actions={
          canEdit ? (esCelular ? (
            <>
              <RowActionsMenu label="Acciones del listado" boton={{ texto: 'Acciones' }} actions={accionesCabeceraMovil} />
              <button type="button" className="auth-btn" onClick={() => setModalPersona({ persona: null })}>
                <UserPlus size={16} style={{ marginRight: 6, verticalAlign: 'text-bottom' }} /> Nueva persona
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => lectura.iniciar(false)}
                disabled={leyendo || syncing}
                title={leyendo && lectura.estado?.actual ? `Leyendo Drive… ${progresoLectura(lectura.estado.actual)}` : 'Lee Drive (solo lectura) para saber quién tiene carpeta y qué documentos hay'}
              >
                <RefreshCw size={16} className={leyendo || syncing ? 'spin' : undefined} /> {textoBotonSync}
              </button>
              <RowActionsMenu label="Más acciones" boton={{ texto: 'Más acciones', title: 'Importar desde Excel, lectura completa de Drive y configuración' }} actions={accionesMas} />
              <button type="button" className="auth-btn" onClick={() => setModalPersona({ persona: null })}>
                <UserPlus size={16} style={{ marginRight: 6, verticalAlign: 'text-bottom' }} /> Nueva persona
              </button>
            </>
          )) : undefined
        }
      />}
      {!modoOperaciones && (
        <LecturaDriveAviso
          estado={lectura.estado}
          compacto
          puedeLeer={canEdit}
          leyendo={leyendo}
          onVerDetalle={() => setVerDetalleLectura(true)}
          onReintentar={() => lectura.iniciar(false)}
        />
      )}
      {lectura.errorInicio && (
        <div style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{lectura.errorInicio}</div>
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
          <strong>Actualización terminada.</strong> {syncResult.guardiasActualizados} guardia(s) · {syncResult.documentos} documento(s) · {syncResult.fichasPersonales} ficha(s) personal(es)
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

      {!modoOperaciones && (
        <FranjaKpisGuardias cifras={[
          { valor: kpis.activos, etiqueta: 'Con asignación', color: '#276749', titulo: 'Guardias activos con una entidad asignada. Pulsa para filtrar la tabla.', activa: tipoEs(['PUBLICA', 'PRIVADA']), onClick: () => alternarTipo(['PUBLICA', 'PRIVADA']) },
          { valor: kpis.publicas, etiqueta: 'En entidad pública', color: '#1d4ed8', titulo: 'Pulsa para filtrar la tabla.', activa: tipoEs(['PUBLICA']), onClick: () => alternarTipo(['PUBLICA']) },
          { valor: kpis.privadas, etiqueta: 'En entidad privada', color: '#6b46c1', titulo: 'Pulsa para filtrar la tabla.', activa: tipoEs(['PRIVADA']), onClick: () => alternarTipo(['PRIVADA']) },
          { valor: kpis.sinAsignar, etiqueta: 'Sin asignación', color: '#c53030', titulo: 'Guardias activos sin una entidad asignada. Pulsa para filtrar la tabla.', activa: tipoEs([VACIO]), onClick: () => alternarTipo([VACIO]) },
          {
            valor: kpis.reentrenar, etiqueta: 'Por reentrenar', color: '#975a16',
            titulo: 'Guardias en servicio con el reentrenamiento vencido o que vence en 60 días o menos. Pulsa para filtrar la tabla.',
            activa: soloReentrenar,
            onClick: () => { if (soloReentrenar) cf.quitar('entrenamiento'); else verSolo({ entrenamiento: filtroDeValores(['VENCIDO', 'POR_VENCER']) }); },
          },
        ]} />
      )}

      {!modoOperaciones && <AvisoDatosPendientes area="RRHH" />}

      <div className="admin-section">
        {/* Filtros a la izquierda, acciones SIEMPRE a la derecha. "Limpiar"
            no aparece y desaparece (eso empujaba "Exportar" a la línea de
            abajo al escribir en un filtro): está fijo y solo se deshabilita.
            Ver la sección LAYOUT ESTABLE en styles.css. */}
        <div className="filter-bar filter-bar--lista" style={{ marginBottom: '16px', alignItems: 'center' }}>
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
            <FiltrarOrdenarMovil cf={cf} ordenDe={(k) => ordenDe(k, ORDEN_CALCULADAS[k])} resultados={filasOrdenadas.length} />
            <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
            <ExportTableButton
              etiqueta="Exportar"
              titulo="Listado de guardias"
              columns={exportColumns}
              defaultKeys={COLUMNAS_EXPORTAR_MARCADAS}
              rows={exportRows}
              getValue={(fila, key) => fila[key]}
            />
          </div>
        </div>

        <ChipsFiltros cf={cf} />

        {loading ? (
          <div className="loading-state">Cargando personal...</div>
        ) : rows.length === 0 ? (
          <div className="empty-state">Aún no hay personas en el listado.</div>
        ) : esCelular ? (
          // Celular: una tarjeta por persona (nombre, cédula, situación, vencimiento y acciones), sin columnas diminutas.
          <div className="lista-tarjetas">
            {filasOrdenadas.length === 0 && (
              <div className="empty-state">
                No se encontró personal con estos filtros.{' '}
                {hayFiltros && <button type="button" className="enlace-tabla" onClick={limpiarTodo}>Limpiar filtros</button>}
              </div>
            )}
            {filasOrdenadas.map(tarjetaDe)}
          </div>
        ) : (
          <div className="tasks-table-wrapper" ref={setCajaTabla}>
            {/* Con muchas columnas activadas la tabla no se aplasta: pasa de un ancho mínimo y scrollea dentro de su caja. */}
            <table className={`tasks-table resizable-table${anchos.apretada ? ' tabla-apretada' : ''}`} ref={tablaRef} data-fijas={columnPrefs.fijas} style={{ minWidth: `${anchos.total}px` }}>
              <thead>
                <tr>
                  <th {...thProps('apellidos')} style={{ width: `${anchos.de.apellidos}px` }}>Apellidos <ColumnFilter cf={cf} col="apellidos" orden={ordenDe('apellidos')} /></th>
                  {columnasVista.map((k) => (
                    <th key={k} {...thProps(k)} style={{ width: `${anchos.de[k]}px` }}>{columnasElegibles.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={ordenDe(k, ORDEN_CALCULADAS[k])} /></th>
                  ))}
                  {hayAcciones && <th className="col-acc-fija" style={{ textAlign: 'right', width: `${anchos.de.acciones}px` }}>Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {filasOrdenadas.length === 0 && (
                  <FilaSinResultados columnas={columnasVista.length + 1 + Number(hayAcciones)} mensaje="No se encontró personal con estos filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                )}
                {filasOrdenadas.map((r) => (
                  <tr key={r.cedula || r.name} style={{ opacity: r.fuera ? 0.6 : 1 }}>
                    <td>
                      <div style={{ fontWeight: 700, color: 'var(--azul-oscuro)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {/* Un clic en el nombre abre la ficha (el botón de la derecha se queda). */}
                        <NombreFichaEnlace
                          disabled={!r.persona && !r.cedula}
                          onClick={() => (r.persona ? setModalPersona({ persona: r.persona }) : setFichaGuardia({ name: r.name, cedula: r.cedula }))}
                          title={r.nombreSeparadoExacto ? `Abrir la ficha de ${r.name}` : `${r.name} — la separación en apellidos y nombres es aproximada: esta persona no tiene guardado el formulario de postulación, así que se asumieron dos apellidos. Clic para abrir su ficha.`}
                        >
                          {r.apellidos || '—'}
                        </NombreFichaEnlace>
                        {r.fuera && !columnasVista.includes('situacion') && (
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
                    {columnasVista.map((k) => {
                      if (k === 'nombres') return (
                        <td key={k}>
                          <span className="truncate" title={r.nombreSeparadoExacto ? r.nombres : r.name}>
                            {r.nombres || '—'}
                          </span>
                        </td>
                      );
                      if (k === 'cedula') return (
                        esSinCedula(r)
                          ? <td key={k} title="Esta persona aún no tiene cédula. Se escribe en Datos personales de su ficha."><span style={{ color: '#a0aec0' }}>Sin cédula</span></td>
                          : <td key={k} style={{ fontFamily: 'monospace', fontWeight: 600 }}>{r.cedulaTexto}</td>
                      );
                      if (k === 'cargo') return (
                        <td key={k}><span className="truncate" title={r.cargo ?? undefined}>{r.cargo || <span style={{ color: '#a0aec0' }}>Sin cargo</span>}</span></td>
                      );
                      if (k === 'salida') return (
                        <td key={k}>
                          {r.fechaSalida || r.fuera ? (
                            <span className="truncate" title={r.motivoSalida ?? undefined}>
                              {r.fechaSalida ? diaLegible(r.fechaSalida) : 'Sin fecha'}{r.motivoSalida && ` (${r.motivoSalida})`}
                            </span>
                          ) : <span style={{ color: '#a0aec0' }}>—</span>}
                        </td>
                      );
                      if (k === 'motivo') return (
                        <td key={k}>{r.motivoSalida ? <span className="truncate" title={r.motivoSalida}>{r.motivoSalida}</span> : <span style={{ color: '#a0aec0' }}>—</span>}</td>
                      );
                      if (k === 'faltantes') {
                        const faltan = r.persona?.carpeta.faltantes ?? [];
                        return (
                          <td key={k}>
                            {r.carpetaEstado !== 'ENCONTRADA' ? <span style={{ color: '#a0aec0' }}>Sin carpeta leída</span>
                              : faltan.length ? <span className="truncate" title={faltan.join(', ')} style={{ color: '#b45309', fontWeight: 600 }}>{faltan.join(', ')}</span>
                                : <span style={{ color: '#276749' }}>Ninguno</span>}
                          </td>
                        );
                      }
                      if ((k === 'entrenamiento' || k === 'nivelI' || k === 'nivelII') && !cuentaEntr(r)) {
                        return <td key={k} title="Su cargo no cuenta para entrenamiento"><span style={{ color: '#a0aec0' }}>No aplica</span></td>;
                      }
                      if (k === 'entrenamiento') {
                        const e = estadoEntrenamiento(r.persona?.entrenamientoVence);
                        const vence = r.persona?.entrenamientoVence;
                        return (
                          <td key={k} title={vence ? `Último reentrenamiento: ${r.persona?.ultimoEntrenamiento ? diaLegible(r.persona.ultimoEntrenamiento) : 'sin fecha'}. Vence el ${diaLegible(vence)}.` : 'Sin fecha de reentrenamiento'}>
                            <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', gap: '2px', whiteSpace: 'nowrap' }}>
                              <span className="status-badge" style={{ background: ENTRENAMIENTO_COLOR[e].bg, color: ENTRENAMIENTO_COLOR[e].fg, letterSpacing: 0, padding: '3px 8px', whiteSpace: 'nowrap' }}>{ENTRENAMIENTO_ETIQUETA[e]}</span>
                              {vence && <span style={{ fontSize: '0.72rem', color: '#64748b' }}>{diaLegible(vence)}</span>}
                            </span>
                          </td>
                        );
                      }
                      if (k === 'bachiller' || k === 'nivelI' || k === 'nivelII') {
                        const v = k === 'bachiller' ? r.persona?.bachiller : k === 'nivelI' ? r.persona?.nivelI : r.persona?.nivelII;
                        const f = k === 'nivelI' ? r.persona?.nivelIFecha : k === 'nivelII' ? r.persona?.nivelIIFecha : null;
                        if (v === null || v === undefined) return <td key={k}><span style={{ color: '#a0aec0' }}>—</span></td>;
                        return (
                          <td key={k} title={f ? `Hecho el ${diaLegible(f)}` : undefined}>
                            <span style={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', gap: '2px', whiteSpace: 'nowrap' }}>
                              <span className="status-badge" style={v ? { background: '#c6f6d5', color: '#276749', letterSpacing: 0, padding: '3px 10px' } : { background: '#edf2f7', color: '#718096', letterSpacing: 0, padding: '3px 10px' }}>{v ? 'Sí' : 'No'}</span>
                              {f && <span style={{ fontSize: '0.72rem', color: '#64748b' }}>{diaLegible(f)}</span>}
                            </span>
                          </td>
                        );
                      }
                      if (k.startsWith('campo:')) {
                        const def = camposExtra.find((d) => `campo:${d.key}` === k);
                        if (def?.category === 'ENTRENAMIENTO' && !cuentaEntr(r)) return <td key={k} title="Su cargo no cuenta para entrenamiento"><span style={{ color: '#a0aec0' }}>No aplica</span></td>;
                        const crudo = valorCampoExtra(r.cedula, k.slice(6));
                        const texto = !crudo ? '' : def?.type === 'BOOLEAN' ? (crudo === 'true' ? 'Sí' : crudo === 'false' ? 'No' : '') : def?.type === 'DATE' && /^\d{4}-\d{2}-\d{2}/.test(crudo) ? diaLegible(crudo.slice(0, 10)) : crudo;
                        return <td key={k}>{texto ? <span className="truncate" title={texto}>{texto}</span> : <span style={{ color: '#a0aec0' }}>—</span>}</td>;
                      }
                      if (k === 'edad') {
                        const e = edadDeFila(r);
                        return <td key={k} title={r.persona?.fechaNacimiento ? `Nació el ${diaLegible(r.persona.fechaNacimiento)}` : 'Sin fecha de nacimiento en la ficha'}>{e === null ? <span style={{ color: '#a0aec0' }}>—</span> : `${e} años`}</td>;
                      }
                      if (k === 'antiguedad') {
                        const m = antiguedadDeFila(r);
                        return <td key={k} title={r.fechaIngreso ? `Desde el ingreso del ${diaLegible(r.fechaIngreso)}${r.fuera ? ' hasta su salida' : ''}` : 'Sin fecha de ingreso'}>{m === null ? <span style={{ color: '#a0aec0' }}>—</span> : <span className="truncate">{mesesLegibles(m)}</span>}</td>;
                      }
                      if (k === 'sexo' || k === 'estadoCivil' || k === 'residencia') {
                        const v = k === 'sexo' ? r.persona?.sexo : k === 'estadoCivil' ? r.persona?.estadoCivil : r.persona?.lugarResidencia;
                        return <td key={k}>{v ? <span className="truncate" title={v}>{v}</span> : <span style={{ color: '#a0aec0' }}>—</span>}</td>;
                      }
                      if (k === 'carpeta') return (
                        <td key={k}>{r.persona ? <CarpetaDriveCelda persona={r.persona} onVerDocumentos={setDocsDe} /> : '—'}</td>
                      );
                      if (k === 'ingreso') return (
                        <td key={k}>{r.fechaIngreso ? diaLegible(r.fechaIngreso) : <span style={{ color: '#a0aec0' }}>—</span>}</td>
                      );
                      if (k === 'situacion') return (
                        <td key={k}>
                          <span className="status-badge" style={r.fuera ? { background: '#edf2f7', color: '#718096' } : { background: '#c6f6d5', color: '#276749' }}>
                            {r.fuera ? (modoOperaciones ? 'Inactivo' : 'Fuera') : (modoOperaciones ? 'Activo' : 'En servicio')}
                          </span>
                        </td>
                      );
                      if (k === 'entidad') return (
                        <td key={k}><span className="truncate" title={r.ubic ? (r.ubic.origen === 'PUESTO' ? `${r.ubic.nombre} · contrato ${r.ubic.contrato} (puesto en Operaciones)` : `${r.ubic.nombre} (asignación de RRHH)`) : undefined}>{r.ubic ? r.ubic.nombre : <span style={{ color: '#a0aec0' }}>{r.areaOrg === 'ADMINISTRATIVO' ? '—' : 'Sin asignación'}</span>}</span></td>
                      );
                      return (
                        <td key={k}>
                          {r.ubic ? (
                            <span className="status-badge" style={{ background: TIPO_COLOR[r.ubic.tipo].bg, color: TIPO_COLOR[r.ubic.tipo].fg }}>
                              {TIPO_LABEL[r.ubic.tipo]}
                            </span>
                          ) : '—'}
                        </td>
                      );
                    })}
                    {hayAcciones && <td className="col-acc-fija" style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: '6px', justifyContent: 'flex-end' }}>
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
                            onClick={() => (r.persona ? setModalPersona({ persona: r.persona }) : setFichaGuardia({ name: r.name, cedula: r.cedula }))}
                            disabled={!r.persona && !r.cedula}
                            title="Ficha de la persona: datos personales y laborales"
                            aria-label={`Ficha de ${r.name}`}
                            className="btn-secondary"
                            style={{ padding: '6px 8px', display: 'flex', alignItems: 'center' }}
                          >
                            <IdCard size={15} />
                          </button>
                        )}
                        {canEdit && <RowActionsMenu label={`Más acciones de ${r.name}`} actions={accionesDeFila(r)} />}
                      </div>
                    </td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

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
      {!modoOperaciones && fichaGuardia && (
        <PersonaFichaModal clave={fichaGuardia.cedula} onClose={cerrarFicha} onGuardado={() => { cerrarFicha(); load(); }} onPuestosCambiados={() => load()} />
      )}
      {!modoOperaciones && <MovimientoDetalleModal movimientoId={movimientoDetalleId} onClose={() => setMovimientoDetalleId(null)} />}
      {modalPersona && (
        <PersonaFichaModal
          persona={modalPersona.persona}
          onPuestosCambiados={() => load()}
          onClose={() => setModalPersona(null)}
          onGuardado={({ nombre, edicion }) => {
            setModalPersona(null);
            if (edicion) {
              showToast(`Los datos de ${nombre} quedaron guardados.`, 'success');
            } else {
              showToast(`${nombre} quedó en el listado.`, 'success');
            }
            load();
          }}
        />
      )}
      {salidaDe?.persona && (
        <SalidaPersonaModal
          persona={{ id: salidaDe.persona.id, nombre: salidaDe.name, fechaIngreso: salidaDe.fechaIngreso ?? null }}
          onClose={() => setSalidaDe(null)}
          onRegistrada={({ movimientoId }) => {
            showToast(`Salida de ${salidaDe.name} registrada.`, 'success');
            setSalidaDe(null);
            setMovimientoDetalleId(movimientoId);
            load();
          }}
        />
      )}
      {docsDe && <DocumentosCarpetaModal persona={docsDe} onClose={() => setDocsDe(null)} />}
      {verDetalleLectura && (() => {
        const ultima = lectura.estado?.actual?.estado === 'LISTA' ? lectura.estado.actual : lectura.estado?.ultimaLista;
        return ultima ? <LecturaDriveDetalleModal lectura={ultima} onClose={() => setVerDetalleLectura(false)} /> : null;
      })()}
      {importando && <ImportarGuardiasModal onClose={() => setImportando(false)} onTerminado={load} />}
      {showFieldsConfig && (
        <PersonalFieldsConfigModal scope="GUARDIA" onClose={() => setShowFieldsConfig(false)} onChanged={load} />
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
                  Abre la carpeta raíz en Drive y copia el enlace completo desde la barra de direcciones o con "Compartir → Copiar enlace".
                </p>
                <p style={{ margin: '8px 0 0', fontSize: '0.8rem', color: '#2b6cb0', fontWeight: 600 }}>
                  La lectura solo lee nombres de carpetas y de archivos (nunca abre ni descarga su contenido y no puede escribir). Basta compartirla como Lector con la cuenta de Drive de Gemeseg (Sistemas te indica cuál es). Mover o archivar carpetas desde la app sí requiere Editor.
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

      {confirmandoReactivar && (
        <ConfirmDialog
          title="Reactivar persona"
          message={`¿Reingresar a ${confirmandoReactivar.name}? Volverá a figurar en servicio y se abrirá un nuevo periodo desde hoy. Su salida anterior se conserva en «Periodos en la empresa» de su ficha.`}
          confirmLabel="Sí, reingresar"
          onConfirm={confirmarReactivar}
          onCancel={() => setConfirmandoReactivar(null)}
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
