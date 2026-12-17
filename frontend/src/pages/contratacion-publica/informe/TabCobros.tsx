import { useEffect, useMemo, useRef, useState } from 'react';
import { KpiFila, Tarjeta, dinero } from '../../../components/ventas/dashboard/DashboardBits';
import TablaFiltrable, { type ColumnaTabla } from '../../../components/contratacion-publica/TablaFiltrable';
import { AREA_DEL_PASO, COLOR_ESTADO, ETIQUETA_ESTADO, diasTxt } from '../../../components/contratacion-publica/cobros/cobrosComun';
import { getCobrosDetenidos, type CobrosPendientes, type ItemCobro, type PasoCobro } from '../../../services/contratacion-publica.service';
import { BotonIr, plural, type NavCP } from './informeComun';

// «CUR y cobros» del Dashboard (2026-12-17): en vez de «faltan N × $X», la lista de meses que esperan su siguiente paso (Sin factura,
// Sin CUR, Sin pago) con los días que llevan y quién los tiene que mover. Las cifras salen del seguimiento de cada orden (pestaña
// «Cobros» de la ficha) y valen para HOY, no para el mes elegido arriba.

const PASOS: PasoCobro[] = ['SIN_FACTURA', 'SIN_CUR', 'SIN_PAGO', 'CUR_POR_CONFIRMAR'];
const DE_DONDE: Record<PasoCobro, string> = {
  CUR_POR_CONFIRMAR: 'CUR que se sabe que existen pero les falta el número o la fecha (Contratación Pública los completa). No suman dinero.',
  SIN_FACTURA: 'Meses terminados sin factura emitida (la emite Contabilidad). Valor = valor mensual de la orden.',
  SIN_CUR: 'Facturas emitidas sin CUR (lo registra Contratación Pública). Valor = total de la factura.',
  SIN_PAGO: 'CUR emitidos cuya factura aún tiene saldo (el cobro lo registra Contabilidad). Valor = saldo.',
};

