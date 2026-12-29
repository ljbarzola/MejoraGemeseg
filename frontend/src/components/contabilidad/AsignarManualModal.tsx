import { useEffect, useMemo, useState } from 'react';
import FormModal from '../common/FormModal';
import ColumnFilter, { FilaSinResultados } from '../common/ColumnFilter';
import { dinero } from '../ventas/dashboard/DashboardBits';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import {
  conciliarMovimiento, getCandidatosPareja,
  type CandidatoPareja, type MovimientoExtracto,
} from '../../services/contabilidad.service';
import { mensajeDe, textoDia } from '../../utils/facturacion';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Asignar a mano: lista los cobros (si el movimiento es un crédito) o los pagos (si es un débito) que todavía no están
 * conciliados. Se marcan uno o varios y deben sumar exactamente el monto del movimiento. Los de mismo monto salen primero.
 */
export default function AsignarManualModal({ mov, onClose, onHecho }: { mov: MovimientoExtracto; onClose: () => void; onHecho: () => void }) {
  const [lista, setLista] = useState<CandidatoPareja[] | null>(null);
  const [busqueda, setBusqueda] = useState('');
  const [elegidos, setElegidos] = useState<Set<string>>(new Set());
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const objetivo = Math.abs(mov.monto);
  const entrada = mov.monto > 0;

  useEffect(() => {
    const t = setTimeout(() => {
      getCandidatosPareja(mov.id, busqueda.trim() || undefined)
        .then((d) => { setLista(d); })
        .catch((e) => { setLista([]); setError(mensajeDe(e, 'No se pudo cargar la lista. Inténtalo de nuevo.')); });
    }, busqueda ? 250 : 0);
    return () => clearTimeout(t);
  }, [mov.id, busqueda]);

  const cf = useColumnFilters<CandidatoPareja>(lista ?? [], [
    { key: 'tipo', etiqueta: 'Tipo', tipo: 'valores', getValues: (c) => c.tipoEtiqueta },
    { key: 'detalle', etiqueta: 'Detalle', tipo: 'texto', getValue: (c) => `${c.etiqueta} ${c.referencia}` },
    { key: 'fecha', etiqueta: 'Fecha', tipo: 'fecha', soloDia: true, getValue: (c) => c.fecha.slice(0, 10) },
    { key: 'monto', etiqueta: 'Monto', tipo: 'numero', getValue: (c) => c.monto, formato: (n) => dinero(n) },
  ], { recordar: false });

  // Lo elegido puede haber quedado fuera de la lista tras una búsqueda: se recuerda por clave con su monto.
  const [montos, setMontos] = useState<Record<string, { monto: number; tipo: CandidatoPareja['tipo']; ids: number[] }>>({});
  const alternar = (c: CandidatoPareja) => {
    setElegidos((s) => { const n = new Set(s); if (n.has(c.clave)) n.delete(c.clave); else n.add(c.clave); return n; });
    setMontos((m) => ({ ...m, [c.clave]: { monto: c.monto, tipo: c.tipo, ids: c.ids } }));
  };
  const suma = useMemo(() => r2([...elegidos].reduce((s, k) => s + (montos[k]?.monto ?? 0), 0)), [elegidos, montos]);
  const cuadra = elegidos.size > 0 && Math.abs(suma - objetivo) <= 0.005;

  async function guardar() {
    setError('');
    if (!cuadra) { setError(`Lo elegido suma ${dinero(suma)} y el movimiento es de ${dinero(objetivo)}. Deben ser iguales.`); return; }
    setGuardando(true);
    try {
      await conciliarMovimiento(mov.id, [...elegidos].map((k) => ({ tipo: montos[k].tipo, ids: montos[k].ids })));
      onHecho();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo conciliar. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <FormModal avisarAlDescartar
      title="Asignar a mano"
      descripcion={`${textoDia(mov.fecha)} · ${mov.descripcion || 'Sin descripción'} · ${entrada ? 'Crédito' : 'Débito'} de ${dinero(objetivo)}. Elige ${entrada ? 'el cobro o los cobros' : 'el pago o los pagos'} que corresponden.`}
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Conciliar"
      saving={guardando}
      error={error}
      tamano="md"
      faltan={!cuadra ? [{ id: 'am-buscar', etiqueta: elegidos.size ? (suma > objetivo ? `Sobran ${dinero(r2(suma - objetivo))}` : `Faltan ${dinero(r2(objetivo - suma))}`) : 'Elegir al menos uno', tipo: elegidos.size ? 'revisar' : 'falta' }] : []}
    >
      <div className="form-group" style={{ margin: 0 }}>
        <label htmlFor="am-buscar">Buscar</label>
        <input id="am-buscar" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Cliente, proveedor, factura, referencia o monto" />
      </div>
      <div className="tasks-table-wrapper" style={{ maxHeight: 320, overflow: 'auto' }}>
        <table className="tasks-table tabla-compacta">
          <thead>
            <tr>
              <th style={{ width: 36 }}><span className="visually-hidden">Elegir</span></th>
              <th>Tipo <ColumnFilter cf={cf} col="tipo" orden={cf.ordenDe('tipo')} /></th>
              <th>Detalle <ColumnFilter cf={cf} col="detalle" orden={cf.ordenDe('detalle')} /></th>
              <th>Fecha <ColumnFilter cf={cf} col="fecha" orden={cf.ordenDe('fecha')} /></th>
              <th style={{ textAlign: 'right' }}>Monto <ColumnFilter cf={cf} col="monto" orden={cf.ordenDe('monto')} /></th>
            </tr>
          </thead>
          <tbody>
            {lista === null && <tr><td colSpan={5}><div className="loading-state">Cargando...</div></td></tr>}
            {lista !== null && cf.filas.length === 0 && (
              <FilaSinResultados columnas={5} mensaje={lista.length === 0 ? `No hay ${entrada ? 'cobros' : 'pagos'} sin conciliar.` : 'No hay resultados con esos filtros.'} onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />
            )}
            {cf.filas.map((c) => (
              <tr key={c.clave}>
                <td><input type="checkbox" checked={elegidos.has(c.clave)} onChange={() => alternar(c)} aria-label={`Elegir ${c.etiqueta}`} /></td>
                <td>{c.tipoEtiqueta}</td>
                <td>
                  <span className="truncate" title={c.etiqueta}>{c.etiqueta}</span>
                  {c.referencia && <div style={{ fontSize: 11.5, color: '#718096' }}>Ref. {c.referencia}</div>}
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>{textoDia(c.fecha)}</td>
                <td style={{ textAlign: 'right', fontFamily: 'monospace', fontWeight: 700, color: c.exacto ? '#2f855a' : undefined }}>{dinero(c.monto)}{c.exacto ? ' ✓' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={{ margin: 0, fontSize: 13, color: cuadra ? '#2f855a' : '#4a5568', fontWeight: cuadra ? 700 : 400 }}>
        Elegido: {dinero(suma)} de {dinero(objetivo)}{cuadra ? ' · listo para conciliar' : ''}. El ✓ marca los que tienen exactamente el monto del movimiento.
      </p>
    </FormModal>
  );
}
