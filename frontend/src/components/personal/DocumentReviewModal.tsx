import { useState, useEffect } from 'react';
import { FileText, X } from 'lucide-react';
import './rrhh-pantallas.css';
import { MOTIVOS_RECHAZO_RAPIDOS, MIN_MOTIVO_RECHAZO } from '../../utils/motivosRechazo';

const MIN_REASON = MIN_MOTIVO_RECHAZO;
const SUGERENCIAS = MOTIVOS_RECHAZO_RAPIDOS;

interface Props {
  open: boolean;
  documentType: string;
  fileName?: string | null;
  saving?: boolean;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}

export default function DocumentReviewModal({ open, documentType, fileName, saving, onConfirm, onClose }: Props) {
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (open) {
      setReason('');
      setTouched(false);
    }
  }, [open]);

  if (!open) return null;

  const tooShort = reason.trim().length < MIN_REASON;

  const handleConfirm = () => {
    setTouched(true);
    if (tooShort) return;
    onConfirm(reason.trim());
  };

  // Estructura estándar de ventana (2026-12-28): encabezado, cuerpo y pie con el relleno y los botones de la app.
  // Antes era un recuadro «admin-section» con un botón de Cacao y un emoji delante del archivo.
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="Rechazar documento" style={{ maxWidth: "480px" }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ minWidth: 0 }}>
            <h3>Rechazar documento</h3>
            <p style={{ margin: "2px 0 0", fontSize: "0.85rem", color: "#4a5568" }}>{documentType}</p>
            {fileName && (
              <p style={{ margin: "2px 0 0", fontSize: "0.78rem", color: "#718096", display: "flex", alignItems: "center", gap: "5px", minWidth: 0 }}>
                <FileText size={13} style={{ flexShrink: 0 }} /> <span style={{ overflowWrap: "anywhere" }}>{fileName}</span>
              </p>
            )}
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">
            <X size={16} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: "8px" }}>
          <label style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "var(--azul-oscuro)" }}>
            Motivo del rechazo <span style={{ color: "#c53030" }}>*</span>
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            rows={4}
            autoFocus
            placeholder="Explica por qué se rechaza, para que la persona sepa qué corregir."
            style={{ resize: "vertical", ...((touched || reason.trim().length > 0) && tooShort ? { borderColor: "#feb2b2" } : {}) }}
          />
          {(touched || reason.trim().length > 0) && tooShort && (
            <div className="form-error" style={{ fontSize: "0.78rem" }}>
              El motivo es obligatorio (mínimo {MIN_REASON} caracteres).
            </div>
          )}

          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "4px" }}>
            {SUGERENCIAS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setReason(s)}
                style={{
                  padding: "5px 11px", borderRadius: "999px", fontSize: "0.78rem", fontWeight: 500, cursor: "pointer", fontFamily: "inherit",
                  border: "1px solid #d5dbe3", background: reason === s ? "#eef2f7" : "#fff", color: "var(--azul-oscuro)",
                }}
              >
                {s}
              </button>
            ))}
          </div>
        </div>

        <div className="modal-actions cand-pie">
          <button type="button" className="cand-pie-btn cand-pie-sec cand-pie-cerrar" onClick={onClose} disabled={saving}>Cancelar</button>
          <button type="button" className="cand-pie-btn cand-pie-peligro-lleno" onClick={handleConfirm} disabled={saving || tooShort}>
            {saving ? "Guardando..." : "Confirmar rechazo"}
          </button>
        </div>
      </div>
    </div>
  );
}
