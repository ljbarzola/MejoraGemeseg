import './contabilidad-ux.css';
import SelectPropio from '../../components/contabilidad/SelectPropio';
import './gastos.css';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useEstadoRecordado } from '../../hooks/useEstadoRecordado';
import { useSearchParams } from 'react-router-dom';
import { BarChart3, Download, FileCode2, FileMinus, Hourglass, Percent, ScrollText, UserRound } from 'lucide-react';
import PageTabs, { type PageTab } from '../../components/common/PageTabs';
import ErrorBanner from '../../components/common/ErrorBanner';
import FiltroFecha from '../../components/common/FiltroFecha';
import FilterField from '../../components/common/FilterField';
import { SelectFiltro } from '../../components/contabilidad/dashboardComun';
import ExportTableButton, { tablaExportar, type TablaExportar } from '../../components/common/ExportTableButton';
import AtsPanel from '../../components/contabilidad/AtsPanel';
import AyudaTermino from '../../components/contabilidad/AyudaTermino';
import { Contador, KpiFila, dinero } from '../../components/ventas/dashboard/DashboardBits';
import {
  getAnexoMensual, getClientesConFacturas, getEstadoCuenta, getNotaCreditoPdf, getNotasCredito, getReporteCartera, getReporteExcel,
  getReporteVentas, getRetenciones,
  type AnexoMensual, type EstadoCuenta, type NotaCreditoFila, type ReporteCartera, type ReporteVentas, type RetencionFila,
} from '../../services/contabilidad.service';
import { empresaCorta, useEmpresasContab } from '../../services/contabilidad-empresas.service';
import { descargarBlob, nombreSeguro } from '../../utils/archivos';
import { rangoDeAtajo, type FiltroFechaValor } from '../../utils/rangoFechas';
import { mensajeDe, textoDia, plural } from '../../utils/facturacion';

type Pestana = 'ventas' | 'cartera' | 'estado' | 'notas' | 'retenciones' | 'anexo' | 'ats';
const PESTANAS: PageTab<Pestana>[] = [
  { key: 'ventas', label: 'Ventas', icon: BarChart3, title: 'Lo vendido en un periodo, por mes y por cliente, ya descontadas las notas de crédito' },
  { key: 'cartera', label: 'Cartera', icon: Hourglass, title: 'Lo que los clientes deben hoy y hace cuánto' },
  { key: 'estado', label: 'Estado de cuenta', icon: UserRound, title: 'Todos los movimientos de un cliente: facturas, cobros, retenciones y notas de crédito' },
  { key: 'notas', label: 'Notas de crédito', icon: FileMinus, title: 'Documentos que corrigen facturas ya emitidas' },
  { key: 'retenciones', label: 'Retenciones', icon: Percent, title: 'Comprobantes de retención que los clientes nos han entregado' },
  { key: 'anexo', label: 'Anexo SRI', icon: ScrollText, title: 'Resumen mensual de ventas, notas de crédito y retenciones para la declaración' },
  { key: 'ats', label: 'ATS (XML)', icon: FileCode2, title: 'Anexo Transaccional Simplificado del mes: se valida y se descarga el XML para el SRI' },
];

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const etiquetaMes = (m: string) => { const [a, n] = m.split('-').map(Number); return `${MESES[n - 1]} ${a}`; };
const mesActual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
/** Los últimos 24 meses, del más nuevo al más viejo. */
const ultimosMeses = () => {
  const d = new Date();
  return Array.from({ length: 24 }, (_, i) => {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
  });
};

const num = { textAlign: 'right', fontFamily: 'monospace' } as const;
const PERIODO_INICIAL: FiltroFechaValor = { atajo: '90', ...rangoDeAtajo('90') };

function Tabla({ children, vacio }: { children: ReactNode; vacio?: string }) {
  return (
    <div className="tasks-table-wrapper" style={{ flexShrink: 0 }}>
      <table className="tasks-table">{children}</table>
      {vacio && <p style={{ margin: '14px 12px', color: '#a0aec0', fontSize: 13 }}>{vacio}</p>}
    </div>
  );
}

/**
 * Reportes de Facturación (Contabilidad, Fase 3), dentro del Dashboard como su pestaña «Reportes»: ventas, cartera, estado de cuenta, notas de crédito, retenciones recibidas
 * y el anexo mensual de apoyo para el SRI. Son resúmenes de solo lectura (cada uno con su descarga), por eso llevan columnas fijas
 * y no los filtros por columna de las listas editables.
 */
