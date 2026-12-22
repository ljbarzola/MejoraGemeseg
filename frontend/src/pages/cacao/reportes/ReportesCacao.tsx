import { useEffect, useMemo, useState } from 'react';
import '../../../components/common/select-flecha.css';
import { useSearchParams } from 'react-router-dom';
import { usePerm } from '../../../contexts/PermissionsContext';
import { Clock, TrendingUp, Boxes, Receipt } from 'lucide-react';
import PageHeader from '../../../components/common/PageHeader';
import PageTabs, { type PageTab } from '../../../components/common/PageTabs';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { KpiFila, Contador, SinDatos, dinero } from '../../../components/ventas/dashboard/DashboardBits';
import { getPayables, getReceivables, getShipments, getLots } from '../../../services/cacao.service';
import { KG_POR_QUINTAL } from '../useCacaoUnidades';
import { useTablaCacao } from '../useTablaCacao';
import { valorPagableLote, formatKg, gananciaSobreCosto, textoSinPrecio } from '../utils';
import '../CacaoDashboard.css';
import {
  antiguedad, totalesAntiguedad, ventasPorCliente, inventarioPorCalidad, hoyComoDia,
  type FilaAntiguedad, type FilaVentaCliente, type FilaInventarioCalidad,
} from './reportes.util';

type Pestana = 'cxp' | 'cxc' | 'ventas' | 'inventario';

const TODAS_LAS_PESTANAS: PageTab<Pestana>[] = [
  { key: 'cxp', label: 'Cuentas por pagar', icon: Clock, title: 'Antigüedad de lo que debes a tus proveedores' },
  { key: 'cxc', label: 'Cuentas por cobrar', icon: Receipt, title: 'Antigüedad de lo que te deben tus clientes' },
  { key: 'ventas', label: 'Ventas por cliente', icon: TrendingUp, title: 'Lo vendido y la ganancia por cliente' },
  { key: 'inventario', label: 'Inventario', icon: Boxes, title: 'El cacao que tienes por calidad' },
];

// Los reportes de dinero (cuentas por pagar y por cobrar, ventas) son del permiso CACAO_PAGOS; Inventario es de acopio.
const PESTANAS_DE_DINERO: Pestana[] = ['cxp', 'cxc', 'ventas'];

// Las cifras van en azul oscuro; el naranja se reserva para lo que hay que atender (vencido, margen negativo).
const NEUTRO = '#1a365d';
const ALERTA = '#c05621';

const numero = (n: number, decimales = 0) => n.toLocaleString('en-US', { minimumFractionDigits: decimales, maximumFractionDigits: decimales });

export default function ReportesCacao() {
  const [params, setParams] = useSearchParams();
  const verDinero = usePerm().canView('CACAO_PAGOS');
  const PESTANAS = verDinero ? TODAS_LAS_PESTANAS : TODAS_LAS_PESTANAS.filter((p) => !PESTANAS_DE_DINERO.includes(p.key));
  const pedida = params.get('tab');
  const pestana: Pestana = PESTANAS.some((p) => p.key === pedida) ? (pedida as Pestana) : PESTANAS[0]?.key ?? 'inventario';

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Reportes"
        description={verDinero
          ? 'Lo que necesita mirar gerencia: cuánto vence, cuánto se vendió y qué cacao hay. Todos se pueden buscar, ordenar y exportar.'
          : 'El cacao que tienes por calidad. Se puede buscar, ordenar y exportar.'}
      />
      <PageTabs tabs={PESTANAS} value={pestana} onChange={(key) => setParams({ tab: key }, { replace: true })} label="Reportes de Cacao" />
      {pestana === 'cxp' && <AntiguedadTab tipo="cxp" />}
      {pestana === 'cxc' && <AntiguedadTab tipo="cxc" />}
      {pestana === 'ventas' && <VentasTab />}
      {pestana === 'inventario' && <InventarioTab verDinero={verDinero} />}
    </div>
  );
}

/** Estado de carga común de los reportes: mientras llegan los datos, o si fallaron. */
function useDatos<T>(cargar: () => Promise<T>) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState(false);
  const recargar = () => { setError(false); cargar().then(setDatos).catch(() => setError(true)); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { recargar(); }, []);
  return { datos, error, recargar };
}

