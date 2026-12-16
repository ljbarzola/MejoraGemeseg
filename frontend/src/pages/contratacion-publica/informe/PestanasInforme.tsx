import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import ColumnPickerMenu from '../../../components/common/ColumnPickerMenu';
import RowActionsMenu from '../../../components/common/RowActionsMenu';
import { Contador, KpiFila, SinDatos, Tarjeta, dinero } from '../../../components/ventas/dashboard/DashboardBits';
import TablaFiltrable, { type ColumnaTabla } from '../../../components/contratacion-publica/TablaFiltrable';
import { ColumnasApiladas, ColumnasMes, EvolucionCartera, RankingCP, Reparto, SeccionCP, compactoUsd } from '../../../components/contratacion-publica/GraficosCP';
import { useColumnPreferences } from '../../../hooks/useColumnPreferences';
import { usePerm } from '../../../contexts/PermissionsContext';
import type { DashboardCP, InformeEconomista } from '../../../services/contratacion-publica.service';
import { AMBAR, AZUL, COLOR_REGION, ETQ_REGION, GRIS, ROJO, diaMes, mesAbrev, mesEje, nombreMes, plural, soloMes } from './informeComun';
import { COLS_ACTIVAS, COLS_CUR, COLS_ORDENES, COLS_PROYECCION, COLUMNAS_ORDENES, ORDENES_VISIBLES } from './informeTablas';
import { TablaRegiones, columnasFacturacion } from './ResumenInforme';

// Pestañas del informe dentro del Dashboard de Contratación Pública (v3, 2026-12-15). Cada tema una vez, con su gráfico según el dato
// y sus cifras a la vista. Medidas, dichas en el título: «$ del mes» (prorrateado por días), «vigentes al DD/MM» (órdenes y puestos
// el día de corte), «valor mensual» (lo que factura una orden en un mes completo). El valor total del contrato no se usa aquí.

const btnPeq = { padding: '4px 10px', fontSize: '0.78rem', whiteSpace: 'nowrap', flexShrink: 0 } as const;

// ---------------------------------------------------------------- Facturación