export default function ReportesPage() {
  const [params, setParams] = useSearchParams();
  const p = params.get('reporte');
  const pestana: Pestana = PESTANAS.some((t) => t.key === p) ? (p as Pestana) : 'ventas';
  const irA = (t: Pestana) => setParams({ pestana: 'reportes', ...(t === 'ventas' ? {} : { reporte: t }) }, { replace: true });
  const { emisores, ids, todas } = useEmpresasContab();
  const nombres = emisores.filter((e) => ids.includes(e.id)).map((e) => e.nombre).join(', ');

  return (
    <div className="dash-pila">
      <p style={{ margin: 0, color: '#718096', fontSize: 13 }}>
        Lo vendido, lo que se debe, los movimientos de cada cliente y lo que pide el SRI. Cada reporte se baja en Excel o PDF.
        {emisores.length > 1 && <> Empresas incluidas: <strong>{todas ? 'todas' : nombres || 'ninguna'}</strong> (se cambian arriba a la derecha; el ATS se presenta por RUC y se elige una).</>}
      </p>
      <PageTabs tabs={PESTANAS} value={pestana} onChange={irA} label="Reportes" />
      {pestana === 'ventas' && <VentasTab />}
      {pestana === 'cartera' && <CarteraTab />}
      {pestana === 'estado' && <EstadoCuentaTab />}
      {pestana === 'notas' && <NotasTab />}
      {pestana === 'retenciones' && <RetencionesTab />}
      {pestana === 'anexo' && <AnexoTab />}
      {pestana === 'ats' && <AtsPanel />}
    </div>
  );
}

/** Carga con un solo patrón: datos, error corto y recarga cuando cambian los filtros. */
function useCarga<T>(pedir: () => Promise<T>, dependencias: unknown[]) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState('');
  // Todo reporte se vuelve a pedir cuando cambia el filtro «Empresas» de arriba (el servidor ya recibe lo marcado).
  const { clave: claveEmpresas } = useEmpresasContab();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const cargar = useCallback(pedir, [...dependencias, claveEmpresas]);
  useEffect(() => {
    let vigente = true;
    setError('');
    cargar().then((d) => { if (vigente) setDatos(d); }).catch((e) => { if (vigente) setError(mensajeDe(e, 'No se pudo cargar el reporte. Inténtalo de nuevo.')); });
    return () => { vigente = false; };
  }, [cargar]);
  return { datos, error, setError };
}

/**
 * «Descargar» de cada reporte: la ventana común. Se puede bajar cualquiera de las tablas que se ven (eligiendo
 * columnas) o el informe completo que arma el servidor, en Excel o PDF. Los montos van como número.
 */
function Descargar({ titulo, tablas, tipo, params, nombre }: {
  titulo: string;
  tablas: TablaExportar[];
  tipo: Parameters<typeof getReporteExcel>[0];
  params: Record<string, string | undefined>;
  nombre: string;
}) {
  return (
    <ExportTableButton
      etiqueta="Descargar"
      titulo={titulo}
      otrasTablas={tablas}
      documento={{
        nombre: 'Informe completo',
        detalle: 'El informe ya armado, con sus totales y todas sus hojas.',
        excel: async () => ({ blob: await getReporteExcel(tipo, params), nombre: `${nombreSeguro(nombre)}.xlsx` }),
      }}
    />
  );
}

