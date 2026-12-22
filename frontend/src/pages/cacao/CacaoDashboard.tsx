import { useState, useEffect, useCallback } from 'react';
import { KG_POR_QUINTAL } from './useCacaoUnidades';
import '../../components/common/select-flecha.css';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Boxes, CheckCircle2, Wallet } from 'lucide-react';
import {
  getDashboard, getDashboardCompras, getDashboardDinero, getDashboardComprasDinero,
} from '../../services/cacao.service';
import PageHeader from '../../components/common/PageHeader';
import PageTabs, { type PageTab } from '../../components/common/PageTabs';
import ClearFiltersButton from '../../components/common/ClearFiltersButton';
import {
  Tarjeta, KpiFila, Contador, BarraH, SinDatos, dinero, iso,
} from '../../components/ventas/dashboard/DashboardBits';
import { AreaGrafico } from '../../components/ventas/dashboard/DashboardGraficos';
import { useTablaCacao, type ColumnaCacao } from './useTablaCacao';
import ErrorBanner from '../../components/common/ErrorBanner';
import { usePerm } from '../../contexts/PermissionsContext';
import { Ayuda, Codigo } from './ui';
import { apiErrorMessage, formatDateEc, formatKg, textoSinPrecio } from './utils';
import { useUnidadPrecio, desdeKg } from './precioUnidad';
import './cacao-ux.css';
import './CacaoDashboard.css';

// El dashboard de Ventas pasó a un periodo único con calendario; el de Cacao conserva su selector de
// «últimos N días» (se movió aquí desde DashboardBits, donde ya no lo usa nadie más).
const PERIODOS = [
  { dias: 30, label: '30 días', completo: 'Últimos 30 días' },
  { dias: 90, label: '90 días', completo: 'Últimos 90 días' },
  { dias: 180, label: '6 meses', completo: 'Últimos 6 meses' },
  { dias: 365, label: '1 año', completo: 'Último año' },
];

/** Últimos N días contando hoy, en hora local de quien mira. */
function periodoDesdeDias(dias: number): { desde: string; hasta: string } {
  const hoy = new Date();
  const ini = new Date(hoy);
  ini.setDate(hoy.getDate() - (dias - 1));
  return { desde: iso(ini), hasta: iso(hoy) };
}

// Segmentado propio de la app (el mismo de «Ver precios en $/qq | $/kg»), no el desplegable del navegador.
function SelectorPeriodo({ dias, onChange }: { dias: number; onChange: (d: number) => void }) {
  return (
    <div className="cc-precio-unidad cc-periodo" role="radiogroup" aria-labelledby="cacao-periodo">
      {PERIODOS.map((p) => (
        <button key={p.dias} type="button" role="radio" aria-checked={dias === p.dias} title={p.completo} onClick={() => onChange(p.dias)}>{p.label}</button>
      ))}
    </div>
  );
}

const periodoTexto = (dias: number) => (dias === 365 ? 'último año' : dias === 180 ? 'últimos 6 meses' : `últimos ${dias} días`);

// Los pasos opcionales se muestran, pero no mantienen la guía a la vista: solo los obligatorios la hacen aparecer.
const PASOS_INICIALES: Array<{ clave: 'calidades' | 'saco' | 'puntos' | 'proveedores' | 'recepciones'; titulo: string; texto: string; ruta: string; opcional?: boolean }> = [
  { clave: 'calidades', titulo: 'Crea tus calidades de cacao', texto: 'Define cuánto se descuenta por humedad e impurezas en cada calidad.', ruta: '/cacao/configuracion?tab=calidades' },
  { clave: 'proveedores', titulo: 'Registra a tus proveedores', texto: 'Las personas y empresas a las que les compras cacao.', ruta: '/cacao/suppliers' },
  { clave: 'recepciones', titulo: 'Registra tu primera recepción', texto: 'Al guardarla se crea su lote y entra al inventario.', ruta: '/cacao/receptions?nueva=1' },
  { clave: 'saco', titulo: 'Configura el peso de tu saco', texto: 'Solo si compras o vendes en sacos; las toneladas, los quintales y los kilos no lo necesitan.', ruta: '/cacao/configuracion?tab=unidades', opcional: true },
  { clave: 'puntos', titulo: 'Crea tus puntos de acopio', texto: 'Solo si recibes cacao en varias sucursales; así cada recepción dice dónde se recibió.', ruta: '/cacao/configuracion?tab=puntos', opcional: true },
];

