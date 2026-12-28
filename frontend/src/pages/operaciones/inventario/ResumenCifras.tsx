import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardList, Package, Shield } from 'lucide-react';
import './inventario-resumen.css';
import { BarraReparto, type ParteReparto } from './Reparto';

/** Tono de una cifra: solo se colorea lo que pide actuar. */
export type Tono = 'normal' | 'ok' | 'ambar' | 'rojo';
const COLOR_TONO: Record<Tono, string> = { normal: '#1e4fa3', ok: '#1f7a4d', ambar: '#a86b12', rojo: '#c0392b' };

/** Una cifra del Resumen: etiqueta, número grande y una línea de contexto. Siempre abre su lista. */
export function CifraInv({
  titulo,
  valor,
  de,
  detalle,
  tono = 'normal',
  barra,
  reparto,
  onClick,
  testId,
  soloDetalle,
}: {
  titulo: string;
  valor: number;
  /** «de N»: se escribe pequeño al lado del número. */
  de?: number;
  /** Línea de contexto bajo el número; sin ella, la celda queda solo con etiqueta y número. */
  detalle?: ReactNode;
  tono?: Tono;
  /** Proporción 0–1 que se dibuja bajo el número (armas operativas). */
  barra?: number;
  /** Barra partida: dónde está cada parte del total (rastrillo, entregadas, fuera de servicio). */
  reparto?: ParteReparto[];
  onClick: () => void;
  testId?: string;
  /** El tono colorea solo la línea de contexto, no el número. */
  soloDetalle?: boolean;
}) {
  const icono = tono === 'ok' ? <CheckCircle2 size={13} aria-hidden="true" /> : tono === 'rojo' || tono === 'ambar' ? <AlertTriangle size={13} aria-hidden="true" /> : null;
  // La tarjeta es la común de toda la app (`.dash-kpi`, frontend-ui.md): aquí solo se elige su color.
  const color = soloDetalle ? COLOR_TONO.normal : COLOR_TONO[tono];
  return (
    <button type="button" className="dash-kpi" style={{ ['--kpi' as string]: color }} onClick={onClick} data-testid={testId}>
      <span className="dash-kpi-t">{titulo}</span>
      <span className="dash-kpi-v">
        {valor}
        {de != null && <small> de {de}</small>}
      </span>
      {barra != null && (
        <span className={`inv-barra${barra >= 1 ? ' inv-barra--completa' : ''}`} role="img" aria-label={`${Math.round(barra * 100)} % operativas`}>
          <i style={{ width: `${Math.max(0, Math.min(1, barra)) * 100}%` }} />
        </span>
      )}
      {reparto && <BarraReparto partes={reparto} total={valor} />}
      {detalle != null && <span className="dash-kpi-d">{icono} {detalle}</span>}
    </button>
  );
}

/** Un grupo de cifras con su nombre (Armas, Por atender, Material). */
export function GrupoCifras({ titulo, icono, children, una, pie }: { titulo: string; icono: 'armas' | 'atender' | 'material'; children: ReactNode; una?: boolean; /** Fila a lo ancho del grupo, bajo las cifras (reparto de las armas). */ pie?: ReactNode }) {
  const Icono = icono === 'armas' ? Shield : icono === 'atender' ? ClipboardList : Package;
  return (
    <section className={`inv-grupo${pie ? ' inv-grupo--con-pie' : ''}`} aria-label={titulo}>
      <header className="inv-grupo-cab"><Icono size={15} aria-hidden="true" /> {titulo}</header>
      <div className={`dash-kpis inv-grupo-celdas${una ? ' inv-grupo-celdas--una' : ''}`}>{children}</div>
      {pie}
    </section>
  );
}

/** Contenedor de los grupos: una sola tarjeta partida en tres, como la franja de cifras del resto de dashboards. */
export function FilaCifras({ children, soloMaterial }: { children: ReactNode; soloMaterial?: boolean }) {
  return <div className={`inv inv-cifras${soloMaterial ? ' inv-cifras--dos' : ''}`}>{children}</div>;
}
