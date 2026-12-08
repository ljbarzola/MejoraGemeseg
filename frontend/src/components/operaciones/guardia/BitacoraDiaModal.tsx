import { useEffect } from 'react';
import BitacoraAppLinea from './BitacoraAppLinea';
import { fechaConDia } from '../../../utils/bitacoras';
import { hoyEcuador } from '../../../utils/bitacoraFechas';
import '../../../styles/operaciones-bitacoras.css';

/** «Bitácora del día» de un puesto con la app del guardia (Resumen › Hoy). Hoy se refresca cada 60 s. */
export default function BitacoraDiaModal({ puestoId, puestoNombre, entidadNombre, fecha, onClose }: {
  puestoId: number;
  puestoNombre: string;
  entidadNombre: string;
  fecha: string;
  onClose: () => void;
}) {
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-label={`Bitácora del día de ${puestoNombre}`} onClick={(e) => e.stopPropagation()} data-testid="bitacora-dia-modal">
        <div className="modal-header">
          <h3 className="bt-modal-titulo">
            Bitácora del día · {puestoNombre}
            <small>{entidadNombre} · {fechaConDia(fecha)}</small>
          </h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          <BitacoraAppLinea puestoId={puestoId} fecha={fecha} recientePrimero refrescarCadaMs={fecha === hoyEcuador() ? 60_000 : undefined} />
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}