// ─── Lo que devuelve el servidor ───
interface ProveedorAcopio {
  supplierId: number; nombre: string; entregas: number; pesoNetoKg: number; pesoNetoQq: number; pctPeso: number; sinLiquidar: number;
}
interface ComprasAcopio {
  agrupadoPor: 'dia' | 'semana';
  totales: {
    entregas: number; pesoNetoKg: number; pesoNetoQq: number; sinLiquidar: number; sinLiquidarPct: number;
    parciales: number; liquidadas: number; cerradas: number; manuales: number; noManuales: number; manualesPct: number;
  };
  porProveedor: ProveedorAcopio[];
  porCalidad: { nombre: string; pesoNetoKg: number; pesoNetoQq: number; pctPeso: number }[];
  pesoPorPeriodo: { clave: string; pesoNetoKg: number }[];
}
interface ProveedorDinero {
  supplierId: number; nombre: string; entregas: number; compra: number; precioPromedioQq: number | null; pctCompra: number;
}
interface ComprasDinero {
  agrupadoPor: 'dia' | 'semana';
  totales: { entregas: number; compra: number; precioPromedioQq: number | null; precioPromedioKg: number | null };
  porProveedor: ProveedorDinero[];
  precioPorPeriodo: { clave: string; precioQq: number | null }[];
}

const numero = (n: number, decimales = 0) => n.toLocaleString('en-US', { minimumFractionDigits: decimales, maximumFractionDigits: decimales });
const fmtKg = (n: number) => formatKg(n, 0);
const etiquetaDia = (clave: string) => clave.slice(0, 10).split('-').reverse().slice(0, 2).join('/');
// Un solo factor de quintal en todo Cacao (useCacaoUnidades), el mismo del servidor.
const KG_POR_QQ = KG_POR_QUINTAL;
// Las cifras van en azul oscuro; el naranja se reserva para lo que hay que atender.
const NEUTRO = '#1a365d';
const ALERTA = '#c05621';

type Pestana = 'acopio' | 'dinero';

export default function CacaoDashboard() {
  const { canView } = usePerm();
  const [params, setParams] = useSearchParams();
  const verDinero = canView('CACAO_PAGOS');
  const pestana: Pestana = params.get('pestana') === 'dinero' && verDinero ? 'dinero' : 'acopio';
  const [dias, setDias] = useState(30);

  const pestanas: PageTab<Pestana>[] = [
    { key: 'acopio', label: 'Acopio', icon: Boxes, title: 'Lo que entra y lo que hay en bodega: kilos, entregas y tickets' },
    ...(verDinero ? [{ key: 'dinero' as const, label: 'Dinero', icon: Wallet, title: 'Lo que se paga y lo que se cobra' }] : []),
  ];

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Dashboard"
        description={pestana === 'dinero'
          ? 'Lo que debes a tus proveedores, lo que te deben tus clientes y cuánto compraste.'
          : 'Cuánto cacao entró, cuánto hay en bodega y cómo van las entregas.'}
        actions={<CacaoGuiaBoton />}
      />
      {/* Una sola pestaña no hace falta: quien no tiene dinero ve Acopio directo. */}
      {pestanas.length > 1 && (
        <PageTabs tabs={pestanas} value={pestana} onChange={(k) => setParams(k === 'acopio' ? {} : { pestana: k }, { replace: true })} label="Secciones del dashboard" />
      )}
      {pestana === 'acopio' ? <AcopioTab dias={dias} setDias={setDias} /> : <DineroTab dias={dias} setDias={setDias} />}
    </div>
  );
}

function CacaoGuiaBoton() {
  const navigate = useNavigate();
  return <button className="btn-secondary" onClick={() => navigate('/cacao/guia')}>Cómo funciona</button>;
}

/** Barra con el periodo de las cifras de la pestaña. Lo de «hoy» (bodega, por pagar…) no lo usa y lo dice. */
function BarraPeriodo({ dias, setDias }: { dias: number; setDias: (d: number) => void }) {
  return (
    <div className="dash-barra">
      <span id="cacao-periodo" className="dash-barra-etiqueta" style={{ fontSize: 13, color: '#4a5568', fontWeight: 600 }}>Periodo</span>
      <SelectorPeriodo dias={dias} onChange={setDias} />
      <ClearFiltersButton onClear={() => setDias(30)} disabled={dias === 30} />
      <p className="dash-barra-nota">Las cifras marcadas «hoy» no dependen del periodo.</p>
    </div>
  );
}