// ───────────── Ventas ─────────────
function VentasTab() {
  const [periodo, setPeriodo] = useEstadoRecordado<FiltroFechaValor>('periodo', PERIODO_INICIAL);
  const valido = !!periodo.desde && !!periodo.hasta && periodo.desde <= periodo.hasta;
  const { datos, error } = useCarga<ReporteVentas | null>(
    () => (valido ? getReporteVentas({ desde: periodo.desde, hasta: periodo.hasta }) : Promise.resolve(null)),
    [periodo.desde, periodo.hasta, valido],
  );
  return (
    <div className="dash-pila">
      <div className="dash-barra">
        <FiltroFecha propio label="Periodo" valor={periodo} onChange={setPeriodo} sinVacio etiquetaPersonalizado="Personalizado" atajos={['quincena', 'mes', 'mes_pasado', '90', 'anio']} title="Fecha de emisión de las facturas y de las notas de crédito" />
        <Descargar titulo="Ventas" tipo="ventas" params={{ desde: periodo.desde, hasta: periodo.hasta }} nombre={`ventas_${periodo.desde}_${periodo.hasta}`}
          tablas={[
            tablaExportar('Por mes', datos?.meses ?? [], [
              ['Mes', (m) => etiquetaMes(m.mes)], ['Facturas', (m) => m.facturas], ['Base imponible', (m) => m.base], ['IVA', (m) => m.iva],
              ['Facturado', (m) => m.total], ['Notas de crédito', (m) => m.notasCredito], ['Venta neta', (m) => m.neto],
            ]),
            tablaExportar('Por cliente', datos?.clientes ?? [], [
              ['Cliente', (x) => x.clienteNombre], ['Identificación', (x) => x.identificacion], ['Facturas', (x) => x.facturas],
              ['Facturado', (x) => x.total], ['Notas de crédito', (x) => x.notasCredito], ['Venta neta', (x) => x.neto],
            ]),
          ]} />
      </div>
      <ErrorBanner mensaje={error} />
      {datos && (
        <>
          <KpiFila>
            <Contador titulo="Facturas emitidas" valor={datos.totales.facturas} color="#2b6cb0" detalle="En el periodo" />
            <Contador titulo="Total facturado" valor={dinero(datos.totales.total)} color="#2b6cb0" detalle={`Base ${dinero(datos.totales.base)} + IVA ${dinero(datos.totales.iva)}`} />
            <Contador titulo="Notas de crédito" valor={datos.totales.notasCredito > 0 ? `−${dinero(datos.totales.notasCredito)}` : '$0'} color="#0e7490" detalle="Correcciones del periodo" />
            <Contador titulo="Venta neta" valor={dinero(datos.totales.neto)} color="#2f855a" detalle="Facturado menos notas de crédito" />
          </KpiFila>
          <h4 style={{ margin: '4px 0 0' }}>Por mes</h4>
          <Tabla vacio={datos.meses.length === 0 ? 'No hay ventas en este periodo.' : undefined}>
            {datos.meses.length > 0 && (
              <>
                <thead><tr><th>Mes</th><th style={num}>Facturas</th><th style={num}>Base imponible</th><th style={num}>IVA</th><th style={num}>Facturado</th><th style={num}>Notas de crédito</th><th style={num}>Venta neta</th></tr></thead>
                <tbody>
                  {datos.meses.map((m) => (
                    <tr key={m.mes}><td>{etiquetaMes(m.mes)}</td><td style={num}>{m.facturas}</td><td style={num}>{dinero(m.base)}</td><td style={num}>{dinero(m.iva)}</td><td style={num}>{dinero(m.total)}</td><td style={num}>{m.notasCredito ? `−${dinero(m.notasCredito)}` : '—'}</td><td style={{ ...num, fontWeight: 700 }}>{dinero(m.neto)}</td></tr>
                  ))}
                </tbody>
              </>
            )}
          </Tabla>
          <h4 style={{ margin: '4px 0 0' }}>Por cliente</h4>
          <Tabla vacio={datos.clientes.length === 0 ? 'No hay ventas en este periodo.' : undefined}>
            {datos.clientes.length > 0 && (
              <>
                <thead><tr><th>Cliente</th><th>Identificación</th><th style={num}>Facturas</th><th style={num}>Facturado</th><th style={num}>Notas de crédito</th><th style={num}>Venta neta</th></tr></thead>
                <tbody>
                  {datos.clientes.map((c) => (
                    <tr key={`${c.identificacion}|${c.clienteNombre}`}><td><span className="truncate">{c.clienteNombre}</span></td><td style={{ fontFamily: 'monospace' }}>{c.identificacion || '—'}</td><td style={num}>{c.facturas}</td><td style={num}>{dinero(c.total)}</td><td style={num}>{c.notasCredito ? `−${dinero(c.notasCredito)}` : '—'}</td><td style={{ ...num, fontWeight: 700 }}>{dinero(c.neto)}</td></tr>
                  ))}
                </tbody>
              </>
            )}
          </Tabla>
        </>
      )}
    </div>
  );
}

// ───────────── Cartera ─────────────
const SEMAFORO = {
  AL_DIA: { texto: 'Al día', color: '#2f855a', ayuda: 'Ninguna factura vencida y ninguna vence en los próximos 7 días' },
  POR_VENCER: { texto: 'Por vencer', color: '#b7791f', ayuda: 'Ninguna vencida, pero alguna vence en los próximos 7 días' },
  VENCIDO: { texto: 'Vencido', color: '#c53030', ayuda: 'Tiene al menos una factura vencida' },
} as const;

