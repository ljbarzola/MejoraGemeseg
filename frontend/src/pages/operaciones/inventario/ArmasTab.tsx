import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowRightLeft, Ban, ClipboardCheck, Hammer, History, Pencil, ShieldCheck, Wrench } from 'lucide-react';
import { getArmas } from '../../../services/inventario.service';
import type { Arma } from '../../../types/inventario';
import { CATEGORIA_ARMA_LABEL, CLASE_ARMA_LABEL, ESTADO_ARMA_LABEL, ESTADO_MANTENIMIENTO_LABEL, ESTADO_PERMISO_LABEL } from '../../../types/inventario';
import { filtroDeValores } from '../../../utils/columnFilters';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import FiltroTipoEntidad from '../../../components/common/FiltroTipoEntidad';
import { useFiltroPuesto } from '../../../hooks/useTipoEntidad';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import RowActionsMenu, { type RowAction } from '../../../components/common/RowActionsMenu';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import InspeccionEstado from './InspeccionEstado';
import InspeccionLoteModal from './InspeccionLoteModal';
import { MoverArmaModal } from './PuestoModales';
import { InspeccionArmaModal } from './InspeccionArmaForm';
import { AccionArmaModal, ArmaModal, AsignarArmaModal, HistorialArmaModal, MantenimientoArmaModal, type AccionArma } from './ArmaModales';
import { COLOR_ARMA, COLOR_MANTENIMIENTO, COLOR_PERMISO, COLOR_RESULTADO, ETIQUETA_INSPECCION, formatoFecha, mensajeError } from './inventarioUi';

// «No operativa» cuenta como un estado más: un arma disponible que no se puede entregar no debe verse como «Disponible».
const ORDEN_ESTADO = ['DISPONIBLE', 'NO_OPERATIVA', 'ASIGNADA', 'MANTENIMIENTO', 'BAJA'];
/** Disponible en el rastrillo pero sin poder entregarse (permiso o mantenimiento vencido, «no apta»…). */
const disponibleNoOperativa = (a: Arma) => a.estado === 'DISPONIBLE' && a.operativa === false;
const ORDEN_PERMISO = ['VENCIDO', 'POR_VENCER', 'VIGENTE', 'SIN_PERMISO'];
const ORDEN_MANTENIMIENTO = ['VENCIDO', 'POR_VENCER', 'AL_DIA', 'SIN_REGISTRO'];
// Inspección: lo que más urge primero (nunca inspeccionada, vencida…).
const ORDEN_INSPECCION = ['SIN_REGISTRO', 'VENCIDO', 'POR_VENCER', 'AL_DIA'];
const ORDEN_CATEGORIA = ['LETAL', 'LETAL_MOVIL', 'TRAUMATICA', 'FOGUEO'];

// La serie siempre se ve (columna fija); el resto lo elige cada persona con «Columnas».
// Acciones pegadas al contenido de la fila (no flotando al borde derecho); solo en Inventario.
const ACC: CSSProperties = { width: 150, textAlign: 'left' };
const ACC_FILA: CSSProperties = { justifyContent: 'flex-start', flexWrap: 'nowrap' };

