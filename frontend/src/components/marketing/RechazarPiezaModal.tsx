import { useState } from 'react';
import { X } from 'lucide-react';
import ErrorAviso from './ErrorAviso';

const MOTIVOS = ['El tono no es el de la empresa', 'Promete precios o resultados', 'Falta el llamado a la acción', 'El texto es muy largo', 'Los datos no son correctos'];

/** Pide el motivo con el que se rechaza una pieza: lo ve quien la preparó para corregirla. */
export default function RechazarPiezaModal({
  titulo,
  onClose,
  onRechazar,
}: {
  titulo: string;
  onClose: () => void;
  /** Debe lanzar el error si falla; el mensaje se muestra dentro de la ventana. */
  onRechazar: (motivo: string) => Promise<void>;
}) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const enviar = async () => {
    if (motivo.trim().length < 3) {
      setError('Escribe el motivo del rechazo para que se pueda corregir.');
      return;
    }
    setEnviando(true);
    setError('');
    try {
      await onRechazar(motivo.trim());
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo rechazar la pieza.');
      setEnviando(false);
    }
  };
  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal modal-ventas-sm">
        <div className="modal-header">
          <h3>Rechazar pieza</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <ErrorAviso mensaje={error} />
          <p className="marketing-nota">
            Dile a quien la preparó qué hay que corregir en «{titulo}». La pieza queda rechazada hasta que la corrija y la envíe otra vez.
          </p>
          <div className="marketing-chips" style={{ margin: '10px 0' }}>
            {MOTIVOS.map((m) => (
              <button key={m} type="button" className="marketing-chip" onClick={() => setMotivo((p) => (p ? `${p}. ${m}` : m))}>{m}</button>
            ))}
          </div>
          <div className="form-group">
            <label htmlFor="marketing-motivo-rechazo">Motivo</label>
            <textarea id="marketing-motivo-rechazo" rows={4} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej. Quita el precio y agrega cómo contactarnos." />
          </div>
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="auth-btn" disabled={enviando} onClick={enviar}>{enviando ? 'Rechazando...' : 'Rechazar pieza'}</button>
        </div>
      </div>
    </div>
  );
}
