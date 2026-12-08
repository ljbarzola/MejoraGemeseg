import { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  deleteContrato,
  getImpactoEliminacionContrato,
  updateContrato,
  type ImpactoEliminacionContrato,
} from '../../../services/contratacion-publica.service';

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * «Eliminar contrato» sin sorpresas. Eliminar borra de golpe sus puestos, horarios, adendas, adjuntos e
 * informes, así que:
 *  - si el contrato tiene puestos, horarios, informes o renovaciones, NO se ofrece eliminar: se ofrece
 *    «Finalizar» (queda en la lista como Finalizado y no se pierde nada);
 *  - si está vacío (solo puede tener adendas o adjuntos), se dice exactamente qué se borra y hay que
 *    escribir el número del contrato para confirmar.
 */
export default function EliminarContratoModal({
  contratoId,
  onClose,
  onDone,
}: {
  contratoId: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const [impacto, setImpacto] = useState<ImpactoEliminacionContrato | null>(null);
  const [cargando, setCargando] = useState(true);
  const [escrito, setEscrito] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivo = true;
    getImpactoEliminacionContrato(contratoId)
      .then((i) => { if (vivo) setImpacto(i); })
      .catch((err) => { if (vivo) setError(err?.response?.data?.message || 'No se pudo revisar el contrato. Cierra esta ventana e inténtalo de nuevo.'); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [contratoId]);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const finalizar = async () => {
    setTrabajando(true);
    setError('');
    try {
      await updateContrato(contratoId, { estado: 'FINALIZADO' });
      onDone();
    } catch (err: any) {
      setError(err?.response?.data?.message || 'No se pudo finalizar el contrato. Inténtalo de nuevo.');
      setTrabajando(false);
    }
  };

  const eliminar = async () => {
    if (!impacto) return;
    setTrabajando(true);
    setError('');
    try {
      await deleteContrato(contratoId, escrito.trim());
      onDone();
    } catch (err: any) {
      setError(err?.response?.data?.message || 'No se pudo eliminar el contrato. Inténtalo de nuevo.');
      setTrabajando(false);
    }
  };

  const tieneHistorial = !!impacto && !impacto.puedeEliminar;
  const confirmado = !!impacto && escrito.trim() === impacto.numero.trim();

  return (
    <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={trabajando ? undefined : onClose}>
      <div className="modal" style={{ maxWidth: '480px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={18} color="#c53030" />
            {tieneHistorial ? 'Este contrato no se puede eliminar' : 'Eliminar contrato'}
          </h3>
        </div>
        <div className="modal-body" style={{ color: '#2d3748', lineHeight: 1.5 }}>
          {error && (
            <div className="form-error" ref={errorRef}>{error}</div>
          )}
          {cargando && <div>Revisando qué contiene el contrato…</div>}

          {impacto && tieneHistorial && (
            <>
              <p style={{ margin: '0 0 8px' }}>
                El contrato <strong>{impacto.numero}</strong> ya tiene información registrada:
              </p>
              <ul style={{ margin: '0 0 10px', paddingLeft: 20 }}>
                {impacto.puestos > 0 && <li>{plural(impacto.puestos, 'puesto de servicio', 'puestos de servicio')}</li>}
                {impacto.horarios > 0 && <li>{plural(impacto.horarios, 'horario mensual', 'horarios mensuales')}</li>}
                {impacto.informes > 0 && <li>{plural(impacto.informes, 'informe mensual', 'informes mensuales')}</li>}
                {impacto.renovaciones > 0 && <li>{plural(impacto.renovaciones, 'renovación', 'renovaciones')}</li>}
                {impacto.adendas > 0 && <li>{plural(impacto.adendas, 'adenda', 'adendas')}</li>}
                {impacto.adjuntos > 0 && <li>{plural(impacto.adjuntos, 'archivo adjunto', 'archivos adjuntos')}</li>}
              </ul>
              <p style={{ margin: 0 }}>
                Eliminarlo borraría todo eso y no se puede deshacer, por eso no se permite. Si el contrato ya terminó,
                <strong> márcalo como Finalizado</strong>: sigue en la lista con todo su historial y deja de aparecer como activo.
              </p>
            </>
          )}

          {impacto && !tieneHistorial && (
            <>
              <p style={{ margin: '0 0 8px' }}>
                Vas a eliminar el contrato <strong>{impacto.numero}</strong>. No tiene puestos, horarios ni informes.
                Se borrará solo esto{impacto.adendas + impacto.adjuntos === 0 ? ': nada más (el contrato está vacío)' : ':'}
              </p>
              {impacto.adendas + impacto.adjuntos > 0 && (
                <ul style={{ margin: '0 0 10px', paddingLeft: 20 }}>
                  {impacto.adendas > 0 && <li>{plural(impacto.adendas, 'adenda', 'adendas')}</li>}
                  {impacto.adjuntos > 0 && <li>{plural(impacto.adjuntos, 'archivo adjunto', 'archivos adjuntos')}</li>}
                </ul>
              )}
              <p style={{ margin: '0 0 8px' }}>Esta acción no se puede deshacer.</p>
              <label htmlFor="eliminar-contrato-numero" style={{ display: 'block', fontSize: '0.85rem', marginBottom: 4 }}>
                Para confirmar, escribe el número del contrato: <strong>{impacto.numero}</strong>
              </label>
              <input
                id="eliminar-contrato-numero"
                type="text"
                value={escrito}
                onChange={(e) => setEscrito(e.target.value)}
                placeholder={impacto.numero}
                autoComplete="off"
                autoFocus
                style={{ width: '100%' }}
              />
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={trabajando}>
            {tieneHistorial ? 'Cerrar' : 'Cancelar'}
          </button>
          {tieneHistorial && impacto?.estado === 'ACTIVO' && (
            <button type="button" className="auth-btn" onClick={finalizar} disabled={trabajando}>
              {trabajando ? 'Finalizando…' : 'Finalizar contrato'}
            </button>
          )}
          {impacto && !tieneHistorial && (
            <button
              type="button"
              className="auth-btn"
              style={{ background: '#c53030', borderColor: '#c53030' }}
              onClick={eliminar}
              disabled={!confirmado || trabajando}
            >
              {trabajando ? 'Eliminando…' : 'Eliminar contrato'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
