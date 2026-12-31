import { useEffect, useRef } from 'react';
import ConfirmDialog from './ConfirmDialog';

/**
 * Aviso para quien intenta hacer algo que es solo de administradores (hoy: el
 * Gerente, que ve las pantallas administrativas en solo lectura). Siempre se le
 * dice por qué no puede y a quién acudir, en vez de ocultar el botón o dejarlo
 * muerto. `accion` completa la frase "…para que ___" (ej. "cree el usuario").
 */
export default function SoloAdminDialog({
  accion,
  onClose,
}: {
  accion: string;
  onClose: () => void;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const cerrar = useRef(onClose);
  useEffect(() => { cerrar.current = onClose; });

  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    caja.current?.querySelector('button')?.focus();
    // En captura y sin dejarlo seguir: Escape cierra este aviso, no la ventana que tenga debajo.
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      cerrar.current();
    };
    window.addEventListener('keydown', alTeclear, true);
    return () => { window.removeEventListener('keydown', alTeclear, true); antes?.focus(); };
  }, []);

  return (
    <div ref={caja} role="alertdialog" aria-modal="true" aria-label="No tienes permiso para esto">
      <ConfirmDialog
        title="No tienes permiso para esto"
        message={`No tienes permiso para hacer esto: tu acceso a esta pantalla es de solo lectura (o es una acción reservada a administradores). Pide a un administrador de tu empresa que ${accion}.`}
        confirmLabel="Entendido"
        hideCancel
        onConfirm={onClose}
        onCancel={onClose}
      />
    </div>
  );
}
