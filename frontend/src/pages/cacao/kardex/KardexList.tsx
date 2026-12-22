import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { getKardex, getLots } from '../../../services/cacao.service';
import { formatDateEc, formatMoney, unitarioKardex, valorKardex, formatKg, formatNum } from '../utils';
import PageHeader from '../../../components/common/PageHeader';
import { Tarjeta, Ficha, Par, Estado, Codigo } from '../ui';
import { useTablaCacao } from '../useTablaCacao';
import '../cacao-ux-flujos.css';


interface KardexEntry {
  id: number;
  type: 'ENTRY' | 'EXIT';
  quantity: number;
  unitCost: number;
  totalCost: number;
  balanceQty: number;
  balanceCost: number;
  date: string;
  reference: string;
  referenceUnit?: string;
}

interface Lot {
  id: number;
  code: string;
  quality?: { name: string } | null;
  netWeight: number;
  status: string;
  averageCost: number;
}

export default function KardexList() {
  const navigate = useNavigate();
  const location = useLocation();
  const [lots, setLots] = useState<Lot[]>([]);
  const [selectedLotId, setSelectedLotId] = useState<number | null>(null);
  const [entries, setEntries] = useState<KardexEntry[]>([]);
  const [loadingLots, setLoadingLots] = useState(true);
  const [loadingKardex, setLoadingKardex] = useState(false);
  const [lotSearch, setLotSearch] = useState('');

  useEffect(() => {
    getLots().then(setLots).finally(() => setLoadingLots(false));
  }, []);

  useEffect(() => {
    if (selectedLotId == null) {
      setEntries([]);
      return;
    }
    setLoadingKardex(true);
    getKardex({ lotId: selectedLotId })
      .then(setEntries)
      .finally(() => setLoadingKardex(false));
  }, [selectedLotId]);

  const selectedLot = lots.find((l) => l.id === selectedLotId);
  const entriesSorted = [...entries].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  );
  const entradaRows = entriesSorted.filter((e) => e.type === 'ENTRY');
  const salidaRows = entriesSorted.filter((e) => e.type === 'EXIT');
  const lastEntry = entriesSorted.length > 0 ? entriesSorted[entriesSorted.length - 1] : null;

  const filteredLots = lots.filter((l) => {
    if (!lotSearch.trim()) return true;
    const q = lotSearch.toLowerCase();
    return (
      l.code.toLowerCase().includes(q) ||
      (l.quality?.name || '').toLowerCase().includes(q)
    );
  });

  const totalEntradas = entradaRows.reduce((s, e) => s + e.quantity, 0);
  const totalSalidas = salidaRows.reduce((s, e) => s + e.quantity, 0);

  return (
    <div className="page-container">
      <PageHeader eyebrow="Cacao" title="Kárdex de inventario" onVolver={() => navigate(location.state?.from || '/cacao')} description="El kárdex es la libreta de un lote: cada entrada y salida de cacao, con su saldo. Elige un lote para verla." />

      <div className="cc-kx">
        <div className="cc-kx-lista">
          <div className="cc-kx-buscar">
            <input placeholder="Buscar por código o calidad" aria-label="Buscar lote" value={lotSearch} onChange={(e) => setLotSearch(e.target.value)} />
          </div>
          <div className="cc-kx-items">
            {loadingLots ? (
              <div className="loading-state">Cargando lotes…</div>
            ) : filteredLots.length === 0 ? (
              <div className="empty-state">No hay lotes.</div>
            ) : (
              filteredLots.map((lot) => (
                <button key={lot.id} type="button" className={lot.id === selectedLotId ? 'cc-kx-item cc-kx-item--activo' : 'cc-kx-item'} onClick={() => setSelectedLotId(lot.id)}>
                  <div className="cc-kx-item-linea">
                    <Codigo>{lot.code}</Codigo>
                    <Estado tono={lot.status === 'OPEN' ? 'ok' : lot.status === 'VOIDED' ? 'alerta' : 'neutro'}>{lot.status === 'OPEN' ? 'Abierto' : lot.status === 'VOIDED' ? 'Anulado' : 'Cerrado'}</Estado>
                  </div>
                  <div className="cc-kx-item-sub">
                    <span>{lot.quality?.name || '—'}</span>
                    <span>{formatKg(lot.netWeight)}</span>
                    <span>{formatMoney(lot.averageCost)}/kg</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        <div>
          {selectedLot == null ? (
            <div className="cc-ficha-tarjeta"><div className="empty-state">Elige un lote de la lista para ver su kárdex.</div></div>
          ) : loadingKardex ? (
            <div className="cc-ficha-tarjeta"><div className="loading-state">Cargando kárdex…</div></div>
          ) : (
            <>
              <Tarjeta titulo="Lote">
                <Ficha>
                  <Par etiqueta="Código"><Codigo>{selectedLot.code}</Codigo></Par>
                  <Par etiqueta="Calidad">{selectedLot.quality?.name}</Par>
                  <Par etiqueta="Proveedor">{entriesSorted.length > 0 ? (selectedLot as any).reception?.supplier?.name : null}</Par>
                  <Par etiqueta="Saldo actual" total>{lastEntry ? formatKg(lastEntry.balanceQty) : formatKg(selectedLot.netWeight)}</Par>
                  <Par etiqueta="Valor del saldo">{lastEntry ? valorKardex(lastEntry.balanceCost, lastEntry.unitCost) : selectedLot.averageCost > 0 ? formatMoney(selectedLot.netWeight * selectedLot.averageCost) : 'Sin precio'}</Par>
                </Ficha>
              </Tarjeta>
              {entriesSorted.length === 0 ? (
                <div className="cc-ficha-tarjeta"><div className="empty-state">Este lote todavía no tiene movimientos.</div></div>
              ) : (
                <div className="cc-kx-dos" style={{ marginTop: 16 }}>
                  <TablaKardex clave="kardex-entradas" titulo="Entradas" rows={entradaRows} total={totalEntradas} vacio="Sin entradas registradas." />
                  <TablaKardex clave="kardex-salidas" titulo="Salidas" rows={salidaRows} total={totalSalidas} vacio="Sin salidas registradas." />
                </div>
              )}
              {entriesSorted.length > 0 && (
                <Tarjeta titulo="Saldo">
                  <Ficha columnas={3}>
                    <Par etiqueta="Cantidad">{lastEntry ? formatKg(lastEntry.balanceQty) : formatKg(0)}</Par>
                    <Par etiqueta="Vr. unitario">{unitarioKardex(lastEntry ? lastEntry.unitCost : 0)}</Par>
                    <Par etiqueta="Vr. total">{lastEntry ? valorKardex(lastEntry.balanceCost, lastEntry.unitCost) : '—'}</Par>
                  </Ficha>
                </Tarjeta>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Una de las dos tablas del kárdex de un lote (entradas o salidas), con su botón «Columnas» y su fila de total.
 * Es un componente aparte porque cada tabla guarda sus propias columnas (`cacao-kardex-entradas` / `cacao-kardex-salidas`).
 * Los valores se muestran como hasta hoy (`unitarioKardex` / `valorKardex`); el total no cambia con los filtros.
 */
function TablaKardex({ clave, titulo, rows, total, vacio }: { clave: string; titulo: string; rows: KardexEntry[]; total: number; vacio: string }) {
  const hayValor = rows.some((e) => e.unitCost > 0);
  const t = useTablaCacao<KardexEntry>({
    clave,
    filas: rows,
    idFila: (e) => e.id,
    principal: { key: 'fecha', ancho: 88, anchoExacto: true, label: 'Fecha', filtro: { tipo: 'fecha', getValue: (e) => e.date }, orden: (e) => new Date(e.date).getTime(), excel: { tipo: 'fecha' }, celda: (e) => formatDateEc(e.date) },
    columnas: [
      { key: 'concepto', ancho: 96, anchoExacto: true, label: 'Concepto', clase: 'cc-texto', filtro: { tipo: 'texto', getValue: (e) => e.reference }, orden: (e) => e.reference, celda: (e) => e.reference },
      { key: 'cantidad', ancho: 84, anchoExacto: true, derecha: true, label: 'Cantidad (kg)', filtro: { tipo: 'numero', getValue: (e) => e.quantity }, orden: (e) => e.quantity, excel: { titulo: 'Cantidad (kg)' }, celda: (e) => formatNum(e.quantity, 4) },
      { key: 'unitario', ancho: 76, anchoExacto: true, derecha: true, label: 'Vr. unitario', filtro: { tipo: 'numero', getValue: (e) => e.unitCost }, orden: (e) => e.unitCost, excel: { titulo: 'Vr. unitario ($)' }, celda: (e) => unitarioKardex(e.unitCost) },
      { key: 'valor', ancho: 84, anchoExacto: true, derecha: true, label: 'Vr. total', filtro: { tipo: 'numero', getValue: (e) => e.totalCost }, orden: (e) => e.totalCost, excel: { titulo: 'Vr. total ($)' }, celda: (e) => valorKardex(e.totalCost, e.unitCost) },
    ],
    pie: {
      etiqueta: 'Total',
      celdas: {
        cantidad: () => formatNum(total, 4),
        valor: (_v, todas) => (hayValor ? formatMoney(todas.reduce((s, e) => s + e.totalCost, 0)) : '—'),
      },
    },
  });
  return (
    <Tarjeta titulo={`${titulo}${rows.length > 0 ? ` (${rows.length})` : ''}`}>
      {rows.length === 0 ? (
        <div className="cc-kx-vacio">{vacio}</div>
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>{t.selectorColumnas}</div>
          <div className="cc-tabla-ficha">{t.tabla}</div>
        </>
      )}
    </Tarjeta>
  );
}
