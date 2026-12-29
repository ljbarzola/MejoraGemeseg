import { useState } from 'react';
import { Pencil, Plus, Trash2, X } from 'lucide-react';
import AvisoExito from '../../../pages/operaciones/inventario/AvisoExito';
import ErrorBanner from '../../common/ErrorBanner';
import { restaurarTipoDocumento, type MovidoTipo } from '../../../services/documentos.service';
import EliminarTipoModal from './EliminarTipoModal';
import { mensajeError } from './documentosUi';
import type { TipoDocumento } from '../../../types/documentos';
import { ALCANCE_LABEL } from '../../../types/documentos';
import TipoDocumentoModal from './TipoDocumentoModal';

/** Lista de los tipos de documento (para editarlos o crear uno). Quien pide un documento también puede crear tipos desde ahí. */
export default function TiposModal({
  tipos,
  puedeEscribir,
  onClose,
  onCambio,
}: {
  tipos: TipoDocumento[];
  puedeEscribir: boolean;
  onClose: () => void;
  /** Se creó o editó un tipo: quien la abre recarga la lista. */
  onCambio: (aviso: string) => void;
}) {
  const [editando, setEditando] = useState<TipoDocumento | 'nuevo' | null>(null);
  const [eliminando, setEliminando] = useState<TipoDocumento | null>(null);
  const [eliminado, setEliminado] = useState<{ id: number; texto: string; movido: MovidoTipo } | null>(null);
  const [error, setError] = useState('');
  const deshacer = async () => {
    const e = eliminado;
    if (!e) return;
    setEliminado(null);
    setError('');
    try {
      await restaurarTipoDocumento(e.id, e.movido);
      onCambio('El tipo volvió a la lista.');
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo deshacer. Vuelve a crear el tipo con el mismo nombre.'));
    }
  };
  return (
    <>
      {/* Sin z-index propio: «Nuevo tipo» y «Editar» se abren encima por ir después; con 1100 quedaban detrás (2026-12-29). */}
      <div className="modal-overlay" onClick={onClose}>
        <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-label="Tipos de documento" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <h3>Tipos de documento</h3>
            <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
          </div>
          <div className="modal-body">
            {eliminado && <AvisoExito texto={eliminado.texto} onCerrar={() => setEliminado(null)} onDeshacer={() => void deshacer()} />}
            <ErrorBanner mensaje={error} />
            <p className="doc-ayuda">Cada tipo define si vence, cuánto antes se renueva y cuándo se avisa. Los documentos y los pedidos lo reutilizan.</p>
            <div className="tasks-table-wrapper">
              <table className="tasks-table" style={{ minWidth: 640 }}>
                <thead>
                  <tr><th>Tipo</th><th>Aplica a</th><th>Vence</th><th>Renovar desde</th><th>Avisos</th><th>En uso</th>{puedeEscribir && <th><span className="visually-hidden">Acciones</span></th>}</tr>
                </thead>
                <tbody>
                  {tipos.map((t) => (
                    <tr key={t.id}>
                      <td style={{ fontWeight: 600 }}>{t.nombre}</td>
                      <td>{ALCANCE_LABEL[t.alcance]}{t.alcance === 'PROVINCIA' && t.desdePuestos ? ` · desde ${t.desdePuestos} puestos` : ''}{t.cubreATipoId && tipos.some((o) => o.id === t.cubreATipoId) ? ` · cubre a ${tipos.find((o) => o.id === t.cubreATipoId)?.nombre}` : ''}</td>
                      <td>{t.vence ? (t.vigenciaMeses ? `Cada ${t.vigenciaMeses} meses` : 'Sí') : 'No vence'}</td>
                      <td>{t.vence ? `${t.diasRenovar} días antes` : '—'}</td>
                      <td>{t.vence ? t.diasAviso.filter((d) => d > 0).join(', ') + ' y el día' : '—'}</td>
                      <td>{t.enUso}</td>
                      {puedeEscribir && (
                        <td style={{ whiteSpace: 'nowrap' }}>
                          <span style={{ display: 'inline-flex', gap: 6 }}>
                            <button type="button" className="btn-secondary icon-btn" onClick={() => setEditando(t)} aria-label={`Editar ${t.nombre}`} title="Editar"><Pencil size={15} /></button>
                            <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} onClick={() => setEliminando(t)} aria-label={`Eliminar ${t.nombre}`} title="Eliminar"><Trash2 size={15} /></button>
                          </span>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="modal-actions">
            {puedeEscribir && <button type="button" className="auth-btn" onClick={() => setEditando('nuevo')}><Plus size={15} /> Nuevo tipo</button>}
            <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
          </div>
        </div>
      </div>
      {eliminando && (
        <EliminarTipoModal
          tipo={eliminando}
          tipos={tipos}
          onClose={() => setEliminando(null)}
          onEliminado={(texto, movido) => { setEliminado({ id: eliminando.id, texto, movido }); setEliminando(null); onCambio(''); }}
        />
      )}
      {editando && (
        <TipoDocumentoModal
          tipo={editando === 'nuevo' ? null : editando}
          tipos={tipos}
          onClose={() => setEditando(null)}
          onGuardado={(t) => { setEditando(null); onCambio(`Tipo «${t.nombre}» guardado.`); }}
        />
      )}
    </>
  );
}
