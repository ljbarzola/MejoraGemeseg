import { useEffect, useRef, useState } from 'react';
import { Send, X } from 'lucide-react';
import ConfirmDialog from '../common/ConfirmDialog';
import ErrorBanner from '../common/ErrorBanner';
import ChipNoEnviado from './ChipNoEnviado';
import { enviarSolicitud } from '../../services/contratacion-publica.service';
import { mensajeError } from '../../utils/entregasCp';

/** Justo después de «Guardar como borrador»: dice que aún no le llega a nadie y deja enviarlo ahí mismo. */
export default function AvisoBorrador({ solicitudId, onEnviado, onCerrar }: { solicitudId: number; onEnviado: (texto: string) => void; onCerrar: () => void }) {
  const [confirmando, setConfirmando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [solicitudId, error]);

  const enviar = async () => {
    setConfirmando(false);
    setEnviando(true);
    setError('');
    try {
      await enviarSolicitud(solicitudId);
      onEnviado('Pedido enviado. Ya se avisó a quien debe entregarlo.');
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo enviar el pedido. Inténtalo de nuevo.'));
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div ref={ref}>
      <ErrorBanner mensaje={error} />
      <div role="status" data-testid="aviso-borrador" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 14px', marginBottom: 14, borderRadius: 10, background: '#fffaf0', border: '1px solid #f6ad55', color: '#744210', fontSize: '0.9rem' }}>
        <ChipNoEnviado />
        <span style={{ flex: '1 1 260px' }}>Borrador guardado: <strong>todavía no le llega a nadie</strong>.</span>
        <button type="button" className="auth-btn btn-compacto" onClick={() => setConfirmando(true)} disabled={enviando}><Send size={14} aria-hidden /> {enviando ? 'Enviando…' : 'Enviar ahora'}</button>
        <button type="button" onClick={onCerrar} aria-label="Cerrar aviso" style={{ background: 'none', border: 0, cursor: 'pointer', color: 'inherit', display: 'flex' }}><X size={16} /></button>
      </div>
      {confirmando && (
        <ConfirmDialog
          title="Enviar el pedido"
          message="Se avisará a quien debe entregarlo. ¿Enviar?"
          confirmLabel="Enviar pedido"
          onCancel={() => setConfirmando(false)}
          onConfirm={() => void enviar()}
        />
      )}
    </div>
  );
}