function CarteraTab() {
  const { datos, error } = useCarga<ReporteCartera>(() => getReporteCartera(), []);
  return (
    <div className="dash-pila">
      <div className="dash-barra">
        <p className="dash-barra-nota" style={{ margin: 0, flex: '1 1 340px' }}>La cartera es lo que tus clientes todavía no te han pagado: lo que se debe <strong>hoy</strong>. «Días vencida» cuenta desde la fecha de pago de cada factura; «Al día» aún no vence. El semáforo de cada cliente: <strong style={{ color: '#c53030' }}>vencido</strong> si tiene una factura vencida, <strong style={{ color: '#b7791f' }}>por vencer</strong> si alguna vence en 7 días, <strong style={{ color: '#2f855a' }}>al día</strong> en lo demás.</p>
        <Descargar titulo="Cartera" tipo="cartera" params={{}} nombre="cartera"
          tablas={[tablaExportar('Por cliente', datos?.clientes ?? [], [
            ['Cliente', (x) => x.clienteNombre], ['Situación', (x) => (x.semaforo ? SEMAFORO[x.semaforo].texto : '')], ['Facturas', (x) => x.facturas],
            ['Al día', (x) => x.alDia], ['1-30 días', (x) => x.d1a30], ['31-60 días', (x) => x.d31a60], ['61-90 días', (x) => x.d61a90],
            ['Más de 90', (x) => x.masDe90], ['Total', (x) => x.total],
          ])]} />
      </div>
      <ErrorBanner mensaje={error} />
      {datos && (
        <>
          <KpiFila>
            <Contador titulo="Por cobrar" valor={dinero(datos.totales.total)} color="#d97706" detalle={`${datos.totales.facturas} ${plural(datos.totales.facturas, 'factura')}`} />
            <Contador titulo="Al día" valor={dinero(datos.totales.alDia)} color="#2f855a" detalle="Aún no vence" />
            <Contador titulo="Vencido 1-60 días" valor={dinero(datos.totales.d1a30 + datos.totales.d31a60)} color="#d97706" detalle="Para cobrar ya" />
            <Contador titulo="Vencido más de 60" valor={dinero(datos.totales.d61a90 + datos.totales.masDe90)} color="#c53030" detalle="Cobranza difícil" />
          </KpiFila>
          <Tabla vacio={datos.clientes.length === 0 ? 'Nadie debe nada hoy.' : undefined}>
            {datos.clientes.length > 0 && (
              <>
                <thead><tr><th>Cliente</th><th>Situación</th><th style={num}>Facturas</th><th style={num}>Al día</th><th style={num}>1-30 días</th><th style={num}>31-60 días</th><th style={num}>61-90 días</th><th style={num}>Más de 90</th><th style={num}>Total</th></tr></thead>
                <tbody>
                  {datos.clientes.map((c) => (
                    <tr key={`${c.identificacion}|${c.clienteNombre}`}>
                      <td><span className="truncate">{c.clienteNombre}</span></td>
                      <td>{c.semaforo && <span className="gasto-pastilla" title={`${SEMAFORO[c.semaforo].ayuda}${c.proximoVencimiento ? ` · próximo vencimiento ${c.proximoVencimiento.slice(0, 10).split('-').reverse().join('/')}` : ''}`} style={{ background: SEMAFORO[c.semaforo].color }}>{SEMAFORO[c.semaforo].texto}</span>}</td>
                      <td style={num}>{c.facturas}</td>
                      <td style={num}>{c.alDia ? dinero(c.alDia) : '—'}</td><td style={num}>{c.d1a30 ? dinero(c.d1a30) : '—'}</td><td style={num}>{c.d31a60 ? dinero(c.d31a60) : '—'}</td>
                      <td style={{ ...num, color: c.d61a90 ? '#c53030' : undefined }}>{c.d61a90 ? dinero(c.d61a90) : '—'}</td><td style={{ ...num, color: c.masDe90 ? '#c53030' : undefined }}>{c.masDe90 ? dinero(c.masDe90) : '—'}</td>
                      <td style={{ ...num, fontWeight: 700 }}>{dinero(c.total)}</td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 700 }}>
                    <td>Total</td><td /><td style={num}>{datos.totales.facturas}</td><td style={num}>{dinero(datos.totales.alDia)}</td><td style={num}>{dinero(datos.totales.d1a30)}</td><td style={num}>{dinero(datos.totales.d31a60)}</td><td style={num}>{dinero(datos.totales.d61a90)}</td><td style={num}>{dinero(datos.totales.masDe90)}</td><td style={num}>{dinero(datos.totales.total)}</td>
                  </tr>
                </tbody>
              </>
            )}
          </Tabla>
        </>
      )}
    </div>
  );
}

// ───────────── Estado de cuenta ─────────────
function EstadoCuentaTab() {
  const { datos: clientes, error: errorLista } = useCarga(() => getClientesConFacturas(), []);
  const [clave, setClave] = useState('');
  const [estado, setEstado] = useState<EstadoCuenta | null>(null);
  const [error, setError] = useState('');
  const { clave: claveEmpresas } = useEmpresasContab();
  // La lista de clientes cambia con las empresas marcadas: se vuelve a elegir.
  useEffect(() => { setClave(''); }, [claveEmpresas]);
  const elegido = clientes && clave ? clientes[Number(clave)] : null;

  useEffect(() => {
    setEstado(null);
    if (!elegido) return;
    let vigente = true;
    setError('');
    getEstadoCuenta(elegido.clienteNombre, elegido.identificacion)
      .then((d) => { if (vigente) setEstado(d); })
      .catch((e) => { if (vigente) setError(mensajeDe(e, 'No se pudo cargar el estado de cuenta. Inténtalo de nuevo.')); });
    return () => { vigente = false; };
  }, [elegido?.clienteNombre, elegido?.identificacion, claveEmpresas]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="dash-pila">
      <div className="dash-barra">
        <SelectFiltro etiqueta="Cliente" valor={clave} onChange={setClave} todos="Elige un cliente…"
          opciones={(clientes ?? []).map((c, i) => ({ valor: String(i), etiqueta: `${c.clienteNombre} (${c.facturas})` }))} ayuda="Clientes con facturas emitidas; entre paréntesis, cuántas" />
        {elegido && (
          <Descargar titulo="Estado de cuenta" tipo="estado-cuenta" params={{ cliente: elegido.clienteNombre, identificacion: elegido.identificacion }} nombre={`estado_cuenta_${elegido.clienteNombre}`}
            tablas={[tablaExportar('Movimientos', estado?.movimientos ?? [], [
              ['Fecha', (m) => textoDia(m.fecha)], ['Movimiento', (m) => m.tipo], ['Documento', (m) => m.documento], ['Detalle', (m) => m.detalle],
              ['Cargo', (m) => m.cargo], ['Abono', (m) => m.abono], ['Debe', (m) => m.saldo],
            ])]} />
        )}
      </div>
      <ErrorBanner mensaje={error || errorLista} />
      {!clave && <p style={{ color: '#718096', fontSize: 13 }}>Elige un cliente para ver sus facturas, cobros, retenciones y notas de crédito en orden, con lo que debe en cada momento. <AyudaTermino titulo="Estado de cuenta">Es la hoja de un cliente con todo lo que pasó entre ustedes, de la más antigua a la más reciente: lo que se le facturó, lo que pagó y lo que todavía debe. Sirve para enviársela y aclarar saldos.</AyudaTermino></p>}
      {estado && (
        <>
          <KpiFila>
            <Contador titulo="Facturado" valor={dinero(estado.cargos)} color="#2b6cb0" detalle="Suma de sus facturas" />
            <Contador titulo="Pagado y acreditado" valor={dinero(estado.abonos)} color="#2f855a" detalle="Cobros, retenciones y notas de crédito" />
            <Contador titulo="Debe" valor={dinero(estado.saldo)} color={estado.saldo > 0.005 ? '#c53030' : '#2f855a'} detalle={estado.saldo > 0.005 ? 'Saldo pendiente' : 'Está al día'} />
          </KpiFila>
          <Tabla vacio={estado.movimientos.length === 0 ? 'Este cliente no tiene movimientos.' : undefined}>
            {estado.movimientos.length > 0 && (
              <>
                <thead><tr><th style={{ width: 100 }}>Fecha</th><th style={{ width: 130 }}>Movimiento</th><th>Documento</th><th>Detalle</th><th style={num}>Cargo</th><th style={num}>Abono</th><th style={num}>Debe</th></tr></thead>
                <tbody>
                  {estado.movimientos.map((m, i) => (
                    <tr key={i}>
                      <td>{textoDia(m.fecha)}</td><td>{m.tipo}</td><td style={{ fontFamily: 'monospace' }}>{m.documento || '—'}</td><td><span className="truncate">{m.detalle || '—'}</span></td>
                      <td style={num}>{m.cargo ? dinero(m.cargo) : '—'}</td><td style={{ ...num, color: m.abono ? '#2f855a' : undefined }}>{m.abono ? dinero(m.abono) : '—'}</td><td style={{ ...num, fontWeight: 700 }}>{dinero(m.saldo)}</td>
                    </tr>
                  ))}
                </tbody>
              </>
            )}
          </Tabla>
        </>
      )}
    </div>
  );
}

// ───────────── Notas de crédito ─────────────
function NotasTab() {
  const [periodo, setPeriodo] = useEstadoRecordado<FiltroFechaValor>('periodo2', PERIODO_INICIAL);
  const valido = !!periodo.desde && !!periodo.hasta && periodo.desde <= periodo.hasta;
  const { datos, error, setError } = useCarga<NotaCreditoFila[]>(
    () => (valido ? getNotasCredito({ desde: periodo.desde, hasta: periodo.hasta }) : Promise.resolve([])),
    [periodo.desde, periodo.hasta, valido],
  );
  const { variasMarcadas } = useEmpresasContab();
  const [ocupado, setOcupado] = useState(false);
  async function pdf(n: NotaCreditoFila) {
    setOcupado(true);
    try { descargarBlob(await getNotaCreditoPdf(n.id), `nota_credito_${nombreSeguro(n.numero)}.pdf`); } catch { setError('No se pudo descargar el PDF. Inténtalo de nuevo.'); } finally { setOcupado(false); }
  }
  const total = useMemo(() => (datos ?? []).reduce((s, n) => s + n.total, 0), [datos]);
  return (
    <div className="dash-pila">
      <div className="dash-barra">
        <FiltroFecha propio label="Fecha" valor={periodo} onChange={setPeriodo} sinVacio etiquetaPersonalizado="Personalizado" atajos={['quincena', 'mes', 'mes_pasado', '90', 'anio']} />
        <Descargar titulo="Notas de crédito" tipo="notas-credito" params={{ desde: periodo.desde, hasta: periodo.hasta }} nombre={`notas_credito_${periodo.desde}_${periodo.hasta}`}
          tablas={[tablaExportar('Notas de crédito', datos ?? [], [
            ['Fecha', (n) => textoDia(n.fecha)], ['Número', (n) => n.numero], ['Empresa', (n) => empresaCorta(n.emisorNombre)], ['Cliente', (n) => n.clienteNombre],
            ['Factura', (n) => n.facturaNumero], ['Motivo', (n) => n.motivo], ['Total', (n) => -n.total],
          ])]} />
        <p className="dash-barra-nota" style={{ margin: 0 }}>Se emiten desde el detalle de una factura (botón «Nota de crédito»).</p>
      </div>
      <ErrorBanner mensaje={error} />
      {datos && (
        <Tabla vacio={datos.length === 0 ? 'No hay notas de crédito en este periodo.' : undefined}>
          {datos.length > 0 && (
            <>
              <thead><tr><th style={{ width: 100 }}>Fecha</th><th style={{ width: 170 }}>Número</th>{variasMarcadas && <th style={{ width: 120 }}>Empresa</th>}<th>Cliente</th><th style={{ width: 170 }}>Factura</th><th>Motivo</th><th style={num}>Total</th><th className="col-acciones"><span className="visually-hidden">PDF</span></th></tr></thead>
              <tbody>
                {datos.map((n) => (
                  <tr key={n.id}>
                    <td>{textoDia(n.fecha)}</td><td style={{ fontFamily: 'monospace' }}>{n.numero}</td>{variasMarcadas && <td>{empresaCorta(n.emisorNombre) || '—'}</td>}<td><span className="truncate">{n.clienteNombre}</span></td>
                    <td style={{ fontFamily: 'monospace' }}>{n.facturaNumero ?? '—'}</td><td><span className="truncate">{n.motivo}</span></td>
                    <td style={{ ...num, fontWeight: 600, color: '#0e7490' }}>−{dinero(n.total)}</td>
                    <td className="col-acciones"><button type="button" className="btn-secondary" style={{ padding: '2px 10px', fontSize: 12, display: 'inline-flex', gap: 4, alignItems: 'center', whiteSpace: 'nowrap' }} onClick={() => pdf(n)} disabled={ocupado}><Download size={13} /> Descargar PDF</button></td>
                  </tr>
                ))}
                <tr style={{ fontWeight: 700 }}><td colSpan={variasMarcadas ? 6 : 5}>Total</td><td style={num}>−{dinero(total)}</td><td /></tr>
              </tbody>
            </>
          )}
        </Tabla>
      )}
    </div>
  );
}

// ───────────── Retenciones ─────────────
function RetencionesTab() {
  const [periodo, setPeriodo] = useEstadoRecordado<FiltroFechaValor>('periodo3', PERIODO_INICIAL);
  const valido = !!periodo.desde && !!periodo.hasta && periodo.desde <= periodo.hasta;
  const { datos, error } = useCarga<RetencionFila[]>(
    () => (valido ? getRetenciones({ desde: periodo.desde, hasta: periodo.hasta }) : Promise.resolve([])),
    [periodo.desde, periodo.hasta, valido],
  );
  const { variasMarcadas } = useEmpresasContab();
  const iva = (datos ?? []).reduce((s, r) => s + r.ivaValor, 0);
  const renta = (datos ?? []).reduce((s, r) => s + r.rentaValor, 0);
  return (
    <div className="dash-pila">
      <div className="dash-barra">
        <FiltroFecha propio label="Fecha del comprobante" valor={periodo} onChange={setPeriodo} sinVacio etiquetaPersonalizado="Personalizado" atajos={['quincena', 'mes', 'mes_pasado', '90', 'anio']} />
        <Descargar titulo="Retenciones recibidas" tipo="retenciones" params={{ desde: periodo.desde, hasta: periodo.hasta }} nombre={`retenciones_${periodo.desde}_${periodo.hasta}`}
          tablas={[tablaExportar('Retenciones', datos ?? [], [
            ['Fecha', (r) => textoDia(r.fecha)], ['Comprobante', (r) => r.numeroComprobante], ['Empresa', (r) => empresaCorta(r.emisorNombre)],
            ['Cliente', (r) => r.clienteNombre], ['Factura', (r) => r.facturaNumero], ['IVA', (r) => r.ivaValor], ['Renta', (r) => r.rentaValor], ['Total', (r) => r.total],
          ])]} />
      </div>
      <ErrorBanner mensaje={error} />
      {datos && (
        <>
          <KpiFila>
            <Contador titulo="Comprobantes" valor={datos.length} color="#6b46c1" detalle="Recibidos en el periodo" />
            <Contador titulo="IVA retenido" valor={dinero(iva)} color="#2b6cb0" detalle="Se usa como crédito de IVA" />
            <Contador titulo="Renta retenida" valor={dinero(renta)} color="#d97706" detalle="Anticipo del impuesto a la renta" />
            <Contador titulo="Total retenido" valor={dinero(iva + renta)} color="#2f855a" detalle="Saldado en facturas, no entró al banco" />
          </KpiFila>
          <Tabla vacio={datos.length === 0 ? 'No hay retenciones en este periodo. Se registran desde el detalle de una factura.' : undefined}>
            {datos.length > 0 && (
              <>
                <thead><tr><th style={{ width: 100 }}>Fecha</th><th style={{ width: 170 }}>Comprobante</th>{variasMarcadas && <th style={{ width: 120 }}>Empresa</th>}<th>Cliente</th><th style={{ width: 170 }}>Factura</th><th style={num}>IVA</th><th style={num}>Renta</th><th style={num}>Total</th></tr></thead>
                <tbody>
                  {datos.map((r) => (
                    <tr key={r.id}>
                      <td>{textoDia(r.fecha)}</td><td style={{ fontFamily: 'monospace' }}>{r.numeroComprobante}</td>{variasMarcadas && <td>{empresaCorta(r.emisorNombre) || '—'}</td>}<td><span className="truncate">{r.clienteNombre}</span></td><td style={{ fontFamily: 'monospace' }}>{r.facturaNumero ?? '—'}</td>
                      <td style={num}>{r.ivaValor ? `${dinero(r.ivaValor)} (${r.ivaPct}%)` : '—'}</td><td style={num}>{r.rentaValor ? `${dinero(r.rentaValor)} (${r.rentaPct}%)` : '—'}</td><td style={{ ...num, fontWeight: 700 }}>{dinero(r.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </>
            )}
          </Tabla>
        </>
      )}
    </div>
  );
}

// ───────────── Anexo SRI ─────────────
function AnexoTab() {
  const meses = useMemo(ultimosMeses, []);
  const [mes, setMes] = useEstadoRecordado('mes', mesActual());
  const { datos, error } = useCarga<AnexoMensual>(() => getAnexoMensual(mes), [mes]);
  const x = datos?.resumen;
  const fila = (etiqueta: string, valor: number, fuerte = false) => (
    <tr style={fuerte ? { fontWeight: 700 } : undefined}><td>{etiqueta}</td><td style={num}>{dinero(valor)}</td></tr>
  );
  return (
    <div className="dash-pila">
      <div className="dash-barra">
        <FilterField label="Mes">
          <SelectPropio className="filter-select" value={mes} onChange={(e) => setMes(e.target.value)}>
            {meses.map((m) => <option key={m} value={m}>{etiquetaMes(m)}</option>)}
          </SelectPropio>
        </FilterField>
        <Descargar titulo="Anexo de ventas" tipo="anexo" params={{ mes }} nombre={`anexo_ventas_${mes}`}
          tablas={[tablaExportar('Resumen del mes', x ? ([
            ['Ventas con tarifa 0% (base)', x.ventasBase0], ['Ventas con tarifa gravada (base)', x.ventasBaseGravada], ['IVA de las ventas', x.ventasIva],
            ['Total facturado', x.ventasTotal], ['Notas de crédito: base con tarifa 0%', x.notasCreditoBase0], ['Notas de crédito: base gravada', x.notasCreditoBaseGravada],
            ['Notas de crédito: IVA', x.notasCreditoIva], ['Notas de crédito: total', x.notasCreditoTotal], ['IVA que los clientes nos retuvieron', x.retencionesIva],
            ['Renta que los clientes nos retuvieron', x.retencionesRenta],
          ] as [string, number][]) : [], [['Concepto', (f) => f[0]], ['USD', (f) => f[1]]])]} />
      </div>
      <div className="dash-aviso" role="status">
        <span><strong>Apoyo para la declaración, no el anexo oficial.</strong> Las facturas siguen siendo internas y el SRI se emite por fuera de esta app: este resumen sirve para cuadrar las cifras del mes. El Excel trae el detalle comprobante por comprobante con los códigos del SRI.</span>
      </div>
      <ErrorBanner mensaje={error} />
      {datos && x && (
        <>
          <KpiFila>
            <Contador titulo="Ventas con IVA" valor={dinero(x.ventasBaseGravada)} color="#2b6cb0" detalle="Base gravada" />
            <Contador titulo="Ventas sin IVA (0%)" valor={dinero(x.ventasBase0)} color="#718096" detalle="Base a tarifa 0%" />
            <Contador titulo="IVA cobrado" valor={dinero(x.ventasIva - x.notasCreditoIva)} color="#d97706" detalle="IVA de ventas menos el de notas de crédito" />
            <Contador titulo="Retenciones recibidas" valor={dinero(x.retencionesIva + x.retencionesRenta)} color="#6b46c1" detalle={`IVA ${dinero(x.retencionesIva)} · Renta ${dinero(x.retencionesRenta)}`} />
          </KpiFila>
          <Tabla>
            <thead><tr><th>Resumen de {etiquetaMes(datos.mes)}</th><th style={num}>USD</th></tr></thead>
            <tbody>
              {fila('Ventas con tarifa 0% (base)', x.ventasBase0)}
              {fila('Ventas con tarifa gravada (base)', x.ventasBaseGravada)}
              {fila('IVA de las ventas', x.ventasIva)}
              {fila('Total facturado', x.ventasTotal, true)}
              {fila('Notas de crédito: base con tarifa 0%', x.notasCreditoBase0)}
              {fila('Notas de crédito: base gravada', x.notasCreditoBaseGravada)}
              {fila('Notas de crédito: IVA', x.notasCreditoIva)}
              {fila('Notas de crédito: total', x.notasCreditoTotal, true)}
              {fila('IVA que los clientes nos retuvieron', x.retencionesIva)}
              {fila('Renta que los clientes nos retuvieron', x.retencionesRenta)}
            </tbody>
          </Tabla>
          <p style={{ margin: 0, color: '#718096', fontSize: 13 }}>
            {datos.ventas.length} {plural(datos.ventas.length, 'factura')}, {datos.notasCredito.length} {plural(datos.notasCredito.length, 'nota')} de crédito y {datos.retenciones.length} {plural(datos.retenciones.length, 'comprobante')} de retención en el mes. El detalle completo va en el Excel.
          </p>
        </>
      )}
    </div>
  );
}
