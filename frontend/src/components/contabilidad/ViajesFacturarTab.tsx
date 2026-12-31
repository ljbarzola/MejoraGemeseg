import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useSearchParams } from 'react-router-dom';
import { BadgeDollarSign, Eye, FilePlus2, FileText } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import ClearFiltersButton from '../common/ClearFiltersButton';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import ComoFuncionaBoton, { type AyudaContenido } from '../common/ComoFuncionaPanel';
import ExportTableButton from '../common/ExportTableButton';
import FiltroFecha from '../common/FiltroFecha';
import RowActionsMenu from '../common/RowActionsMenu';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { useTablaTarjetas } from '../../hooks/useTablaTarjetas';
import { ETIQUETA_NOVEDAD_COBRO, tituloNovedad } from '../../services/custodiaCobro.service';
import { descargarDetalleCobro, getViajesPorCobrar, guardarPreciosCobro, TEXTO_AVISO, type FilaCobro } from '../../services/contabilidad-cobro-viajes.service';
import { empresaCorta, useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { rangoDeAtajo, type FiltroFechaValor } from '../../utils/rangoFechas';
import { nombreSeguro } from '../../utils/archivos';
import { mensajeDe, textoDia, plural } from '../../utils/facturacion';
import { fechaHoraEC } from '../../utils/formatoCampo';
import { useToast } from '../../contexts/ToastContext';
import ConfirmDialog from '../common/ConfirmDialog';
import { borradorDe, pagoDeBorrador, totalBorrador, motivoConBorrador } from './borradorPrecio';
import HojaCobroDetalleModal from './HojaCobroDetalleModal';
import { FacturarViajesModal, PrecioCobroModal } from './HojaCobroModales';

const TIPO_LABEL: Record<string, string> = { HACIENDA: 'Hacienda', PUERTO: 'Contenedores', VIP: 'VIP' };
const usd = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `$ ${n.toFixed(2)}`);

const COLUMNAS: { key: string; label: string; corto?: string }[] = [
  { key: 'cliente', label: 'Cliente' },
  { key: 'empresa', label: 'Empresa que factura', corto: 'Empresa' },
  { key: 'fecha', label: 'Fecha' },
  { key: 'tipo', label: 'Tipo' },
  { key: 'ruta', label: 'Ruta' },
  { key: 'contenedor', label: 'Contenedor / lote', corto: 'Contenedor' },
  { key: 'novedades', label: 'Novedades para cobrar', corto: 'Novedades' },
  { key: 'firmada', label: 'Guía firmada', corto: 'Firmada' },
  { key: 'base', label: 'Valor base', corto: 'Base' },
  { key: 'extras', label: 'Adicionales', corto: 'Adic.' },
  { key: 'total', label: 'Total sin IVA', corto: 'Total' },
  { key: 'estado', label: 'Estado del cobro', corto: 'Estado' },
];
const POR_DEFECTO = ['cliente', 'fecha', 'novedades', 'firmada', 'base', 'extras', 'total', 'estado'];
const ANCHO: Record<string, number> = {
  cliente: 180, empresa: 100, fecha: 96, tipo: 112, ruta: 160, contenedor: 120, novedades: 230, firmada: 86,
  base: 76, extras: 76, total: 80, estado: 150,
};
const CON_FILTRO = ['cliente', 'empresa', 'fecha', 'tipo', 'novedades', 'firmada', 'estado'];

type EstadoCobro = 'NOVEDAD' | 'SIN_PRECIO' | 'LISTO' | 'FACTURADO';
const ETIQUETA_ESTADO: Record<EstadoCobro, string> = {
  NOVEDAD: 'Novedad nueva', SIN_PRECIO: 'Sin precio', LISTO: 'Por facturar', FACTURADO: 'Facturado',
};
const COLOR_ESTADO: Record<EstadoCobro, { color: string; fondo: string }> = {
  NOVEDAD: { color: '#975a16', fondo: '#fefcbf' },
  SIN_PRECIO: { color: '#c53030', fondo: '#c530301f' },
  LISTO: { color: '#2b6cb0', fondo: '#2b6cb01f' },
  FACTURADO: { color: '#2f855a', fondo: '#2f855a1f' },
};
const estadoDe = (f: FilaCobro): EstadoCobro =>
  f.facturaId ? 'FACTURADO' : f.novedadesNuevas > 0 ? 'NOVEDAD' : !((f.precioBase ?? 0) > 0) ? 'SIN_PRECIO' : 'LISTO';
