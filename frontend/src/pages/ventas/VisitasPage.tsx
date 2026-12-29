import { useState, useEffect, useMemo, useRef } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import ResultadosVisitas from './VentasReportes';
import { Briefcase, FileText, MapPin, Pencil, Plus, Trash2, XCircle } from 'lucide-react';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import PageTabs from '../../components/common/PageTabs';
import VentasPageHeader from '../../components/ventas/VentasPageHeader';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ExportTableButton from '../../components/common/ExportTableButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useSortableTable } from '../../hooks/useSortableTable';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { getVisits, checkInVisit, deleteVisit, getSalesClient, getSalesClientFields, ClientVisit, type CheckInPorConfirmar, type SalesClient, type SalesClientField } from '../../services/ventas.service';
import VisitaModal from '../../components/ventas/VisitaModal';
import PlanSemanaPropuesta from '../../components/ventas/PlanSemanaPropuesta';
import VisitaOfertaModal from '../../components/ventas/VisitaOfertaModal';
import ClienteFichaPanel from '../../components/ventas/ClienteFichaPanel';
import ClienteFormModal from '../../components/ventas/ClienteFormModal';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import VisitaNoCumplidaModal from '../../components/ventas/VisitaNoCumplidaModal';
import { useToast } from '../../contexts/ToastContext';
import { getUser } from '../../services/auth.service';
import { RESULTADO_VISITA_LABEL } from '../../utils/visitasVentas';

const OUTCOME_LABELS = RESULTADO_VISITA_LABEL;

const ESTADO_VISITA: Record<string, { label: string; fondo: string; texto: string }> = {
  PLANNED: { label: 'Agendada', fondo: '#e2e8f0', texto: '#4a5568' },
  IN_PROGRESS: { label: 'En proceso', fondo: '#fefcbf', texto: '#744210' },
  COMPLETED: { label: 'Completada', fondo: '#c6f6d5', texto: '#22543d' },
  CANCELLED: { label: 'Cancelada', fondo: '#fed7d7', texto: '#742a2a' },
};

// Columnas elegibles con «Columnas»: «Cliente» va siempre primero y fija.
const COLUMNAS_VISITA = [
  { key: 'vendedor', label: 'Vendedor' },
  { key: 'fecha', label: 'Fecha agendada' },
  { key: 'checkin', label: 'Check-in GPS' },
  { key: 'estado', label: 'Estado' },
  { key: 'oferta', label: 'Oferta comercial' },
  { key: 'resultado', label: 'Resultado' },
  // Por qué no se cumplió una visita cancelada (2026-11-17).
  { key: 'motivo', label: 'Motivo si no se cumplió' },
];
// «Oferta comercial» solo tiene datos al cerrar la visita (y ya está en la pestaña Resultados): se
// elige con «Columnas» para que Acciones quepa a la vista sin desplazarse.
const COLUMNAS_POR_DEFECTO = COLUMNAS_VISITA.map((c) => c.key).filter((k) => k !== 'oferta');
// Lo que se puede exportar: el cliente y las columnas de la tabla, más el lugar, las notas y la oportunidad.
const COLUMNAS_EXPORTAR_VISITA = [
  { key: 'cliente', label: 'Cliente' },
  ...COLUMNAS_VISITA,
  { key: 'lugar', label: 'Lugar' },
  { key: 'oportunidad', label: 'Oportunidad' },
  { key: 'notas', label: 'Notas de la visita' },
];
const ANCHO_COLUMNA_VISITA: Record<string, number> = {
  vendedor: 125, fecha: 105, checkin: 165, estado: 112, oferta: 190, resultado: 125, motivo: 170,
};
// Con la columna «Vendedor» (gerencia) la tabla se pasaba del ancho a 1530 px y «Check-in / ⋯» quedaba fuera de
// la vista: se estrechan las columnas más anchas para que las acciones sigan visibles sin desplazarse.
const ANCHO_COLUMNA_VISITA_GERENCIA: Record<string, number> = {
  ...ANCHO_COLUMNA_VISITA, vendedor: 135, fecha: 112, checkin: 140, motivo: 120,
};

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// El lugar al que va la visita, en una línea: el del mapa (con ciudad y provincia) o la dirección escrita.
function lugarDeVisita(v: ClientVisit): string {
  if (v.ubicacion) {
    const zona = [v.ubicacion.city, v.ubicacion.province].filter(Boolean).join(', ');
    return [v.ubicacion.name || v.ubicacion.address, zona].filter(Boolean).join(' · ');
  }
  return v.clientAddress ?? '';
}

