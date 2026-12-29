import { useEffect, useMemo, useRef, useState } from 'react';
import './porCobrarEntidades.css';
import { KpiFila, dinero } from '../ventas/dashboard/DashboardBits';
import ExportTableButton from '../common/ExportTableButton';
import TablaFiltrable, { type ColumnaTabla } from '../contratacion-publica/TablaFiltrable';
import { COLOR_ESTADO, ETIQUETA_ESTADO, diasTxt } from '../contratacion-publica/cobros/cobrosComun';
import { getPorCobrarEntidades, type ItemCobro, type PasoDinero, type PorCobrarEntidades } from '../../services/contratacion-publica.service';

type Entidad = PorCobrarEntidades['entidades'][number];
const PASOS: PasoDinero[] = ['SIN_FACTURA', 'SIN_CUR', 'SIN_PAGO'];

const COLUMNAS_EXPORTAR = [
  { key: 'entidad', label: 'Entidad' }, { key: 'ordenes', label: 'Órdenes' }, { key: 'sinFactura', label: 'Por facturar' },
  { key: 'sinCur', label: 'Esperando CUR' }, { key: 'sinPago', label: 'Por cobrar' }, { key: 'detenidos', label: 'Detenidos' }, { key: 'total', label: 'Total pendiente' },
];
const valorExportar = (e: Entidad, key: string): string | number => {
  switch (key) {
    case 'entidad': return e.entidad;
    case 'ordenes': return e.ordenes;
    case 'sinFactura': return e.sinFactura.valor;
    case 'sinCur': return e.sinCur.valor;
    case 'sinPago': return e.sinPago.valor;
    case 'detenidos': return e.detenidos;
    default: return e.total;
  }
};

/**
 * «Entidades públicas» (Facturas): lo que falta cobrar a cada entidad pública, mes a mes de sus órdenes. Contabilidad emite la
 * factura de cada mes y registra el cobro; el CUR lo registra Contratación Pública (aquí solo se ve). Un mes detenido se avisa por la
 * campana al área que lo tiene que mover.
 */
