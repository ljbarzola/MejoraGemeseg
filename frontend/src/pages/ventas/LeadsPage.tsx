import { conUnidad } from '../../utils/plural';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Plus, UserPlus, UserMinus, XCircle, ClipboardList, ArrowRightCircle, MessageCircle, Link2, Copy, Maximize2 } from 'lucide-react';
import ClicsWhatsappModal from '../../components/ventas/ClicsWhatsappModal';
import LlegoWhatsappModal from '../../components/ventas/LlegoWhatsappModal';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ExportTableButton from '../../components/common/ExportTableButton';
import ErrorBanner from '../../components/common/ErrorBanner';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import MotivoCierreModal from '../../components/ventas/MotivoCierreModal';
import ConvertirLeadModal from '../../components/ventas/ConvertirLeadModal';
import VentasPageHeader from '../../components/ventas/VentasPageHeader';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useSortableTable } from '../../hooks/useSortableTable';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useToast } from '../../contexts/ToastContext';
import { getUser } from '../../services/auth.service';
import {
  getLeadsEntrantes,
  createLeadEntrante,
  getReferidoresLead,
  updateLeadEntrante,
  tomarLeadEntrante,
  soltarLeadEntrante,
  descartarLeadEntrante,
  enlazarCodigoWhatsapp,
  getServicios,
  MOTIVO_CONTACTO_LABEL,
  type CanalLeadDef,
  type LeadEntrante,
  type MotivoContacto,
  type SalesServicio,
} from '../../services/ventas.service';
import { useCanalesLead } from '../../hooks/useCanalesLead';
import FlujoComercialPasos from '../../components/ventas/FlujoComercialPasos';
import { diaCortoEcuador } from '../../utils/rangoFechas';
import { filtroDeValores } from '../../utils/columnFilters';
import { ESTADOS_LEAD_PENDIENTES, filtrosDeUrlLeads } from '../../utils/ventasFiltrosUrl';

// Columnas elegibles (además de Contacto y Acciones, que son fijas). Las
// últimas son datos propios de cada fuente (campaña, gclid, landing, quién
// refirió): al filtrar por una fuente se muestran solas las que ella usa.
const COLUMNAS_LEAD = [
  { key: 'mensaje', label: 'Mensaje' },
  { key: 'canal', label: 'Fuente' },
  { key: 'motivo', label: 'Tipo de contacto' },
  { key: 'estado', label: 'Estado' },
  { key: 'responsable', label: 'Responsable' },
  { key: 'llego', label: 'Llegó' },
  { key: 'campana', label: 'Campaña' },
  { key: 'servicio', label: 'Servicio pedido' },
  { key: 'landing', label: 'Landing' },
  { key: 'gclid', label: 'gclid (Google)' },
  // GMS-WA-XXXXXX: el mismo código sigue al cliente desde el clic en la landing hasta la venta.
  { key: 'codigo', label: 'Código WhatsApp' },
  { key: 'referidoPor', label: 'Referido por' },
  { key: 'consentimiento', label: 'Consentimiento de datos' },
  // Solo tiene dato en los descartados. Se muestra sola al filtrar por ella (p. ej. desde el Dashboard).
  { key: 'motivoDescarte', label: 'Motivo del descarte' },
];
const COLUMNAS_LEAD_POR_DEFECTO = ['mensaje', 'canal', 'motivo', 'estado', 'responsable', 'llego'];
// Lo que se puede exportar: las columnas de la tabla, el contacto desglosado y la fecha completa.
const COLUMNAS_EXPORTAR_LEAD = [
  { key: 'contacto', label: 'Nombre' },
  { key: 'empresa', label: 'Empresa' },
  { key: 'correo', label: 'Correo' },
  { key: 'telefono', label: 'Teléfono' },
  ...COLUMNAS_LEAD,
];
const ANCHO_COLUMNA_LEAD: Record<string, number> = {
  mensaje: 220, canal: 130, motivo: 170, estado: 150, responsable: 140, llego: 110, campana: 150, servicio: 150,
  landing: 150, gclid: 170, codigo: 150, referidoPor: 150, consentimiento: 150, motivoDescarte: 160,
};
// Qué columna corresponde a cada dato propio de una fuente.
const COLUMNA_DE_CAMPO: Record<string, string> = {
  campaign: 'campana', gclid: 'gclid', landing: 'landing', referidoPor: 'referidoPor',
};

const extraTexto = (l: LeadEntrante, clave: string): string => {
  const v = (l.extra as Record<string, unknown> | null | undefined)?.[clave];
  return typeof v === 'string' ? v : '';
};

// Quién lo refirió (solo tiene sentido si la fuente es «Referido»).
const referidorDe = (l: LeadEntrante): string => (l.channel === 'REFERIDO' ? extraTexto(l, 'referidoPor') : '');

const ESTADO_LABEL: Record<LeadEntrante['status'], string> = {
  NUEVO: 'Sin procesar',
  EN_SEGUIMIENTO: 'Contactado',
  // «Convertido» queda para Google Ads (cuando la oportunidad se acepta); aquí
  // solo significa que el lead ya pasó a una oportunidad.
  CONVERTIDO: 'Pasó a oportunidad',
  DESCARTADO: 'Descartado',
};
// Días desde que llegó sin que nadie lo atienda (solo marca, no descarta nada).
const DIAS_SIN_ATENDER = 2;
const diasDesde = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);

const ESTADO_COLOR: Record<LeadEntrante['status'], string> = {
  NUEVO: '#2b6cb0',
  EN_SEGUIMIENTO: '#d97706',
  CONVERTIDO: '#2f855a',
  DESCARTADO: '#a0aec0',
};

