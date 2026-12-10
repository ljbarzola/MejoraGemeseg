import type { DashboardRrhh } from '../../../services/padron.service';
import { BarraH, SinDatos } from '../../ventas/dashboard/DashboardBits';
import { plural } from './util';

// Mismo significado de color que en el resto de la app: rojo = pesa en contra (cuenta para la rotación), gris = no cuenta.
export const COLOR_CUENTA = '#c53030';
export const COLOR_NO_CUENTA = '#a0aec0';

/**
 * Salidas por motivo (2026-12-10), con las barras del Dashboard de Contratación pública («Contratos por estado»):
 * de mayor a menor, número al final de cada barra, rojo si el motivo cuenta para la rotación y gris si no.
 * Arriba, una línea con el total; abajo, la leyenda (el color nunca va solo: el detalle de cada barra lo dice).
 */
export default function SalidasPorMotivo({ data }: { data: DashboardRrhh }) {
  const r = data.resumen;
  if (r.salidas === 0 || data.salidasPorMotivo.length === 0) return <SinDatos texto="Sin salidas este mes." />;
  const motivos = [...data.salidasPorMotivo].sort(
    (a, b) => b.cantidad - a.cantidad || Number(b.cuentaRotacion) - Number(a.cuentaRotacion) || a.nombre.localeCompare(b.nombre),
  );
  const max = Math.max(1, ...motivos.map((m) => m.cantidad));
  const noCuentan = r.salidas - r.salidasQueCuentan;
  return (
    <>
      <p style={{ margin: '0 0 10px', fontSize: 12.5, color: '#4a5568' }}>
        <strong>{plural(r.salidas, 'salida', 'salidas')}</strong> · <strong style={{ color: COLOR_CUENTA }}>{r.salidasQueCuentan}</strong> cuentan para la rotación · <strong>{noCuentan}</strong> no
      </p>
      {motivos.map((m) => (
        <BarraH
          key={m.motivoId ?? m.nombre}
          etiqueta={m.nombre}
          valor={m.cantidad}
          max={max}
          color={m.cuentaRotacion ? COLOR_CUENTA : COLOR_NO_CUENTA}
          detalle={`${m.cantidad} · ${m.cuentaRotacion ? 'cuenta' : 'no cuenta'}`}
        />
      ))}
      <p style={{ margin: '4px 0 0', fontSize: 12, color: '#718096', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
        <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: COLOR_CUENTA, marginRight: 5 }} />Cuenta para la rotación</span>
        <span><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: COLOR_NO_CUENTA, marginRight: 5 }} />No cuenta</span>
      </p>
    </>
  );
}
