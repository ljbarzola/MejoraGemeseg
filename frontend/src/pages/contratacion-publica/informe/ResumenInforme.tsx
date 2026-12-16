import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react';
import { KpiFila, Tarjeta, dinero } from '../../../components/ventas/dashboard/DashboardBits';
import { ColumnasMes, RankingCP, compactoUsd } from '../../../components/contratacion-publica/GraficosCP';
import type { InformeEconomista } from '../../../services/contratacion-publica.service';
import { COLOR_REGION, Variacion, diaMes, mesAbrev, mesEje, plural, soloMes } from './informeComun';
import './informePortada.css';

// Portada del informe (pestaña «Resumen», v3 2026-12-15): lo básico del mes, siempre al día, y cada cifra lleva a su detalle.
// Reglas: cifras sin mini-líneas; columnas con su valor encima; el mes en curso se rotula «estimado al DD/MM» y no se suma como real.

export type Destino = { tab: string; ancla?: string } | { ruta: string };

const btnPeq = { padding: '4px 10px', fontSize: '0.78rem', whiteSpace: 'nowrap', flexShrink: 0 } as const;

/** Las columnas de «Facturación mes a mes»: las comparten el Resumen y la pestaña Facturación. */
export function columnasFacturacion(inf: InformeEconomista) {
  const anio = inf.mes.slice(0, 4);
  return inf.ventasMes.map((v) => ({
    clave: v.mes, etiqueta: mesEje(v.mes, anio), valor: v.valor, estimado: v.origen === 'estimado',
    nota: v.origen === 'estimado' ? `est. ${diaMes(inf.corte)}` : undefined,
    detalle: v.origen === 'area' ? 'facturado según el área' : v.origen === 'calculado' ? 'calculado por la plataforma' : `con las órdenes al ${diaMes(inf.corte)}`,
  }));
}

