/** Chip «Pública / Privada» con los mismos colores en RRHH y Contratación Pública (2026-12-28): azul y morado. */
const COLOR = { PUBLICA: { background: '#bfdbfe', color: '#1d4ed8' }, PRIVADA: { background: '#e9d8fd', color: '#6b46c1' } };

export default function ChipTipoEntidad({ tipo }: { tipo?: 'PUBLICA' | 'PRIVADA' | string | null }) {
  const privada = tipo === 'PRIVADA';
  return <span className="status-badge" style={privada ? COLOR.PRIVADA : COLOR.PUBLICA}>{privada ? 'Privada' : 'Pública'}</span>;
}
