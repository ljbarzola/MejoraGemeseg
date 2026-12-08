import { QRCodeSVG } from 'qrcode.react';
import CopyLinkButton from '../../../../components/common/CopyLinkButton';
import { formatFechaHoraSync } from '../../../../utils/formatFechaHora';
import { hora } from '../../../../utils/bitacoraFechas';

/** Buscador de arriba de las tablas de «App del guardia» (mismo estilo que Puntualidad). */
export function Buscador({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <input
      value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label="Buscar"
      style={{ flex: '1 1 260px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: 10, fontSize: '0.9rem' }}
    />
  );
}

export const cuando = (iso: string | null | undefined) => (iso ? formatFechaHoraSync(iso) : '—');

/** Enlace que abre el guardia en el celular para vincularlo. */
export const enlaceGuardia = () => `${window.location.origin}/guardia`;

/**
 * Código de vinculación de un celular: grande, cuándo vence, el enlace y su QR. Se muestra una vez al crearlo;
 * si vence, se pide otro con «Vincular de nuevo».
 */
export function CodigoVinculacionModal({ nombre, codigo, expiraEn, onClose }: { nombre: string; codigo: string; expiraEn: string; onClose: () => void }) {
  const enlace = enlaceGuardia();
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 460 }} role="dialog" aria-modal="true" aria-label="Código para vincular el celular" onClick={(e) => e.stopPropagation()} data-testid="cfg-guardia-codigo">
        <div className="modal-header">
          <h3>Vincular «{nombre}»</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, textAlign: 'center' }}>
          <p style={{ margin: 0, color: '#4a5568', fontSize: '0.88rem' }}>
            En el celular, escanea el QR o abre el enlace y escribe este código.
          </p>
          <div style={{ fontSize: '2.4rem', fontWeight: 800, letterSpacing: '0.18em', color: 'var(--azul-oscuro)', fontVariantNumeric: 'tabular-nums' }} data-testid="cfg-guardia-codigo-valor">
            {codigo}
          </div>
          <div style={{ fontSize: '0.85rem', color: '#c05621' }}>Vence a las {hora(expiraEn)}. Si vence, pide otro con «Vincular de nuevo».</div>
          <div style={{ padding: 10, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, display: 'inline-block' }}>
            <QRCodeSVG value={enlace} size={180} />
          </div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.9rem' }}>
            <a href={enlace} target="_blank" rel="noreferrer">{enlace}</a>
            <CopyLinkButton url={enlace} />
          </div>
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" className="auth-btn" onClick={onClose}>Listo</button>
        </div>
      </div>
    </div>
  );
}
