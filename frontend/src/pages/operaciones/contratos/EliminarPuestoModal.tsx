import { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import {
  deletePuesto,
  getImpactoEliminacionPuesto,
  type ImpactoEliminacionPuesto,
} from '../../../services/contratacion-publica.service';

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * «Eliminar puesto» sin sorpresas (2026-12-22). Dice qué se pierde (guardias asignados, días de horario) y qué vuelve al
 * rastrillo (armas y equipo, cada uno con su movimiento en el historial) y pide escribir el nombre, igual que «Eliminar contrato».
 */
export default function EliminarPuestoModal({
  puestoId,
  onClose,
  onDone,
}: {
  puestoId: number;
  onClose: () => void;
  onDone: (resumen: string) => void;
}) {
  const [impacto, setImpacto] = useState<ImpactoEliminacionPuesto | null>(null);
  const [cargando, setCargando] = useState(true);
  const [escrito, setEscrito] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivo = true;
    getImpactoEliminacionPuesto(puestoId)
      .then((i) => { if (vivo) setImpacto(i); })
      .catch((err) => {
        console.error(err);
        if (vivo) setError(err?.response?.data?.message || 'No se pudo revisar el puesto. Cierra esta ventana e inténtalo de nuevo.');
      })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [puestoId]);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const unidadesEquipo = impacto?.equipo.reduce((n, e) => n + e.cantidad, 0) ?? 0;
  // Un puesto vacío (sin guardias, horario ni equipo) se elimina con un solo clic; con algo adentro se pide escribir su nombre.
  const confirmado = !!impacto && (impacto.vacio || escrito.trim().toLowerCase() === impacto.nombre.trim().toLowerCase());

  const eliminar = async () => {
    if (!impacto) return;
    setTrabajando(true);
    setError('');
    try {
      await deletePuesto(puestoId, escrito.trim());
      const partes = [];
      if (impacto.armas.length) partes.push(plural(impacto.armas.length, 'arma volvió', 'armas volvieron') + ' al rastrillo');
      if (unidadesEquipo) partes.push(plural(unidadesEquipo, 'unidad de equipo volvió', 'unidades de equipo volvieron') + ' al almacén');
      onDone(`Puesto «${impacto.nombre}» eliminado${partes.length ? `: ${partes.join(' y ')}` : ''}.`);
    } catch (err: any) {
      console.error(err);
      setError(err?.response?.data?.message || 'No se pudo eliminar el puesto. Inténtalo de nuevo.');
      setTrabajando(false);
    }
  };

  const seBorra: string[] = [];
  if (impacto) {
    if (impacto.guardias > 0) seBorra.push(`${plural(impacto.guardias, 'guardia asignado', 'guardias asignados')} (dejan de estar en este puesto)`);
    if (impacto.diasHorario > 0) seBorra.push(`${plural(impacto.diasHorario, 'día', 'días')} de horario con turnos, en ${plural(impacto.horarios, 'mes', 'meses')} (los turnos de este puesto se borran)`);
  }

  return (
    <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={trabajando ? undefined : onClose}>
      <div className="modal" style={{ maxWidth: '520px' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={18} color="#c53030" />
            Eliminar puesto
          </h3>
        </div>
        <div className="modal-body" style={{ color: '#2d3748', lineHeight: 1.5 }}>
          {error && <div className="form-error" ref={errorRef}>{error}</div>}
          {cargando && <div>Revisando qué tiene el puesto…</div>}

          {impacto && (
            <>
              <p style={{ margin: '0 0 8px' }}>
                Vas a eliminar el puesto <strong>{impacto.nombre}</strong> ({impacto.entidad} · contrato {impacto.contratoNumero}).
              </p>

              <p style={{ margin: '0 0 4px', fontWeight: 600 }}>Se borra:</p>
              {seBorra.length === 0 ? (
                <p style={{ margin: '0 0 8px' }}>Solo el puesto: no tiene guardias, horario ni equipo.</p>
              ) : (
                <ul style={{ margin: '0 0 8px', paddingLeft: 20 }}>
                  {seBorra.map((t) => <li key={t}>{t}</li>)}
                </ul>
              )}

              {(impacto.armas.length > 0 || impacto.equipo.length > 0) && (
                <>
                  <p style={{ margin: '0 0 4px', fontWeight: 600 }}>Vuelve al rastrillo (queda anotado en el historial de cada una):</p>
                  <ul style={{ margin: '0 0 8px', paddingLeft: 20 }}>
                    {impacto.armas.map((a) => <li key={a.serie}>Arma {a.clase.toLowerCase()} serie {a.serie}</li>)}
                    {impacto.equipo.map((e) => (
                      <li key={`${e.articulo}-${e.variante}`}>{e.cantidad} × {e.articulo}{e.variante ? ` (${e.variante})` : ''}</li>
                    ))}
                  </ul>
                </>
              )}

              <p style={{ margin: '0 0 8px' }}>
                {impacto.vacio
                  ? 'Esta acción no se puede deshacer.'
                  : 'Esta acción no se puede deshacer. Si solo quieres sacar a alguien del puesto, edítalo y quita al guardia: no hace falta eliminarlo.'}
              </p>
              {!impacto.vacio && (<>
              <label htmlFor="eliminar-puesto-nombre" style={{ display: 'block', fontSize: '0.85rem', marginBottom: 4 }}>
                Para confirmar, escribe el nombre del puesto: <strong>{impacto.nombre}</strong>
              </label>
              <input
                id="eliminar-puesto-nombre"
                type="text"
                value={escrito}
                onChange={(e) => setEscrito(e.target.value)}
                placeholder={impacto.nombre}
                autoComplete="off"
                autoFocus
                style={{ width: '100%' }}
              />
              </>)}
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={trabajando}>Cancelar</button>
          {impacto && (
            <button
              type="button"
              className="auth-btn"
              style={{ background: '#c53030', borderColor: '#c53030' }}
              onClick={eliminar}
              disabled={!confirmado || trabajando}
            >
              {trabajando ? 'Eliminando…' : 'Eliminar puesto'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
