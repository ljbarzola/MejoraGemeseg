import { useEffect } from 'react';
import { CheckCircle2, X } from 'lucide-react';

/**
 * Mensaje de «listo» tras registrar algo (entrega, asignación, devolución…): se queda unos segundos arriba de la
 * pestaña y se puede cerrar. `InventarioPage` lo guarda en un estado y las pestañas lo piden con `onAviso(texto)`.
 */
export default function AvisoExito({ texto, onCerrar, onDeshacer }: { texto: string; onCerrar: () => void; onDeshacer?: () => void }) {
  useEffect(() => {
    // Con «Deshacer» se da más tiempo para alcanzarlo.
    const t = window.setTimeout(onCerrar, onDeshacer ? 20000 : 8000);
    return () => window.clearTimeout(t);
  }, [texto, onCerrar, onDeshacer]);
  return (
    <div role="status" data-testid="inventario-aviso-exito" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', marginBottom: 14, borderRadius: 10, background: '#f0fff4', border: '1px solid #9ae6b4', color: '#22543d', fontSize: '0.9rem' }}>
      <CheckCircle2 size={18} aria-hidden="true" />
      <span style={{ flex: 1 }}>{texto}</span>
      {onDeshacer && <button type="button" className="btn-secondary btn-compacto" onClick={onDeshacer}>Deshacer</button>}
      <button type="button" onClick={onCerrar} aria-label="Cerrar aviso" style={{ background: 'none', border: 0, cursor: 'pointer', color: 'inherit', display: 'flex' }}><X size={16} /></button>
    </div>
  );
}
