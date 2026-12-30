import './contabilidad-ux.css';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, BadgeCheck, FileText, Scale, Pencil, Tag, Undo2, Wallet, X } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import FormModal from '../../components/common/FormModal';
import { filtroDeFecha, filtroDeValores } from '../../utils/columnFilters';
import ErrorBanner from '../../components/common/ErrorBanner';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../../components/common/FiltrarOrdenarMovil';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ExportTableButton from '../../components/common/ExportTableButton';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import RolDePagoModal from '../../components/contabilidad/RolDePagoModal';
import AjusteFormModal from '../../components/contabilidad/AjusteFormModal';
import AjustesModal from '../../components/contabilidad/AjustesModal';
import RegistrarPagoModal from '../../components/contabilidad/RegistrarPagoModal';
import GuiaEnlace from '../../components/contabilidad/GuiaPreview';
import '../../components/contabilidad/acciones-lote.css';
import FiltroEmpresas from '../../components/contabilidad/FiltroEmpresas';
import { empresaCorta, useEmpresasContab } from '../../services/contabilidad-empresas.service';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import { usePermissions } from '../../hooks/usePermissions';
import { Contador, KpiFila, dinero } from '../../components/ventas/dashboard/DashboardBits';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useTablaTarjetas } from '../../hooks/useTablaTarjetas';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { AVISO_CONCILIADO, plural } from '../../utils/facturacion';
import { deshacerPagos, getPagos, type Pago } from '../../services/contabilidad.service';
import { diaDeDato } from '../../utils/rangoFechas';

const TIPO_LABEL: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };
const SIN_PAGOS: Pago[] = [];

// Se pueden mostrar u ocultar; la persona va siempre primera y fija.
const COLUMNAS: { key: string; label: string }[] = [
  { key: 'estado', label: 'Estado' },
  { key: 'empresa', label: 'Empresa' },
  { key: 'cedula', label: 'Cédula' },
  { key: 'fecha', label: 'Fecha' },
  { key: 'guia', label: 'Guía' },
  { key: 'rol', label: 'Rol' },
  { key: 'tipo', label: 'Tipo' },
  { key: 'cliente', label: 'Cliente' },
  { key: 'placa', label: 'Placa' },
  { key: 'monto', label: 'Tarifa' },
  { key: 'ajuste', label: 'Ajuste' },
  { key: 'total', label: 'Total' },
  { key: 'pagadoEn', label: 'Pagado el' },
  { key: 'referencia', label: 'Referencia' },
];
// «Tipo» no entra por defecto (cada usuario la agrega en «Columnas»): así el nombre de la persona se lee completo.
const COLUMNAS_POR_DEFECTO = ['estado', 'fecha', 'guia', 'rol', 'cliente', 'monto', 'ajuste', 'total'];
const ANCHO: Record<string, number> = { estado: 108, empresa: 112, cedula: 115, fecha: 102, guia: 88, rol: 92, tipo: 84, cliente: 105, placa: 100, monto: 85, ajuste: 90, total: 88, pagadoEn: 110, referencia: 150 };
const COLUMNAS_EXPORTAR = [{ key: 'persona', label: 'Persona' }, ...COLUMNAS];

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const formatoDia = (iso: string) => diaDeDato(iso).split('-').reverse().join('/');
const montoTexto = (p: Pago) => (p.sinTarifa ? 'Sin tarifa' : dinero(p.monto));
/** Por qué un pago quedó «sin tarifa», dicho en claro. */
function causaSinTarifa(p: Pago): string {
  const tipo = TIPO_LABEL[p.tipo] ?? p.tipo;
  return p.tarifaDesde
    ? `La primera tarifa de ${tipo} empieza el ${textoDia(p.tarifaDesde)}, y este viaje es del ${textoDia(p.diaViaje)}. Define la tarifa desde esa fecha o corrige la existente.`
    : `Todavía no hay una tarifa de ${tipo}. Defínela en Tarifas.`;
}
const textoDia = (dia: string | null) => (dia ? dia.split('-').reverse().join('/') : '');
const ESTADO_PAGO = (p: Pago) => (p.pagado ? 'Pagado' : 'Pendiente');
const sePuedePagar = (p: Pago) => !p.pagado && !p.sinTarifa;
/** Un viaje todavía sin pagar no tiene empresa: se elige al registrar el pago. */
const POR_ASIGNAR = 'Por asignar';

