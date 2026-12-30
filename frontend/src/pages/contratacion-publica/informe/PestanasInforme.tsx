import { conUnidad } from '../../../utils/plural';
import ChipTipoEntidad from '../../../components/entidades/ChipTipoEntidad';
import { useEffect, useMemo, useState } from 'react';
import AyudaTermino from '../../../components/common/AyudaTermino';
import SelectorPropio from '../../../components/common/SelectorPropio';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import RowActionsMenu from '../../../components/common/RowActionsMenu';
import { KpiFila, SinDatos, Tarjeta, dinero } from '../../../components/ventas/dashboard/DashboardBits';
import TablaFiltrable, { type ColumnaTabla } from '../../../components/contratacion-publica/TablaFiltrable';
import TablaFiltrableColumnas from '../../../components/contratacion-publica/TablaFiltrableColumnas';
import { ColumnasApiladas, ColumnasMes, EvolucionCartera, LineaValor, RankingCP, Reparto, SeccionCP, compactoUsd } from '../../../components/contratacion-publica/GraficosCP';
import MapaProvinciasCP, { type ProvinciaMapa } from '../../../components/contratacion-publica/MapaProvinciasCP';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { usePerm } from '../../../contexts/PermissionsContext';
import { getEvolucionEconomista, type DashboardCP, type EvolucionEconomista, type InformeEconomista } from '../../../services/contratacion-publica.service';
import {
  AMBAR, AZUL, BotonIr, fraseTop3, COLOR_REGION, ETQ_REGION, ROJO, Variacion, diaMes, entidadesDe, mesAbrev, mesActual, mesEje, nombreMes, plural, queFiltros,
  soloMes, sumarMes, type NavCP,
} from './informeComun';
import { COLS_ACTIVAS, COLS_ORDENES, COLUMNAS_ORDENES, ORDENES_VISIBLES } from './informeTablas';
import { NOTA_PROYECCION, Rotulo, TablaRegiones } from './ResumenInforme';

// Pestañas del informe dentro del Dashboard de Contratación Pública (v3.1, 2026-12-16). Cada tema una vez, con su gráfico según el
// dato y sus cifras a la vista. Todas respetan los filtros de arriba (Mes, Tipo, Región) y cada tarjeta lleva a su detalle con esos
// filtros. Medidas, dichas en el título: «$ del mes» (por los días de servicio del mes), «vigentes al DD/MM» (el día de corte),
// «valor mensual» (lo que factura una orden en un mes completo).

// ---------------------------------------------------------------- Facturación

/** Primeros meses que se pueden elegir en la línea (30 meses hacia atrás desde hoy). */
const MESES_LINEA = Array.from({ length: 30 }, (_, i) => sumarMes(mesActual(), -29 + i));

