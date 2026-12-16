/** Una cifra del inventario con su etiqueta; en rojo si es una alerta y vale más de cero. Con `onClick` abre su lista. */
export default function Cifra({ valor, etiqueta, alerta, onClick, detalle }: { valor: number; etiqueta: string; alerta?: boolean; onClick?: () => void; detalle?: string }) {
  const color = alerta && valor > 0 ? '#c53030' : 'var(--azul-oscuro)';
  const contenido = (
    <>
      <span style={{ fontSize: '1.5rem', fontWeight: 800, color, lineHeight: 1 }}>{valor}</span>
      <span style={{ fontSize: '0.78rem', color: '#718096', textTransform: 'uppercase', letterSpacing: '0.04em', textDecoration: onClick ? 'underline dotted' : undefined, textUnderlineOffset: 3 }}>{etiqueta}</span>
      {detalle && <span style={{ fontSize: '0.78rem', color: '#718096' }}>{detalle}</span>}
    </>
  );
  const caja: React.CSSProperties = { display: 'flex', alignItems: 'baseline', gap: 6 };
  return onClick ? (
    <button type="button" onClick={onClick} title="Ver la lista" style={{ ...caja, background: 'none', border: 0, padding: 0, cursor: 'pointer', font: 'inherit', textAlign: 'left' }}>{contenido}</button>
  ) : (
    <div style={caja}>{contenido}</div>
  );
}
