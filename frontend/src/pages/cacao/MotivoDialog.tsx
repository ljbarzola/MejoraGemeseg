import { useEffect, useState } from 'react';
import '../../components/common/select-flecha.css';
import { getCacaoMotivos, type TipoMotivo } from '../../services/cacao.service';
import FaltaLista from '../../components/common/FaltaLista';
import { Seccion, Rejilla, Campo } from './ui';

interface MotivoDialogProps {
  /** Qué catálogo de motivos usar: el de liquidaciones o el de pagos y cobros. */
  tipo: TipoMotivo;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: (motivo: string) => void;
  onCancel: () => void;
  /** Ejemplo de motivo que se ve de pista en la casilla, sin «Ej.:» (se lo pone el diálogo). */
  ejemplo?: string;
}

/**
 * Pide el motivo de un rechazo o una anulación. Si la empresa armó su catálogo (Cacao →
 * Configuración → Motivos) se elige de ahí, con un detalle opcional; mientras no tenga ninguno, o si no
 * se pudo cargar, se escribe a mano como siempre. El servidor guarda el motivo como texto, así que
 * lo registrado no cambia si el catálogo cambia después.
 */
export default function MotivoDialog({ tipo, title, message, confirmLabel, onConfirm, onCancel, ejemplo }: MotivoDialogProps) {
  const [motivos, setMotivos] = useState<{ id: number; nombre: string }[] | null>(null);
  const [elegido, setElegido] = useState('');
  const [detalle, setDetalle] = useState('');
  const [texto, setTexto] = useState('');

  useEffect(() => {
    let vigente = true;
    getCacaoMotivos(tipo)
      .then((lista) => { if (vigente) setMotivos(lista); })
      .catch(() => { if (vigente) setMotivos([]); });
    return () => { vigente = false; };
  }, [tipo]);

  if (motivos === null) {
    return (
      <div className="modal-overlay" style={{ zIndex: 1100 }}>
        <div className="modal" style={{ maxWidth: '440px' }}>
          <div className="modal-body"><div className="loading-state">Cargando motivos...</div></div>
        </div>
      </div>
    );
  }

  const cabecera = (
    <div className="modal-header">
      <h3>{title}</h3>
      <button type="button" className="modal-close" onClick={onCancel} aria-label="Cerrar">✕</button>
    </div>
  );

  // Sin catálogo: texto libre, con su etiqueta «Motivo» y el mismo formato de las demás ventanas.
  if (motivos.length === 0) {
    const confirmarTexto = () => { if (texto.trim()) onConfirm(texto); };
    return (
      <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={onCancel}>
        <div className="modal modal-ventas-sm cc-modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
          {cabecera}
          <div className="modal-body">
            <p style={{ margin: '0 0 4px', color: '#2d3748', lineHeight: 1.5, fontSize: '0.88rem' }}>{message}</p>
            <Rejilla>
              <Campo etiqueta="Motivo" htmlFor="mot-libre" obligatorio ancho={12}>
                <input id="mot-libre" type="text" autoFocus value={texto} onChange={(e) => setTexto(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') confirmarTexto(); }} placeholder={`Ej.: ${ejemplo ?? 'error de digitación'}`} />
              </Campo>
            </Rejilla>
          </div>
          <div className="modal-actions">
            <FaltaLista faltan={texto.trim() ? [] : [{ id: 'mot-libre', etiqueta: 'Motivo' }]} />
            <button type="button" onClick={onCancel} className="btn-secondary">Cancelar</button>
            <button type="button" onClick={confirmarTexto} className="auth-btn" disabled={!texto.trim()}>{confirmLabel}</button>
          </div>
        </div>
      </div>
    );
  }

  const confirmar = () => {
    if (!elegido) return;
    const extra = detalle.trim();
    onConfirm(extra ? `${elegido}: ${extra}` : elegido);
  };

  return (
    <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={onCancel}>
      <div className="modal modal-ventas-sm cc-modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        {cabecera}
        <div className="modal-body">
          <p style={{ margin: '0 0 4px', color: '#2d3748', lineHeight: 1.5, fontSize: '0.88rem' }}>{message}</p>
          <Seccion titulo="Motivo">
            <Rejilla>
              <Campo etiqueta="Motivo" htmlFor="mot-1" obligatorio ancho={12}>
                <select id="mot-1" className="select-flecha" value={elegido} onChange={(e) => setElegido(e.target.value)} autoFocus>
                  <option value="">Selecciona un motivo...</option>
                  {motivos.map((m) => <option key={m.id} value={m.nombre}>{m.nombre}</option>)}
                </select>
              </Campo>
              <Campo etiqueta="Detalle (opcional)" htmlFor="mot-2" ancho={12}>
                <input id="mot-2" type="text" maxLength={300} value={detalle} onChange={(e) => setDetalle(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') confirmar(); }} placeholder={ejemplo ? `Ej.: ${ejemplo}` : 'Algo que quieras dejar anotado'} />
              </Campo>
            </Rejilla>
          </Seccion>
        </div>
        <div className="modal-actions">
          <FaltaLista faltan={elegido ? [] : [{ id: 'mot-1', etiqueta: 'Motivo' }]} />
          <button onClick={onCancel} className="btn-secondary">Cancelar</button>
          <button onClick={confirmar} className="auth-btn" disabled={!elegido}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
