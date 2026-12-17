import type { CPTipoPedido } from '../../types/contratacion-publica';

/** Etiqueta discreta del pedido: «General» (documento de la empresa) o «Proceso» (por participar). Las entidades no llevan. */
export default function TipoPedidoTag({ tipo, conEntidad = false }: { tipo?: CPTipoPedido | null; conEntidad?: boolean }) {
  // «General» no lleva etiqueta (ya lo dice el texto); «Entidad» solo donde se mezclan los tres tipos.
  if (!tipo || tipo === 'GENERAL' || (tipo === 'ENTIDAD' && !conEntidad)) return null;
  const entidad = tipo === 'ENTIDAD';
  return (
    <span
      className="status-badge"
      title={entidad ? 'Entidad registrada' : 'Proceso por participar: no está registrado como entidad'}
      style={{ background: '#edf2f7', color: '#4a5568', fontSize: '0.68rem', padding: '1px 8px', marginLeft: 6, whiteSpace: 'nowrap' }}
    >
      {entidad ? 'Entidad' : 'Proceso'}
    </span>
  );
}
