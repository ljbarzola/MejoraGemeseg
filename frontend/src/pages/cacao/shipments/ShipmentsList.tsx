import { useState, useEffect } from 'react';
import PageHeader from '../../../components/common/PageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { getShipments } from '../../../services/cacao.service';
import { formatDateEc, formatNum, formatMoney } from '../utils';
import { useTablaCacao } from '../useTablaCacao';
import { usePerm } from '../../../contexts/PermissionsContext';
import { Codigo, Estado, useAvisoExito, type Tono } from '../ui';
import { SelectorUnidadPrecio, useUnidadPrecio, desdeKg } from '../precioUnidad';
import { ShipmentFormModal } from './ShipmentForm';
import '../cacao-ux-flujos.css';
import SoloConPagos from '../SoloConPagos';

const codigoEmbarque = (id: number) => `EMB-${String(id).padStart(4, '0')}`;

// Sin el permiso de Pagos y cobros no llega la cuenta por cobrar: el estado solo dice si el embarque sigue vigente.
function getDisplayStatus(s: any, conDinero = true): { label: string; tono: Tono } {
  if (s.status === 'CANCELLED') return { label: 'Anulado', tono: 'alerta' };
  if (!conDinero) return { label: 'Registrado', tono: 'info' };
  if (s.receivable?.status === 'RECEIVED') return { label: 'Cobrado', tono: 'ok' };
  if (s.receivable?.status === 'PARTIAL') return { label: 'Parcial', tono: 'info' };
  if (s.status === 'COMPLETED') return { label: 'Completado', tono: 'ok' };
  return { label: 'Pendiente', tono: 'espera' };
}

