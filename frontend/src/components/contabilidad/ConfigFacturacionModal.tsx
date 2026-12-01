import { useEffect, useState } from 'react';
import FormModal from '../common/FormModal';
import { getFacturacionConfig, guardarFacturacionConfig, type FacturacionConfig } from '../../services/contabilidad.service';
import { mensajeDe } from '../../utils/facturacion';

const soloDigitos = (v: string, n: number) => v.replace(/\D/g, '').slice(0, n);

/** Numeración de las facturas internas: establecimiento, punto de emisión y días de crédito por defecto. */
export default function ConfigFacturacionModal({ onClose, onGuardado }: { onClose: () => void; onGuardado: () => void }) {
  const [config, setConfig] = useState<FacturacionConfig | null>(null);
  const [establecimiento, setEstablecimiento] = useState('');
  const [puntoEmision, setPuntoEmision] = useState('');
  const [diasCredito, setDiasCredito] = useState('0');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getFacturacionConfig()
      .then((c) => {
        setConfig(c);
        setEstablecimiento(c.establecimiento);
        setPuntoEmision(c.puntoEmision);
        setDiasCredito(String(c.diasCredito));
      })
      .catch((e) => setError(mensajeDe(e, 'No se pudo cargar la numeración. Inténtalo de nuevo.')));
  }, []);

  async function guardar() {
    setError('');
    if (establecimiento.length !== 3) { setError('El establecimiento tiene 3 dígitos (ej: 001).'); return; }
    if (puntoEmision.length !== 3) { setError('El punto de emisión tiene 3 dígitos (ej: 900).'); return; }
    const dias = Number(diasCredito);
    if (!Number.isInteger(dias) || dias < 0 || dias > 365) { setError('Los días de crédito son un número entero entre 0 y 365.'); return; }
    setGuardando(true);
    try {
      await guardarFacturacionConfig({ establecimiento, puntoEmision, diasCredito: dias });
      onGuardado();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo guardar la numeración. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  }

  const siguiente = config ? `${establecimiento || '---'}-${puntoEmision || '---'}-${String(config.siguienteSecuencial).padStart(9, '0')}` : '';

  return (
    <FormModal
      title="Numeración de facturas"
      descripcion="Cómo se numeran las facturas internas al emitirlas."
      onClose={onClose}
      onSubmit={guardar}
      saving={guardando}
      error={error}
      tamano="sm"
    >
      <div className="form-row">
        <div className="form-group">
          <label>Establecimiento *</label>
          <input value={establecimiento} onChange={(e) => setEstablecimiento(soloDigitos(e.target.value, 3))} inputMode="numeric" placeholder="001" />
        </div>
        <div className="form-group">
          <label>Punto de emisión *</label>
          <input value={puntoEmision} onChange={(e) => setPuntoEmision(soloDigitos(e.target.value, 3))} inputMode="numeric" placeholder="900" />
        </div>
      </div>
      <div className="form-group">
        <label>Días de crédito por defecto</label>
        <input type="number" min={0} max={365} value={diasCredito} onChange={(e) => setDiasCredito(e.target.value)} />
        <small style={{ color: '#718096' }}>Con 0 la factura vence el mismo día de emisión.</small>
      </div>
      {config && (
        <p style={{ margin: 0, fontSize: 13 }}>
          Próxima factura: <strong style={{ fontFamily: 'monospace' }}>{siguiente}</strong>
        </p>
      )}
      <p style={{ margin: 0, color: '#718096', fontSize: 13 }}>
        Formato 001-900-000000001 como el SRI. En la Fase del SRI se registrará un punto de emisión propio para esta app.
      </p>
    </FormModal>
  );
}