function valorExportar(p: Pago, key: string): string | number {
  switch (key) {
    case 'persona': return p.persona;
    case 'cedula': return p.cedula;
    case 'fecha': return formatoDia(p.fecha);
    case 'guia': return p.numeroGuia;
    case 'rol': return p.rol;
    case 'tipo': return TIPO_LABEL[p.tipo] ?? p.tipo;
    case 'cliente': return p.cliente || '';
    case 'placa': return p.placa || '';
    case 'monto': return p.monto;
    case 'ajuste': return p.ajuste;
    case 'total': return p.total;
    case 'estado': return ESTADO_PAGO(p);
    case 'empresa': return p.emisorNombre || POR_ASIGNAR;
    case 'pagadoEn': return textoDia(p.pagadoEn);
    case 'referencia': return p.referencia || '';
    default: return '';
  }
}

/**
 * Pagos (2026-11-16): lo que cobra cada persona por cada viaje que llegó a su destino. Una fila por persona y viaje.
 * Se abre con todo y se filtra en la cabecera de cada columna (fecha, persona, tipo…); «Exportar» baja lo que se ve
 * y «Rol de pago y matriz» arma los PDF de un período. Reemplaza a las pantallas de Nómina y Ganancias por cédula.
 */
export default function PagosPage() {
  const [pagos, setPagos] = useState<Pago[]>(SIN_PAGOS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [rolAbierto, setRolAbierto] = useState(false);
  const navigate = useNavigate();
  const { canWrite } = usePermissions();
  const puedeEscribir = canWrite('CONTABILIDAD');
  // Ajuste nuevo: vacío (desde el botón) o con la persona y el viaje de la fila elegida.
  const [ajustando, setAjustando] = useState<{ cedula: string; persona: string; custodiaId: number } | null>(null);
  const [ajustesAbierto, setAjustesAbierto] = useState(false);
  // Registrar el pago de varios (lo que se ve) o de uno, corregir uno ya registrado, o deshacerlo.
  const [registrando, setRegistrando] = useState<Pago[] | null>(null);
  const [corrigiendo, setCorrigiendo] = useState<Pago | null>(null);
  const [deshaciendo, setDeshaciendo] = useState<Pago | null>(null);
  // Pagar en grupo (2026-12-29): filas marcadas. Solo se pueden marcar las pendientes con tarifa.
  const [marcados, setMarcados] = useState<Set<string>>(new Set());

  // Filtro «Empresas» (arriba a la derecha): viaja solo en la consulta; aquí se vuelve a cargar cuando cambia.
  const { clave: claveEmpresas, variasMarcadas, todas, ids, emisores } = useEmpresasContab();

  const cargar = useCallback(() => {
    setLoading(true);
    getPagos()
      .then((d) => { setPagos(d.pagos); setError(''); })
      .catch((e) => setError(e?.response?.data?.message || 'No se pudieron cargar los pagos. Inténtalo de nuevo.'))
      .finally(() => setLoading(false));
  }, [claveEmpresas]);
  useEffect(cargar, [cargar]);

  const columnPrefs = useColumnPreferences('contabilidad-pagos', COLUMNAS_POR_DEFECTO);
  // Con más de una empresa marcada cada pago dice de cuál es: la columna «Empresa» sale sola (con una sola se puede pedir en «Columnas»).
  const visibles = useMemo(() => {
    const lista = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
    if (variasMarcadas && !lista.includes('empresa')) lista.splice(Math.max(0, lista.indexOf('estado') + 1), 0, 'empresa');
    return lista;
  }, [columnPrefs.visible, variasMarcadas]);
  const refTarjetas = useTablaTarjetas();
  const tablaRef = useResizableColumns('contabilidad-pagos', ['persona', ...visibles, 'acciones']);

  const cf = useColumnFilters<Pago>(pagos, [
    { key: 'persona', etiqueta: 'Persona', tipo: 'valores', getValues: (p) => ({ valor: p.cedula || p.persona, etiqueta: p.persona }) },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['Pendiente', 'Pagado'], getValues: (p) => ESTADO_PAGO(p) },
    { key: 'empresa', etiqueta: 'Empresa', tipo: 'valores', getValues: (p) => p.emisorNombre || POR_ASIGNAR },
    { key: 'cedula', etiqueta: 'Cédula', tipo: 'texto', getValue: (p) => p.cedula },
    { key: 'fecha', etiqueta: 'Fecha del viaje', tipo: 'fecha', getValue: (p) => p.fecha },
    { key: 'guia', etiqueta: 'Guía', tipo: 'texto', getValue: (p) => p.numeroGuia },
    { key: 'rol', etiqueta: 'Rol', tipo: 'valores', getValues: (p) => p.rol },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', orden: Object.keys(TIPO_LABEL), getValues: (p) => ({ valor: p.tipo, etiqueta: TIPO_LABEL[p.tipo] ?? p.tipo }) },
    { key: 'cliente', etiqueta: 'Cliente', tipo: 'valores', vacio: 'Sin cliente', getValues: (p) => p.cliente },
    { key: 'placa', etiqueta: 'Placa', tipo: 'texto', getValue: (p) => p.placa },
    { key: 'monto', etiqueta: 'Tarifa', tipo: 'numero', getValue: (p) => p.monto, formato: (n) => dinero(n) },
    { key: 'ajuste', etiqueta: 'Ajuste (extra o descuento)', tipo: 'numero', getValue: (p) => p.ajuste, formato: (n) => dinero(n) },
    { key: 'total', etiqueta: 'Total', tipo: 'numero', getValue: (p) => p.total, formato: (n) => dinero(n) },
    { key: 'pagadoEn', etiqueta: 'Pagado el', tipo: 'fecha', getValue: (p) => p.pagadoEn },
    { key: 'referencia', etiqueta: 'Referencia', tipo: 'texto', getValue: (p) => p.referencia },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };

  // Desde las cifras de «Pagos de custodia» del Dashboard: ?desde=&hasta=&estado=&persona=&cliente= (una vez).
  const [params, setParams] = useSearchParams();
  const { fijarVarios, limpiar } = cf;
  useEffect(() => {
    const d = params.get('desde');
    const h = params.get('hasta');
    if (!d || !h) return;
    const estado = params.get('estado');
    const persona = params.get('persona');
    const cliente = params.get('cliente');
    limpiar();
    fijarVarios({
      fecha: filtroDeFecha({ atajo: 'personalizado', desde: d, hasta: h }),
      ...(estado ? { estado: filtroDeValores([estado]) } : {}),
      ...(persona ? { persona: filtroDeValores([persona]) } : {}),
      ...(cliente ? { cliente: filtroDeValores([cliente]) } : {}),
    });
    setBusqueda('');
    setParams({}, { replace: true });
  }, [params, setParams, fijarVarios, limpiar, setBusqueda]);
  const filtroEstado = cf.filtro('estado');
  const soloEstado = filtroEstado?.tipo === 'valores' && filtroEstado.incluir.length === 1 ? filtroEstado.incluir[0] : null;
  const alternarEstado = (e: 'Pendiente' | 'Pagado') => cf.fijar('estado', soloEstado === e ? null : filtroDeValores([e]));
  const [verPorPersona, setVerPorPersona] = useState(false);

  // Los filtros de columna ya se aplicaron (cf.filas); aquí solo falta el buscador general.
  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((p) => sinTildes([p.persona, p.cedula, p.numeroGuia, p.cliente, p.placa].filter(Boolean).join(' ')).includes(q));
  }, [cf.filas, busqueda]);

  // Cifras de lo que se ve: cambian con cada filtro (por ejemplo, al filtrar una persona se ve lo que ganó).
  // Con solo algunas empresas marcadas, lo que no se puede asignar a ninguna («Por asignar») se cuenta APARTE, sin mezclarlo.
  const resumen = useMemo(() => {
    const sinEmpresa = (p: Pago) => !p.pagado && p.emisorId === null;
    const base = todas ? filas : filas.filter((p) => !sinEmpresa(p));
    const porAsignar = todas ? [] : filas.filter((p) => sinEmpresa(p) && !p.sinTarifa);
    return {
      total: base.reduce((s, p) => s + p.total, 0),
      porPagar: base.filter((p) => !p.pagado && !p.sinTarifa).reduce((s, p) => s + p.total, 0),
      pagado: base.filter((p) => p.pagado).reduce((s, p) => s + p.total, 0),
      pendientes: base.filter((p) => !p.pagado && !p.sinTarifa),
      porAsignarTotal: porAsignar.reduce((s, p) => s + p.total, 0),
      porAsignarN: porAsignar.length,
      pagos: base.length,
      personas: new Set(base.map((p) => p.cedula || p.persona)).size,
      viajes: new Set(base.map((p) => p.numeroGuia)).size,
      sinTarifa: base.filter((p) => p.sinTarifa).length,
    };
  }, [filas, todas]);

  // Los viajes sin tarifa, juntados por tipo (con el día más antiguo), para el aviso de arriba. Se calcula con todos los
  // pagos, no con lo filtrado: es algo pendiente de configurar, no de la vista.
  const faltanTarifas = useMemo(() => {
    const m = new Map<string, { tipo: string; cantidad: number; desde: string; tarifaDesde: string | null }>();
    for (const p of pagos) {
      if (!p.sinTarifa || p.pagado) continue;
      const a = m.get(p.tipo);
      if (!a) m.set(p.tipo, { tipo: p.tipo, cantidad: 1, desde: p.diaViaje, tarifaDesde: p.tarifaDesde });
      else { a.cantidad++; if (p.diaViaje < a.desde) a.desde = p.diaViaje; }
    }
    return Array.from(m.values());
  }, [pagos]);
  const definirTarifa = (tipo: string, desde: string) =>
    navigate(`/contabilidad/configuracion?pestana=tarifas&nueva=1&tipo=${encodeURIComponent(tipo)}&desde=${encodeURIComponent(desde)}`);

  const elegidos = useMemo(() => pagos.filter((p) => marcados.has(p.id) && sePuedePagar(p)), [pagos, marcados]);
  const marcables = useMemo(() => filas.filter(sePuedePagar), [filas]);
  const todosMarcados = marcables.length > 0 && marcables.every((p) => marcados.has(p.id));
  const algunoMarcado = marcables.some((p) => marcados.has(p.id));
  const elegidosOcultos = elegidos.length - marcables.filter((p) => marcados.has(p.id)).length;
  const marcarTodos = () => setMarcados((antes) => {
    const sig = new Set(antes);
    for (const p of marcables) { if (todosMarcados) sig.delete(p.id); else sig.add(p.id); }
    return sig;
  });
  const marcar = (id: string) => setMarcados((antes) => {
    const sig = new Set(antes);
    if (!sig.delete(id)) sig.add(id);
    return sig;
  });
  const casillaTodas = (etiqueta: string) => (
    <input type="checkbox" className="lote-check" checked={todosMarcados} disabled={marcables.length === 0} aria-label={etiqueta} title={etiqueta}
      ref={(el) => { if (el) el.indeterminate = !todosMarcados && algunoMarcado; }} onChange={marcarTodos} />
  );

  async function confirmarDeshacer() {
    if (!deshaciendo?.pagoId) return;
    const p = deshaciendo;
    setDeshaciendo(null);
    try {
      await deshacerPagos([p.pagoId!]);
      setError('');
      cargar();
    } catch (e: any) {
      setError(e?.response?.data?.message || 'No se pudo deshacer el pago. Inténtalo de nuevo.');
    }
  }

  const accionesDe = (p: Pago): RowAction[] => {
    const acciones: RowAction[] = [];
    if (p.pagado) {
      acciones.push({ label: 'Corregir día o referencia', icon: <Pencil size={14} />, onClick: () => setCorrigiendo(p) });
      acciones.push({ label: 'Deshacer pago', icon: <Undo2 size={14} />, danger: true, onClick: () => setDeshaciendo(p) });
    } else {
      if (!p.sinTarifa) acciones.push({ label: 'Registrar pago', icon: <BadgeCheck size={14} />, onClick: () => setRegistrando([p]) });
      else acciones.push({ label: 'Definir la tarifa de este viaje', icon: <Tag size={14} />, hint: 'Sin tarifa no se puede registrar el pago: primero se define cuánto vale', onClick: () => definirTarifa(p.tipo, p.diaViaje) });
      acciones.push({
        label: 'Agregar extra o descuento', icon: <Scale size={14} />,
        onClick: () => setAjustando({ cedula: p.cedula, persona: p.persona, custodiaId: p.custodiaId }),
      });
    }
    return acciones;
  };

  return (
    <div className="page-container contab-pagina">
      <PageHeader
        eyebrow="Contabilidad"
        title="Pagos"
        description="Lo que cobra cada persona por cada viaje que llegó a su destino, y si ya se le pagó. Filtra por fecha, persona o estado en la cabecera de las columnas."
        actions={
          <>
            <FiltroEmpresas />
            <button className="btn-secondary" onClick={() => setRolAbierto(true)} disabled={pagos.length === 0} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <FileText size={16} /> Rol de pago y matriz
            </button>
            <button className="btn-secondary" onClick={() => setAjustesAbierto(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Scale size={16} /> Extras y descuentos
            </button>
            {puedeEscribir && (
              <button className="auth-btn" onClick={() => setRegistrando(resumen.pendientes)} disabled={resumen.pendientes.length === 0}
                title="Marca como pagado lo pendiente que ves en la lista" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Wallet size={16} /> Registrar pagos{resumen.pendientes.length > 0 ? ` (${resumen.pendientes.length})` : ''}
              </button>
            )}
          </>
        }
      />

      <ErrorBanner mensaje={error} />

      {!todas && (
        <p style={{ margin: '12px 0 0', fontSize: '0.8rem', color: '#4a5568' }}>
          Se ven los pagos de {ids.map((id) => emisores.find((e) => e.id === id)?.nombre).filter(Boolean).join(', ')}; los viajes por pagar se reparten según la línea de servicio de su cliente.
          Los que no se pueden asignar a una empresa salen como «Por asignar» y se suman aparte (+ $ por asignar); la empresa se confirma al registrar el pago.
        </p>
      )}

      {faltanTarifas.length > 0 && (
        <div role="alert" style={{ marginTop: 16, padding: '12px 16px', background: '#fffaf0', border: '1px solid #f6ad55', borderRadius: 10, color: '#7b341e', fontSize: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, marginBottom: 6 }}>
            <AlertTriangle size={16} /> Hay viajes sin tarifa: valen $0 y no se pueden registrar como pagados
          </div>
          <p style={{ margin: '0 0 8px' }}>
            Cada viaje se paga con la tarifa de su tipo vigente el día en que se hizo. Define la tarifa que falta (con la fecha desde la que rige) y los pagos se recalculan solos.
          </p>
          <ul style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
            {faltanTarifas.map((f) => (
              <li key={f.tipo}>
                <strong>{TIPO_LABEL[f.tipo] ?? f.tipo}</strong>: {f.cantidad} {plural(f.cantidad, 'pago')}, desde el viaje del {textoDia(f.desde)}.{' '}
                {f.tarifaDesde
                  ? `La primera tarifa existente empieza el ${textoDia(f.tarifaDesde)}.`
                  : 'Este tipo no tiene ninguna tarifa.'}{' '}
                {puedeEscribir && (
                  <button type="button" className="btn-secondary" style={{ padding: '2px 10px', fontSize: 12, marginLeft: 4 }} onClick={() => definirTarifa(f.tipo, f.desde)}>
                    Definir tarifa de {TIPO_LABEL[f.tipo] ?? f.tipo}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div style={{ marginTop: 16 }}>
        <KpiFila>
          <Contador titulo="Total de lo que ves" valor={dinero(resumen.total)} color="#2f855a" detalle={hayFiltros ? 'Con los filtros aplicados' : 'Todos los pagos'} />
          <Contador titulo="Por pagar" valor={dinero(resumen.porPagar)} color="#d97706" activo={soloEstado === 'Pendiente'} onClick={() => alternarEstado('Pendiente')} detalle={resumen.porAsignarN > 0 ? `+ ${dinero(resumen.porAsignarTotal)} por asignar` : `${resumen.pendientes.length} ${plural(resumen.pendientes.length, 'pago')} ${plural(resumen.pendientes.length, 'pendiente')}`} />
          <Contador titulo="Pagado" valor={dinero(resumen.pagado)} color="#2b6cb0" detalle="Ya registrado como pagado" activo={soloEstado === 'Pagado'} onClick={() => alternarEstado('Pagado')} />
          <Contador titulo="Personas" valor={resumen.personas} color="#d97706" detalle="Ver cuánto va a cada una" onClick={() => setVerPorPersona(true)} />
          <Contador titulo="Viajes" valor={resumen.viajes} color="#6b46c1" detalle="Que llegaron a su destino" />
          {resumen.sinTarifa > 0 && <Contador titulo="Sin tarifa" valor={resumen.sinTarifa} color="#c53030" detalle="Valen $0 hasta definir su tarifa (ver aviso)" />}
        </KpiFila>
      </div>

      <div className="filter-bar" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por persona, cédula, guía, cliente o placa..."
            style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }}
          />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Persona"
            onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
          />
          <FiltrarOrdenarMovil cf={cf} resultados={filas.length} />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
          <ExportTableButton
            titulo="Pagos de custodia"
            columns={COLUMNAS_EXPORTAR}
            defaultKeys={['persona', ...visibles]}
            rows={filas}
            getValue={valorExportar}
          />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      {/* En el celular no hay cabecera de tabla: la casilla «todas» va aquí. */}
      {puedeEscribir && marcables.length > 0 && (
        <label className="pagos-todas-movil">{casillaTodas('Marcar todas las visibles')} Marcar todas las visibles ({marcables.length})</label>
      )}

      <div className="admin-section">
        {loading && pagos.length === 0 ? (
          <div className="loading-state">Cargando pagos...</div>
        ) : pagos.length === 0 ? (
          <div className="empty-state">
            <div>Todavía no hay pagos: aparecen cuando un viaje de Custodias llega a su destino («Llegó»).</div>
          </div>
        ) : (
          <div className="tasks-table-wrapper tabla-tarjetas" ref={refTarjetas}>
            <table className="tasks-table resizable-table tabla-compacta" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 240 }}>
                    <span className="lote-celda">{puedeEscribir && casillaTodas('Marcar todas las visibles')}Persona <ColumnFilter cf={cf} col="persona" orden={cf.ordenDe('persona')} /></span>
                  </th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k], textAlign: ['monto', 'ajuste', 'total'].includes(k) ? 'right' : undefined }}>
                      {COLUMNAS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                  {puedeEscribir && <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>}
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay pagos que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                )}
                {filas.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <span className="lote-celda" style={{ maxWidth: '100%' }}>
                        {puedeEscribir && (
                          <input type="checkbox" className="lote-check" checked={sePuedePagar(p) && marcados.has(p.id)} disabled={!sePuedePagar(p)} onChange={() => marcar(p.id)}
                            aria-label={`Marcar el pago de ${p.persona}, guía ${p.numeroGuia}`}
                            title={p.pagado ? 'Ya está pagado' : p.sinTarifa ? 'Sin tarifa: primero se define cuánto vale' : undefined} />
                        )}
                        <span className="truncate" style={{ fontWeight: 600 }} title={p.persona}>{p.persona || '—'}</span>
                      </span>
                    </td>
                    {visibles.map((k) => {
                      switch (k) {
                        case 'estado':
                          return (
                            <td key={k}>
                              <span className="status-badge" style={p.pagado ? { background: '#2f855a1f', color: '#2f855a' } : { background: '#b7791f1f', color: '#b7791f' }}>
                                {ESTADO_PAGO(p)}
                              </span>
                            </td>
                          );
                        case 'empresa':
                          return (
                            <td key={k}>
                              <span className="truncate" style={p.emisorNombre ? undefined : { color: '#a0aec0' }}
                                title={p.emisorNombre ? undefined : 'Se elige la empresa al registrar el pago'}>
                                {empresaCorta(p.emisorNombre) || POR_ASIGNAR}
                              </span>
                            </td>
                          );
                        case 'pagadoEn': return <td key={k}>{p.pagadoEn ? textoDia(p.pagadoEn) : '—'}</td>;
                        case 'referencia': return <td key={k}><span className="truncate">{p.referencia || '—'}</span></td>;
                        case 'cedula': return <td key={k} style={{ fontFamily: 'monospace' }}>{p.cedula || '—'}</td>;
                        case 'fecha': return <td key={k}>{formatoDia(p.fecha)}</td>;
                        case 'guia': return <td key={k}><GuiaEnlace custodiaId={p.custodiaId} numero={p.numeroGuia} /></td>;
                        case 'rol': return <td key={k}>{p.rol}</td>;
                        case 'tipo': return <td key={k}>{TIPO_LABEL[p.tipo] ?? p.tipo}</td>;
                        case 'cliente': return <td key={k}><span className="truncate">{p.cliente || '—'}</span></td>;
                        case 'placa': return <td key={k} style={{ fontFamily: 'monospace' }}>{p.placa || '—'}</td>;
                        case 'monto':
                          return (
                            <td key={k} style={{ textAlign: 'right', fontWeight: 700, fontFamily: 'monospace', color: p.sinTarifa ? '#b45309' : '#2f855a' }} title={p.sinTarifa ? causaSinTarifa(p) : undefined}>
                              {montoTexto(p)}
                            </td>
                          );
                        case 'ajuste':
                          return (
                            <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace', color: p.ajuste < 0 ? '#c53030' : p.ajuste > 0 ? '#2f855a' : '#a0aec0' }}>
                              {p.ajuste === 0 ? '—' : `${p.ajuste > 0 ? '+' : '−'}${dinero(Math.abs(p.ajuste))}`}
                            </td>
                          );
                        case 'total':
                          return <td key={k} style={{ textAlign: 'right', fontWeight: 700, fontFamily: 'monospace' }}>{dinero(p.total)}</td>;
                        default: return <td key={k} />;
                      }
                    })}
                    {puedeEscribir && (
                      <td className="col-acciones"><RowActionsMenu actions={accionesDe(p)} /></td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {puedeEscribir && elegidos.length > 0 && (
        <div className="pagos-barra" role="region" aria-label="Pagos elegidos">
          <span>
            <strong>{elegidos.length} {plural(elegidos.length, 'seleccionado')}</strong> · <strong>{dinero(elegidos.reduce((s, p) => s + p.total, 0))}</strong>
            {elegidosOcultos > 0 && <em> ({elegidosOcultos} no {elegidosOcultos === 1 ? 'se ve' : 'se ven'} con los filtros)</em>}
          </span>
          <button type="button" className="auth-btn" onClick={() => setRegistrando(elegidos)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Wallet size={15} /> Registrar pago
          </button>
          <button type="button" className="btn-secondary" onClick={() => setMarcados(new Set())} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <X size={14} /> Quitar selección
          </button>
        </div>
      )}

      {verPorPersona && (
        <PorPersonaModal
          filas={filas}
          onPagar={puedeEscribir ? (lista) => { setVerPorPersona(false); setRegistrando(lista); } : undefined}
          onClose={() => setVerPorPersona(false)}
          onElegir={(valor) => { setVerPorPersona(false); cf.fijar('persona', filtroDeValores([valor])); }}
        />
      )}
      {rolAbierto && <RolDePagoModal pagos={pagos} onClose={() => setRolAbierto(false)} />}

      {ajustando && (
        <AjusteFormModal
          inicial={ajustando}
          pagos={pagos}
          onClose={() => setAjustando(null)}
          onGuardado={() => { setAjustando(null); cargar(); }}
        />
      )}

      {ajustesAbierto && <AjustesModal pagos={pagos} onClose={() => setAjustesAbierto(false)} onCambio={cargar} />}

      {registrando && (
        <RegistrarPagoModal pagos={registrando} onClose={() => setRegistrando(null)} onHecho={() => { setRegistrando(null); setMarcados(new Set()); cargar(); }} />
      )}
      {corrigiendo && (
        <RegistrarPagoModal editar={corrigiendo} onClose={() => setCorrigiendo(null)} onHecho={() => { setCorrigiendo(null); cargar(); }} />
      )}
      {deshaciendo && (
        <ConfirmDialog
          title="Deshacer pago"
          message={`Se quitará el registro del pago de ${dinero(deshaciendo.total)} a ${deshaciendo.persona} (${deshaciendo.numeroGuia}). Volverá a «Pendiente» y se calculará con la tarifa que regía el día del viaje.${deshaciendo.conciliado ? AVISO_CONCILIADO : ''}`}
          confirmLabel="Deshacer pago"
          danger
          onConfirm={confirmarDeshacer}
          onCancel={() => setDeshaciendo(null)}
        />
      )}
    </div>
  );
}

/** «A quién hay que pagar y cuánto»: lo que se ve en la lista, sumado por persona, de la que más se le debe a la que menos. */
function PorPersonaModal({ filas, onClose, onElegir, onPagar }: { filas: Pago[]; onClose: () => void; onElegir: (valor: string) => void; onPagar?: (pendientes: Pago[]) => void }) {
  const personas = new Map<string, { valor: string; persona: string; cedula: string; viajes: number; porPagar: number; pagado: number; sinTarifa: number; pendientes: Pago[] }>();
  for (const p of filas) {
    const valor = p.cedula || p.persona;
    const a = personas.get(valor) ?? { valor, persona: p.persona, cedula: p.cedula, viajes: 0, porPagar: 0, pagado: 0, sinTarifa: 0, pendientes: [] };
    a.viajes++;
    if (p.pagado) a.pagado += p.total;
    else if (p.sinTarifa) a.sinTarifa++;
    else { a.porPagar += p.total; a.pendientes.push(p); }
    personas.set(valor, a);
  }
  const lista = [...personas.values()].sort((a, b) => b.porPagar - a.porPagar || a.persona.localeCompare(b.persona, 'es'));
  const num = { textAlign: 'right' as const, fontFamily: 'monospace' };
  return (
    <FormModal title="Por persona" descripcion="Suma lo que se ve en la lista (respeta los filtros). Toca un nombre para ver sus viajes." onClose={onClose} onSubmit={onClose} submitLabel="Cerrar" sinCancelar tamano="lg">
      <div className="tasks-table-wrapper" data-tablas-vivas="off">
        <table className="tasks-table">
          <thead><tr><th>Persona</th><th style={num}>Viajes</th><th style={num}>Por pagar</th><th style={num}>Pagado</th>{onPagar && <th><span className="visually-hidden">Pagar</span></th>}</tr></thead>
          <tbody>
            {lista.map((x) => (
              <tr key={x.valor}>
                <td>
                  <button type="button" className="enlace-tabla" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', font: 'inherit', textAlign: 'left' }} onClick={() => onElegir(x.valor)}>{x.persona}</button>
                  {x.cedula && <div style={{ fontSize: 11, color: '#718096', fontFamily: 'monospace' }}>C.I. {x.cedula}</div>}
                  {x.sinTarifa > 0 && <div style={{ fontSize: 11, color: '#c53030' }}>{x.sinTarifa} sin tarifa</div>}
                </td>
                <td style={num}>{x.viajes}</td>
                <td style={{ ...num, fontWeight: 700 }}>{dinero(x.porPagar)}</td>
                <td style={num}>{dinero(x.pagado)}</td>
                {onPagar && (
                  <td style={{ textAlign: 'right' }}>
                    {x.pendientes.length > 0 && (
                      <button type="button" className="btn-secondary" style={{ padding: '3px 10px', fontSize: 12, whiteSpace: 'nowrap' }} onClick={() => onPagar(x.pendientes)}>
                        Pagar todo lo de esta persona
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </FormModal>
  );
}
