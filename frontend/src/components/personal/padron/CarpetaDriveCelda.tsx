import { useEffect } from 'react';
import { ExternalLink, FileText, X } from 'lucide-react';
import { TIPO_DOCUMENTO_ETIQUETA, type PersonaPadron } from '../../../services/padron.service';
import { fechaHoraCorta } from './fechas';

const CHIP: Record<'ENCONTRADA' | 'SIN_CARPETA' | 'SIN_LEER', { texto: string; bg: string; fg: string }> = {
  ENCONTRADA: { texto: 'Con carpeta', bg: '#c6f6d5', fg: '#276749' },
  SIN_CARPETA: { texto: 'Sin carpeta', bg: '#fef3c7', fg: '#92400e' },
  SIN_LEER: { texto: 'Sin leer', bg: '#edf2f7', fg: '#718096' },
};

const esEnlaceSeguro = (url: string | null | undefined): url is string => !!url && /^https:\/\//i.test(url);

/**
 * Celda «Carpeta en Drive» del listado: chip «Con carpeta» (con enlace a la carpeta), «Sin carpeta» o «Sin leer»;
 * si tiene carpeta, cuántos documentos se leyeron (abre la lista) y «Falta: Contrato, Certificados» si le faltan
 * documentos clave. Todo viene de la última lectura de solo lectura de Drive.
 */
export default function CarpetaDriveCelda({ persona, onVerDocumentos }: { persona: PersonaPadron; onVerDocumentos: (p: PersonaPadron) => void }) {
  const c = persona.carpeta;
  const chip = CHIP[c.estado] ?? CHIP.SIN_LEER;
  const estiloChip = { background: chip.bg, color: chip.fg, textDecoration: 'none', whiteSpace: 'nowrap' as const };

  if (c.estado === 'ENCONTRADA') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '3px', alignItems: 'flex-start' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
          {esEnlaceSeguro(c.url) ? (
            <a className="status-badge" href={c.url} target="_blank" rel="noreferrer" title="Abrir la carpeta en Drive (se abre en otra pestaña)" aria-label={`Abrir en Drive la carpeta de ${persona.nombre}`} style={{ ...estiloChip, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              {chip.texto} <ExternalLink size={11} aria-hidden />
            </a>
          ) : (
            <span className="status-badge" style={estiloChip}>{chip.texto}</span>
          )}
          <button
            type="button"
            onClick={() => onVerDocumentos(persona)}
            title="Ver los documentos que se leyeron en la carpeta"
            aria-label={`Ver documentos de la carpeta de ${persona.nombre}`}
            className="btn-secondary"
            style={{ padding: '2px 7px', fontSize: '0.72rem', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
          >
            <FileText size={12} aria-hidden /> {c.documentos.length}
          </button>
        </div>
        {c.faltantes.length > 0 && (
          <span style={{ fontSize: '0.7rem', color: '#92400e' }} title="Documentos clave que no se ven en su carpeta">
            Falta: {c.faltantes.join(', ')}
          </span>
        )}
      </div>
    );
  }

  return (
    <span
      className="status-badge"
      style={{ ...estiloChip, cursor: 'help' }}
      title={c.estado === 'SIN_CARPETA'
        ? 'En la última lectura no se encontró una carpeta de esta persona en Drive.'
        : 'Todavía no se ha leído Drive para esta persona. Pulsa «Sincronizar Drive».'}
    >
      {chip.texto}
    </span>
  );
}

/** «Documentos de la carpeta»: nombre y tipo de cada archivo que se leyó, más lo que falta. */
export function DocumentosCarpetaModal({ persona, onClose }: { persona: PersonaPadron; onClose: () => void }) {
  const c = persona.carpeta;
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-sm" role="dialog" aria-modal="true" aria-label="Documentos de la carpeta" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Documentos de la carpeta</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <p style={{ margin: 0, fontSize: '0.85rem', color: '#4a5568' }}>
            <strong>{persona.nombre}</strong>
            {c.nombre && <> · carpeta «{c.nombre}»</>}
            {esEnlaceSeguro(c.url) && (
              <> · <a className="enlace-tabla" href={c.url} target="_blank" rel="noreferrer">Abrir en Drive</a></>
            )}
          </p>
          {c.leidaEn && <p style={{ margin: 0, fontSize: '0.75rem', color: '#718096' }}>Leída el {fechaHoraCorta(c.leidaEn)}. Solo se leen los nombres de los archivos, nunca su contenido.</p>}
          {c.documentos.length === 0 ? (
            <p style={{ margin: 0, fontSize: '0.85rem', color: '#718096' }}>No se vio ningún documento dentro de la carpeta.</p>
          ) : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {c.documentos.map((d) => (
                <li key={d.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', alignItems: 'baseline', padding: '6px 10px', background: '#f7fafc', border: '1px solid #e2e8f0', borderRadius: '8px', fontSize: '0.84rem' }}>
                  <span style={{ overflowWrap: 'anywhere' }}>{d.nombre}</span>
                  <span style={{ color: '#718096', whiteSpace: 'nowrap', fontSize: '0.78rem' }}>{TIPO_DOCUMENTO_ETIQUETA[d.tipo] ?? d.tipo}</span>
                </li>
              ))}
            </ul>
          )}
          {c.faltantes.length > 0 && (
            <p style={{ margin: 0, fontSize: '0.84rem', color: '#92400e', fontWeight: 600 }}>Falta: {c.faltantes.join(', ')}</p>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    </div>
  );
}
