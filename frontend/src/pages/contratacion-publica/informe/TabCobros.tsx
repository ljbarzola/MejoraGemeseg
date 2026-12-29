import { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { KpiFila, Tarjeta, dinero } from '../../../components/ventas/dashboard/DashboardBits';
import { type ColumnaTabla } from '../../../components/contratacion-publica/TablaFiltrable';
import TablaFiltrableColumnas from '../../../components/contratacion-publica/TablaFiltrableColumnas';
import { AREA_DEL_PASO, COLOR_ESTADO, ETIQUETA_ESTADO, diasTxt } from '../../../components/contratacion-publica/cobros/cobrosComun';
import { getCobrosDetenidos, type CobrosPendientes, type ItemCobro, type PasoCobro } from '../../../services/contratacion-publica.service';
import { BotonIr, plural, type NavCP } from './informeComun';
import { RankingCP } from '../../../components/contratacion-publica/GraficosCP';

// «CUR y cobros» del Dashboard (2026-12-17): la lista de meses que esperan su siguiente paso (Sin factura, Sin CUR, Sin pago) con los
// días que llevan y quién los mueve. Valen para HOY, no para el mes elegido arriba. Las cifras de arriba filtran la tabla al pulsarlas
// (2026-12-18: son ~70 filas, casi todas «CUR por confirmar»); la tabla tiene alto máximo con scroll interno y cabecera fija.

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
  const [paso, setPaso] = useState<PasoCobro | null>(null);
  // Entidad elegida en «Por cobrar por entidad»: deja en la tabla solo sus meses.
  const [entidad, setEntidad] = useState<number | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const clave = `${nav.tipo}|${nav.region}`;

  useEffect(() => {
    let vivo = true;
    setDatos(null);
    setError('');
    setPaso(null);
    setEntidad(null);
    getCobrosDetenidos({ tipo: nav.tipo || undefined, region: nav.region || undefined })
      .then((d) => { if (vivo) setDatos(d); })
      .catch((e) => {
        console.error(e);
        if (vivo) setError(e?.response?.data?.message || 'No se pudo cargar el seguimiento de cobros. Inténtalo de nuevo.');
      });
    return () => { vivo = false; };
  }, [clave]);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const columnas: ColumnaTabla<ItemCobro>[] = useMemo(() => [
    { key: 'entidad', etiqueta: 'Entidad', filtro: { tipo: 'texto', getValue: (f) => f.entidad }, celda: (f) => <span className="truncate" title={f.entidad}>{f.entidad}</span>, ancho: 190 },
    { key: 'numero', etiqueta: 'Orden', ancho: 176, filtro: { tipo: 'texto', getValue: (f) => f.numero },
      celda: (f) => (
        <button type="button" className="enlace-tabla" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', font: 'inherit', textAlign: 'left', whiteSpace: 'nowrap' }}
          title="Abrir los cobros de esta orden" onClick={() => nav.ruta(`/contratacion-publica/contratos/${f.contratoId}?tab=COBROS&paso=${f.paso}&mes=${f.mes}`)}>{f.numero}</button>
      ) },
    { key: 'mes', etiqueta: 'Mes', ancho: 124, filtro: { tipo: 'valores', getValues: (f) => ({ valor: f.mes, etiqueta: f.etiquetaMes }) }, celda: (f) => f.etiquetaMes },
    { key: 'paso', etiqueta: 'Paso', ancho: 150, filtro: { tipo: 'valores', getValues: (f) => ({ valor: f.paso, etiqueta: f.etiquetaPaso }), orden: PASOS },
      celda: (f) => <span className="status-badge" style={{ background: COLOR_ESTADO[f.paso].fondo, color: COLOR_ESTADO[f.paso].color, textTransform: 'none', letterSpacing: 0 }}>{ETIQUETA_ESTADO[f.paso]}</span> },
    { key: 'area', etiqueta: 'Le toca a', ancho: 150, filtro: { tipo: 'valores', getValues: (f) => AREA_DEL_PASO[f.paso] }, celda: (f) => AREA_DEL_PASO[f.paso] },
    { key: 'dias', etiqueta: 'Días en el paso', ancho: 150, filtro: { tipo: 'numero', getValue: (f) => f.dias }, derecha: true,
      celda: (f) => <span title={`Plazo: ${f.plazo} días`}>{diasTxt(f.dias)}</span> },
    { key: 'plazo', etiqueta: 'Plazo', ancho: 124, filtro: { tipo: 'valores', getValues: (f) => (f.detenido ? 'Pasó el plazo' : 'En plazo'), orden: ['Pasó el plazo', 'En plazo'] },
      celda: (f) => (f.detenido ? <strong style={{ color: '#c53030' }}>Pasó el plazo</strong> : <span style={{ color: '#718096' }}>{f.dias == null ? 'Sin fecha de CUR' : 'En plazo'}</span>) },
    { key: 'valor', etiqueta: 'Valor', ancho: 100, filtro: { tipo: 'numero', getValue: (f) => f.valor }, derecha: true, celda: (f) => (f.paso === 'CUR_POR_CONFIRMAR' ? '—' : <strong>{dinero(f.valor)}</strong>) },
  ], [nav]);

  const delPaso = useMemo(() => (datos ? (paso ? datos.items.filter((i) => i.paso === paso) : datos.items) : []), [datos, paso]);
  const filas = useMemo(() => (entidad === null ? delPaso : delPaso.filter((i) => i.entidadId === entidad)), [delPaso, entidad]);
  // Cuánto falta por cobrar a cada entidad (los CUR por confirmar no suman dinero).
  const porEntidad = useMemo(() => {
    const m = new Map<number, { id: number; nombre: string; valor: number; pasado: number; meses: Set<string> }>();
    for (const i of delPaso) {
      if (i.paso === 'CUR_POR_CONFIRMAR') continue;
      const e = m.get(i.entidadId) ?? { id: i.entidadId, nombre: i.entidad, valor: 0, pasado: 0, meses: new Set<string>() };
      e.valor += i.valor;
      if (i.detenido) e.pasado += i.valor;
      e.meses.add(`${i.contratoId}|${i.mes}`);
      m.set(i.entidadId, e);
    }
    return [...m.values()].sort((a, b) => b.valor - a.valor);
  }, [delPaso]);
  const totalPorCobrar = porEntidad.reduce((s, e) => s + e.valor, 0);

  if (error) return <div className="form-error" ref={errorRef}>{error}</div>;
  if (!datos) return <div className="empty-state">Cargando…</div>;

  const detenidos = filas.filter((i) => i.detenido);
  const totalDetenido = detenidos.reduce((s, i) => s + i.valor, 0);
  const detConMonto = new Set(detenidos.filter((i) => i.paso !== 'CUR_POR_CONFIRMAR').map((i) => `${i.contratoId}|${i.mes}`)).size;
  const detPorConfirmar = new Set(detenidos.filter((i) => i.paso === 'CUR_POR_CONFIRMAR').map((i) => `${i.contratoId}|${i.mes}`)).size;
  return (
    <div className="dash-pila">
      <p className="cp3-pie" style={{ margin: 0 }}>Pulsa una cifra para ver en la tabla solo esos meses. Pulsa la misma otra vez para ver todos.</p>
      <KpiFila className="cp3-kpis">
        {PASOS.map((p) => {
          const t = datos.totales[p];
          const activo = paso === p;
          return (
            <button key={p} type="button" aria-pressed={activo} title={activo ? 'Quitar el filtro' : `Ver solo: ${ETIQUETA_ESTADO[p]}`}
              className={`dash-kpi${t.detenidos > 0 ? ' dash-kpi--rojo' : ''}${activo ? ' dash-kpi--activo' : ''}`} onClick={() => setPaso(activo ? null : p)}>
              <span className="dash-kpi-t">{ETIQUETA_ESTADO[p]} · {AREA_DEL_PASO[p]}</span>
              <span className="dash-kpi-v">{t.meses}</span>
              <span className="dash-kpi-d">{t.detenidos ? `${t.detenidos} pasaron el plazo · ${p === 'CUR_POR_CONFIRMAR' ? 'sin monto' : dinero(t.valorDetenido)}` : 'ninguno pasó el plazo'}</span>
              <span className="cp3-ver">{activo ? 'Viendo solo estos · pulsa para quitar' : 'Ver estos meses'}</span>
            </button>
          );
        })}
      </KpiFila>
      {porEntidad.length > 0 && (
        <Tarjeta titulo="Por cobrar por entidad"
          hint={`${dinero(totalPorCobrar)} entre ${plural(porEntidad.length, 'entidad', 'entidades')}${paso ? ` · solo ${ETIQUETA_ESTADO[paso]}` : ''}. Incluye lo que aún está en plazo. Clic en una para ver sus meses abajo.`}>
          <RankingCP limite={6}
            filas={porEntidad.map((e) => ({ clave: e.id, etiqueta: e.nombre, valor: e.valor, texto: dinero(e.valor), nota: `${plural(e.meses.size, 'mes', 'meses')}${e.pasado > 0 ? ` · ${dinero(e.pasado)} pasó el plazo` : ''}`, color: e.id === entidad ? '#100F31' : undefined }))}
            onClick={(f) => setEntidad((x) => (x === Number(f.clave) ? null : Number(f.clave)))} />
        </Tarjeta>
      )}
      <Tarjeta titulo="Meses detenidos"
        hint={`${paso ? `${ETIQUETA_ESTADO[paso]}: ` : ''}${plural(filas.length, 'mes', 'meses')}${detenidos.length ? ` · ${detConMonto} con monto pasaron el plazo (${dinero(totalDetenido)})${detPorConfirmar ? ` + ${detPorConfirmar} por confirmar monto (CUR pendiente)` : ''}` : ''}`}
        accion={<div style={{ display: 'flex', gap: 8 }}>
          {paso && <button type="button" className="btn-secondary cp3-boton-ir" onClick={() => setPaso(null)}>Ver todos</button>}
          <BotonIr onClick={() => nav.ruta('/contratacion-publica/configuracion')}>Cambiar plazos</BotonIr>
        </div>}>
        {entidad !== null && (
          <div className="cf-chips" role="group" aria-label="Filtro por entidad">
            <span className="cf-chip">
              <span className="cf-chip-nombre">Entidad:</span> <span className="cf-chip-texto">{datos.items.find((i) => i.entidadId === entidad)?.entidad}</span>
              <button type="button" onClick={() => setEntidad(null)} aria-label="Quitar el filtro de entidad" title="Quitar este filtro"><X size={12} aria-hidden /></button>
            </span>
            <button type="button" className="cp3-link" onClick={() => nav.ruta(`/contratacion-publica/entidades/${entidad}`)}>Abrir la entidad</button>
          </div>
        )}
        {paso && (
          <div className="cf-chips" role="group" aria-label="Filtro de las cifras">
            <span className="cf-chip">
              <span className="cf-chip-nombre">Filtrado:</span> <span className="cf-chip-texto">{ETIQUETA_ESTADO[paso]}</span>
              <button type="button" onClick={() => setPaso(null)} aria-label={`Quitar el filtro ${ETIQUETA_ESTADO[paso]}`} title="Quitar este filtro"><X size={12} aria-hidden /></button>
            </span>
          </div>
        )}
        <TablaFiltrableColumnas claveColumnas="cp-informe-meses-detenidos" filas={filas} columnas={columnas} clave={(f) => `${f.contratoId}|${f.mes}|${f.paso}`} vacio="Todo al día: ningún mes espera su siguiente paso." titulo="Meses detenidos" altoMax="min(440px, 58vh)" />
        <details className="cp3-plegable" style={{ marginTop: 12 }}>
          <summary>Cómo se calcula</summary>
          <div className="cp3-plegable-cuerpo">
            <ul className="cp3-explica" aria-label="Cómo se calcula">
              <li>Cada mes de una orden pasa por factura (Contabilidad), CUR (Contratación Pública) y pago (cobro en Contabilidad).</li>
              {PASOS.map((p) => <li key={p}><strong>{ETIQUETA_ESTADO[p]}:</strong> {DE_DONDE[p]} {datos.explicacion.find((x) => x.paso === p)?.texto}</li>)}
              <li>Cifras de hoy ({datos.hoy.split('-').reverse().join('/')}), contadas desde {datos.config.contarDesde.slice(5, 7)}/{datos.config.contarDesde.slice(0, 4)}. Pulsa una orden para ver sus meses y registrar el CUR.</li>
            </ul>
          </div>
        </details>
      </Tarjeta>
    </div>
  );
}
