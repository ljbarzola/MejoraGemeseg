import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, HelpCircle, Target } from 'lucide-react';
import type { DashboardRrhh } from '../../../services/padron.service';
import { getPersonalAlerts } from '../../../services/personal.service';
import { Contador, KpiFila, Tarjeta } from '../../ventas/dashboard/DashboardBits';
import CapacitacionCard from './CapacitacionCard';
import SalidasPorMotivo from './SalidasPorMotivo';
import TablaMovimientos from './TablaMovimientos';
import TendenciaMeses from './TendenciaMeses';
import { resumenCapacitacion } from './capacitacion';
import { armarLoImportante } from './decisiones';
import { useHistorialMeses } from './useHistorialMeses';
import { botonPeq, conSigno, mesActual, mesCorto, mesLegible, num1, plural, porcentaje } from './util';
import './rrhh-dashboard.css';

// Colores con significado, los mismos del Dashboard de Contratación pública: azul = dato neutro, verde = bueno,
// rojo = malo, ámbar = a vigilar, gris = sin movimiento.
const AZUL = '#2b6cb0';
const VERDE = '#2f855a';
const ROJO = '#c53030';
const AMBAR = '#b7791f';
const GRIS = '#718096';

/** «+4 vs nov» / «−1 vs nov» / «igual que nov»; vacío si no hay mes anterior. */
const vs = (actual: number | null, anterior: number | null | undefined, mesAnt: string, unidad = '') => {
  if (actual === null || anterior === null || anterior === undefined) return '';
  const d = Math.round((actual - anterior) * 10) / 10;
  if (d === 0) return `igual que ${mesAnt}`;
  return `${d > 0 ? '+' : '−'}${num1(Math.abs(d))}${unidad} vs ${mesAnt}`;
};
const unir = (...partes: string[]) => partes.filter(Boolean).join(' · ');

/**
 * Pestaña «Resumen del mes» (rehecha 2026-12-10 con las piezas del Dashboard de Contratación pública):
 * la franja de cifras clave, «Lo importante del mes» en una tarjeta, salidas por motivo, evolución de 6 meses y
 * capacitación, y al final quiénes entraron y salieron (plegado).
 */