function Cargando({ error, recargar }: { error: boolean; recargar: () => void }) {
  return error ? (
    <div className="admin-section">
      <p style={{ margin: 0, color: '#718096' }}>No se pudo cargar este reporte.</p>
      <button type="button" className="btn-secondary" onClick={recargar} style={{ marginTop: 10, padding: '8px 16px', fontSize: '0.9rem' }}>Reintentar</button>
    </div>
  ) : (
    <div className="loading-state">Cargando reporte...</div>
  );
}

/** Barra de filtros común: buscar, columnas, exportar y limpiar. `extra` va a la izquierda (otros filtros). */
function BarraReporte({ tabla, extra, hayOtros, limpiarOtros }: {
  tabla: Pick<ReturnType<typeof useTablaCacao>, 'buscador' | 'selectorColumnas' | 'botonExportar' | 'limpiarBusqueda' | 'hayBusqueda'>;
  extra?: React.ReactNode;
  hayOtros?: boolean;
  limpiarOtros?: () => void;
}) {
  return (
    <div className="filter-bar filter-bar--cacao">
      <div className="filter-bar-fields">{tabla.buscador}{extra}</div>
      <div className="filter-bar-actions">
        {tabla.selectorColumnas}
        {tabla.botonExportar}
        <ClearFiltersButton onClear={() => { tabla.limpiarBusqueda(); limpiarOtros?.(); }} disabled={!tabla.hayBusqueda && !hayOtros} />
      </div>
    </div>
  );
}

// ─── Antigüedad de cuentas por pagar / por cobrar ───

function AntiguedadTab({ tipo }: { tipo: 'cxp' | 'cxc' }) {
  const esPagar = tipo === 'cxp';
  const { datos, error, recargar } = useDatos(async () => {
    const lista: any[] = await (esPagar ? getPayables() : getReceivables());
    return lista
      // una cuenta anulada ya no se debe ni se cobra
      .filter((c) => c.status !== 'CANCELLED')
      .map((c) => ({
        nombre: (esPagar ? c.supplier?.name : c.client?.name) || 'Sin nombre',
        saldo: esPagar ? c.totalAmount - c.paidAmount : c.totalAmount - c.receivedAmount,
        vence: c.dueDate as string,
      }));
  });

  const filas = useMemo(() => (datos ? antiguedad(datos, hoyComoDia()) : []), [datos]);
  const tot = useMemo(() => totalesAntiguedad(filas), [filas]);

  const dinero2 = (campo: keyof FilaAntiguedad, titulo: string) => ({
    orden: (f: FilaAntiguedad) => f[campo] as number,
    excel: { tipo: 'moneda' as const, titulo },
    celda: (f: FilaAntiguedad) => ((f[campo] as number) > 0 ? dinero(f[campo] as number) : <span className="cc-vacio">—</span>),
    derecha: true,
    ancho: 110,
    unaLinea: true,
  });

  const t = useTablaCacao<FilaAntiguedad>({
    clave: tipo === 'cxp' ? 'reporte-cxp' : 'reporte-cxc',
    filas,
    idFila: (f) => f.nombre,
    ordenInicial: 'vencido',
    direccionInicial: 'desc',
    principal: { key: 'nombre', ancho: 180, label: esPagar ? 'Proveedor' : 'Cliente', clase: 'tasks-table-title', orden: (f) => f.nombre, celda: (f) => f.nombre },
    columnas: [
      { key: 'total', label: 'Total', ...dinero2('total', 'Total pendiente ($)'), ancho: 120 },
      { key: 'vencido', label: 'Vencido', ...dinero2('vencido', 'Total vencido ($)'), ancho: 120 },
      { key: 'alDia', label: 'Al día', ...dinero2('alDia', 'Al día ($)'), ancho: 110 },
      { key: 'd1_30', label: '1–30 días', ...dinero2('d1_30', 'Vencido 1–30 días ($)') },
      { key: 'd31_60', label: '31–60 días', ...dinero2('d31_60', 'Vencido 31–60 días ($)') },
      { key: 'd61_90', label: '61–90 días', ...dinero2('d61_90', 'Vencido 61–90 días ($)') },
      { key: 'd90', label: '+90 días', ...dinero2('d90', 'Vencido +90 días ($)') },
      { key: 'cuentas', ocultaPorDefecto: true, label: 'Cuentas', derecha: true, orden: (f) => f.cuentas, celda: (f) => numero(f.cuentas) },
    ],
  });

  if (!datos) return <Cargando error={error} recargar={recargar} />;

  const quien = esPagar ? (filas.length === 1 ? 'proveedor' : 'proveedores') : (filas.length === 1 ? 'cliente' : 'clientes');
  return (
    <div className="dash-pila">
      <KpiFila className="dash-kpis--cuatro cc-kpis">
        <Contador titulo={esPagar ? 'Por pagar' : 'Por cobrar'} valor={dinero(tot.total)} color={NEUTRO} detalle={`${numero(tot.cuentas)} ${tot.cuentas === 1 ? 'cuenta' : 'cuentas'} · ${filas.length} ${quien}`} />
        <Contador titulo="Vencido" valor={dinero(tot.vencido)} color={tot.vencido > 0 ? ALERTA : NEUTRO} detalle={tot.total > 0 ? `${Math.round((tot.vencido / tot.total) * 100)}% del total` : 'Nada pendiente'} />
        <Contador titulo="Al día" valor={dinero(tot.alDia)} color={NEUTRO} detalle="Aún no vence" />
        <Contador titulo="Vencido +90 días" valor={dinero(tot.d90)} color={tot.d90 > 0 ? ALERTA : NEUTRO} detalle={tot.d90 > 0 ? 'Lo más urgente' : 'Nada tan atrasado'} />
      </KpiFila>
      <BarraReporte tabla={t} />
      <div className="admin-section">
        {filas.length === 0 ? <SinDatos texto={esPagar ? 'No debes nada a tus proveedores en este momento.' : 'Tus clientes no te deben nada en este momento.'} /> : t.tabla}
      </div>
    </div>
  );
}

