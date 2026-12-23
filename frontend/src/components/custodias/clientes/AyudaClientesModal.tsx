import { useEffect } from 'react';

const PASOS: { titulo: string; texto: string }[] = [
  { titulo: 'Qué es esta lista', texto: 'Los clientes a los que les prestas custodia: los que agregas aquí, los que ya tienen viajes y los que llegan de Ventas cuando ganas una custodia. Es el mismo registro de la lista de clientes de Ventas, pero aquí solo ves y editas los datos para comunicarte con ellos.' },
  { titulo: 'Quitar de la lista', texto: '«Quitar de la lista» solo oculta al cliente en Custodias: sigue en Ventas y no se borra ningún viaje ni contrato. Con «Mostrar quitados» lo ves de nuevo y lo puedes restaurar.' },
  { titulo: 'Portal del cliente', texto: 'Cada cliente puede entrar a un portal propio, con su correo y una contraseña que él mismo crea, para ver SOLO sus viajes: los que van en camino con su ubicación en el mapa, el historial, las fotos del recorrido y la guía y el reporte de trazabilidad en PDF. También ve los procedimientos que marques como visibles para clientes. El portal lleva el logo y los colores de tu empresa.' },
  { titulo: 'Dar acceso al portal', texto: 'En la fila del cliente, «Acceso al portal» → «Dar acceso»: escribe el nombre y el correo de la persona. Le llega un correo con un enlace para crear su contraseña (vale 72 horas y sirve una sola vez). Si el correo no sale, te mostramos el enlace para que lo copies y se lo mandes por WhatsApp. Puedes dar acceso a varias personas del mismo cliente.' },
  { titulo: 'Reenviar, desactivar y activar', texto: '«Reenviar enlace» genera un enlace nuevo (el anterior deja de servir): sirve si el enlace venció o si la persona olvidó su contraseña. «Desactivar» cierra al instante las sesiones de esa persona y le impide volver a entrar, sin borrar nada; «Activar» le devuelve el acceso. «Pendiente» significa que aún no creó su contraseña.' },
  { titulo: 'Qué ve y qué no ve el cliente', texto: 'Solo sus viajes. No ve cédulas ni teléfonos del personal, ni costos, ni alertas internas: una marcación tardía o una parada no autorizada se muestra como una marcación o parada normal. Quien no tiene permiso de escritura en Operaciones puede ver la lista de accesos pero no cambiarla.' },
];

/** «?» de Custodias › Clientes: qué es la lista y cómo funciona el portal del cliente (texto para quien usa el sistema). */
export default function AyudaClientesModal({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose]);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" role="dialog" aria-modal="true" aria-label="Cómo funcionan los clientes de Custodias" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Clientes de Custodias</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          {PASOS.map((p) => (
            <div key={p.titulo}>
              <strong style={{ color: '#1e3a5f' }}>{p.titulo}</strong>
              <p style={{ margin: '2px 0 0', fontSize: '0.88rem', color: '#4a5568', lineHeight: 1.5 }}>{p.texto}</p>
            </div>
          ))}
        </div>
        <div className="modal-actions">
          <button type="button" className="auth-btn" onClick={onClose}>Entendido</button>
        </div>
      </div>
    </div>
  );
}