// Bandeja de Leads: contactos entrantes sin calificar (formulario web, Google
// Ads, correo, ingreso manual). A la web también escriben postulantes,
// proveedores y spam: cada contacto se clasifica, y solo uno de servicio se
// pasa a oportunidad (la persona queda como prospecto hasta que acepte). Un
// cliente nunca vuelve a ser lead.
export default function LeadsPage() {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const usuario = getUser();
  const { canales, etiquetaCanal } = useCanalesLead();
  const [leads, setLeads] = useState<LeadEntrante[]>([]);
  const [servicios, setServicios] = useState<SalesServicio[]>([]);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  // Los filtros viven en la cabecera de cada columna (useColumnFilters). Abre mostrando solo los pendientes
  // (sin procesar y contactados): se ve como el chip «Estado» y se cambia o se quita desde ahí.
  const cf = useColumnFilters<LeadEntrante>(leads, [
    { key: 'contacto', etiqueta: 'Contacto', tipo: 'texto', getValue: (l) => [l.name, l.companyName, l.email, l.phone].filter(Boolean).join(' ') },
    { key: 'mensaje', etiqueta: 'Mensaje', tipo: 'texto', getValue: (l) => l.message },
    { key: 'canal', etiqueta: 'Fuente', tipo: 'valores', orden: canales.map((c) => c.key), getValues: (l) => ({ valor: l.channel, etiqueta: etiquetaCanal(l.channel) }) },
    {
      key: 'motivo', etiqueta: 'Tipo de contacto', tipo: 'valores', vacio: 'Sin clasificar', orden: Object.keys(MOTIVO_CONTACTO_LABEL),
      getValues: (l) => (l.contactReason ? { valor: l.contactReason, etiqueta: MOTIVO_CONTACTO_LABEL[l.contactReason] } : null),
    },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: Object.keys(ESTADO_LABEL), etiquetasConocidas: ESTADO_LABEL, getValues: (l) => ({ valor: l.status, etiqueta: ESTADO_LABEL[l.status] }) },
    {
      key: 'responsable', etiqueta: 'Responsable', tipo: 'valores', vacio: 'Sin asignar',
      getValues: (l) => (l.assignedUserId ? { valor: String(l.assignedUserId), etiqueta: l.assignedUserName || `Usuario ${l.assignedUserId}` } : null),
    },
    { key: 'llego', etiqueta: 'Llegó', tipo: 'fecha', getValue: (l) => l.createdAt },
    { key: 'campana', etiqueta: 'Campaña', tipo: 'valores', vacio: 'Sin campaña', getValues: (l) => l.campaign },
    { key: 'servicio', etiqueta: 'Servicio pedido', tipo: 'valores', vacio: 'Sin dato', getValues: (l) => extraTexto(l, 'servicio') },
    { key: 'landing', etiqueta: 'Landing', tipo: 'valores', vacio: 'Sin dato', getValues: (l) => extraTexto(l, 'landing') },
    { key: 'gclid', etiqueta: 'gclid', tipo: 'texto', getValue: (l) => extraTexto(l, 'gclid') },
    { key: 'codigo', etiqueta: 'Código WhatsApp', tipo: 'texto', getValue: (l) => extraTexto(l, 'trackingId') },
    { key: 'referidoPor', etiqueta: 'Referido por', tipo: 'valores', vacio: 'Nadie', getValues: (l) => extraTexto(l, 'referidoPor') },
    {
      key: 'consentimiento', etiqueta: 'Consentimiento', tipo: 'valores', vacio: 'Sin dato',
      getValues: (l) => { const c = extraTexto(l, 'consentimiento'); return c ? { valor: c, etiqueta: c === 'SI' ? 'Sí' : 'No consta' } : null; },
    },
    { key: 'motivoDescarte', etiqueta: 'Motivo del descarte', tipo: 'valores', vacio: 'Sin motivo', getValues: (l) => l.motivoDescarte },
  ], { inicial: { estado: filtroDeValores(ESTADOS_LEAD_PENDIENTES) } });

  const [searchParams, setSearchParams] = useSearchParams();
  const { fijarVarios } = cf;
  useEffect(() => {
    // Llegan del Dashboard («Motivos de pérdida», tarjetas…): ?estado=DESCARTADO&motivoDescarte=…&responsable=mine|<id>
    // &desde=&hasta=. Cada uno se vuelve el filtro de su columna y queda a la vista como chip.
    // ?q=GMS-WA-XXXXXX: «Ver posible cliente» de la lista de clics de WhatsApp. Se busca ese código con los filtros
    // limpios (el posible cliente puede estar descartado o convertido y el filtro de estado lo ocultaría).
    const q = searchParams.get('q');
    if (q) { cf.limpiar(); setBusqueda(q); }
    const filtros = filtrosDeUrlLeads(searchParams, usuario?.id);
    fijarVarios(filtros);
    // ?nuevo=1: «Nueva oportunidad» manda aquí a quien apenas escribió y todavía no es oportunidad.
    if (searchParams.get('nuevo') === '1') setNuevo(true);
    if (Object.keys(filtros).length > 0 || searchParams.get('nuevo') || q) setSearchParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- usuario no cambia mientras la pantalla está abierta.
  }, [searchParams, setSearchParams, fijarVarios]);
  const [nuevo, setNuevo] = useState(false);
  const [convirtiendo, setConvirtiendo] = useState<LeadEntrante | null>(null);
  const [descartando, setDescartando] = useState<LeadEntrante | null>(null);
  const [enlazando, setEnlazando] = useState<LeadEntrante | null>(null);
  const [llegoWhatsapp, setLlegoWhatsapp] = useState(false);
  const [verClics, setVerClics] = useState(false);
  // Posible cliente abierto en la ventana de detalle (mensaje completo y todos sus datos).
  const [detalle, setDetalle] = useState<LeadEntrante | null>(null);
  // Columnas que cada persona elige ver (preferencia en su cuenta).
  const columnPrefs = useColumnPreferences('ventas-leads', COLUMNAS_LEAD_POR_DEFECTO);
  // Al filtrar por una fuente se suman las columnas con los datos propios de
  // esa fuente (p. ej. gclid en Google Ads), aunque no las haya elegido.
  const columnasVisiblesLead = useMemo(() => {
    const elegidas = columnPrefs.visible.filter((k) => COLUMNAS_LEAD.some((c) => c.key === k));
    const filtroCanal = cf.filtro('canal');
    const canal = filtroCanal?.tipo === 'valores' && filtroCanal.incluir.length === 1 ? filtroCanal.incluir[0] : '';
    const propias = (canales.find((c) => c.key === canal)?.campos ?? [])
      .map((c) => COLUMNA_DE_CAMPO[c.key])
      .filter((k): k is string => !!k && !elegidas.includes(k));
    // Filtrar por «Motivo del descarte» muestra esa columna aunque no se haya elegido.
    if (cf.filtro('motivoDescarte') && !elegidas.includes('motivoDescarte')) propias.push('motivoDescarte');
    return [...elegidas, ...propias];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- cf.filtro lee los filtros de ese momento; se recalcula cuando cambian.
  }, [columnPrefs.visible, canales, cf.filtros]);
  const tablaRef = useResizableColumns('ventas-leads', ['contacto', ...columnasVisiblesLead, 'acciones']);

  const cargar = async () => {
    try {
      const [ls, ss] = await Promise.all([getLeadsEntrantes(), getServicios()]);
      setLeads(ls);
      setServicios(ss);
    } catch (err: any) {
      showToast(err?.response?.data?.message || 'No se pudieron cargar los posibles clientes', 'error');
    } finally {
      setCargando(false);
    }
  };
  useEffect(() => { cargar(); }, []);

  // Los filtros de columna ya se aplicaron (cf.filas); aquí solo falta el buscador general.
  const filtrados = useMemo(() => {
    const q = busqueda.toLowerCase().trim();
    if (!q) return cf.filas;
    return cf.filas.filter((l) => (
      l.name.toLowerCase().includes(q) ||
      (l.email || '').toLowerCase().includes(q) ||
      (l.phone || '').includes(q) ||
      (l.companyName || '').toLowerCase().includes(q) ||
      referidorDe(l).toLowerCase().includes(q) ||
      (l.message || '').toLowerCase().includes(q) ||
      extraTexto(l, 'trackingId').toLowerCase().includes(q)
    ));
  }, [cf.filas, busqueda]);

  const { filas, thProps, ordenDe } = useSortableTable(
    filtrados,
    {
      contacto: (l) => l.name,
      canal: (l) => [etiquetaCanal(l.channel), referidorDe(l)].filter(Boolean).join(' · '),
      motivo: (l) => (l.contactReason ? MOTIVO_CONTACTO_LABEL[l.contactReason] : ''),
      estado: (l) => ESTADO_LABEL[l.status],
      responsable: (l) => l.assignedUserName,
      llego: (l) => l.createdAt,
      mensaje: (l) => l.message,
      campana: (l) => l.campaign,
      servicio: (l) => extraTexto(l, 'servicio'),
      landing: (l) => extraTexto(l, 'landing'),
      gclid: (l) => extraTexto(l, 'gclid'),
      codigo: (l) => extraTexto(l, 'trackingId'),
      referidoPor: (l) => extraTexto(l, 'referidoPor'),
      consentimiento: (l) => extraTexto(l, 'consentimiento'),
      motivoDescarte: (l) => l.motivoDescarte,
    },
    'llego',
    'desc',
  );

  const celdaLead = (key: string, l: LeadEntrante): ReactNode => {
    switch (key) {
      case 'mensaje':
        // El mensaje se recorta a 3 líneas: con un clic se abre completo en una ventana.
        return (
          <>
            <div
              role="button"
              tabIndex={0}
              onClick={() => setDetalle(l)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setDetalle(l); } }}
              style={{ fontSize: 12, color: '#4a5568', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', cursor: 'pointer' }}
              title="Clic para ver el mensaje completo"
            >
              {l.message || <span style={{ color: '#a0aec0' }}>Sin mensaje</span>}
            </div>
            {mensajeLargo(l.message) && (
              <button type="button" className="btn-secondary" onClick={() => setDetalle(l)}
                style={{ marginTop: 4, padding: '2px 8px', fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Maximize2 size={11} /> Ver completo
              </button>
            )}
          </>
        );
      case 'canal':
        return (
          <>
            {etiquetaCanal(l.channel)}
            {l.campaign && <div style={{ fontSize: 11, color: '#888' }}>{l.campaign}</div>}
            {referidorDe(l) && <div className="truncate" title={`Lo refirió ${referidorDe(l)}`} style={{ fontSize: 11, color: '#718096' }}>{referidorDe(l)}</div>}
            {origenLanding(l) && <div style={{ fontSize: 11, color: '#a0aec0' }}>{origenLanding(l)}</div>}
          </>
        );
      case 'motivo':
        return abiertos(l) ? (
          <>
            <select
              value={l.contactReason ?? ''}
              aria-label={`Tipo de contacto de ${l.name}`}
              onChange={(e) => clasificar(l, e.target.value)}
              style={{ padding: '4px 8px', borderRadius: 12, border: 'none', background: '#edf2f7', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}
            >
              <option value="">Sin clasificar</option>
              {(Object.keys(MOTIVO_CONTACTO_LABEL) as MotivoContacto[]).map((k) => <option key={k} value={k}>{MOTIVO_CONTACTO_LABEL[k]}</option>)}
            </select>
            {!l.contactReason && l.sugerenciaMotivo && (
              <div style={{ fontSize: 11, marginTop: 3 }}>
                Parece de <strong>{MOTIVO_CONTACTO_LABEL[l.sugerenciaMotivo]}</strong>{' '}
                <button type="button" onClick={() => clasificar(l, l.sugerenciaMotivo!)}
                  style={{ background: 'none', border: 'none', color: '#2b6cb0', cursor: 'pointer', padding: 0, font: 'inherit', textDecoration: 'underline' }}>
                  aceptar
                </button>
              </div>
            )}
          </>
        ) : (
          l.contactReason ? MOTIVO_CONTACTO_LABEL[l.contactReason] : '—'
        );
      case 'estado':
        return (
          <>
            <span className="status-badge" style={{ backgroundColor: ESTADO_COLOR[l.status] + '22', color: ESTADO_COLOR[l.status], whiteSpace: 'nowrap' }}>
              {ESTADO_LABEL[l.status]}
            </span>
            {abiertos(l) && diasDesde(l.createdAt) >= DIAS_SIN_ATENDER && (
              <div>
                <span className="status-badge" style={{ backgroundColor: '#fef3c7', color: '#92400e', whiteSpace: 'nowrap', marginTop: 4, display: 'inline-block', fontSize: 11 }}
                  title="Solo es un aviso: el posible cliente sigue en la bandeja hasta que lo atiendas.">
                  Sin atender hace {conUnidad(diasDesde(l.createdAt), 'día', 'días')}
                </span>
              </div>
            )}
          </>
        );
      case 'responsable':
        return l.assignedUserName || <span style={{ color: '#a0aec0' }}>Sin asignar</span>;
      case 'llego':
        return diaCortoEcuador(l.createdAt);
      case 'campana':
        return l.campaign || '—';
      case 'servicio':
        return extraTexto(l, 'servicio') || '—';
      case 'landing':
        return extraTexto(l, 'landing') || '—';
      case 'gclid':
        return extraTexto(l, 'gclid')
          ? <span title={extraTexto(l, 'gclid')} className="truncate" style={{ display: 'block', fontSize: 11 }}>{extraTexto(l, 'gclid')}</span>
          : '—';
      case 'codigo':
        return extraTexto(l, 'trackingId') || '—';
      case 'referidoPor':
        return extraTexto(l, 'referidoPor') || '—';
      case 'motivoDescarte':
        return l.motivoDescarte || '—';
      case 'consentimiento': {
        const c = extraTexto(l, 'consentimiento');
        if (!c) return '—';
        return c === 'SI' ? (extraTexto(l, 'politica') ? `Sí (${extraTexto(l, 'politica')})` : 'Sí') : 'No consta';
      }
      default:
        return null;
    }
  };

  // Valor en texto plano de cada columna, para exportar (la tabla dibuja JSX).
  const valorExportarLead = (l: LeadEntrante, key: string): string => {
    switch (key) {
      case 'contacto': return l.name;
      case 'empresa': return l.companyName || '';
      case 'correo': return l.email || '';
      case 'telefono': return l.phone || '';
      case 'mensaje': return l.message || '';
      case 'canal': return [etiquetaCanal(l.channel), referidorDe(l)].filter(Boolean).join(' · ');
      case 'motivo': return l.contactReason ? MOTIVO_CONTACTO_LABEL[l.contactReason] : '';
      case 'estado': return ESTADO_LABEL[l.status];
      case 'responsable': return l.assignedUserName || 'Sin asignar';
      case 'llego': return diaCortoEcuador(l.createdAt);
      case 'campana': return l.campaign || '';
      case 'servicio': case 'landing': case 'gclid': case 'referidoPor': return extraTexto(l, key);
      case 'codigo': return extraTexto(l, 'trackingId');
      case 'motivoDescarte': return l.motivoDescarte || '';
      case 'consentimiento': {
        const c = extraTexto(l, 'consentimiento');
        if (!c) return '';
        return c === 'SI' ? (extraTexto(l, 'politica') ? `Sí (${extraTexto(l, 'politica')})` : 'Sí') : 'No consta';
      }
      default: return '';
    }
  };

  const correr = async (fn: () => Promise<unknown>, ok: string, falla: string) => {
    try {
      await fn();
      if (ok) showToast(ok, 'success');
      cargar();
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      showToast((Array.isArray(msg) ? msg[0] : msg) || falla, 'error');
    }
  };

  const clasificar = (l: LeadEntrante, valor: string) =>
    correr(
      () => updateLeadEntrante(l.id, { contactReason: (valor || null) as MotivoContacto | null }),
      '',
      'No se pudo clasificar el contacto',
    );

  const abiertos = (l: LeadEntrante) => l.status === 'NUEVO' || l.status === 'EN_SEGUIMIENTO';

  const acciones = (l: LeadEntrante): RowAction[] => {
    const lista: RowAction[] = [
      { label: 'Ver detalle y mensaje completo', icon: <Maximize2 size={14} />, onClick: () => setDetalle(l) },
    ];
    if (l.status === 'CONVERTIDO' && (l.convertedOpportunityId || l.convertedClientId)) {
      lista.push({ label: 'Ver la oportunidad', icon: <ClipboardList size={14} />, onClick: () => navigate('/ventas/oportunidades') });
    }
    // El código apareció después de crear el posible cliente (o el cliente lo había borrado del mensaje).
    if (l.channel === 'WHATSAPP' && !extraTexto(l, 'trackingId')) {
      lista.push({ label: 'Enlazar código de WhatsApp', icon: <Link2 size={14} />, onClick: () => setEnlazando(l) });
    }
    if (abiertos(l)) {
      if (!l.assignedUserId) {
        lista.push({ label: 'Tomar este posible cliente', icon: <UserPlus size={14} />, onClick: () => correr(() => tomarLeadEntrante(l.id), 'Posible cliente tomado', 'No se pudo tomar el posible cliente') });
      } else if (l.assignedUserId === usuario?.id) {
        lista.push({ label: 'Soltar este posible cliente', icon: <UserMinus size={14} />, onClick: () => correr(() => soltarLeadEntrante(l.id), 'Posible cliente liberado', 'No se pudo soltar el posible cliente') });
      }
      lista.push({ label: 'Descartar', icon: <XCircle size={14} />, danger: true, onClick: () => setDescartando(l) });
    }
    return lista;
  };

  const hayFiltros = !!busqueda || cf.hayFiltros;
  const sinClasificar = leads.filter((l) => abiertos(l) && !l.contactReason).length;

  return (
    <div className="page-container">
      <VentasPageHeader
        title="Posibles clientes"
        description={<>Contactos que llegan por la web, los anuncios o a mano (en Google Ads: leads). Solo los de servicio pasan a oportunidad. {sinClasificar > 0 && <strong>{sinClasificar} sin clasificar.</strong>}</>}
        actions={
          <>
            <button className="btn-secondary" onClick={() => setLlegoWhatsapp(true)}
              title="Te llegó un mensaje de WhatsApp con código: escríbelo para crear el posible cliente con su campaña y landing">
              <MessageCircle size={16} /> Llegó un WhatsApp
            </button>
            <button className="auth-btn" onClick={() => setNuevo(true)}>
              <Plus size={16} /> Nuevo posible cliente
            </button>
          </>
        }
      />

      <>
      <div className="filter-bar">
        <div className="filter-bar-fields">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por nombre, correo, teléfono o mensaje..."
            className="filtro-buscar"
          />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS_LEAD}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Contacto"
            onApply={async (keys, fijas) => {
              const guardado = await columnPrefs.set(keys, fijas);
              if (!guardado) showToast('Se aplicó en este navegador, pero no se pudo guardar en tu cuenta.', 'error');
            }}
          />
          <ClearFiltersButton
            onClear={() => { setBusqueda(''); cf.limpiar(); }}
            disabled={!hayFiltros}
          />
          <ExportTableButton
            titulo="Posibles clientes"
            columns={COLUMNAS_EXPORTAR_LEAD}
            defaultKeys={['contacto', ...columnasVisiblesLead]}
            rows={filas}
            getValue={valorExportarLead}
            historial={(l) => ({ leadId: l.id, oportunidadId: l.convertedOpportunityId, clienteId: l.convertedClientId })}
          />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {cargando ? (
          <p style={{ color: '#888', fontSize: 13 }}>Cargando...</p>
        ) : leads.length === 0 ? (
          <div className="empty-state">
            <div style={{ fontSize: 36, marginBottom: 8 }}>📥</div>
            <div>Aún no hay posibles clientes. Llegan solos desde la web y las landings (ver Configuración → Cómo llegan los posibles clientes) o se ingresan a mano.</div>
          </div>
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table resizable-table" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th {...thProps('contacto')} style={{ width: 240 }}>Contacto <ColumnFilter cf={cf} col="contacto" orden={ordenDe('contacto')} /></th>
                  {columnasVisiblesLead.map((k) => {
                    const col = COLUMNAS_LEAD.find((c) => c.key === k)!;
                    return (
                      <th key={k} {...thProps(k)} style={{ width: ANCHO_COLUMNA_LEAD[k] }}>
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
                    columnas={columnasVisiblesLead.length + 2}
                    mensaje="No hay posibles clientes que coincidan con los filtros."
                    onLimpiar={hayFiltros ? () => { setBusqueda(''); cf.limpiar(); } : undefined}
                  />
                )}
                {filas.map((l) => (
                  <tr key={l.id}>
                    <td>
                      <button type="button" onClick={() => setDetalle(l)} title="Ver todos los datos y el mensaje completo"
                        style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', fontWeight: 600, color: 'inherit', cursor: 'pointer', textAlign: 'left' }}>
                        {l.name}
                      </button>
                      {l.companyName && <div style={{ fontSize: 11, color: '#888' }}>{l.companyName}</div>}
                      <div style={{ fontSize: 11, color: '#888' }}>{[l.email, l.phone].filter(Boolean).join(' · ')}</div>
                      {abiertos(l) && l.clienteExistente && (
                        <div style={{ fontSize: 11, color: '#b45309', marginTop: 2 }}>
                          Ya está en el directorio:{' '}
                          <a className="enlace-tabla" href={`/ventas/clientes?ficha=${l.clienteExistente.id}`}
                            onClick={(e) => { e.preventDefault(); navigate(`/ventas/clientes?ficha=${l.clienteExistente!.id}`); }}>
                            {l.clienteExistente.name}
                          </a>
                        </div>
                      )}
                    </td>
                    {columnasVisiblesLead.map((k) => (
                      <td key={k} style={k === 'llego' ? { whiteSpace: 'nowrap' } : k === 'canal' ? { fontSize: 12 } : undefined}>
                        {celdaLead(k, l)}
                      </td>
                    ))}
                    <td className="col-acciones col-acciones--ancha">
                      <div className="acciones-iconos" style={{ justifyContent: 'flex-end' }}>
                        {abiertos(l) && (!l.contactReason || l.contactReason === 'SERVICIO') && (
                          <button className="btn-secondary" onClick={() => setConvirtiendo(l)} style={{ padding: '4px 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <ArrowRightCircle size={14} /> Pasar a oportunidad
                          </button>
                        )}
                        {l.status === 'CONVERTIDO' && (l.convertedOpportunityId || l.convertedClientId) && (
                          <button className="btn-secondary" onClick={() => navigate('/ventas/oportunidades')} style={{ padding: '4px 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <ArrowRightCircle size={14} /> Ver oportunidad
                          </button>
                        )}
                        <RowActionsMenu actions={acciones(l)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      </>

      {nuevo && (
        <NuevoLeadModal
          onClose={() => setNuevo(false)}
          onSaved={() => { setNuevo(false); showToast('Posible cliente creado', 'success'); cargar(); }}
        />
      )}
      {convirtiendo && (
        <ConvertirLeadModal
          lead={convirtiendo}
          servicios={servicios}
          onClose={() => setConvirtiendo(null)}
          onDone={(r) => {
            setConvirtiendo(null);
            const base = r.sumadaAClienteExistente ? 'Oportunidad sumada a su ficha del directorio' : 'Oportunidad creada: queda como prospecto hasta que acepte';
            const aviso = r.posiblesDuplicados?.length
              ? ` (se parece a «${r.posiblesDuplicados[0].name}»: revisa que no sea el mismo)`
              : '';
            showToast(base + aviso, 'success');
            cargar();
            navigate('/ventas/oportunidades');
          }}
        />
      )}
      {detalle && (
        <LeadDetalleModal
          lead={detalle}
          etiquetaCanal={etiquetaCanal}
          onClose={() => setDetalle(null)}
          onConvertir={abiertos(detalle) && (!detalle.contactReason || detalle.contactReason === 'SERVICIO') ? () => { setConvirtiendo(detalle); setDetalle(null); } : undefined}
          onDescartar={abiertos(detalle) ? () => { setDescartando(detalle); setDetalle(null); } : undefined}
        />
      )}
      {verClics && <ClicsWhatsappModal onClose={() => setVerClics(false)} />}
      {llegoWhatsapp && (
        <LlegoWhatsappModal
          onClose={() => setLlegoWhatsapp(false)}
          onVerClics={() => { setLlegoWhatsapp(false); setVerClics(true); }}
          onDone={() => { setLlegoWhatsapp(false); showToast('Posible cliente creado, con fuente WhatsApp, su campaña y su landing', 'success'); cargar(); }}
        />
      )}
      {enlazando && (
        <EnlazarCodigoModal
          lead={enlazando}
          onClose={() => setEnlazando(null)}
          onDone={() => { setEnlazando(null); showToast('Código enlazado: el posible cliente ya trae su campaña y su landing', 'success'); cargar(); }}
        />
      )}
      {descartando && (
        <MotivoCierreModal
          kind="LEAD_DESCARTE"
          titulo="Descartar posible cliente"
          descripcion={descartando.name}
          contexto="Un posible cliente descartado sale de la bandeja pero no se borra. Elige por qué: no contestó, postulante, proveedor, spam, no es un servicio nuestro…"
          confirmLabel="Descartar"
          onConfirm={async (m) => {
            await descartarLeadEntrante(descartando.id, m);
            setDescartando(null);
            showToast('Posible cliente descartado', 'success');
            cargar();
          }}
          onCancel={() => setDescartando(null)}
        />
      )}
    </div>
  );
}

// ¿El mensaje no cabe en las 3 líneas de la tabla? (más de ~100 caracteres o con saltos de línea)
const mensajeLargo = (m?: string | null) => !!m && (m.length > 100 || m.includes('\n'));

const fechaHoraEc = (iso: string) =>
  new Date(iso).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

// Ventana de solo lectura con todo lo que se sabe del posible cliente. Existe porque el mensaje, en la tabla, se
// recorta y los mensajes largos no se alcanzaban a leer: se abre con un clic en el mensaje, el nombre o «Ver completo».
function LeadDetalleModal({ lead, etiquetaCanal, onClose, onConvertir, onDescartar }: {
  lead: LeadEntrante;
  etiquetaCanal: (c: string) => string;
  onClose: () => void;
  onConvertir?: () => void;
  onDescartar?: () => void;
}) {
  const { showToast } = useToast();
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose]);

  const copiar = async (texto: string, que: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      showToast(`${que} copiado`, 'success');
    } catch {
      showToast('No se pudo copiar. Selecciona el texto y cópialo a mano.', 'error');
    }
  };
  const consent = extraTexto(lead, 'consentimiento');
  const origen = origenLanding(lead);
  // Cada dato solo aparece si lo tiene: una ficha con filas vacías cansa y no dice nada.
  const datos: { k: string; v: ReactNode }[] = [
    { k: 'Empresa', v: lead.companyName },
    { k: 'Correo', v: lead.email ? <a className="enlace-tabla" href={`mailto:${lead.email}`}>{lead.email}</a> : null },
    { k: 'Teléfono', v: lead.phone ? <a className="enlace-tabla" href={`tel:${lead.phone}`}>{lead.phone}</a> : null },
    { k: 'Llegó', v: fechaHoraEc(lead.createdAt) },
    { k: 'Fuente', v: etiquetaCanal(lead.channel) },
    { k: 'Campaña', v: lead.campaign },
    { k: 'Landing y servicio', v: origen || null },
    { k: 'Código WhatsApp', v: extraTexto(lead, 'trackingId') },
    { k: 'Referido por', v: extraTexto(lead, 'referidoPor') },
    { k: 'Responsable', v: lead.assignedUserName ?? 'Sin asignar' },
    { k: 'Consentimiento de datos', v: consent ? (consent === 'SI' ? (extraTexto(lead, 'politica') ? `Sí (${extraTexto(lead, 'politica')})` : 'Sí') : 'No consta') : null },
    { k: 'Motivo del descarte', v: lead.motivoDescarte },
  ].filter((d) => d.v);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" role="dialog" aria-modal="true" aria-labelledby="lead-detalle-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 id="lead-detalle-title">{lead.name}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body" style={{ maxHeight: '68vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="status-badge" style={{ backgroundColor: ESTADO_COLOR[lead.status] + '22', color: ESTADO_COLOR[lead.status] }}>{ESTADO_LABEL[lead.status]}</span>
            {lead.contactReason && <span className="status-badge" style={{ backgroundColor: '#edf2f7', color: '#4a5568' }}>{MOTIVO_CONTACTO_LABEL[lead.contactReason]}</span>}
            {lead.clienteExistente && <span style={{ fontSize: 12, color: '#b45309' }}>Ya está en el directorio: {lead.clienteExistente.name}</span>}
          </div>

          <div style={{ padding: 14, borderRadius: 12, border: '1px solid #e2e8f0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 8 }}>
              <h4 style={{ margin: 0, fontSize: '0.95rem', color: 'var(--azul-oscuro)' }}>Mensaje</h4>
              {lead.message && (
                <button type="button" className="btn-secondary" onClick={() => copiar(lead.message!, 'Mensaje')} style={{ padding: '3px 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Copy size={13} /> Copiar
                </button>
              )}
            </div>
            {lead.message ? (
              <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 14, lineHeight: 1.55, maxHeight: '34vh', overflowY: 'auto' }}>{lead.message}</div>
            ) : (
              <span style={{ color: '#a0aec0' }}>Este contacto no dejó mensaje.</span>
            )}
          </div>

          <div style={{ padding: 14, borderRadius: 12, border: '1px solid #e2e8f0' }}>
            <h4 style={{ margin: '0 0 10px', fontSize: '0.95rem', color: 'var(--azul-oscuro)' }}>Datos del contacto</h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '10px 16px' }}>
              {datos.map((d) => (
                <div key={d.k} style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 11, color: '#718096', textTransform: 'uppercase', letterSpacing: '0.04em' }}>{d.k}</div>
                  <div style={{ fontSize: 14, overflowWrap: 'anywhere' }}>{d.v}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="modal-actions">
          {onDescartar && <button className="btn-secondary" onClick={onDescartar} style={{ marginRight: 'auto', color: '#c53030' }}>Descartar</button>}
          <button className="btn-secondary" onClick={onClose}>Cerrar</button>
          {onConvertir && <button className="auth-btn" onClick={onConvertir}><ArrowRightCircle size={15} /> Pasar a oportunidad</button>}
        </div>
      </div>
    </div>
  );
}

// «Enlazar código»: el código del mensaje de WhatsApp apareció después de crear el posible cliente. Copia campaña,
// landing, servicio y gclid solo donde el posible cliente no tenía dato.
function EnlazarCodigoModal({ lead, onClose, onDone }: { lead: LeadEntrante; onClose: () => void; onDone: () => void }) {
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    setError('');
    if (!codigo.trim()) return setError('Escribe el código que llegó en el mensaje (GMS-WA-XXXXXX).');
    setGuardando(true);
    try {
      await enlazarCodigoWhatsapp(lead.id, codigo.trim());
      onDone();
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setError((Array.isArray(msg) ? msg[0] : msg) || 'No se pudo enlazar el código. Intenta de nuevo.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-sm" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Enlazar código de WhatsApp</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          <ErrorBanner mensaje={error} />
          <div className="form-ayuda">
            <p>
              Para <strong>{lead.name}</strong>. Si el mensaje de WhatsApp llegó desde una landing, trae un código al final. Al enlazarlo,
              {' '}el posible cliente recibe la campaña, la landing, el servicio y el gclid de ese clic, solo en lo que todavía no tenía.
            </p>
          </div>
          <div className="form-group">
            <label>Código del mensaje</label>
            <input type="text" value={codigo} maxLength={20} placeholder="GMS-WA-XXXXXX" autoFocus
              style={{ fontFamily: 'monospace', textTransform: 'uppercase' }}
              onChange={(e) => setCodigo(e.target.value)} />
          </div>
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="auth-btn" onClick={guardar} disabled={guardando}>{guardando ? 'Enlazando...' : 'Enlazar código'}</button>
        </div>
      </div>
    </div>
  );
}

// «Landing: monitoreo · Servicio pedido: Alarmas», si la landing los mandó.
function origenLanding(l: LeadEntrante): string {
  const e = l.extra || {};
  const landing = typeof e.landing === 'string' ? e.landing.trim() : '';
  const servicio = typeof e.servicio === 'string' ? e.servicio.trim() : '';
  return [landing && `Landing: ${landing}`, servicio && `Servicio pedido: ${servicio}`].filter(Boolean).join(' · ');
}

const GRUPO_CANAL_LABEL: Record<CanalLeadDef['grupo'], string> = {
  ANUNCIO: 'Anuncios pagados',
  WEB: 'Sitio web',
  DIRECTO: 'Contacto directo',
};

const OTRA_PERSONA = '__otra__';

// «Quién lo refirió»: se elige a alguien de la empresa de la lista (queda unido al cliente y se le avisa
// cuando avance) o se escribe el nombre de alguien de afuera. Guarda `<campo>UserId` cuando es de la lista.
function CampoReferidor({ campo, propios, setPropios }: {
  campo: { key: string; label: string; ayuda?: string };
  propios: Record<string, string>;
  setPropios: React.Dispatch<React.SetStateAction<Record<string, string>>>;
}) {
  const [personas, setPersonas] = useState<{ id: number; fullName: string; position?: string | null }[]>([]);
  const [fallo, setFallo] = useState(false);
  const claveId = `${campo.key}UserId`;
  useEffect(() => {
    let vivo = true;
    getReferidoresLead().then((p) => { if (vivo) setPersonas(p); }).catch(() => { if (vivo) setFallo(true); });
    return () => { vivo = false; };
  }, []);

  const elegido = propios[claveId] ?? '';
  const escribiendo = elegido === OTRA_PERSONA || fallo;
  const elegir = (v: string) => setPropios((p) => {
    const { [campo.key]: _texto, [claveId]: _id, ...resto } = p;
    return v === '' ? resto : { ...resto, [claveId]: v };
  });

  return (
    <div className="form-group">
      <label>{campo.label} (opcional)</label>
      {!fallo && (
        <select value={elegido} onChange={(e) => elegir(e.target.value)}>
          <option value="">Nadie en particular</option>
          {personas.length > 0 && (
            <optgroup label="Personas de la empresa">
              {personas.map((u) => (
                <option key={u.id} value={String(u.id)}>{u.fullName}{u.position ? ` · ${u.position}` : ''}</option>
              ))}
            </optgroup>
          )}
          <option value={OTRA_PERSONA}>Otra persona (escribir el nombre)</option>
        </select>
      )}
      {escribiendo && (
        <input type="text" style={{ marginTop: fallo ? 0 : 8 }} placeholder="Nombre de quien lo refirió" maxLength={300}
          value={propios[campo.key] ?? ''} onChange={(e) => setPropios((p) => ({ ...p, [campo.key]: e.target.value }))} />
      )}
      {campo.ayuda && <small style={{ color: '#718096' }}>{campo.ayuda}</small>}
    </div>
  );
}

// Ingreso manual de un lead (una llamada, un referido, un lead de Meta que aún
// no entra solo). La fuente es obligatoria: sin ella no se sabría de dónde
// vienen los leads ni cuáles terminan en venta. Al elegirla aparecen solo los
// datos propios de esa fuente.
function NuevoLeadModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const navigate = useNavigate();
  const { canales } = useCanalesLead();
  const [datos, setDatos] = useState({ name: '', email: '', phone: '', companyName: '', direccion: '', message: '', channel: '', codigoMensaje: '' });
  const [propios, setPropios] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const set = (k: keyof typeof datos, v: string) => setDatos((d) => ({ ...d, [k]: v }));
  const canalElegido = canales.find((c) => c.key === datos.channel);

  const elegirFuente = (key: string) => {
    set('channel', key);
    set('codigoMensaje', '');
    setPropios({});
  };

  const guardar = async () => {
    setError('');
    if (!datos.channel) {
      return setError('Elige cómo llegó el posible cliente (Google Ads, Referido, WhatsApp, llamada…).');
    }
    if (!datos.name.trim() && !datos.email.trim() && !datos.phone.trim()) {
      return setError('Escribe al menos un nombre, un correo o un teléfono.');
    }
    setGuardando(true);
    try {
      const { campaign, ...extra } = propios;
      // «Otra persona» es solo una opción del selector, no un usuario: no viaja al servidor.
      for (const k of Object.keys(extra)) if (extra[k] === OTRA_PERSONA) delete extra[k];
      await createLeadEntrante({ ...datos, codigoMensaje: datos.channel === 'WHATSAPP' ? datos.codigoMensaje.trim() : '', campaign, extra });
      onSaved();
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setError((Array.isArray(msg) ? msg[0] : msg) || 'No se pudo guardar el posible cliente. Intenta de nuevo.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Nuevo posible cliente</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          <ErrorBanner mensaje={error} />
          <div className="form-ayuda">
            <FlujoComercialPasos actual={1} />
            <p>
              Para alguien que <strong>apenas te contactó</strong> y aún no sabes si quiere un servicio. Solo guardas sus datos y cómo llegó;
              {' '}<strong>todavía no está en el Directorio</strong>: entra cuando lo pasas a oportunidad, y ahí eliges los servicios.
            </p>
            <p>
              ¿Ya está en el Directorio y pide otro servicio?{' '}
              <a href="#nueva-oportunidad" className="enlace-tabla" onClick={(e) => { e.preventDefault(); navigate('/ventas/oportunidades?nueva=1'); }}>
                Crea una nueva oportunidad
              </a>
            </p>
          </div>
          <div className="form-group"><label>Nombre</label><input type="text" value={datos.name} maxLength={150} onChange={(e) => set('name', e.target.value)} /></div>
          <div className="form-row">
            <div className="form-group"><label>Correo</label><input type="email" value={datos.email} onChange={(e) => set('email', e.target.value)} /></div>
            <div className="form-group"><label>Teléfono</label><input type="text" value={datos.phone} onChange={(e) => set('phone', e.target.value)} /></div>
          </div>
          <div className="form-group"><label>Empresa</label><input type="text" value={datos.companyName} maxLength={150} onChange={(e) => set('companyName', e.target.value)} /></div>
          <div className="form-group">
            <label>Dirección (opcional)</label>
            <input type="text" value={datos.direccion} maxLength={300} placeholder="Ej: Av. Amazonas 123, Quito" onChange={(e) => set('direccion', e.target.value)} />
            <small style={{ color: '#718096' }}>Pasa a la ficha de la empresa cuando este posible cliente se convierta en oportunidad.</small>
          </div>
          <div className="form-group" role="radiogroup" aria-label="Fuente: cómo llegó" aria-required="true">
            <label>Fuente: ¿cómo llegó? *</label>
            {(['ANUNCIO', 'WEB', 'DIRECTO'] as const).map((g) => {
              const delGrupo = canales.filter((c) => c.grupo === g);
              return delGrupo.length === 0 ? null : (
                <div key={g} className="fuente-grupo">
                  <span className="fuente-grupo-titulo">{GRUPO_CANAL_LABEL[g]}</span>
                  <div className="fuente-chips">
                    {delGrupo.map((c) => (
                      <button type="button" key={c.key} role="radio" aria-checked={datos.channel === c.key}
                        className={`fuente-chip${datos.channel === c.key ? ' activo' : ''}`}
                        onClick={() => elegirFuente(c.key)}>
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          {canalElegido && canalElegido.campos.length > 0 && (
            <div className="fuente-datos">
              <span className="fuente-grupo-titulo">Datos de «{canalElegido.label}»</span>
              {canalElegido.campos.map((campo) => campo.usuario ? (
                <CampoReferidor key={campo.key} campo={campo} propios={propios} setPropios={setPropios} />
              ) : (
                <div className="form-group" key={campo.key}>
                  <label>{campo.label} (opcional)</label>
                  <input type="text" value={propios[campo.key] ?? ''} maxLength={campo.key === 'campaign' ? 150 : 300}
                    onChange={(e) => setPropios((p) => ({ ...p, [campo.key]: e.target.value }))} />
                  {campo.ayuda && <small style={{ color: '#718096' }}>{campo.ayuda}</small>}
                </div>
              ))}
            </div>
          )}
          {datos.channel === 'WHATSAPP' && (
            <div className="form-group">
              <label>Código del mensaje (opcional)</label>
              <input type="text" value={datos.codigoMensaje} maxLength={20} placeholder="GMS-WA-XXXXXX"
                style={{ fontFamily: 'monospace', textTransform: 'uppercase' }}
                onChange={(e) => set('codigoMensaje', e.target.value)} />
              <small style={{ color: '#718096' }}>
                Si el mensaje de WhatsApp llegó desde una landing, trae un código al final. Al escribirlo, el posible cliente nace con la campaña, la landing, el servicio y el gclid de ese clic.
              </small>
            </div>
          )}
          <div className="form-group">
            <label>Qué pidió o escribió</label>
            <textarea className="form-textarea" rows={3} maxLength={2000} value={datos.message} onChange={(e) => set('message', e.target.value)} />
            <small style={{ color: '#718096' }}>Con sus palabras. Los servicios exactos se eligen al pasar a oportunidad.</small>
          </div>
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="auth-btn" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando...' : 'Guardar'}</button>
        </div>
      </div>
    </div>
  );
}
