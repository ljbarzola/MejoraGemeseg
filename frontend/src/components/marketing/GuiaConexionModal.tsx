import { useEffect } from 'react';
import { X } from 'lucide-react';
import { canalPorClave } from './marketingCanales';
import { GUIAS_CONEXION } from './guiasConexion';

/** Panel «Cómo conectar» de un canal. El contenido sale de guiasConexion.ts. */
export default function GuiaConexionModal({ canal, onClose }: { canal: string; onClose: () => void }) {
  const info = canalPorClave(canal);
  const guia = GUIAS_CONEXION[canal];

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose]);

  if (!info || !guia) return null;

  return (
    // Solo se cierra si el clic empezó en el fondo (un arrastre que empieza dentro no la cierra).
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal modal-ventas-md" role="dialog" aria-modal="true" aria-label={`${info.disponible ? 'Cómo conectar' : 'Qué incluirá'} ${info.nombre}`}>
        <div className="modal-header">
          <h3 className="mkt-guia-titulo">
            <span aria-hidden="true">{info.icono}</span> {info.disponible ? 'Cómo conectar' : 'Qué incluirá'}: {info.nombre}
          </h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body mkt-guia">
          {guia.proximamente && (
            <p className="mkt-guia-proximo">
              <span className="mkt-int-estado mkt-int-estado--demo">Disponible próximamente</span>
              <span>
                {guia.avisoProximo ?? 'Hoy esta conexión es de demostración. Los pasos son los que seguirás cuando esté activa.'}
                {guia.mientrasTanto ? ` ${guia.mientrasTanto}` : ''}
              </span>
            </p>
          )}

          <h4>Antes de empezar</h4>
          <ul className="mkt-guia-lista">
            {guia.antes.map((t) => <li key={t}>{t}</li>)}
          </ul>

          <h4>Pasos</h4>
          <ol className="mkt-guia-pasos">
            {guia.pasos.map((t, i) => (
              <li key={t}>
                <span className="mkt-int-numero">{i + 1}</span>
                <span>{t}</span>
              </li>
            ))}
          </ol>

          <h4>Problemas comunes</h4>
          <ul className="mkt-guia-problemas">
            {guia.problemas.map((p) => (
              <li key={p.problema}>
                <strong>{p.problema}</strong>
                <span>{p.solucion}</span>
              </li>
            ))}
          </ul>

          <p className="mkt-guia-alcance"><strong>Qué podrá hacer la app:</strong> {guia.alcance}</p>
        </div>
        <div className="modal-actions">
          <button type="button" className="auth-btn" onClick={onClose}>Entendido</button>
        </div>
      </div>
    </div>
  );
}
