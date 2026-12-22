import { useEffect, useState } from 'react';
import { Download, ExternalLink } from 'lucide-react';
import { descargarTrazabilidadCustodia, verTrazabilidadCustodia } from '../../services/custodia.service';
import ErrorBanner from '../common/ErrorBanner';
import '../common/controlesPropios.css';

/**
 * «Reporte de trazabilidad» de un viaje: se abre en otra pestaña o se descarga en PDF, con la opción de listar también
 * las marcaciones que no se hicieron. Se abre sobre el detalle del viaje: Escape y los clics cierran solo esta ventana.
 */
export default function TrazabilidadModal({ custodiaId, numeroGuia, onClose }: {
  custodiaId: number;
  numeroGuia: string;
  onClose: () => void;
}) {
  const [incluirNoRealizadas, setIncluirNoRealizadas] = useState(false);
  const [trabajando, setTrabajando] = useState<'ver' | 'bajar' | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      if (!trabajando) onClose();
    };
    window.addEventListener('keydown', alTeclear, true);
    return () => window.removeEventListener('keydown', alTeclear, true);
  }, [onClose, trabajando]);

  async function pedir(accion: 'ver' | 'bajar') {
    setError('');
    setTrabajando(accion);
    try {
      if (accion === 'ver') await verTrazabilidadCustodia(custodiaId, numeroGuia, incluirNoRealizadas);
      else await descargarTrazabilidadCustodia(custodiaId, numeroGuia, incluirNoRealizadas);
    } catch {
      setError('No se pudo generar el reporte de trazabilidad en PDF. Inténtalo de nuevo.');
    } finally {
      setTrabajando(null);
    }
  }

  return (
    <div className="modal-overlay" onClick={(e) => { e.stopPropagation(); if (!trabajando) onClose(); }}>
      <div className="modal modal-ventas-sm" role="dialog" aria-modal="true" aria-labelledby="trazabilidad-titulo" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3 id="trazabilidad-titulo">Reporte de trazabilidad</h3>
            <p style={{ margin: '4px 0 0', color: '#718096', fontSize: '0.85rem' }}>{numeroGuia}</p>
          </div>
          <button type="button" className="modal-close" onClick={onClose} disabled={!!trabajando} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body">
          <p style={{ margin: 0, fontSize: '0.86rem', color: '#4a5568', lineHeight: 1.5 }}>
            PDF con la bitácora del trayecto, las fotos y el mapa de las marcaciones del viaje. Puedes verlo en otra pestaña o descargarlo.
          </p>
          <ErrorBanner mensaje={error} />
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.88rem', cursor: 'pointer' }}>
            <input type="checkbox" className="chk-propio" checked={incluirNoRealizadas} onChange={(e) => setIncluirNoRealizadas(e.target.checked)} />
            Incluir las marcaciones que no se hicieron
          </label>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={() => pedir('bajar')} disabled={!!trabajando} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Download size={15} /> {trabajando === 'bajar' ? 'Generando...' : 'Descargar'}
          </button>
          <button type="button" className="auth-btn" onClick={() => pedir('ver')} disabled={!!trabajando} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <ExternalLink size={15} /> {trabajando === 'ver' ? 'Generando...' : 'Ver'}
          </button>
        </div>
      </div>
    </div>
  );
}
