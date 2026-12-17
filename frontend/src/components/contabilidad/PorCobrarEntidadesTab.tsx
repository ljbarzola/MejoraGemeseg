import { useEffect, useMemo, useRef, useState } from 'react';
import { Landmark } from 'lucide-react';
import { KpiFila, dinero } from '../ventas/dashboard/DashboardBits';
import TablaFiltrable, { type ColumnaTabla } from '../contratacion-publica/TablaFiltrable';
import { COLOR_ESTADO, ETIQUETA_ESTADO, diasTxt } from '../contratacion-publica/cobros/cobrosComun';
import { getPorCobrarEntidades, type ItemCobro, type PasoDinero, type PorCobrarEntidades } from '../../services/contratacion-publica.service';

type Entidad = PorCobrarEntidades['entidades'][number];
const PASOS: PasoDinero[] = ['SIN_FACTURA', 'SIN_CUR', 'SIN_PAGO'];

/**
 * «Entidades públicas» (Facturas): lo que falta cobrar a cada entidad pública, mes a mes de sus órdenes. Contabilidad emite la
 * factura de cada mes y registra el cobro; el CUR lo registra Contratación Pública (aquí solo se ve). Un mes detenido se avisa por la
 * campana al área que lo tiene que mover.
 */
export default function PorCobrarEntidadesTab({ version }: { version: number }) {
  const [datos, setDatos] = useState<PorCobrarEntidades | null>(null);
  const [error, setError] = useState('');
  const [abierta, setAbierta] = useState<number | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivo = true;
    getPorCobrarEntidades()
      .then((d) => { if (vivo) { setDatos(d); setError(''); } })
      .catch((e) => { if (vivo) setError(e?.response?.data?.message || 'No se pudo cargar lo que falta cobrar a las entidades. Inténtalo de nuevo.'); });
    return () => { vivo = false; };
  }, [version]);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);

  const columnas: ColumnaTabla<Entidad>[] = useMemo(() => [
    { key: 'entidad', etiqueta: 'Entidad', filtro: { tipo: 'texto', getValue: (e) => e.entidad }, celda: (e) => (
      <button type="button" className="enlace-tabla" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', font: 'inherit', textAlign: 'left', fontWeight: 600 }}
        onClick={() => setAbierta(abierta === e.entidadId ? null : e.entidadId)} title="Ver sus meses">{e.entidad}</button>
    ), ancho: 220 },
    { key: 'ordenes', etiqueta: 'Órdenes', filtro: { tipo: 'numero', getValue: (e) => e.ordenes }, celda: (e) => e.ordenes, derecha: true },
    { key: 'sinFactura', etiqueta: 'Por facturar', filtro: { tipo: 'numero', getValue: (e) => e.sinFactura.valor, formato: dinero }, derecha: true,
      celda: (e) => (e.sinFactura.meses ? <span title="Meses terminados sin factura emitida">{dinero(e.sinFactura.valor)}<small style={{ display: 'block', color: '#718096' }}>{e.sinFactura.meses} {e.sinFactura.meses === 1 ? 'mes' : 'meses'}</small></span> : '—') },
    { key: 'sinCur', etiqueta: 'Esperando CUR', filtro: { tipo: 'numero', getValue: (e) => e.sinCur.valor, formato: dinero }, derecha: true,
      celda: (e) => (e.sinCur.meses ? <span title="Facturas emitidas que esperan el CUR (Contratación Pública)">{dinero(e.sinCur.valor)}<small style={{ display: 'block', color: '#718096' }}>{e.sinCur.meses} {e.sinCur.meses === 1 ? 'factura' : 'facturas'}</small></span> : '—') },
    { key: 'sinPago', etiqueta: 'Por cobrar', filtro: { tipo: 'numero', getValue: (e) => e.sinPago.valor, formato: dinero }, derecha: true,
      celda: (e) => (e.sinPago.meses ? <span title="Con CUR emitido y saldo en la factura">{dinero(e.sinPago.valor)}<small style={{ display: 'block', color: '#718096' }}>{e.sinPago.meses} {e.sinPago.meses === 1 ? 'factura' : 'facturas'}</small></span> : '—') },
    { key: 'detenidos', etiqueta: 'Detenidos', filtro: { tipo: 'numero', getValue: (e) => e.detenidos }, derecha: true,
      celda: (e) => (e.detenidos ? <strong style={{ color: '#c53030' }}>{e.detenidos}</strong> : '—') },
    { key: 'total', etiqueta: 'Total pendiente', filtro: { tipo: 'numero', getValue: (e) => e.total, formato: dinero }, derecha: true, celda: (e) => <strong>{dinero(e.total)}</strong> },
  ], [abierta]);

  const columnasMeses: ColumnaTabla<ItemCobro>[] = useMemo(() => [
    { key: 'numero', etiqueta: 'Orden', filtro: { tipo: 'texto', getValue: (i) => i.numero }, celda: (i) => <span style={{ whiteSpace: 'nowrap' }}>{i.numero}</span> },
    { key: 'mes', etiqueta: 'Mes', filtro: { tipo: 'valores', getValues: (i) => ({ valor: i.mes, etiqueta: i.etiquetaMes }) }, celda: (i) => i.etiquetaMes },
    { key: 'paso', etiqueta: 'Paso', filtro: { tipo: 'valores', getValues: (i) => ({ valor: i.paso, etiqueta: i.etiquetaPaso }), orden: PASOS },
      celda: (i) => <span className="status-badge" style={{ background: COLOR_ESTADO[i.paso].fondo, color: COLOR_ESTADO[i.paso].color, textTransform: 'none', letterSpacing: 0 }}>{ETIQUETA_ESTADO[i.paso]}</span> },
    { key: 'factura', etiqueta: 'Factura', filtro: { tipo: 'texto', getValue: (i) => i.facturas.join(' ') }, celda: (i) => i.facturas[0] ?? '—' },
    { key: 'dias', etiqueta: 'Días', filtro: { tipo: 'numero', getValue: (i) => i.dias }, derecha: true, celda: (i) => <span style={{ color: i.detenido ? '#c53030' : undefined, fontWeight: i.detenido ? 700 : undefined }} title={`Plazo: ${i.plazo} días`}>{diasTxt(i.dias)}</span> },
    { key: 'valor', etiqueta: 'Valor', filtro: { tipo: 'numero', getValue: (i) => i.valor, formato: dinero }, derecha: true, celda: (i) => <strong>{dinero(i.valor)}</strong> },
  ], []);

  if (error && !datos) return <div className="form-error" ref={errorRef} style={{ marginTop: 16 }}>{error}</div>;
  if (!datos) return <div className="empty-state" style={{ marginTop: 16 }}>Cargando…</div>;

  const detalle = datos.entidades.find((e) => e.entidadId === abierta) ?? null;
  return (
    <div style={{ marginTop: 16 }}>
      <KpiFila>
        {PASOS.map((p) => {
          const t = datos.totales[p];
          return (
            <div key={p} className={`dash-kpi${t.detenidos > 0 ? ' dash-kpi--rojo' : ''}`}>
              <span className="dash-kpi-t">{p === 'SIN_FACTURA' ? 'Por facturar' : p === 'SIN_CUR' ? 'Esperando CUR' : 'Por cobrar'}</span>
              <span className="dash-kpi-v">{dinero(t.valor)}</span>
              <span className="dash-kpi-d">{t.meses} {t.meses === 1 ? 'mes' : 'meses'}{t.detenidos ? ` · ${t.detenidos} detenidos` : ''}</span>
            </div>
          );
        })}
      </KpiFila>
      <ul className="cp3-explica" aria-label="De dónde sale cada cifra" style={{ margin: '12px 0', padding: '10px 14px 10px 30px', background: '#f7fafc', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: 13, lineHeight: 1.5, color: '#2d3748' }}>
        <li><Landmark size={13} style={{ verticalAlign: '-2px' }} /> <strong>Por facturar:</strong> meses ya terminados de una orden pública sin factura emitida y ligada a ella (en «Nueva factura» elige la orden y el mes). Valor = valor mensual de la orden.</li>
        <li><strong>Esperando CUR:</strong> facturas emitidas a las que Contratación Pública aún no les registra el CUR; no se puede cobrar sin él.</li>
        <li><strong>Por cobrar:</strong> con CUR emitido y saldo en la factura; el cobro lo registras tú en «Cobros». Un mes se marca «detenido» al pasar su plazo ({datos.config.diasSinFactura} / {datos.config.diasSinCur} / {datos.config.diasSinPago} días; se cambian en Contratación Pública → Configuración).</li>
      </ul>
      <TablaFiltrable filas={datos.entidades} columnas={columnas} clave={(e) => e.entidadId} vacio="Ninguna entidad pública tiene meses pendientes." titulo="Por cobrar a entidades públicas" />
      {detalle && (
        <div className="admin-section" style={{ marginTop: 16 }}>
          <h4 style={{ margin: '0 0 8px' }}>{detalle.entidad}</h4>
          <TablaFiltrable filas={detalle.items} columnas={columnasMeses} clave={(i) => `${i.contratoId}|${i.mes}`} vacio="Sin meses pendientes." titulo={`Meses de ${detalle.entidad}`} />
        </div>
      )}
    </div>
  );
}
