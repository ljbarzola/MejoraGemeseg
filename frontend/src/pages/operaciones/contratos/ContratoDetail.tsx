import { RegistroFechasContext, useFechasInvalidas } from '../../../components/common/fechasInvalidas';
import { useState, useEffect, useRef, type ReactNode } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import ContratoFormModal from './ContratoFormModal';
import ContratoEconomiaModal from './ContratoEconomiaModal';
import EliminarContratoModal from './EliminarContratoModal';
import EliminarPuestoModal from './EliminarPuestoModal';
import '../../../components/operaciones/puestos-tarjetas.css';
import AyudaTermino from '../../../components/common/AyudaTermino';
import AvisoExito from '../inventario/AvisoExito';
import CambiarEstadoContratoModal from './CambiarEstadoContratoModal';
import { fechaCorta } from '../../../utils/bitacoras';
import { estadoDeContrato } from '../../../utils/estadoContrato';
import { ArrowLeft, CalendarPlus, ClipboardList, Package, Pencil, Plus, Trash2, Upload, Download, RefreshCw, FileSignature, CheckCircle2, RotateCcw, UserPlus } from 'lucide-react';
import {
  getContrato,
  getPuestosByContrato,
  addAdendaContrato,
  removeAdendaContrato,
  addAdjuntoContrato,
  removeAdjuntoContrato,
  fetchAdjuntoContrato,
  renovarContrato,
  getHorariosByContrato,
  getInformesByContrato,
  getCobrosDeOrden,
} from '../../../services/contratacion-publica.service';
import type {
  CPContrato,
  CPPuestoServicio,
  CPHorarioMensual,
  CPInformeMensual,
} from '../../../types/contratacion-publica';
import { ESTADO_HORARIO_LABEL } from '../../../types/contratacion-publica';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import RowActionsMenu from '../../../components/common/RowActionsMenu';
import OperacionesPageHeader from '../../../components/operaciones/OperacionesPageHeader';
import DateInput from '../../../components/common/DateInput';
import PuestoFormModal from '../puestos/PuestoFormModal';
import DotacionContratoModal from '../../../components/operaciones/DotacionContrato';
import DotacionPuestoModal from '../puestos/DotacionPuestoModal';
import { useModuloContratos } from '../../../hooks/useModuloContratos';
import { usePerm } from '../../../contexts/PermissionsContext';
import EnlaceEntidad from '../../../components/contratacion-publica/EnlaceEntidad';
import { textoTurnos } from '../puestos/turnosPuesto';
import { getInventarioPorContrato } from '../../../services/inventario.service';
import type { InventarioDePuesto } from '../../../types/inventario';
import ArmasYEquipoContrato from '../inventario/ArmasYEquipoContrato';
import CobrosOrdenTab from '../../../components/contratacion-publica/cobros/CobrosOrdenTab';

const TABS = ['PUESTOS', 'COBROS', 'INVENTARIO', 'ADENDAS', 'ADJUNTOS', 'HORARIOS', 'INFORMES'] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = {
  PUESTOS: 'Puestos',
  COBROS: 'Cobros',
  INVENTARIO: 'Armas y equipo',
  ADENDAS: 'Adendas',
  ADJUNTOS: 'Adjuntos',
  HORARIOS: 'Horarios',
  INFORMES: 'Informes',
};

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

const ESTADO_HORARIO_COLOR: Record<string, { bg: string; fg: string }> = {
  BORRADOR: { bg: '#fefcbf', fg: '#975a16' },
  ENVIADO: { bg: '#bee3f8', fg: '#2b6cb0' },
  APROBADO: { bg: '#c6f6d5', fg: '#276749' },
  RECHAZADO: { bg: '#fed7d7', fg: '#c53030' },
};

const formatFecha = (date: string) => fechaCorta(date);

/**
 * Qué decirle a la persona cuando el contrato no abre. Antes cualquier fallo (permiso, red, un id raro) se veía como
 * «Contrato no encontrado», aunque el contrato existiera: se confundía un permiso que falta con un contrato que no está.
 */
function mensajeDeCarga(err: any): string {
  const estado = err?.response?.status;
  if (estado === 403) return 'No tienes permiso para ver este contrato. Pídele acceso a este módulo a un administrador de tu empresa.';
  if (estado === 404) return 'Este contrato no existe o ya no está disponible. Vuelve a la lista de contratos.';
  if (estado === 400) return 'La dirección de este contrato no es válida. Vuelve a la lista de contratos y ábrelo desde ahí.';
  if (!err?.response) return 'No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.';
  return 'No se pudo cargar el contrato. Inténtalo de nuevo en un momento.';
}

/** Reintentar solo ayuda cuando fue la red o el servidor; con un permiso que falta o un contrato que no existe, no. */
const sePuedeReintentar = (err: any) => {
  const estado = err?.response?.status;
  return !estado || estado >= 500;
};

// Ancho inicial de cada columna de la tabla de puestos (el título completo debe verse; cada persona puede cambiarlo arrastrando el borde).
// Un puesto de 24 h se cubre con Día y Noche: pide al menos 2 guardias a la vez (igual que el horario y «Hoy»).
const guardiasPorDia = (p: { tipoTurno?: string; guardiasSimultaneosRequeridos: number }) => (p.tipoTurno === '24H' ? Math.max(p.guardiasSimultaneosRequeridos, 2) : p.guardiasSimultaneosRequeridos);

const ANCHO_COL_PUESTO: Record<string, number> = { puesto: 170, jornada: 130, turnos: 185, guardiasDia: 136, plantilla: 140, asignados: 146, ultimaVisita: 130, armas: 150 };

const TITULOS_COL_PUESTO: Record<string, string> = {
  guardiasDia: 'Guardias que deben estar trabajando cada día (la suma de los guardias de cada turno)',
  asignados: 'Guardias que hoy están asignados a este puesto',
  ultimaVisita: 'Día de la última visita de supervisión a este puesto',
};