// ─── Ventas por cliente ───

const PERIODOS_VENTAS = [
  { valor: 0, label: 'Todo el historial' },
  { valor: 30, label: 'Últimos 30 días' },
  { valor: 90, label: 'Últimos 90 días' },
  { valor: 180, label: 'Últimos 6 meses' },
  { valor: 365, label: 'Último año' },
];

function VentasTab() {
  const [dias, setDias] = useState(0);
  const { datos, error, recargar } = useDatos(async () => {
    const lista: any[] = await getShipments();
    // un embarque anulado no es una venta
    return lista.filter((s) => s.status !== 'CANCELLED').map((s) => ({
      cliente: s.client?.name || 'Sin cliente',
      fecha: s.date as string,
      // `totalWeight` está en la unidad del embarque; los kilos van en `totalWeightKg`.
      kg: (s.totalWeightKg ?? s.totalWeight) as number,
      precioKg: s.salePrice as number,
      costo: s.totalCost as number,
      venta: typeof s.totalSale === 'number' ? s.totalSale : undefined,
    }));
  });

  const filas = useMemo(() => {
    if (!datos) return [];
    const hoy = hoyComoDia();
    return ventasPorCliente(datos, dias > 0 ? hoy - (dias - 1) * 24 * 60 * 60 * 1000 : null);
  }, [datos, dias]);

  const total = useMemo(() => {
    const venta = filas.reduce((s, f) => s + f.venta, 0);
    const costo = filas.reduce((s, f) => s + f.costo, 0);
    return {
      embarques: filas.reduce((s, f) => s + f.embarques, 0),
      kg: filas.reduce((s, f) => s + f.kg, 0),
      venta, costo, margen: venta - costo,
      margenPct: costo > 0 ? gananciaSobreCosto(venta, costo) : null,
    };
  }, [filas]);

  const t = useTablaCacao<FilaVentaCliente>({
    clave: 'reporte-ventas',
    filas,
    idFila: (f) => f.cliente,
    ordenInicial: 'venta',
    direccionInicial: 'desc',
    principal: { key: 'cliente', ancho: 200, label: 'Cliente', clase: 'tasks-table-title', orden: (f) => f.cliente, celda: (f) => f.cliente },
    columnas: [
      { key: 'venta', ancho: 120, label: 'Venta', derecha: true, orden: (f) => f.venta, excel: { tipo: 'moneda', titulo: 'Venta ($)' }, celda: (f) => dinero(f.venta) },
      { key: 'margen', ancho: 130, label: 'Ganancia', ayuda: 'Lo que se vendió menos lo que costó el cacao, en dólares.', derecha: true, orden: (f) => f.margen, excel: { tipo: 'moneda', titulo: 'Ganancia ($)' }, celda: (f) => <span className={f.margen >= 0 ? 'cc-pos' : 'cc-neg'}>{dinero(f.margen)}</span> },
      { key: 'margenpct', ancho: 160, anchoExacto: true, label: 'Ganancia sobre costo', ayuda: 'Cuánto se ganó sobre lo que costó el cacao: (venta ÷ costo − 1). Ej.: 10% = por cada $100 de costo, se vendió en $110.', derecha: true, orden: (f) => f.margenPct, excel: { tipo: 'porcentaje', titulo: 'Ganancia sobre costo (%)' }, celda: (f) => (f.margenPct === null ? <span className="cc-vacio">—</span> : `${f.margenPct}%`) },
      { key: 'costo', ancho: 120, label: 'Costo', derecha: true, orden: (f) => f.costo, excel: { tipo: 'moneda', titulo: 'Costo ($)' }, celda: (f) => dinero(f.costo) },
      { key: 'kg', ancho: 130, label: 'Peso (kg)', derecha: true, orden: (f) => f.kg, excel: { titulo: 'Peso (kg)' }, celda: (f) => `${formatKg(f.kg)}` },
      { key: 'embarques', ancho: 130, label: 'Embarques', derecha: true, orden: (f) => f.embarques, celda: (f) => numero(f.embarques) },
    ],
  });

  if (!datos) return <Cargando error={error} recargar={recargar} />;

  return (
    <div className="dash-pila">
      <KpiFila className="dash-kpis--cuatro cc-kpis">
        <Contador titulo="Venta total" valor={dinero(total.venta)} color={NEUTRO} detalle={`${numero(total.embarques)} ${total.embarques === 1 ? 'embarque' : 'embarques'} · ${filas.length} ${filas.length === 1 ? 'cliente' : 'clientes'}`} />
        <Contador titulo="Costo" valor={dinero(total.costo)} color={NEUTRO} detalle="Costo de los lotes vendidos" />
        <Contador titulo="Ganancia" valor={dinero(total.margen)} color={total.margen >= 0 ? NEUTRO : ALERTA} detalle={total.margenPct === null ? undefined : `${total.margenPct}% sobre el costo`} />
        <Contador titulo="Peso vendido" valor={`${numero(total.kg / KG_POR_QUINTAL, 2)} qq`} color={NEUTRO} detalle={`${formatKg(total.kg)}`} />
      </KpiFila>
      <BarraReporte
        tabla={t}
        extra={
          <select className="filter-select select-flecha" value={dias} onChange={(e) => setDias(Number(e.target.value))} aria-label="Periodo">
            {PERIODOS_VENTAS.map((p) => <option key={p.valor} value={p.valor}>{p.label}</option>)}
          </select>
        }
        hayOtros={dias !== 0}
        limpiarOtros={() => setDias(0)}
      />
      <div className="admin-section">
        {filas.length === 0 ? <SinDatos texto="No hay embarques en este periodo." /> : t.tabla}
      </div>
    </div>
  );
}