// Qué pasó con el check-in, para filtrar: «Pendiente» si aún no se hizo.
const ESTADO_CHECKIN: Record<string, string> = {
  PENDIENTE: 'Pendiente',
  EN_SITIO: 'En el sitio',
  FUERA_DEL_SITIO: 'Fuera del sitio',
  SIN_GPS: 'Sin verificar (sin ubicación)',
  SIN_UBICACION: 'Sin verificar (visita sin lugar)',
  ANTERIOR: 'Check-in anterior',
};
const claveCheckIn = (v: ClientVisit): string =>
  !v.checkInTime ? 'PENDIENTE' : v.checkInResult && v.checkInResult in ESTADO_CHECKIN ? v.checkInResult : 'ANTERIOR';

// «850 m» o «2,3 km».
const distanciaLegible = (m: number) =>
  m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;

// Qué pasó con el check-in de una visita. Solo «En el sitio» cuenta como verificado.
function EstadoCheckIn({ v }: { v: ClientVisit }) {
  if (!v.checkInTime) return <span style={{ color: '#a0aec0', fontSize: '0.82rem' }}>Pendiente</span>;
  const hora = new Date(v.checkInTime).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });
  const nota = (texto: string) => <div style={{ fontSize: '0.72rem', color: '#718096', fontWeight: 400 }}>{texto}</div>;
  const metros = typeof v.checkInDistanceM === 'number' ? distanciaLegible(v.checkInDistanceM) : null;

  switch (v.checkInResult) {
    case 'EN_SITIO':
      return (
        <div style={{ color: '#276749', fontSize: '0.82rem', fontWeight: 600 }}>
          ✅ En el sitio
          {nota(`${hora}${metros ? ` · a ${metros} del lugar` : ''}`)}
        </div>
      );
    case 'FUERA_DEL_SITIO':
      return (
        <div style={{ color: '#b7791f', fontSize: '0.82rem', fontWeight: 600 }}>
          ⚠ Fuera del sitio
          {nota(`${hora}${metros ? ` · a ${metros} del lugar` : ''}`)}
        </div>
      );
    case 'SIN_GPS':
      return (
        <div style={{ color: '#4a5568', fontSize: '0.82rem', fontWeight: 600 }}>
          Sin verificar
          {nota(`${hora} · sin ubicación del navegador`)}
        </div>
      );
    case 'SIN_UBICACION':
      return (
        <div style={{ color: '#4a5568', fontSize: '0.82rem', fontWeight: 600 }}>
          Sin verificar
          {nota(`${hora} · la visita no tiene lugar definido`)}
        </div>
      );
    default:
      // Check-in de antes del 2026-10-20: entonces no se comparaba con el lugar de la visita.
      return (
        <div style={{ color: '#4a5568', fontSize: '0.82rem', fontWeight: 600 }}>
          Check-in anterior
          {nota(`${hora} · no se comprobó el lugar`)}
        </div>
      );
  }
}

