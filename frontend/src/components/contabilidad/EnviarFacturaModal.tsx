import { useCallback, useEffect, useState } from 'react';
import FormModal from '../common/FormModal';
import { enviarFactura, getEnviosFactura, type EnvioFactura, type FacturaDetalle } from '../../services/contabilidad.service';
import { mensajeDe, textoDia } from '../../utils/facturacion';

/** Envía el PDF de una factura emitida por correo y muestra todos los intentos, para ver cuáles fallaron. */
export default function EnviarFacturaModal({
  factura, onClose, onEnviado,
}: {
  factura: FacturaDetalle;
  onClose: () => void;
  onEnviado: () => void;
}) {
  const [correo, setCorreo] = useState(factura.clienteEmail ?? '');
  const [envios, setEnvios] = useState<EnvioFactura[] | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');

  const cargar = useCallback(() => {
    getEnviosFactura(factura.id).then(setEnvios).catch(() => setEnvios([]));
  }, [factura.id]);
  useEffect(cargar, [cargar]);

  async function enviar() {
    setError('');
    if (!correo.trim()) { setError('Escribe el correo del cliente.'); return; }
    setEnviando(true);
    try {
      await enviarFactura(factura.id, correo.trim());
      cargar();
      onEnviado();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo enviar el correo. Inténtalo de nuevo.'));
      cargar();
    } finally {
      setEnviando(false);
    }
  }

  return (
    <FormModal avisarAlDescartar
      title={`Enviar factura ${factura.numero ?? ''}`}
      descripcion="Se envía el PDF adjunto. Cada intento queda registrado."
      onClose={onClose}
      onSubmit={enviar}
      submitLabel="Enviar"
      saving={enviando}
      error={error}
      tamano="sm"
    >
      <div className="form-group">
        <label>Correo del cliente *</label>
        <input type="email" value={correo} onChange={(e) => setCorreo(e.target.value)} placeholder="facturacion@cliente.com" />
        {!factura.clienteEmail && <small style={{ color: '#718096' }}>El cliente no tiene correo de facturación guardado; puedes guardarlo en Contabilidad → Clientes.</small>}
      </div>
      <div>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#718096', textTransform: 'uppercase', marginBottom: 6 }}>Envíos anteriores</div>
        {envios === null ? (
          <small style={{ color: '#718096' }}>Cargando...</small>
        ) : envios.length === 0 ? (
          <small style={{ color: '#718096' }}>Todavía no se ha enviado.</small>
        ) : (
          envios.map((e) => (
            <div key={e.id} style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 13, padding: '4px 0', borderBottom: '1px solid #f1f5f9' }}>
              <span className="status-badge" style={{ background: e.estado === 'ENVIADO' ? '#2f855a1f' : '#c530301f', color: e.estado === 'ENVIADO' ? '#2f855a' : '#c53030' }}>
                {e.estado === 'ENVIADO' ? 'Enviado' : 'Falló'}
              </span>
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }} title={e.estado === 'ERROR' ? e.error : undefined}>{e.destinatario}</span>
              <span style={{ color: '#718096' }}>{textoDia(e.createdAt)}</span>
            </div>
          ))
        )}
      </div>
    </FormModal>
  );
}
