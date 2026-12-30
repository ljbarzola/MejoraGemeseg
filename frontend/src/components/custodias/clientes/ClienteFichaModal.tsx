import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, Phone, User } from 'lucide-react';
import ErrorBanner from '../../common/ErrorBanner';
import {
  getViajesDeCliente,
  type ClienteCustodias,
  type ViajeDeCliente,
} from '../../../services/custodiasClientes.service';
import { COLOR_ORIGEN, ETIQUETA_ORIGEN, formatoDia } from './origen';
import ChipEstadoViaje from '../ChipEstadoViaje';
import DireccionesSalida from '../direcciones/DireccionesSalida';
import { lugarViaje } from '../../../utils/lugarViaje';

const fila = (etiqueta: string, valor: React.ReactNode) => (
  <div style={{ display: 'flex', gap: 10, fontSize: '0.88rem', padding: '4px 0' }}>
    <span style={{ flex: '0 0 130px', color: '#718096' }}>{etiqueta}</span>
    <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{valor || <span style={{ color: '#a0aec0' }}>—</span>}</span>
  </div>
);

/**
 * Ficha del cliente para Custodias (solo consulta): identificación, forma de contacto, personas de contacto y sus
 * últimos viajes de custodia. Nada comercial. «Editar contacto» la abre quien puede escribir en Custodias.
 */
export default function ClienteFichaModal({
  cliente, puedeEditar, onClose, onEditar,
}: {
  cliente: ClienteCustodias;
  puedeEditar: boolean;
  onClose: () => void;
  onEditar: () => void;
}) {
  const [viajes, setViajes] = useState<ViajeDeCliente[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let vigente = true;
    getViajesDeCliente(cliente.id)
      .then((v) => { if (vigente) setViajes(v); })
      .catch(() => { if (vigente) { setViajes([]); setError('No se pudieron cargar los viajes de este cliente.'); } });
    return () => { vigente = false; };
  }, [cliente.id]);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose]);

  const color = COLOR_ORIGEN[cliente.origen];

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{cliente.nombre}</h3>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <ErrorBanner mensaje={error} />

          <div>
            <span className="status-badge" style={{ background: color.bg, color: color.fg }}>{ETIQUETA_ORIGEN[cliente.origen]}</span>
            {cliente.quitado && (
              <span className="status-badge" style={{ background: '#edf2f7', color: '#718096', marginLeft: 8 }}>Quitado de la lista</span>
            )}
          </div>

          <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '8px 12px', background: '#f7fafc' }}>
            {fila('RUC o cédula', cliente.ruc)}
            {fila('Teléfono', cliente.telefono)}
            {fila('Correo', cliente.correo)}
            {fila('Dirección o ciudad', cliente.direccion)}
          </div>

          <DireccionesSalida clienteId={cliente.id} puedeEditar={puedeEditar} />

          <div>
            <h4 style={{ margin: '0 0 8px', fontSize: '0.92rem' }}>Personas de contacto</h4>
            {cliente.contactos.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.84rem', color: '#a0aec0' }}>
                Todavía no hay personas de contacto.{puedeEditar ? ' Puedes agregarlas con «Editar contacto».' : ''}
              </p>
            ) : (
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {cliente.contactos.map((c) => (
                  <li key={c.id} style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: '8px 12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.9rem' }}>
                      <User size={14} color="#2b6cb0" />
                      <strong>{c.name}</strong>
                      {c.role && <span style={{ color: '#718096' }}>· {c.role}</span>}
                    </div>
                    {(c.phones.length > 0 || c.emails.length > 0) && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 4, fontSize: '0.82rem', color: '#4a5568' }}>
                        {c.phones.map((p, i) => (
                          <span key={`p${i}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Phone size={12} /> {p.value}</span>
                        ))}
                        {c.emails.map((e, i) => (
                          <span key={`e${i}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Mail size={12} /> {e.value}</span>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h4 style={{ margin: '0 0 8px', fontSize: '0.92rem' }}>
              Viajes de custodia{cliente.viajes > 0 ? ` (${cliente.viajes})` : ''}
            </h4>
            {viajes === null ? (
              <p style={{ margin: 0, fontSize: '0.84rem', color: '#718096' }}>Cargando viajes...</p>
            ) : viajes.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.84rem', color: '#a0aec0' }}>Todavía no tiene viajes de custodia.</p>
            ) : (
              <>
                <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, overflow: 'hidden' }}>
                  {viajes.map((v, i) => (
                    <div
                      key={v.id}
                      style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 12px', fontSize: '0.84rem', borderTop: i === 0 ? 'none' : '1px solid #edf2f7' }}
                    >
                      <span style={{ fontFamily: 'monospace', fontWeight: 600, flex: '0 0 auto' }}>{v.numeroGuia}</span>
                      <span style={{ color: '#718096', flex: '0 0 auto' }}>{formatoDia(v.fechaHoraSalida)}</span>
                      <span className="truncate" style={{ flex: 1, minWidth: 0, color: '#4a5568' }}>
                        {lugarViaje(v.ciudadSalida, v.direccionSalida) || '—'} → {lugarViaje(v.ciudadLlegada, v.direccionLlegada) || 'Por definir'}
                      </span>
                      <span style={{ flex: '0 0 auto' }}><ChipEstadoViaje estado={v.estado} fechaHoraSalida={v.fechaHoraSalida} /></span>
                    </div>
                  ))}
                </div>
                <p style={{ margin: '8px 0 0', fontSize: '0.82rem' }}>
                  <Link to={`/custodias/viajes?cliente=${encodeURIComponent(cliente.nombre)}`} className="enlace-tabla" onClick={onClose}>
                    Ver todos los viajes de este cliente
                  </Link>
                </p>
              </>
            )}
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
          {puedeEditar && <button type="button" className="auth-btn" onClick={onEditar}>Editar contacto</button>}
        </div>
      </div>
    </div>
  );
}
