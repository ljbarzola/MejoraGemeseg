import { BarraH, Tarjeta } from '../../ventas/dashboard/DashboardBits';
import { pctDe, type ResumenCapacitacion } from './capacitacion';
import { num1 } from './util';

/** Una fila: la barra de siempre, o el nombre con «Sin datos aún» si ese dato todavía no existe. */
function Fila({ etiqueta, v, color, onVer }: { etiqueta: string; v: { si: number; total: number } | null; color: string; onVer?: () => void }) {
  if (!v) {
    return (
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12.5, marginBottom: 8, paddingBottom: 8, borderBottom: '1px solid #edf2f7' }}>
        <span>{etiqueta}</span>
        <span style={{ color: '#a0aec0' }}>Sin datos aún</span>
      </div>
    );
  }
  const p = pctDe(v);
  const barra = <BarraH etiqueta={etiqueta} valor={v.si} max={Math.max(1, v.total)} color={color} detalle={`${v.si} de ${v.total}${p === null ? '' : ` · ${num1(p)}%`}${onVer && v.si > 0 ? ' ›' : ''}`} />;
  return onVer && v.si > 0
    ? <button type="button" className="rd-fila-ver" onClick={onVer} title="Ver quiénes son en Guardias">{barra}</button>
    : barra;
}

/**
 * Tarjeta «Capacitación» (2026-12-10): inducción, Nivel I y II, y entrenamientos vencidos y por vencer, por persona.
 * Verde = avance (más es mejor); rojo = vencido; ámbar = por vencer. Mismo significado que en el resto de la app.
 */
export default function CapacitacionCard({ cap, planVencidas, enServicio, onVer }: { cap: ResumenCapacitacion; planVencidas: number | null; enServicio?: number; onVer?: (cual: 'vencidos' | 'porVencer') => void }) {
  const sinNada = !cap.induccion && !cap.nivelI && !cap.nivelII && !cap.vencidos && !cap.porVencer;
  return (
    <Tarjeta
      hoy
      titulo="Capacitación"
      hint={sinNada
        ? 'Se llenará cuando se registren por persona.'
        : `Sobre quienes tienen el dato registrado: ${cap.personas}${enServicio ? ` de ${enServicio} en servicio cuyo cargo cuenta para entrenamiento` : ''}.`}
    >
      <Fila etiqueta="Inducción completa" v={cap.induccion} color="#2f855a" />
      <Fila etiqueta="Nivel I certificado" v={cap.nivelI} color="#2f855a" />
      <Fila etiqueta="Nivel II certificado" v={cap.nivelII} color="#2f855a" />
      <Fila etiqueta="Entrenamiento vencido" v={cap.vencidos} color="#c53030" onVer={onVer && (() => onVer('vencidos'))} />
      <Fila etiqueta="Vence en 60 días" v={cap.porVencer} color="#d97706" onVer={onVer && (() => onVer('porVencer'))} />
      {sinNada && planVencidas !== null && (
        <p style={{ margin: '4px 0 0', fontSize: 12, color: '#718096' }}>
          Plan de capacitación de la empresa: {planVencidas === 0 ? 'ninguna capacitación vencida' : `${planVencidas} capacitación(es) vencida(s)`}.
        </p>
      )}
    </Tarjeta>
  );
}