function ShipmentsListContenido() {
  const navigate = useNavigate();
  const { canView, canWrite } = usePerm();
  const conDinero = canView('CACAO_PAGOS');
  const puedeCrear = canWrite('CACAO_PAGOS');
  const [params, setParams] = useSearchParams();
  // «Nuevo embarque» es una ventana encima de la lista; ?nueva=1 la abre (desde la guía o la ruta vieja /new).
  const [creando, setCreando] = useState(params.get('nueva') === '1');
  useEffect(() => {
    if (params.get('nueva') === '1') { setCreando(true); params.delete('nueva'); setParams(params, { replace: true }); }
  }, [params, setParams]);
  const [shipments, setShipments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  // Embarque recién creado: se avisa sobre la tabla con un enlace a su ficha.
  const exito = useAvisoExito();
  // Los precios se ven en la misma unidad que en las compras ($/qq o $/kg).
  const { unidad } = useUnidadPrecio();
  const abrev = unidad === 'QQ' ? 'qq' : 'kg';
  const precioTxt = (porKg: number) => `${formatMoney(desdeKg(porKg, unidad))}/${abrev}`;

  const load = () => getShipments().then(setShipments).catch((err) => console.error(err)).finally(() => setLoading(false));
  useEffect(() => { void load(); }, []);

  const { tabla, selectorColumnas, buscador, botonExportar, limpiarBusqueda, hayBusqueda } = useTablaCacao<any>({
    clave: 'embarques',
    filas: shipments,
    idFila: (s) => s.id,
    estiloFila: (s) => (s.status === 'CANCELLED' ? { opacity: 0.55 } : undefined),
    ordenInicial: 'id',
    direccionInicial: 'desc',
    principal: {
      key: 'id', filtro: { tipo: 'texto', getValue: (s) => codigoEmbarque(s.id) }, excel: { valor: (s) => codigoEmbarque(s.id) }, ancho: 110,
      label: 'Código',
      orden: (s) => s.id,
      celda: (s) => <Codigo>{codigoEmbarque(s.id)}</Codigo>,
    },
    columnas: [
      { key: 'fecha', filtro: { tipo: 'fecha', soloDia: true, getValue: (s) => s.date }, excel: { tipo: 'fecha' }, ancho: 124, unaLinea: true, label: 'Fecha', orden: (s) => new Date(s.date).getTime(), celda: (s) => formatDateEc(s.date) },
      { key: 'cliente', filtro: { tipo: 'valores', vacio: 'Sin cliente', getValues: (s) => (s.client?.name ? { valor: String(s.client.id ?? s.client.name), etiqueta: s.client.name } : null) }, ancho: 170, label: 'Cliente', orden: (s) => s.client?.name, celda: (s) => s.client?.name || '—' },
      // `totalWeight` está en la unidad del embarque (sacos, quintales…); los kilos van en `totalWeightKg`.
      { key: 'peso', filtro: { tipo: 'numero', formato: (n) => `${formatNum(n)} kg`, getValue: (s) => s.totalWeightKg ?? s.totalWeight }, excel: { titulo: 'Peso total (kg)' }, ancho: 110, derecha: true, ocultaPorDefecto: true, label: 'Peso (kg)', orden: (s) => s.totalWeightKg ?? s.totalWeight, celda: (s) => `${formatNum(s.totalWeightKg ?? s.totalWeight)} kg` },
      // Venta, costo y ganancia en dólares (ronda 7): los mismos que calcula el servidor (common/ganancia.util).
      { key: 'venta', dinero: true, filtro: { tipo: 'numero', formato: (n) => formatMoney(n), getValue: (s) => s.totalSale }, excel: { tipo: 'moneda', titulo: 'Venta total ($)' }, ancho: 120, derecha: true, label: 'Venta', orden: (s) => s.totalSale, celda: (s) => formatMoney(s.totalSale ?? 0) },
      { key: 'costo', dinero: true, filtro: { tipo: 'numero', formato: (n) => formatMoney(n), getValue: (s) => s.totalCost }, excel: { tipo: 'moneda', titulo: 'Costo total ($)' }, ancho: 120, derecha: true, ayuda: 'Lo que costó el cacao vendido, con el costo real de cada lote.', label: 'Costo', orden: (s) => s.totalCost, celda: (s) => formatMoney(s.totalCost) },
      { key: 'referencia', filtro: { tipo: 'texto', getValue: (s) => s.contractRef }, ancho: 150, ocultaPorDefecto: true, label: 'Referencia', orden: (s) => s.contractRef, celda: (s) => <Codigo>{s.contractRef}</Codigo> },
      { key: 'precio', dinero: true, filtro: { tipo: 'numero', formato: (n) => precioTxt(n), getValue: (s) => s.salePrice }, excel: { tipo: 'moneda', titulo: 'Precio de venta ($/kg)' }, ancho: 130, derecha: true, ocultaPorDefecto: true, label: 'Precio', orden: (s) => s.salePrice, celda: (s) => precioTxt(s.salePrice) },
      {
        key: 'margen', dinero: true, filtro: { tipo: 'numero', formato: (n) => `${n}%`, getValue: (s) => s.margin }, excel: { tipo: 'porcentaje', titulo: 'Ganancia sobre costo (%)' }, ancho: 160, derecha: true,
        label: 'Ganancia',
        ayuda: 'Venta − costo, en dólares. Debajo, la ganancia sobre el costo: (venta ÷ costo − 1). Ej.: 10% = por cada $100 de costo, se vendió en $110.',
        orden: (s) => s.margin,
        celda: (s) => <span className={s.margin < 0 ? 'cc-neg' : undefined}>{formatMoney((s.totalSale ?? 0) - (s.totalCost ?? 0))}<span className="cc-sub cc-sub--bloque">{formatNum(s.margin)}% sobre el costo</span></span>,
      },
      {
        key: 'estado', filtro: { tipo: 'valores', orden: ['Registrado', 'Pendiente', 'Parcial', 'Completado', 'Cobrado', 'Anulado'], getValues: (s) => getDisplayStatus(s, conDinero).label }, ancho: 130,
        label: 'Estado',
        orden: (s) => getDisplayStatus(s, conDinero).label,
        celda: (s) => {
          const st = getDisplayStatus(s, conDinero);
          return <Estado tono={st.tono}>{st.label}</Estado>;
        },
      },
    ],
    anchoAcciones: 116,
    acciones: (s) => (
      <button className="btn-sm-edit btn-sm-edit--texto" onClick={() => navigate(`/cacao/shipments/${s.id}`, { state: { from: '/cacao/shipments' } })}>Ver</button>
    ),
  });

  return (
    <div className="page-container">
      <PageHeader
        eyebrow="Cacao"
        title="Embarques"
        description={conDinero ? 'Ventas y exportaciones. Cada embarque descuenta el inventario y genera su cuenta por cobrar.' : 'Ventas y exportaciones: qué cacao salió, de qué lotes y para qué cliente.'}
        actions={
          <>
            {puedeCrear && <button className="auth-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setCreando(true)}><Plus size={16} aria-hidden /> Nuevo embarque</button>}
          </>
        }
      />

      <div className="filter-bar filter-bar--cacao">
        <div className="filter-bar-fields">{buscador}<SelectorUnidadPrecio id="emb-ver-precios" /></div>
        <div className="filter-bar-actions">
          {selectorColumnas}
          {botonExportar}
          <ClearFiltersButton onClear={limpiarBusqueda} disabled={!hayBusqueda} />
        </div>
      </div>

      {exito.aviso}

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando embarques…</div>
        ) : shipments.length === 0 ? (
          <div className="empty-state">Todavía no hay embarques. Cuando vendas cacao a un cliente, regístralo con «Nuevo embarque»: descuenta del inventario y crea la cuenta por cobrar.</div>
        ) : (
          tabla
        )}
      </div>

      {creando && puedeCrear && (
        <ShipmentFormModal
          onClose={() => setCreando(false)}
          onCreated={(id) => {
            setCreando(false);
            exito.mostrar(<>Embarque <Codigo>{codigoEmbarque(id)}</Codigo> creado: el inventario ya está descontado.</>, <Link className="enlace-tabla" to={`/cacao/shipments/${id}`} state={{ from: '/cacao/shipments' }}>Ver detalle</Link>);
            void load();
          }}
        />
      )}
    </div>
  );
}

// Solo con el permiso de Pagos y cobros (ver SoloConPagos).
export default function ShipmentsList() {
  return <SoloConPagos><ShipmentsListContenido /></SoloConPagos>;
}
