import { useEffect, useState } from 'react';
import { Eye, ExternalLink, X } from 'lucide-react';
import ErrorBanner from '../../common/ErrorBanner';
import FilePreview from '../../common/FilePreview';
import { bajarArchivoDocumento, getVersiones } from '../../../services/documentos.service';
import type { Documento, VersionDocumento } from '../../../types/documentos';
import { formatoFecha, mensajeError } from './documentosUi';

/** Versiones de un documento (cada «Actualizar» o renovación aprobada deja la anterior aquí): se pueden abrir, nunca se borran. */
export default function VersionesModal({ documento, onClose }: { documento: Documento; onClose: () => void }) {
  const [versiones, setVersiones] = useState<VersionDocumento[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [viendo, setViendo] = useState<VersionDocumento | null>(null);

  useEffect(() => {
    getVersiones(documento.id)
      .then((v) => { setVersiones(v); setError(''); })
      .catch((err) => { console.error(err); setError(mensajeError(err, 'No se pudieron cargar las versiones.')); })
      .finally(() => setCargando(false));
  }, [documento.id]);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (viendo) setViendo(null); else onClose(); } };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose, viendo]);

  const que = (v: VersionDocumento) =>
    v.tieneArchivo ? (v.archivoNombre ?? 'Archivo') : v.enlace ? 'Enlace' : 'Solo nota';

  return (
    <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={() => (viendo ? setViendo(null) : onClose())}>
      <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-label="Versiones" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{viendo ? (viendo.archivoNombre ?? 'Archivo') : `Versiones de ${documento.nombre}`}</h3>
          <button type="button" className="modal-close" onClick={() => (viendo ? setViendo(null) : onClose())} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body">
          {viendo ? (
            <FilePreview
              clave={`v${viendo.id}`}
              nombreArchivo={viendo.archivoNombre ?? 'documento'}
              cargar={() => bajarArchivoDocumento(documento.id, viendo.id)}
              cargarOriginal={() => bajarArchivoDocumento(documento.id, viendo.id)}
            />
          ) : (
            <>
              <ErrorBanner mensaje={error} />
              {cargando ? (
                <div className="loading-state">Cargando versiones...</div>
              ) : versiones.length === 0 ? (
                <div className="empty-state">Este documento todavía no tiene archivo, enlace ni nota guardados.</div>
              ) : (
                <div className="tasks-table-wrapper">
                  <table className="tasks-table" style={{ minWidth: 600 }}>
                    <thead>
                      <tr><th>Qué se guardó</th><th>Número</th><th>Vencía</th><th>Subido</th><th><span className="visually-hidden">Ver</span></th></tr>
                    </thead>
                    <tbody>
                      {versiones.map((v) => (
                        <tr key={v.id}>
                          <td>
                            <span className="truncate" title={que(v)} style={{ fontWeight: 600 }}>{que(v)}</span>
                            {v.nota && <div style={{ fontSize: '0.76rem', color: '#4a5568' }}>{v.nota}</div>}
                            {v.esActual && <div style={{ fontSize: '0.74rem', color: '#276749', fontWeight: 700 }}>Es el vigente</div>}
                          </td>
                          <td>{v.numero ?? '—'}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>{formatoFecha(v.venceEl)}</td>
                          <td>
                            <span style={{ whiteSpace: 'nowrap' }}>{formatoFecha(v.createdAt.slice(0, 10))}</span>
                            {v.subidoPorNombre && <div style={{ fontSize: '0.74rem', color: '#718096' }}>{v.subidoPorNombre}</div>}
                          </td>
                          <td>
                            {v.tieneArchivo && <button type="button" className="btn-secondary btn-compacto" onClick={() => setViendo(v)}><Eye size={14} /> Ver</button>}
                            {!v.tieneArchivo && v.enlace && (
                              <a className="btn-secondary btn-compacto" href={v.enlace} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none' }}><ExternalLink size={14} /> Abrir</a>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
        <div className="modal-actions">
          {viendo && <button type="button" className="btn-secondary" onClick={() => setViendo(null)}>Volver a la lista</button>}
          <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}
