import { useState, useEffect } from 'react';
import { useCacaoUnidades, ABREVIATURA_UNIDAD as UNIT_ABBR } from '../useCacaoUnidades';
import PageHeader from '../../../components/common/PageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { useNavigate } from 'react-router-dom';
import { getLots } from '../../../services/cacao.service';
import { useTablaCacao } from '../useTablaCacao';
import { useUnidadPrecio, desdeKg } from '../precioUnidad';
import { Codigo, Estado, type Tono } from '../ui';
import { formatNum, formatMoney, valorPagableLote, rotuloValorLote } from '../utils';

/** Los tres estados de un lote: con existencia, vendido por completo, o anulado (recepción registrada por error). */
const estadoLote = (status: string): { label: string; tono: Tono } =>
  status === 'OPEN' ? { label: 'Abierto', tono: 'ok' }
  : status === 'VOIDED' ? { label: 'Anulado', tono: 'alerta' }
  : { label: 'Cerrado', tono: 'neutro' };

export default function LotsList() {
  const { factor: factorUnidad } = useCacaoUnidades();
  const { unidad: unidadPrecio } = useUnidadPrecio();
  const sufPrecio = unidadPrecio === 'QQ' ? '/qq' : '/kg';
  const navigate = useNavigate();
  const [lots, setLots] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getLots()
      .then(setLots)
      .finally(() => setLoading(false));
  }, []);

  function getOrigWeight(kg: number, unit: string | null) {
    if (!unit || unit === 'KG') return null;
    // El peso del saco es el de la empresa; si aún no lo configuró no se inventa una conversión.
    const factor = factorUnidad(unit);
    if (!factor) return null;
    return { value: formatNum(kg / factor), abbr: UNIT_ABBR[unit] || unit };
  }

  const unidadDe = (l: any): string | null => l.receptions?.[0]?.unitOfMeasure || null;

  const { tabla, selectorColumnas, buscador, botonExportar, limpiarBusqueda, hayBusqueda } = useTablaCacao<any>({
    clave: 'lotes',
    filas: lots,
    idFila: (l) => l.id,
    estiloFila: (l) => (l.status === 'VOIDED' ? { opacity: 0.55 } : undefined),
    ordenInicial: 'codigo',
    direccionInicial: 'desc',
    principal: { key: 'codigo', filtro: { tipo: 'texto', getValue: (l) => l.code }, ancho: 155, label: 'Código', clase: 'tasks-table-title', orden: (l) => l.code, celda: (l) => <Codigo>{l.code}</Codigo> },
    columnas: [
      { key: 'calidad', filtro: { tipo: 'valores', vacio: 'Sin calidad', getValues: (l) => l.quality?.name }, ancho: 155, label: 'Calidad', orden: (l) => l.quality?.name, celda: (l) => l.quality?.name || '—' },
      {
        key: 'peso', filtro: { tipo: 'numero', formato: (n) => `${formatNum(n)} kg`, getValue: (l) => l.netWeight }, excel: { titulo: 'Peso neto (kg)' }, ancho: 175, derecha: true,
        label: 'Peso neto',
        orden: (l) => l.netWeight,
        celda: (l) => {
          const orig = getOrigWeight(l.netWeight, unidadDe(l));
          return (
            <span>
              {formatNum(l.netWeight)} kg
              {orig && <span className="cc-sub">({orig.value} {orig.abbr})</span>}
            </span>
          );
        },
      },
      {
        key: 'estado', filtro: { tipo: 'valores', orden: ['OPEN', 'CLOSED', 'VOIDED'], getValues: (l) => ({ valor: l.status, etiqueta: estadoLote(l.status).label }) }, excel: { valor: (l) => estadoLote(l.status).label }, ancho: 120,
        label: 'Estado',
        orden: (l) => l.status,
        celda: (l) => <Estado tono={estadoLote(l.status).tono}>{estadoLote(l.status).label}</Estado>,
      },
      { key: 'costo', dinero: true, filtro: { tipo: 'numero', formato: (n) => formatMoney(n), getValue: (l) => l.averageCost }, excel: { tipo: 'moneda', titulo: 'Costo promedio ($/kg)' }, ancho: 168, derecha: true, label: 'Costo prom.', orden: (l) => l.averageCost, celda: (l) => (l.averageCost > 0 ? <>{formatMoney(desdeKg(l.averageCost, unidadPrecio))}<span className="cc-sub"> {sufPrecio}</span></> : <span className="cc-vacio">Sin precio</span>) },
      {
        // Fuente única: lo liquidado según la liquidación, lo demás provisional (igual que el tablero y Reportes).
        key: 'valor', dinero: true, filtro: { tipo: 'numero', formato: (n) => formatMoney(n), getValue: (l) => valorPagableLote(l) }, excel: { tipo: 'moneda', titulo: 'Valor ($)', valor: (l) => valorPagableLote(l) }, ancho: 130, derecha: true,
        label: 'Valor',
        orden: (l) => valorPagableLote(l),
        celda: (l) => (
          <span title={rotuloValorLote(l.valorEstado)}>
            {formatMoney(valorPagableLote(l))}
            {l.valorEstado !== 'LIQUIDADO' && <span className="cc-sub"> {l.valorEstado === 'PARCIAL' ? 'parcial' : 'prov.'}</span>}
          </span>
        ),
      },
      { key: 'merma', ocultaPorDefecto: true, filtro: { tipo: 'numero', formato: (n) => `${n}%`, getValue: (l) => l.shrinkagePct }, excel: { tipo: 'porcentaje', titulo: 'Merma de secado (%)' }, ancho: 110, derecha: true, label: 'Merma', ayuda: 'Peso que pierde el cacao al secarse, comparado con lo recibido.', orden: (l) => l.shrinkagePct, celda: (l) => (l.shrinkagePct != null ? <span title={`Recibido ${formatNum(l.receivedKg)} kg, seco ${formatNum(l.dryWeight)} kg`}>{formatNum(l.shrinkagePct)}%</span> : '—') },
      { key: 'pesoSeco', filtro: { tipo: 'numero', formato: (n) => `${formatNum(n)} kg`, getValue: (l) => l.dryWeight }, excel: { titulo: 'Peso seco (kg)' }, ancho: 130, derecha: true, label: 'Peso seco', ocultaPorDefecto: true, orden: (l) => l.dryWeight, celda: (l) => (l.dryWeight != null ? `${formatNum(l.dryWeight)} kg` : '—') },
      {
        key: 'entrada', filtro: { tipo: 'valores', vacio: 'Sin dato', orden: ['KG', 'TON', 'SACO'], getValues: (l) => unidadDe(l) },
        label: 'Entrada', ancho: 100, ocultaPorDefecto: true,
        orden: (l) => unidadDe(l),
        celda: (l) => { const unit = unidadDe(l); return unit ? (UNIT_ABBR[unit] || unit) : '—'; },
      },
    ],
    acciones: (l) => <button className="btn-sm-edit btn-sm-edit--texto" onClick={() => navigate(`/cacao/lots/${l.id}`)}>Ver kárdex</button>,
  });

  return (
    <div className="page-container">
      <PageHeader eyebrow="Cacao" title="Lotes" description="El inventario de cacao: cada recepción forma un lote que viaja hasta su embarque. «Ver kárdex» abre la libreta del lote: sus entradas, salidas y saldo." />

      <div className="filter-bar filter-bar--cacao">
        <div className="filter-bar-fields">
          {buscador}
        </div>
        <div className="filter-bar-actions">
          {selectorColumnas}
          {botonExportar}
          <ClearFiltersButton onClear={limpiarBusqueda} disabled={!hayBusqueda} />
        </div>
      </div>

      <div className="admin-section">
        {loading ? (
          <div className="loading-state">Cargando lotes…</div>
        ) : lots.length === 0 ? (
          <div className="empty-state">Todavía no hay lotes. Se crean solos cuando registras una recepción.</div>
        ) : (
          tabla
        )}
      </div>
    </div>
  );
}
