import type { CPTipoPedido } from '../../types/contratacion-publica';

/** Etiqueta discreta del pedido: «General» (documento de la empresa) o «Proceso» (por participar). Las entidades no llevan. */
export default function TipoPedidoTag({ tipo }: { tipo?: CPTipoPedido | null }) {
  if (!tipo || tipo === 'ENTIDAD') return null;
  const general = tipo === 'GENERAL';
  return (
    <span
      className="status-badge"
      title={general ? 'Documento general de la empresa: no es de una entidad' : 'Proceso por participar: no está registrado como entidad'}
      style={{ background: '#edf2f7', color: '#4a5568', fontSize: '0.68rem', padding: '1px 8px', marginLeft: 6, whiteSpace: 'nowrap' }}
    >
      {general ? 'General' : 'Proceso'}
    </span>
  );
}