export default function VisitasPage() {
  const { showToast } = useToast();
  // ADMIN y MANAGER ven las visitas de todos los vendedores de su empresa (el servidor lo decide, no este
  // front); un vendedor solo recibe las suyas y no necesita la columna «Vendedor».
  const yo = getUser();
  const esGerencia = yo?.role === 'ADMIN' || yo?.role === 'MANAGER';
  const columnasElegibles = useMemo(() => (esGerencia ? COLUMNAS_VISITA : COLUMNAS_VISITA.filter((c) => c.key !== 'vendedor')), [esGerencia]);
  const columnasExportables = useMemo(() => (esGerencia ? COLUMNAS_EXPORTAR_VISITA : COLUMNAS_EXPORTAR_VISITA.filter((c) => c.key !== 'vendedor')), [esGerencia]);
  const [visits, setVisits] = useState<ClientVisit[]>([]);
  const [loading, setLoading] = useState(true);
  const [pestana, setPestana] = useEstadoRecordado<'visitas' | 'semana' | 'resultados'>('pestana', 'visitas');
  // Cuadro de «Nueva visita» / «Editar visita» (VisitaModal): null = cerrado.
  const [visitaModal, setVisitaModal] = useState<{ visita: ClientVisit | null } | null>(null);
  const [showOfferModal, setShowOfferModal] = useState<ClientVisit | null>(null);
  const [checkingInId, setCheckingInId] = useState<number | null>(null);
  // Aviso previo al check-in cuando estás lejos del lugar o sin ubicación: null = no hay aviso.
  const [checkInConfirmar, setCheckInConfirmar] = useState<{
    visit: ClientVisit; pos: { lat: number; lng: number } | null; aviso: CheckInPorConfirmar;
  } | null>(null);

  const [checkInInfo, setCheckInInfo] = useState('');
  const checkInInfoRef = useRef<HTMLDivElement>(null);
  const [checkInError, setCheckInError] = useState('');
  const checkInErrorRef = useRef<HTMLDivElement>(null);
  const [cancelError, setCancelError] = useState('');
  const cancelErrorRef = useRef<HTMLDivElement>(null);
  const [deleteError, setDeleteError] = useState('');
  const deleteErrorRef = useRef<HTMLDivElement>(null);
  const [confirmDeleteVisit, setConfirmDeleteVisit] = useState<ClientVisit | null>(null);
  const [promptCancelVisit, setPromptCancelVisit] = useState<ClientVisit | null>(null);

  useEffect(() => {
    if (checkInInfo) checkInInfoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [checkInInfo]);

  useEffect(() => {
    if (checkInError) checkInErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [checkInError]);

  useEffect(() => {
    if (cancelError) cancelErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [cancelError]);

  useEffect(() => {
    if (deleteError) deleteErrorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [deleteError]);

  // La ficha de la empresa o persona se abre AQUÍ, a la derecha, sin salir de Visitas.
  const [fichaCliente, setFichaCliente] = useState<SalesClient | null>(null);
  const [editarCliente, setEditarCliente] = useState<SalesClient | null>(null);
  const [camposFicha, setCamposFicha] = useState<SalesClientField[] | null>(null);
  const abrirFicha = async (id: number) => {
    try {
      const [cliente, campos] = await Promise.all([getSalesClient(id), camposFicha ?? getSalesClientFields()]);
      setCamposFicha(campos);
      setFichaCliente(cliente);
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'No se pudo abrir la ficha', 'error');
    }
  };

  const loadVisits = () => {
    setLoading(true);
    getVisits()
      .then(setVisits)
      .catch((err: any) => {
        showToast(err?.response?.data?.message || 'No se pudieron cargar las visitas', 'error');
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => { loadVisits(); }, []);

  // Check-in: el SERVIDOR compara tu ubicación con el lugar de la visita. Si estás a más de 500 m, o el
  // navegador no dio tu ubicación, no registra nada y devuelve el aviso (`requiereConfirmacion`): aquí se
  // muestra con «Cancelar» y «Registrar de todos modos»; si confirmas, queda como no verificado.
  const registrarCheckIn = async (visit: ClientVisit, pos: { lat: number; lng: number } | null, confirmado = false) => {
    setCheckingInId(visit.id);
    setCheckInInfo('');
    setCheckInError('');
    try {
      const r = await checkInVisit(visit.id, { ...(pos ?? {}), confirmado });
      if ('requiereConfirmacion' in r) {
        setCheckInConfirmar({ visit, pos, aviso: r });
        return;
      }
      loadVisits();
    } catch (err: any) {
      setCheckInError(err.response?.data?.message || 'No se pudo registrar el check-in. Intenta de nuevo.');
    } finally {
      setCheckingInId(null);
    }
  };

  const handleCheckIn = (visit: ClientVisit) => {
    setCheckInInfo('');
    setCheckInError('');
    if (!navigator.geolocation) {
      void registrarCheckIn(visit, null);
      return;
    }
    setCheckingInId(visit.id);
    navigator.geolocation.getCurrentPosition(
      (pos) => void registrarCheckIn(visit, { lat: pos.coords.latitude, lng: pos.coords.longitude }),
      // Permiso negado, sin señal o tiempo agotado: el servidor lo trata como «sin ubicación» y pregunta.
      () => void registrarCheckIn(visit, null),
      { timeout: 10000, enableHighAccuracy: true },
    );
  };

  const handleCancelVisit = (visit: ClientVisit) => {
    setCancelError('');
    setPromptCancelVisit(visit);
  };

  const handleDeleteVisit = (visit: ClientVisit) => {
    setDeleteError('');
    setConfirmDeleteVisit(visit);
  };

  const confirmarEliminarVisita = async () => {
    if (!confirmDeleteVisit) return;
    const visit = confirmDeleteVisit;
    setConfirmDeleteVisit(null);
    try {
      await deleteVisit(visit.id);
      loadVisits();
    } catch {
      setDeleteError('Error al eliminar visita');
    }
  };

  // ---- Lista: filtros, orden, columnas y acciones de cada visita ----
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const columnPrefs = useColumnPreferences('ventas-visitas', COLUMNAS_POR_DEFECTO);
  const columnasVisibles = columnPrefs.visible.filter((k) => columnasElegibles.some((c) => c.key === k));
  const tablaRef = useResizableColumns('ventas-visitas', ['cliente', ...columnasVisibles, 'acciones']);

  // Filtros en la cabecera de cada columna (useColumnFilters). La fecha agendada es un día sin hora: no se corre por zona horaria.
  const cf = useColumnFilters<ClientVisit>(visits, [
    {
      key: 'cliente', etiqueta: 'Cliente', tipo: 'valores',
      getValues: (v) => (v.cliente ? { valor: `c${v.cliente.id}`, etiqueta: v.cliente.name } : { valor: `n${v.clientName}`, etiqueta: v.clientName }),
    },
    { key: 'vendedor', etiqueta: 'Vendedor', tipo: 'valores', vacio: 'Sin vendedor', getValues: (v) => (v.user ? { valor: String(v.user.id), etiqueta: v.user.fullName } : null) },
    { key: 'fecha', etiqueta: 'Fecha agendada', tipo: 'fecha', soloDia: true, getValue: (v) => v.visitDate },
    { key: 'checkin', etiqueta: 'Check-in', tipo: 'valores', orden: Object.keys(ESTADO_CHECKIN), getValues: (v) => { const k = claveCheckIn(v); return { valor: k, etiqueta: ESTADO_CHECKIN[k] }; } },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: Object.keys(ESTADO_VISITA), getValues: (v) => ({ valor: v.status, etiqueta: (ESTADO_VISITA[v.status] ?? ESTADO_VISITA.PLANNED).label }) },
    { key: 'oferta', etiqueta: 'Oferta', tipo: 'numero', formato: (n) => `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`, getValue: (v) => v.quotedAmount },
    { key: 'resultado', etiqueta: 'Resultado', tipo: 'valores', vacio: 'Sin resultado', getValues: (v) => (v.outcome ? { valor: v.outcome, etiqueta: OUTCOME_LABELS[v.outcome] || v.outcome } : null) },
    { key: 'motivo', etiqueta: 'Motivo', tipo: 'valores', vacio: 'Sin motivo', getValues: (v) => (v.cancelMotivo ? { valor: v.cancelMotivo, etiqueta: v.cancelMotivo } : null) },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };

  // Los filtros de columna ya se aplicaron (cf.filas); aquí solo falta el buscador general.
  const filtradas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((v) => {
      const texto = [v.cliente?.name ?? v.clientName, lugarDeVisita(v), v.user?.fullName, v.oportunidad?.title].filter(Boolean).join(' ');
      return sinTildes(texto).includes(q);
    });
  }, [cf.filas, busqueda]);

  const { filas, thProps, ordenDe } = useSortableTable(filtradas, {
    cliente: (v) => v.cliente?.name ?? v.clientName,
    vendedor: (v) => v.user?.fullName,
    fecha: (v) => v.visitDate,
    checkin: (v) => v.checkInTime,
    estado: (v) => ESTADO_VISITA[v.status]?.label,
    oferta: (v) => v.quotedAmount,
    resultado: (v) => (v.outcome ? OUTCOME_LABELS[v.outcome] ?? v.outcome : ''),
    motivo: (v) => v.cancelMotivo ?? '',
  });

  const abrirOferta = (v: ClientVisit) => setShowOfferModal(v);

  // La acción visible de cada fila es el SIGUIENTE PASO de la visita; el resto va en el menú «⋯».
  const accionPrincipal = (v: ClientVisit) => {
    // El check-in lo hace quien visita: gerencia ve el de todos pero no lo registra por otra persona.
    if (v.status === 'PLANNED') {
      if (v.user?.id !== yo?.id) return null;
      const ocupado = checkingInId === v.id;
      return { texto: ocupado ? 'Verificando...' : 'Check-in', icono: <MapPin size={14} />, ocupado, onClick: () => handleCheckIn(v) };
    }
    if (v.status === 'IN_PROGRESS') {
      return { texto: 'Oferta y cierre', icono: <FileText size={14} />, ocupado: false, onClick: () => abrirOferta(v) };
    }
    return null;
  };

  const accionesDeVisita = (v: ClientVisit): RowAction[] => {
    const lista: RowAction[] = [];
    const abierta = v.status === 'PLANNED' || v.status === 'IN_PROGRESS';
    if (v.status === 'PLANNED') {
      lista.push({ label: 'Registrar oferta y cierre', icon: <FileText size={14} />, onClick: () => abrirOferta(v) });
    }
    if (abierta) {
      lista.push({ label: 'Editar la visita', icon: <Pencil size={14} />, onClick: () => setVisitaModal({ visita: v }) });
      lista.push({ label: 'Cancelar la visita', icon: <XCircle size={14} />, danger: true, onClick: () => handleCancelVisit(v) });
    }
    lista.push({ label: 'Eliminar el registro', icon: <Trash2 size={14} />, danger: true, onClick: () => handleDeleteVisit(v) });
    return lista;
  };

  // Valor en texto plano de cada columna, para exportar (la tabla dibuja JSX).
  const valorExportarVisita = (v: ClientVisit, k: string): string | number => {
    switch (k) {
      case 'cliente': return v.cliente?.name ?? v.clientName;
      case 'vendedor': return v.user?.fullName || '';
      case 'fecha': return v.visitDate ? new Date(v.visitDate).toLocaleDateString('es-EC', { timeZone: 'UTC' }) : '';
      case 'checkin': {
        if (!v.checkInTime) return 'Pendiente';
        const hora = new Date(v.checkInTime).toLocaleTimeString('es-EC', { hour: '2-digit', minute: '2-digit' });
        const lugar = { EN_SITIO: 'En el sitio', FUERA_DEL_SITIO: 'Fuera del sitio', SIN_GPS: 'Sin verificar', SIN_UBICACION: 'Sin lugar para comparar' }[v.checkInResult ?? 'SIN_UBICACION'];
        return `${lugar} · ${hora}`;
      }
      case 'estado': return (ESTADO_VISITA[v.status] ?? ESTADO_VISITA.PLANNED).label;
      case 'oferta': return v.commercialOffer ?? '';
      case 'resultado': return v.outcome ? OUTCOME_LABELS[v.outcome] || v.outcome : '';
      case 'motivo': return v.cancelMotivo ?? '';
      case 'lugar': return v.location || '';
      case 'oportunidad': return v.oportunidad ? v.oportunidad.title || `Oportunidad #${v.oportunidad.id}` : '';
      case 'notas': return v.notes || '';
      default: return '';
    }
  };

  const celdaVisita = (k: string, v: ClientVisit) => {
    switch (k) {
      case 'vendedor':
        return v.user?.fullName || '—';
      case 'fecha':
        return v.visitDate ? new Date(v.visitDate).toLocaleDateString('es-EC', { timeZone: 'UTC' }) : '—';
      case 'checkin':
        return <EstadoCheckIn v={v} />;
      case 'estado': {
        const e = ESTADO_VISITA[v.status] ?? ESTADO_VISITA.PLANNED;
        return <span className="status-badge" style={{ background: e.fondo, color: e.texto }}>{e.label}</span>;
      }
      case 'oferta':
        return v.commercialOffer ? (
          <div>
            <div style={{ fontWeight: 500, fontSize: 13 }}>{v.commercialOffer}</div>
            {v.quotedAmount ? <div style={{ fontSize: 12, color: '#2b6cb0', fontWeight: 700 }}>${v.quotedAmount.toFixed(2)}</div> : null}
          </div>
        ) : <span style={{ color: '#a0aec0' }}>—</span>;
      case 'resultado':
        return v.outcome
          ? <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--azul-oscuro)' }}>{OUTCOME_LABELS[v.outcome] || v.outcome}</span>
          : <span style={{ color: '#a0aec0' }}>—</span>;
      case 'motivo':
        return v.cancelMotivo
          ? <span className="truncate" title={v.cancelMotivo} style={{ fontSize: 13, color: '#742a2a' }}>{v.cancelMotivo}</span>
          : <span style={{ color: '#a0aec0' }}>—</span>;
      default:
        return null;
    }
  };

  return (
    <div className="page-container">
      <VentasPageHeader
        title="Visitas"
        description={esGerencia
          ? 'Mira las visitas de campo de todo el equipo (filtra por vendedor en la columna «Vendedor»), su check-in y sus resultados. Cada vendedor registra su llegada y cierra sus visitas.'
          : 'Planifica las visitas de campo, registra tu llegada con el check-in y cierra cada una con su oferta y resultado.'}
        actions={
          <button className="auth-btn" onClick={() => setVisitaModal({ visita: null })}>
            <Plus size={16} /> Nueva visita
          </button>
        }
      />

      <PageTabs
        label="Vista de visitas" value={pestana} onChange={setPestana}
        tabs={[{ key: 'visitas', label: 'Visitas' }, { key: 'semana', label: 'Semana propuesta' }, { key: 'resultados', label: 'Resultados' }]}
      />

      {pestana === 'resultados' ? (
        <ResultadosVisitas />
      ) : pestana === 'semana' ? (
        <PlanSemanaPropuesta onVisitaCreada={loadVisits} />
      ) : (
        <>
      {checkInInfo && (
        <div ref={checkInInfoRef} style={{ background: '#ebf8ff', border: '1px solid #90cdf4', color: '#2b6cb0', borderRadius: '10px', padding: '10px 14px', marginTop: '16px', fontSize: '0.85rem' }}>{checkInInfo}</div>
      )}
      {checkInError && <div ref={checkInErrorRef} className="form-error" style={{ marginTop: '16px' }}>{checkInError}</div>}
      {cancelError && <div ref={cancelErrorRef} className="form-error" style={{ marginTop: '16px' }}>{cancelError}</div>}
      {deleteError && <div ref={deleteErrorRef} className="form-error" style={{ marginTop: '16px' }}>{deleteError}</div>}

      <div className="filter-bar" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por cliente, lugar, vendedor u oportunidad..."
            className="filtro-buscar"
          />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={columnasElegibles}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Cliente"
            onApply={async (keys, fijas) => {
              const guardado = await columnPrefs.set(keys, fijas);
              if (!guardado) showToast('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.', 'error');
            }}
          />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
          <ExportTableButton
            titulo="Visitas"
            columns={columnasExportables}
            defaultKeys={['cliente', ...columnasVisibles]}
            rows={filas}
            getValue={valorExportarVisita}
            historial={(v) => ({ clienteId: v.salesClientId, oportunidadId: v.opportunityId })}
          />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading ? (
          <p style={{ color: '#888', fontSize: 13 }}>Cargando visitas...</p>
        ) : visits.length === 0 ? (
          <div className="empty-state">
            <div style={{ fontSize: 36, marginBottom: 8 }}>📍</div>
            <div>No hay visitas agendadas. Planifica las visitas de tu semana desde «Nueva visita».</div>
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th {...thProps('cliente')} style={{ width: esGerencia ? 190 : 220 }}>Cliente <ColumnFilter cf={cf} col="cliente" orden={ordenDe('cliente')} /></th>
                  {columnasVisibles.map((k) => {
                    const col = columnasElegibles.find((c) => c.key === k)!;
                    return (
                      <th key={k} {...thProps(k)} style={{ width: (esGerencia ? ANCHO_COLUMNA_VISITA_GERENCIA : ANCHO_COLUMNA_VISITA)[k] }}>
                        {col.label} <ColumnFilter cf={cf} col={k} orden={ordenDe(k)} />
                      </th>
                    );
                  })}
                  <th className="col-acciones col-acciones--ancha" style={{ width: 190 }}><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados
                    columnas={columnasVisibles.length + 2}
                    mensaje="No hay visitas que coincidan con los filtros."
                    onLimpiar={hayFiltros ? limpiarTodo : undefined}
                  />
                )}
                {filas.map((v) => {
                  const principal = accionPrincipal(v);
                  return (
                    <tr key={v.id}>
                      <td>
                        {v.cliente ? (
                          <a href="#ficha" className="enlace-tabla" title="Ver la ficha"
                            onClick={(e) => { e.preventDefault(); void abrirFicha(v.cliente!.id); }}>
                            {v.cliente.name}
                          </a>
                        ) : (
                          <div style={{ fontWeight: 600 }}>{v.clientName}</div>
                        )}
                        {lugarDeVisita(v) && (
                          <div className="visita-sub"><MapPin size={12} aria-hidden /> {lugarDeVisita(v)}</div>
                        )}
                        {v.oportunidad && (
                          <div className="visita-sub visita-sub--opp"><Briefcase size={12} aria-hidden /> {v.oportunidad.title || `Oportunidad ${v.oportunidad.id}`}</div>
                        )}
                      </td>
                      {columnasVisibles.map((k) => <td key={k}>{celdaVisita(k, v)}</td>)}
                      <td className="col-acciones col-acciones--ancha">
                        <div className="acciones-iconos" style={{ justifyContent: 'flex-end' }}>
                          {principal && (
                            <button
                              type="button" className="btn-secondary" disabled={principal.ocupado}
                              onClick={principal.onClick}
                              style={{ padding: '4px 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            >
                              {principal.icono} {principal.texto}
                            </button>
                          )}
                          <RowActionsMenu actions={accionesDeVisita(v)} />
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
        </>
      )}

      {/* NUEVA / EDITAR VISITA: cliente del Directorio, oportunidad y ubicación en el mapa */}
      {visitaModal && (
        <VisitaModal
          visita={visitaModal.visita}
          onClose={() => setVisitaModal(null)}
          onSaved={() => { setVisitaModal(null); loadVisits(); }}
        />
      )}

      {/* OFERTA Y CIERRE: productos y servicios del catálogo, oportunidad y propuesta de etapa */}
      {showOfferModal && (
        <VisitaOfertaModal
          visita={showOfferModal}
          onClose={() => setShowOfferModal(null)}
          onDone={(mensaje) => { setShowOfferModal(null); showToast(mensaje, 'success'); loadVisits(); }}
        />
      )}

      {fichaCliente && (
        <ClienteFichaPanel
          client={fichaCliente}
          fields={camposFicha ?? []}
          onClose={() => setFichaCliente(null)}
          onEdit={(c) => { setFichaCliente(null); setEditarCliente(c); }}
        />
      )}

      {editarCliente && (
        <ClienteFormModal
          client={editarCliente}
          fields={camposFicha ?? []}
          onClose={() => setEditarCliente(null)}
          onSaved={() => { setEditarCliente(null); loadVisits(); }}
        />
      )}

      {checkInConfirmar && (
        <ConfirmDialog
          title={checkInConfirmar.aviso.resultado === 'SIN_GPS' ? 'No pudimos leer tu ubicación' : 'Estás lejos del lugar de la visita'}
          message={
            checkInConfirmar.aviso.resultado === 'SIN_GPS' ? (
              <>
                <p style={{ margin: '0 0 8px' }}>
                  El navegador no nos dio tu ubicación. Revisa que hayas permitido la ubicación para esta página.
                </p>
                <p style={{ margin: 0 }}>
                  Si registras el check-in ahora, quedará como <strong>Sin verificar</strong>.
                </p>
              </>
            ) : (
              <>
                <p style={{ margin: '0 0 8px' }}>
                  Estás a <strong>{distanciaLegible(checkInConfirmar.aviso.distanciaM ?? 0)}</strong> del lugar de la visita
                  {checkInConfirmar.aviso.lugar ? <> ({checkInConfirmar.aviso.lugar})</> : null}. Para quedar «En el sitio» hay que estar
                  a menos de {checkInConfirmar.aviso.maximoM} m.
                </p>
                <p style={{ margin: 0 }}>
                  Si registras el check-in ahora, quedará como <strong>Fuera del sitio</strong> y no contará como verificado.
                </p>
              </>
            )
          }
          confirmLabel="Registrar de todos modos"
          cancelLabel="Cancelar"
          danger
          onConfirm={() => {
            const c = checkInConfirmar;
            setCheckInConfirmar(null);
            void registrarCheckIn(c.visit, c.pos, true);
          }}
          onCancel={() => setCheckInConfirmar(null)}
        />
      )}

      {confirmDeleteVisit && (
        <ConfirmDialog
          title="Eliminar visita"
          message={`¿Eliminar la visita a ${confirmDeleteVisit.clientName}?`}
          confirmLabel="Eliminar"
          danger
          onConfirm={confirmarEliminarVisita}
          onCancel={() => setConfirmDeleteVisit(null)}
        />
      )}

      {promptCancelVisit && (
        <VisitaNoCumplidaModal
          visita={promptCancelVisit}
          onClose={() => setPromptCancelVisit(null)}
          onDone={() => { setPromptCancelVisit(null); showToast('La visita quedó cancelada con su motivo.', 'success'); loadVisits(); }}
        />
      )}
    </div>
  );
}