export function TabCur({ nav }: { nav: NavCP }) {
  const [datos, setDatos] = useState<CobrosPendientes | null>(null);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  const clave = `${nav.tipo}|${nav.region}`;

  useEffect(() => {
    let vivo = true;
    setDatos(null);
    setError('');
    getCobrosDetenidos({ tipo: nav.tipo || undefined, region: nav.region || undefined })
      .then((d) => { if (vivo) setDatos(d); })
      .catch((e) => { if (vivo) setError(e?.response?.data?.message || 'No se pudo cargar el seguimiento de cobros. Inténtalo de nuevo.'); });
    return () => { vivo = false; };
  }, [clave]);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const columnas: ColumnaTabla<ItemCobro>[] = useMemo(() => [
    { key: 'entidad', etiqueta: 'Entidad', filtro: { tipo: 'texto', getValue: (f) => f.entidad }, celda: (f) => <span className="truncate" title={f.entidad}>{f.entidad}</span>, ancho: 160 },
    { key: 'numero', etiqueta: 'Orden', filtro: { tipo: 'texto', getValue: (f) => f.numero },
      celda: (f) => (
        <button type="button" className="enlace-tabla" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', font: 'inherit', textAlign: 'left', whiteSpace: 'nowrap' }}
          title="Abrir los cobros de esta orden" onClick={() => nav.ruta(`/contratacion-publica/contratos/${f.contratoId}?tab=COBROS&paso=${f.paso}&mes=${f.mes}`)}>{f.numero}</button>
      ) },
    { key: 'mes', etiqueta: 'Mes', filtro: { tipo: 'valores', getValues: (f) => ({ valor: f.mes, etiqueta: f.etiquetaMes }) }, celda: (f) => f.etiquetaMes },
    { key: 'paso', etiqueta: 'Paso', filtro: { tipo: 'valores', getValues: (f) => ({ valor: f.paso, etiqueta: f.etiquetaPaso }), orden: PASOS },
      celda: (f) => <span className="status-badge" style={{ background: COLOR_ESTADO[f.paso].fondo, color: COLOR_ESTADO[f.paso].color, textTransform: 'none', letterSpacing: 0 }}>{ETIQUETA_ESTADO[f.paso]}</span> },
    { key: 'area', etiqueta: 'Le toca a', filtro: { tipo: 'valores', getValues: (f) => AREA_DEL_PASO[f.paso] }, celda: (f) => AREA_DEL_PASO[f.paso] },
    { key: 'dias', etiqueta: 'Días en el paso', filtro: { tipo: 'numero', getValue: (f) => f.dias }, derecha: true,
      celda: (f) => <span title={`Plazo: ${f.plazo} días`}>{diasTxt(f.dias)}</span> },
    { key: 'plazo', etiqueta: 'Plazo', filtro: { tipo: 'valores', getValues: (f) => (f.detenido ? 'Pasó el plazo' : 'En plazo'), orden: ['Pasó el plazo', 'En plazo'] },
      celda: (f) => (f.detenido ? <strong style={{ color: '#c53030' }}>Pasó el plazo</strong> : <span style={{ color: '#718096' }}>{f.dias == null ? 'Sin fecha de CUR' : 'En plazo'}</span>) },
    { key: 'valor', etiqueta: 'Valor', filtro: { tipo: 'numero', getValue: (f) => f.valor }, derecha: true, celda: (f) => (f.paso === 'CUR_POR_CONFIRMAR' ? '—' : <strong>{dinero(f.valor)}</strong>) },
  ], [nav]);

  if (error) return <div className="form-error" ref={errorRef}>{error}</div>;
  if (!datos) return <div className="empty-state">Cargando…</div>;

  const detenidos = datos.items.filter((i) => i.detenido);
  const totalDetenido = detenidos.reduce((s, i) => s + i.valor, 0);
  return (
    <div className="dash-pila">
      <KpiFila className="cp3-kpis">
        {PASOS.map((p) => {
          const t = datos.totales[p];
          return (
            <div key={p} className={`dash-kpi${t.detenidos > 0 ? ' dash-kpi--rojo' : ''}`} title={DE_DONDE[p]}>
              <span className="dash-kpi-t">{ETIQUETA_ESTADO[p]} · {AREA_DEL_PASO[p]}</span>
              <span className="dash-kpi-v">{t.detenidos}</span>
              <span className="dash-kpi-d">{t.detenidos ? `${plural(t.detenidos, 'mes detenido', 'meses detenidos')} · ${dinero(t.valorDetenido)}` : 'nada detenido'}{t.meses > t.detenidos ? ` (+${t.meses - t.detenidos} en plazo)` : ''}</span>
            </div>
          );
        })}
      </KpiFila>
      <Tarjeta titulo="Meses detenidos" hint={detenidos.length ? `${plural(detenidos.length, 'mes', 'meses')} pasaron su plazo · ${dinero(totalDetenido)}` : 'Ningún mes pasó su plazo.'}
        accion={<BotonIr onClick={() => nav.ruta('/contratacion-publica/configuracion')}>Cambiar plazos</BotonIr>}>
        <ul className="cp3-explica" aria-label="De dónde sale cada cifra">
          <li><strong>Cada mes de una orden pasa por tres pasos</strong> (y un cuarto aviso si su CUR está por confirmar): factura (la emite Contabilidad) → CUR (lo registra Contratación Pública) → pago (sale del cobro que Contabilidad registra sobre la factura).</li>
          {PASOS.map((p) => <li key={p}><strong>{ETIQUETA_ESTADO[p]}:</strong> {DE_DONDE[p]} {datos.explicacion.find((x) => x.paso === p)?.texto}</li>)}
          <li>Las cifras son de hoy ({datos.hoy.split('-').reverse().join('/')}) y cuentan desde {datos.config.contarDesde.slice(5, 7)}/{datos.config.contarDesde.slice(0, 4)}. Haz clic en una orden para ver sus meses y registrar el CUR.</li>
        </ul>
        <TablaFiltrable filas={datos.items} columnas={columnas} clave={(f) => `${f.contratoId}|${f.mes}|${f.paso}`} vacio="Todo al día: ningún mes espera su siguiente paso." titulo="Meses detenidos" />
      </Tarjeta>
    </div>
  );
}