export function TabFacturacion({ inf }: { inf: InformeEconomista }) {
  const va = inf.kpis.ventasAnio;
  const c = inf.conciliacion;
  const anio = inf.mes.slice(0, 4);
  type FilaM = InformeEconomista['matriz']['filas'][number];
  const columnasMatriz: ColumnaTabla<FilaM>[] = useMemo(() => [
    { key: 'entidad', etiqueta: 'Entidad', filtro: { tipo: 'texto', getValue: (f) => f.entidad }, celda: (f) => <span className="truncate" title={f.entidad}>{f.entidad}</span>, ancho: 170 },
    { key: 'region', etiqueta: 'Región', filtro: { tipo: 'valores', getValues: (f) => { const r = f.region ?? 'SIN_REGION'; return { valor: r, etiqueta: ETQ_REGION[r] ?? r }; } }, celda: (f) => ETQ_REGION[f.region ?? 'SIN_REGION'] },
    ...inf.matriz.meses.map((m) => ({
      key: m, etiqueta: `${soloMes(m).slice(0, 3)}${inf.enCurso && m === inf.mes ? ' est.' : ''}`, derecha: true,
      filtro: { tipo: 'numero' as const, getValue: (f: FilaM) => f.celdas[m]?.monto ?? null },
      celda: (f: FilaM) => { const x = f.celdas[m]; return x ? <span title={`${nombreMes(m)}: ${dinero(x.monto)}${x.parcial ? ' (orden por días)' : ''}`} className={x.parcial ? 'cp3-parcial' : undefined}>{compactoUsd(x.monto)}</span> : <span style={{ color: '#cbd5e0' }}>·</span>; },
    })),
    { key: 'total', etiqueta: 'Total', filtro: { tipo: 'numero', getValue: (f) => f.total }, celda: (f) => <strong>{dinero(f.total)}</strong>, derecha: true },
  ], [inf.matriz.meses]);

  return (
    <div className="dash-pila">
      <Tarjeta titulo={`Facturación mes a mes · ${anio}`} hint={`Debajo de cada mes, la variación frente al anterior.${va.estimado ? ` ${soloMes(va.estimado.mes)}: estimado con las órdenes al ${diaMes(inf.corte)}.` : ''}`}>
        <ColumnasMes columnas={columnasFacturacion(inf).map((x, i, arr) => { const p = arr[i - 1]?.valor; const d = p ? ((x.valor - p) / p) * 100 : null; return { ...x, nota: `${x.estimado ? 'est. ' : ''}${d == null ? '' : `${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}%`}`.trim() || undefined }; })} aria={`Facturación de ${anio} mes a mes`} alto={250} resaltar={inf.mes} promedio={va.meses > 1 ? { valor: va.promedio, texto: 'Promedio' } : null} />
        <p className="cp3-pie">
          Acumulado {va.desde && va.hasta ? `${mesAbrev(va.desde)}–${mesAbrev(va.hasta)}` : ''} <strong>{dinero(va.total)}</strong>
          {va.pico && <> · mejor mes {va.pico.mes.split(' ')[0].toLowerCase()} <strong>{dinero(va.pico.valor)}</strong></>}
          {va.estimado && <> · {soloMes(va.estimado.mes).toLowerCase()} estimado <strong>{dinero(va.estimado.valor)}</strong> (no sumado)</>}
          {c && <><br />Plataforma frente a lo facturado por el área ({mesAbrev(c.desde)}–{mesAbrev(c.hasta)}): diferencia <strong>{dinero(c.diferencia)}</strong> ({c.area ? ((c.diferencia / c.area) * 100).toFixed(2) : '0'}%).</>}
        </p>
      </Tarjeta>

      <Tarjeta titulo={`$ por entidad y mes · ${anio}`} hint={`Con asterisco: la orden empezó o terminó a mitad de mes.${inf.enCurso ? ` ${soloMes(inf.mes)} es estimado y está en el total.` : ""}`}>
        <TablaFiltrable filas={inf.matriz.filas} columnas={columnasMatriz} clave={(x) => x.entidad} vacio="Todavía no hay órdenes con fechas en este año." titulo="Facturación por entidad y mes" />
      </Tarjeta>

      <div id="entidades-activas">
        <Tarjeta titulo={`Órdenes con servicio en ${soloMes(inf.mes).toLowerCase()}`} hint={`${plural(inf.resumenMes.activos.length, 'orden', 'órdenes')} · ${dinero(inf.kpis.mes.prorrateado)} del mes.`}>
          <TablaFiltrable filas={inf.resumenMes.activos} columnas={COLS_ACTIVAS} clave={(x) => x.id} vacio="Sin órdenes con servicio en este mes." titulo="Órdenes del mes" />
        </Tarjeta>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Cartera y órdenes

export function TabCartera({ inf }: { inf: InformeEconomista }) {
  const navigate = useNavigate();
  const v = inf.kpis.vigencia;
  const ve = inf.vencimientos;
  const corte = diaMes(v.corte);
  const anio = inf.mes.slice(0, 4);
  const [todas, setTodas] = useState(false);
  const prefs = useColumnPreferences('cp-informe-ordenes', ORDENES_VISIBLES, { columnasBase: 1 });
  const visibles = useMemo(() => ['entidad', ...prefs.visible.filter((x) => COLUMNAS_ORDENES.some((c) => c.key === x && x !== 'entidad'))], [prefs.visible]);
  const lista = todas ? ve.lista : ve.lista.slice(0, 8);
  const p = inf.proyeccion;
  return (
    <div className="dash-pila">
      <KpiFila className="cp3-kpis">
        <Contador titulo={`Vigentes al ${corte}`} valor={v.vigentes.ordenes} color={GRIS} detalle={`${plural(v.vigentes.puestos, 'puesto', 'puestos')} · ${dinero(v.vigentes.mensual)}/mes`} />
        <Contador titulo="Por iniciar" valor={v.porIniciar.ordenes} color={GRIS} detalle={`${plural(v.porIniciar.puestos, 'puesto', 'puestos')} · ${dinero(v.porIniciar.mensual)}/mes`} />
        <div className={`dash-kpi${v.vencenEn30.ordenes > 0 ? ' dash-kpi--ambar' : ''}`}>
          <span className="dash-kpi-t">Vencen en 30 días</span>
          <span className="dash-kpi-v">{v.vencenEn30.ordenes}</span>
          <span className="dash-kpi-d">{dinero(v.vencenEn30.mensual)}/mes · en 90 días: {ve.en90.ordenes}</span>
        </div>
      </KpiFila>

      <div className="cp3-grid cp3-grid--12" id="vencen-pronto">
        <Tarjeta titulo="Vencimientos por mes" hint={`Valor mensual que se deja de facturar. ${soloMes(inf.mes)}: desde el ${corte}.`}>
          <ColumnasMes
            columnas={ve.meses.map((m) => ({ clave: m.mes, etiqueta: mesEje(m.mes, anio), valor: m.mensual, nota: plural(m.ordenes, 'orden', 'órdenes'), detalle: plural(m.puestos, 'puesto', 'puestos') }))}
            aria="Órdenes que vencen por mes" color={AMBAR} alto={250}
          />
          {ve.despues > 0 && <p className="cp3-pie">Después: {plural(ve.despues, 'orden', 'órdenes')}.</p>}
        </Tarjeta>
        <Tarjeta titulo={`Vencen en 90 días: ${ve.en90.ordenes} de ${ve.en90.de}`} hint="Renovarlas o cerrarlas a tiempo." accion={<button type="button" className="btn-secondary" style={btnPeq} onClick={() => navigate('/contratacion-publica/contratos')}>Contratos</button>}>
          {ve.lista.length === 0 ? <SinDatos texto="Ninguna orden vigente vence en 90 días." /> : (
            <>
              <ul className="cp3-lista">
                {lista.map((o) => (
                  <li key={o.id}>
                    <span className="cp3-lista-et" title={`${o.entidad} · ${o.numero}`}>{o.entidad} <small style={{ color: '#94a3b8' }}>{o.numero}</small></span>
                    <span className="cp3-lista-v">{dinero(o.mensual)}/mes</span>
                    <span className={`cp3-lista-d ${o.dias <= 30 ? 'cp3-d30' : 'cp3-d90'}`}>{o.dias === 0 ? 'hoy' : `${o.dias} días`} · {diaMes(o.fin)}</span>
                  </li>
                ))}
              </ul>
              {ve.lista.length > 8 && <button type="button" className="cp3-link" style={{ marginTop: 6, fontSize: '0.78rem' }} onClick={() => setTodas((x) => !x)}>{todas ? 'Ver menos' : `Ver las ${ve.lista.length}`}</button>}
            </>
          )}
        </Tarjeta>
      </div>

      <Tarjeta titulo="Órdenes mes a mes" hint={`Vigentes al cierre de cada mes (${soloMes(inf.mes).toLowerCase()}: al ${corte}).`}>
        <EvolucionCartera meses={inf.serie.map((s, i) => ({ clave: s.mes, etiqueta: mesEje(s.mes, anio), vigentes: inf.serieVigentes[i]?.ordenes ?? 0, inician: s.nuevos, terminan: s.finalizan, estimado: i === inf.serie.length - 1 && inf.enCurso }))} />
      </Tarjeta>

      <details className="cp3-plegable" id="proyeccion">
        <summary>Proyección de {p.etiqueta.toLowerCase()} <span>{dinero(p.prorrateado)} · {plural(p.ordenes, 'orden', 'órdenes')} · {plural(p.puestos, 'puesto', 'puestos')}</span></summary>
        <div className="cp3-plegable-cuerpo">
          <TablaFiltrable filas={p.filas} columnas={COLS_PROYECCION} clave={(x) => x.id} vacio="No hay órdenes que sigan en pie el mes siguiente." titulo="Proyección del mes siguiente" />
          <p className="cp3-pie">Mes completo {dinero(p.mensual)} · por días reales <strong>{dinero(p.prorrateado)}</strong> ({plural(p.parciales, 'orden', 'órdenes')} empiezan o terminan a mitad de mes).</p>
        </div>
      </details>

      <details className="cp3-plegable">
        <summary>Listado de órdenes <span>{plural(inf.ordenes.length, 'orden', 'órdenes')}, como el Excel del área</span></summary>
        <div className="cp3-plegable-cuerpo">
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginBottom: 6 }}>
            <ColumnPickerMenu columns={COLUMNAS_ORDENES.filter((c) => c.key !== 'entidad')} visible={prefs.visible} pinned={prefs.pinned} maxPinned={prefs.maxPinned} fixedLabel="Entidad" onApply={(keys, fijas) => prefs.set(keys, fijas)} />
          </div>
          <TablaFiltrable filas={inf.ordenes} columnas={COLS_ORDENES} visibles={visibles} clave={(x) => x.id} vacio="Todavía no hay órdenes cargadas." titulo="Listado de órdenes" />
        </div>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------- CUR y cobros

export function TabCur({ inf }: { inf: InformeEconomista }) {
  const k = inf.kpis.curAtrasados;
  const h = inf.curHistorial;
  const meses = inf.cur.reduce((s, c) => s + c.atrasados, 0);
  return (
    <div className="dash-pila">
      <KpiFila className="cp3-kpis">
        <Contador titulo="Órdenes sin CUR al día" valor={k.casos} color={GRIS} detalle={k.casos ? 'con comprobantes por emitir' : 'todo al día'} />
        <div className={`dash-kpi${k.casos > 0 ? ' dash-kpi--rojo' : ''}`}>
          <span className="dash-kpi-t">Valor por cobrar</span>
          <span className="dash-kpi-v">{dinero(k.valor)}</span>
          <span className="dash-kpi-d">meses sin CUR × valor mensual</span>
        </div>
        <Contador titulo="Meses sin CUR" valor={meses} color={GRIS} detalle="suma de todas las órdenes" />
      </KpiFila>
      <Tarjeta titulo="Órdenes con CUR atrasados" hint="CUR: comprobante para cobrar cada mes.">
        <TablaFiltrable filas={inf.cur} columnas={COLS_CUR} clave={(x) => x.id} vacio="Ninguna orden tiene CUR atrasados." titulo="CUR atrasados" />
      </Tarjeta>
      {h.length >= 2 && (
        <Tarjeta titulo="Valor por cobrar mes a mes">
          <ColumnasMes columnas={h.map((x) => ({ clave: x.mes, etiqueta: mesEje(x.mes), valor: x.valor, detalle: plural(x.casos, 'orden', 'órdenes') }))} color={ROJO} aria="Valor de CUR atrasados por mes" alto={200} />
        </Tarjeta>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Puestos y regiones

export function TabPuestos({ inf, data }: { inf: InformeEconomista; data: DashboardCP | null }) {
  const s = inf.servicio;
  const corte = diaMes(s.corte);
  const anio = inf.mes.slice(0, 4);
  const regs = ['COSTA', 'SIERRA', 'AMAZONIA', 'INSULAR', 'SIN_REGION'].filter((r) => inf.serie.some((p) => (p.porRegion?.[r]?.prorrateado ?? 0) > 0));
  const turnos = data?.turnos.tipos.filter((t) => t.guardias > 0) ?? [];
  return (
    <div className="dash-pila">
      <SeccionCP titulo="Dónde y cuántos" texto={`Órdenes y puestos vigentes al ${corte}.`}>
        <div className="cp3-grid cp3-grid--12">
          <Tarjeta titulo="Por región" hint={`$ del mes de ${soloMes(inf.mes).toLowerCase()}.`}>
            {s.porRegion.length === 0 ? <SinDatos texto="Sin órdenes vigentes." /> : <TablaRegiones inf={inf} />}
          </Tarjeta>
          <Tarjeta titulo={`${plural(s.puestos, 'puesto', 'puestos')} por horas del servicio`} hint="24 horas = día y noche, todos los días.">
            <RankingCP filas={s.porHoras.map((h) => ({ clave: h.horas, etiqueta: h.etiqueta, valor: h.puestos, texto: plural(h.puestos, 'puesto', 'puestos'), pct: s.puestos ? Math.round((h.puestos / s.puestos) * 1000) / 10 : 0, nota: plural(h.ordenes, 'orden', 'órdenes') }))} vacio="Sin puestos vigentes." />
            {s.armas.length > 0 && (
              <>
                <h4 className="cp3-subtitulo">Armas de esas órdenes</h4>
                <RankingCP filas={s.armas.map((a) => ({ clave: a.clave, etiqueta: a.etiqueta, valor: a.total, texto: String(a.total), nota: plural(a.ordenes, 'orden', 'órdenes') }))} color="#4a5568" />
              </>
            )}
            {turnos.length > 0 && (
              <p className="cp3-pie">Guardias según los horarios de Operaciones: {turnos.map((t) => `${t.etiqueta} ${t.guardias}`).join(' · ')} ({data!.turnos.guardias} en total; incluye contratos por completar).</p>
            )}
          </Tarjeta>
        </div>
      </SeccionCP>

      <SeccionCP titulo="Mes a mes" texto="$ de cada mes por región.">
        <Tarjeta titulo={`$ del mes por región · ${anio}`}>
          <ColumnasApiladas
            etiquetas={inf.serie.map((p) => mesEje(p.mes, anio))}
            series={regs.map((r) => ({ clave: r, nombre: ETQ_REGION[r], color: COLOR_REGION[r], valores: inf.serie.map((p) => p.porRegion?.[r]?.prorrateado ?? 0) }))}
            estimado={inf.enCurso ? inf.serie.length - 1 : undefined} aria="$ del mes por región, mes a mes"
          />
        </Tarjeta>
      </SeccionCP>

      <div className="cp3-grid cp3-grid--12">
        <Tarjeta titulo="Puestos por provincia" hint={`Vigentes al ${corte}.`}>
          <RankingCP filas={s.porProvincia.map((p) => ({ clave: p.provincia, etiqueta: p.provincia, valor: p.puestos, texto: String(p.puestos), pct: s.puestos ? Math.round((p.puestos / s.puestos) * 1000) / 10 : 0, nota: plural(p.ordenes, 'orden', 'órdenes') }))} limite={7} />
        </Tarjeta>
        <Tarjeta titulo="Puestos vigentes mes a mes" hint={`Al cierre de cada mes (${soloMes(inf.mes).toLowerCase()}: al ${corte}).`}>
          <ColumnasMes columnas={inf.serieVigentes.map((x) => ({ clave: x.mes, etiqueta: mesEje(x.mes, anio), valor: x.puestos, nota: plural(x.ordenes, 'orden', 'órd.'), detalle: plural(x.ordenes, 'orden', 'órdenes') }))} unidad="num" color={AZUL} aria="Puestos vigentes al cierre de cada mes" alto={260} resaltar={inf.mes} />
        </Tarjeta>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Entidades

const DATOS_DE_CONTRATO = ['Número del contrato', 'Fechas del contrato', 'Valor del contrato', 'Administrador del contrato'];

export function TabEntidades({ inf, data, tipo }: { inf: InformeEconomista | null; data: DashboardCP; tipo: string }) {
  const navigate = useNavigate();
  const { canWrite } = usePerm();
  const puedeEditar = canWrite('CONTRATACION_PUBLICA');
  const k = data.kpis;
  const sinSector = data.porSector.find((x) => x.sector === 'Sin sector')?.entidades ?? 0;
  const sectores = data.porSector.filter((x) => x.sector !== 'Sin sector' && x.entidades > 0).sort((a, b) => b.entidades - a.entidades);
  const prov = [...data.mapa.provincias].sort((a, b) => b.entidades - a.entidades);
  const c = inf?.concentracion;
  const irEntidad = (id: number) => navigate(`/contratacion-publica/entidades?editar=${id}`);
  const irContrato = (id: number) => navigate(`/contratacion-publica/contratos/${id}?editar=1`);
  const rango = c?.desde && c.hasta ? `${mesAbrev(c.desde)}–${mesAbrev(c.hasta)} ${c.hasta.slice(0, 4)}` : '';
  return (
    <div className="dash-pila">
      <p className="cp3-resumen-linea">
        <b>{k.entidades}</b> entidades{tipo === '' && <>: <b>{k.publicas}</b> públicas y <b>{k.privadas}</b> privadas</>} · <b>{k.conContratoVigente}</b> con contrato vigente hoy
      </p>

      <div className="cp3-grid cp3-grid--2">
        <Tarjeta titulo="Concentración de clientes" hint={c && c.filas.length >= 3 ? `Las 3 primeras suman el ${c.top3Pct}% de lo facturado (${rango}).` : `$ facturado ${rango}.`}>
          {!c ? <SinDatos texto="Cargando..." /> : (
            <RankingCP
              filas={c.filas.map((e) => ({ clave: e.entidadId, etiqueta: e.entidad, valor: e.valor, texto: dinero(e.valor), pct: e.pct, nota: `acum. ${e.acumulado}%` }))}
              limite={8} onClick={(f) => irEntidad(Number(f.clave))} vacio="Sin facturación en el año."
            />
          )}
        </Tarjeta>
        <div className="dash-pila">
          {tipo === '' && c && c.total > 0 && (
            <Tarjeta titulo="Públicas y privadas" hint={`$ facturado ${rango}.`}>
              {c.privadas === 0 || c.publicas === 0 ? (
                <p className="cp3-resumen-linea">Todo lo facturado es de entidades <b>{c.privadas === 0 ? 'públicas' : 'privadas'}</b>: <b>{dinero(c.total)}</b>. {c.privadas === 0 ? (k.privadas > 0 ? `Las ${k.privadas} privadas no tuvieron órdenes.` : '') : (k.publicas > 0 ? `Las ${k.publicas} públicas no tuvieron órdenes.` : '')}</p>
              ) : <Reparto formato={dinero} partes={[{ clave: 'pub', etiqueta: 'Públicas', valor: c.publicas, color: AZUL, extra: plural(k.publicas, 'entidad', 'entidades') }, { clave: 'pri', etiqueta: 'Privadas', valor: c.privadas, color: '#4a5568', extra: plural(k.privadas, 'entidad', 'entidades') }]} />}
            </Tarjeta>
          )}
          <Tarjeta titulo="Por sector" hint="Entidades de cada sector.">
            <RankingCP filas={sectores.map((x) => ({ clave: x.sector, etiqueta: x.sector, valor: x.entidades, texto: String(x.entidades), nota: x.contratosVigentes ? `${x.contratosVigentes} vigentes` : undefined }))} limite={5}
              pie={sinSector > 0 ? `${plural(sinSector, 'entidad', 'entidades')} sin sector` : undefined} vacio="Ninguna entidad tiene sector todavía." />
          </Tarjeta>
        </div>
      </div>

      <div className="cp3-grid cp3-grid--2">
        <Tarjeta titulo="Entidades con servicio mes a mes" hint="Con al menos una orden en el mes.">
          {inf ? <ColumnasMes columnas={inf.serie.map((x) => ({ clave: x.mes, etiqueta: mesEje(x.mes, inf.mes.slice(0, 4)), valor: x.entidades }))} unidad="num" color={AZUL} aria="Entidades con servicio por mes" alto={280} resaltar={inf.mes} /> : <SinDatos texto="Cargando..." />}
        </Tarjeta>
        <Tarjeta titulo="Entidades por provincia">
          <RankingCP filas={prov.map((p) => ({ clave: p.provincia, etiqueta: p.provincia, valor: p.entidades, texto: String(p.entidades), pct: k.entidades ? Math.round((p.entidades / k.entidades) * 1000) / 10 : 0 }))} limite={6}
            pie={data.mapa.sinProvincia > 0 ? `${plural(data.mapa.sinProvincia, 'entidad', 'entidades')} sin provincia` : undefined} vacio="Ninguna entidad tiene provincia todavía." />
        </Tarjeta>
      </div>

      <details className="cp3-plegable">
        <summary>Datos por completar <span>{data.datosPorCompletar.length === 0 ? 'todo completo' : `${plural(data.datosPorCompletar.length, 'entidad', 'entidades')} con algún dato pendiente`}</span></summary>
        <div className="cp3-plegable-cuerpo">
          {data.datosPorCompletar.length === 0 ? <SinDatos texto="Todas las entidades tienen sus datos completos." /> : (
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
                        <td>{f.tipo === 'PRIVADA' ? 'Privada' : 'Pública'}</td>
                        <td>{f.faltan.join(', ')}</td>
                        {puedeEditar && (
                          <td className="col-acciones col-acciones--ancha">
                            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                              <button type="button" className="btn-secondary" style={btnPeq} onClick={() => (primero === 'entidad' ? irEntidad(f.entidadId) : irContrato(f.contratoId!))}>Completar</button>
                              {deContrato.length > 0 && f.contratoId && primero === 'entidad' && <RowActionsMenu actions={[{ label: 'Completar el contrato', onClick: () => irContrato(f.contratoId!) }]} />}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </details>
    </div>
  );
}

// ---------------------------------------------------------------- Entregas (con el mismo Mes del informe)

export function TabEntregas({ data, mes }: { data: DashboardCP; mes: string }) {
  const navigate = useNavigate();
  const e = data.entregas;
  const op = data.operaciones;
  const vacio = e.total === 0 && (!op || (op.bitacoras.total === 0 && op.faltas.total === 0 && op.faltas.visitas === 0));
  if (vacio) {
    return (
      <Tarjeta titulo={`Entregas de ${soloMes(mes).toLowerCase()}`}>
        <SinDatos texto={`Sin documentos con fecha límite, bitácoras ni faltas en ${nombreMes(mes).toLowerCase()}.`} />
      </Tarjeta>
    );
  }
  return (
    <div className="dash-pila">
      <KpiFila className="cp3-kpis">
        <div className={`dash-kpi${e.atrasadas > 0 ? ' dash-kpi--rojo' : ''}`}>
          <span className="dash-kpi-t">Documentos del mes</span>
          <span className="dash-kpi-v">{e.total}</span>
          <span className="dash-kpi-d">{e.aTiempo} a tiempo · {e.atrasadas} atrasados · {e.rechazadas} rechazados · {e.pendientes} pendientes</span>
        </div>
        {op && <Contador titulo="Bitácoras" valor={op.bitacoras.total} color={GRIS} detalle={`${op.bitacoras.conErrores} con errores · ${op.bitacoras.hallazgosAbiertos} hallazgos abiertos`} />}
        {op && <Contador titulo="Faltas" valor={op.faltas.total} color={GRIS} detalle={`${op.faltas.sinCubrir} sin cubrir · ${plural(op.faltas.visitas, 'visita', 'visitas')}`} />}
      </KpiFila>
      <div className="cp3-grid cp3-grid--3">
        <Tarjeta titulo="Atrasos por entidad" accion={<button type="button" className="btn-secondary" style={btnPeq} onClick={() => navigate('/contratacion-publica/entidades')}>Entidades</button>}>
          <RankingCP filas={e.porEntidad.filter((x) => x.total > 0).map((x) => ({ clave: x.entidadId, etiqueta: x.nombre, valor: x.atrasadas, texto: `${x.atrasadas} de ${x.total}` }))} color={ROJO} vacio="Sin documentos en el mes." />
        </Tarjeta>
        {op && (
          <Tarjeta titulo="Bitácoras por entidad" accion={<button type="button" className="btn-secondary" style={btnPeq} onClick={() => navigate('/operaciones/bitacoras')}>Bitácoras</button>}>
            <RankingCP filas={op.bitacoras.porEntidad.map((x) => ({ clave: x.entidadId, etiqueta: x.nombre, valor: x.hojas, texto: `${x.hojas} hojas`, nota: x.hallazgosAbiertos ? `${x.hallazgosAbiertos} abiertos` : undefined }))} vacio="Sin bitácoras en el mes." />
          </Tarjeta>
        )}
        {op && (
          <Tarjeta titulo="Faltas por entidad" accion={<button type="button" className="btn-secondary" style={btnPeq} onClick={() => navigate('/operaciones/supervision')}>Supervisión</button>}>
            <RankingCP filas={op.faltas.porEntidad.map((x) => ({ clave: x.entidadId, etiqueta: x.nombre, valor: x.faltas, texto: `${x.faltas}`, nota: x.sinCubrir ? `${x.sinCubrir} sin cubrir` : undefined }))} color={AMBAR} vacio="Sin faltas en el mes." />
          </Tarjeta>
        )}
      </div>
    </div>
  );
}

