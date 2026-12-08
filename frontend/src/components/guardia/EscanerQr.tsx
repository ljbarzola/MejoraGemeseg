import { useEffect, useRef, useState } from 'react';
import { codigoDePuntoGuardia, crearDetectorQrGuardia } from '../../utils/qrGuardia';

/**
 * Cámara trasera + lector de QR del navegador (`BarcodeDetector`). Si el navegador no lo trae o la cámara falla,
 * avisa con `onNoDisponible` (la hoja de ronda tiene siempre a la vista el campo para escribir el código).
 */
export default function EscanerQr({ onCodigo, onNoDisponible }: { onCodigo: (codigo: string) => void; onNoDisponible: (motivo: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [listo, setListo] = useState(false);
  const onCodigoRef = useRef(onCodigo);
  const onNoRef = useRef(onNoDisponible);
  onCodigoRef.current = onCodigo;
  onNoRef.current = onNoDisponible;

  useEffect(() => {
    let vivo = true;
    let flujo: MediaStream | null = null;
    let temporizador = 0;
    const detector = crearDetectorQrGuardia();
    if (!detector) {
      onNoRef.current('Este celular no lee QR desde aquí. Escribe el código impreso debajo del QR.');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      onNoRef.current('No se pudo abrir la cámara. Escribe el código impreso debajo del QR.');
      return;
    }
    const buscar = async () => {
      if (!vivo) return;
      const v = videoRef.current;
      if (v && v.readyState >= 2) {
        try {
          const encontrados = await detector.detect(v);
          for (const c of encontrados) {
            const codigo = codigoDePuntoGuardia(c.rawValue);
            if (codigo) { vivo = false; onCodigoRef.current(codigo); return; }
          }
        } catch { /* cuadro ilegible: se sigue buscando */ }
      }
      if (vivo) temporizador = window.setTimeout(() => { void buscar(); }, 250);
    };
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then(async (s) => {
        if (!vivo) { s.getTracks().forEach((t) => t.stop()); return; }
        flujo = s;
        const v = videoRef.current;
        if (!v) return;
        v.srcObject = s;
        try { await v.play(); } catch { /* algunos navegadores reproducen solos */ }
        setListo(true);
        void buscar();
      })
      .catch(() => {
        if (vivo) onNoRef.current('No se pudo abrir la cámara. Permite la cámara o escribe el código impreso debajo del QR.');
      });
    return () => {
      vivo = false;
      window.clearTimeout(temporizador);
      flujo?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <div className="gd-escaner">
      <video ref={videoRef} className="gd-escaner-video" muted playsInline aria-label="Cámara para leer el QR" />
      <div className="gd-escaner-marco" aria-hidden="true" />
      {!listo && <p className="gd-escaner-texto">Abriendo la cámara…</p>}
      {listo && <p className="gd-escaner-texto">Apunta al QR del punto</p>}
    </div>
  );
}
