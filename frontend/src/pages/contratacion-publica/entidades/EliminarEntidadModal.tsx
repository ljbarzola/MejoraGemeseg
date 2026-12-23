import { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  archivarEntidadPublica,
  eliminarEntidadPublica,
  getImpactoEliminacionEntidad,
  type CPEntidadImpacto,
} from '../../../services/contratacion-publica.service';

const plural = (n: number, uno: string, varios: string) => `${n.toLocaleString('es-EC')} ${n === 1 ? uno : varios}`;

const mensajeDe = (err: unknown, porDefecto: string) => {
  const m = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  return typeof m === 'string' && m ? m : porDefecto;
};

/** «1 contrato, 2 puestos y 3 horarios»: solo lo principal, en una frase. */
function frase(partes: string[]): string {
  if (partes.length <= 1) return partes.join('');
  return `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`;
}

function resumen(i: CPEntidadImpacto): string {
  const partes: string[] = [];
  if (i.contratos.total) partes.push(plural(i.contratos.total, 'contrato', 'contratos'));
  if (i.puestos) partes.push(plural(i.puestos, 'puesto', 'puestos'));
  if (i.horarios) partes.push(plural(i.horarios, 'horario', 'horarios'));
  if (i.bitacoras) partes.push(plural(i.bitacoras, 'bitácora', 'bitácoras'));
  if (i.solicitudes) partes.push(plural(i.solicitudes, 'solicitud de documentos', 'solicitudes de documentos'));
  if (partes.length === 0) return 'Esta entidad no tiene contratos ni documentos.';
  const guardias = i.guardias.total > 0 ? ' Los guardias no se borran.' : '';
  return `Se borrarán ${frase(partes)}, con todo lo que contienen.${guardias}`;
}

/**
 * Punto de entrada ÚNICO para quitar una entidad. «¿Deseas eliminar X?» con una línea de lo que se borra y dos salidas:
 * «Archivar» (la oculta y conserva todo; se deshace con «Reactivar») o «Eliminar» (borra todo; no se puede deshacer).
 * Las armas o el equipo entregados en sus puestos solo se informan: no bloquean y siguen en Inventario.
 * `puedeEliminar` = permiso de Contratación Pública; sin él solo se ofrece Archivar.
 */
export default function EliminarEntidadModal({
  entidadId,
  nombre,
  archivada,
  puedeEliminar,
  onClose,
  onArchivada,
  onEliminada,
}: {
  entidadId: number;
  nombre: string;
  archivada: boolean;
  puedeEliminar: boolean;
  onClose: () => void;
  onArchivada: () => void;
  onEliminada: () => void;
}) {
  const [impacto, setImpacto] = useState<CPEntidadImpacto | null>(null);
  const [cargando, setCargando] = useState(puedeEliminar);
  const [trabajando, setTrabajando] = useState<'' | 'archivar' | 'eliminar'>('');
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!puedeEliminar) return;
    let vivo = true;
    getImpactoEliminacionEntidad(entidadId)
      .then((i) => { if (vivo) setImpacto(i); })
      .catch((err) => { if (vivo) setError(mensajeDe(err, 'No se pudo revisar qué contiene la entidad. Cierra esta ventana e inténtalo de nuevo.')); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [entidadId, puedeEliminar]);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const archivar = async () => {
    setTrabajando('archivar');
    setError('');
    try {
      await archivarEntidadPublica(entidadId);
      onArchivada();
    } catch (err) {
      setError(mensajeDe(err, 'No se pudo archivar la entidad. Inténtalo de nuevo.'));
      setTrabajando('');
    }
  };

  const eliminar = async () => {
    setTrabajando('eliminar');
    setError('');
    try {
      await eliminarEntidadPublica(entidadId);
      onEliminada();
    } catch (err) {
      setError(mensajeDe(err, 'No se pudo eliminar la entidad. No se borró nada; inténtalo de nuevo.'));
      setTrabajando('');
    }
  };

  const ocupado = trabajando !== '';
  const hayInventario = !!impacto && (impacto.inventario.armas > 0 || impacto.inventario.equipo > 0);

  return (
    <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={ocupado ? undefined : onClose}>
      <div className="modal" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={18} color="#c53030" />
            {puedeEliminar && !archivada ? `¿Archivar o eliminar ${nombre}?` : puedeEliminar ? `¿Eliminar ${nombre}?` : `¿Archivar ${nombre}?`}
          </h3>
        </div>
        <div className="modal-body" style={{ color: '#2d3748', lineHeight: 1.5 }}>
          {error && <div className="form-error" ref={errorRef}>{error}</div>}
          {cargando && <div>Revisando…</div>}
          {!puedeEliminar && (
            <p style={{ margin: 0 }}>
              {archivada
                ? 'Esta entidad ya está archivada: está oculta y se conserva todo. Para borrarla del todo, pídelo a quien administra Contratación Pública (solo ahí se puede eliminar).'
                : 'Con tu permiso puedes archivarla: se oculta de la lista y se conserva todo.'}
            </p>
          )}
          {impacto && (
            <>
              {!archivada && (
                <p style={{ margin: '0 0 8px' }}>
                  <strong>Archivar (recomendado):</strong> la oculta de la lista y conserva todo; se deshace con «Reactivar».
                </p>
              )}
              <p style={{ margin: 0 }}><strong>Eliminar:</strong> {resumen(impacto)} No se puede deshacer.</p>
              {!!impacto.documentosDeEmpresa && (
                <p style={{ margin: '8px 0 0', fontSize: '0.9rem', color: '#4a5568' }}>
                  Hay {plural(impacto.documentosDeEmpresa, 'documento', 'documentos')} de esta entidad en Documentos. No se borran: quedan sin entidad.
                </p>
              )}
              {hayInventario && (
                <p style={{ margin: '8px 0 0', fontSize: '0.9rem', color: '#4a5568' }}>
                  Hay {[
                    impacto.inventario.armas ? plural(impacto.inventario.armas, 'arma', 'armas') : '',
                    impacto.inventario.equipo ? plural(impacto.inventario.equipo, 'unidad de equipo', 'unidades de equipo') : '',
                  ].filter(Boolean).join(' y ')} entregadas en esos puestos: seguirán en Inventario, sin puesto.
                </p>
              )}
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={ocupado}>Cancelar</button>
          {!archivada && (
            <button type="button" className="auth-btn" onClick={archivar} disabled={ocupado || cargando}>
              {trabajando === 'archivar' ? 'Archivando…' : 'Archivar'}
            </button>
          )}
          {puedeEliminar && (
            <button
              type="button"
              className="auth-btn"
              style={{ background: '#c53030', borderColor: '#c53030' }}
              onClick={eliminar}
              disabled={!impacto || ocupado}
            >
              {trabajando === 'eliminar' ? 'Eliminando…' : 'Eliminar'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
