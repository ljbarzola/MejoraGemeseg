import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { KpiFila, Tarjeta, dinero } from '../../../components/ventas/dashboard/DashboardBits';
import { ColumnasMes, RankingCP, compactoUsd } from '../../../components/contratacion-publica/GraficosCP';
import { getCobrosDetenidos, type CobrosPendientes, type InformeEconomista, type RegionEco } from '../../../services/contratacion-publica.service';
import { fraseTop3, BotonIr, COLOR_REGION, Variacion, diaMes, mesActual, mesAbrev, mesEje, plural, queFiltros, soloMes, sumarMes, type NavCP } from './informeComun';
import './informePortada.css';

// Portada del informe (pestaña «Resumen», v3.1 2026-12-16): lo básico del mes, siempre al día. Cada cifra y cada tarjeta lleva a su
// detalle con los mismos filtros (Mes, Tipo, Región). Facturación (decisión de la dueña, 2026-12-16): meses cerrados = lo facturado
// de verdad («sin dato» si no está cargado); mes en curso = «Proyección» con las órdenes, aparte y sin sumarse al acumulado. Las tablas
// de reparto (regiones, entidades) siguen siendo el cálculo con las órdenes por días de servicio, y lo dicen.

/** Las columnas de «Facturación mes a mes»: las comparten el Resumen y el PDF. */
export function columnasFacturacion(inf: InformeEconomista) {
  const anio = inf.mes.slice(0, 4);
  // Con dos proyecciones seguidas (mes en curso y siguiente) la palabra entera se encima: se abrevia.
  const rotulo = inf.ventasMes.filter((v) => v.origen === 'estimado').length > 1 ? 'proy.' : 'proyección';
  return inf.ventasMes.map((v) => ({
    clave: v.mes, etiqueta: mesEje(v.mes, anio), valor: v.valor ?? 0, sinDato: v.valor == null, estimado: v.origen === 'estimado',
    nota: v.origen === 'estimado' ? rotulo : undefined,
    detalle: v.origen === 'estimado' ? `${NOTA_PROYECCION}, con las órdenes al ${diaMes(inf.corte)}` : v.origen === 'sin_dato' ? 'sin dato de facturación cargado' : 'clic para ver ese mes',
  }));
}

/** Cómo se obtiene la proyección del mes en curso (nota corta, la misma en el PDF). */
export const NOTA_PROYECCION = 'calculada con las órdenes: valor mensual de cada una por los días con servicio del mes';

