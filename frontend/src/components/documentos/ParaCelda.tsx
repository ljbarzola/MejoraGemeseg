import type { CPDocumentoBandeja } from '../../types/contratacion-publica';
import TipoPedidoTag from '../contratacion-publica/TipoPedidoTag';

/** Columna «Para»: «General» en gris para un documento de la empresa; si no, el nombre con una etiqueta pequeña (Entidad / Proceso). */
export default function ParaCelda({ f }: { f: CPDocumentoBandeja }) {
  if (f.tipoPedido === 'GENERAL') return <span style={{ color: '#718096' }}>General</span>;
  return (
    <>
      <span className="truncate" title={f.entidadNombre}>{f.entidadNombre}</span>
      <TipoPedidoTag tipo={f.tipoPedido} conEntidad />
    </>
  );
}