const COLUMNAS = [
  { key: 'clase', label: 'Clase' },
  { key: 'estado', label: 'Estado' },
  { key: 'categoria', label: 'Categoría' },
  { key: 'uso', label: 'Se usa para' },
  { key: 'tiene', label: 'La tiene' },
  { key: 'permiso', label: 'Tenencia' },
  { key: 'porte', label: 'Porte' },
  { key: 'inspeccion', label: 'Inspección' },
  { key: 'mantenimiento', label: 'Último mantenimiento' },
  { key: 'origen', label: 'Origen' },
  { key: 'municiones', label: 'Municiones' },
  { key: 'ciudad', label: 'Ciudad' },
  { key: 'revision', label: 'Revisión' },
  { key: 'operativa', label: 'Operativa' },
];
// Ancho de cada columna (en %): sin esto todas se reparten igual y «La tiene» y el estado quedaban cortados.
const ANCHO_COLUMNA: Record<string, string> = { clase: '8%', estado: '12.5%', categoria: '12%', uso: '13%', tiene: '14.5%', permiso: '14.5%', porte: '14%', inspeccion: '14.5%', origen: '13%', mantenimiento: '19%', municiones: '10%', ciudad: '11%', revision: '11%', operativa: '13%' };
// «Operativa» se ve desde el inicio (dice si el arma se puede entregar). «Categoría», «Se usa para» y «Revisión» se agregan con «Columnas».
// Con «Último mantenimiento» (cabecera larga) no caben más a 1530 px sin cortar los títulos.
// La clase (pistola, revólver) va bajo la serie mientras su columna no se vea: así caben las demás a 1280 px sin cortar títulos.
const DEFAULT_VISIBLE = ['estado', 'tiene', 'permiso', 'inspeccion', 'operativa'];

