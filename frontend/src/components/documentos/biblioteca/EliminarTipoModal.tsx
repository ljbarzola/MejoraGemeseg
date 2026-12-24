import { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import SelectorPropio from '../../common/SelectorPropio';
import { eliminarTipoDocumento, getUsoTipoDocumento, type MovidoTipo, type UsoTipo } from '../../../services/documentos.service';
import { mensajeError } from './documentosUi';

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * «Eliminar tipo de documento» (2026-12-24, mismo patrón que «Eliminar código de turno»): dice cuántas cosas lo usan y, si hay
 * alguna, pide con qué tipo se reemplaza. Devuelve lo que se movió para que «Deshacer» lo regrese.
 */
export default function EliminarTipoModal({ tipo, tipos, onClose, onEliminado }: {
  tipo: { id: number; nombre: string };
  tipos: { id: number; nombre: string }[];
  onClose: () => void;
  onEliminado: (texto: string, movido: MovidoTipo) => void;
}) {
  const [uso, setUso] = useState<UsoTipo | null>(null);
  const [reemplazo, setReemplazo] = useState('');
  const [cargando, setCargando] = useState(true);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivo = true;
    getUsoTipoDocumento(tipo.id)
      .then((u) => { if (vivo) setUso(u); })
      .catch((err) => { console.error(err); if (vivo) setError(mensajeError(err, 'No se pudo revisar dónde se usa este tipo. Cierra esta ventana e inténtalo de nuevo.')); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [tipo.id]);

  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);

  const partes = uso
    ? [
        uso.documentos ? plural(uso.documentos, 'documento', 'documentos') : '',
        uso.pedidos ? plural(uso.pedidos, 'pedido sin aprobar', 'pedidos sin aprobar') : '',
        uso.reglas ? plural(uso.reglas, 'pedido que se repite', 'pedidos que se repiten') : '',
      ].filter(Boolean)
    : [];
  const enUso = partes.length > 0;
  const otros = tipos.filter((t) => t.id !== tipo.id);
  const puedeEliminar = !!uso && !trabajando && (!enUso || !!reemplazo);

  const eliminar = async () => {
    setTrabajando(true);
    setError('');
    try {
      const movido = await eliminarTipoDocumento(tipo.id, reemplazo ? Number(reemplazo) : null);
      const nuevo = otros.find((t) => String(t.id) === reemplazo);
      onEliminado(`Tipo «${tipo.nombre}» eliminado${enUso && nuevo ? `; lo que lo usaba ahora es «${nuevo.nombre}»` : ''}.`, movido);
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo eliminar el tipo. No se cambió nada; inténtalo de nuevo.'));
      setTrabajando(false);
    }
  };

  return (
    <div className="modal-overlay" style={{ zIndex: 1150 }} onClick={trabajando ? undefined : onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={`Eliminar el tipo ${tipo.nombre}`} style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><AlertTriangle size={18} color="#c53030" /> Eliminar el tipo «{tipo.nombre}»</h3>
        </div>
        <div className="modal-body" style={{ color: '#2d3748', lineHeight: 1.5 }}>
          {error && <div className="form-error" ref={errorRef}>{error}</div>}
          {cargando && <div>Revisando dónde se usa…</div>}
          {uso && !enUso && <p style={{ margin: 0 }}>Nada lo está usando. Deja de aparecer en las listas y no vuelve a crearse solo.</p>}
          {uso && enUso && (
            <>
              <p style={{ margin: '0 0 8px' }}>Lo usan: <strong>{partes.join(', ')}</strong>.</p>
              <p style={{ margin: '0 0 10px' }}>Elige con qué tipo se reemplaza antes de eliminarlo. Los documentos conservan su nombre.</p>
              <label htmlFor="reemplazo-tipo" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: 4 }}>Reemplazar por</label>
              <SelectorPropio id="reemplazo-tipo" value={reemplazo} onChange={setReemplazo} placeholder="Elige el tipo…" options={otros.map((t) => ({ value: String(t.id), label: t.nombre }))} />
              {!reemplazo && <small style={{ display: 'block', marginTop: 6, color: '#975a16' }}>Elige un tipo para poder eliminar.</small>}
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={trabajando}>Cancelar</button>
          <button type="button" className="auth-btn" style={{ background: '#c53030', borderColor: '#c53030' }} onClick={() => void eliminar()} disabled={!puedeEliminar}>
            {trabajando ? 'Eliminando…' : enUso ? 'Reemplazar y eliminar' : 'Eliminar tipo'}
          </button>
        </div>
      </div>
    </div>
  );
}
