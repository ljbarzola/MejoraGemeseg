import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Printer, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { PuntoRonda } from '../../../../types/guardia';

const CSS = `
.qr-ronda-capa { position: fixed; inset: 0; z-index: 2300; background: rgba(26, 32, 44, 0.6); overflow: auto; padding: 24px; }
.qr-ronda-hoja { background: #fff; max-width: 820px; margin: 0 auto; border-radius: 12px; padding: 20px; }
.qr-ronda-barra { display: flex; align-items: center; gap: 10px; margin-bottom: 16px; }
.qr-ronda-grilla { display: grid; grid-template-columns: repeat(2, 1fr); gap: 16px; }
.qr-ronda-tarjeta { border: 2px dashed #a0aec0; border-radius: 12px; padding: 16px; text-align: center; break-inside: avoid; page-break-inside: avoid; }
.qr-ronda-nombre { font-size: 1.3rem; font-weight: 800; color: #1a202c; margin-top: 10px; }
.qr-ronda-puesto { font-size: 0.9rem; color: #4a5568; }
.qr-ronda-codigo { font-size: 1.6rem; font-weight: 800; letter-spacing: 0.12em; margin-top: 8px; font-family: monospace; color: #1a202c; }
.qr-ronda-ayuda { font-size: 0.75rem; color: #718096; }
@media print {
  body > *:not(.qr-ronda-capa) { display: none !important; }
  .qr-ronda-capa { position: static; background: none; padding: 0; overflow: visible; }
  .qr-ronda-hoja { max-width: none; padding: 0; border-radius: 0; }
  .qr-ronda-barra { display: none; }
  .qr-ronda-grilla { gap: 10mm; }
  .qr-ronda-tarjeta { border-color: #4a5568; }
}
`;

/**
 * Vista para imprimir los QR de los puntos de ronda de un puesto: una tarjeta por punto con el QR (`GRD-R:<codigo>`),
 * el nombre, el puesto y el código en letras grandes para escribirlo si la cámara falla. Va en un portal sobre la app;
 * al imprimir solo sale esta capa (CSS `@media print`), sin ruta nueva.
 */
export default function ImprimirQrRonda({ puestoNombre, entidadNombre, puntos, onClose }: {
  puestoNombre: string;
  entidadNombre: string;
  puntos: PuntoRonda[];
  onClose: () => void;
}) {
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose]);

  return createPortal(
    <div className="qr-ronda-capa" data-testid="cfg-guardia-qr-impresion">
      <style>{CSS}</style>
      <div className="qr-ronda-hoja">
        <div className="qr-ronda-barra">
          <strong style={{ flex: 1, color: 'var(--azul-oscuro)' }}>QR de los puntos de ronda · {puestoNombre}</strong>
          <button type="button" className="btn-secondary" onClick={onClose}><X size={16} /> Cerrar</button>
          <button type="button" className="auth-btn" onClick={() => window.print()} data-testid="cfg-guardia-qr-imprimir"><Printer size={16} /> Imprimir</button>
        </div>
        {puntos.length === 0 ? (
          <div className="empty-state">Este puesto no tiene puntos de ronda activos.</div>
        ) : (
          <div className="qr-ronda-grilla">
            {puntos.map((p) => (
              <div key={p.id} className="qr-ronda-tarjeta">
                <QRCodeSVG value={`GRD-R:${p.codigo}`} size={200} level="M" marginSize={2} />
                <div className="qr-ronda-nombre">{p.nombre}</div>
                <div className="qr-ronda-puesto">{entidadNombre} · {puestoNombre}</div>
                <div className="qr-ronda-codigo">{p.codigo}</div>
                <div className="qr-ronda-ayuda">Si la cámara no lee el QR, escribe este código en la app.</div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