// ─── Inventario por calidad ───

function InventarioTab({ verDinero }: { verDinero: boolean }) {
  const { datos, error, recargar } = useDatos(async () => {
    const lista: any[] = await getLots({ status: 'OPEN' });
    // Fuente única (valorActual del servidor): lo liquidado según la liquidación, lo demás provisional; igual que el tablero.
    return lista.map((l) => ({ calidad: l.quality?.name || 'Sin calidad', kg: l.netWeight as number, valorLote: Math.round(valorPagableLote(l) * 100) / 100, costoPorKg: l.netWeight > 0 ? valorPagableLote(l) / l.netWeight : 0 }));
  });

  const filas = useMemo(() => (datos ? inventarioPorCalidad(datos) : []), [datos]);
  // Totales desde los lotes (no desde las filas ya redondeadas): así el valor es idéntico al «Inventario valorado»
  // del tablero, y el costo promedio solo cuenta los kilos de lotes CON precio (un lote sin precio lo hundía).
  const total = useMemo(() => {
    const conKg = (datos ?? []).filter((l) => l.kg > 0);
    // Cada lote al centavo y luego la suma: igual que Lotes y el tablero.
    const valor = conKg.reduce((s, l) => s + l.valorLote, 0);
    const kgConPrecio = conKg.filter((l) => l.costoPorKg > 0).reduce((s, l) => s + l.kg, 0);
    return {
      kg: conKg.reduce((s, l) => s + l.kg, 0),
      valor: Math.round(valor * 100) / 100,
      costoKg: kgConPrecio > 0 ? valor / kgConPrecio : null,
      kgConPrecio,
      lotes: conKg.length,
    };
  }, [datos]);

  const t = useTablaCacao<FilaInventarioCalidad>({
    clave: 'reporte-inventario',
    filas,
    idFila: (f) => f.calidad,
    ordenInicial: verDinero ? 'valor' : 'kg',
    direccionInicial: 'desc',
    principal: { key: 'calidad', ancho: 180, label: 'Calidad', clase: 'tasks-table-title', orden: (f) => f.calidad, celda: (f) => f.calidad },
    columnas: [
      { key: 'lotes', ancho: 95, label: 'Lotes', derecha: true, orden: (f) => f.lotes, celda: (f) => numero(f.lotes) },
      { key: 'kg', ancho: 150, label: 'Peso (kg)', derecha: true, orden: (f) => f.kg, excel: { titulo: 'Peso (kg)' }, celda: (f) => `${formatKg(f.kg)}` },
      { key: 'qq', ancho: 135, label: 'Quintales (qq)', derecha: true, orden: (f) => f.kg / KG_POR_QUINTAL, excel: { titulo: 'Quintales (qq)' }, celda: (f) => numero(f.kg / KG_POR_QUINTAL, 2) },
      ...(verDinero
        ? [
            { key: 'sinPrecio', ancho: 135, label: 'Sin precio', derecha: true, ayuda: 'Kilos de lotes que todavía no tienen precio: valen $0 y no entran al costo promedio.', orden: (f: FilaInventarioCalidad) => f.kgSinPrecio, excel: { titulo: 'Kg sin precio' }, celda: (f: FilaInventarioCalidad) => (f.kgSinPrecio > 0 ? `${formatKg(f.kgSinPrecio)}` : <span className="cc-vacio">—</span>) },
            { key: 'costo', ancho: 210, label: 'Costo promedio', ayuda: 'Solo de los kilos con precio: kilos con precio × costo promedio = valor.', derecha: true, orden: (f: FilaInventarioCalidad) => f.costoPromedioKg, excel: { tipo: 'moneda' as const, titulo: 'Costo promedio ($/kg)' }, celda: (f: FilaInventarioCalidad) => (f.costoPromedioKg === null ? <span className="cc-vacio">—</span> : <>{dinero(f.costoPromedioKg * KG_POR_QUINTAL)}<span className="cc-sub"> /qq</span></>) },
            { key: 'valor', ancho: 130, label: 'Valor', derecha: true, orden: (f: FilaInventarioCalidad) => f.valor, excel: { tipo: 'moneda' as const, titulo: 'Valor ($)' }, celda: (f: FilaInventarioCalidad) => dinero(f.valor) },
          ]
        : []),
    ],
  });

  if (!datos) return <Cargando error={error} recargar={recargar} />;

  return (
    <div className="dash-pila">
      <KpiFila className="dash-kpis--cuatro cc-kpis">
        {verDinero && <Contador titulo="Valor del inventario" valor={dinero(total.valor)} color={NEUTRO} detalle={total.kg - total.kgConPrecio > 0.0001 ? textoSinPrecio(total.kg - total.kgConPrecio) : 'Liquidado según la liquidación; el resto provisional'} />}
        <Contador titulo="Peso" valor={`${numero(total.kg / KG_POR_QUINTAL, 2)} qq`} color={NEUTRO} detalle={`${formatKg(total.kg)}`} />
        <Contador titulo="Lotes con existencia" valor={numero(total.lotes)} color={NEUTRO} detalle={`${filas.length} ${filas.length === 1 ? 'calidad' : 'calidades'}`} />
        {verDinero && <Contador titulo="Costo promedio" valor={total.costoKg !== null ? `${dinero(total.costoKg * KG_POR_QUINTAL)}/qq` : '—'} color={NEUTRO} detalle={total.costoKg !== null ? `${dinero(total.costoKg)} por kg · solo lotes con precio` : 'Ningún lote tiene precio todavía'} />}
      </KpiFila>
      <BarraReporte tabla={t} />
      <div className="admin-section">
        {filas.length === 0 ? <SinDatos texto="No tienes lotes con existencia en este momento." /> : t.tabla}
      </div>
    </div>
  );
}
