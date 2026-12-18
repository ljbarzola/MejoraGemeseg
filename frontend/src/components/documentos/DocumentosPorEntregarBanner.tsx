import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileUp } from 'lucide-react';
import { getMisDocumentos } from '../../services/contratacion-publica.service';

/** Aviso de Inicio: «Tienes N documentos por entregar». Solo aparece si hay alguno; lleva a «Documentos». */
export default function DocumentosPorEntregarBanner() {
  const navigate = useNavigate();
  const [filas, setFilas] = useState<{ vencida: boolean; estado: string }[]>([]);

  useEffect(() => {
    getMisDocumentos().then(setFilas).catch(() => setFilas([]));
  }, []);

  if (filas.length === 0) return null;
  const urgentes = filas.filter((f) => f.vencida || f.estado === 'RECHAZADO').length;
  const n = filas.length;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => navigate('/documentos')}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') navigate('/documentos'); }}
      style={{
        display: 'flex', alignItems: 'center', gap: '10px', cursor: 'pointer',
        background: '#fffaf0', border: '1px solid #fbd38d', borderRadius: '10px',
        padding: '12px 16px', margin: '0 0 20px', color: '#9c4221', fontSize: '0.88rem', fontWeight: 600,
      }}
    >
      <FileUp size={18} />
      Tienes {n} documento{n === 1 ? '' : 's'} por entregar
      {urgentes > 0 && <> ({urgentes} rechazado{urgentes === 1 ? '' : 's'} o vencido{urgentes === 1 ? '' : 's'})</>} — click para entregar{n === 1 ? 'lo' : 'los'}
    </div>
  );
}
