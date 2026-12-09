import { useEffect, useState } from 'react';
import { ShieldAlert, FlaskConical } from 'lucide-react';
import { getEstadoFirmaElectronica, type EstadoFirmaElectronica } from '../../services/ventas.service';

// Aviso breve del estado de la firma electrónica (SignWell): si falta conectarla o si está en modo de prueba.
// Conectada y en producción no muestra nada.
export default function AvisoFirmaElectronica() {
  const [estado, setEstado] = useState<EstadoFirmaElectronica | null>(null);
  useEffect(() => {
    getEstadoFirmaElectronica().then(setEstado).catch(() => setEstado(null));
  }, []);
  if (!estado) return null;

  if (!estado.signwellConfigurado) {
    return (
      <div role="note" style={{ background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 8, padding: '12px 16px', marginBottom: 16, display: 'flex', gap: 12, alignItems: 'flex-start', fontSize: 13, color: '#7c2d12' }}>
        <ShieldAlert size={20} color="#ea580c" style={{ flexShrink: 0, marginTop: 1 }} />
        <div>
          <strong>La firma electrónica todavía no está conectada.</strong>
          <div style={{ marginTop: 4, lineHeight: 1.5 }}>
            Falta registrar la clave de SignWell en el servidor (avisa a Sistemas). Mientras tanto puedes generar el documento y, si ya lo firmaron por otro medio, subir el PDF firmado.
          </div>
        </div>
      </div>
    );
  }

  if (estado.modoPrueba) {
    return (
      <div role="note" style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 8, padding: '12px 16px', marginBottom: 16, display: 'flex', gap: 12, alignItems: 'flex-start', fontSize: 13, color: '#1e3a8a' }}>
        <FlaskConical size={20} color="#2563eb" style={{ flexShrink: 0, marginTop: 1 }} />
        <div>
          <strong>Firma electrónica en modo de prueba.</strong>
          <div style={{ marginTop: 4, lineHeight: 1.5 }}>
            Lo que se envíe a firmar es un documento de prueba y no tiene validez legal.
            {estado.permitidosEnPruebas.length > 0 && <> En este entorno solo se puede enviar a: {estado.permitidosEnPruebas.join(', ')}.</>}
          </div>
        </div>
      </div>
    );
  }
  return null;
}