export function TabFacturacion({ inf, nav }: { inf: InformeEconomista; nav: NavCP }) {
  const va = inf.kpis.ventasAnio;
  const anio = inf.mes.slice(0, 4);
  const mesTxt = soloMes(inf.mes).toLowerCase();
  type FilaM = InformeEconomista['matriz']['filas'][number];
  // La matriz agrupa por nombre; el número de cada entidad sale de las órdenes, para que el nombre abra su ficha.
  const idPorEntidad = useMemo(() => new Map(inf.ordenes.map((o) => [o.entidad, o.entidadId])), [inf.ordenes]);
  const columnasMatriz: ColumnaTabla<FilaM>[] = useMemo(() => [
    { key: 'entidad', etiqueta: 'Entidad', filtro: { tipo: 'texto', getValue: (f) => f.entidad }, celda: (f) => (idPorEntidad.has(f.entidad)
      ? <button type="button" className="cp3-link truncate" style={{ maxWidth: '100%', textAlign: 'left' }} title={`Abrir ${f.entidad}`} onClick={() => nav.ruta(`/contratacion-publica/entidades/${idPorEntidad.get(f.entidad)}`)}>{f.entidad}</button>
      : <span className="truncate" title={f.entidad}>{f.entidad}</span>), ancho: 170 },
    { key: 'region', etiqueta: 'Región', filtro: { tipo: 'valores', getValues: (f) => { const r = f.region ?? 'SIN_REGION'; return { valor: r, etiqueta: ETQ_REGION[r] ?? r }; } }, celda: (f) => ETQ_REGION[f.region ?? 'SIN_REGION'] },
    ...inf.matriz.meses.map((m) => ({
      // El mes en curso y los que vienen son proyección: se rotulan «proy.» y salen atenuados.
      key: m, etiqueta: `${mesEje(m, anio)}${m >= mesActual() ? ' proy.' : ''}`, derecha: true,
      filtro: { tipo: 'numero' as const, getValue: (f: FilaM) => f.celdas[m]?.monto ?? null },
      celda: (f: FilaM) => { const x = f.celdas[m]; return x ? <span title={`${nombreMes(m)}: ${dinero(x.monto)}${x.parcial ? ' (orden por días)' : ''}`} className={[x.parcial ? 'cp3-parcial' : '', m >= mesActual() ? 'cp3-proy' : ''].join(' ').trim() || undefined}>{compactoUsd(x.monto)}</span> : <span style={{ color: '#cbd5e0' }}>·</span>; },
    })),
    { key: 'total', etiqueta: 'Total', filtro: { tipo: 'numero', getValue: (f) => f.total }, celda: (f) => <strong>{dinero(f.total)}</strong>, derecha: true, nowrap: true, ancho: 124 },
  ], [inf.matriz.meses, anio, idPorEntidad, nav]);
  // El mes de otro año (enero visto desde diciembre) va después de «Total», que no lo suma, y se ve siempre.
  const mesAparte = inf.matriz.meses.find((m) => !m.startsWith(anio));
  const columnasEnOrden = mesAparte ? [...columnasMatriz.filter((c) => c.key !== mesAparte), columnasMatriz.find((c) => c.key === mesAparte)!] : columnasMatriz;

  // Línea «Valor de la contratación mes a mes» con el rango que elija la persona (pedido de Leidy, 2026-12-16).
  const [hasta, setHasta] = useState(inf.mes);
  const [desde, setDesde] = useState(sumarMes(inf.mes, -11));
  useEffect(() => { setHasta(inf.mes); setDesde((d) => (d > inf.mes ? sumarMes(inf.mes, -11) : d)); }, [inf.mes]);
  const [evo, setEvo] = useState<EvolucionEconomista | null>(null);
  const [errorEvo, setErrorEvo] = useState(false);
  useEffect(() => {
    let vivo = true;
    setErrorEvo(false);
    getEvolucionEconomista({ mes: hasta, desde, tipo: nav.tipo, region: nav.region || undefined })
      .then((e) => { if (vivo) setEvo(e); })
      .catch(() => { if (vivo) setErrorEvo(true); });
    return () => { vivo = false; };
  }, [desde, hasta, nav.tipo, nav.region]);
  const puntos = (evo?.puntos ?? []).map((p) => ({ clave: p.mes, etiqueta: mesEje(p.mes, hasta.slice(0, 4)), valor: p.valor, estimado: p.estimado, detalle: `${p.valor == null ? 'sin dato de facturación cargado · ' : ''}${plural(p.contratos, 'orden', 'órdenes')} · ${plural(p.puestos, 'puesto', 'puestos')} · clic para ver el mes` }));
  // El crecimiento se mide entre meses cerrados con cifra (sin la proyección del mes en curso).
  const conCifra = puntos.filter((p) => !p.estimado && p.valor != null && p.valor > 0);
  const primero = conCifra[0];
  const ultimo = puntos[puntos.length - 1];
  const ultimoReal = conCifra[conCifra.length - 1];
  const crecimiento = primero && ultimoReal && primero !== ultimoReal ? ((ultimoReal.valor! - primero.valor!) / primero.valor!) * 100 : null;
  const sinDato = puntos.filter((p) => p.valor == null).length;
  const idsMes = inf.resumenMes.activos.map((a) => a.id);

  return (
    <div className="dash-pila">
      <Tarjeta
        titulo="Valor de la contratación mes a mes"
        hint={`${nav.tipo === 'PRIVADA' || nav.region ? '$ de cada mes calculado con las órdenes (hay filtros)' : '$ facturado de cada mes'}${ultimo?.estimado ? `; ${puntos.filter((p) => p.estimado).map((p) => soloMes(p.clave).toLowerCase()).join(' y ')}: proyección ${NOTA_PROYECCION}` : ''}${sinDato ? `; ${sinDato === 1 ? '1 mes' : `${sinDato} meses`} sin dato` : ''}. Clic en un mes para verlo.`}
        accion={
          <div className="cp3-rango">
            <label htmlFor="cp-desde">De</label>
            <div style={{ width: 150 }}><SelectorPropio id="cp-desde" value={desde} onChange={setDesde} options={MESES_LINEA.filter((m) => m <= hasta).map((m) => ({ value: m, label: nombreMes(m) }))} /></div>
            <label htmlFor="cp-hasta">a</label>
            <div style={{ width: 150 }}><SelectorPropio id="cp-hasta" value={hasta} onChange={setHasta} options={MESES_LINEA.filter((m) => m >= desde).map((m) => ({ value: m, label: nombreMes(m) }))} /></div>
          </div>
        }
      >
        {errorEvo ? <SinDatos texto="No se pudo cargar la evolución. Cambia el rango para reintentar." /> : !evo ? <SinDatos texto="Cargando..." /> : (
          <>
            <p className="cp3-cifras">
              {crecimiento != null && <span>De {mesEje(primero!.clave, '')} a {mesEje(ultimoReal!.clave, '')}: <b className={crecimiento >= 0 ? 'cp3-sube' : 'cp3-baja'}>{crecimiento >= 0 ? '▲' : '▼'} {Math.abs(crecimiento).toFixed(1)}%</b></span>}
              <span>Acumulado {anio}{va.desde && va.hasta ? ` (${mesAbrev(va.desde)}–${mesAbrev(va.hasta)})` : ''}: <b>{dinero(va.total)}</b></span>
              <span>Promedio: <b>{dinero(va.promedio)}</b>/mes</span>
              {va.pico && <span>Mejor mes: <b>{va.pico.mes.split(' ')[0].toLowerCase()} {dinero(va.pico.valor)}</b></span>}
              {va.estimado && <span>Proyección de {soloMes(va.estimado.mes).toLowerCase()}: <b>{dinero(va.estimado.valor)}</b> (no suma)</span>}
              {inf.kpis.mes.variacionAnioPct != null && <span>{mesTxt} frente a {mesAbrev(inf.mes)} {+anio - 1}: <b className={inf.kpis.mes.variacionAnioPct >= 0 ? 'cp3-sube' : 'cp3-baja'}>{inf.kpis.mes.variacionAnioPct >= 0 ? '▲' : '▼'} {Math.abs(inf.kpis.mes.variacionAnioPct).toFixed(1)}%</b></span>}
            </p>
            <LineaValor puntos={puntos} aria="Valor de la contratación mes a mes" alto={250} resaltar={inf.mes} onClick={(p) => nav.tab('facturacion', p.clave > mesActual() ? undefined : { mes: p.clave })} />
          </>
        )}
      </Tarjeta>

      <Tarjeta
        titulo={`$ por entidad y mes · ${anio}`}
        hint={`Reparto calculado con las órdenes por días de servicio. Con asterisco: la orden empezó o terminó a mitad de mes.${inf.matriz.meses.some((m) => m >= mesActual()) ? ' Las columnas «proy.» son proyecciones.' : ''}${mesAparte ? ` ${soloMes(mesAparte)} no suma al total de ${anio}.` : ''}`}
        accion={<BotonIr onClick={() => nav.tab('ordenes', { ancla: 'sec-entidades' })}>Ver entidades</BotonIr>}
      >
        <TablaFiltrableColumnas claveColumnas="cp-informe-matriz" filas={inf.matriz.filas} columnas={columnasEnOrden} siempre={mesAparte} clave={(x) => x.entidad} vacio="Todavía no hay órdenes con fechas en este año." titulo="Facturación por entidad y mes" />
      </Tarjeta>

      <div id="entidades-activas">
        <Tarjeta
          titulo={`Órdenes con servicio en ${mesTxt}`}
          hint={`${plural(inf.resumenMes.contratos, 'orden', 'órdenes')} · ${dinero(inf.kpis.mes.prorrateado)} calculado con las órdenes por días de servicio.`}
          accion={<BotonIr onClick={() => nav.contratos(idsMes, queFiltros(nav, 'Con servicio'))}>Ver en Contratos</BotonIr>}
        >
          <TablaFiltrableColumnas claveColumnas="cp-informe-ordenes-mes" filas={inf.resumenMes.activos} columnas={COLS_ACTIVAS} clave={(x) => x.id} vacio="Sin órdenes con servicio en este mes." titulo="Órdenes del mes" />
        </Tarjeta>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Cartera y órdenes

export function TabCartera({ inf, nav }: { inf: InformeEconomista; nav: NavCP }) {
  const v = inf.kpis.vigencia;
  const ve = inf.vencimientos;
  const corte = diaMes(v.corte);
  const anio = inf.mes.slice(0, 4);
  const [todas, setTodas] = useState(false);
  const prefs = useColumnPreferences('cp-informe-ordenes', ORDENES_VISIBLES, { columnasBase: 1 });
  const visibles = useMemo(() => ['entidad', ...prefs.visible.filter((x) => COLUMNAS_ORDENES.some((c) => c.key === x && x !== 'entidad'))], [prefs.visible]);
  const lista = todas ? ve.lista : ve.lista.slice(0, 8);
  const ordenesFiltradas = inf.ordenes.filter((o) => !nav.region || (o.region ?? 'SIN_REGION') === nav.region);
  return (
    <div className="dash-pila">
      <KpiFila className="cp3-kpis">
        <button type="button" className="dash-kpi" onClick={() => nav.contratos(v.vigentes.ids, queFiltros(nav, `Vigentes al ${corte}`))}>
          <span className="dash-kpi-t">Vigentes al {corte}</span>
          <span className="dash-kpi-v">{v.vigentes.ordenes}</span>
          <span className="dash-kpi-d">{plural(v.vigentes.puestos, 'puesto', 'puestos')} · {dinero(v.vigentes.mensual)}/mes</span>
          <span className="cp3-ir">Ver en Contratos</span>
        </button>
        <button type="button" className="dash-kpi" onClick={() => nav.contratos(v.porIniciar.ids, queFiltros(nav, `Por iniciar al ${corte}`))}>
          <span className="dash-kpi-t">Por iniciar</span>
          <span className="dash-kpi-v">{v.porIniciar.ordenes}</span>
          <span className="dash-kpi-d">{plural(v.porIniciar.puestos, 'puesto', 'puestos')} · {dinero(v.porIniciar.mensual)}/mes</span>
          <span className="cp3-ir">Ver en Contratos</span>
        </button>
        <button type="button" className={`dash-kpi${v.vencenEn30.ordenes > 0 ? ' dash-kpi--ambar' : ''}`} onClick={() => nav.contratos(v.vencenEn30.ids, queFiltros(nav, `Vencen en 30 días desde el ${corte}`))}>
          <span className="dash-kpi-t">Vencen en 30 días</span>
          <span className="dash-kpi-v">{v.vencenEn30.ordenes}</span>
          <span className="dash-kpi-d">{dinero(v.vencenEn30.mensual)}/mes · en 90 días: {ve.en90.ordenes}</span>
          <span className="cp3-ir">Ver en Contratos</span>
        </button>
      </KpiFila>

      <div className="cp3-grid cp3-grid--12" id="vencen-pronto">
        <Tarjeta titulo="Vencimientos por mes" hint="Valor mensual que se deja de facturar en cada mes (mes completo). Clic en un mes."
          accion={<BotonIr onClick={() => nav.contratos(ve.meses.flatMap((m) => m.ids), queFiltros(nav, `Vencen en ${ve.meses.length} meses, contando el mes completo`))}>Ver en Contratos</BotonIr>}>
          <ColumnasMes
            columnas={ve.meses.map((m) => ({ clave: m.mes, etiqueta: mesEje(m.mes, anio), valor: m.mensual, nota: plural(m.ordenes, 'orden', 'órdenes'), detalle: `${plural(m.puestos, 'puesto', 'puestos')} · clic para verlas` }))}
            aria="Órdenes que vencen por mes" color={AMBAR} alto={250}
            onClick={(c) => { const m = ve.meses.find((x) => x.mes === c.clave); if (m) nav.contratos(m.ids, queFiltros({ ...nav, mes: m.mes }, 'Vencen en')); }}
          />
          {ve.despues > 0 && <p className="cp3-pie">Después: {plural(ve.despues, 'orden', 'órdenes')}.</p>}
        </Tarjeta>
        <Tarjeta titulo={`Vencen en 90 días: ${ve.en90.ordenes} de ${ve.en90.de}`} hint="Renovarlas o cerrarlas a tiempo."
          accion={<BotonIr onClick={() => nav.contratos(ve.en90.ids, queFiltros(nav, `Vencen en 90 días desde el ${corte}`))}>Ver en Contratos</BotonIr>}>
          {ve.lista.length === 0 ? <SinDatos texto="Ninguna orden vigente vence en 90 días." /> : (
            <>
              <ul className="cp3-lista">
                {lista.map((o) => (
                  <li key={o.id}>
                    <button type="button" className="cp3-lista-et cp3-link" style={{ textDecoration: 'none', fontWeight: 500, color: 'inherit', textAlign: 'left' }} title={`Abrir ${o.entidad} · ${o.numero}`} onClick={() => nav.ruta(`/contratacion-publica/contratos/${o.id}`)}>
                      {o.entidad} <small style={{ color: '#94a3b8' }}>{o.numero}</small>
                    </button>
                    <span className="cp3-lista-v">{dinero(o.mensual)}/mes</span>
                    <span className={`cp3-lista-d ${o.dias <= 30 ? 'cp3-d30' : 'cp3-d90'}`}>{o.dias === 0 ? 'hoy' : conUnidad(o.dias, 'día', 'días')} · {diaMes(o.fin)}</span>
                  </li>
                ))}
              </ul>
              {ve.lista.length > 8 && <button type="button" className="cp3-link" style={{ marginTop: 6, fontSize: '0.78rem' }} onClick={() => setTodas((x) => !x)}>{todas ? 'Ver menos' : `Ver las ${ve.lista.length}`}</button>}
            </>
          )}
        </Tarjeta>
      </div>

      <Tarjeta titulo="Órdenes mes a mes" hint={<>Vigentes al cierre de cada mes ({soloMes(inf.mes).toLowerCase()}: al {corte}), las que inician y las que terminan.<AyudaTermino termino="Órdenes mes a mes" texto="Cuenta órdenes, no entidades: una entidad puede tener varias, y una orden que termina en el mes igual dio servicio ese mes." /></>}
        accion={<BotonIr onClick={() => nav.contratos(v.vigentes.ids, queFiltros(nav, `Vigentes al ${corte}`))}>Ver en Contratos</BotonIr>}>
        <EvolucionCartera meses={inf.serie.map((s, i) => ({ clave: s.mes, etiqueta: mesEje(s.mes, anio), vigentes: inf.serieVigentes[i]?.ordenes ?? 0, inician: s.nuevos, terminan: s.finalizan, estimado: i === inf.serie.length - 1 && inf.enCurso }))} />
      </Tarjeta>


      <details className="cp3-plegable">
        <summary>Listado de órdenes <span>{plural(ordenesFiltradas.length, 'orden', 'órdenes')} con sus datos de la orden</span></summary>
        <div className="cp3-plegable-cuerpo">
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginBottom: 6 }}>
            <BotonIr onClick={() => nav.contratos(ordenesFiltradas.map((o) => o.id), ['Listado de órdenes', nav.region ? ETQ_REGION[nav.region] : null, nav.tipo === 'PUBLICA' ? 'públicas' : nav.tipo === 'PRIVADA' ? 'privadas' : null].filter(Boolean).join(' · '))}>Ver en Contratos</BotonIr>
            <ColumnPickerMenu columns={COLUMNAS_ORDENES.filter((c) => c.key !== 'entidad')} visible={prefs.visible} pinned={prefs.pinned} maxPinned={prefs.maxPinned} fixedLabel="Entidad" onApply={(keys, fijas) => prefs.set(keys, fijas)} />
          </div>
          <TablaFiltrable filas={ordenesFiltradas} columnas={COLS_ORDENES} visibles={visibles} clave={(x) => x.id} vacio="Todavía no hay órdenes cargadas." titulo="Listado de órdenes" />
        </div>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------- CUR y cobros
// Vive en TabCobros.tsx (seguimiento mes a mes de cada orden).
export { TabCur } from './TabCobros';

// ---------------------------------------------------------------- Puestos y regiones

export function TabPuestos({ inf, nav }: { inf: InformeEconomista; nav: NavCP }) {
  const s = inf.servicio;
  const corte = diaMes(s.corte);
  const anio = inf.mes.slice(0, 4);
  const regs = ['COSTA', 'SIERRA', 'AMAZONIA', 'INSULAR', 'SIN_REGION'].filter((r) => inf.serie.some((p) => (p.porRegion?.[r]?.prorrateado ?? 0) > 0));
  const vig = (ids: number[], que: string) => nav.contratos(ids, queFiltros(nav, `${que} · vigentes al ${corte}`));
  const todas = s.porRegion.flatMap((r) => r.ids);
  const horasTarjeta = [...['24', '12', '10', '8'].map((h) => ({ h, etiqueta: `${h} horas` })), ...(s.porHoras.some((x) => x.horas === 'OTRO') ? [{ h: 'OTRO', etiqueta: 'Otras o sin dato' }] : [])];
  return (
    <div className="dash-pila">
      <SeccionCP titulo="Por horas contratadas en la orden" texto={`Puestos vigentes al ${corte} según las horas del servicio que dice cada orden. Operaciones los cuenta por la jornada que se eligió en cada puesto, por eso los totales pueden ser distintos.`}>
        <KpiFila className="cp3-kpis">
          {horasTarjeta.map(({ h, etiqueta }) => {
            const x = s.porHoras.find((p) => p.horas === h);
            return (
              <button key={h} type="button" className="dash-kpi" onClick={() => vig(x?.ids ?? [], etiqueta)} title={`Ver las órdenes de ${etiqueta.toLowerCase()}`}>
                <span className="dash-kpi-t">{etiqueta}</span>
                <span className="dash-kpi-v">{x?.puestos ?? 0}</span>
                <span className="dash-kpi-d">{plural(x?.puestos ?? 0, 'puesto', 'puestos')} · {plural(x?.ordenes ?? 0, 'orden', 'órdenes')} · {dinero(x?.mensual ?? 0)}/mes</span>
                <span className="cp3-ir">Ver en Contratos</span>
              </button>
            );
          })}
        </KpiFila>
      </SeccionCP>

      <SeccionCP titulo="Dónde y cuántos" texto={<>Órdenes vigentes al {corte} y puestos de esas órdenes.<AyudaTermino termino="Puestos de contratos vigentes" texto="Solo los puestos de órdenes que están en servicio en esa fecha. «Documentos por provincia» cuenta además los de órdenes sin fechas o por empezar, por eso allí sale un número mayor." /></>}>
        {/* Sin huecos (2026-12-29): «Armas» tiene 2 o 3 filas y al lado de la tabla por región dejaba media tarjeta en blanco.
            Las dos van una debajo de otra a ancho completo, cada una a su alto (mismo orden que antes). */}
        <div className="dash-pila">
          <Tarjeta titulo="Por región" hint="Clic en una región para ver sus órdenes." accion={<BotonIr onClick={() => vig(todas, 'Todas las regiones')}>Ver en Contratos</BotonIr>}>
            {s.porRegion.length === 0 ? <SinDatos texto="Sin órdenes vigentes." /> : (
              <div className="cp3-tabla-caja">
              <table className="cp3-tabla">
                <thead><tr><th>Región</th><th className="der"><Rotulo largo="Órdenes" corto="Órd." /></th><th className="der"><Rotulo largo="Puestos" corto="Ptos." /></th><th className="der"><Rotulo largo="Valor mensual" corto="$ mensual" /></th><th className="cp3-col-pct" style={{ width: '26%' }}>% puestos</th></tr></thead>
                <tbody>
                  {s.porRegion.map((r) => (
                    <tr key={r.region} className="cp3-fila-clic" onClick={() => vig(r.ids, r.etiqueta)} title={`Ver las órdenes de ${r.etiqueta}`}>
                      <td><i style={{ background: COLOR_REGION[r.region] }} /><span className="cp3-link">{r.etiqueta}</span></td>
                      <td className="der">{r.ordenes}</td>
                      <td className="der"><strong>{r.puestos}</strong></td>
                      <td className="der">{dinero(r.mensual)}</td>
                      <td className="cp3-pct cp3-col-pct"><span className="cp3-barrita" style={{ width: `${Math.max(2, (r.puestos / Math.max(1, s.puestos)) * 80)}px`, background: COLOR_REGION[r.region] }} />{s.puestos ? Math.round((r.puestos / s.puestos) * 1000) / 10 : 0}%</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td>Total</td><td className="der">{s.ordenes}</td><td className="der">{s.puestos}</td><td className="der">{dinero(s.mensual)}</td><td className="cp3-col-pct">100%</td></tr></tfoot>
              </table>
              </div>
            )}
          </Tarjeta>
          <Tarjeta titulo="Armas de las órdenes" hint="Armas de Operaciones asignadas a los puestos de las órdenes vigentes.">
            {s.armas.length === 0 ? <SinDatos texto="Ninguna orden vigente tiene armas asignadas en el inventario." /> : (
              <RankingCP filas={s.armas.map((a) => ({ clave: a.clave, etiqueta: a.etiqueta, valor: a.total, texto: String(a.total), nota: plural(a.ordenes, 'orden', 'órdenes') }))} color="#4a5568" />
            )}
          </Tarjeta>
        </div>
      </SeccionCP>

      <SeccionCP titulo="Mes a mes" texto="$ de cada mes por región.">
        <Tarjeta titulo={`$ del mes por región · ${anio}`} hint="Clic en un mes para verlo." accion={<BotonIr onClick={() => nav.tab('ordenes', { ancla: 'sec-entidades' })}>Ver por región</BotonIr>}>
          <ColumnasApiladas
            etiquetas={inf.serie.map((p) => mesEje(p.mes, anio))}
            series={regs.map((r) => ({ clave: r, nombre: ETQ_REGION[r], color: COLOR_REGION[r], valores: inf.serie.map((p) => p.porRegion?.[r]?.prorrateado ?? 0) }))}
            estimado={inf.enCurso ? inf.serie.length - 1 : undefined} aria="$ del mes por región, mes a mes"
            onClick={(i) => nav.tab('ordenes', { mes: inf.serie[i].mes, ancla: 'sec-entidades' })}
          />
        </Tarjeta>
      </SeccionCP>

      <div className="cp3-grid cp3-grid--12">
        <Tarjeta titulo="Puestos por provincia" hint={`Vigentes al ${corte}. Clic para ver las órdenes.`} accion={<BotonIr onClick={() => vig(todas, 'Todas las provincias')}>Ver en Contratos</BotonIr>}>
          <RankingCP filas={s.porProvincia.map((p) => ({ clave: p.provincia, etiqueta: p.provincia, valor: p.puestos, texto: String(p.puestos), pct: s.puestos ? Math.round((p.puestos / s.puestos) * 1000) / 10 : 0, nota: plural(p.ordenes, 'orden', 'órdenes') }))} limite={7}
            onClick={(f) => { const p = s.porProvincia.find((x) => x.provincia === f.clave); if (p) vig(p.ids, p.provincia); }} />
        </Tarjeta>
        <Tarjeta titulo="Puestos vigentes mes a mes" hint={`Al cierre de cada mes (${soloMes(inf.mes).toLowerCase()}: al ${corte}). Clic en un mes.`}
          accion={<BotonIr onClick={() => vig(todas, 'Puestos')}>Ver en Contratos</BotonIr>}>
          <ColumnasMes columnas={inf.serieVigentes.map((x) => ({ clave: x.mes, etiqueta: mesEje(x.mes, anio), valor: x.puestos, nota: plural(x.ordenes, 'orden', 'órd.'), detalle: plural(x.ordenes, 'orden', 'órdenes') }))} unidad="num" color={AZUL} aria="Puestos vigentes al cierre de cada mes" alto={260} resaltar={inf.mes}
            onClick={(c) => nav.tab('puestos', { mes: c.clave })} />
        </Tarjeta>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Entidades (respeta Mes, Tipo y Región)

const DATOS_DE_CONTRATO = ['Número del contrato', 'Fechas del contrato', 'Valor del contrato', 'Administrador del contrato'];

export function TabEntidades({ inf, data, nav }: { inf: InformeEconomista; data: DashboardCP | null; nav: NavCP }) {
  const { canWrite } = usePerm();
  const puedeEditar = canWrite('CONTRATACION_PUBLICA');
  const r = inf.resumenMes;
  const ant = inf.anterior;
  const mesTxt = soloMes(inf.mes).toLowerCase();
  const info = inf.entidadesInfo;
  const activos = r.activos;
  const idsEnt = entidadesDe(activos);
  const pub = idsEnt.filter((id) => (info[id]?.tipo ?? 'PUBLICA') !== 'PRIVADA');
  const priv = idsEnt.filter((id) => info[id]?.tipo === 'PRIVADA');
  const totalEntidades = data?.kpis.entidades ?? null;
  const archivadas = data?.kpis.entidadesArchivadas ?? 0;

  // Mapa: entidades, órdenes, puestos y $ del mes por provincia del servicio, con los nombres para el cuadro del ratón.
  const provincias: (ProvinciaMapa & { idsEntidades: number[] })[] = useMemo(() => {
    const m = new Map<string, { ent: Map<number, string>; ordenes: number; puestos: number; valor: number }>();
    for (const a of activos) {
      if (!a.provincia) continue;
      const p = m.get(a.provincia) ?? { ent: new Map(), ordenes: 0, puestos: 0, valor: 0 };
      p.ent.set(a.entidadId, a.entidad);
      p.ordenes++;
      p.puestos += a.puestos;
      p.valor += a.prorrateado;
      m.set(a.provincia, p);
    }
    return [...m.entries()].map(([provincia, p]) => {
      const ids = [...p.ent.keys()];
      const detalle = ids.map((id) => {
        const suyas = activos.filter((a) => a.entidadId === id && a.provincia === provincia);
        return { id, nombre: p.ent.get(id)!, puestos: suyas.reduce((s, a) => s + a.puestos, 0), valor: Math.round(suyas.reduce((s, a) => s + a.prorrateado, 0) * 100) / 100 };
      });
      return {
        detalle, provincia, entidades: ids.length, ordenes: p.ordenes, puestos: p.puestos, valor: Math.round(p.valor * 100) / 100,
        publicas: ids.filter((id) => info[id]?.tipo !== 'PRIVADA').length, privadas: ids.filter((id) => info[id]?.tipo === 'PRIVADA').length,
        nombres: [...p.ent.values()].sort((a, b) => a.localeCompare(b, 'es')), idsEntidades: ids,
      };
    });
  }, [activos, info]);
  const sinProvincia = entidadesDe(activos.filter((a) => !a.provincia)).length;

  // Sector de las entidades con servicio en el mes.
  const sectores = useMemo(() => {
    const m = new Map<string, number[]>();
    for (const id of idsEnt) {
      const s = info[id]?.sector || 'Sin sector';
      m.set(s, [...(m.get(s) ?? []), id]);
    }
    return [...m.entries()].map(([sector, ids]) => ({ sector, ids })).sort((a, b) => b.ids.length - a.ids.length);
  }, [idsEnt, info]);
  const sinSector = sectores.find((x) => x.sector === 'Sin sector')?.ids.length ?? 0;
  const conSector = sectores.filter((x) => x.sector !== 'Sin sector');

  // Con una región elegida, la tabla baja a provincias de esa región.
  const filasProvincia = useMemo(() => {
    const m = new Map<string, { ids: number[]; ent: Set<number>; puestos: number; valor: number }>();
    for (const a of activos) {
      const k = a.provincia ?? 'Sin provincia';
      const p = m.get(k) ?? { ids: [], ent: new Set<number>(), puestos: 0, valor: 0 };
      p.ids.push(a.id);
      p.ent.add(a.entidadId);
      p.puestos += a.puestos;
      p.valor += a.prorrateado;
      m.set(k, p);
    }
    return [...m.entries()].map(([prov, p]) => ({
      region: prov, etiqueta: prov, contratos: p.ids.length, entidades: p.ent.size, puestos: p.puestos, mensual: 0,
      prorrateado: Math.round(p.valor * 100) / 100, pct: r.prorrateado ? Math.round((p.valor / r.prorrateado) * 1000) / 10 : 0, ids: p.ids,
    })).sort((a, b) => b.prorrateado - a.prorrateado);
  }, [activos, r.prorrateado]);
  const sumaEnt = r.porRegion.reduce((s, x) => s + x.entidades, 0);
  // Clientes que empezaron o dejaron de tener servicio frente al mes anterior.
  const antIds = new Set(ant.lista.map((x) => x.entidadId));
  const nombreDe = new Map(activos.map((a) => [a.entidadId, a.entidad]));
  const nuevas = idsEnt.filter((id) => !antIds.has(id)).map((id) => ({ id, nombre: nombreDe.get(id) ?? '' }));
  const sinServicio = ant.lista.filter((x) => !idsEnt.includes(x.entidadId)).map((x) => ({ id: x.entidadId, nombre: x.entidad }));
  const valorPub = activos.filter((a) => a.tipoEntidad !== 'PRIVADA').reduce((s, a) => s + a.prorrateado, 0);
  const valorPriv = activos.filter((a) => a.tipoEntidad === 'PRIVADA').reduce((s, a) => s + a.prorrateado, 0);
  const verEntidades = (ids: number[], que: string) => nav.entidades(ids, queFiltros(nav, que));
  const verOrdenes = (ids: number[], que: string) => nav.contratos(ids, queFiltros(nav, que));
  const varEnt = ant.entidades ? ((r.entidades - ant.entidades) / ant.entidades) * 100 : null;
  // Una sola cuenta para el $ del mes (2026-12-22): sin región elegida es la misma de «Facturación de …» del Resumen y del total de la tabla por región
  // (contra lo facturado el mes anterior), para que el mismo monto no muestre dos variaciones distintas en el mismo Dashboard.
  const varVal = !nav.region && inf.kpis.mes.facturado != null
    ? inf.kpis.mes.variacionPct
    : ant.prorrateado ? ((r.prorrateado - ant.prorrateado) / ant.prorrateado) * 100 : null;
  const previo = mesAbrev(ant.mes);

  return (
    <div className="dash-pila">
      <KpiFila className="cp3-kpis dash-kpis--cuatro">
        <button type="button" className="dash-kpi" onClick={() => verEntidades(idsEnt, 'Con servicio')}>
          <span className="dash-kpi-t">Entidades con servicio en {mesTxt}</span>
          <span className="dash-kpi-v">{r.entidades}</span>
          <span className="dash-kpi-d">{totalEntidades != null ? `de ${totalEntidades} registradas${archivadas > 0 ? ` (sin contar ${archivadas} ${archivadas === 1 ? 'archivada' : 'archivadas'})` : ''}${varEnt != null ? ' · ' : ''}` : ''}<Variacion pct={varEnt} contra={previo} /></span>
          <span className="cp3-ir">Ver en Entidades</span>
        </button>
        <button type="button" className="dash-kpi" onClick={() => verOrdenes(activos.map((a) => a.id), 'Con servicio')}>
          <span className="dash-kpi-t">Órdenes con servicio</span>
          <span className="dash-kpi-v">{r.contratos}</span>
          <span className="dash-kpi-d">{ant.contratos} en {previo}</span>
          <span className="cp3-ir">Ver en Contratos</span>
        </button>
        <button type="button" className="dash-kpi" onClick={() => nav.tab('puestos')}>
          <span className="dash-kpi-t">Puestos de esas órdenes</span>
          <span className="dash-kpi-v">{r.puestos}</span>
          <span className="dash-kpi-d">{ant.puestos} en {previo}</span>
          <span className="cp3-ir">Ver puestos</span>
        </button>
        <button type="button" className="dash-kpi" onClick={() => nav.tab('facturacion')}>
          <span className="dash-kpi-t">$ del mes por órdenes{inf.enCurso ? ` (proyección al ${diaMes(inf.corte)})` : ''}</span>
          <span className="dash-kpi-v">{dinero(r.prorrateado)}</span>
          <span className="dash-kpi-d"><Variacion pct={varVal} contra={previo} /></span>
          <span className="cp3-ir">Ver facturación</span>
        </button>
      </KpiFila>

      {/* 1 : 1,4 (2026-12-29, «sin huecos»): la tabla por región es corta y cabe angosta; las entidades, con más ancho, no parten
          el nombre en dos líneas. Con 5 filas + «Ver todas» las dos tarjetas miden parecido. */}
      <div className="cp3-grid cp3-grid--12">
        {nav.region ? (
          <Tarjeta titulo={`${ETQ_REGION[nav.region]} por provincia · ${mesTxt}`} hint="Clic en una provincia para ver sus órdenes."
            accion={<BotonIr onClick={() => nav.tab('ordenes', { region: '', ancla: 'sec-entidades' })}>Todas las regiones</BotonIr>}>
            <TablaRegiones filas={filasProvincia} primera="Provincia"
              total={{ entidades: r.entidades, contratos: r.contratos, puestos: r.puestos, prorrateado: r.prorrateado }}
              onRegion={(prov) => { const f = filasProvincia.find((x) => x.region === prov); if (f) verOrdenes(f.ids, prov); }} />
            <p className="cp3-pie">{ETQ_REGION[nav.region]} en {mesAbrev(ant.mes)}: {plural(ant.entidades, 'entidad', 'entidades')}, {plural(ant.contratos, 'orden', 'órdenes')}, {dinero(ant.prorrateado)}.</p>
          </Tarjeta>
        ) : (
          <Tarjeta titulo={`Por región · ${mesTxt}`} hint="Clic en una región para filtrar todo el Dashboard."
            accion={<BotonIr onClick={() => verOrdenes(activos.map((a) => a.id), 'Con servicio')}>Ver en Contratos</BotonIr>}>
            <TablaRegiones filas={r.porRegion} anterior={ant.porRegion} mesAnterior={ant.mes} variacionTotal={inf.kpis.mes.facturado == null ? null : inf.kpis.mes.variacionPct}
              total={{ entidades: r.entidades, contratos: r.contratos, puestos: r.puestos, prorrateado: r.prorrateado }}
              onRegion={(reg) => nav.tab('ordenes', { region: reg, ancla: 'sec-entidades' })} />
            {sumaEnt > r.entidades && <p className="cp3-pie">Una entidad con órdenes en dos regiones cuenta en las dos.</p>}
          </Tarjeta>
        )}
        <Tarjeta titulo={`Principales entidades · ${mesTxt}`} hint={inf.concentracion.filas.length >= 3 ? fraseTop3(mesTxt, inf.entidadesMes, inf.concentracion.top3Pct) : undefined}
          accion={<BotonIr onClick={() => verEntidades(idsEnt, 'Con servicio')}>Ver en Entidades</BotonIr>}>
          <RankingCP filas={inf.entidadesMes.map((e) => ({ clave: e.entidadId, etiqueta: e.entidad, valor: e.prorrateado, texto: dinero(e.prorrateado), pct: e.pct, nota: e.ordenes > 1 ? `${e.ordenes} órdenes` : undefined }))}
            limite={5} onClick={(f) => verOrdenes(activos.filter((a) => a.entidadId === Number(f.clave)).map((a) => a.id), f.etiqueta)} vacio="Sin entidades con servicio en este mes." />
        </Tarjeta>
      </div>

      <Tarjeta titulo={`Presencia por provincia · ${mesTxt}`} hint="Con la flecha ves qué entidades hay en cada provincia y cuánto dan; clic en la provincia para abrirlas en Entidades."
        accion={<BotonIr onClick={() => verEntidades(idsEnt, 'Con servicio')}>Ver en Entidades</BotonIr>}>
        {provincias.length === 0 ? <SinDatos texto="Ninguna orden con servicio en este mes tiene provincia." /> : (
          <MapaProvinciasCP provincias={provincias} etiquetaValor="del mes"
            onEntidad={(id) => nav.ruta(`/contratacion-publica/entidades/${id}`)}
            onElegir={(prov) => { const p = provincias.find((x) => x.provincia === prov); if (p) verEntidades(p.idsEntidades, `${prov} · con servicio`); }} />
        )}
        {sinProvincia > 0 && <p className="cp3-pie">{plural(sinProvincia, 'entidad', 'entidades')} sin provincia no salen en el mapa.</p>}
      </Tarjeta>

      <div className="cp3-grid cp3-grid--2">
        <Tarjeta titulo={`Por sector · ${mesTxt}`} hint="Entidades con servicio de cada sector. Clic para verlas."
          accion={<BotonIr onClick={() => verEntidades(idsEnt, 'Con servicio')}>Ver en Entidades</BotonIr>}>
          <RankingCP filas={conSector.map((x) => ({ clave: x.sector, etiqueta: x.sector, valor: x.ids.length, texto: String(x.ids.length), pct: idsEnt.length ? Math.round((x.ids.length / idsEnt.length) * 1000) / 10 : 0 }))} limite={5}
            onClick={(f) => { const x = sectores.find((s) => s.sector === f.clave); if (x) verEntidades(x.ids, `Sector ${x.sector}`); }}
            pie={sinSector > 0 ? <button type="button" className="cp3-link" onClick={() => verEntidades(sectores.find((s) => s.sector === 'Sin sector')!.ids, 'Sin sector')}>{plural(sinSector, 'entidad', 'entidades')} sin sector</button> : undefined}
            vacio="Ninguna entidad con servicio tiene sector." />
        </Tarjeta>
        <Tarjeta titulo={`Clientes que entran y salen · ${mesTxt}`} hint={`Entidades con servicio en ${soloMes(inf.mes).toLowerCase()} frente a ${soloMes(ant.mes).toLowerCase()}. Clic para verlas.`}
          accion={<BotonIr onClick={() => verEntidades([...nuevas, ...sinServicio].map((x) => x.id), `Entran o salen vs. ${mesAbrev(ant.mes)}`)}>Ver en Entidades</BotonIr>}>
          {pub.length > 0 && priv.length > 0 ? (
            <Reparto formato={dinero} partes={[
              { clave: 'pub', etiqueta: 'Públicas', valor: valorPub, color: AZUL, extra: plural(pub.length, 'entidad', 'entidades') },
              { clave: 'pri', etiqueta: 'Privadas', valor: valorPriv, color: '#4a5568', extra: plural(priv.length, 'entidad', 'entidades') },
            ]} />
          ) : idsEnt.length > 0 && (
            <p className="cp3-resumen-linea">Todas {priv.length ? 'privadas' : 'públicas'}: <b>{plural(idsEnt.length, 'entidad', 'entidades')}</b> · <b>{dinero(valorPub + valorPriv)}</b></p>
          )}
          <div className="cp3-entran">
            <div>
              <h4 className="cp3-subtitulo"><span className="cp3-sube">▲</span> Nuevas este mes: {nuevas.length}</h4>
              {nuevas.length === 0 ? <p className="cp3-vacio">Ninguna.</p> : (
                <ul className="cp3-lista">{nuevas.slice(0, 5).map((x) => <li key={x.id}><button type="button" className="cp3-lista-et cp3-link" title={x.nombre} onClick={() => verOrdenes(activos.filter((a) => a.entidadId === x.id).map((a) => a.id), x.nombre)}>{x.nombre}</button></li>)}</ul>
              )}
              {nuevas.length > 5 && <button type="button" className="cp3-link" style={{ fontSize: '0.78rem' }} onClick={() => verEntidades(nuevas.map((x) => x.id), `Empiezan vs. ${mesAbrev(ant.mes)}`)}>y {nuevas.length - 5} más</button>}
            </div>
            <div>
              <h4 className="cp3-subtitulo"><span className="cp3-baja">▼</span> Dejan de tener servicio: {sinServicio.length}</h4>
              {sinServicio.length === 0 ? <p className="cp3-vacio">Ninguna.</p> : (
                <ul className="cp3-lista">{sinServicio.slice(0, 5).map((x) => <li key={x.id}><button type="button" className="cp3-lista-et cp3-link" title={x.nombre} onClick={() => nav.ruta(`/contratacion-publica/entidades/${x.id}`)}>{x.nombre}</button></li>)}</ul>
              )}
              {sinServicio.length > 5 && <button type="button" className="cp3-link" style={{ fontSize: '0.78rem' }} onClick={() => verEntidades(sinServicio.map((x) => x.id), `Sin servicio vs. ${mesAbrev(ant.mes)}`)}>y {sinServicio.length - 5} más</button>}
            </div>
          </div>
        </Tarjeta>
      </div>

      <details className="cp3-plegable">
        <summary>Datos por completar <span className="cp3-hoy" title="Es la ficha de cada entidad hoy: no cambia con el mes">Hoy</span> <span>{!data ? 'Cargando...' : data.datosPorCompletar.length === 0 ? 'todo completo' : `${plural(data.datosPorCompletar.length, 'entidad', 'entidades')} con algún dato pendiente`}</span></summary>
        <div className="cp3-plegable-cuerpo">
          {!data ? <SinDatos texto="Cargando..." /> : data.datosPorCompletar.length === 0 ? <SinDatos texto="Todas las entidades tienen sus datos completos." /> : (
            <>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>
                <BotonIr onClick={() => nav.entidades(data.datosPorCompletar.map((f) => f.entidadId), 'Con datos por completar')}>Ver en Entidades</BotonIr>
              </div>
              <div className="tasks-table-wrapper">
                <table className="tasks-table">
                  <thead><tr><th>Entidad</th><th>Tipo</th><th>Le falta</th>{puedeEditar && <th className="col-acciones col-acciones--ancha"><span className="visually-hidden">Acciones</span></th>}</tr></thead>
                  <tbody>
                    {data.datosPorCompletar.map((f) => {
                      const deEntidad = f.faltan.filter((x) => !DATOS_DE_CONTRATO.includes(x) && x !== 'Contrato');
                      const deContrato = f.faltan.filter((x) => DATOS_DE_CONTRATO.includes(x));
                      const primero = deEntidad.length > 0 || !f.contratoId ? 'entidad' : 'contrato';
                      return (
                        <tr key={f.entidadId}>
                          <td><span className="truncate" title={f.nombre}>{f.nombre}</span></td>
                          <td><ChipTipoEntidad tipo={f.tipo} /></td>
                          <td>{f.faltan.join(', ')}</td>
                          {puedeEditar && (
                            <td className="col-acciones col-acciones--ancha">
                              <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                                <button type="button" className="btn-secondary cp3-boton-ir" onClick={() => nav.ruta(primero === 'entidad' ? `/contratacion-publica/entidades?editar=${f.entidadId}` : `/contratacion-publica/contratos/${f.contratoId}?editar=1`)}>Completar</button>
                                {deContrato.length > 0 && f.contratoId && primero === 'entidad' && <RowActionsMenu actions={[{ label: 'Completar el contrato', onClick: () => nav.ruta(`/contratacion-publica/contratos/${f.contratoId}?editar=1`) }]} />}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------- Entregas (con el mismo Mes del informe)

export function TabEntregas({ data, nav }: { data: DashboardCP; nav: NavCP }) {
  const e = data.entregas;
  const op = data.operaciones;
  const mes = nav.mes;
  const vacio = e.total === 0 && (!op || (op.bitacoras.total === 0 && op.faltas.total === 0 && op.faltas.visitas === 0));
  // Los enlaces solo salen si la persona puede abrir a dónde llevan.
  const { canView, canWrite } = usePerm();
  const verOperaciones = canView('OPERACIONES');
  const verAtrasados = canWrite('CONTRATACION_PUBLICA') && e.atrasadas > 0
    ? (entidadId?: number) => nav.ruta(`/contratacion-publica/documentos?pestana=por-aprobar&atrasados=${mes}${entidadId === undefined ? '' : `&de=${entidadId}`}`)
    : null;
  const documentos = (
    <>
      <span className="dash-kpi-t">Documentos del mes</span>
      <span className="dash-kpi-v">{e.total}</span>
      <span className="dash-kpi-d">{e.aTiempo} a tiempo · {e.atrasadas} atrasados · {e.rechazadas} rechazados · {e.pendientes} pendientes</span>
    </>
  );
  if (vacio) {
    return (
      <Tarjeta titulo={`Entregas de ${soloMes(mes).toLowerCase()}`} accion={<BotonIr onClick={() => nav.ruta('/contratacion-publica/entidades')}>Ver entidades</BotonIr>}>
        <SinDatos texto={`Sin documentos con fecha límite, bitácoras ni faltas en ${nombreMes(mes).toLowerCase()}.`} />
      </Tarjeta>
    );
  }
  return (
    <div className="dash-pila">
      <KpiFila className="cp3-kpis">
        {verAtrasados ? (
          <button type="button" className="dash-kpi dash-kpi--rojo" onClick={() => verAtrasados()} title="Ver los atrasados del mes">
            {documentos}
            <span className="cp3-ir">Ver atrasados</span>
          </button>
        ) : <div className={`dash-kpi${e.atrasadas > 0 ? ' dash-kpi--rojo' : ''}`}>{documentos}</div>}
        {op && <div className="dash-kpi"><span className="dash-kpi-t">Bitácoras</span><span className="dash-kpi-v">{op.bitacoras.total}</span><span className="dash-kpi-d">{op.bitacoras.conErrores} con errores · {op.bitacoras.hallazgosAbiertos} hallazgos abiertos</span></div>}
        {op && <div className="dash-kpi"><span className="dash-kpi-t">Faltas</span><span className="dash-kpi-v">{op.faltas.total}</span><span className="dash-kpi-d">{op.faltas.sinCubrir} sin cubrir</span></div>}
        {op && <div className="dash-kpi"><span className="dash-kpi-t">Visitas de supervisión</span><span className="dash-kpi-v">{op.faltas.visitas}</span><span className="dash-kpi-d">Del periodo elegido</span></div>}
      </KpiFila>
      {/* Sin huecos (2026-12-29): tres listas cortas de largo distinto dejaban tarjetas medio vacías. Atrasos y Bitácoras se
          apilan en la mitad izquierda y Faltas (con su texto de ayuda) va a la derecha: las dos mitades miden parecido. */}
      <div className={op ? 'dash-cols dash-cols--mitades' : ''}>
        <div className="dash-col">
        <Tarjeta titulo="Atrasos por entidad" accion={verAtrasados ? <BotonIr onClick={() => verAtrasados()}>Ver atrasados</BotonIr> : <BotonIr onClick={() => nav.entidades(e.porEntidad.filter((x) => x.total > 0).map((x) => x.entidadId), queFiltros(nav, 'Con documentos'))}>Ver en Entidades</BotonIr>}>
          <RankingCP filas={[
              ...e.porEntidad.filter((x) => x.total > 0).map((x) => ({ clave: x.entidadId, etiqueta: x.nombre, valor: x.atrasadas, texto: `${plural(x.atrasadas, 'atrasado', 'atrasados')} de ${x.total}`, total: x.total })),
              // Pedidos generales y de procesos por participar: una sola fila discreta, sin entrar a la ficha de ninguna entidad.
              ...(e.otras ? [{ clave: 0, etiqueta: 'Otros (generales y procesos)', valor: e.otras.atrasadas, texto: `${plural(e.otras.atrasadas, 'atrasado', 'atrasados')} de ${e.otras.total}`, total: e.otras.total, color: '#a0aec0' }] : []),
            ].sort((a, b) => b.valor - a.valor || b.total - a.total)} color={ROJO} vacio="Sin documentos en el mes."
            onClick={(f) => (verAtrasados && f.valor > 0 ? verAtrasados(Number(f.clave)) : nav.ruta(f.clave === 0 ? '/contratacion-publica/mis-documentos' : `/contratacion-publica/entidades/${f.clave}?vista=solicitudes`))} />
        </Tarjeta>
        {op && (
          <Tarjeta titulo="Bitácoras por entidad" accion={verOperaciones ? <BotonIr onClick={() => nav.ruta('/operaciones/bitacoras')}>Ver bitácoras</BotonIr> : undefined}>
            <RankingCP filas={op.bitacoras.porEntidad.map((x) => ({ clave: x.entidadId, etiqueta: x.nombre, valor: x.hojas, texto: `${x.hojas} hojas`, nota: x.hallazgosAbiertos ? `${x.hallazgosAbiertos} abiertos` : undefined }))} vacio="Sin bitácoras en el mes." />
          </Tarjeta>
        )}
        </div>
        {op && (
          <Tarjeta titulo="Faltas por entidad" hint={verOperaciones && op.faltas.porEntidad.length ? 'Clic en una entidad para ver sus contratos y sus faltas de los últimos 30 días.' : undefined}
            accion={verOperaciones ? <BotonIr onClick={() => nav.ruta('/operaciones/supervision')}>Ver supervisión</BotonIr> : undefined}>
            <RankingCP filas={op.faltas.porEntidad.map((x) => ({ clave: x.entidadId, etiqueta: x.nombre, valor: x.faltas, texto: `${x.faltas}`, nota: x.sinCubrir ? `${x.sinCubrir} sin cubrir` : undefined }))} color={AMBAR} vacio="Sin faltas en el mes."
              onClick={verOperaciones ? (f) => {
                const x = op.faltas.porEntidad.find((p) => p.entidadId === Number(f.clave));
                if (x?.contratoIds?.length) nav.ruta(`/operaciones/contratos?ids=${x.contratoIds.join(',')}&col=faltas&que=${encodeURIComponent(`Contratos de ${x.nombre}`)}`);
              } : undefined} />
          </Tarjeta>
        )}
      </div>
    </div>
  );
}
