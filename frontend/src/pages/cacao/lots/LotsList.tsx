import { useState, useEffect } from 'react';
import { ABREVIATURA_UNIDAD as UNIT_ABBR, KG_POR_QUINTAL } from '../useCacaoUnidades';
import PageHeader from '../../../components/common/PageHeader';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { useNavigate } from 'react-router-dom';
import { getLots } from '../../../services/cacao.service';
import { useTablaCacao } from '../useTablaCacao';
import { SelectorUnidadPrecio, useUnidadPrecio, desdeKg } from '../precioUnidad';
import { Codigo, Estado, type Tono } from '../ui';
import { formatNum, formatKg, formatMoney, valorPagableLote, rotuloValorLote, textoSinPrecio } from '../utils';
import { usePerm } from '../../../contexts/PermissionsContext';

/** Los tres estados de un lote: con existencia, vendido por completo, o anulado (recepción registrada por error). */
const estadoLote = (status: string): { label: string; tono: Tono } =>
  status === 'OPEN' ? { label: 'Abierto', tono: 'ok' }
  : status === 'VOIDED' ? { label: 'Anulado', tono: 'alerta' }
  : { label: 'Cerrado', tono: 'neutro' };

export default function LotsList() {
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

  // Criterio único: si se ven los precios en quintales, TODO lote muestra su saldo también en quintales (con cualquier unidad en que
  // se recibió); si se ven en kilos, ninguno repite la cifra. Antes salía solo en los lotes recibidos en una unidad distinta al kilo.
  const verQuintales = unidadPrecio === 'QQ';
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
        key: 'peso', filtro: { tipo: 'numero', formato: (n) => formatKg(n), getValue: (l) => l.netWeight }, excel: { titulo: 'Saldo en bodega (kg)' }, ancho: 175, derecha: true,
        label: 'Saldo en bodega', ayuda: 'Lo que queda hoy del lote en la bodega. No es el peso neto del ticket de la recepción: baja cuando se embarca.',
        orden: (l) => l.netWeight,
        celda: (l) => {
          return (
            <span>
              {formatKg(l.netWeight)}
              {verQuintales && <span className="cc-sub">({formatNum(l.netWeight / KG_POR_QUINTAL)} qq)</span>}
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
      // Costo real por kg (pagable: sin humedad, impurezas ni calidad medidas), el mismo con el que se calcula el Valor:
      // Valor = Peso neto × Costo real. El precio pactado con el proveedor va aparte (columna oculta «Precio pactado»).
      { key: 'costo', dinero: true, filtro: { tipo: 'numero', formato: (n) => formatMoney(n), getValue: (l) => (typeof l.costoKgReal === 'number' ? l.costoKgReal : l.averageCost) }, excel: { tipo: 'moneda', titulo: 'Costo real ($/kg)', valor: (l) => (typeof l.costoKgReal === 'number' ? l.costoKgReal : l.averageCost) }, ancho: 168, derecha: true, label: 'Costo real', ayuda: 'Lo que cuesta cada kg que queda, con la humedad, las impurezas y la calidad ya descontadas. Valor = peso × costo real.', orden: (l) => (typeof l.costoKgReal === 'number' ? l.costoKgReal : l.averageCost), celda: (l) => ((typeof l.costoKgReal === 'number' ? l.costoKgReal : l.averageCost) > 0 ? <>{formatMoney(desdeKg((typeof l.costoKgReal === 'number' ? l.costoKgReal : l.averageCost), unidadPrecio))}<span className="cc-sub"> {sufPrecio}</span>{l.averageCost > 0 && <span className="cc-sub cc-sub--bloque">pactado {formatMoney(desdeKg(l.averageCost, unidadPrecio))}</span>}</> : <span className="cc-vacio">Sin precio</span>) },
      { key: 'pactado', dinero: true, ocultaPorDefecto: true, filtro: { tipo: 'numero', formato: (n) => formatMoney(n), getValue: (l) => l.averageCost }, excel: { tipo: 'moneda', titulo: 'Precio pactado ($/kg)' }, ancho: 160, derecha: true, label: 'Precio pactado', ayuda: 'El precio acordado con el proveedor, sobre el peso neto de báscula. No es el costo: a ese peso todavía no se le descontó la humedad, las impurezas ni la calidad.', orden: (l) => l.averageCost, celda: (l) => (l.averageCost > 0 ? <>{formatMoney(desdeKg(l.averageCost, unidadPrecio))}<span className="cc-sub"> {sufPrecio}</span></> : <span className="cc-vacio">Sin precio</span>) },
      {
        // Fuente única: lo liquidado según la liquidación, lo demás provisional (igual que el tablero y Reportes).
        key: 'valor', dinero: true, filtro: { tipo: 'numero', formato: (n) => formatMoney(n), getValue: (l) => valorPagableLote(l) }, excel: { tipo: 'moneda', titulo: 'Valor ($)', valor: (l) => valorPagableLote(l) }, ancho: 130, derecha: true,
        label: 'Valor',
        orden: (l) => valorPagableLote(l),
        celda: (l) => (
          <span title={rotuloValorLote(l.valorEstado, l.valorEnAprobacion)}>
            {l.sinPrecio ? <span className="cc-vacio">Sin precio</span> : <>
              {formatMoney(valorPagableLote(l))}
              {l.valorEstado !== 'LIQUIDADO' && <span className="cc-sub cc-sub--bloque">{l.valorEstado === 'PARCIAL' ? 'en parte provisional' : 'provisional'}</span>}
              {l.valorEnAprobacion && <span className="cc-sub cc-sub--bloque">en aprobación</span>}
            </>}
          </span>
        ),
      },
      { key: 'merma', ocultaPorDefecto: true, filtro: { tipo: 'numero', formato: (n) => `${n}%`, getValue: (l) => l.shrinkagePct }, excel: { tipo: 'porcentaje', titulo: 'Merma de secado (%)' }, ancho: 110, derecha: true, label: 'Merma', ayuda: 'Peso que pierde el cacao al secarse, comparado con lo recibido.', orden: (l) => l.shrinkagePct, celda: (l) => (l.shrinkagePct != null ? <span title={`Recibido ${formatKg(l.receivedKg)}, seco ${formatKg(l.dryWeight)}`}>{formatNum(l.shrinkagePct)}%</span> : '—') },
      { key: 'pesoSeco', filtro: { tipo: 'numero', formato: (n) => formatKg(n), getValue: (l) => l.dryWeight }, excel: { titulo: 'Peso seco (kg)' }, ancho: 130, derecha: true, label: 'Peso seco', ocultaPorDefecto: true, orden: (l) => l.dryWeight, celda: (l) => (l.dryWeight != null ? formatKg(l.dryWeight) : '—') },
      {
        key: 'entrada', filtro: { tipo: 'valores', vacio: 'Sin dato', orden: ['KG', 'TON', 'SACO'], getValues: (l) => unidadDe(l) },
        label: 'Entrada', ancho: 100, ocultaPorDefecto: true,
        orden: (l) => unidadDe(l),
        celda: (l) => { const unit = unidadDe(l); return unit ? (UNIT_ABBR[unit] || unit) : '—'; },
      },
    ],
    acciones: (l) => <button className="btn-sm-edit btn-sm-edit--texto" onClick={() => navigate(`/cacao/lots/${l.id}`)}>Ver kárdex</button>,
  });

  // Valor del inventario (lotes abiertos), igual que el panel y Reportes: cada lote al centavo y la suma; los kg sin precio
  // no se cuentan y se dice (ronda 8).
  const verDinero = usePerm().canView('CACAO_PAGOS');
  const abiertos = lots.filter((l) => l.status === 'OPEN' && l.netWeight > 0);
  const valorInventario = Math.round(abiertos.reduce((s, l) => s + (l.sinPrecio ? 0 : Math.round(valorPagableLote(l) * 100) / 100), 0) * 100) / 100;
  const kgSinPrecioInv = abiertos.reduce((s, l) => s + (l.sinPrecio ? l.netWeight : 0), 0);

  return (
    <div className="page-container">
      <PageHeader eyebrow="Cacao" title="Lotes" description="El inventario de cacao: cada recepción forma un lote que viaja hasta su embarque. «Ver kárdex» abre la libreta del lote: sus entradas, salidas y saldo." />

      <div className="filter-bar filter-bar--cacao">
        <div className="filter-bar-fields">
          {buscador}
          <SelectorUnidadPrecio id="lot-ver-precios" />
        </div>
        <div className="filter-bar-actions">
          {selectorColumnas}
          {botonExportar}
          <ClearFiltersButton onClear={limpiarBusqueda} disabled={!hayBusqueda} />
        </div>
      </div>

      {verDinero && abiertos.length > 0 && (
        <p className="cc-ayuda cc-inventario-linea">
          Inventario valorado (lotes abiertos): <strong>{formatMoney(valorInventario)}</strong>
          {kgSinPrecioInv > 0.0001 && <> · {textoSinPrecio(kgSinPrecioInv)}</>}
        </p>
      )}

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
