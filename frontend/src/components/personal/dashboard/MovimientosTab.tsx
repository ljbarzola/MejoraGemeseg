import { useState } from 'react';
import { ChevronDown, HelpCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { EventoMovimiento, PerfilRrhh } from '../../../services/padron.service';
import { Contador, KpiFila, SinDatos, Tarjeta } from '../../ventas/dashboard/DashboardBits';
import LineasGrafico from '../../ventas/dashboard/LineasGrafico';
import { EvolucionPlantilla, Ranking, RotacionSexo, SeccionRd, TextoVariacion, variacionRotacion } from './GraficosRrhh';
import RotacionEntidades from './RotacionEntidades';
import { AMBAR, AZUL, GRIS, MORADO, ROJO, VERDE, filasDeMovimientos, type ListaAbierta } from './perfil';
import { botonPeq, conSigno, mesCorto, mesLegible, mesLegibleCapital, num1, plural, porcentaje } from './util';
import './rrhh-dashboard.css';

/**
 * Pestaña «Altas y salidas» (Fase 2, 2026-12-15): mes a mes del año elegido, con el motivo de cada salida (rotación). Lee los
 * PERIODOS laborales, así que un reingreso cuenta como alta nueva y su salida anterior no se pierde. Cada cifra abre la lista.
 * Rediseño visual (2026-12-15): evolución del personal activo en línea con altas y salidas, rotación con indicador y tendencia,
 * motivos en ranking y rotación por sexo en barras; la tabla mes a mes queda plegada al final.
 */
export default function MovimientosTab({ perfil, onAbrir }: { perfil: PerfilRrhh; onAbrir: (l: ListaAbierta) => void }) {
  const [ayuda, setAyuda] = useState(false);
  const [tabla, setTabla] = useState(false);
  const m = perfil.movimientos;
  const a = m.anual;
  const alcance = `${perfil.filtros.entidad ? ` · ${perfil.filtros.entidad}` : ''}${perfil.filtros.provincia ? ` · ${perfil.filtros.provincia}` : ''}`;

  const abrir = (titulo: string, tipo: 'alta' | 'salida', eventos: EventoMovimiento[], descripcion?: string) =>
    onAbrir({ titulo, descripcion: descripcion ?? `Año ${m.anio}${alcance}.`, filas: filasDeMovimientos(perfil, eventos.filter((e) => e.tipo === tipo)), modo: tipo });
  const todos = m.eventos;
  const delMes = (mes: string) => todos.filter((e) => e.mes === mes);

  const n = m.meses.length;
  const mujeres = a.porSexo.find((s) => s.sexo === 'Femenino');
  const hombres = a.porSexo.find((s) => s.sexo === 'Masculino');
  const sinSexo = a.porSexo.find((s) => s.sexo === 'Sin dato');
  const balance = a.altas - a.salidas;
  const colorRot = a.rotacionNeta === null ? GRIS : a.rotacionNeta >= 20 ? ROJO : a.rotacionNeta >= 10 ? AMBAR : VERDE;
  const topMotivos = m.motivos.slice(0, 4);
  const otrosMotivos = m.motivos.slice(4);
  const { mes: mesRot, previo, delta } = variacionRotacion(m.meses);

  return (
    <div className="dash-pila rd">
      <KpiFila className="rd-kpis4">
        {/* Balance reúne altas y salidas (máximo 4 cifras): no es un botón entero porque cada parte abre su propia lista. */}
        <div className="dash-kpi" style={{ ['--kpi' as string]: balance > 0 ? VERDE : balance < 0 ? ROJO : GRIS }}>
          <span className="dash-kpi-t">Balance del año</span>
          <span className="dash-kpi-v">{conSigno(balance)}</span>
          <span className="dash-kpi-d">
            <button type="button" className="rd-kpi-enlace" title={`Ver las altas de ${m.anio}`}
              onClick={() => abrir(`Altas de ${m.anio}`, 'alta', todos, `Año ${m.anio}${alcance}. ${plural(a.reingresos, 'reingreso', 'reingresos')} entre ellas.`)}>{plural(a.altas, 'alta', 'altas')}</button>
            {' · '}
            <button type="button" className="rd-kpi-enlace" title={`Ver las salidas de ${m.anio}`} onClick={() => abrir(`Salidas de ${m.anio}`, 'salida', todos)}>{plural(a.salidas, 'salida', 'salidas')}</button>
            {`\n${a.salidasQueCuentan} ${a.salidasQueCuentan === 1 ? 'cuenta' : 'cuentan'} para la rotación`}
          </span>
        </div>
        <Contador titulo="Activos al cierre" valor={a.activosCierre} color={AZUL} detalle={`Al empezar ${m.anio} eran ${a.activosInicio}`} />
        <Contador titulo="Rotación neta del año" valor={porcentaje(a.rotacionNeta)} color={colorRot} detalle={`Rotación bruta ${porcentaje(a.rotacionBruta)}`} />
        <Contador titulo="Mujeres que salieron" valor={mujeres?.salidas ?? 0} color={(mujeres?.salidas ?? 0) > 0 ? MORADO : GRIS}
          detalle={`Hombres ${hombres?.salidas ?? 0}${(sinSexo?.salidas ?? 0) > 0 ? ` · sin dato ${sinSexo?.salidas}` : ''}`}
          onClick={() => onAbrir({ titulo: `Salidas de mujeres, ${m.anio}`, descripcion: `Año ${m.anio}${alcance}.`, modo: 'salida', filas: filasDeMovimientos(perfil, todos.filter((e) => e.tipo === 'salida')).filter((f) => f.sexo === 'Femenino') })} />
      </KpiFila>

      <div className="rd-linea-ayuda">
        <button type="button" className="btn-secondary" style={{ ...botonPeq, display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setAyuda((v) => !v)} aria-expanded={ayuda} title="Cómo se calcula la rotación">
          <HelpCircle size={14} /> {ayuda ? 'Ocultar' : 'Cómo se calcula'}
        </button>
        <span>Pulsa cualquier cifra, barra o número para ver las personas.</span>
        <Link className="enlace-tabla" to="/rrhh/historial" title="Entradas y salidas de cada persona, con los sistemas que faltan por marcar">Trámites de cada persona</Link>
      </div>
      {ayuda && (
        <div className="rd-ayuda">
          <p><strong>Alta</strong> = un ingreso. <strong>Salida</strong> = una salida. Cada periodo laboral aporta las suyas, así que quien se fue y volvió cuenta una salida y un alta nueva (reingreso) y su salida anterior no se pierde.</p>
          <p><strong>Rotación del mes</strong> = salidas ÷ promedio de activos × 100, con promedio = (activos al inicio + activos al cierre) ÷ 2. <strong>Bruta</strong> cuenta todas las salidas; <strong>neta</strong> solo las de motivos que cuentan (Configuración → Motivos de salida: «Fin de proyecto» y «Cambio de proyecto» no cuentan).</p>
          <p><strong>Rotación del año</strong> = salidas del año ÷ promedio entre quienes estaban al empezar y al terminar el año. <strong>Por sexo</strong> usa el mismo cálculo con las personas de ese sexo.</p>
          <p>Aquí no se filtra por estado (cuentan todos los periodos); sí por entidad y provincia de trabajo actuales de la persona.</p>
        </div>
      )}

      <SeccionRd titulo="Evolución del año" texto={`Cómo cambió el personal activo en ${m.anio} y cuántas personas entraron y salieron cada mes.`}>
        <Tarjeta titulo={`Personal activo, altas y salidas de ${m.anio}`} hint="Pasa el ratón por un mes para ver el detalle; pulsa una barra para ver las personas.">
          {n === 0 ? <SinDatos texto="Sin movimientos este año." /> : (
            <EvolucionPlantilla meses={m.meses} mesActual={m.meses[n - 1]?.mes}
              onAltas={(x) => abrir(`Altas de ${mesLegible(x.mes)}`, 'alta', delMes(x.mes), `${plural(x.reingresos, 'reingreso', 'reingresos')} entre ellas${alcance}.`)}
              onSalidas={(x) => abrir(`Salidas de ${mesLegible(x.mes)}`, 'salida', delMes(x.mes), `${x.salidasQueCuentan} cuentan para la rotación${alcance}.`)} />
          )}
        </Tarjeta>
      </SeccionRd>

      <SeccionRd titulo="Rotación" texto="Qué parte del personal se fue cada mes, por qué y en qué grupo.">
        <Tarjeta titulo="Rotación mes a mes" hint="Neta: solo las salidas que cuentan. Bruta: todas las salidas.">
          {n === 0 ? <SinDatos texto="Sin movimientos este año." /> : (
            <div className="rd-rot">
              <div className="rd-rot-ind">
                <span className="rd-rot-t">Rotación neta de {mesRot ? mesLegible(mesRot.mes).split(' de ')[0] : '—'}</span>
                <strong style={{ color: delta !== null && delta > 0 ? ROJO : 'var(--v-tinta)' }}>{mesRot?.rotacionNeta === null || !mesRot ? '—' : `${num1(mesRot.rotacionNeta)}%`}</strong>
                <TextoVariacion delta={delta} previo={previo} />
                <dl>
                  <div><dt>Rotación neta del año</dt><dd style={{ color: colorRot }}>{porcentaje(a.rotacionNeta)}</dd></div>
                  <div><dt>Rotación bruta del año</dt><dd>{porcentaje(a.rotacionBruta)}</dd></div>
                  <div><dt>Salidas que cuentan</dt><dd>{a.salidasQueCuentan} de {a.salidas}</dd></div>
                </dl>
              </div>
              <div className="rd-rot-graf">
                <LineasGrafico aria="Rotación neta y bruta por mes" etiquetas={m.meses.map((x) => mesCorto(x.mes).replace(/^./, (c) => c.toUpperCase()))}
                  formato={(v) => `${num1(v)}%`} formatoLargo={(v) => `${num1(v)}%`}
                  series={[
                    { nombre: 'Rotación neta', color: ROJO, valores: m.meses.map((x) => x.rotacionNeta ?? 0) },
                    { nombre: 'Rotación bruta', color: '#a0aec0', valores: m.meses.map((x) => x.rotacionBruta ?? 0) },
                  ]} />
              </div>
            </div>
          )}
        </Tarjeta>
        <div className="dash-grid dash-grid--3">
          <Tarjeta className="dash-span2" titulo={`Por qué se fueron en ${m.anio}`} hint="De más a menos. Cuenta salidas, no personas: quien salió dos veces suma dos."
            accion={<ul className="rd-leyenda"><li><i style={{ background: ROJO }} />Cuenta para la rotación</li><li><i style={{ background: GRIS }} />No cuenta</li></ul>}>
            <Ranking filas={m.motivos.map((x) => ({ etiqueta: x.nombre, cantidad: x.total, color: x.cuentaRotacion ? ROJO : GRIS }))} total={a.salidas} limite={8}
              unidad={['salida', 'salidas']} vacio="Sin salidas este año."
              onAbrir={(nombre) => {
                const x = m.motivos.find((y) => y.nombre === nombre);
                onAbrir({ titulo: `Salidas de ${m.anio}: ${nombre}`, descripcion: `${x?.cuentaRotacion ? 'Cuenta' : 'No cuenta'} para la rotación${alcance}.`, modo: 'salida', filas: filasDeMovimientos(perfil, todos.filter((e) => e.tipo === 'salida' && e.motivo === nombre)) });
              }} />
          </Tarjeta>
          <Tarjeta titulo={`Rotación de ${m.anio} por sexo`} hint="Salidas del año ÷ promedio de personas de ese sexo en servicio.">
            {a.salidas === 0 ? <SinDatos texto="Sin salidas este año." /> : (
              <RotacionSexo filas={a.porSexo}
                onAbrir={(sexo) => onAbrir({ titulo: `Salidas de ${m.anio}: ${sexo}`, descripcion: `Año ${m.anio}${alcance}.`, modo: 'salida', filas: filasDeMovimientos(perfil, todos.filter((e) => e.tipo === 'salida')).filter((f) => f.sexo === sexo) })} />
            )}
          </Tarjeta>
        </div>
      </SeccionRd>

      <RotacionEntidades perfil={perfil} onAbrir={onAbrir} />

      <section className="dash-card">
        <button type="button" className="rd-plegable-cab" aria-expanded={tabla} onClick={() => setTabla((v) => !v)}>
          <div style={{ flex: 1 }}>
            <h3>Tabla mes a mes</h3>
            <p className="dash-card-hint">Pulsa un número para ver las personas.</p>
          </div>
          <ChevronDown size={18} />
        </button>
        {tabla && (
        <div style={{ marginTop: 14 }}>
        <div className="tasks-table-wrapper" data-tablas-vivas="off">
          <table className="tasks-table rd-cruce rd-mensual">
            <thead>
              <tr>
                <th>Mes</th>
                <th style={{ textAlign: 'right' }}>Al cierre</th>
                <th style={{ textAlign: 'right' }}>Altas</th>
                <th style={{ textAlign: 'right' }}>Reingresos</th>
                <th style={{ textAlign: 'right' }}>Salidas</th>
                <th style={{ textAlign: 'right' }} title="Rotación bruta: todas las salidas">Rot. bruta</th>
                <th style={{ textAlign: 'right' }} title="Rotación neta: solo las salidas que cuentan">Rot. neta</th>
                {topMotivos.map((x) => <th key={x.nombre} style={{ textAlign: 'right' }} title={x.nombre}><span className="truncate">{x.nombre}</span></th>)}
                {otrosMotivos.length > 0 && <th style={{ textAlign: 'right' }}>Otros motivos</th>}
              </tr>
            </thead>
            <tbody>
              {m.meses.map((x) => {
                const celdaSalida = (n: number, titulo: string, eventos: EventoMovimiento[]) =>
                  n === 0 ? <span style={{ color: '#cbd5e0' }}>0</span> : <button type="button" className="rd-celda-btn" title={`Ver las ${n} personas`} onClick={() => abrir(titulo, 'salida', eventos)}>{n}</button>;
                const salidasMes = delMes(x.mes);
                const otros = otrosMotivos.reduce((s, y) => s + (x.porMotivo[y.nombre] ?? 0), 0);
                return (
                  <tr key={x.mes}>
                    <td style={{ fontWeight: 600 }}>{mesLegibleCapital(x.mes).split(' de ')[0]}</td>
                    <td style={{ textAlign: 'right' }}>{x.activosCierre}</td>
                    <td style={{ textAlign: 'right' }}>{x.altas === 0 ? <span style={{ color: '#cbd5e0' }}>0</span> : <button type="button" className="rd-celda-btn" title={`Ver las ${x.altas} altas`} onClick={() => abrir(`Altas de ${mesLegible(x.mes)}`, 'alta', salidasMes)}>{x.altas}</button>}</td>
                    <td style={{ textAlign: 'right' }}>{x.reingresos === 0 ? <span style={{ color: '#cbd5e0' }}>0</span> : <button type="button" className="rd-celda-btn" title={`Ver los ${x.reingresos} reingresos`} onClick={() => onAbrir({ titulo: `Reingresos de ${mesLegible(x.mes)}`, descripcion: `Altas de personas que ya habían trabajado en la empresa${alcance}.`, modo: 'alta', filas: filasDeMovimientos(perfil, salidasMes.filter((e) => e.tipo === 'alta' && e.reingreso)) })}>{x.reingresos}</button>}</td>
                    <td style={{ textAlign: 'right' }}>{celdaSalida(x.salidas, `Salidas de ${mesLegible(x.mes)}`, salidasMes)}</td>
                    <td style={{ textAlign: 'right' }}>{x.rotacionBruta === null ? '—' : `${num1(x.rotacionBruta)}%`}</td>
                    <td style={{ textAlign: 'right', fontWeight: 700 }}>{x.rotacionNeta === null ? '—' : `${num1(x.rotacionNeta)}%`}</td>
                    {topMotivos.map((y) => <td key={y.nombre} style={{ textAlign: 'right' }}>{celdaSalida(x.porMotivo[y.nombre] ?? 0, `${y.nombre}, ${mesLegible(x.mes)}`, salidasMes.filter((e) => e.motivo === y.nombre))}</td>)}
                    {otrosMotivos.length > 0 && <td style={{ textAlign: 'right' }}>{celdaSalida(otros, `Otros motivos, ${mesLegible(x.mes)}`, salidasMes.filter((e) => otrosMotivos.some((y) => y.nombre === e.motivo)))}</td>}
                  </tr>
                );
              })}
              <tr className="rd-cruce-total">
                <td style={{ fontWeight: 700 }}>Año {m.anio}</td>
                <td style={{ textAlign: 'right' }}>{a.activosCierre}</td>
                <td style={{ textAlign: 'right', fontWeight: 700 }}>{a.altas}</td>
                <td style={{ textAlign: 'right', fontWeight: 700 }}>{a.reingresos}</td>
                <td style={{ textAlign: 'right', fontWeight: 700 }}>{a.salidas}</td>
                <td style={{ textAlign: 'right', fontWeight: 700 }}>{a.rotacionBruta === null ? '—' : `${num1(a.rotacionBruta)}%`}</td>
                <td style={{ textAlign: 'right', fontWeight: 700 }}>{a.rotacionNeta === null ? '—' : `${num1(a.rotacionNeta)}%`}</td>
                {topMotivos.map((y) => <td key={y.nombre} style={{ textAlign: 'right', fontWeight: 700 }}>{y.total}</td>)}
                {otrosMotivos.length > 0 && <td style={{ textAlign: 'right', fontWeight: 700 }}>{otrosMotivos.reduce((s, y) => s + y.total, 0)}</td>}
              </tr>
            </tbody>
          </table>
        </div>
        </div>
        )}
      </section>
    </div>
  );
}
