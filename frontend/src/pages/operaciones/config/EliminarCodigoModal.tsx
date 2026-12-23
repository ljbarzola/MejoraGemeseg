import { useEffect, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import SelectorPropio from '../../../components/common/SelectorPropio';
import { deleteCodigoTurno, getCodigosTurno, getUsoCodigoTurno, type UsoCodigoTurno } from '../../../services/contratacion-publica.service';
import type { CPCodigoTurno } from '../../../types/contratacion-publica';
import { mensajeError } from '../../../utils/entregasCp';

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

/**
 * «Eliminar código de turno» sin dejar horarios huérfanos (2026-12-22): dice cuántos días de horario lo usan y, si alguno lo usa,
 * pide elegir con qué código se reemplaza antes de borrar (el servidor cambia las celdas y los patrones y borra en un solo paso).
 */
export default function EliminarCodigoModal({ codigo, onClose, onDone }: { codigo: CPCodigoTurno; onClose: () => void; onDone: (mensaje: string) => void }) {
  const [uso, setUso] = useState<UsoCodigoTurno | null>(null);
  const [otros, setOtros] = useState<CPCodigoTurno[]>([]);
  const [reemplazo, setReemplazo] = useState('');
  const [cargando, setCargando] = useState(true);
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let vivo = true;
    Promise.all([getUsoCodigoTurno(codigo.id), getCodigosTurno()])
      .then(([u, todos]) => {
        if (!vivo) return;
        setUso(u);
        setOtros(todos.filter((c) => c.id !== codigo.id && c.activo));
      })
      .catch((err) => { console.error(err); if (vivo) setError(mensajeError(err, 'No se pudo revisar dónde se usa este código. Cierra esta ventana e inténtalo de nuevo.')); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [codigo.id]);

  useEffect(() => { if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, [error]);

  const enUso = !!uso && uso.celdas + uso.patrones > 0;
  const puedeEliminar = !!uso && !trabajando && (!enUso || !!reemplazo);

  const eliminar = async () => {
    if (!uso) return;
    setTrabajando(true);
    setError('');
    try {
      await deleteCodigoTurno(codigo.id, reemplazo ? Number(reemplazo) : null);
      const nuevo = otros.find((c) => String(c.id) === reemplazo);
      onDone(`Código «${codigo.codigo}» eliminado${enUso && nuevo ? `; sus ${plural(uso.celdas, 'día', 'días')} de horario ahora usan «${nuevo.codigo}»` : ''}.`);
    } catch (err) {
      console.error(err);
      setError(mensajeError(err, 'No se pudo eliminar el código. No se cambió nada; inténtalo de nuevo.'));
      setTrabajando(false);
    }
  };

  return (
    <div className="modal-overlay" style={{ zIndex: 1100 }} onClick={trabajando ? undefined : onClose}>
      <div className="modal" style={{ maxWidth: 500 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><AlertTriangle size={18} color="#c53030" /> Eliminar el código «{codigo.codigo}»</h3>
        </div>
        <div className="modal-body" style={{ color: '#2d3748', lineHeight: 1.5 }}>
          {error && <div className="form-error" ref={errorRef}>{error}</div>}
          {cargando && <div>Revisando dónde se usa…</div>}
          {uso && !enUso && <p style={{ margin: 0 }}><strong>{codigo.nombre}</strong> no está en ningún horario ni patrón. Se puede eliminar sin cambiar nada más.</p>}
          {uso && enUso && (
            <>
              <p style={{ margin: '0 0 8px' }}>
                <strong>{codigo.nombre}</strong> está en {plural(uso.celdas, 'día', 'días')} de horario ({plural(uso.horarios, 'horario', 'horarios')}, {plural(uso.puestos, 'puesto', 'puestos')})
                {uso.patrones > 0 ? ` y en ${plural(uso.patrones, 'patrón de rotación', 'patrones de rotación')}` : ''}.
              </p>
              <p style={{ margin: '0 0 10px' }}>Para no dejar horarios con un código que ya no existe, elige con cuál se reemplaza. Se cambia en todos a la vez.</p>
              <label htmlFor="reemplazo-codigo" style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: 4 }}>Reemplazar por</label>
              <SelectorPropio
                id="reemplazo-codigo"
                value={reemplazo}
                onChange={setReemplazo}
                placeholder="Elige el código nuevo…"
                options={otros.map((c) => ({ value: String(c.id), label: `${c.codigo} — ${c.nombre}` }))}
              />
              {!reemplazo && <small style={{ display: 'block', marginTop: 6, color: '#975a16' }}>Elige un código para poder eliminar.</small>}
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={trabajando}>Cancelar</button>
          <button type="button" className="auth-btn" style={{ background: '#c53030', borderColor: '#c53030' }} onClick={() => void eliminar()} disabled={!puedeEliminar}>
            {trabajando ? 'Eliminando…' : enUso ? 'Reemplazar y eliminar' : 'Eliminar código'}
          </button>
        </div>
      </div>
    </div>
  );
}