type FilaTabla = FilaCobro & { estadoCobro: EstadoCobro; clienteClave: string };

const AYUDA: AyudaContenido = {
  titulo: 'Cómo se cobran los viajes de custodia',
  modulo: 'CUSTODIAS',
  quien: 'Operaciones registra las novedades para cobrar; Contabilidad pone el precio y factura aquí, en la app. Operaciones nunca ve montos.',
  pasos: [
    { pantalla: 'Custodias → Viajes → detalle del viaje', accion: 'Operaciones pulsa «Novedad para cobrar» (también con el viaje ya llegado) y anota qué pasó: espera extra, km adicionales, gasto adicional, custodio extra o pernocta, con la cantidad y el detalle.', resultado: 'A Contabilidad le llega un aviso en la campana y el viaje sale aquí como «Novedad nueva» hasta que le pones o revisas el precio.' },
    { pantalla: 'Contabilidad → Facturas → Viajes por cobrar', accion: 'Ves cada viaje que llegó con sus novedades. Marcas uno o varios y pulsas «Poner precio» (o abres el viaje para ajustarlo).', resultado: 'El valor base y los adicionales quedan guardados con su motivo en la bitácora (quién, cuándo, de cuánto a cuánto y por qué).' },
    { pantalla: 'Facturar', accion: 'Marcas los viajes de un cliente y pulsas «Facturar». Si el viaje no está ligado a un cliente con RUC, lo eliges o lo creas en ese mismo paso.', resultado: 'Se crea la factura en borrador (una línea por tipo y valor, más los adicionales de cada viaje). La revisas y la emites.' },
    { pantalla: 'Excel o PDF para el cliente', accion: 'Con los viajes marcados pulsas «Excel» o «PDF».', resultado: 'Sale el detalle de servicios con horas, novedades, valores y total con IVA, sin notas internas.' },
  ],
  tambien: { texto: 'La guía firmada es solo un aviso: no impide cobrar. El pago a los custodios sigue en Contabilidad → Pagos (la tarifa del personal no es el precio al cliente).' },
};

/** Mensaje de un error de descarga (el cuerpo llega como archivo, hay que leerlo). */

/**
 * «Viajes por cobrar» (Contabilidad → Facturas): EL ÚNICO lugar donde se cobran las custodias. Cada viaje que llegó, con sus
 * novedades para cobrar (las registra Operaciones), su precio (base + adicionales, con motivo y bitácora) y su estado; de
 * aquí sale la factura de la app y el Excel/PDF de respaldo para el cliente. Reemplaza a la «Hoja de cobro» y al modal de
 * un precio por tipo (2026-12-15).
 */