export default function ResumenInforme({ inf, ir }: { inf: InformeEconomista; ir: (d: Destino) => void }) {
  const k = inf.kpis;
  const va = k.ventasAnio;
  const corte = diaMes(inf.corte);
  const previo = soloMes(sumarUno(inf.mes, -1)).toLowerCase();
  const regiones = inf.servicio.porRegion;
  const top = inf.entidadesMes.slice(0, 5);
  const otros = inf.entidadesMes.slice(5);
  const vence = inf.vencimientos;
  const df = inf.datosFaltantes;
  const irTab = (tab: string, ancla?: string) => () => ir({ tab, ancla });
  const rango = va.desde && va.hasta ? `${mesAbrev(va.desde).replace('.', '')}–${mesAbrev(va.hasta)}` : '';

  return (
    <div className="dash-pila">
      <KpiFila className="cp3-kpis dash-kpis--cuatro">
        <button type="button" className="dash-kpi" onClick={irTab('facturacion')}>
          <span className="dash-kpi-t">Facturación de {soloMes(inf.mes).toLowerCase()}{k.mes.estimado ? ' (estimada)' : ''}</span>
          <span className="dash-kpi-v">{dinero(k.mes.facturado)}</span>
          <span className="dash-kpi-d">
            {k.mes.estimado ? `Al ${corte} · ` : ''}<Variacion pct={k.mes.variacionPct} contra={previo.slice(0, 3) + '.'} />
          </span>
          <span className="cp3-ir">Ver facturación</span>
        </button>
        <button type="button" className="dash-kpi" onClick={irTab('facturacion')}>
          <span className="dash-kpi-t">Acumulado {inf.mes.slice(0, 4)} {rango && `(${rango})`}</span>
          <span className="dash-kpi-v">{dinero(va.total)}</span>
          <span className="dash-kpi-d">Promedio {dinero(va.promedio)} al mes</span>
          <span className="cp3-ir">Ver mes a mes</span>
        </button>
        <button type="button" className="dash-kpi" onClick={irTab('ordenes')}>
          <span className="dash-kpi-t">Órdenes vigentes al {diaMes(k.vigencia.corte)}</span>
          <span className="dash-kpi-v">{k.vigencia.vigentes.ordenes}</span>
          <span className="dash-kpi-d">{plural(k.vigencia.vigentes.puestos, 'puesto', 'puestos')} · {dinero(k.vigencia.vigentes.mensual)}/mes</span>
          <span className="cp3-ir">Ver cartera</span>
        </button>
        <button type="button" className={`dash-kpi${k.curAtrasados.casos > 0 ? ' dash-kpi--rojo' : ''}`} onClick={irTab('cur')}>
          <span className="dash-kpi-t">CUR atrasados por cobrar</span>
          <span className="dash-kpi-v">{dinero(k.curAtrasados.valor)}</span>
          <span className="dash-kpi-d">{k.curAtrasados.casos === 0 ? 'Todo al día' : `${plural(k.curAtrasados.casos, 'orden', 'órdenes')} sin CUR al día`}</span>
          <span className="cp3-ir">Ver CUR y cobros</span>
        </button>
      </KpiFila>

      <ul className="cp3-avisos" aria-label="Avisos">
        {vence.en90.ordenes > 0 && (
          <li className="cp3-aviso--ambar">
            <Clock size={16} aria-hidden />
            <span><strong>{vence.en90.ordenes} de {vence.en90.de}</strong> órdenes vigentes vencen en 90 días ({dinero(vence.en90.mensual)}/mes)</span>
            <button type="button" onClick={irTab('ordenes', 'vencen-pronto')}>Ver cuáles</button>
          </li>
        )}
        {df.porCompletar > 0 && (
          <li className="cp3-aviso--ambar">
            <AlertTriangle size={16} aria-hidden />
            <span><strong>{df.porCompletar}</strong> contratos por completar (sin fechas reales)</span>
            <button type="button" onClick={() => ir({ ruta: '/contratacion-publica/contratos' })}>Completar</button>
          </li>
        )}
        {vence.en90.ordenes === 0 && df.porCompletar === 0 && (
          <li className="cp3-aviso--ok"><CheckCircle2 size={16} aria-hidden /><span>Sin vencimientos en 90 días y datos completos</span></li>
        )}
      </ul>

      <div className="cp3-grid cp3-grid--portada">
        <Tarjeta
          titulo={`Facturación mes a mes · ${inf.mes.slice(0, 4)}`}
          hint={va.estimado ? `${soloMes(va.estimado.mes)}: estimado del mes completo con las órdenes al ${corte}.` : 'Lo facturado cada mes.'}
          accion={<button type="button" className="btn-secondary" style={btnPeq} onClick={irTab('facturacion')}>Detalle</button>}
        >
          <ColumnasMes
            columnas={columnasFacturacion(inf)} aria={`Facturación de ${inf.mes.slice(0, 4)} mes a mes`} alto={240} resaltar={inf.mes}
            promedio={va.meses > 1 ? { valor: va.promedio, texto: 'Promedio' } : null}
            onClick={() => ir({ tab: 'facturacion' })}
          />
        </Tarjeta>
        <Tarjeta
          titulo="Órdenes que vencen"
          hint={`Valor mensual que se deja de facturar. ${soloMes(inf.mes)}: desde el ${corte}.`}
          accion={<button type="button" className="btn-secondary" style={btnPeq} onClick={irTab('ordenes', 'vencen-pronto')}>Detalle</button>}
        >
          <ColumnasMes
            columnas={vence.meses.slice(0, 4).map((m) => ({ clave: m.mes, etiqueta: mesEje(m.mes, inf.mes.slice(0, 4)), valor: m.mensual, nota: plural(m.ordenes, 'orden', 'órdenes'), detalle: `${plural(m.ordenes, 'orden', 'órdenes')} · ${plural(m.puestos, 'puesto', 'puestos')}` }))}
            aria="Órdenes que vencen por mes" color="#b7791f" alto={240} onClick={() => ir({ tab: 'ordenes', ancla: 'vencen-pronto' })}
          />
        </Tarjeta>
      </div>

      <div className="cp3-grid cp3-grid--2">
        <Tarjeta
          titulo={`Principales entidades de ${soloMes(inf.mes).toLowerCase()}`}
          hint={inf.concentracion.filas.length >= 3 ? `Las 3 primeras del año suman el ${inf.concentracion.top3Pct}% de lo facturado.` : undefined}
          accion={<button type="button" className="btn-secondary" style={btnPeq} onClick={irTab('entidades')}>Entidades</button>}
        >
          <RankingCP
            filas={top.map((e) => ({ clave: e.entidadId, etiqueta: e.entidad, valor: e.prorrateado, texto: dinero(e.prorrateado), pct: e.pct, nota: e.ordenes > 1 ? `${e.ordenes} órdenes` : undefined }))}
            limite={5} onClick={() => ir({ tab: 'facturacion', ancla: 'entidades-activas' })}
            pie={otros.length > 0 ? `y ${plural(otros.length, 'entidad', 'entidades')} más: ${compactoUsd(otros.reduce((s, e) => s + e.prorrateado, 0))}` : undefined}
            vacio="Sin órdenes con servicio en este mes."
          />
        </Tarjeta>
        <Tarjeta
          titulo={`Dónde se factura · ${soloMes(inf.mes).toLowerCase()}`}
          hint={`Órdenes y puestos vigentes al ${corte}.`}
          accion={<button type="button" className="btn-secondary" style={btnPeq} onClick={irTab('puestos')}>Puestos y regiones</button>}
        >
          <TablaRegiones inf={inf} />
          {regiones.length === 0 && <p className="cp3-vacio">Sin órdenes en este mes.</p>}
        </Tarjeta>
      </div>
    </div>
  );
}

