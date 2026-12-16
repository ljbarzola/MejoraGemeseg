/** Etiqueta discreta de un pedido a nombre de una entidad que no está registrada. */
export default function SinRegistrarTag({ motivo }: { motivo?: string | null }) {
  return (
    <span
      className="status-badge"
      title={motivo ? `Entidad sin registrar · ${motivo}` : 'Entidad sin registrar: no está en Entidades'}
      style={{ background: '#edf2f7', color: '#4a5568', fontSize: '0.68rem', padding: '1px 8px', marginLeft: 6, whiteSpace: 'nowrap' }}
    >
      Sin registrar
    </span>
  );
}
