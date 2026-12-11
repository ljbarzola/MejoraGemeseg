import { useState } from 'react';
import ErrorBanner from '../common/ErrorBanner';
import { probarCorreoEnvio, type ModuloCorreo } from '../../services/entidades.service';
import { getUser } from '../../services/auth.service';

/**
 * Diálogo de «Enviar correo de prueba» (2026-12-11), el mismo para todos los paneles de correo de envío (módulos y Mi Empresa):
 * se elige a qué correo llega la prueba (por defecto, el de quien la pide) y se muestra el resultado aquí mismo.
 */
export default function PruebaCorreoModal({ modulo, onCerrar }: { modulo: ModuloCorreo | 'GENERAL'; onCerrar: () => void }) {
  const [para, setPara] = useState(getUser()?.email ?? '');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const [resultado, setResultado] = useState('');

  const enviar = async () => {
    setError('');
    setResultado('');
    if (!para.trim()) {
      setError('Escribe a qué correo enviar la prueba.');
      return;
    }
    setEnviando(true);
    try {
      const r = await probarCorreoEnvio(modulo, para.trim());
      setResultado(`Enviado a ${r.enviadoA.join(', ')} desde ${r.desde}. Revisa la bandeja de entrada y spam.`);
    } catch (err: any) {
      const m = err.response?.data?.message;
      setError((Array.isArray(m) ? m[0] : m) || 'No se pudo enviar el correo de prueba. Inténtalo de nuevo.');
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onCerrar}>
      <div className="modal modal-ventas-sm" role="dialog" aria-modal="true" aria-labelledby="prueba-correo-titulo" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 id="prueba-correo-titulo">Enviar correo de prueba</h3>
          <button type="button" className="modal-close" onClick={onCerrar} aria-label="Cerrar">✕</button>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); void enviar(); }}>
          <div className="modal-body">
            <ErrorBanner mensaje={error} />
            {resultado && (
              <div style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: 8, padding: '8px 12px', marginBottom: 12, fontSize: '0.84rem', fontWeight: 600 }}>
                {resultado}
              </div>
            )}
            <div className="form-group">
              <label htmlFor="prueba-correo-para">Enviar a</label>
              <input
                id="prueba-correo-para"
                type="email"
                value={para}
                onChange={(e) => { setPara(e.target.value); setResultado(''); }}
                placeholder="nombre@empresa.com"
                autoFocus
              />
              <p style={{ fontSize: '0.74rem', color: '#a0aec0', margin: '4px 0 0' }}>
                Se envía un correo breve con el módulo, el remitente y la fecha, usando la casilla guardada.
              </p>
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onCerrar} disabled={enviando}>Cerrar</button>
            <button type="submit" className="auth-btn" disabled={enviando}>
              {enviando ? 'Enviando...' : resultado ? 'Enviar otra vez' : 'Enviar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
