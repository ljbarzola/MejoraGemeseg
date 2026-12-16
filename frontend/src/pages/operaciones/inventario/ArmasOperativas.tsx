import { AlertTriangle, CheckCircle2 } from 'lucide-react';

/** Semáforo del % de armas operativas: 100 % verde, de 90 a menos de 100 amarillo, menos de 90 rojo. */
export const colorOperativas = (pct: number | null): { bg: string; fg: string; borde: string } =>
  pct == null || pct >= 100
    ? { bg: '#f0fff4', fg: '#276749', borde: '#9ae6b4' }
    : pct >= 90
      ? { bg: '#fffaf0', fg: '#c05621', borde: '#fbd38d' }
      : { bg: '#fff5f5', fg: '#c53030', borde: '#feb2b2' };

/**
 * Indicador «armas 100 % operativas» (Fase 1, M-110). Operativa = fuera de mantenimiento, con el permiso y el mantenimiento al día y
 * sin «no apta» pendiente. Verde al 100 %; cuando baja se vuelve amarillo o rojo y dice cuántas armas lo impiden.
 */
export default function ArmasOperativas({
  operativas,
  total,
  sinMantenimiento = 0,
  detalle,
  onVer,
}: {
  operativas: number;
  total: number;
  sinMantenimiento?: number;
  detalle?: React.ReactNode;
  onVer?: () => void;
}) {
  const pct = total ? Math.round((operativas / total) * 1000) / 10 : null;
  const c = colorOperativas(pct);
  const completo = pct == null || pct >= 100;
  const faltan = total - operativas;
  return (
    <div role={completo ? 'status' : 'alert'} style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', padding: '12px 16px', borderRadius: 12, background: c.bg, border: `1px solid ${c.borde}`, marginBottom: 16 }}>
      {completo ? <CheckCircle2 size={26} color={c.fg} /> : <AlertTriangle size={26} color={c.fg} />}
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8 }}>
        <span style={{ fontSize: '1.9rem', fontWeight: 800, color: c.fg, lineHeight: 1 }}>{pct == null ? '—' : `${String(pct).replace('.', ',')} %`}</span>
        <span style={{ fontSize: '0.8rem', color: '#4a5568', textTransform: 'uppercase', letterSpacing: '0.04em' }}>armas operativas</span>
      </div>
      <div style={{ flex: '1 1 260px', fontSize: '0.88rem', color: '#4a5568' }}>
        {total === 0
          ? 'Todavía no hay armas registradas.'
          : completo
            ? `Las ${total} armas están operativas.`
            : `${operativas} de ${total} operativas: ${faltan} ${faltan === 1 ? 'arma necesita atención' : 'armas necesitan atención'}.`}
        {sinMantenimiento > 0 && <div style={{ fontSize: '0.78rem', color: '#718096' }}>{sinMantenimiento} sin mantenimiento registrado (no restan, pero conviene registrarlo).</div>}
        {detalle}
      </div>
      {onVer && !completo && <button type="button" className="btn-secondary" onClick={onVer}>Ver armas</button>}
    </div>
  );
}