export default function ResumenInforme({ inf, nav }: { inf: InformeEconomista; nav: NavCP }) {
  const k = inf.kpis;
  const va = k.ventasAnio;
  const corte = diaMes(inf.corte);
  const mesTxt = soloMes(inf.mes).toLowerCase();
  // Meses detenidos (factura, CUR o pago): del seguimiento de cada orden, de hoy.
  const [cobros, setCobros] = useState<CobrosPendientes | null>(null);
  useEffect(() => {
    let vivo = true;
    getCobrosDetenidos({ tipo: nav.tipo || undefined, region: nav.region || undefined }).then((d) => { if (vivo) setCobros(d); }).catch(() => { if (vivo) setCobros(null); });
    return () => { vivo = false; };
  }, [nav.tipo, nav.region]);
  const detenidos = cobros ? cobros.items.filter((i) => i.detenido) : null;
  const valorDetenido = detenidos ? detenidos.reduce((s, i) => s + i.valor, 0) : 0;
  // El monto solo existe para los meses «sin factura, sin CUR o sin pago»; los de «CUR por confirmar» no tienen valor calculado (salen en $0).
  // Se cuentan aparte para que «$88.118 · 20 meses» no parezca que los 20 suman ese dinero (2026-12-22).
  const mesesDistintos = (filas: { contratoId: number; mes: string }[]) => new Set(filas.map((i) => `${i.contratoId}|${i.mes}`)).size;
  const conMonto = detenidos ? mesesDistintos(detenidos.filter((i) => i.paso !== 'CUR_POR_CONFIRMAR')) : 0;
  const porConfirmar = detenidos ? mesesDistintos(detenidos.filter((i) => i.paso === 'CUR_POR_CONFIRMAR')) : 0;
  const previo = mesAbrev(sumarMes(inf.mes, -1));
  const top = inf.entidadesMes.slice(0, 5);
  const otros = inf.entidadesMes.slice(5);
  const vence = inf.vencimientos;
  const df = inf.datosFaltantes;
  const r = inf.resumenMes;
  // «diciembre y enero»: los meses que salen como proyección en las columnas.
  const proyectados = inf.ventasMes.filter((v) => v.origen === 'estimado').map((v) => soloMes(v.mes).toLowerCase()).join(' y ').replace(/^./, (c) => c.toUpperCase());
  const rango = va.desde && va.hasta ? `${mesAbrev(va.desde).replace('.', '')}–${mesAbrev(va.hasta)}` : '';
  const idsMes = r.activos.map((a) => a.id);

  return (
    <div className="dash-pila">
      <KpiFila className="cp3-kpis dash-kpis--cuatro">
        <button type="button" className="dash-kpi" onClick={() => nav.tab('facturacion')}>
          <span className="dash-kpi-t">{k.mes.estimado ? `Proyección de ${mesTxt}` : `Facturación de ${mesTxt}`}</span>
          <span className="dash-kpi-v">{k.mes.facturado == null ? 'Sin dato' : dinero(k.mes.facturado)}</span>
          <span className="dash-kpi-d">
            {k.mes.facturado == null ? 'Falta cargar lo facturado del mes' : <Variacion pct={k.mes.variacionPct} contra={previo} />}
            {k.mes.estimado && <span className="cp3-nota-proy" title={NOTA_PROYECCION}>Con las órdenes al {corte}; no suma al acumulado</span>}
            {k.mes.origen === 'calculado' && <span className="cp3-nota-proy">Con filtros: calculado con las órdenes</span>}
          </span>
          <span className="cp3-ir">Ver facturación</span>
        </button>
        <button type="button" className="dash-kpi" onClick={() => nav.tab('facturacion')}>
          <span className="dash-kpi-t">Acumulado {inf.mes.slice(0, 4)} {rango && `(${rango})`}</span>
          <span className="dash-kpi-v">{dinero(va.total)}</span>
          <span className="dash-kpi-d">Promedio {dinero(va.promedio)}/mes</span>
          <span className="cp3-ir">Ver mes a mes</span>
        </button>
        <button type="button" className="dash-kpi" onClick={() => nav.contratos(idsMes, queFiltros(nav, 'Con servicio'))}>
          <span className="dash-kpi-t">Órdenes con servicio en {mesTxt}</span>
          <span className="dash-kpi-v">{r.contratos}</span>
          <span className="dash-kpi-d" title={`«Con servicio en ${mesTxt}»: tuvieron al menos un día de servicio este mes. «Vigentes al ${diaMes(k.vigencia.corte)}»: siguen en pie ese día; las demás terminaron antes o empiezan después.`}>{plural(r.puestos, 'puesto', 'puestos')} · {plural(r.entidades, 'entidad', 'entidades')} · {inf.servicio.ordenes} vigentes al {diaMes(k.vigencia.corte)}{inf.servicio.fueraDelCorte > 0 ? `, ${inf.servicio.fueraDelCorte} solo parte del mes` : ''}</span>
          <span className="cp3-ir">Ver en Contratos</span>
        </button>
        <button type="button" className={`dash-kpi${detenidos && detenidos.length > 0 ? ' dash-kpi--rojo' : ''}`} onClick={() => nav.tab('facturacion', { ancla: 'sec-cur' })} title="Meses de órdenes que ya pasaron el plazo sin el siguiente paso del cobro: factura, CUR (el comprobante de la entidad que permite cobrar) o el pago.">
          <span className="dash-kpi-t">Cobros detenidos</span>
          <span className="dash-kpi-v">{detenidos ? dinero(valorDetenido) : '—'}</span>
          <span className="dash-kpi-d">{!detenidos ? 'Cargando…' : detenidos.length === 0 ? 'Todo al día' : `${plural(conMonto, 'mes', 'meses')} con monto${porConfirmar ? ` · ${porConfirmar} por confirmar monto (CUR pendiente)` : ''}`}</span>
          <span className="cp3-ir">Ver CUR y cobros</span>
        </button>
      </KpiFila>

      <ul className="cp3-avisos" aria-label="Avisos">
        {vence.en90.ordenes > 0 && (
          <li className="cp3-aviso--ambar">
            <Clock size={16} aria-hidden />
            <span><strong>{vence.en90.ordenes} de {vence.en90.de}</strong> órdenes vigentes vencen en 90 días ({dinero(vence.en90.mensual)}/mes)</span>
            <button type="button" onClick={() => nav.contratos(vence.en90.ids, queFiltros(nav, `Vencen en 90 días desde el ${corte}`))}>Ver cuáles</button>
          </li>
        )}
        {/* Con la lista de órdenes sin fechas (2026-12-17) el aviso va arriba, en todas las pestañas: aquí no se repite. */}
        {df.porCompletar > 0 && !df.sinFechas && (
          <li className="cp3-aviso--ambar">
            <AlertTriangle size={16} aria-hidden />
            <span><strong>{df.porCompletar}</strong> contratos por completar (sin fechas reales)</span>
            <button type="button" onClick={() => nav.contratos(df.porCompletarIds, 'Por completar')}>Completar</button>
          </li>
        )}
        {vence.en90.ordenes === 0 && df.porCompletar === 0 && (
          <li className="cp3-aviso--ok"><CheckCircle2 size={16} aria-hidden /><span>Sin vencimientos en 90 días y datos completos</span></li>
        )}
      </ul>

      <div className="cp3-grid cp3-grid--portada">
        <Tarjeta
          titulo={`Facturación mes a mes · ${inf.mes.slice(0, 4)}`}
          hint={`${va.estimado ? `${proyectados}: proyección ${NOTA_PROYECCION}. ` : ''}${va.sinDato.length ? `Sin dato: ${va.sinDato.map((m) => soloMes(m).toLowerCase()).join(', ')}. ` : ''}${!va.real && va.meses > 0 ? 'Con filtros, los meses se calculan con las órdenes. ' : ''}Clic en un mes para verlo.`}
          accion={<BotonIr onClick={() => nav.tab('facturacion')}>Ver detalle</BotonIr>}
        >
          <ColumnasMes
            columnas={columnasFacturacion(inf)} aria={`Facturación de ${inf.mes.slice(0, 4)} mes a mes`} alto={232} resaltar={inf.mes}
            promedio={va.meses > 1 ? { valor: va.promedio, texto: 'Promedio' } : null}
            onClick={(c) => nav.tab('facturacion', c.clave > mesActual() ? undefined : { mes: c.clave })}
          />
        </Tarjeta>
        <Tarjeta
          titulo="Órdenes que vencen"
          hint="Valor mensual que se deja de facturar en cada mes (mes completo)."
          accion={<BotonIr onClick={() => nav.tab('ordenes', { ancla: 'vencen-pronto' })}>Ver detalle</BotonIr>}
        >
          <ColumnasMes
            columnas={vence.meses.slice(0, 4).map((m) => ({ clave: m.mes, etiqueta: mesEje(m.mes, inf.mes.slice(0, 4)), valor: m.mensual, nota: plural(m.ordenes, 'orden', 'órdenes'), detalle: `${plural(m.ordenes, 'orden', 'órdenes')} · ${plural(m.puestos, 'puesto', 'puestos')} · clic para verlas` }))}
            aria="Órdenes que vencen por mes" color="#b7791f" alto={232}
            onClick={(c) => { const m = vence.meses.find((x) => x.mes === c.clave); if (m) nav.contratos(m.ids, queFiltros({ ...nav, mes: m.mes }, 'Vencen en')); }}
          />
        </Tarjeta>
      </div>

      <div className="cp3-grid cp3-grid--2">
        <Tarjeta
          titulo={`Principales entidades de ${mesTxt}`}
          hint={inf.concentracion.filas.length >= 3 ? fraseTop3(mesTxt, inf.entidadesMes, inf.concentracion.top3Pct) : 'Clic en una entidad para ver sus órdenes.'}
          accion={<BotonIr onClick={() => nav.tab('ordenes', { ancla: 'sec-entidades' })}>Ver entidades</BotonIr>}
        >
          <RankingCP
            filas={top.map((e) => ({ clave: e.entidadId, etiqueta: e.entidad, valor: e.prorrateado, texto: dinero(e.prorrateado), pct: e.pct, nota: e.ordenes > 1 ? `${e.ordenes} órdenes` : undefined }))}
            limite={5}
            onClick={(f) => nav.contratos(r.activos.filter((a) => a.entidadId === Number(f.clave)).map((a) => a.id), queFiltros(nav, f.etiqueta))}
            pie={otros.length > 0 ? `y ${plural(otros.length, 'entidad', 'entidades')} más: ${compactoUsd(otros.reduce((s, e) => s + e.prorrateado, 0))}` : undefined}
            vacio="Sin órdenes con servicio en este mes."
          />
        </Tarjeta>
        <Tarjeta
          titulo={`Dónde se factura · ${mesTxt}`}
          hint="Reparto calculado con las órdenes por días de servicio. Clic en una región para ver su actividad."
          accion={<BotonIr onClick={() => nav.tab('ordenes', { ancla: 'sec-entidades' })}>Ver por región</BotonIr>}
        >
          <TablaRegiones filas={r.porRegion} total={{ entidades: r.entidades, contratos: r.contratos, puestos: r.puestos, prorrateado: r.prorrateado }}
            anterior={inf.anterior.porRegion} mesAnterior={inf.anterior.mes} sinEntidades variacionTotal={k.mes.facturado == null ? null : k.mes.variacionPct}
            onRegion={nav.region ? undefined : (reg) => nav.tab('ordenes', { region: reg, ancla: 'sec-entidades' })} />
        </Tarjeta>
      </div>
    </div>
  );
}