function sumarUno(m: string, n: number) {
  const d = new Date(+m.slice(0, 4), +m.slice(5, 7) - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Región × órdenes, puestos, $ del mes y %: con fila de total que cuadra con «Órdenes vigentes» y con la facturación del mes. */
export function TablaRegiones({ inf }: { inf: InformeEconomista }) {
  const s = inf.servicio;
  if (s.porRegion.length === 0) return null;
  const max = Math.max(1, ...s.porRegion.map((r) => r.prorrateado));
  return (
    <>
      <table className="cp3-tabla">
        <thead><tr><th>Región</th><th className="der">Órdenes</th><th className="der">Puestos</th><th className="der">$ del mes</th><th style={{ width: '30%' }}>%</th></tr></thead>
        <tbody>
          {s.porRegion.map((r) => (
            <tr key={r.region}>
              <td><i style={{ background: COLOR_REGION[r.region] }} />{r.etiqueta}</td>
              <td className="der">{r.ordenes}</td>
              <td className="der">{r.puestos}</td>
              <td className="der"><strong>{dinero(r.prorrateado)}</strong></td>
              <td className="cp3-pct"><span className="cp3-barrita" style={{ width: `${Math.max(2, (r.prorrateado / max) * 90)}px`, background: COLOR_REGION[r.region] }} />{r.pct}%</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td>Total</td><td className="der">{s.ordenes}</td><td className="der">{s.puestos}</td><td className="der">{dinero(s.prorrateadoMes)}</td><td>100%</td></tr></tfoot>
      </table>
      {inf.kpis.mes.origen === 'area' && Math.abs(inf.kpis.mes.facturado - s.prorrateadoMes) >= 1 && <p className="cp3-pie">Calculado con las órdenes; el área anotó {dinero(inf.kpis.mes.facturado)}.</p>}
      {s.fueraDelCorte > 0 && <p className="cp3-pie">El $ del mes incluye {plural(s.fueraDelCorte, 'orden que empieza o termina', 'órdenes que empiezan o terminan')} dentro del mes.</p>}
    </>
  );
}
