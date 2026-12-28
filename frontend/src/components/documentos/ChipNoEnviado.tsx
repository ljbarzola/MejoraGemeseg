/** Un pedido en borrador se llama igual en todas partes: «No enviado», en ámbar (2026-12-28). */
export default function ChipNoEnviado() {
  return <span className="status-badge" style={{ background: '#feebc8', color: '#975a16' }} title="Está en borrador: todavía no le llega a nadie">No enviado</span>;
}
