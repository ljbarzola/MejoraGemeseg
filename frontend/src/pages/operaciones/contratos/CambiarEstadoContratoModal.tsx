import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, RotateCcw } from 'lucide-react';
import { finalizarContrato, reactivarContrato } from '../../../services/contratacion-publica.service';

/**
 * «Finalizar contrato» y «Reactivar contrato», cada uno con su propia confirmación.
 *  - Finalizar: el contrato queda como Finalizado con todo su historial (puestos, horarios, informes); no se borra nada.
 *  - Reactivar: un contrato Finalizado vuelve a estar Activo.
 * Solo lo abre quien puede escribir en el módulo desde donde se trabaja (el servidor lo vuelve a comprobar).
 */
export default function CambiarEstadoContratoModal({
  contrato,
  accion,
  onClose,
  onDone,
}: {
  contrato: { id: number; numero: string };
  accion: 'finalizar' | 'reactivar';
  onClose: () => void;
  onDone: () => void;
}) {
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  const finalizar = accion === 'finalizar';

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const confirmar = async () => {
    setTrabajando(true);
    setError('');
    try {
      await (finalizar ? finalizarContrato(contrato.id) : reactivarContrato(contrato.id));
      onDone();
    } catch (err: any) {
      setError(
        err?.response?.data?.message ||
          (finalizar ? 'No se pudo finalizar el contrato. Inténtalo de nuevo.' : 'No se pudo reactivar el contrato. Inténtalo de nuevo.'),
      );
      setTrabajando(false);
    }
  };

  return (
    <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={trabajando ? undefined : onClose}>
      <div className="modal" style={{ maxWidth: '460px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {finalizar ? <CheckCircle2 size={18} /> : <RotateCcw size={18} />}
            {finalizar ? 'Finalizar contrato' : 'Reactivar contrato'}
          </h3>
        </div>
        <div className="modal-body" style={{ color: '#2d3748', lineHeight: 1.5 }}>
          {error && <div className="form-error" ref={errorRef}>{error}</div>}
          {finalizar ? (
            <>
              <p style={{ margin: '0 0 8px' }}>
                Vas a finalizar el contrato <strong>{contrato.numero}</strong>.
              </p>
              <p style={{ margin: 0 }}>
                No se borra nada: sigue en la lista como Finalizado con sus puestos, horarios e informes. Si te equivocas,
                lo puedes volver a activar con «Reactivar contrato».
              </p>
            </>
          ) : (
            <>
              <p style={{ margin: '0 0 8px' }}>
                Vas a reactivar el contrato <strong>{contrato.numero}</strong>.
              </p>
              <p style={{ margin: 0 }}>Volverá a aparecer como Activo, con todo lo que ya tenía registrado.</p>
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={trabajando}>Cancelar</button>
          <button type="button" className="auth-btn" onClick={confirmar} disabled={trabajando}>
            {trabajando ? (finalizar ? 'Finalizando…' : 'Reactivando…') : finalizar ? 'Finalizar contrato' : 'Reactivar contrato'}
          </button>
        </div>
      </div>
    </div>
  );
}