/** Armas por número de serie: quién la tiene, si el permiso está vigente y todo lo que le ha pasado. */
export default function ArmasTab({
  puedeEscribir,
  puestos,
  recarga,
  crearAbierto,
  onCrearCerrado,
  onAviso,
  onCambio,
}: {
  puedeEscribir: boolean;
  puestos: { id: number; texto: string }[];
  recarga: number;
  crearAbierto: boolean;
  onCrearCerrado: () => void;
  /** Mensaje verde de éxito que muestra la pantalla («Asignada: …»). */
  onAviso: (texto: string) => void;
  onCambio: () => void;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const columnPrefs = useColumnPreferences('op-inventario-armas3', DEFAULT_VISIBLE);
  // Los anchos guardados se ligan a la clave de cada columna (no a su posición): las columnas se pueden quitar y poner.
  const tablaRef = useResizableColumns('op-inventario-armas3', ['serie', ...columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k))]);
  const [armas, setArmas] = useState<Arma[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [editando, setEditando] = useState<Arma | null>(null);
  const [asignando, setAsignando] = useState<Arma | null>(null);
  const [accion, setAccion] = useState<{ arma: Arma; tipo: AccionArma } | null>(null);
  const [historial, setHistorial] = useState<Arma | null>(null);
  const [inspeccionando, setInspeccionando] = useState<Arma | null>(null);
  const [mantenimiento, setMantenimiento] = useState<{ arma: Arma; modo: 'REGISTRO' | 'VUELTA' } | null>(null);
  const [moviendo, setMoviendo] = useState<Arma | null>(null);
  const [inspeccionLote, setInspeccionLote] = useState(false);

  const cargar = () => {
    setLoading(true);
    getArmas()
      .then((a) => { setArmas(a); setError(''); })
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar las armas.')))
      .finally(() => setLoading(false));
  };
  useEffect(cargar, [recarga]);

  const porTipo = useFiltroPuesto();
  const delTipo = porTipo.tipo ? armas.filter((a) => porTipo.coincide(a.puestoId)) : armas;
  const cf = useColumnFilters<Arma>(delTipo, [
    { key: 'serie', etiqueta: 'Serie', tipo: 'texto', getValue: (a) => `${a.serie} ${a.marca ?? ''} ${a.modelo ?? ''}` },
    { key: 'clase', etiqueta: 'Clase', tipo: 'valores', getValues: (a) => ({ valor: a.clase, etiqueta: CLASE_ARMA_LABEL[a.clase] }) },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ORDEN_ESTADO,
      getValues: (a) => (disponibleNoOperativa(a) ? { valor: 'NO_OPERATIVA', etiqueta: 'No operativa' } : { valor: a.estado, etiqueta: ESTADO_ARMA_LABEL[a.estado] }),
    },
    {
      key: 'categoria', etiqueta: 'Categoría', tipo: 'valores', orden: ORDEN_CATEGORIA, vacio: 'Sin categoría',
      getValues: (a) => (a.categoria ? { valor: a.categoria, etiqueta: CATEGORIA_ARMA_LABEL[a.categoria] } : null),
    },
    { key: 'uso', etiqueta: 'Se usa para', tipo: 'valores', vacio: 'Sin uso indicado', getValues: (a) => (a.uso ? { valor: a.uso, etiqueta: a.uso } : null) },
    { key: 'tiene', etiqueta: 'La tiene', tipo: 'texto', getValue: (a) => `${a.guardiaNombre ?? ''} ${a.puestoNombre ?? ''}` },
    { key: 'permiso', etiqueta: 'Tenencia', tipo: 'valores', orden: ORDEN_PERMISO, getValues: (a) => ({ valor: a.permiso, etiqueta: ESTADO_PERMISO_LABEL[a.permiso] }) },
    { key: 'porte', etiqueta: 'Porte', tipo: 'valores', orden: ORDEN_PERMISO, getValues: (a) => ({ valor: a.permisoPorte, etiqueta: ESTADO_PERMISO_LABEL[a.permisoPorte] }) },
    {
      key: 'inspeccion', etiqueta: 'Inspección', tipo: 'valores', orden: ORDEN_INSPECCION,
      getValues: (a) => (a.estado === 'BAJA' ? null : { valor: a.inspeccion, etiqueta: a.inspeccion === 'SIN_REGISTRO' ? 'Nunca inspeccionada' : ETIQUETA_INSPECCION[a.inspeccion] }),
      vacio: 'De baja',
    },
    { key: 'origen', etiqueta: 'Origen', tipo: 'valores', vacio: 'Sin indicar', getValues: (a) => (a.origen ? { valor: a.origen, etiqueta: a.origen } : null) },
    {
      key: 'mantenimiento', etiqueta: 'Último mantenimiento', tipo: 'valores', orden: ORDEN_MANTENIMIENTO,
      getValues: (a) => ({ valor: a.mantenimiento, etiqueta: ESTADO_MANTENIMIENTO_LABEL[a.mantenimiento] }),
    },
    { key: 'municiones', etiqueta: 'Municiones', tipo: 'numero', getValue: (a) => a.municiones },
    { key: 'ciudad', etiqueta: 'Ciudad', tipo: 'valores', vacio: 'Sin ciudad', getValues: (a) => (a.ciudad ? { valor: a.ciudad, etiqueta: a.ciudad } : null) },
    {
      key: 'revision', etiqueta: 'Revisión', tipo: 'valores', orden: ['SI', 'NO'],
      getValues: (a) => (a.requiereCorreccion ? { valor: 'SI', etiqueta: 'Por corregir' } : { valor: 'NO', etiqueta: 'Sin observación' }),
    },
    {
      key: 'operativa', etiqueta: 'Operativa', tipo: 'valores', orden: ['NO', 'SI', 'BAJA'],
      getValues: (a) => (a.operativa == null ? { valor: 'BAJA', etiqueta: 'De baja' } : a.operativa ? { valor: 'SI', etiqueta: 'Operativa' } : { valor: 'NO', etiqueta: 'No operativa' }),
    },
  ]);

  // Enlaces desde el Resumen y la franja del rastrillo: ?filtro=noOperativas | rastrillo | inspeccionPendiente dejan la tabla filtrada.
  useEffect(() => {
    const f = searchParams.get('filtro');
    if (f !== 'noOperativas' && f !== 'rastrillo' && f !== 'rastrilloFuera' && f !== 'inspeccionPendiente' && f !== 'asignadas') return;
    cf.fijarVarios(
      f === 'noOperativas' ? { operativa: filtroDeValores(['NO']) } : f === 'rastrillo' ? { estado: filtroDeValores(['DISPONIBLE']) } : f === 'rastrilloFuera' ? { estado: filtroDeValores(['NO_OPERATIVA', 'MANTENIMIENTO']) } : f === 'asignadas' ? { estado: filtroDeValores(['ASIGNADA']) } : { inspeccion: filtroDeValores(['SIN_REGISTRO', 'VENCIDO']) },
    );
    const next = new URLSearchParams(searchParams);
    next.delete('filtro');
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const q = search.trim().toLowerCase();
  const filas = cf.filas.filter(
    (a) => !q || `${a.serie} ${a.marca ?? ''} ${a.modelo ?? ''} ${a.guardiaNombre ?? ''} ${a.puestoNombre ?? ''} ${a.ciudad ?? ''} ${a.uso ?? ''}`.toLowerCase().includes(q),
  );
  const hayFiltros = !!search || cf.hayFiltros;
  const limpiar = () => { setSearch(''); cf.limpiar(); };

  const columnasVisibles = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
  const etiqueta = (k: string) => COLUMNAS.find((c) => c.key === k)?.label ?? k;

  const terminado = (aviso?: string) => {
    setEditando(null);
    setAsignando(null);
    setAccion(null);
    setMantenimiento(null);
    setInspeccionando(null);
    setMoviendo(null);
    setInspeccionLote(false);
    onCrearCerrado();
    cargar();
    onCambio();
    if (aviso) onAviso(aviso);
  };

  // Una acción principal por fila según el estado del arma, y el resto en el menú ⋯ (sin repetir la principal):
  // en el rastrillo y operativa → Asignar · asignada → Devolver · en mantenimiento → Recibir · no operativa, de baja o solo lectura → Ver ficha.
  type Principal = 'ASIGNAR' | 'DEVOLVER' | 'RECIBIR' | 'FICHA';
  const principal = (a: Arma): Principal => {
    if (!puedeEscribir) return 'FICHA';
    if (a.estado === 'DISPONIBLE') return a.operativa === false ? 'FICHA' : 'ASIGNAR';
    if (a.estado === 'ASIGNADA') return 'DEVOLVER';
    if (a.estado === 'MANTENIMIENTO') return 'RECIBIR';
    return 'FICHA';
  };
  const accionRapida = (a: Arma) => {
    const boton = { type: 'button' as const, className: 'btn-secondary', style: { padding: '6px 10px', fontSize: '0.8rem', fontWeight: 600, whiteSpace: 'nowrap' as const } };
    switch (principal(a)) {
      case 'ASIGNAR':
        return <button {...boton} title="Entregar el arma a un guardia o a un puesto" onClick={() => setAsignando(a)}>Asignar</button>;
      case 'DEVOLVER':
        return <button {...boton} title="Recibirla de vuelta en el rastrillo y revisarla" onClick={() => setAccion({ arma: a, tipo: 'DEVOLVER' })}>Devolver</button>;
      case 'RECIBIR':
        return <button {...boton} title="Volvió del mantenimiento: anota qué se le hizo y queda disponible" onClick={() => setMantenimiento({ arma: a, modo: 'VUELTA' })}>Recibir</button>;
      default:
        return (
          <button {...boton} title={a.operativa === false && a.estado === 'DISPONIBLE' ? `No se puede entregar: ${a.motivosNoOperativa.join(', ').toLowerCase()}` : 'Ver la ficha y el historial del arma'} onClick={() => setHistorial(a)}>
            Ver ficha
          </button>
        );
    }
  };

  // Etiquetas cortas y sin explicaciones (Leidy, 2026-12-15): lo frecuente va en el botón de la fila; aquí, lo ocasional.
  const accionesMenu = (a: Arma): RowAction[] => [
    ...(principal(a) !== 'FICHA' ? [{ label: 'Ver ficha', icon: <History size={14} />, onClick: () => setHistorial(a) }] : []),
    ...(puedeEscribir && a.estado !== 'BAJA'
      ? [
          { label: 'Inspeccionar', icon: <ShieldCheck size={14} />, onClick: () => setInspeccionando(a) },
          { label: 'Registrar mantenimiento', icon: <Wrench size={14} />, onClick: () => setMantenimiento({ arma: a, modo: 'REGISTRO' }) },
          ...(a.estado === 'ASIGNADA' ? [{ label: 'Mover', icon: <ArrowRightLeft size={14} />, onClick: () => setMoviendo(a) }] : []),
          ...(a.estado === 'DISPONIBLE' ? [{ label: 'Enviar a mantenimiento', icon: <Hammer size={14} />, onClick: () => setAccion({ arma: a, tipo: 'MANTENIMIENTO' }) }] : []),
          { label: 'Editar', icon: <Pencil size={14} />, onClick: () => setEditando(a) },
          // Un arma asignada primero se devuelve; las demás se pueden dar de baja.
          ...(a.estado !== 'ASIGNADA' ? [{ label: 'Dar de baja', icon: <Ban size={14} />, danger: true, onClick: () => setAccion({ arma: a, tipo: 'BAJA' as AccionArma }) }] : []),
        ]
      : []),
  ];

  const celda = (k: string, a: Arma) => {
    switch (k) {
      case 'clase':
        return CLASE_ARMA_LABEL[a.clase];
      case 'estado':
        if (disponibleNoOperativa(a))
          return (
            <div title={a.motivosNoOperativa.join(', ')}>
              <span className="status-badge" style={{ background: '#fed7d7', color: '#c53030' }}>No operativa</span>
              <div style={{ fontSize: '0.75rem', color: '#718096', marginTop: 2 }}>{a.motivosNoOperativa.join(' · ')}</div>
            </div>
          );
        return (
          <>
            <span className="status-badge" style={{ background: COLOR_ARMA[a.estado].bg, color: COLOR_ARMA[a.estado].fg }}>{ESTADO_ARMA_LABEL[a.estado]}</span>
            {/* «No operativa» se repite aquí solo si la columna «Operativa» está oculta. */}
            {a.operativa === false && !columnasVisibles.includes('operativa') && (
              <div style={{ marginTop: 3 }}>
                <span className="status-badge" title={a.motivosNoOperativa.join(', ')} style={{ background: '#fed7d7', color: '#c53030', fontSize: '0.68rem' }}>No operativa</span>
              </div>
            )}
          </>
        );
      case 'categoria':
        return a.categoria ? CATEGORIA_ARMA_LABEL[a.categoria] : '—';
      case 'uso':
        return a.uso ?? '—';
      case 'tiene':
        return (
          <div style={{ fontSize: '0.85rem' }}>
            {a.estado === 'ASIGNADA' ? (
              <>
                {/* Quien la tiene va en tinta (guardia o, si no hay guardia, el puesto); el puesto del guardia, debajo y en gris. */}
                <div>{a.guardiaNombre || a.puestoNombre}</div>
                {a.guardiaNombre && a.puestoNombre && <div style={{ color: '#718096', fontSize: '0.78rem' }}>{a.puestoNombre}</div>}
              </>
            ) : '—'}
          </div>
        );
      case 'permiso':
        return (
          <>
            <span className="status-badge" title={ESTADO_PERMISO_LABEL[a.permiso]} style={{ background: COLOR_PERMISO[a.permiso].bg, color: COLOR_PERMISO[a.permiso].fg }}>{a.permiso === 'SIN_PERMISO' ? 'Sin registro' : ESTADO_PERMISO_LABEL[a.permiso]}</span>
            {a.permisoVence && (
              <div style={{ fontSize: '0.75rem', color: '#718096', marginTop: 2 }}>
                {formatoFecha(a.permisoVence)}
                {a.diasParaVencer != null && a.permiso === 'POR_VENCER' && ` · faltan ${a.diasParaVencer} día${a.diasParaVencer === 1 ? '' : 's'}`}
              </div>
            )}
          </>
        );
      case 'porte':
        return a.permisoPorteVence || a.permisoPorteNumero ? (
          <>
            <span className="status-badge" style={{ background: COLOR_PERMISO[a.permisoPorte].bg, color: COLOR_PERMISO[a.permisoPorte].fg }}>{a.permisoPorte === 'SIN_PERMISO' ? 'Sin fecha' : ESTADO_PERMISO_LABEL[a.permisoPorte]}</span>
            {a.permisoPorteVence && <div style={{ fontSize: '0.75rem', color: '#718096', marginTop: 2 }}>{formatoFecha(a.permisoPorteVence)}</div>}
          </>
        ) : '—';
      case 'inspeccion':
        return <InspeccionEstado arma={a} onInspeccionar={puedeEscribir && a.estado !== 'BAJA' ? () => setInspeccionando(a) : undefined} />;
      case 'origen':
        return a.origen ?? '—';
      case 'mantenimiento': {
        if (!a.ultimoMantenimiento) return '—';
        const c = COLOR_MANTENIMIENTO[a.mantenimiento];
        const dias = a.diasParaMantenimiento;
        return (
          <>
            <span style={{ fontWeight: 700, color: a.mantenimiento === 'AL_DIA' ? undefined : c.fg }}>{formatoFecha(a.ultimoMantenimiento)}</span>
            <div style={{ marginTop: 3, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              <span className="status-badge" style={{ background: c.bg, color: c.fg }}>{ESTADO_MANTENIMIENTO_LABEL[a.mantenimiento]}</span>
              {a.ultimoResultadoMantenimiento === 'NO_APTA' && (
                <span className="status-badge" title="El último mantenimiento salió «No apta, requiere reparación»" style={{ background: COLOR_RESULTADO.NO_APTA.bg, color: COLOR_RESULTADO.NO_APTA.fg }}>No apta</span>
              )}
            </div>
            {a.mantenimiento !== 'AL_DIA' && dias != null && (
              <div style={{ fontSize: '0.75rem', color: c.fg, marginTop: 2 }}>
                {a.mantenimiento === 'VENCIDO' ? `Vencido hace ${-dias} día${dias === -1 ? '' : 's'}` : `Faltan ${dias} día${dias === 1 ? '' : 's'}`}
              </div>
            )}
          </>
        );
      }
      case 'municiones':
        return a.municiones ?? '—';
      case 'ciudad':
        return a.ciudad ?? '—';
      case 'operativa':
        return a.operativa == null ? '—' : a.operativa ? (
          <span className="status-badge" style={{ background: '#c6f6d5', color: '#276749' }}>Operativa</span>
        ) : (
          <div title={a.motivosNoOperativa.join(', ')}>
            <span className="status-badge" style={{ background: '#fed7d7', color: '#c53030' }}>No operativa</span>
            <div style={{ fontSize: '0.75rem', color: '#718096', marginTop: 2 }}>{a.motivosNoOperativa.join(' · ')}</div>
          </div>
        );
      case 'revision':
        return a.requiereCorreccion ? (
          <div title={a.notas ?? undefined}>
            <span className="status-badge" style={{ background: '#feebc8', color: '#c05621', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <AlertTriangle size={12} /> Por corregir
            </span>
            {a.notas && (
              <div style={{ fontSize: '0.75rem', color: '#718096', marginTop: 2, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                {a.notas}
              </div>
            )}
          </div>
        ) : '—';
      default:
        return null;
    }
  };

  return (
    <>
      {error && <div className="form-error" style={{ marginBottom: 16 }}>{error}</div>}

      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por serie, marca, guardia, puesto o ciudad..."
            style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' }}
          />
          <FiltroTipoEntidad value={porTipo.tipo} onChange={porTipo.setTipo} />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Serie"
            onApply={async (keys, fijas) => {
              const guardado = await columnPrefs.set(keys, fijas);
              if (!guardado) setError('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.');
            }}
          />
          {puedeEscribir && (
            <button type="button" className="btn-secondary" onClick={() => setInspeccionLote(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} title="Anotar de una vez la inspección de varias armas revisadas juntas">
              <ClipboardCheck size={15} /> Inspeccionar varias
            </button>
          )}
          <ClearFiltersButton onClear={limpiar} disabled={!hayFiltros} />
        </div>
      </div>
      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando armas...</div>
        ) : armas.length === 0 ? (
          <div className="empty-state">Todavía no hay armas registradas.</div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table inv-tabla" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: '14.5%' }}>Serie <ColumnFilter cf={cf} col="serie" orden={cf.ordenDe('serie')} /></th>
                  {columnasVisibles.map((k) => (
                    <th key={k} style={{ width: ANCHO_COLUMNA[k] }}>{etiqueta(k)} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} /></th>
                  ))}
                  <th className="col-acciones col-acciones--ancha" style={ACC} title="Acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados columnas={columnasVisibles.length + 2} mensaje="No hay armas que coincidan con los filtros." onLimpiar={hayFiltros ? limpiar : undefined} />
                )}
                {filas.map((a) => (
                  <tr key={a.id} style={a.estado === 'BAJA' ? { opacity: 0.55 } : undefined}>
                    <td>
                      <span style={{ fontFamily: 'monospace', fontWeight: 700, whiteSpace: 'nowrap' }}>{a.serie}</span>
                      <div style={{ fontSize: '0.78rem', color: '#718096', overflowWrap: 'anywhere' }}>{[!columnasVisibles.includes('clase') && CLASE_ARMA_LABEL[a.clase], a.marca, a.modelo, a.calibre].filter(Boolean).join(' · ') || '—'}</div>
                    </td>
                    {columnasVisibles.map((k) => <td key={k}>{celda(k, a)}</td>)}
                    <td className="col-acciones col-acciones--ancha" style={ACC}>
                      <div className="acciones-iconos" style={ACC_FILA}>
                        {accionRapida(a)}
                        <RowActionsMenu actions={accionesMenu(a)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {(crearAbierto || editando) && <ArmaModal arma={editando} onClose={() => { setEditando(null); onCrearCerrado(); }} onSaved={terminado} />}
      {moviendo && <MoverArmaModal arma={moviendo} onClose={() => setMoviendo(null)} onSaved={terminado} />}
      {inspeccionLote && (
        <InspeccionLoteModal
          armas={armas.filter((a) => a.estado !== 'BAJA').map((a) => ({ id: a.id, serie: a.serie, clase: a.clase, tiene: a.estado === 'ASIGNADA' ? [a.guardiaNombre, a.puestoNombre].filter(Boolean).join(' · ') : 'En el rastrillo', dias: a.diasDesdeRevision, estado: a.inspeccion }))}
          onClose={() => setInspeccionLote(false)}
          onSaved={terminado}
        />
      )}
      {asignando && <AsignarArmaModal arma={asignando} puestos={puestos} onClose={() => setAsignando(null)} onSaved={terminado} />}
      {accion && <AccionArmaModal arma={accion.arma} accion={accion.tipo} onClose={() => setAccion(null)} onSaved={terminado} />}
      {inspeccionando && <InspeccionArmaModal arma={inspeccionando} onClose={() => setInspeccionando(null)} onSaved={terminado} />}
      {mantenimiento && <MantenimientoArmaModal arma={mantenimiento.arma} modo={mantenimiento.modo} onClose={() => setMantenimiento(null)} onSaved={terminado} />}
      {historial && <HistorialArmaModal arma={historial} puedeEscribir={puedeEscribir} onClose={() => setHistorial(null)} onCambio={() => { cargar(); onCambio(); }} />}
    </>
  );
}