/**
 * Región × entidades, órdenes, puestos y $ del mes (todo de las órdenes con servicio en el mes, así que la fila de total cuadra con
 * «Facturación del mes» y con «Órdenes con servicio»). Con `anterior`, una columna de variación del $ frente al mes anterior.
 */
export function TablaRegiones({ filas, total, anterior, onRegion, mesAnterior, sinEntidades, primera = 'Región', variacionTotal }: {
  filas: RegionEco[];
  total: { entidades: number; contratos: number; puestos: number; prorrateado: number };
  anterior?: RegionEco[];
  mesAnterior?: string;
  onRegion?: (region: string) => void;
  /** Sin la columna «Entidades» (una entidad con órdenes en dos regiones cuenta en las dos). */
  sinEntidades?: boolean;
  /** Título de la primera columna («Región» o «Provincia»). */
  primera?: string;
  /**
   * Variación del TOTAL: la misma cifra que muestra «Facturación del mes» (contra lo facturado el mes anterior), para que el mismo monto no
   * tenga dos porcentajes (16,8 % arriba y 24,3 % abajo, 22/12/2026). Cada región sigue comparándose con lo que sumaban sus órdenes el mes anterior.
   */
  variacionTotal?: number | null;
}) {
  const vis = filas.filter((x) => x.contratos > 0 || (anterior?.find((a) => a.region === x.region)?.contratos ?? 0) > 0);
  if (vis.length === 0) return <p className="cp3-vacio">Sin órdenes con servicio en este mes.</p>;
  const max = Math.max(1, ...vis.map((x) => x.prorrateado));
  const varTxt = (a: number, b: number | undefined) => {
    if (b == null || b === 0) return a > 0 ? <span className="cp3-sube">nuevo</span> : '—';
    const p = ((a - b) / b) * 100;
    if (Math.abs(p) < 0.05) return <span style={{ color: '#718096' }}>igual</span>;
    return <span className={p >= 0 ? 'cp3-sube' : 'cp3-baja'}>{p >= 0 ? '▲' : '▼'} {Math.abs(p).toFixed(1)}%</span>;
  };
  return (
    // La caja mide el ancho de la tarjeta: si es angosta, la tabla se compacta (ver informePortada.css, «cp3-tabla-caja»).
    <div className="cp3-tabla-caja">
    <table className="cp3-tabla">
      <thead>
        <tr>
          <th>{primera}</th>{!sinEntidades && <th className="der"><Rotulo largo="Entidades" corto="Ent." /></th>}<th className="der"><Rotulo largo="Órdenes" corto="Órd." /></th><th className="der"><Rotulo largo="Puestos" corto="Ptos." /></th><th className="der">$ del mes</th>
          <th className={`cp3-col-pct${anterior ? ' der' : ''}`} style={anterior ? undefined : { width: '24%' }}>%</th>
          {anterior && <th className="der">vs. {mesAnterior ? mesAbrev(mesAnterior) : 'mes anterior'}</th>}
        </tr>
      </thead>
      <tbody>
        {vis.map((x) => (
          <tr key={x.region} className={onRegion ? 'cp3-fila-clic' : undefined} onClick={onRegion ? () => onRegion(x.region) : undefined}
            tabIndex={onRegion ? 0 : undefined} onKeyDown={onRegion ? (e) => { if (e.key === 'Enter') onRegion(x.region); } : undefined}
            title={onRegion ? `Ver ${x.etiqueta}` : undefined}>
            <td><i style={{ background: COLOR_REGION[x.region] ?? '#2b6cb0' }} />{onRegion ? <span className="cp3-link">{x.etiqueta}</span> : x.etiqueta}</td>
            {!sinEntidades && <td className="der">{x.entidades}</td>}
            <td className="der">{x.contratos}</td>
            <td className="der">{x.puestos}</td>
            <td className="der"><strong>{dinero(x.prorrateado)}</strong></td>
            <td className={`cp3-pct cp3-col-pct${anterior ? ' der' : ''}`}>{!anterior && <span className="cp3-barrita" style={{ width: `${Math.max(2, (x.prorrateado / max) * 70)}px`, background: COLOR_REGION[x.region] ?? '#2b6cb0' }} />}{x.pct}%</td>
            {anterior && <td className="der cp3-var">{varTxt(x.prorrateado, anterior.find((a) => a.region === x.region)?.prorrateado)}</td>}
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr>
          <td>Total</td>{!sinEntidades && <td className="der">{total.entidades}</td>}<td className="der">{total.contratos}</td><td className="der">{total.puestos}</td>
          <td className="der">{dinero(total.prorrateado)}</td><td className={`cp3-col-pct${anterior ? ' der' : ''}`}>100%</td>
          {anterior && (
            <td className="der cp3-var" title={variacionTotal != null ? 'El total se compara con lo facturado el mes anterior (igual que «Facturación del mes»). Cada región, con lo que sumaban sus órdenes ese mes.' : undefined}>
              {variacionTotal != null
                ? <span className={variacionTotal >= 0 ? 'cp3-sube' : 'cp3-baja'}>{variacionTotal >= 0 ? '▲' : '▼'} {Math.abs(variacionTotal).toFixed(1)}%</span>
                : varTxt(total.prorrateado, anterior.reduce((s, a) => s + a.prorrateado, 0))}
            </td>
          )}
        </tr>
      </tfoot>
    </table>
    </div>
  );
}

/** Encabezado con versión corta para cuando la tabla se compacta. */
export function Rotulo({ largo, corto }: { largo: string; corto: string }) {
  return <><span className="cp3-largo">{largo}</span><span className="cp3-corto" title={largo}>{corto}</span></>;
}


