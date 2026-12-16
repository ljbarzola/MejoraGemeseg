import type { Arma } from '../../../types/inventario';
import { COLOR_MANTENIMIENTO, ETIQUETA_INSPECCION, formatoFecha, haceCuanto } from './inventarioUi';

/**
 * «Última inspección: hace N días / nunca» de un arma, con su semáforo (verde al día, naranja por vencer, rojo vencida, gris nunca).
 * Con `onInspeccionar` suma el enlace para registrarla ahí mismo cuando ya toca (no si está al día). Un mantenimiento reciente cuenta también como inspección.
 */
export default function InspeccionEstado({ arma, onInspeccionar }: { arma: Arma; onInspeccionar?: () => void }) {
  if (arma.estado === 'BAJA') return <span style={{ color: '#a0aec0' }}>—</span>;
  const c = COLOR_MANTENIMIENTO[arma.inspeccion];
  const nunca = arma.ultimaRevision == null;
  return (
    <div style={{ fontSize: '0.85rem' }}>
      <div>
        <span className="status-badge" style={{ background: c.bg, color: c.fg }}>{nunca ? 'Nunca' : ETIQUETA_INSPECCION[arma.inspeccion]}</span>
      </div>
      {!nunca && (
        <div style={{ fontSize: '0.75rem', color: '#718096', marginTop: 2 }} title={arma.origenRevision === 'MANTENIMIENTO' ? 'Cuenta un mantenimiento registrado' : undefined}>
          {haceCuanto(arma.diasDesdeRevision)} · {formatoFecha(arma.ultimaRevision)}
          {arma.origenRevision === 'MANTENIMIENTO' ? ' (mantenimiento)' : ''}
        </div>
      )}
      {onInspeccionar && arma.inspeccion !== 'AL_DIA' && (
        <button type="button" onClick={onInspeccionar} style={{ background: 'none', border: 0, padding: 0, marginTop: 2, cursor: 'pointer', fontSize: '0.78rem', fontWeight: 600, color: '#2b6cb0' }}>
          Registrar inspección
        </button>
      )}
    </div>
  );
}
