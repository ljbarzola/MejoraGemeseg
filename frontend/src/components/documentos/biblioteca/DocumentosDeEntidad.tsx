import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getDocumentosDeEntidad } from '../../../services/documentos.service';
import type { Documento } from '../../../types/documentos';
import { ESTADO_LABEL } from '../../../types/documentos';
import { COLOR_ESTADO, formatoFecha } from './documentosUi';

/**
 * Tarjeta «Documentos de la entidad» para la ficha de una entidad: sus documentos con vigencia (convenio marco, pólizas…).
 * Quien no tiene acceso a Documentos o si falla la carga, no ve nada (la ficha sigue igual). Lleva a la pestaña «Documentos».
 */
export default function DocumentosDeEntidad({ entidadId }: { entidadId: number }) {
  const navigate = useNavigate();
  const [docs, setDocs] = useState<Documento[] | null>(null);

  useEffect(() => {
    setDocs(null);
    getDocumentosDeEntidad(entidadId).then(setDocs).catch((err) => { console.error(err); setDocs(null); });
  }, [entidadId]);

  if (!docs) return null;
  return (
    <div className="admin-section" style={{ margin: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10 }}>
        <h3 style={{ margin: 0 }}>Documentos de la entidad</h3>
        <button type="button" className="btn-secondary" style={{ padding: '4px 12px', fontSize: '0.8rem' }} onClick={() => navigate(`/documentos?pestana=documentos`)}>Ver en Documentos</button>
      </div>
      {docs.length === 0 ? (
        <div className="empty-state">Esta entidad todavía no tiene documentos con vigencia (por ejemplo el convenio marco). Se cargan en <strong>Documentos</strong>, con alcance «Entidad».</div>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {docs.map((d) => (
            <li key={d.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 600, overflowWrap: 'anywhere' }}>{d.nombre}</span>
              <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center' }}>
                <span style={{ fontSize: '0.8rem', color: '#4a5568', whiteSpace: 'nowrap' }}>{d.vence ? `Vence ${formatoFecha(d.venceEl)}` : 'No vence'}</span>
                <span className="status-badge" style={{ background: COLOR_ESTADO[d.estado].bg, color: COLOR_ESTADO[d.estado].fg }}>{ESTADO_LABEL[d.estado]}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
