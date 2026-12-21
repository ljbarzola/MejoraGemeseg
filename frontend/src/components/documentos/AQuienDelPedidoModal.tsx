import { useEffect, useMemo, useRef, useState } from 'react';
import { Users, X } from 'lucide-react';
import BuscadorSelect from '../common/BuscadorSelect';
import ErrorBanner from '../common/ErrorBanner';
import { updateDocumentoSolicitud } from '../../services/contratacion-publica.service';
import { getResponsablesDocumento } from '../../services/documentos.service';
import { getUser } from '../../services/auth.service';
import type { CPSolicitudMensual } from '../../types/contratacion-publica';
import type { ResponsableDocumento } from '../../types/documentos';
import { mensajeError } from './biblioteca/documentosUi';
import './biblioteca/documentos.css';

/**
 * «A quién» de todo el pedido (2026-12-21, Leidy: responsables por petición): cambia las personas de TODOS los documentos
 * del borrador de una vez. Si hoy hay documentos con personas distintas, se avisa y no se toca nada hasta guardar.
 */
export default function AQuienDelPedidoModal({ solicitud, onClose, onGuardado }: {
  solicitud: CPSolicitudMensual;
  onClose: () => void;
  onGuardado: (s: CPSolicitudMensual) => void;
}) {
  const entregas = solicitud.entregas;
  const iniciales = useMemo(() => [...new Set(entregas.flatMap((e) => e.responsables.map((r) => r.id)))], [entregas]);
  const distintas = entregas.some((e) => e.responsables.map((r) => r.id).sort().join(',') !== (entregas[0]?.responsables.map((r) => r.id).sort().join(',') ?? ''));
  const [personas, setPersonas] = useState<number[]>(iniciales);
  const [usuarios, setUsuarios] = useState<ResponsableDocumento[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { getResponsablesDocumento().then(setUsuarios).catch((err) => console.error(err)); }, []);
  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);

  const miId = getUser()?.id;
  const nombreDe = (id: number) => usuarios.find((u) => u.id === id) ?? null;
  const opciones = usuarios.filter((u) => u.id !== miId && !personas.includes(u.id))
    .map((u) => ({ value: u.id, label: u.fullName, detalle: u.documentNumber ? `CI ${u.documentNumber}` : u.email }));

  const guardar = async () => {
    if (personas.length === 0 || guardando) return;
    setGuardando(true);
    setError('');
    try {
      let ultima: CPSolicitudMensual | null = null;
      for (const e of entregas) ultima = await updateDocumentoSolicitud(e.id, { responsableIds: personas });
      if (ultima) onGuardado(ultima);
      else onClose();
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudieron cambiar las personas. Inténtalo de nuevo.'));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={() => { if (!guardando) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="aquien-titulo" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 id="aquien-titulo"><Users size={18} aria-hidden /> A quién se lo pides</h3>
          <button type="button" className="modal-close" onClick={onClose} disabled={guardando} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div ref={errorRef}><ErrorBanner mensaje={error} /></div>
          <p className="doc-nota-campo" style={{ marginTop: 0 }}>
            {entregas.length === 1 ? 'Vale para el documento de este pedido.' : `Vale para los ${entregas.length} documentos de este pedido.`} Cualquiera de estas personas puede entregar cada documento.
          </p>
          {distintas && (
            <p className="doc-nota-campo" style={{ color: '#975a16' }}>
              Hoy hay documentos con personas distintas (se ven en la tabla). Al guardar, todos quedan con las personas de aquí.
            </p>
          )}
          <div className="doc-chips">
            {personas.map((id) => {
              const u = nombreDe(id);
              return (
                <span key={id} className="doc-persona">
                  {u?.fullName ?? entregas.flatMap((e) => e.responsables).find((r) => r.id === id)?.nombre ?? 'Persona'}{u?.documentNumber ? `, CI ${u.documentNumber}` : ''}
                  <button type="button" onClick={() => setPersonas((p) => p.filter((x) => x !== id))} aria-label="Quitar a esta persona"><X size={12} /></button>
                </span>
              );
            })}
            <div className="doc-chips-buscar">
              <BuscadorSelect id="aquien-personas" value="" options={opciones} onChange={(v) => { if (v !== '') setPersonas((p) => [...p, Number(v)]); }} placeholder={personas.length ? 'Añadir otra persona…' : 'Busca por nombre o cédula…'} sinOpciones="No hay más personas" />
            </div>
          </div>
          {personas.length === 0 && <div className="form-error" style={{ fontSize: '0.8rem', marginTop: 6 }}>Elige al menos una persona.</div>}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={guardando}>Cancelar</button>
          <button type="button" className="auth-btn" onClick={guardar} disabled={guardando || personas.length === 0}>{guardando ? 'Guardando…' : 'Guardar'}</button>
        </div>
      </div>
    </div>
  );
}