// ═══════════════════════════ Acopio ═══════════════════════════

function AcopioTab({ dias, setDias }: { dias: number; setDias: (d: number) => void }) {
  const navigate = useNavigate();
  // Quien no ve el dinero (la báscula) trabaja en kg: el panel no le mezcla quintales y kilos.
  const enKg = !usePerm().canView('CACAO_PAGOS');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  // Un 403 trae el motivo del servidor (p. ej. el super administrador, que no tiene empresa): se muestra
  // en lugar del tablero, que sin datos solo confundiría.
  const [errorCarga, setErrorCarga] = useState('');
  const [compras, setCompras] = useState<ComprasAcopio | null>(null);
  const [errorCompras, setErrorCompras] = useState(false);

  useEffect(() => {
    getDashboard()
      .then(setData)
      .catch((err) => {
        console.error(err);
        if (err?.response?.status === 403) setErrorCarga(apiErrorMessage(err, ''));
      })
      .finally(() => setLoading(false));
  }, []);

  const cargarCompras = useCallback(() => {
    const { desde, hasta } = periodoDesdeDias(dias);
    setErrorCompras(false);
    getDashboardCompras(desde, hasta).then(setCompras).catch((err) => { console.error(err); setErrorCompras(true); });
  }, [dias]);
  useEffect(() => { cargarCompras(); }, [cargarCompras]);

  if (loading) return <div className="loading-state">Cargando dashboard...</div>;
  if (errorCarga) return <ErrorBanner mensaje={errorCarga} />;

  const setup = data?.setup;
  const pasosPendientes = setup ? PASOS_INICIALES.filter((p) => !p.opcional && !setup[p.clave]) : [];
  const t = compras?.totales;
  const periodo = periodoTexto(dias);
  const kgBodega: number = data?.totalInventoryKg || 0;
  const lotes: number = data?.openLotCount || 0;

  return (
    <div className="dash-pila">
      {pasosPendientes.length > 0 && (
        <div style={{ padding: '18px 20px', background: '#fff', border: '1px solid #edf0f4', borderRadius: '14px', boxShadow: '0 1px 3px rgba(15, 23, 42, 0.06)' }}>
          <h2 style={{ fontSize: '15px', fontWeight: 700, color: 'var(--azul-oscuro)', margin: '0 0 4px' }}>Primeros pasos</h2>
          <p style={{ fontSize: '13px', color: '#4a5568', margin: '0 0 12px' }}>
            Antes de registrar tu primera compra, deja listo lo propio de tu empresa. Esta guía desaparece cuando completes los tres primeros pasos; los marcados «opcional» son solo si te aplican.
          </p>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '10px' }}>
            {PASOS_INICIALES.map((p, i) => {
              const hecho = !!setup?.[p.clave];
              return (
                <button
                  key={p.clave}
                  onClick={() => navigate(p.ruta)}
                  style={{ textAlign: 'left', padding: '12px 14px', background: hecho ? '#f7fafc' : 'white', border: `1px solid ${hecho ? '#e2e8f0' : '#cbd5e0'}`, borderRadius: '10px', cursor: 'pointer' }}
                >
                  <div style={{ fontSize: '13px', fontWeight: 600, color: hecho ? '#276749' : '#2d3748' }}>
                    {hecho ? '✓' : p.opcional ? '•' : `${i + 1}.`} {p.titulo}{p.opcional && !hecho ? ' (opcional)' : ''}
                  </div>
                  <div style={{ fontSize: '12px', color: '#718096', marginTop: '4px', lineHeight: 1.4 }}>{p.texto}</div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <BarraPeriodo dias={dias} setDias={setDias} />

      {errorCompras ? (
        <div className="admin-section">
          <p style={{ margin: 0, color: '#718096' }}>No se pudieron cargar las cifras. Revisa tu conexión e inténtalo de nuevo.</p>
          <button type="button" className="btn-secondary" onClick={cargarCompras} style={{ marginTop: 10, padding: '8px 16px', fontSize: '0.9rem' }}>Reintentar</button>
        </div>
      ) : !compras || !t ? (
        <div className="loading-state">Cargando cifras...</div>
      ) : (
        <>
          {/* La báscula ve kilos y quien paga ve quintales: se dice para que dos personas no comparen cifras en unidades distintas (ronda 8). */}
          <p className="cc-ayuda cc-inventario-linea">{enKg ? 'Pesos en kilos (kg).' : 'Pesos en quintales (qq); debajo, su equivalente en kilos.'}</p>
          <KpiFila className="dash-kpis--cuatro cc-kpis">
            <Contador titulo="En bodega · hoy" valor={enKg ? fmtKg(kgBodega) : `${numero(kgBodega / KG_POR_QQ, 2)} qq`} color={NEUTRO} detalle={`${enKg ? '' : `${fmtKg(kgBodega)} `}en ${lotes} ${lotes === 1 ? 'lote abierto' : 'lotes abiertos'}`} onClick={() => navigate('/cacao/lots')} />
            <Contador titulo="Recibido" valor={enKg ? fmtKg(t.pesoNetoKg) : `${numero(t.pesoNetoQq, 2)} qq`} color={NEUTRO} detalle={enKg ? periodo : `${fmtKg(t.pesoNetoKg)} · ${periodo}`} onClick={() => navigate('/cacao/receptions')} />
            <Contador titulo="Entregas" valor={numero(t.entregas)} color={NEUTRO} detalle={`${t.liquidadas} ${t.liquidadas === 1 ? 'liquidada' : 'liquidadas'} · ${t.parciales} en parte`} onClick={() => navigate('/cacao/receptions')} />
            <Contador titulo="Sin liquidar" valor={numero(t.sinLiquidar)} color={t.sinLiquidar > 0 ? ALERTA : NEUTRO} detalle={t.cerradas > 0 ? `${t.sinLiquidarPct}% de las entregas · ${t.cerradas} ${t.cerradas === 1 ? 'excluida' : 'excluidas'} de la liquidación (no se ${t.cerradas === 1 ? 'pagará' : 'pagarán'})` : `${t.sinLiquidarPct}% de las entregas`} onClick={() => navigate('/cacao/receptions')} />
            <Contador titulo="Ingresadas a mano" valor={`${numero(t.manualesPct, 1)}%`} color={NEUTRO} detalle={`Recepciones con el peso escrito a mano, sin báscula conectada: ${t.manuales} de ${t.entregas}`} onClick={() => navigate('/cacao/receptions')} />
          </KpiFila>
          <p className="cc-dash-nota">Liquidar es calcular lo que se le debe pagar al proveedor por una entrega (el peso recibido menos los descuentos, por su precio) y aprobarlo. «Sin liquidar» son las entregas que todavía no tienen ese cálculo.</p>

          {t.entregas === 0 ? (
            <Tarjeta titulo="Sin entregas en este periodo" hint={`No hay recepciones en los ${periodo}.`}>
              <SinDatos texto="Cuando registres recepciones, aquí verás cuánto cacao entró, de quién y de qué calidad." />
            </Tarjeta>
          ) : (
            <AcopioDetalle compras={compras} enKg={enKg} />
          )}
        </>
      )}
    </div>
  );
}

function AcopioDetalle({ compras, enKg }: { compras: ComprasAcopio; enKg: boolean }) {
  const top5 = compras.porProveedor.slice(0, 5);
  const maxProveedor = Math.max(0, ...top5.map((p) => p.pesoNetoKg));
  const maxCalidad = Math.max(0, ...compras.porCalidad.map((c) => c.pesoNetoKg));
  const puntos = compras.pesoPorPeriodo.map((p) => ({ etiqueta: etiquetaDia(p.clave), valor: Math.round((enKg ? p.pesoNetoKg : p.pesoNetoKg / KG_POR_QQ) * 100) / 100 }));

  return (
    <>
      <div className="dash-grid">
        <Tarjeta titulo="Top 5 proveedores" hint="Por cacao entregado en el periodo.">
          {top5.map((p) => (
            <BarraH key={p.supplierId} etiqueta={p.nombre} valor={p.pesoNetoKg} max={maxProveedor} color="#2b6cb0" detalle={`${enKg ? fmtKg(p.pesoNetoKg) : `${numero(p.pesoNetoQq, 2)} qq`} · ${p.pctPeso}%`} />
          ))}
        </Tarjeta>

        <Tarjeta titulo="Cacao por calidad" hint="Cuánto entró de cada calidad.">
          {compras.porCalidad.map((c) => (
            <BarraH key={c.nombre} etiqueta={c.nombre} valor={c.pesoNetoKg} max={maxCalidad} color="#2b6cb0" detalle={`${enKg ? fmtKg(c.pesoNetoKg) : `${numero(c.pesoNetoQq, 2)} qq`} · ${c.pctPeso}%`} />
          ))}
        </Tarjeta>

        <Tarjeta titulo="Cacao recibido" hint={`${enKg ? 'Kilos' : 'Quintales'} por ${compras.agrupadoPor === 'semana' ? 'semana' : 'día'}.`}>
          {puntos.length === 0 ? (
            <SinDatos texto="Aún no hay entregas para graficar." />
          ) : (
            <AreaGrafico puntos={puntos} color="#2b6cb0" aria={`${enKg ? 'Kilos' : 'Quintales'} de cacao recibidos en el tiempo`} etiquetas="clave" formato={(n) => numero(n, 0)} formatoEje={(n) => numero(n, 0)} />
          )}
        </Tarjeta>
      </div>

      <Tarjeta titulo="Detalle por proveedor" hint="Lo que entregó cada proveedor. Puedes buscar, ordenar y descargarlo con «Exportar».">
        <DetalleAcopio filas={compras.porProveedor} enKg={enKg} />
      </Tarjeta>
    </>
  );
}

function BarraTabla({ t }: { t: Pick<ReturnType<typeof useTablaCacao>, 'buscador' | 'selectorColumnas' | 'botonExportar' | 'limpiarBusqueda' | 'hayBusqueda'> }) {
  return (
    <div className="filter-bar filter-bar--cacao">
      <div className="filter-bar-fields">{t.buscador}</div>
      <div className="filter-bar-actions">
        {t.selectorColumnas}
        {t.botonExportar}
        <ClearFiltersButton onClear={t.limpiarBusqueda} disabled={!t.hayBusqueda} />
      </div>
    </div>
  );
}

function DetalleAcopio({ filas, enKg }: { filas: ProveedorAcopio[]; enKg: boolean }) {
  const t = useTablaCacao<ProveedorAcopio>({
    clave: 'dashboard-acopio-proveedores',
    filas,
    idFila: (p) => p.supplierId,
    ordenInicial: 'peso',
    direccionInicial: 'desc',
    principal: { key: 'proveedor', ancho: 220, label: 'Proveedor', clase: 'tasks-table-title', filtro: { tipo: 'texto', getValue: (p) => p.nombre }, orden: (p) => p.nombre, celda: (p) => p.nombre },
    columnas: [
      { key: 'entregas', label: 'Entregas', derecha: true, filtro: { tipo: 'numero', getValue: (p) => p.entregas }, orden: (p) => p.entregas, celda: (p) => numero(p.entregas) },
      { key: 'peso', ancho: 150, label: 'Peso neto (kg)', derecha: true, filtro: { tipo: 'numero', getValue: (p) => p.pesoNetoKg }, orden: (p) => p.pesoNetoKg, excel: { titulo: 'Peso neto (kg)' }, celda: (p) => fmtKg(p.pesoNetoKg) },
      ...(enKg ? [] : [{ key: 'quintales', ancho: 130, label: 'Quintales (qq)', derecha: true, filtro: { tipo: 'numero', getValue: (p) => p.pesoNetoQq }, orden: (p) => p.pesoNetoQq, excel: { titulo: 'Quintales (qq)' }, celda: (p: ProveedorAcopio) => numero(p.pesoNetoQq, 2) }] as ColumnaCacao<ProveedorAcopio>[]),
      { key: 'pct', label: '% del peso', derecha: true, filtro: { tipo: 'numero', getValue: (p) => p.pctPeso }, orden: (p) => p.pctPeso, excel: { tipo: 'porcentaje', titulo: '% del peso recibido' }, celda: (p) => `${p.pctPeso}%` },
      { key: 'sinliquidar', ancho: 130, label: 'Sin liquidar', derecha: true, filtro: { tipo: 'numero', getValue: (p) => p.sinLiquidar }, orden: (p) => p.sinLiquidar, celda: (p) => numero(p.sinLiquidar) },
    ],
  });
  return (
    <>
      <BarraTabla t={t} />
      {t.tabla}
    </>
  );
}

// ═══════════════════════════ Dinero ═══════════════════════════

function DineroTab({ dias, setDias }: { dias: number; setDias: (d: number) => void }) {
  const navigate = useNavigate();
  // Los precios de venta se ven en la misma unidad que en las compras ($/qq o $/kg).
  const { unidad } = useUnidadPrecio();
  const abrevPrecio = unidad === 'QQ' ? 'qq' : 'kg';
  const [data, setData] = useState<any>(null);
  const [errorHoy, setErrorHoy] = useState('');
  const [compras, setCompras] = useState<ComprasDinero | null>(null);
  const [errorCompras, setErrorCompras] = useState(false);

  useEffect(() => {
    getDashboardDinero()
      .then(setData)
      .catch((err) => { console.error(err); setErrorHoy(apiErrorMessage(err, 'No se pudieron cargar las cifras de dinero.')); });
  }, []);

  const cargarCompras = useCallback(() => {
    const { desde, hasta } = periodoDesdeDias(dias);
    setErrorCompras(false);
    getDashboardComprasDinero(desde, hasta).then(setCompras).catch((err) => { console.error(err); setErrorCompras(true); });
  }, [dias]);
  useEffect(() => { cargarCompras(); }, [cargarCompras]);

  if (errorHoy) return <ErrorBanner mensaje={errorHoy} />;
  if (!data) return <div className="loading-state">Cargando cifras de dinero...</div>;

  const porAprobar: number = data.pendingApprovalCount || 0;
  const periodo = periodoTexto(dias);

  return (
    <div className="dash-pila">
      <BarraPeriodo dias={dias} setDias={setDias} />

      <KpiFila className="dash-kpis--cuatro cc-kpis">
        <Contador titulo="Por pagar · hoy" valor={dinero(data.totalPayables || 0)} color={NEUTRO} detalle={data.payableCount ? `${data.payableCount} ${data.payableCount === 1 ? 'cuenta' : 'cuentas'} a proveedores` : 'Nada pendiente'} onClick={() => navigate('/cacao/payables')} />
        <Contador titulo="Por cobrar · hoy" valor={dinero(data.totalReceivables || 0)} color={NEUTRO} detalle={data.receivableCount ? `${data.receivableCount} ${data.receivableCount === 1 ? 'cuenta' : 'cuentas'} de clientes` : 'Nada pendiente'} onClick={() => navigate('/cacao/receivables')} />
        <Contador titulo="Por aprobar · hoy" valor={dinero(data.pendingApprovalAmount || 0)} color={NEUTRO} detalle={porAprobar ? `${porAprobar} ${porAprobar === 1 ? 'liquidación' : 'liquidaciones'}` : 'Ninguna pendiente'} onClick={() => navigate('/cacao/settlements')} />
        <Contador titulo="Compra del periodo" valor={compras ? dinero(compras.totales.compra) : '…'} color={NEUTRO} detalle={`Liquidado + provisional · ${periodo}`} />
        <Contador titulo="Inventario valorado · hoy" valor={dinero(data.inventoryValue || 0)} color={NEUTRO} detalle={(data.inventoryKgSinPrecio || 0) > 0 ? textoSinPrecio(data.inventoryKgSinPrecio) : `${fmtKg(data.totalInventoryKg || 0)} · liquidado + provisional`} onClick={() => navigate('/cacao/lots')} />
      </KpiFila>

      {errorCompras ? (
        <div className="admin-section">
          <p style={{ margin: 0, color: '#718096' }}>No se pudieron cargar las compras del periodo. Revisa tu conexión e inténtalo de nuevo.</p>
          <button type="button" className="btn-secondary" onClick={cargarCompras} style={{ marginTop: 10, padding: '8px 16px', fontSize: '0.9rem' }}>Reintentar</button>
        </div>
      ) : !compras ? (
        <div className="loading-state">Cargando compras...</div>
      ) : (
        <DineroDetalle compras={compras} data={data} periodo={periodo} />
      )}

      <Tarjeta
        titulo="Últimos embarques"
        hint="Los cinco más recientes."
        accion={<button className="btn-secondary" style={{ padding: '6px 12px', fontSize: '0.8rem', whiteSpace: 'nowrap' }} onClick={() => navigate('/cacao/shipments')}>Ver todos</button>}
      >
        {!data.recentShipments?.length ? (
          <SinDatos texto="No hay embarques recientes." />
        ) : (
          <div className="tasks-table-wrapper">
            <table className="tasks-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Cliente</th>
                  <th>Referencia</th>
                  <th className="cc-num">Peso total</th>
                  <th className="cc-num">Precio de venta ($/{abrevPrecio})</th>
                  <th className="cc-num">Ganancia sobre costo<Ayuda texto="Cuánto se ganó sobre lo que costó el cacao: (venta ÷ costo − 1)." /></th>
                </tr>
              </thead>
              <tbody>
                {data.recentShipments.map((s: any) => (
                  <tr key={s.id}>
                    <td className="cc-num">{formatDateEc(s.date)}</td>
                    <td>{s.client?.name || <span className="cc-vacio">—</span>}</td>
                    <td><Codigo>{s.contractRef}</Codigo></td>
                    <td className="cc-num">{fmtKg(s.totalWeightKg ?? s.totalWeight ?? 0)}</td>
                    <td className="cc-num">{dinero(desdeKg(s.salePrice, unidad))}</td>
                    <td className={`cc-num ${s.margin >= 0 ? 'cc-pos' : 'cc-neg'}`}>{s.margin}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Tarjeta>
    </div>
  );
}

function DineroDetalle({ compras, data, periodo }: { compras: ComprasDinero; data: any; periodo: string }) {
  const navigate = useNavigate();
  const t = compras.totales;
  const top5 = compras.porProveedor.slice(0, 5);
  const maxProveedor = Math.max(0, ...top5.map((p) => p.compra));
  const puntosPrecio = compras.precioPorPeriodo
    .filter((p) => p.precioQq !== null)
    .map((p) => ({ etiqueta: etiquetaDia(p.clave), valor: p.precioQq as number }));
  const sinFijarKg: number = data.openFixingKg || 0;

  if (t.entregas === 0) {
    return (
      <Tarjeta titulo="Sin compras en este periodo" hint={`No hay recepciones en los ${periodo}.`}>
        <SinDatos texto="Cuando registres recepciones, aquí verás cuánto compraste, a quién y a qué precio por quintal." />
      </Tarjeta>
    );
  }

  return (
    <>
      <div className="dash-grid">
        <Tarjeta titulo="Top 5 proveedores" hint="Por lo comprado en el periodo.">
          {top5.map((p) => (
            <BarraH key={p.supplierId} etiqueta={p.nombre} valor={p.compra} max={maxProveedor} color="#2b6cb0" detalle={`${dinero(p.compra)} · ${p.pctCompra}%`} />
          ))}
        </Tarjeta>

        <Tarjeta
          titulo="Precio promedio por quintal"
          hint={`${t.precioPromedioQq === null ? 'Sin precio' : `${dinero(t.precioPromedioQq)} por quintal`}${t.precioPromedioKg === null ? '' : ` · ${dinero(t.precioPromedioKg)} por kg`}`}
        >
          {puntosPrecio.length === 0 ? (
            <SinDatos texto="Aún no hay precios para graficar." />
          ) : (
            <AreaGrafico puntos={puntosPrecio} color="#2b6cb0" aria="Precio promedio por quintal en el tiempo" etiquetas="clave" formato={(n) => `${numero(n, 0)}`} formatoEje={(n) => numero(n, 0)} ejeDesdeMinimo />
          )}
        </Tarjeta>

        {/* La exposición sin fijar ya no es una cifra principal: queda aquí, como aviso, con su pantalla. */}
        <Tarjeta
          titulo="Precios por fijar"
          hint="Cacao comprado a precio provisional."
          className="cc-por-fijar"
        >
          {sinFijarKg > 0 ? (
            <div className="cc-por-fijar-cuerpo">
              <p className="cc-por-fijar-cifra">{dinero(data.openFixingValue || 0)}</p>
              <p className="cc-por-fijar-sub">
                {fmtKg(sinFijarKg)} pendientes de fijar, a su precio provisional.
                <Ayuda texto="Kilos en bodega por su precio provisional, sin contar el peso que se descuenta por humedad e impurezas (eso no se paga). Es el mismo criterio de valor que Lotes e inventario." />
              </p>
              {(data.openFixingBruto || 0) > (data.openFixingValue || 0) + 0.005 && (
                <p className="cc-por-fijar-sub cc-por-fijar-bruto">
                  Sin descontar humedad ni impurezas serían {dinero(data.openFixingBruto)} (kilos × precio provisional, como se ve en la lista de Fijaciones).
                </p>
              )}
            </div>
          ) : (data.inventoryKgSinPrecio || 0) > 0 || (data.inventoryKgProvisional || 0) > 0 ? (
            // Sin fijaciones pendientes no quiere decir que todo tenga precio: se dice lo que falta (ronda 7).
            <div className="cc-por-fijar-cuerpo">
              <p className="cc-por-fijar-sub" style={{ margin: 0 }}>Ninguna fijación pendiente. En bodega todavía hay:</p>
              <ul className="cc-por-fijar-lista">
                {(data.inventoryKgSinPrecio || 0) > 0 && <li><strong>{fmtKg(data.inventoryKgSinPrecio)}</strong> sin precio (ponlo en Recepciones)</li>}
                {(data.inventoryKgProvisional || 0) > 0 && <li><strong>{fmtKg(data.inventoryKgProvisional)}</strong> con precio provisional, sin liquidar</li>}
              </ul>
            </div>
          ) : (
            <div className="cc-por-fijar-cuerpo cc-por-fijar-cuerpo--vacio">
              <CheckCircle2 size={18} aria-hidden />
              <span>Todo el cacao en bodega tiene su precio definitivo.</span>
            </div>
          )}
          <p className="cc-por-fijar-nota">Fijar el precio es registrar el acuerdo con el proveedor. Es informativo: no cambia lo que se paga.</p>
          <button type="button" className="btn-secondary cc-por-fijar-boton" onClick={() => navigate('/cacao/price-fixings')}>Ver fijaciones</button>
        </Tarjeta>
      </div>

      <Tarjeta titulo="Detalle por proveedor" hint="Lo que compraste a cada proveedor. Puedes buscar, ordenar y descargarlo con «Exportar».">
        <DetalleDinero filas={compras.porProveedor} />
      </Tarjeta>
    </>
  );
}

function DetalleDinero({ filas }: { filas: ProveedorDinero[] }) {
  const t = useTablaCacao<ProveedorDinero>({
    clave: 'dashboard-dinero-proveedores',
    filas,
    idFila: (p) => p.supplierId,
    ordenInicial: 'compra',
    direccionInicial: 'desc',
    principal: { key: 'proveedor', ancho: 220, label: 'Proveedor', clase: 'tasks-table-title', filtro: { tipo: 'texto', getValue: (p) => p.nombre }, orden: (p) => p.nombre, celda: (p) => p.nombre },
    columnas: [
      { key: 'entregas', label: 'Entregas', derecha: true, filtro: { tipo: 'numero', getValue: (p) => p.entregas }, orden: (p) => p.entregas, celda: (p) => numero(p.entregas) },
      { key: 'compra', ancho: 140, label: 'Compra', derecha: true, filtro: { tipo: 'numero', getValue: (p) => p.compra }, orden: (p) => p.compra, excel: { tipo: 'moneda', titulo: 'Compra ($)' }, celda: (p) => dinero(p.compra) },
      { key: 'precio', ancho: 150, label: 'Precio por qq', derecha: true, filtro: { tipo: 'numero', getValue: (p) => p.precioPromedioQq }, orden: (p) => p.precioPromedioQq, excel: { tipo: 'moneda', titulo: 'Precio promedio por qq ($)' }, celda: (p) => (p.precioPromedioQq === null ? '—' : dinero(p.precioPromedioQq)) },
      { key: 'pct', label: '% compra', derecha: true, filtro: { tipo: 'numero', getValue: (p) => p.pctCompra }, orden: (p) => p.pctCompra, excel: { tipo: 'porcentaje', titulo: '% de la compra' }, celda: (p) => `${p.pctCompra}%` },
    ],
  });
  return (
    <>
      <BarraTabla t={t} />
      {t.tabla}
    </>
  );
}