export default function ContratoDetail() {
  const fechasMalas = useFechasInvalidas();
  const navigate = useNavigate();
  const { id } = useParams();
  const contratoId = Number(id);
  // En Contratación Pública no se ven los horarios (son de Operaciones): ni la pestaña ni su consulta.
  const { enCP, base, modulo, puedeEditar } = useModuloContratos();
  // Tabla de puestos: cada persona elige qué columnas ve y en qué orden con «Columnas». «Puesto» va siempre primera.
  const columnasPuestos = [
    { key: 'jornada', label: 'Jornada' },
    { key: 'turnos', label: 'Turnos' },
    { key: 'guardiasDia', label: 'Guardias por día' },
    { key: 'plantilla', label: 'Plantilla' },
    { key: 'asignados', label: 'Asignados' },
    ...(!enCP ? [{ key: 'ultimaVisita', label: 'Última visita' }, { key: 'armas', label: 'Armas y equipo' }] : []),
  ];
  const prefsPuestos = useColumnPreferences(enCP ? 'cp-contrato-puestos-v2' : 'op-contrato-puestos-v2', ['turnos', 'guardiasDia', 'plantilla', 'asignados', 'armas']);
  const colsPuestosVisibles = prefsPuestos.visible
    .map((k) => columnasPuestos.find((c) => c.key === k))
    .filter((c): c is { key: string; label: string } => !!c);
  const tablaPuestosRef = useResizableColumns(enCP ? 'cp-contrato-puestos-v2' : 'op-contrato-puestos-v2', ['puesto', ...colsPuestosVisibles.map((c) => c.key), 'acciones']);
  // Informes: son de Contratación Pública aunque se abran desde el contrato en Operaciones.
  const { canView, canWrite } = usePerm();
  const puedeCrearInforme = canWrite('CONTRATACION_PUBLICA');
  const puedeVerInforme = canView('CONTRATACION_PUBLICA');
  // «Cobros» es de Contratación Pública (factura, CUR y pago de cada mes): solo la ve quien tiene esa sección.
  const tabs = TABS.filter((t) => !(enCP && (t === 'HORARIOS' || t === 'INVENTARIO')) && !(t === 'COBROS' && !puedeVerInforme));

  const [contrato, setContrato] = useState<CPContrato | null>(null);
  const [puestos, setPuestos] = useState<CPPuestoServicio[]>([]);
  // Filtro y orden en la cabecera de cada columna de la tabla de puestos (como las demás tablas de la app).
  // Armas y equipo de cada puesto (solo en Operaciones; si no se puede leer, se avisa en su pestaña).
  const [inventarioPuestos, setInventarioPuestos] = useState<InventarioDePuesto[]>([]);
  const [cargandoInventario, setCargandoInventario] = useState(false);
  const [sinInventario, setSinInventario] = useState(false);
  const cfPuestos = useColumnFilters<CPPuestoServicio>(puestos, [
    { key: 'puesto', etiqueta: 'Puesto', tipo: 'texto', getValue: (p) => p.nombre },
    { key: 'jornada', etiqueta: 'Jornada', tipo: 'valores', getValues: (p) => (p.tipoTurno ? { valor: p.tipoTurno, etiqueta: p.tipoTurno } : null) },
    { key: 'turnos', etiqueta: 'Turnos', tipo: 'texto', getValue: (p) => textoTurnos(p.turnos) },
    { key: 'guardiasDia', etiqueta: 'Guardias por día', tipo: 'numero', getValue: (p) => guardiasPorDia(p) },
    { key: 'plantilla', etiqueta: 'Plantilla', tipo: 'numero', getValue: (p) => p.cantidadGuardias },
    { key: 'asignados', etiqueta: 'Asignados', tipo: 'numero', getValue: (p) => p.guardias?.length ?? 0 },
    { key: 'ultimaVisita', etiqueta: 'Última visita', tipo: 'fecha', soloDia: true, getValue: (p) => (p.ultimaVisita ? String(p.ultimaVisita).slice(0, 10) : null) },
    // Cuántas armas tiene el puesto (el texto de la celda también cuenta chalecos y otro equipo).
    { key: 'armas', etiqueta: 'Armas y equipo', tipo: 'numero', getValue: (p) => inventarioPuestos.find((x) => x.puestoId === p.id)?.totalArmas ?? 0 },
  ]);
  // Meses de cobro de la orden, solo para el número de la pestaña «Cobros» (si no se pueden leer, la pestaña va sin número).
  const [mesesCobro, setMesesCobro] = useState<number | null>(null);
  useEffect(() => {
    if (!puedeVerInforme) return;
    let vivo = true;
    getCobrosDeOrden(contratoId)
      .then((d) => { if (vivo) setMesesCobro(d.meses?.length ?? 0); })
      .catch((err) => { console.error(err); if (vivo) setMesesCobro(null); });
    return () => { vivo = false; };
  }, [contratoId, puedeVerInforme]);
  const [enfocarPuesto, setEnfocarPuesto] = useState<number | null>(null);
  const [horarios, setHorarios] = useState<CPHorarioMensual[]>([]);
  const [informes, setInformes] = useState<CPInformeMensual[]>([]);
  // Lo accesorio se carga aparte: si falla no debe esconder el contrato, solo avisar en su pestaña.
  const [sinAccesoInformes, setSinAccesoInformes] = useState(false);
  const [fallaHorarios, setFallaHorarios] = useState(false);
  const [loading, setLoading] = useState(true);
  /** Por qué no abrió el contrato (si no abrió). `error` es para los fallos de lo que se hace dentro de la pantalla. */
  const [errorCarga, setErrorCarga] = useState('');
  const [reintentable, setReintentable] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  // Editar abre una ventana; `?editar=1` la abre sola (es lo que hace la dirección vieja `/:id/editar`).
  const [searchParams, setSearchParams] = useSearchParams();
  // «?tab=HORARIOS» abre esa pestaña: así volver desde un horario o un informe cae donde estaba la persona.
  const [tab, setTab] = useState<Tab>(() => {
    const pedida = searchParams.get('tab');
    return (TABS as readonly string[]).includes(pedida ?? '') && !(enCP && (pedida === 'HORARIOS' || pedida === 'INVENTARIO')) && !(pedida === 'COBROS' && !puedeVerInforme) ? (pedida as Tab) : 'PUESTOS';
  });
  // «?datosOrden=1» abre «Datos de la orden» (enlace de los avisos de datos pendientes).
  const [editandoEconomia, setEditandoEconomia] = useState(searchParams.get('datosOrden') === '1');
  const cerrarEconomia = () => {
    setEditandoEconomia(false);
    if (searchParams.has('datosOrden')) {
      const resto = new URLSearchParams(searchParams);
      resto.delete('datosOrden');
      setSearchParams(resto, { replace: true });
    }
  };
  const [editandoContrato, setEditandoContrato] = useState(searchParams.get('editar') === '1');
  const cerrarEdicion = () => {
    setEditandoContrato(false);
    if (searchParams.has('editar')) {
      const resto = new URLSearchParams(searchParams);
      resto.delete('editar');
      setSearchParams(resto, { replace: true });
    }
  };

  // Finalizar / reactivar / eliminar el contrato, cada uno con su propia confirmación.
  const [cambiandoEstado, setCambiandoEstado] = useState<'finalizar' | 'reactivar' | null>(null);
  const [eliminandoContrato, setEliminandoContrato] = useState(false);

  const [showPuestoModal, setShowPuestoModal] = useState(false);
  const [verRequerido, setVerRequerido] = useState(false);
  const [editingPuesto, setEditingPuesto] = useState<CPPuestoServicio | null>(null);
  const [confirmandoEliminarPuesto, setConfirmandoEliminarPuesto] = useState<CPPuestoServicio | null>(null);
  const [avisoPuesto, setAvisoPuesto] = useState('');
  const [dotacionDe, setDotacionDe] = useState<CPPuestoServicio | null>(null);
  // Puesto recién creado: al guardarlo se cierra la ventana, sale el aviso verde y se ofrece cargar su Dotación (la lista del relevo del guardia).
  const [enfocarGuardias, setEnfocarGuardias] = useState(false);
  const [ofrecerDotacion, setOfrecerDotacion] = useState<CPPuestoServicio | null>(null);

  const [showAdendaForm, setShowAdendaForm] = useState(false);
  const [adendaNumero, setAdendaNumero] = useState('');
  const [adendaDescripcion, setAdendaDescripcion] = useState('');
  const [adendaFechaInicio, setAdendaFechaInicio] = useState('');
  const [adendaFechaFin, setAdendaFechaFin] = useState('');
  const [savingAdenda, setSavingAdenda] = useState(false);
  const [confirmandoEliminarAdenda, setConfirmandoEliminarAdenda] = useState<number | null>(null);

  const [adjuntoTipo, setAdjuntoTipo] = useState('CONTRATO');
  const [uploadingAdjunto, setUploadingAdjunto] = useState(false);
  const [confirmandoEliminarAdjunto, setConfirmandoEliminarAdjunto] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [showRenovarForm, setShowRenovarForm] = useState(false);
  const [renovarNumero, setRenovarNumero] = useState('');
  const [renovarFechaInicio, setRenovarFechaInicio] = useState('');
  const [renovarFechaFin, setRenovarFechaFin] = useState('');
  const [savingRenovar, setSavingRenovar] = useState(false);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const yaCargado = useRef(false);
  const load = () => {
    setError('');
    if (!Number.isInteger(contratoId) || contratoId <= 0) {
      setContrato(null);
      setErrorCarga(mensajeDeCarga({ response: { status: 400 } }));
      setReintentable(false);
      setLoading(false);
      return;
    }
    // «Cargando…» solo la primera vez: al recargar tras guardar algo (p. ej. un puesto nuevo) la pantalla se
    // quedaba en blanco y desmontaba la ventana abierta, que reaparecía vacía y dejaba crear el puesto dos veces.
    if (!yaCargado.current) setLoading(true);
    // Lo esencial: sin el contrato y sus puestos no hay pantalla.
    Promise.all([getContrato(contratoId), getPuestosByContrato(contratoId)])
      .then(([c, p]) => { setContrato(c); setPuestos(p); setErrorCarga(''); yaCargado.current = true; })
      .catch((err) => { setContrato(null); setErrorCarga(mensajeDeCarga(err)); setReintentable(sePuedeReintentar(err)); })
      .finally(() => setLoading(false));
    // Lo demás va aparte y sin bloquear: un fallo aquí no debe impedir ver el contrato (antes, el permiso de
    // Contratación Pública que pedían los informes hacía que todo el contrato dijera «no encontrado»).
    if (!enCP) {
      setFallaHorarios(false);
      getHorariosByContrato(contratoId).then(setHorarios).catch(() => { setHorarios([]); setFallaHorarios(true); });
      setCargandoInventario(true);
      setSinInventario(false);
      getInventarioPorContrato(contratoId)
        .then(setInventarioPuestos)
        .catch(() => { setInventarioPuestos([]); setSinInventario(true); })
        .finally(() => setCargandoInventario(false));
    }
    setSinAccesoInformes(false);
    getInformesByContrato(contratoId)
      .then(setInformes)
      .catch((err) => { setInformes([]); if (err?.response?.status === 403) setSinAccesoInformes(true); });
  };

  useEffect(() => { yaCargado.current = false; load(); }, [contratoId]);

  // Abre el adjunto con la sesión iniciada. Si el archivo ya no existe en el sistema, la API lo dice en claro.
  const abrirAdjunto = async (a: { nombre: string; filePath: string }) => {
    setError('');
    try {
      const blob = await fetchAdjuntoContrato(a.filePath);
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.target = '_blank';
      enlace.rel = 'noopener noreferrer';
      enlace.download = a.nombre;
      enlace.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err: any) {
      let mensaje = 'No se pudo abrir el archivo. Inténtalo de nuevo.';
      try {
        const texto = await err?.response?.data?.text?.();
        const dicho = texto ? JSON.parse(texto)?.message : null;
        if (typeof dicho === 'string' && dicho) mensaje = dicho;
      } catch { /* se queda el mensaje corto */ }
      if (err?.response?.status === 404 && mensaje.startsWith('No se pudo')) mensaje = 'Este archivo ya no está disponible. Vuelve a subirlo.';
      setError(mensaje);
    }
  };

  const handleSubmitAdenda = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!adendaNumero.trim()) {
      setError('El número de la adenda es obligatorio.');
      return;
    }
    if (adendaFechaInicio && adendaFechaFin && adendaFechaFin < adendaFechaInicio) {
      setError('La fecha de fin de la adenda no puede ser anterior a la fecha de inicio.');
      return;
    }
    setSavingAdenda(true);
    try {
      await addAdendaContrato(contratoId, {
        numero: adendaNumero.trim(),
        descripcion: adendaDescripcion.trim() || undefined,
        fechaInicio: adendaFechaInicio || undefined,
        fechaFin: adendaFechaFin || undefined,
      });
      setShowAdendaForm(false);
      setAdendaNumero(''); setAdendaDescripcion(''); setAdendaFechaInicio(''); setAdendaFechaFin('');
      load();
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo guardar la adenda.');
    } finally {
      setSavingAdenda(false);
    }
  };

  const confirmarEliminarAdenda = async () => {
    const adendaId = confirmandoEliminarAdenda;
    setConfirmandoEliminarAdenda(null);
    if (adendaId == null) return;
    try {
      await removeAdendaContrato(contratoId, adendaId);
      load();
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo eliminar la adenda.');
    }
  };

  const handleUploadAdjunto = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    setUploadingAdjunto(true);
    setError('');
    try {
      await addAdjuntoContrato(contratoId, file, adjuntoTipo);
      load();
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo subir el adjunto.');
    } finally {
      setUploadingAdjunto(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const confirmarEliminarAdjunto = async () => {
    const adjuntoId = confirmandoEliminarAdjunto;
    setConfirmandoEliminarAdjunto(null);
    if (adjuntoId == null) return;
    try {
      await removeAdjuntoContrato(contratoId, adjuntoId);
      load();
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo eliminar el adjunto.');
    }
  };

  const handleSubmitRenovar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!renovarNumero.trim() || !renovarFechaInicio || !renovarFechaFin) {
      setError('Completa número y fechas de la renovación.');
      return;
    }
    setSavingRenovar(true);
    try {
      const nuevo = await renovarContrato(contratoId, {
        numero: renovarNumero.trim(),
        fechaInicio: renovarFechaInicio,
        fechaFin: renovarFechaFin,
      });
      navigate(`${base}/${nuevo.id}`);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo renovar el contrato.');
    } finally {
      setSavingRenovar(false);
    }
  };

  if (loading) {
    return <div className="page-container"><div className="loading-state">Cargando contrato...</div></div>;
  }
  if (!contrato) {
    return (
      <div className="page-container">
        <button className="cacao-back-btn" onClick={() => navigate(base)} style={{ marginBottom: 12 }}>
          <ArrowLeft size={16} strokeWidth={2.4} /> Volver
        </button>
        <div className="empty-state">
          <div>{errorCarga || 'No se pudo cargar el contrato.'}</div>
          {reintentable && <button className="btn-secondary" style={{ marginTop: 12 }} onClick={load}>Reintentar</button>}
        </div>
      </div>
    );
  }
  // Mismo estado que en la lista y en el Dashboard (vigente, por iniciar, terminado, sin fechas).
  const estadoVisible = estadoDeContrato(contrato);

  // Contenido de cada celda de la tabla de puestos; las tarjetas del celular usan el mismo, así no se desfasan.
  const valorPuesto = (p: CPPuestoServicio, key: string): ReactNode => {
    switch (key) {
                            case 'jornada': return p.tipoTurno;
                            case 'turnos': return <span style={{ fontSize: '0.82rem' }}>{textoTurnos(p.turnos) || (
                puedeEditar
                  ? <button type="button" className="enlace-tabla" title="Este puesto no tiene turnos: sin ellos no se calcula la cobertura. Pulsa para definirlos." style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', font: 'inherit', color: '#c05621' }} onClick={() => { setEditingPuesto(p); setEnfocarGuardias(false); setShowPuestoModal(true); }}>Sin turnos: definir</button>
                  : <span style={{ color: '#c05621' }}>Sin turnos definidos</span>
              )}</span>;
                            case 'guardiasDia': return guardiasPorDia(p);
                            case 'plantilla': return p.cantidadGuardias;
                            case 'asignados': return (
                              <>
                                {puedeEditar ? (
                                  <button type="button" className="enlace-tabla" title="Ver y asignar los guardias de este puesto" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', font: 'inherit' }} onClick={() => { setEditingPuesto(p); setEnfocarGuardias(true); setShowPuestoModal(true); }}>
                                    {p.guardias?.length || 0}
                                  </button>
                                ) : (p.guardias?.length || 0)}
                              </>
                            );
                            case 'ultimaVisita': return <span style={{ fontSize: '0.82rem', whiteSpace: 'nowrap' }}>{p.ultimaVisita ? formatFecha(p.ultimaVisita) : <span style={{ color: '#a0aec0' }}>Sin visitas</span>}</span>;
                            case 'armas': return (
                              <>
                                {(() => {
                                  const inv = inventarioPuestos.find((x) => x.puestoId === p.id);
                                  if (!inv || (inv.totalArmas === 0 && inv.totalEquipo === 0)) return <span style={{ color: '#a0aec0' }}>—</span>;
                                  return (
                                    <button type="button" className="enlace-tabla" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', textAlign: 'left', font: 'inherit' }} onClick={() => { setEnfocarPuesto(p.id); setTab('INVENTARIO'); }}>
                                      {[
                                        inv.totalArmas > 0 ? `${inv.totalArmas} ${inv.totalArmas === 1 ? 'arma' : 'armas'}` : null,
                                        inv.chalecos > 0 ? `${inv.chalecos} ${inv.chalecos === 1 ? 'chaleco' : 'chalecos'}` : null,
                                        inv.municion + inv.otroEquipo > 0 ? `${inv.municion + inv.otroEquipo} de otro equipo y munición` : null,
                                      ].filter(Boolean).join(' · ')}
                                    </button>
                                  );
                                })()}
                              </>
                            );
      default: return null;
    }
  };

  return (
    <RegistroFechasContext.Provider value={fechasMalas.registrar}>
    <div className="page-container">
      <div className="page-header-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '10px' }}>
        <button className="cacao-back-btn" onClick={() => navigate(base)} style={{ alignSelf: 'flex-start' }}>
          <ArrowLeft size={16} strokeWidth={2.4} /> Volver
        </button>
        <OperacionesPageHeader
          eyebrow={modulo}
          title={`Contrato\u00a0${contrato.numero.replace(/-/g, '-\u2060')}`}
          description={<>Contrato con {contrato.entidad?.nombre ? <EnlaceEntidad enLinea entidadId={contrato.entidadId} nombre={contrato.entidad.nombre} /> : 'la entidad'}: sus puestos con sus turnos y guardias{enCP ? '' : ', las armas y el equipo que tiene'}, adendas, adjuntos{enCP ? '' : ', horarios'} e informes.</>}
          actions={
            <>
              {!enCP && (
                <button className="btn-secondary" onClick={() => navigate(`/operaciones/inventario?pestana=contratos&buscar=${encodeURIComponent(contrato.numero)}`)} title="Ver los puestos de este contrato en Inventario, para enviarles o retirarles armas y material">
                  <Package size={16} /> Ver en Inventario
                </button>
              )}
              {puedeEditar && (
                <>
                  <button className="btn-secondary" onClick={() => setEditandoContrato(true)}>
                    <Pencil size={16} /> Editar
                  </button>
                  <button className="btn-secondary" onClick={() => setEditandoEconomia(true)} title="Lugar, región, puestos contratados, horas y CUR para el informe mensual">
                    <ClipboardList size={16} /> Datos de la orden
                  </button>
                  {/* Solo la acción que tiene sentido (2026-12-21): sin fechas reales o dado de baja no se renueva; dado de baja
                      tampoco se reactiva (se corrige en «Datos de la orden»). */}
                  {!contrato.sinFechas && !contrato.baja && (
                    <button className="btn-secondary" onClick={() => setShowRenovarForm(true)}>
                      <RefreshCw size={16} /> Renovar
                    </button>
                  )}
                  {contrato.estado === 'FINALIZADO' && !contrato.baja && (
                    <button className="btn-secondary" onClick={() => setCambiandoEstado('reactivar')}>
                      <RotateCcw size={16} /> Reactivar contrato
                    </button>
                  )}
                  {/* Papelera solo si el contrato está vacío; si tiene puestos, horarios, informes o renovaciones se ofrece Finalizar. */}
                  {contrato.puedeEliminar ? (
                    <button className="btn-secondary" style={{ color: '#c53030' }} onClick={() => setEliminandoContrato(true)}>
                      <Trash2 size={16} /> Eliminar contrato
                    </button>
                  ) : contrato.estado === 'ACTIVO' ? (
                    <button className="btn-secondary" onClick={() => setCambiandoEstado('finalizar')}>
                      <CheckCircle2 size={16} /> Finalizar contrato
                    </button>
                  ) : null}
                </>
              )}
            </>
          }
        />
      </div>

      {avisoPuesto && <AvisoExito texto={avisoPuesto} onCerrar={() => setAvisoPuesto('')} />}

      {error && (
        <div ref={errorRef} style={{ background: '#fff5f5', border: '1px solid #feb2b2', color: '#c53030', borderRadius: '8px', padding: '10px 14px', marginBottom: '16px', fontSize: '0.85rem' }}>{error}</div>
      )}

      <div className="admin-section" style={{ marginBottom: '18px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px' }}>
          <div>
            <div style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 700 }}>ENTIDAD</div>
            <div style={{ fontSize: '0.9rem' }}><EnlaceEntidad enLinea entidadId={contrato.entidadId} nombre={contrato.entidad?.nombre} /></div>
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 700 }}>OBJETO</div>
            <div style={{ fontSize: '0.9rem' }}>{contrato.objeto}</div>
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 700 }}>REFERENCIA DEL PROCESO</div>
            <div style={{ fontSize: '0.9rem' }}>{contrato.referenciaProceso || '—'}</div>
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 700 }}>VIGENCIA</div>
            <div style={{ fontSize: '0.9rem' }}>{contrato.sinFechas ? <span className="status-badge" style={{ background: '#fffbeb', color: '#92400e', whiteSpace: 'normal' }}>Sin fechas, por completar</span> : <>{formatFecha(contrato.fechaInicio)} — {formatFecha(contrato.fechaFin)}</>}</div>
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 700 }}>VALOR TOTAL</div>
            <div style={{ fontSize: '0.9rem' }}>{contrato.valorTotal != null ? `$${Number(contrato.valorTotal).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—'}</div>
          </div>
          <div>
            <div style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 700 }}>ESTADO</div>
            <div><span className="status-badge" style={{ background: estadoVisible.bg, color: estadoVisible.fg }} title={estadoVisible.ayuda}>{estadoVisible.texto}</span></div>
          </div>
        </div>
      </div>

      <div className="admin-section">
        <div style={{ display: 'flex', gap: '6px', borderBottom: '1px solid #e2e8f0', marginBottom: '18px', flexWrap: 'wrap' }}>
          {tabs.map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              title={t === 'COBROS' ? 'El número es de meses de cobro a seguir en esta orden. No se crean a mano: salen solos de las fechas del contrato (desde el mes anterior).' : undefined}
              style={{
                padding: '10px 16px',
                border: 'none',
                background: 'none',
                borderBottom: tab === t ? '2px solid var(--azul-oscuro)' : '2px solid transparent',
                color: tab === t ? 'var(--azul-oscuro)' : '#718096',
                fontWeight: tab === t ? 700 : 500,
                cursor: 'pointer',
                fontSize: '0.88rem',
              }}
            >
              {TAB_LABEL[t]}
              {t === 'PUESTOS' && ` (${puestos.length})`}
              {t === 'COBROS' && mesesCobro !== null && ` (${mesesCobro})`}
              {t === 'INVENTARIO' && !cargandoInventario && !sinInventario && ` (${inventarioPuestos.reduce((s, p) => s + p.totalArmas, 0)} ${inventarioPuestos.reduce((s, p) => s + p.totalArmas, 0) === 1 ? 'arma' : 'armas'})`}
              {t === 'ADENDAS' && ` (${contrato.adendas?.length || 0})`}
              {t === 'ADJUNTOS' && ` (${contrato.adjuntos?.length || 0})`}
              {t === 'HORARIOS' && !fallaHorarios && ` (${horarios.length})`}
              {t === 'INFORMES' && !sinAccesoInformes && ` (${informes.length})`}
            </button>
          ))}
        </div>

        {tab === 'PUESTOS' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: '14px' }}>
              {puestos.length > 0 && (
                <ColumnPickerMenu
                  columns={columnasPuestos}
                  visible={prefsPuestos.visible}
                  pinned={prefsPuestos.pinned}
                  maxPinned={prefsPuestos.maxPinned}
                  fixedLabel="Puesto"
                  onApply={async (keys, fijas) => { await prefsPuestos.set(keys, fijas); }}
                />
              )}
              {puestos.length > 0 && !enCP && puedeEditar && (
                <button className="btn-secondary" style={{ marginRight: 10 }} onClick={() => navigate(`/operaciones/horarios?contratoId=${contratoId}&nuevo=1`)}>
                  <CalendarPlus size={16} /> Crear horario
                </button>
              )}
              <button type="button" className="btn-secondary" style={{ marginRight: 10 }} onClick={() => setVerRequerido(true)}>Dotación del contrato</button>
              {puedeEditar && (
                <button className="auth-btn" onClick={() => { setEditingPuesto(null); setEnfocarGuardias(false); setShowPuestoModal(true); }}>
                  <Plus size={16} /> Nuevo Puesto
                </button>
              )}
            </div>
            {puestos.length === 0 ? (
              <div className="empty-state">No hay puestos de servicio creados para este contrato.</div>
            ) : (
              <>
              <ChipsFiltros cf={cfPuestos} />
              <div className="tasks-table-wrapper tabla-puestos-escritorio">
                <table className="tasks-table resizable-table" ref={tablaPuestosRef} data-fijas={prefsPuestos.fijas}>
                  <thead>
                    <tr>
                      <th style={{ width: ANCHO_COL_PUESTO.puesto }}>Puesto <ColumnFilter cf={cfPuestos} col="puesto" orden={cfPuestos.ordenDe('puesto')} /></th>
                      {colsPuestosVisibles.map((c) => (
                        <th key={c.key} title={TITULOS_COL_PUESTO[c.key]} style={{ whiteSpace: 'normal', lineHeight: 1.25, width: ANCHO_COL_PUESTO[c.key] }}>
                          {c.label}
                          <ColumnFilter cf={cfPuestos} col={c.key} orden={cfPuestos.ordenDe(c.key)} />
                          {c.key === 'plantilla' && <AyudaTermino termino="Plantilla" texto="Las personas que forman el equipo de este puesto: las que se turnan entre trabajar y descansar. Un puesto con 2 guardias por día (uno de día y otro de noche) suele necesitar una plantilla de 4 o más, para cubrir los descansos." />}
                        </th>
                      ))}
                      {puedeEditar && <th className="col-acciones" style={{ width: 150 }}><span className="visually-hidden">Acciones</span></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {cfPuestos.filas.length === 0 && <FilaSinResultados columnas={colsPuestosVisibles.length + 1 + (puedeEditar ? 1 : 0)} mensaje="No hay puestos que coincidan con los filtros." onLimpiar={cfPuestos.limpiar} />}
                    {cfPuestos.filas.map((p) => (
                      <tr key={p.id}>
                        <td style={{ fontWeight: 600 }}>{p.nombre}</td>
                        {colsPuestosVisibles.map((c) => <td key={c.key}>{valorPuesto(p, c.key)}</td>)}
                        {puedeEditar && <td className="col-acciones">
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
                          <button type="button" className="btn-secondary" style={{ padding: '6px 10px', fontSize: '0.8rem', whiteSpace: 'nowrap' }} title="Asignar guardias a este puesto" aria-label={`Asignar guardias a ${p.nombre}`} onClick={() => { setEditingPuesto(p); setEnfocarGuardias(true); setShowPuestoModal(true); }}>
                            <UserPlus size={14} /> Asignar
                          </button>
                          <RowActionsMenu
                            label={`Acciones de ${p.nombre}`}
                            actions={[
                              ...(!enCP ? [{ label: 'Dotación del puesto', icon: <ClipboardList size={15} />, hint: 'Lo que entrega Gemeseg y lo del cliente', onClick: () => setDotacionDe(p) }] : []),
                              { label: 'Editar puesto', icon: <Pencil size={15} />, onClick: () => { setEditingPuesto(p); setEnfocarGuardias(false); setShowPuestoModal(true); } },
                              { label: 'Eliminar puesto', icon: <Trash2 size={15} />, danger: true, onClick: () => setConfirmandoEliminarPuesto(p) },
                            ]}
                          />
                          </div>
                        </td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {/* Celular: una tarjeta por puesto (la tabla de 8 columnas no cabe). */}
              <div className="puestos-tarjetas">
                {cfPuestos.filas.length === 0 && <div className="empty-state">No hay puestos que coincidan con los filtros.</div>}
                {cfPuestos.filas.map((p) => (
                  <div className="puesto-tarjeta" key={p.id}>
                    <div className="puesto-tarjeta-titulo">{p.nombre}</div>
                    <dl>
                      {colsPuestosVisibles.map((c) => (
                        <div className="puesto-tarjeta-fila" key={c.key}>
                          <dt>{c.label}</dt>
                          <dd>{valorPuesto(p, c.key)}</dd>
                        </div>
                      ))}
                    </dl>
                    {puedeEditar && (
                      <div className="puesto-tarjeta-acciones">
                        <button type="button" className="btn-secondary" onClick={() => { setEditingPuesto(p); setEnfocarGuardias(true); setShowPuestoModal(true); }}>
                          <UserPlus size={14} /> Asignar guardias
                        </button>
                        <RowActionsMenu
                          label={`Acciones de ${p.nombre}`}
                          actions={[
                            ...(!enCP ? [{ label: 'Dotación del puesto', icon: <ClipboardList size={15} />, hint: 'Lo que entrega Gemeseg y lo del cliente', onClick: () => setDotacionDe(p) }] : []),
                            { label: 'Editar puesto', icon: <Pencil size={15} />, onClick: () => { setEditingPuesto(p); setEnfocarGuardias(false); setShowPuestoModal(true); } },
                            { label: 'Eliminar puesto', icon: <Trash2 size={15} />, danger: true, onClick: () => setConfirmandoEliminarPuesto(p) },
                          ]}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
              </>
            )}
          </div>
        )}

        {tab === 'COBROS' && <CobrosOrdenTab contratoId={contratoId} puedeEscribir={puedeCrearInforme} />}

        {tab === 'INVENTARIO' && (
          sinInventario ? (
            <div className="empty-state">No se pudieron cargar las armas y el equipo de este contrato. Inténtalo de nuevo en un momento.</div>
          ) : (
            <ArmasYEquipoContrato puestos={inventarioPuestos} cargando={cargandoInventario} enfocar={enfocarPuesto} />
          )
        )}

        {tab === 'ADENDAS' && (
          <div>
            {puedeEditar && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '14px' }}>
                <button className="auth-btn" onClick={() => setShowAdendaForm((v) => !v)}>
                  <Plus size={16} /> Nueva Adenda
                </button>
              </div>
            )}

            {showAdendaForm && (
              <form onSubmit={handleSubmitAdenda} style={{ display: 'flex', flexDirection: 'column', gap: '12px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: '12px', padding: '16px', marginBottom: '16px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Número *</label>
                  <input type="text" value={adendaNumero} onChange={(e) => setAdendaNumero(e.target.value)} required />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label>Descripción</label>
                  <textarea value={adendaDescripcion} onChange={(e) => setAdendaDescripcion(e.target.value)} rows={2} />
                </div>
                <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                  <div className="form-group" style={{ flex: '1 1 180px', margin: 0 }}>
                    <label>Fecha inicio</label>
                    <DateInput value={adendaFechaInicio} onChange={setAdendaFechaInicio} />
                  </div>
                  <div className="form-group" style={{ flex: '1 1 180px', margin: 0 }}>
                    <label>Fecha fin</label>
                    <DateInput value={adendaFechaFin} onChange={setAdendaFechaFin} min={adendaFechaInicio || undefined} />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
                  <button type="button" className="btn-secondary" onClick={() => setShowAdendaForm(false)}>Cancelar</button>
                  <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} type="submit" className="auth-btn" disabled={fechasMalas.hay || savingAdenda}>{savingAdenda ? 'Guardando...' : 'Guardar Adenda'}</button>
                </div>
              </form>
            )}

            {(contrato.adendas?.length || 0) === 0 ? (
              <div className="empty-state">No hay adendas registradas.</div>
            ) : (
              <div className="tasks-table-wrapper">
                <table className="tasks-table">
                  <thead>
                    <tr><th>Número</th><th>Descripción</th><th>Vigencia</th>{puedeEditar && <th style={{ textAlign: 'right' }}>Acciones</th>}</tr>
                  </thead>
                  <tbody>
                    {contrato.adendas!.map((a) => (
                      <tr key={a.id}>
                        <td style={{ fontWeight: 600 }}>{a.numero}</td>
                        <td><span className="truncate">{a.descripcion || '—'}</span></td>
                        <td style={{ fontSize: '0.82rem' }}>{a.fechaInicio ? `${formatFecha(a.fechaInicio)} — ${formatFecha(a.fechaFin || '')}` : '—'}</td>
                        {puedeEditar && <td style={{ textAlign: 'right' }}>
                          <div className="acciones-iconos">
                            <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} title="Eliminar adenda" aria-label="Eliminar adenda" onClick={() => setConfirmandoEliminarAdenda(a.id)}>
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'ADJUNTOS' && (
          <div>
            {puedeEditar && <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap' }}>
              <select className="filter-select" value={adjuntoTipo} onChange={(e) => setAdjuntoTipo(e.target.value)}>
                <option value="CONTRATO">Contrato</option>
                <option value="POLIZA">Póliza</option>
                <option value="OTRO">Otro</option>
              </select>
              <input ref={fileInputRef} type="file" onChange={handleUploadAdjunto} style={{ display: 'none' }} id="cp-adjunto-input" />
              <button className="auth-btn" onClick={() => fileInputRef.current?.click()} disabled={uploadingAdjunto} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Upload size={16} /> {uploadingAdjunto ? 'Subiendo...' : 'Subir Adjunto'}
              </button>
            </div>}

            {(contrato.adjuntos?.length || 0) === 0 ? (
              <div className="empty-state">No hay adjuntos cargados.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {contrato.adjuntos!.map((a) => (
                  <div key={a.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 14px', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{a.nombre}</div>
                      <div style={{ fontSize: '0.72rem', color: '#718096' }}>{a.tipo || 'Sin tipo'} · {formatFecha(a.createdAt)}</div>
                    </div>
                    <div className="acciones-iconos">
                      <button type="button" className="btn-secondary icon-btn" title="Descargar" aria-label="Descargar" onClick={() => abrirAdjunto(a)}>
                        <Download size={16} />
                      </button>
                      {puedeEditar && (
                        <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} title="Eliminar" aria-label="Eliminar" onClick={() => setConfirmandoEliminarAdjunto(a.id)}>
                          <Trash2 size={16} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'HORARIOS' && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '14px' }}>
              <button className="auth-btn" onClick={() => navigate(`/operaciones/horarios?contratoId=${contratoId}`)}>
                <Plus size={16} /> Gestionar Horarios
              </button>
            </div>
            {fallaHorarios ? (
              <div className="empty-state">No se pudieron cargar los horarios de este contrato. Inténtalo de nuevo en un momento.</div>
            ) : horarios.length === 0 ? (
              <div className="empty-state">No hay horarios mensuales creados para este contrato.</div>
            ) : (
              <div className="tasks-table-wrapper">
                <table className="tasks-table">
                  <thead>
                    <tr><th>Periodo</th><th>Estado</th><th style={{ textAlign: 'right' }}>Acciones</th></tr>
                  </thead>
                  <tbody>
                    {horarios.map((h) => (
                      <tr key={h.id}>
                        <td style={{ fontWeight: 600 }}>{MESES[h.mes - 1]} {h.anio}</td>
                        <td>
                          <span className="status-badge" style={{ background: ESTADO_HORARIO_COLOR[h.estado]?.bg, color: ESTADO_HORARIO_COLOR[h.estado]?.fg }}>
                            {ESTADO_HORARIO_LABEL[h.estado] ?? h.estado}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button className="btn-secondary" onClick={() => navigate(`/operaciones/horarios/${h.id}`, { state: { volverA: `${base}/${contratoId}?tab=HORARIOS` } })}>Abrir</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'INFORMES' && (
          <div>
            {!sinAccesoInformes && puedeCrearInforme && (
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '14px' }}>
                <button className="auth-btn" onClick={() => navigate(`/contratacion-publica/informes/nuevo?contratoId=${contratoId}`)}>
                  <FileSignature size={16} /> Nuevo Informe
                </button>
              </div>
            )}
            {sinAccesoInformes ? (
              <div className="empty-state">
                Los informes mensuales de este contrato son de Contratación Pública y tu usuario no tiene acceso a esa sección. Si los necesitas,
                pídele acceso a un administrador de tu empresa.
              </div>
            ) : informes.length === 0 ? (
              <div className="empty-state">No hay informes mensuales creados para este contrato.</div>
            ) : (
              <div className="tasks-table-wrapper">
                <table className="tasks-table">
                  <thead>
                    <tr><th>Periodo</th><th>Estado</th><th style={{ textAlign: 'right' }}>Acciones</th></tr>
                  </thead>
                  <tbody>
                    {informes.map((inf) => (
                      <tr key={inf.id}>
                        <td style={{ fontWeight: 600 }}>{MESES[inf.mes - 1]} {inf.anio}</td>
                        <td><span className="status-badge">{inf.estado === 'GENERADO' ? 'Generado' : 'Borrador'}</span></td>
                        <td style={{ textAlign: 'right' }}>
                          {puedeVerInforme ? <button className="btn-secondary" onClick={() => navigate(`/contratacion-publica/informes/${inf.id}`)}>Abrir</button> : <span style={{ color: '#a0aec0' }}>—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {cambiandoEstado && (
        <CambiarEstadoContratoModal
          contrato={contrato}
          accion={cambiandoEstado}
          onClose={() => setCambiandoEstado(null)}
          onDone={() => { setCambiandoEstado(null); load(); }}
        />
      )}

      {eliminandoContrato && (
        <EliminarContratoModal
          contratoId={contratoId}
          onClose={() => setEliminandoContrato(false)}
          onDone={() => { setEliminandoContrato(false); navigate(base); }}
        />
      )}

      {editandoEconomia && puedeEditar && (
        <ContratoEconomiaModal contratoId={contrato.id} numero={contrato.numero} onClose={cerrarEconomia} onSaved={cerrarEconomia} />
      )}
      {editandoContrato && (
        <ContratoFormModal
          contrato={contrato}
          onClose={cerrarEdicion}
          onSaved={() => { cerrarEdicion(); load(); }}
        />
      )}

      {verRequerido && <DotacionContratoModal contratoId={contratoId} onClose={() => setVerRequerido(false)} />}

      {showPuestoModal && (
        <PuestoFormModal
          contratoId={contratoId}
          puesto={editingPuesto}
          enfocarGuardias={enfocarGuardias}
          onClose={() => setShowPuestoModal(false)}
          onSaved={load}
          onGuardado={(p, nuevo) => {
            setShowPuestoModal(false);
            load();
            setAvisoPuesto(nuevo ? `Puesto «${p.nombre}» creado.` : `Cambios del puesto «${p.nombre}» guardados.`);
            if (nuevo && !enCP) setOfrecerDotacion(p);
          }}
        />
      )}

      {ofrecerDotacion && (
        <ConfirmDialog
          title="Puesto creado"
          message={`«${ofrecerDotacion.nombre}» ya está creado. ¿Quieres cargar ahora su Dotación? Es la lista que el guardia revisa en la app al entregar y recibir el turno (radio, linterna, tachos de basura…).`}
          confirmLabel="Cargar dotación"
          cancelLabel="Más tarde"
          onConfirm={() => { const p = ofrecerDotacion; setOfrecerDotacion(null); setDotacionDe(p); }}
          onCancel={() => setOfrecerDotacion(null)}
        />
      )}

      {showRenovarForm && (
        <div className="modal-overlay" onClick={() => setShowRenovarForm(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header"><h3>Renovar Contrato</h3></div>
            <form onSubmit={handleSubmitRenovar}>
              <div className="modal-body">
                <p style={{ fontSize: '0.82rem', color: '#718096', marginTop: 0 }}>
                  Se crea un contrato nuevo (hereda entidad, objeto y referencia salvo que los cambies). Este contrato original queda intacto — si en cambio necesitas extender el mismo contrato, usa "Nueva Adenda".
                </p>
                <div className="form-group">
                  <label>Número del nuevo contrato *</label>
                  <input type="text" value={renovarNumero} onChange={(e) => setRenovarNumero(e.target.value)} required />
                </div>
                <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap' }}>
                  <div className="form-group" style={{ flex: '1 1 180px' }}>
                    <label>Fecha inicio *</label>
                    <DateInput value={renovarFechaInicio} onChange={setRenovarFechaInicio} required />
                  </div>
                  <div className="form-group" style={{ flex: '1 1 180px' }}>
                    <label>Fecha fin *</label>
                    <DateInput value={renovarFechaFin} onChange={setRenovarFechaFin} min={renovarFechaInicio || undefined} required />
                  </div>
                </div>
              </div>
              <div className="modal-actions">
                <button type="button" className="btn-secondary" onClick={() => setShowRenovarForm(false)}>Cancelar</button>
                <button title={fechasMalas.hay ? 'Revisa la fecha marcada: no es válida' : undefined} type="submit" className="auth-btn" disabled={fechasMalas.hay || savingRenovar}>{savingRenovar ? 'Renovando...' : 'Renovar Contrato'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {dotacionDe && <DotacionPuestoModal puestoId={dotacionDe.id} puestoNombre={dotacionDe.nombre} onClose={() => setDotacionDe(null)} />}

      {confirmandoEliminarPuesto && (
        <EliminarPuestoModal
          puestoId={confirmandoEliminarPuesto.id}
          onClose={() => setConfirmandoEliminarPuesto(null)}
          onDone={(resumen) => { setConfirmandoEliminarPuesto(null); setAvisoPuesto(resumen); load(); }}
        />
      )}

      {confirmandoEliminarAdenda != null && (
        <ConfirmDialog
          title="Eliminar adenda"
          message="¿Eliminar esta adenda?"
          confirmLabel="Eliminar"
          danger
          onConfirm={confirmarEliminarAdenda}
          onCancel={() => setConfirmandoEliminarAdenda(null)}
        />
      )}

      {confirmandoEliminarAdjunto != null && (
        <ConfirmDialog
          title="Eliminar adjunto"
          message="¿Eliminar este adjunto?"
          confirmLabel="Eliminar"
          danger
          onConfirm={confirmarEliminarAdjunto}
          onCancel={() => setConfirmandoEliminarAdjunto(null)}
        />
      )}
    </div>
    </RegistroFechasContext.Provider>
  );
}