export default function ResumenMesTab({ data, onCambio }: { data: DashboardRrhh; onCambio?: () => void }) {
  const navigate = useNavigate();
  const [ayuda, setAyuda] = useState(false);
  const [planVencidas, setPlanVencidas] = useState<number | null>(null);
  const { puntos, cargando } = useHistorialMeses(data);

  useEffect(() => {
    let vivo = true;
    getPersonalAlerts().then((a) => { if (vivo) setPlanVencidas(a.trainingsVencidas.length); }).catch(() => {});
    return () => { vivo = false; };
  }, []);

  const r = data.resumen;
  const c = data.porCompletar;
  const doc = data.documentacion;
  const mes = mesLegible(data.mes);
  const anterior = puntos.length > 1 ? puntos[puntos.length - 2] : null;
  const ant = anterior?.resumen ?? null;
  const mesAnt = anterior ? mesCorto(anterior.mes) : '';
  const cap = resumenCapacitacion(data);
  const porCompletar = c.sinFechaIngreso + c.bajasSinFechaSalida + c.salidasSinMotivo + c.sinCargo;
  const enCurso = data.mes === mesActual();
  // Un mes en curso no se compara con uno cerrado: «la rotación bajó de 18,8% a 0%» sería falso (el mes aún no termina).
  const imp = armarLoImportante({
    data, anterior: enCurso ? null : ant,
    mes: mes.split(' de ')[0], mesAnt: anterior ? mesLegible(anterior.mes).split(' de ')[0] : '',
    vencidas: cap.vencidos ? cap.vencidos.si : null,
  });
  const colorRot = r.rotacionNeta === null || !ant || ant.rotacionNeta === null || r.rotacionNeta === ant.rotacionNeta
    ? GRIS : r.rotacionNeta > ant.rotacionNeta ? ROJO : VERDE;
  const pctDoc = doc.leida ? doc.porcentajeConCarpeta : null;
  // Mes en curso: sus cifras llegan hasta hoy y no se pueden restar a las de un mes cerrado (daría «−75 ingresos» sin ser cierto).
  const contraAnterior = (actual: number | null, previo: number | null | undefined, unidad = '') =>
    enCurso
      ? (previo === null || previo === undefined ? '' : `${mesAnt} completo: ${num1(previo)}${unidad}`)
      : vs(actual, previo, mesAnt, unidad);

  return (
    <div className="dash-pila rd">
      <KpiFila className="rd-kpis6">
        <Contador titulo={enCurso ? 'Activos hoy' : 'Activos al cierre'} valor={r.activosCierre} color={AZUL} detalle={unir(`Al inicio del mes eran ${r.activosInicio}`, enCurso && doc.activos > 0 && doc.activos < r.activosCierre ? `${doc.activos} guardias y ${r.activosCierre - doc.activos} administrativos` : '')} />
        <Contador titulo="Ingresos" valor={r.ingresos} color={r.ingresos > 0 ? VERDE : GRIS} detalle={unir(enCurso ? 'Hasta hoy' : '', contraAnterior(r.ingresos, ant?.ingresos)) || 'Personas que entraron'} />
        <Contador titulo="Salidas" valor={r.salidas} color={r.salidas > 0 ? ROJO : GRIS} detalle={unir(`${r.salidasQueCuentan} cuentan`, contraAnterior(r.salidas, ant?.salidas))} />
        <Contador titulo="Balance" valor={conSigno(r.balance)} color={r.balance > 0 ? VERDE : r.balance < 0 ? ROJO : GRIS} detalle="Ingresos menos salidas" />
        <Contador
          titulo="Rotación neta" valor={porcentaje(r.rotacionNeta)} color={colorRot}
          detalle={r.rotacionNeta === null ? 'Sin activos para calcular' : unir(`Bruta ${porcentaje(r.rotacionBruta)}`, enCurso ? (ant?.rotacionNeta === null || ant?.rotacionNeta === undefined ? '' : `${mesAnt} cerró en ${porcentaje(ant.rotacionNeta)}`) : vs(r.rotacionNeta, ant?.rotacionNeta, mesAnt, ' pts'))}
        />
        <Contador
          titulo="Documental" valor={pctDoc === null ? '—' : `${num1(pctDoc)}%`}
          color={pctDoc === null ? GRIS : pctDoc >= 80 ? VERDE : pctDoc >= 50 ? AMBAR : ROJO}
          detalle={pctDoc === null ? 'Sin lectura de Drive aún' : `${doc.conCarpeta} de ${doc.activos} en servicio con carpeta`}
          onClick={() => navigate('/rrhh?tab=documentos')}
        />
      </KpiFila>

      <Tarjeta
        titulo="Lo importante del mes"
        hint={`Sale de las cifras de ${mes}${enCurso ? ' (mes en curso, hasta hoy)' : ''}${anterior ? `, comparadas con ${mesLegible(anterior.mes)}${enCurso ? ', que ya cerró' : ''}` : ''}.`}
        accion={porCompletar > 0 ? (
          <button type="button" className="btn-secondary" style={botonPeq} onClick={() => navigate('/rrhh/guardias')}
            title={[
              c.sinFechaIngreso && `${plural(c.sinFechaIngreso, 'persona activa', 'personas activas')} sin fecha de ingreso`,
              c.bajasSinFechaSalida && `${plural(c.bajasSinFechaSalida, 'baja', 'bajas')} sin fecha de salida`,
              c.salidasSinMotivo && `${plural(c.salidasSinMotivo, 'salida', 'salidas')} sin motivo`,
              c.sinCargo && `${plural(c.sinCargo, 'persona', 'personas')} sin cargo`,
            ].filter(Boolean).join('\n')}>
            {porCompletar} datos por completar →
          </button>
        ) : undefined}
      >
        <ul className="rd-importante">
          <li><AlertTriangle size={15} color={ROJO} aria-hidden /><span><b>Alerta</b>{imp.alerta}</span></li>
          <li><CheckCircle2 size={15} color={VERDE} aria-hidden /><span><b>Avance</b>{imp.avance}</span></li>
          <li><Target size={15} color={AZUL} aria-hidden /><span><b>Decisión</b>{imp.decision}</span></li>
        </ul>
      </Tarjeta>

      <div className="dash-grid dash-grid--3">
        <Tarjeta titulo="Salidas por motivo" hint={`Por qué se fueron en ${mes}, de más a menos.`}>
          <SalidasPorMotivo data={data} />
        </Tarjeta>
        <Tarjeta
          titulo="Evolución de 6 meses"
          hint="Ingresos y salidas de cada mes y su rotación neta. Pasa el ratón por un mes para el detalle."
          accion={
            <button type="button" className="btn-secondary" style={{ ...botonPeq, display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setAyuda((v) => !v)} aria-expanded={ayuda} title="Cómo se calcula la rotación">
              <HelpCircle size={14} /> {ayuda ? 'Ocultar' : 'Cómo se calcula'}
            </button>
          }
        >
          {ayuda && (
            <div className="rd-ayuda">
              <p><strong>Promedio de activos</strong> = (inicio + cierre) ÷ 2. Este mes: ({r.activosInicio} + {r.activosCierre}) ÷ 2 = {num1(r.promedioActivos)}.</p>
              <p><strong>Bruta</strong> = todas las salidas ÷ promedio × 100. <strong>Neta</strong> = solo las salidas cuyo motivo cuenta. Qué motivos cuentan se define en Configuración de RRHH.</p>
            </div>
          )}
          <TendenciaMeses puntos={puntos} cargando={cargando} />
        </Tarjeta>
        <CapacitacionCard cap={cap} planVencidas={planVencidas} enServicio={data.capacitacionPorPersona?.enServicio} />
      </div>

      <TablaMovimientos tipo="ingresos" plegable filas={data.detalle.ingresos} titulo="Ingresos del mes" hint={`Personas cuya fecha de ingreso cae en ${mes}. Pulsa un nombre para editar su ficha.`} vacio="Sin ingresos este mes." onCambio={onCambio} />
      <TablaMovimientos tipo="salidas" plegable filas={data.detalle.salidas} titulo="Salidas del mes" hint={`Personas cuya fecha de salida cae en ${mes}, con su motivo. Pulsa un nombre para editar su ficha.`} vacio="Sin salidas este mes." onCambio={onCambio} />
    </div>
  );
}