export default function PorCobrarEntidadesTab({ version, puedeEscribir, onFacturar }: {
  version: number;
  puedeEscribir: boolean;
  /** Abre «Nueva factura» con la orden y el mes de la fila. */
  onFacturar: (mes: ItemCobro) => void;
}) {
  const [datos, setDatos] = useState<PorCobrarEntidades | null>(null);
  const [error, setError] = useState('');
  const [abierta, setAbierta] = useState<number | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const detalleRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (abierta !== null) detalleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [abierta]);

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
      <a href="#" className="enlace-tabla" title="Ver sus meses"
        onClick={(ev) => { ev.preventDefault(); setAbierta(abierta === e.entidadId ? null : e.entidadId); }}>{e.entidad}</a>
    ), ancho: 330 },
    { key: 'ordenes', etiqueta: 'Órdenes', filtro: { tipo: 'numero', getValue: (e) => e.ordenes }, celda: (e) => e.ordenes, derecha: true },
    { key: 'sinFactura', etiqueta: 'Por facturar', filtro: { tipo: 'numero', getValue: (e) => e.sinFactura.valor, formato: dinero }, derecha: true,
      celda: (e) => (e.sinFactura.meses ? <span title="Meses terminados sin factura emitida">{dinero(e.sinFactura.valor)} <small className="pce-cuenta">{e.sinFactura.meses} {e.sinFactura.meses === 1 ? 'mes' : 'meses'}</small></span> : '—') },
    { key: 'sinCur', etiqueta: 'Esperando CUR', filtro: { tipo: 'numero', getValue: (e) => e.sinCur.valor, formato: dinero }, derecha: true,
      celda: (e) => (e.sinCur.meses ? <span title="Facturas emitidas que esperan el CUR (Contratación Pública)">{dinero(e.sinCur.valor)} <small className="pce-cuenta">{e.sinCur.meses} {e.sinCur.meses === 1 ? 'factura' : 'facturas'}</small></span> : '—') },
    { key: 'sinPago', etiqueta: 'Por cobrar', filtro: { tipo: 'numero', getValue: (e) => e.sinPago.valor, formato: dinero }, derecha: true,
      celda: (e) => (e.sinPago.meses ? <span title="Con CUR emitido y saldo en la factura">{dinero(e.sinPago.valor)} <small className="pce-cuenta">{e.sinPago.meses} {e.sinPago.meses === 1 ? 'factura' : 'facturas'}</small></span> : '—') },
    { key: 'detenidos', etiqueta: 'Detenidos', filtro: { tipo: 'numero', getValue: (e) => e.detenidos }, derecha: true,
      celda: (e) => (e.detenidos ? <strong style={{ color: '#c53030' }}>{e.detenidos}</strong> : '—') },
    { key: 'total', etiqueta: 'Total pendiente', filtro: { tipo: 'numero', getValue: (e) => e.total, formato: dinero }, derecha: true, celda: (e) => <strong>{dinero(e.total)}</strong> },
  ], [abierta]);

  const columnasMeses: ColumnaTabla<ItemCobro>[] = useMemo(() => [
    { key: 'numero', etiqueta: 'Orden', ancho: 230, filtro: { tipo: 'texto', getValue: (i) => i.numero }, celda: (i) => <span style={{ whiteSpace: 'nowrap' }}>{i.numero}</span> },
    { key: 'mes', etiqueta: 'Mes', ancho: 160, filtro: { tipo: 'valores', getValues: (i) => ({ valor: i.mes, etiqueta: i.etiquetaMes }) }, celda: (i) => i.etiquetaMes },
    { key: 'paso', etiqueta: 'Paso', filtro: { tipo: 'valores', getValues: (i) => ({ valor: i.paso, etiqueta: i.etiquetaPaso }), orden: PASOS },
      celda: (i) => <span className="status-badge" style={{ background: COLOR_ESTADO[i.paso].fondo, color: COLOR_ESTADO[i.paso].color, textTransform: 'none', letterSpacing: 0 }}>{ETIQUETA_ESTADO[i.paso]}</span> },
    { key: 'factura', etiqueta: 'Factura', filtro: { tipo: 'texto', getValue: (i) => i.facturas.join(' ') }, celda: (i) => i.facturas[0] ?? '—' },
    { key: 'dias', etiqueta: 'Días', filtro: { tipo: 'numero', getValue: (i) => i.dias }, derecha: true, celda: (i) => <span style={{ color: i.detenido ? '#c53030' : undefined, fontWeight: i.detenido ? 700 : undefined }} title={`Plazo: ${i.plazo} días`}>{diasTxt(i.dias)}</span> },
    { key: 'valor', etiqueta: 'Valor', filtro: { tipo: 'numero', getValue: (i) => i.valor, formato: dinero }, derecha: true, celda: (i) => <strong>{dinero(i.valor)}</strong> },
    ...(puedeEscribir ? [{ key: 'accion', etiqueta: 'Acción', ancho: 170, filtro: { tipo: 'valores' as const, getValues: (i: ItemCobro) => ({ valor: i.paso === 'SIN_FACTURA' ? 'si' : 'no', etiqueta: i.paso === 'SIN_FACTURA' ? 'Por facturar' : 'Sin acción' }) },
      celda: (i: ItemCobro) => (i.paso === 'SIN_FACTURA' ? <button type="button" className="btn-secondary pce-facturar" onClick={() => onFacturar(i)}>Facturar este mes</button> : '—') }] : []),
  ], [puedeEscribir, onFacturar]);

  if (error && !datos) return <div className="form-error" ref={errorRef} style={{ marginTop: 16 }}>{error}</div>;
  if (!datos) return <div className="empty-state" style={{ marginTop: 16 }}>Cargando…</div>;

  const detalle = datos.entidades.find((e) => e.entidadId === abierta) ?? null;
  return (
    <div className="pce" style={{ marginTop: 16 }}>
      <KpiFila>
        {PASOS.map((p) => {
          const t = datos.totales[p];
          return (
            <div key={p} className={`dash-kpi dash-kpi--monto${t.detenidos > 0 ? ' dash-kpi--rojo' : ''}`}>
              <span className="dash-kpi-t">{p === 'SIN_FACTURA' ? 'Por facturar' : p === 'SIN_CUR' ? 'Esperando CUR' : 'Por cobrar'}</span>
              <span className="dash-kpi-v">{dinero(t.valor)}</span>
              <span className="dash-kpi-d">{t.meses} {t.meses === 1 ? 'mes' : 'meses'}{t.detenidos ? ` · ${t.detenidos} detenidos` : ''}</span>
            </div>
          );
        })}
      </KpiFila>
      <div className="auth-info-banner pce-aviso" aria-label="De dónde sale cada cifra">
        <span><strong>Por facturar:</strong> mes terminado sin factura (valor sin IVA).</span>
        <span><strong>Esperando CUR:</strong> factura emitida; el CUR lo registra Contratación Pública.</span>
        <span><strong>Por cobrar:</strong> con CUR y saldo; el cobro se registra en «Cobros».</span>
        <span className="pce-aviso-nota">«Detenido» = pasó su plazo ({datos.config.diasSinFactura} / {datos.config.diasSinCur} / {datos.config.diasSinPago} días, se cambian en Contratación Pública → Configuración).</span>
      </div>
      <TablaFiltrable filas={datos.entidades} columnas={columnas} clave={(e) => e.entidadId} vacio="Ninguna entidad pública tiene meses pendientes." titulo="Por cobrar a entidades públicas" altoMax="300px" margenFlotante
        acciones={<ExportTableButton titulo="Por cobrar a entidades públicas" columns={COLUMNAS_EXPORTAR} defaultKeys={COLUMNAS_EXPORTAR.map((c) => c.key)} rows={datos.entidades} getValue={valorExportar} />} />
      {detalle && (
        <div className="admin-section pce-detalle" ref={detalleRef} style={{ marginTop: 16 }}>
          <h4 style={{ margin: '0 0 8px' }}>{detalle.entidad}</h4>
          <TablaFiltrable filas={detalle.items} columnas={columnasMeses} clave={(i) => `${i.contratoId}|${i.mes}`} vacio="Sin meses pendientes." titulo={`Meses de ${detalle.entidad}`} claveAncho="Meses de entidad" recordar={false} altoMax="260px" margenFlotante />
        </div>
      )}
    </div>
  );
}
