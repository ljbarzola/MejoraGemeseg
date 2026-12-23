import { useEffect, useState } from 'react';
import { getSugerenciasOrdenCP, ligarFacturaOrdenCP, type SugerenciaOrdenCP } from '../../services/contabilidad.service';

/**
 * «Orden de Contratación Pública»: si el cliente de la factura es una entidad con órdenes, se sugiere la orden y el mes que cubre
 * (opcional). Al guardar, ese mes de la orden queda «Facturado» en Contratación Pública. Se liga por ids; el cliente se reconoce por
 * su RUC (o su nombre) solo para SUGERIR.
 */
export default function OrdenCpSelector({
  facturaId, salesClientId, identificacion, nombre, contratoId, mes, onChange, disabled,
}: {
  facturaId?: number | null;
  salesClientId: number | null;
  identificacion: string;
  nombre: string;
  contratoId: number | null;
  mes: string | null;
  onChange: (contratoId: number | null, mes: string | null) => void;
  disabled?: boolean;
}) {
  const [ordenes, setOrdenes] = useState<SugerenciaOrdenCP[]>([]);

  useEffect(() => {
    const t = setTimeout(() => {
      getSugerenciasOrdenCP({ salesClientId, identificacion: identificacion.trim(), nombre: nombre.trim(), facturaId })
        .then((r) => setOrdenes(r.ordenes))
        .catch(() => setOrdenes([]));
    }, 400);
    return () => clearTimeout(t);
  }, [salesClientId, identificacion, nombre, facturaId]);

  const elegida = ordenes.find((o) => o.contratoId === contratoId) ?? null;
  const sugerida = ordenes.find((o) => o.sugerido);
  // Una factura ya ligada a una orden que la búsqueda no trae (cliente cambiado a mano): se deja visible para poder quitarla.
  if (!ordenes.length && contratoId == null) return null;

  return (
    <div className="form-group" style={{ background: '#f7fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '10px 12px' }}>
      <label style={{ fontWeight: 600 }}>Orden de Contratación Pública (opcional)</label>
      <small style={{ display: 'block', color: '#718096', marginBottom: 8 }}>
        Este cliente tiene órdenes. Si esta factura cubre un mes de una de ellas, elígelo: ese mes queda «Facturado».
      </small>
      <div className="form-row">
        <div className="form-group">
          <label htmlFor="fact-orden-cp">Orden</label>
          <select id="fact-orden-cp" className="filter-select" value={contratoId ?? ''} disabled={disabled}
            onChange={(e) => {
              const id = e.target.value ? Number(e.target.value) : null;
              onChange(id, id ? (ordenes.find((o) => o.contratoId === id)?.sugerido ?? null) : null);
            }}>
            <option value="">No ligar a una orden</option>
            {ordenes.map((o) => <option key={o.contratoId} value={o.contratoId}>{o.numero} · {o.entidad}</option>)}
            {contratoId != null && !elegida && <option value={contratoId}>Orden ligada (#{contratoId})</option>}
          </select>
        </div>
        <div className="form-group">
          <label htmlFor="fact-mes-cp">Mes que cubre</label>
          <select id="fact-mes-cp" className="filter-select" value={mes ?? ''} disabled={disabled || contratoId == null}
            onChange={(e) => onChange(contratoId, e.target.value || null)}>
            <option value="">Elige el mes</option>
            {(elegida?.meses ?? []).slice().reverse().map((m) => (
              <option key={m.mes} value={m.mes}>{m.etiqueta}{m.enCurso ? ' (en curso)' : ''}{m.facturaNumero ? ` · ya tiene factura ${m.facturaNumero}` : m.conCur ? ' · ya tiene CUR' : ''}</option>
            ))}
            {mes && !elegida?.meses.some((m) => m.mes === mes) && <option value={mes}>{mes}</option>}
          </select>
        </div>
      </div>
      {contratoId == null && sugerida && (
        <button type="button" className="btn-secondary" style={{ fontSize: '0.8rem' }} disabled={disabled} onClick={() => onChange(sugerida.contratoId, sugerida.sugerido)}>
          Usar sugerencia: {sugerida.numero} · {sugerida.meses.find((m) => m.mes === sugerida.sugerido)?.etiqueta}
        </button>
      )}
    </div>
  );
}

/** En el detalle de una factura ya emitida: ligarla (o cambiarla) a la orden y el mes que cubre sin volver a abrir el borrador. */
export function LigaOrdenCpEmitida({
  factura, puedeEscribir, onCambio, onError,
}: {
  factura: { id: number; salesClientId: number | null; clienteIdentificacion: string; clienteNombre: string; cpContratoId?: number | null; cpMes?: string | null };
  puedeEscribir: boolean;
  onCambio: () => void;
  onError: (mensaje: string) => void;
}) {
  const [contratoId, setContratoId] = useState<number | null>(factura.cpContratoId ?? null);
  const [mes, setMes] = useState<string | null>(factura.cpMes ?? null);
  const [guardando, setGuardando] = useState(false);
  const cambio = contratoId !== (factura.cpContratoId ?? null) || mes !== (factura.cpMes ?? null);

  async function guardar() {
    if (contratoId != null && !mes) { onError('Elige el mes que cubre la orden, o quita la orden.'); return; }
    setGuardando(true);
    try {
      await ligarFacturaOrdenCP(factura.id, { contratoId, mes: contratoId != null ? mes : null });
      onCambio();
    } catch (e: any) {
      onError(e?.response?.data?.message || 'No se pudo ligar la factura a la orden. Inténtalo de nuevo.');
    } finally {
      setGuardando(false);
    }
  }

  if (!puedeEscribir && factura.cpContratoId == null) return null;
  return (
    <div>
      <OrdenCpSelector facturaId={factura.id} salesClientId={factura.salesClientId} identificacion={factura.clienteIdentificacion} nombre={factura.clienteNombre}
        contratoId={contratoId} mes={mes} onChange={(c, m) => { setContratoId(c); setMes(m); }} disabled={!puedeEscribir || guardando} />
      {puedeEscribir && cambio && (
        <button type="button" className="auth-btn" style={{ marginTop: 8 }} onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar la orden'}</button>
      )}
    </div>
  );
}
