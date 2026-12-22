import { useEffect, useState } from 'react';
import ConfirmDialog from './ConfirmDialog';
import { EVENTO_DESCARTAR, marcarDialogoDescartar, type DetalleDescartar } from '../../utils/cierreDeModales';

/**
 * «¿Descartar lo que escribiste?»: el aviso que sale al cerrar una ventana con datos sin guardar (clic afuera o Esc).
 * Se monta una sola vez junto a <App/> en main.tsx; la lógica de qué ventanas tienen cambios está en
 * `utils/cierreDeModales.ts`.
 */
export default function DescartarCambiosGlobal() {
  const [pendiente, setPendiente] = useState<DetalleDescartar | null>(null);

  useEffect(() => {
    const alPedir = (e: Event) => setPendiente((e as CustomEvent<DetalleDescartar>).detail);
    window.addEventListener(EVENTO_DESCARTAR, alPedir);
    return () => window.removeEventListener(EVENTO_DESCARTAR, alPedir);
  }, []);

  useEffect(() => {
    marcarDialogoDescartar(!!pendiente);
    if (!pendiente) return;
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') setPendiente(null); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [pendiente]);

  if (!pendiente) return null;
  return (
    <div style={{ position: 'relative', zIndex: 5000 }}>
      <ConfirmDialog
        title="¿Descartar lo que escribiste?"
        message="Si sales ahora, se pierde lo que llevas escrito en esta ventana."
        confirmLabel="Descartar"
        cancelLabel="Seguir editando"
        danger
        onConfirm={() => { const p = pendiente; setPendiente(null); p.continuar(); }}
        onCancel={() => setPendiente(null)}
      />
    </div>
  );
}