export default function ViajesFacturarTab({
  puedeEscribir, version, onAbrir, onCambio,
}: {
  puedeEscribir: boolean;
  version: number;
  onAbrir: (facturaId: number) => void;
  onCambio: () => void;
}) {
  const [params] = useSearchParams();
  const [periodo, setPeriodo] = useEstadoRecordado<FiltroFechaValor>('periodo', { atajo: '90', ...rangoDeAtajo('90') });
  const [filas, setFilas] = useState<FilaCobro[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [elegidos, setElegidos] = useState<Set<number>>(new Set());
  // Desde el aviso de una novedad se llega con `?guia=GEM-…`: la búsqueda arranca con esa guía.
  // Nombre propio: «busqueda» es el de la lista de facturas, que comparte la ruta con esta pestaña y pisaba la guía.
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda-viajes', '');
  const [modal, setModal] = useState<'precio' | 'facturar' | null>(null);
  const [soloUno, setSoloUno] = useState<FilaCobro | null>(null);
  const [detalle, setDetalle] = useState<FilaCobro | null>(null);
  const { showToast } = useToast();
  const { clave: claveEmpresas, variasMarcadas } = useEmpresasContab();

  const cargar = useCallback(() => {
    setLoading(true);
    getViajesPorCobrar({ desde: periodo.desde || undefined, hasta: periodo.hasta || undefined })
      .then((d) => { setFilas(d); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar los viajes. Inténtalo de nuevo.')))
      .finally(() => setLoading(false));
  }, [periodo.desde, periodo.hasta]);
  useEffect(() => { setElegidos(new Set()); cargar(); }, [cargar, version, claveEmpresas]);

  const datos = useMemo<FilaTabla[]>(() => {
    const orden: Record<EstadoCobro, number> = { NOVEDAD: 0, SIN_PRECIO: 1, LISTO: 2, FACTURADO: 3 };
    return filas
      .map((f) => ({ ...f, estadoCobro: estadoDe(f), clienteClave: f.clienteFacturable ? `id:${f.clienteFacturable.id}` : `txt:${f.cliente.trim().toLowerCase()}` }))
      .sort((a, b) => orden[a.estadoCobro] - orden[b.estadoCobro] || b.fecha.localeCompare(a.fecha) || a.id - b.id);
  }, [filas]);
  const columnas = COLUMNAS.filter((c) => c.key !== 'empresa' || variasMarcadas);
  const columnPrefs = useColumnPreferences('contabilidad-viajes-por-cobrar', POR_DEFECTO, { columnasBase: 2 });
  const visibles = columnPrefs.visible.filter((k) => columnas.some((c) => c.key === k));
  const refTarjetas = useTablaTarjetas();
  const tablaRef = useResizableColumns('contabilidad-viajes-por-cobrar', ['marca', 'guia', ...visibles, 'acciones']);

  const cf = useColumnFilters<FilaTabla>(datos, [
    { key: 'cliente', etiqueta: 'Cliente', tipo: 'valores', getValues: (f) => f.clienteFacturable?.nombre ?? f.cliente },
    { key: 'empresa', etiqueta: 'Empresa', tipo: 'valores', getValues: (f) => f.emisorSugeridoNombre ?? 'Por asignar' },
    { key: 'guia', etiqueta: 'Guía', tipo: 'texto', getValue: (f) => f.numeroGuia },
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', soloDia: true, getValue: (f) => f.fecha },
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', etiquetasConocidas: TIPO_LABEL, getValues: (f) => ({ valor: f.tipo, etiqueta: TIPO_LABEL[f.tipo] ?? f.tipo }) },
    { key: 'novedades', etiqueta: 'Novedades', tipo: 'valores', vacio: 'Sin novedades', getValues: (f) => f.novedades.map((n) => ({ valor: n.tipo, etiqueta: ETIQUETA_NOVEDAD_COBRO[n.tipo] })) },
    { key: 'firmada', etiqueta: 'Guía firmada', tipo: 'valores', getValues: (f) => (f.firmada ? 'Sí' : 'No') },
    {
      key: 'estado', etiqueta: 'Estado del cobro', tipo: 'valores', orden: ['NOVEDAD', 'SIN_PRECIO', 'LISTO', 'FACTURADO'],
      getValues: (f) => ({ valor: f.estadoCobro, etiqueta: ETIQUETA_ESTADO[f.estadoCobro] }),
    },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  // El enlace de un aviso llega con ?guia=: se ve ese viaje aunque haya filtros recordados o sea de hace meses.
  const guiaPedida = params.get('guia');
  const { limpiar: limpiarColumnas } = cf;
  useEffect(() => {
    if (!guiaPedida) return;
    setBusqueda(guiaPedida);
    setPeriodo({ atajo: '', desde: '', hasta: '' });
    limpiarColumnas();
  }, [guiaPedida, setBusqueda, setPeriodo, limpiarColumnas]);
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };
  const filasVisibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return cf.filas;
    return cf.filas.filter((f) => [f.numeroGuia, f.cliente, f.clienteFacturable?.nombre, f.contenedores, f.lotes, f.novedadesTexto].join(' ').toLowerCase().includes(q));
  }, [cf.filas, busqueda]);

  const elegidosLista = datos.filter((f) => elegidos.has(f.id));
  const clienteElegido = elegidosLista[0]?.clienteClave ?? null;
  const pendientesElegidos = elegidosLista.filter((f) => !f.facturaId);
  const alternar = (f: FilaTabla) => setElegidos((s) => {
    const n = new Set(s);
    if (n.has(f.id)) n.delete(f.id); else n.add(f.id);
    return n;
  });
  const marcables = filasVisibles.filter((f) => !f.facturaId);
  const todosMarcados = marcables.length > 0 && marcables.every((f) => elegidos.has(f.id));
  const marcarTodos = () => setElegidos(todosMarcados ? new Set() : new Set(marcables.map((f) => f.id)));
  const variosClientes = new Set(elegidosLista.map((f) => f.clienteClave)).size > 1;

  // El detalle para el cliente lo diseña el servidor (Excel y PDF, sin notas internas): la ventana solo pide el formato.
  const archivoCliente = async (formato: 'excel' | 'pdf') => {
    const blob = await descargarDetalleCobro(formato, elegidosLista.map((f) => f.id));
    const clientes = [...new Set(elegidosLista.map((f) => f.clienteFacturable?.nombre ?? f.cliente))];
    return { blob, nombre: `detalle_servicios_${nombreSeguro(clientes.length === 1 ? clientes[0] : 'clientes')}.${formato === 'excel' ? 'xlsx' : 'pdf'}` };
  };

  const abrirPrecio = (f?: FilaCobro) => { setSoloUno(f ?? null); setModal('precio'); };
  const abrirFacturar = (f?: FilaCobro) => {
    if (!f && variosClientes) { setError('Una factura es de un solo cliente: marca solo los viajes de un cliente.'); return; }
    setError('');
    setSoloUno(f ?? null);
    setModal('facturar');
  };
  const viajesModal = soloUno ? [soloUno] : pendientesElegidos;

  const conBorrador = pendientesElegidos.filter((f) => borradorDe(f));
  const [porConfirmar, setPorConfirmar] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  async function confirmarBorradores() {
    if (confirmando) return;
    setConfirmando(true);
    const fallidos: string[] = [];
    for (const f of conBorrador) {
      const b = borradorDe(f)!;
      try {
        await guardarPreciosCobro({ custodiaIds: [f.id], ...pagoDeBorrador(b), motivo: motivoConBorrador('', b, true) });
      } catch (e) {
        console.error(e);
        fallidos.push(`${f.numeroGuia}: ${mensajeDe(e, 'no se pudo guardar')}`);
      }
    }
    setConfirmando(false);
    setPorConfirmar(false);
    setElegidos(new Set());
    onCambio();
    cargar();
    if (fallidos.length) showToast(`No se confirmaron: ${fallidos.join('; ')}`, 'error');
    else showToast('Precios confirmados', 'success');
  }

  const celda = (k: string, f: FilaTabla) => {
    switch (k) {
      case 'cliente':
        return f.clienteFacturable
          ? <span className="truncate" style={{ fontWeight: 600 }} title={`${f.clienteFacturable.nombre}${f.clienteFacturable.identificacion ? ` · ${f.clienteFacturable.identificacion}` : ''}`}>{f.clienteFacturable.nombre}</span>
          : (
            <div className="monitoreo-celda-doble" style={{ display: 'flex', flexDirection: 'column' }}>
              <span className="truncate" style={{ fontWeight: 600 }} title={f.cliente}>{f.cliente}</span>
              <span style={{ fontSize: 11, color: '#b7791f' }} title="No está ligado a un cliente con RUC: se elige o se crea al facturar">Sin vincular</span>
            </div>
          );
      case 'empresa': return f.emisorSugeridoNombre
        ? <span className="truncate" title={`Sugerida por la línea de servicio: ${f.emisorSugeridoNombre}`} style={{ fontStyle: 'italic' }}>{empresaCorta(f.emisorSugeridoNombre)}</span>
        : <span style={{ color: '#a0aec0' }} title="Se elige al facturar">Por asignar</span>;
      case 'fecha': return textoDia(f.fecha);
      case 'tipo': return TIPO_LABEL[f.tipo] ?? f.tipo;
      case 'ruta': return <span className="truncate" title={`${f.origen} → ${f.destino}`}>{f.origen || '—'} → {f.destino || '—'}</span>;
      case 'contenedor': return <span className="truncate" title={`${f.contenedores}${f.lotes ? ` · lote ${f.lotes}` : ''}`}>{f.contenedores || '—'}{f.lotes ? ` · ${f.lotes}` : ''}</span>;
      case 'novedades':
        if (f.novedades.length === 0) return <span style={{ color: '#a0aec0' }}>Sin novedades</span>;
        return (
          <a href="#detalle" className="enlace-tabla" onClick={(e) => { e.preventDefault(); setDetalle(f); }} title={f.novedadesTexto}
            style={{ display: 'flex', flexDirection: 'column', fontWeight: 400, color: '#975a16', minWidth: 0 }}>
            <span className="truncate" style={{ fontWeight: 700 }}>{tituloNovedad(f.novedades[0])}</span>
            <span className="truncate" style={{ fontSize: 11 }}>{f.novedades.length > 1 ? `y ${f.novedades.length - 1} más · ` : ''}{f.novedades[0].detalle}</span>
          </a>
        );
      case 'firmada': return f.firmada
        ? <span className="status-badge" style={{ background: '#2f855a1f', color: '#2f855a' }} title={f.firmaOrigen === 'DIGITAL' ? 'Firma digital del cliente' : 'Confirmada por Operaciones'}>Sí</span>
        : <span className="status-badge" style={{ background: '#b7791f1f', color: '#b7791f' }} title="Es solo un aviso: no impide cobrar">Falta</span>;
      case 'base': {
        const b = borradorDe(f);
        return b ? <span title={b.texto} style={{ color: '#718096' }}>{usd(b.monto)} <small>borrador</small></span> : <span style={{ whiteSpace: 'nowrap' }}>{usd(f.precioBase)}</span>;
      }
      case 'extras': {
        const b = borradorDe(f);
        if (b?.adicionales) return <span title={b.adicionales.detalle} style={{ color: '#718096' }}>{usd(b.adicionales.monto)} <small>borrador</small></span>;
        return f.precioExtras > 0 ? <span title={f.extrasDetalle}>{usd(f.precioExtras)}</span> : '—';
      }
      case 'total': {
        const b = borradorDe(f);
        return b ? <span title={b.texto} style={{ color: '#718096' }}>{usd(totalBorrador(b))} <small>borrador</small></span> : <strong>{usd(f.total)}</strong>;
      }
      case 'estado': {
        const c = COLOR_ESTADO[f.estadoCobro];
        return (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', minWidth: 0 }}>
            <span className="status-badge" style={{ background: c.fondo, color: c.color }}
              title={f.facturaId ? `Factura ${f.facturaNumero ?? '(borrador)'}` : f.avisos.map((a) => TEXTO_AVISO[a]).join(' · ') || undefined}>
              {ETIQUETA_ESTADO[f.estadoCobro]}
            </span>
            {f.facturaId && <span className="truncate" style={{ fontSize: 11, color: '#4a5568', maxWidth: '100%' }}>{f.facturaNumero ?? 'Borrador'}</span>}
          </div>
        );
      }
      default: return null;
    }
  };

  const valorExportar = (f: FilaTabla, k: string) => {
    switch (k) {
      case 'guia': return f.numeroGuia;
      case 'cliente': return f.clienteFacturable?.nombre ?? f.cliente;
      case 'empresa': return f.emisorSugeridoNombre ?? 'Por asignar';
      case 'fecha': return textoDia(f.fecha);
      case 'tipo': return TIPO_LABEL[f.tipo] ?? f.tipo;
      case 'ruta': return `${f.origen} → ${f.destino}`;
      case 'contenedor': return [f.contenedores, f.lotes].filter(Boolean).join(' · ');
      case 'novedades': return f.novedadesTexto;
      case 'firmada': return f.firmada ? 'Sí' : 'No';
      case 'base': return f.precioBase ?? '';
      case 'extras': return f.precioExtras || '';
      case 'total': return f.total ?? '';
      case 'estado': return f.facturaNumero ? `Factura ${f.facturaNumero}` : ETIQUETA_ESTADO[f.estadoCobro];
      case 'salida': return f.salida ? fechaHoraEC(f.salida) : '';
      default: return '';
    }
  };

  return (
    <>
      <ErrorBanner mensaje={error} />
      <div className="filter-bar" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <input
            value={busqueda} onChange={(e) => setBusqueda(e.target.value)} aria-label="Buscar viaje"
            placeholder="Ej: GEM-0042, Guangala o lote L-601"
            style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }}
          />
          <FiltroFecha propio label="Fecha del viaje" valor={periodo} onChange={setPeriodo} title="Día de salida del viaje (hora de Ecuador)" />
        </div>
        <div className="filter-bar-actions">
          <ComoFuncionaBoton contenido={AYUDA} descripcion="Cómo se cobra una custodia, paso a paso" />
          <ColumnPickerMenu columns={columnas} visible={columnPrefs.visible} pinned={columnPrefs.pinned} maxPinned={columnPrefs.maxPinned} fixedLabel="Guía" onApply={(keys, fijas) => columnPrefs.set(keys, fijas)} />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
          <ExportTableButton
            titulo="Viajes por cobrar"
            columns={[{ key: 'guia', label: 'Guía' }, ...columnas, { key: 'salida', label: 'Salida real' }]}
            defaultKeys={['guia', ...POR_DEFECTO]}
            rows={filasVisibles}
            getValue={valorExportar}
          />
        </div>
      </div>

      <div className="filter-bar" style={{ marginTop: 8 }}>
        <div className="filter-bar-fields">
          <p style={{ margin: 0, fontSize: 13, color: '#4a5568' }}>
            {elegidosLista.length > 0
              ? `${elegidosLista.length} ${plural(elegidosLista.length, 'viaje')} ${plural(elegidosLista.length, 'marcado')} · total sin IVA ${usd(elegidosLista.reduce((s, f) => s + (f.total ?? 0), 0))}${variosClientes ? ' · ojo: son de varios clientes' : ''}`
              : 'Viajes que llegaron con sus novedades para cobrar. Marca los de un cliente para ponerles precio y facturarlos.'}
          </p>
        </div>
        <div className="filter-bar-actions">
          {puedeEscribir && (
            <button type="button" className="btn-secondary" disabled={pendientesElegidos.length === 0} onClick={() => abrirPrecio()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <BadgeDollarSign size={16} /> Poner precio ({pendientesElegidos.length})
            </button>
          )}
          {puedeEscribir && conBorrador.length > 0 && (
            <button type="button" className="btn-secondary" onClick={() => setPorConfirmar(true)}>
              Confirmar borradores ({conBorrador.length})
            </button>
          )}
          {puedeEscribir && (
            <button type="button" className="auth-btn" disabled={pendientesElegidos.length === 0} onClick={() => abrirFacturar()} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              title={variosClientes ? 'Una factura es de un solo cliente' : undefined}>
              <FilePlus2 size={16} /> Facturar ({pendientesElegidos.length})
            </button>
          )}
          <ExportTableButton
            etiqueta="Detalle para el cliente"
            className="btn-secondary btn-exportar-visible"
            titulo="Detalle de servicios"
            disabled={elegidosLista.length === 0}
            disabledTitle="Marca los viajes que quieres en el detalle"
            documento={{
              nombre: 'Detalle para el cliente',
              detalle: `El detalle de ${elegidosLista.length} ${plural(elegidosLista.length, 'viaje')} marcado(s), sin notas internas.`,
              excel: () => archivoCliente('excel'),
              pdf: () => archivoCliente('pdf'),
            }}
          />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading && filas.length === 0 ? (
          <div className="loading-state">Cargando viajes...</div>
        ) : filas.length === 0 ? (
          <div className="empty-state"><div>No hay viajes que hayan llegado en estas fechas.</div></div>
        ) : (
          <div className="tasks-table-wrapper tabla-tarjetas viajes-cobro" ref={refTarjetas}>
            <table className="tasks-table resizable-table tabla-compacta" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 36 }}>
                    <input type="checkbox" checked={todosMarcados} onChange={marcarTodos} aria-label="Marcar todos los viajes por cobrar de la lista" />
                  </th>
                  <th style={{ width: 100 }}>Guía <ColumnFilter cf={cf} col="guia" orden={cf.ordenDe('guia')} /></th>
                  {visibles.map((k) => {
                    const c = columnas.find((x) => x.key === k)!;
                    return (
                      <th key={k} style={{ width: ANCHO[k] }}>
                        <span title={c.label}>{c.corto ?? c.label}</span>
                        {CON_FILTRO.includes(k) && <> <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} /></>}
                      </th>
                    );
                  })}
                  <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                </tr>
              </thead>
              <tbody>
                {filasVisibles.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 3} mensaje="No hay viajes que coincidan con la búsqueda o los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                )}
                {filasVisibles.map((f) => {
                  const otroCliente = !!clienteElegido && !elegidos.has(f.id) && clienteElegido !== f.clienteClave;
                  return (
                    <tr key={f.id} style={otroCliente || f.facturaId ? { opacity: 0.6 } : undefined}>
                      <td>
                        <input type="checkbox" checked={elegidos.has(f.id)} disabled={!!f.facturaId} onChange={() => alternar(f)}
                          title={f.facturaId ? 'Ya está facturado' : otroCliente ? 'Es de otro cliente: una factura es de un solo cliente' : undefined}
                          aria-label={`Marcar el viaje ${f.numeroGuia}`} />
                      </td>
                      <td>
                        <a href="#detalle" className="enlace-tabla" style={{ fontFamily: 'monospace', fontWeight: 600 }} title="Ver el viaje, sus novedades y la bitácora del precio"
                          onClick={(e) => { e.preventDefault(); setDetalle(f); }}>
                          {f.numeroGuia}
                        </a>
                      </td>
                      {visibles.map((k) => <td key={k}>{celda(k, f)}</td>)}
                      <td className="col-acciones">
                        <RowActionsMenu actions={[
                          { label: 'Ver detalle y novedades', icon: <Eye size={15} />, onClick: () => setDetalle(f) },
                          ...(puedeEscribir && !f.facturaId ? [
                            { label: f.precioBase === null ? 'Poner precio' : 'Ajustar precio', icon: <BadgeDollarSign size={15} />, onClick: () => abrirPrecio(f) },
                            { label: 'Facturar este viaje', icon: <FilePlus2 size={15} />, onClick: () => abrirFacturar(f) },
                          ] : []),
                          ...(f.facturaId ? [{ label: `Abrir la factura ${f.facturaNumero ?? '(borrador)'}`, icon: <FileText size={15} />, onClick: () => onAbrir(f.facturaId!) }] : []),
                        ]} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modal === 'precio' && viajesModal.length > 0 && (
        <PrecioCobroModal viajes={viajesModal} onClose={() => setModal(null)} onGuardado={() => { setModal(null); onCambio(); cargar(); }} />
      )}
      {porConfirmar && (
        <ConfirmDialog title="Confirmar borradores de precio" confirmLabel={confirmando ? 'Confirmando…' : 'Confirmar'}
          message={`${conBorrador.map((f) => `${f.numeroGuia}: ${usd(totalBorrador(borradorDe(f)!))}`).join(' · ')}. Sin IVA.`}
          onConfirm={() => void confirmarBorradores()} onCancel={() => setPorConfirmar(false)} />
      )}
      {modal === 'facturar' && viajesModal.length > 0 && (
        <FacturarViajesModal
          viajes={viajesModal}
          onClose={() => setModal(null)}
          onVinculado={cargar}
          onCreada={(id) => { setModal(null); setElegidos(new Set()); onCambio(); cargar(); onAbrir(id); }}
        />
      )}
      {detalle && (
        <HojaCobroDetalleModal
          fila={filas.find((x) => x.id === detalle.id) ?? detalle} puedeEscribir={puedeEscribir}
          onClose={() => setDetalle(null)} onCambio={() => { onCambio(); cargar(); }}
        />
      )}
    </>
  );
}
