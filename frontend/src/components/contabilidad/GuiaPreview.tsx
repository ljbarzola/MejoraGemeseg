import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download } from 'lucide-react';
import FilePreview from '../common/FilePreview';
import { getGuiaPdf } from '../../services/contabilidad.service';

/**
 * El número de guía de un viaje, en Contabilidad: al tocarlo se abre la guía en PDF dentro de la app (2026-12-29), con
 * «Descargar» para quien la quiera guardar. No pide permiso de Custodias: la entrega Contabilidad.
 */
export default function GuiaEnlace({ custodiaId, numero }: { custodiaId: number; numero: string }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <button type="button" className="enlace-tabla" title="Ver la guía"
        style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontFamily: 'monospace', fontSize: 'inherit', fontWeight: 600, textAlign: 'left' }}
        onClick={(e) => { e.stopPropagation(); setAbierta(true); }}>
        {numero}
      </button>
      {abierta && createPortal(<VistaGuia custodiaId={custodiaId} numero={numero} onClose={() => setAbierta(false)} />, document.body)}
    </>
  );
}

/** El PDF de la guía con su botón «Descargar»: en una ventana propia o dentro de «Cobro del viaje». */
export function VisorGuia({ custodiaId, numero, alCerrar, botonEn }: {
  custodiaId: number; numero: string; alCerrar?: () => void;
  /** «Cobro del viaje»: «Descargar» va en el pie de esa ventana, junto a la acción principal. */
  botonEn?: HTMLElement | null;
}) {
  // Lo que se ve es lo mismo que se descarga: se guarda el archivo ya bajado.
  const archivo = useRef<Blob | null>(null);
  const [listo, setListo] = useState(false);
  const cargar = () => getGuiaPdf(custodiaId).then((b) => { archivo.current = b; setListo(true); return b; });

  const descargar = () => {
    if (!archivo.current) return;
    const href = URL.createObjectURL(archivo.current);
    const a = document.createElement('a');
    a.href = href;
    a.download = `Guia-${numero.replace(/[^a-zA-Z0-9_.-]/g, '_')}.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  };

  const boton = (
    <button type="button" className={alCerrar ? 'auth-btn' : 'btn-secondary'} onClick={descargar} disabled={!listo} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <Download size={15} /> {botonEn ? 'Descargar guía' : 'Descargar'}
    </button>
  );

  return (
    <>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <FilePreview clave={custodiaId} cargar={cargar} nombreArchivo={`Guia-${numero}`} />
      </div>
      {botonEn ? createPortal(boton, botonEn) : (
        <div className="modal-actions">
          {alCerrar && <button type="button" className="btn-secondary" onClick={alCerrar}>Cerrar</button>}
          {boton}
        </div>
      )}
    </>
  );
}

function VistaGuia({ custodiaId, numero, onClose }: { custodiaId: number; numero: string; onClose: () => void }) {
  // Escape cierra solo la guía (puede estar abierta encima de otra ventana).
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', alTeclear, true);
    return () => window.removeEventListener('keydown', alTeclear, true);
  }, [onClose]);

  return (
    // Los clics no suben a la fila ni a la ventana que abrió la guía (en React los eventos cruzan el portal).
    <div className="modal-overlay" data-sin-esc="" onClick={(e) => { e.stopPropagation(); onClose(); }}>
      <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-label={`Guía ${numero}`}
        style={{ display: 'flex', flexDirection: 'column', height: '90vh' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Guía {numero}</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <VisorGuia custodiaId={custodiaId} numero={numero} alCerrar={onClose} />
      </div>
    </div>
  );
}
