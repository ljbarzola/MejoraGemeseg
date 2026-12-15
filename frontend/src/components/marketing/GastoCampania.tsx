import { useState } from 'react';
import { X } from 'lucide-react';
import ErrorAviso from './ErrorAviso';
import { dinero, textoUnidades } from './gastoUtil';
import type { MarketingGastoCampania } from '../../types/marketing';

/** Contador de gasto de IA de una campaña (imágenes y videos) con su límite y el del mes. */
export default function GastoCampania({
  gasto,
  puedeEditar,
  onGuardarLimite,
}: {
  gasto: MarketingGastoCampania;
  puedeEditar: boolean;
  onGuardarLimite: (limite: number | null) => Promise<void>;
}) {
  const [editando, setEditando] = useState(false);
  const c = gasto.campania;
  const clase = c.estado === 'BLOQUEADO' ? ' marketing-gasto--bloqueado' : c.estado === 'AVISO' ? ' marketing-gasto--aviso' : '';
  const sinPrecio = c.incompleto;
  return (
    <>
      <section className={`marketing-gasto${clase}`} aria-label="Gasto de IA de la campaña">
        <div className="marketing-gasto-bloque">
          <span>Gasto de IA de esta campaña</span>
          <strong>{sinPrecio ? 'Sin precio' : dinero(c.gastado)}</strong>
          <small>{c.unidadesImagen + c.unidadesVideo === 0 ? 'Todavía no se generó ninguna imagen ni video' : `${textoUnidades(c.unidadesImagen, c.unidadesVideo)} generadas`}</small>
        </div>
        {c.limite !== null && (
          <div className="marketing-gasto-barra">
            <div className="pista"><span style={{ width: `${Math.min(100, c.porcentaje ?? 0)}%` }} /></div>
            <small>
              {c.porcentaje ?? 0} % de {dinero(c.limite)}
              {gasto.limiteCampaniaPropio !== null ? ' (límite de esta campaña)' : ' (límite general)'}
            </small>
          </div>
        )}
        {gasto.mes.limite !== null || gasto.mes.unidadesImagen + gasto.mes.unidadesVideo > 0 ? (
          <div className="marketing-gasto-bloque">
            <span>Este mes en Marketing</span>
            <strong>{gasto.mes.incompleto ? 'Sin precio' : dinero(gasto.mes.gastado)}</strong>
            <small>{gasto.mes.limite !== null ? `de ${dinero(gasto.mes.limite)} (${gasto.mes.porcentaje ?? 0} %)` : 'sin límite mensual'}</small>
          </div>
        ) : null}
        {puedeEditar && (
          <button type="button" className="btn-secondary" style={{ marginLeft: 'auto' }} onClick={() => setEditando(true)}>
            Cambiar límite
          </button>
        )}
        {c.estado === 'BLOQUEADO' && (
          <p className="marketing-gasto-mensaje">Esta campaña llegó a su límite: no se generan más imágenes ni videos hasta que lo subas.</p>
        )}
        {c.estado === 'AVISO' && <p className="marketing-gasto-mensaje">Te acercas al límite de gasto de esta campaña.</p>}
        {gasto.mes.estado === 'BLOQUEADO' && (
          <p className="marketing-gasto-mensaje" style={{ color: '#9b2c2c', fontWeight: 600 }}>
            Marketing llegó al límite del mes: no se generan más imágenes ni videos hasta el mes que viene o hasta subirlo en Configuración.
          </p>
        )}
        {gasto.mes.estado === 'AVISO' && <p className="marketing-gasto-mensaje">Te acercas al límite de gasto del mes.</p>}
        {sinPrecio && (
          <p className="marketing-gasto-mensaje">
            Falta el costo por imagen o video para calcular el gasto en dólares: escríbelo en Configuración → Límites de gasto.
          </p>
        )}
      </section>
      {editando && (
        <LimiteModal
          gasto={gasto}
          onClose={() => setEditando(false)}
          onGuardar={async (v) => {
            await onGuardarLimite(v);
            setEditando(false);
          }}
        />
      )}
    </>
  );
}

function LimiteModal({
  gasto,
  onClose,
  onGuardar,
}: {
  gasto: MarketingGastoCampania;
  onClose: () => void;
  onGuardar: (limite: number | null) => Promise<void>;
}) {
  const [valor, setValor] = useState(gasto.limiteCampaniaPropio !== null ? String(gasto.limiteCampaniaPropio) : '');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const guardar = async () => {
    const texto = valor.trim().replace(',', '.');
    const n = texto === '' ? null : Number(texto);
    if (n !== null && (!Number.isFinite(n) || n < 0)) {
      setError('Escribe un monto en dólares, por ejemplo 5 o 7.50.');
      return;
    }
    setGuardando(true);
    setError('');
    try {
      await onGuardar(n);
    } catch (err: any) {
      setError(err.response?.data?.message || 'No se pudo guardar el límite.');
      setGuardando(false);
    }
  };
  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal modal-ventas-sm">
        <div className="modal-header">
          <h3>Límite de gasto de esta campaña</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={16} /></button>
        </div>
        <div className="modal-body">
          <ErrorAviso mensaje={error} />
          <p className="marketing-nota">
            Es lo máximo que se puede gastar en imágenes y videos de IA en esta campaña. Al llegar, la app deja de generar. Vacío = usa el límite general
            {gasto.limiteCampaniaGeneral !== null ? ` (${dinero(gasto.limiteCampaniaGeneral)})` : ' (ahora no hay ninguno)'}.
          </p>
          <div className="form-group">
            <label htmlFor="marketing-limite-campania">Límite en dólares</label>
            <input
              id="marketing-limite-campania"
              type="text"
              inputMode="decimal"
              className="form-input"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              placeholder="Ej. 5"
            />
          </div>
        </div>
        <div className="modal-actions">
          <button className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button className="auth-btn" onClick={guardar} disabled={guardando}>{guardando ? 'Guardando...' : 'Guardar límite'}</button>
        </div>
      </div>
    </div>
  );
}
