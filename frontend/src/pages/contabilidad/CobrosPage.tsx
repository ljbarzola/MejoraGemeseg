import './contabilidad-ux.css';
import SelectPropio from '../../components/contabilidad/SelectPropio';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useSearchParams } from 'react-router-dom';
import { BellRing, History, Undo2, Wallet } from 'lucide-react';
import PageHeader from '../../components/common/PageHeader';
import PageTabs, { type PageTab } from '../../components/common/PageTabs';
import ErrorBanner from '../../components/common/ErrorBanner';
import { PorCobrarTab, RecordatoriosEnviadosTab } from '../../components/contabilidad/RecordatoriosCobro';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import FiltrarOrdenarMovil from '../../components/common/FiltrarOrdenarMovil';
import ColumnPickerMenu from '../../components/common/ColumnPickerMenu';
import ExportTableButton from '../../components/common/ExportTableButton';
import ConfirmDialog from '../../components/common/ConfirmDialog';
import FiltroFecha from '../../components/common/FiltroFecha';
import FormModal from '../../components/common/FormModal';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../components/common/ColumnFilter';
import RowActionsMenu, { type RowAction } from '../../components/common/RowActionsMenu';
import RegistrarCobroModal from '../../components/contabilidad/RegistrarCobroModal';
import FiltroEmpresas from '../../components/contabilidad/FiltroEmpresas';
import { empresaCorta, useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { Contador, KpiFila, dinero } from '../../components/ventas/dashboard/DashboardBits';
import { usePermissions } from '../../hooks/usePermissions';
import { useToast } from '../../contexts/ToastContext';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import { useTablaTarjetas } from '../../hooks/useTablaTarjetas';
import { filtroDeValores } from '../../utils/columnFilters';
import { useResizableColumns } from '../../hooks/useResizableColumns';
import { deshacerCobro, getCobros, getFacturas, type Cobro, type CobroForma, type Factura } from '../../services/contabilidad.service';
import { rangoDeAtajo, type FiltroFechaValor } from '../../utils/rangoFechas';
import { AVISO_CONCILIADO, FORMA_LABEL, hoyIso, mensajeDe, sumarDias, textoDia } from '../../utils/facturacion';

type Pestana = 'cobros' | 'por-cobrar' | 'enviados';
const PESTANAS: PageTab<Pestana>[] = [
  { key: 'cobros', label: 'Cobros', icon: Wallet, title: 'Los abonos que ya hicieron tus clientes' },
  { key: 'por-cobrar', label: 'Por cobrar', icon: BellRing, title: 'Facturas vencidas o por vencer, con el botón para enviar recordatorios' },
  { key: 'enviados', label: 'Recordatorios enviados', icon: History, title: 'Cuándo se envió cada recordatorio de cobro' },
];

const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const COLUMNAS: { key: string; label: string }[] = [
  { key: 'factura', label: 'Factura' },
  { key: 'empresa', label: 'Empresa' },
  { key: 'cliente', label: 'Cliente' },
  { key: 'monto', label: 'Monto' },
  { key: 'forma', label: 'Forma de pago' },
  { key: 'banco', label: 'Banco' },
  { key: 'referencia', label: 'Referencia' },
  { key: 'observaciones', label: 'Observaciones' },
];
const COLUMNAS_POR_DEFECTO = ['factura', 'cliente', 'monto', 'forma', 'banco', 'referencia'];
const ANCHO: Record<string, number> = { empresa: 100, factura: 165, cliente: 190, monto: 105, forma: 130, banco: 130, referencia: 160, observaciones: 200 };
const COLUMNAS_EXPORTAR = [{ key: 'fecha', label: 'Fecha' }, ...COLUMNAS];

function valorExportar(c: Cobro, key: string): string | number {
  switch (key) {
    case 'fecha': return textoDia(c.fecha);
    case 'factura': return c.facturaNumero ?? '';
    case 'empresa': return c.emisorNombre ?? '';
    case 'cliente': return c.clienteNombre;
    case 'monto': return c.monto;
    case 'forma': return FORMA_LABEL[c.forma] ?? c.forma;
    case 'banco': return c.banco ?? '';
    case 'referencia': return c.referencia ?? '';
    case 'observaciones': return c.observaciones ?? '';
    default: return '';
  }
}

/**
 * Cobros (Contabilidad): todos los abonos registrados a las facturas en un rango de fechas. «Registrar cobro» pide
 * primero la factura (solo las emitidas con saldo) y luego abre la misma ventana que el detalle de la factura.
 */
export default function CobrosPage() {
  const { canWrite } = usePermissions();
  const puedeEscribir = canWrite('CONTABILIDAD');
  const { showToast } = useToast();
  const [params, setParams] = useSearchParams();
  const p = params.get('pestana');
  const pestana: Pestana = p === 'por-cobrar' || p === 'enviados' ? p : 'cobros';
  const irA = (k: Pestana) => setParams(k === 'cobros' ? {} : { pestana: k }, { replace: true });
  // Sube cuando se envía un recordatorio: «Recordatorios enviados» se recarga.
  const [versionRec, setVersionRec] = useState(0);

  const [cobros, setCobros] = useState<Cobro[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const [periodo, setPeriodo] = useEstadoRecordado<FiltroFechaValor>('periodo', { atajo: '90', ...rangoDeAtajo('90') });
  const { desde, hasta } = periodo;
  const [eligiendo, setEligiendo] = useState(false);
  const [cobrando, setCobrando] = useState<Factura | null>(null);
  const [deshaciendo, setDeshaciendo] = useState<Cobro | null>(null);

  // Filtro «Empresas» (arriba a la derecha): viaja solo en la consulta; aquí se vuelve a cargar cuando cambia.
  const { clave: claveEmpresas, variasMarcadas } = useEmpresasContab();

  const cargar = useCallback(() => {
    setLoading(true);
    getCobros({ desde: desde || undefined, hasta: hasta || undefined })
      .then((d) => { setCobros(d); setError(''); })
      .catch((e) => setError(mensajeDe(e, 'No se pudieron cargar los cobros. Inténtalo de nuevo.')))
      .finally(() => setLoading(false));
  }, [desde, hasta, claveEmpresas]);
  useEffect(cargar, [cargar]);

  const columnPrefs = useColumnPreferences('contabilidad-cobros', COLUMNAS_POR_DEFECTO);
  // Con más de una empresa marcada cada cobro dice de cuál es: la columna «Empresa» sale sola.
  const visibles = useMemo(() => {
    const lista = columnPrefs.visible.filter((k) => COLUMNAS.some((c) => c.key === k));
    if (variasMarcadas && !lista.includes('empresa')) lista.splice(Math.max(0, lista.indexOf('factura') + 1), 0, 'empresa');
    return lista;
  }, [columnPrefs.visible, variasMarcadas]);
  const refTarjetas = useTablaTarjetas();
  const tablaRef = useResizableColumns('contabilidad-cobros', ['fecha', ...visibles, 'acciones']);

  const cf = useColumnFilters<Cobro>(cobros, [
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', soloDia: true, getValue: (c) => c.fecha.slice(0, 10) },
    { key: 'factura', etiqueta: 'Factura', tipo: 'texto', getValue: (c) => c.facturaNumero },
    { key: 'empresa', etiqueta: 'Empresa', tipo: 'valores', getValues: (c) => c.emisorNombre ?? 'Sin empresa' },
    { key: 'cliente', etiqueta: 'Cliente', tipo: 'valores', getValues: (c) => c.clienteNombre },
    { key: 'monto', etiqueta: 'Monto', tipo: 'numero', getValue: (c) => c.monto, formato: (n) => dinero(n) },
    { key: 'forma', etiqueta: 'Forma de pago', tipo: 'valores', etiquetasConocidas: FORMA_LABEL, getValues: (c) => ({ valor: c.forma, etiqueta: FORMA_LABEL[c.forma] ?? c.forma }) },
    { key: 'banco', etiqueta: 'Banco', tipo: 'valores', vacio: 'Sin banco', getValues: (c) => c.banco },
    { key: 'referencia', etiqueta: 'Referencia', tipo: 'texto', getValue: (c) => c.referencia },
    { key: 'observaciones', etiqueta: 'Observaciones', tipo: 'texto', getValue: (c) => c.observaciones },
  ]);
  const hayFiltros = !!busqueda || cf.hayFiltros;
  const limpiarTodo = () => { setBusqueda(''); cf.limpiar(); };

  // Desde la cifra «Cobrado» del Dashboard: ?desde=&hasta=&cliente= (se aplican una vez y se quitan de la URL).
  const { fijarVarios, limpiar } = cf;
  useEffect(() => {
    const d = params.get('desde');
    const h = params.get('hasta');
    if (!d || !h) return;
    const cliente = params.get('cliente');
    setPeriodo({ atajo: 'personalizado', desde: d, hasta: h });
    limpiar();
    if (cliente) fijarVarios({ cliente: filtroDeValores([cliente]) });
    setBusqueda('');
    setParams({}, { replace: true });
  }, [params, setParams, fijarVarios, limpiar, setPeriodo, setBusqueda]);

  const filas = useMemo(() => {
    const q = sinTildes(busqueda.trim());
    if (!q) return cf.filas;
    return cf.filas.filter((c) => sinTildes([c.facturaNumero, c.clienteNombre, c.referencia, c.banco].filter(Boolean).join(' ')).includes(q));
  }, [cf.filas, busqueda]);

  // Cifras de lo que se ve: cambian con cada filtro.
  const resumen = useMemo(() => {
    const porForma = new Map<CobroForma, number>();
    for (const c of filas) porForma.set(c.forma, (porForma.get(c.forma) ?? 0) + c.monto);
    // Misma definición que «Cobrado» del Dashboard: dinero que entró. Lo que el cliente retuvo (RETENCION) baja la deuda
    // pero no es dinero cobrado, así que va aparte.
    const retenido = filas.filter((c) => c.forma === 'RETENCION').reduce((s, c) => s + c.monto, 0);
    return {
      total: filas.reduce((s, c) => s + c.monto, 0) - retenido,
      retenido,
      abonos: filas.length,
      porForma: Array.from(porForma.entries()).sort((a, b) => b[1] - a[1]),
    };
  }, [filas]);

  async function confirmarDeshacer() {
    if (!deshaciendo) return;
    const c = deshaciendo;
    setDeshaciendo(null);
    try {
      await deshacerCobro(c.id);
      showToast('Cobro deshecho', 'success');
      cargar();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo deshacer el cobro. Inténtalo de nuevo.'));
    }
  }

  const accionesDe = (c: Cobro): RowAction[] => [
    { label: 'Deshacer cobro', icon: <Undo2 size={14} />, danger: true, onClick: () => setDeshaciendo(c) },
  ];

  return (
    <div className="page-container contab-pagina">
      <PageHeader
        eyebrow="Contabilidad"
        title="Cobros"
        description="Los abonos que han hecho tus clientes a sus facturas. Filtra por fecha, cliente o forma de pago."
        actions={
          <>
            <FiltroEmpresas />
            {puedeEscribir && (
              <button className="auth-btn" onClick={() => setEligiendo(true)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Wallet size={16} /> Registrar cobro
              </button>
            )}
          </>
        }
      />

      <PageTabs tabs={PESTANAS} value={pestana} onChange={irA} label="Secciones de Cobros" />

      {pestana === 'por-cobrar' && <PorCobrarTab puedeEscribir={puedeEscribir} version={versionRec} onCambio={() => setVersionRec((v) => v + 1)} />}
      {pestana === 'enviados' && <RecordatoriosEnviadosTab version={versionRec} />}

      {pestana === 'cobros' && (
      <>
      <ErrorBanner mensaje={error} />

      <div style={{ marginTop: 16 }}>
        <KpiFila>
          <Contador titulo="Dinero cobrado" valor={dinero(resumen.total)} color="#2f855a" detalle={resumen.retenido > 0 ? `Sin contar ${dinero(resumen.retenido)} retenidos` : (hayFiltros ? 'Sin retenciones, con los filtros' : 'Lo que entró, sin retenciones')} />
          <Contador titulo="Abonos" valor={resumen.abonos} color="#2b6cb0" detalle="Cobros registrados" />
          {resumen.porForma.slice(0, 4).map(([forma, monto]) => (
            <Contador key={forma} titulo={FORMA_LABEL[forma] ?? forma} valor={dinero(monto)} color="#6b46c1" detalle="Cobrado con esta forma" />
          ))}
        </KpiFila>
      </div>

      <div className="filter-bar" style={{ marginTop: 16 }}>
        <div className="filter-bar-fields">
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por factura, cliente, banco o referencia..."
            style={{ flex: '1 1 200px', minWidth: 160, padding: '8px 12px', borderRadius: 4, border: '1px solid #ddd', fontSize: 13, boxSizing: 'border-box' }}
          />
          <FiltroFecha propio label="Fecha del cobro" valor={periodo} onChange={setPeriodo} title="Día en que se recibió el pago" />
        </div>
        <div className="filter-bar-actions">
          <ColumnPickerMenu
            columns={COLUMNAS}
            visible={columnPrefs.visible}
            pinned={columnPrefs.pinned}
            maxPinned={columnPrefs.maxPinned}
            fixedLabel="Fecha"
            onApply={(keys, fijas) => columnPrefs.set(keys, fijas)}
          />
          <FiltrarOrdenarMovil cf={cf} resultados={filas.length} />
          <ClearFiltersButton onClear={limpiarTodo} disabled={!hayFiltros} />
          <ExportTableButton titulo="Cobros" columns={COLUMNAS_EXPORTAR} defaultKeys={['fecha', ...visibles]} rows={filas} getValue={valorExportar} />
        </div>
      </div>

      <ChipsFiltros cf={cf} />

      <div className="admin-section">
        {loading && cobros.length === 0 ? (
          <div className="loading-state">Cargando cobros...</div>
        ) : cobros.length === 0 ? (
          <div className="empty-state"><div>No hay cobros registrados en estas fechas.</div></div>
        ) : (
          <div className="tasks-table-wrapper tabla-tarjetas" ref={refTarjetas}>
            <table className="tasks-table resizable-table tabla-compacta" ref={tablaRef} data-fijas={columnPrefs.fijas}>
              <thead>
                <tr>
                  <th style={{ width: 105 }}>Fecha <ColumnFilter cf={cf} col="fecha" orden={cf.ordenDe('fecha')} /></th>
                  {visibles.map((k) => (
                    <th key={k} style={{ width: ANCHO[k], textAlign: k === 'monto' ? 'right' : undefined }}>
                      {COLUMNAS.find((c) => c.key === k)!.label} <ColumnFilter cf={cf} col={k} orden={cf.ordenDe(k)} />
                    </th>
                  ))}
                  {puedeEscribir && <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>}
                </tr>
              </thead>
              <tbody>
                {filas.length === 0 && (
                  <FilaSinResultados columnas={visibles.length + 2} mensaje="No hay cobros que coincidan con los filtros." onLimpiar={hayFiltros ? limpiarTodo : undefined} />
                )}
                {filas.map((c) => (
                  <tr key={c.id}>
                    <td>{textoDia(c.fecha)}</td>
                    {visibles.map((k) => {
                      switch (k) {
                        case 'factura': return <td key={k} style={{ fontFamily: 'monospace' }}>{c.facturaNumero ?? '—'}</td>;
                        case 'empresa': return <td key={k}><span className="truncate" title={c.emisorNombre ?? ''}>{empresaCorta(c.emisorNombre) || '—'}</span></td>;
                        case 'cliente': return <td key={k}><span className="truncate" title={c.clienteNombre}>{c.clienteNombre}</span></td>;
                        case 'monto': return <td key={k} style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: '#2f855a' }}>{dinero(c.monto)}</td>;
                        case 'forma': return <td key={k}>{FORMA_LABEL[c.forma] ?? c.forma}</td>;
                        case 'banco': return <td key={k}><span className="truncate">{c.banco || '—'}</span></td>;
                        case 'referencia': return <td key={k}><span className="truncate">{c.referencia || '—'}</span></td>;
                        case 'observaciones': return <td key={k}><span className="truncate">{c.observaciones || '—'}</span></td>;
                        default: return <td key={k} />;
                      }
                    })}
                    {puedeEscribir && <td className="col-acciones"><RowActionsMenu actions={accionesDe(c)} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      </>
      )}

      {eligiendo && (
        <ElegirFacturaModal onClose={() => setEligiendo(false)} onElegida={(f) => { setEligiendo(false); setCobrando(f); }} />
      )}
      {cobrando && (
        <RegistrarCobroModal factura={cobrando} onClose={() => setCobrando(null)} onHecho={() => { setCobrando(null); showToast('Cobro registrado', 'success'); cargar(); }} />
      )}
      {deshaciendo && (
        <ConfirmDialog
          title="Deshacer cobro"
          message={`Se quitará el cobro de ${dinero(deshaciendo.monto)} de ${deshaciendo.clienteNombre} (factura ${deshaciendo.facturaNumero ?? 'sin número'}). El saldo de la factura volverá a subir.${deshaciendo.conciliado ? AVISO_CONCILIADO : ''}`}
          confirmLabel="Deshacer cobro"
          danger
          onConfirm={confirmarDeshacer}
          onCancel={() => setDeshaciendo(null)}
        />
      )}
    </div>
  );
}

/** Primer paso de «Registrar cobro»: elegir una factura emitida que todavía tenga saldo. */
function ElegirFacturaModal({ onClose, onElegida }: { onClose: () => void; onElegida: (f: Factura) => void }) {
  const [lista, setLista] = useState<Factura[] | null>(null);
  const [facturaId, setFacturaId] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    // Las pendientes pueden ser de cualquier fecha: se pide un rango amplio y se deja solo lo emitido con saldo.
    getFacturas({ desde: sumarDias(hoyIso(), -1825), hasta: hoyIso(), estado: 'EMITIDA' })
      .then((d) => setLista(d.filter((f) => f.estado === 'EMITIDA' && f.saldo > 0)))
      .catch((e) => { setLista([]); setError(mensajeDe(e, 'No se pudieron cargar las facturas. Inténtalo de nuevo.')); });
  }, []);

  function continuar() {
    const f = lista?.find((x) => String(x.id) === facturaId);
    if (!f) { setError('Elige la factura a la que se le va a registrar el cobro.'); return; }
    onElegida(f);
  }

  return (
    <FormModal avisarAlDescartar
      title="Registrar cobro"
      descripcion="Elige la factura que se está cobrando. Solo aparecen las emitidas con saldo pendiente."
      onClose={onClose}
      onSubmit={continuar}
      submitLabel="Continuar"
      error={error}
      tamano="md"
    >
      {lista === null ? (
        <div className="loading-state">Cargando facturas...</div>
      ) : lista.length === 0 ? (
        <p style={{ margin: 0, color: '#718096', fontSize: 13 }}>No hay facturas emitidas con saldo pendiente.</p>
      ) : (
        <div className="form-group">
          <label>Factura *</label>
          <SelectPropio value={facturaId} onChange={(e) => setFacturaId(e.target.value)}>
            <option value="">Elegir...</option>
            {lista.map((f) => (
              <option key={f.id} value={f.id}>{`${f.numero ?? 'Sin número'}${f.emisorNombre ? ` (${f.emisorNombre})` : ''} · ${f.clienteNombre}${f.clienteIdentificacion ? ` (${f.clienteIdentificacion})` : ''} · saldo ${dinero(f.saldo)}`}</option>
            ))}
          </SelectPropio>
        </div>
      )}
    </FormModal>
  );
}
