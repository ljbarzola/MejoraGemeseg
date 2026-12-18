import { useState } from 'react';
import { Pencil, Plus, X } from 'lucide-react';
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
  return (
    <>
      <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={onClose}>
        <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-label="Tipos de documento" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <h3>Tipos de documento</h3>
            <button type="button" className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
          </div>
          <div className="modal-body">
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
                      <td>{ALCANCE_LABEL[t.alcance]}</td>
                      <td>{t.vence ? (t.vigenciaMeses ? `Cada ${t.vigenciaMeses} meses` : 'Sí') : 'No vence'}</td>
                      <td>{t.vence ? `${t.diasRenovar} días antes` : '—'}</td>
                      <td>{t.vence ? t.diasAviso.filter((d) => d > 0).join(', ') + ' y el día' : '—'}</td>
                      <td>{t.enUso}</td>
                      {puedeEscribir && (
                        <td>
                          <button type="button" className="btn-secondary icon-btn" onClick={() => setEditando(t)} aria-label={`Editar ${t.nombre}`} title="Editar"><Pencil size={15} /></button>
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
