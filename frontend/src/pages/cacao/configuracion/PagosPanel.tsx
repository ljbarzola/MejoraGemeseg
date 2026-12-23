import { useState, useEffect } from 'react';
import { getCacaoConfig, updateCacaoConfig } from '../../../services/cacao.service';
import ErrorBanner from '../../../components/common/ErrorBanner';
import { apiErrorMessage } from '../utils';
import { Rejilla, Campo, Casilla, Tarjeta } from '../ui';

/**
 * Cómo se paga a los proveedores. Por defecto el administrador registra el pago directo desde la cuenta
 * por pagar. Si la empresa exige autorización, cada pago pasa por tres pasos: alguien lo SOLICITA, otra
 * persona lo AUTORIZA y recién entonces el administrador lo PAGA (misma idea que la aprobación de liquidaciones).
 */
export default function PagosPanel({ puedeEditar }: { puedeEditar: boolean }) {
  const [exige, setExige] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // Monto desde el cual una liquidación solo la aprueba un administrador (vacío = sin tope).
  const [monto, setMonto] = useState('');
  const [montoGuardado, setMontoGuardado] = useState(false);

  useEffect(() => {
    getCacaoConfig()
      .then((c) => {
        setExige(!!c.pagosRequierenAutorizacion);
        setMonto(c.montoAprobacionAdmin != null ? String(c.montoAprobacionAdmin) : '');
      })
      .catch(() => setError('No se pudo cargar la configuración de pagos.'))
      .finally(() => setLoading(false));
  }, []);

  async function cambiar(valor: boolean) {
    if (!puedeEditar) return;
    setSaving(true);
    setError('');
    try {
      const c = await updateCacaoConfig({ pagosRequierenAutorizacion: valor });
      setExige(!!c.pagosRequierenAutorizacion);
    } catch (err: any) {
      setError(apiErrorMessage(err, 'No se pudo guardar el cambio. Inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  async function guardarMonto() {
    if (!puedeEditar) return;
    const texto = monto.trim();
    const valor = texto === '' ? null : Number(texto);
    if (valor !== null && (!Number.isFinite(valor) || valor <= 0)) { setError('El monto debe ser mayor a cero, o déjalo vacío para no poner tope'); return; }
    if (valor !== null && Math.round(valor * 100) !== valor * 100) { setError('El monto admite como máximo 2 decimales'); return; }
    setSaving(true);
    setError('');
    setMontoGuardado(false);
    try {
      const c = await updateCacaoConfig({ montoAprobacionAdmin: valor });
      setMonto(c.montoAprobacionAdmin != null ? String(c.montoAprobacionAdmin) : '');
      setMontoGuardado(true);
    } catch (err: any) {
      setError(apiErrorMessage(err, 'No se pudo guardar el monto. Inténtalo de nuevo.'));
    } finally { setSaving(false); }
  }

  if (loading) return <div className="loading-state">Cargando configuración de pagos...</div>;

  return (
    <>
      <div className="config-intro">
        <p>
          Decide si los pagos a proveedores necesitan que otra persona los autorice antes de pagarse. Sirve para que
          nadie pueda pedir y pagar solo, y deja registrado quién solicitó, quién autorizó y quién pagó.
        </p>
      </div>

      <ErrorBanner mensaje={error} />

      <div style={{ maxWidth: 820 }}>
        <Tarjeta titulo="Autorización de pagos">
          <div className="cc-modal">
            {puedeEditar ? (
              <Rejilla>
                <Casilla checked={exige} onChange={cambiar}
                  ayuda={exige
                    ? 'Activado: en Cuentas por pagar se solicita el pago, otra persona (administrador o gerente) lo autoriza y el administrador lo paga.'
                    : 'Desactivado: el administrador registra el pago directo desde la cuenta por pagar.'}>
                  <strong>Los pagos a proveedores necesitan autorización</strong>
                </Casilla>
              </Rejilla>
            ) : (
              <p className="cc-nota">
                <strong>Los pagos a proveedores {exige ? 'necesitan' : 'no necesitan'} autorización.</strong> Solo un administrador puede cambiarlo.
              </p>
            )}
          </div>
          <p className="cc-ayuda" style={{ marginTop: 14 }}>
            Al activarlo, lo que ya está pagado no cambia. Quien solicita un pago no puede autorizarlo él mismo.
          </p>
        </Tarjeta>

        <Tarjeta titulo="Aprobación de liquidaciones por monto">
          <p className="cc-ayuda" style={{ marginBottom: 14, fontSize: '0.82rem' }}>
            Hoy una liquidación la aprueba otro administrador o un gerente. Si pones un monto, las liquidaciones que lo
            superen solo las puede aprobar un administrador; las de ese monto o menos las siguen aprobando ambos.
            Déjalo vacío para que un gerente pueda aprobar cualquiera.
          </p>
          <div className="cc-modal">
            <Rejilla>
              <Campo etiqueta="Monto desde el cual solo aprueba un administrador ($)" htmlFor="pag-monto" ancho={8}>
                <input id="pag-monto" disabled={!puedeEditar} type="number" inputMode="decimal" step="0.01" min="0" placeholder="Sin tope" value={monto}
                  onChange={(e) => { setMonto(e.target.value); setMontoGuardado(false); }} />
              </Campo>
              {puedeEditar && (
                <div className="cc-c4" style={{ alignSelf: 'end' }}>
                  <button className="auth-btn" style={{ width: '100%', minHeight: 40 }} onClick={guardarMonto} disabled={saving}>{saving ? 'Guardando...' : 'Guardar monto'}</button>
                </div>
              )}
            </Rejilla>
          </div>
          {montoGuardado && <p className="cc-pos" style={{ margin: '10px 0 0', fontSize: '0.85rem' }}>Monto guardado.</p>}
        </Tarjeta>
      </div>
    </>
  );
}
