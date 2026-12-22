import { Plus, Trash2 } from 'lucide-react';
import { MAX_NUMERO_SELLO, MAX_SELLOS, MAX_TIPO_SELLO } from '../../types/custodiaGuia';
import Selector from '../common/Selector';

/** Un sello en el formulario de la custodia: su tipo y su número (opcional). El `id` lo conserva el servidor. */
export interface SelloFila {
  id: string;
  tipo: string;
  numero: string;
  /** Eligió «Otro»: el tipo se escribe a mano. */
  otro?: boolean;
}

const MARCA_OTRO = '__otro__';
const mismo = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Los sellos de un contenedor (2026-12-09): se agregan los que haga falta, de cualquier tipo y mezclados, cada uno con
 * su número (opcional). Los sellos nunca son obligatorios al programar la custodia.
 */
export default function SellosDelContenedor({ sellos, tipos, onChange, idBase, nuevoId, maximoRestante }: {
  sellos: SelloFila[];
  /** Los tipos de sello configurados (sin «Otro»). */
  tipos: string[];
  onChange: (sellos: SelloFila[]) => void;
  idBase: string;
  nuevoId: () => string;
  /** Cuántos sellos más caben en todo el viaje. */
  maximoRestante: number;
}) {
  const cambiar = (i: number, patch: Partial<SelloFila>) => onChange(sellos.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  return (
    <div style={{ paddingTop: 10, borderTop: '1px dashed #e2e8f0' }} data-testid="sellos-contenedor">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
        <strong style={{ fontSize: '0.82rem', color: '#1e3a5f' }}>Sellos{sellos.length ? ` (${sellos.length})` : ''}</strong>
        <span style={{ fontSize: '0.72rem', color: '#718096' }}>Opcional. Pueden ser de varios tipos; el número también es opcional.</span>
      </div>
      {sellos.length === 0 && <p style={{ fontSize: '0.78rem', color: '#a0aec0', margin: '0 0 8px' }}>Sin sellos. El custodio también puede anotarlos en campo.</p>}
      {sellos.map((s, i) => {
        const esOtro = !!s.otro || (!!s.tipo && !tipos.some((t) => mismo(t, s.tipo)));
        const valorTipo = esOtro ? MARCA_OTRO : tipos.find((t) => mismo(t, s.tipo)) ?? '';
        return (
          <div key={s.id} className="form-row" style={{ alignItems: 'flex-end', marginBottom: 6 }}>
            <div className="form-group" style={{ minWidth: 170 }}>
              <label htmlFor={`${idBase}-${i}-tipo`}>Tipo de sello</label>
              <Selector
                id={`${idBase}-${i}-tipo`} value={valorTipo}
                onChange={(e) => (e.target.value === MARCA_OTRO ? cambiar(i, { otro: true, tipo: '' }) : cambiar(i, { otro: false, tipo: e.target.value }))}
              >
                <option value="">Elegir tipo…</option>
                {tipos.map((t) => <option key={t} value={t}>{t}</option>)}
                <option value={MARCA_OTRO}>Otro…</option>
              </Selector>
            </div>
            {esOtro && (
              <div className="form-group" style={{ minWidth: 150 }}>
                <label htmlFor={`${idBase}-${i}-otro`}>¿Qué tipo?</label>
                <input id={`${idBase}-${i}-otro`} value={s.tipo} maxLength={MAX_TIPO_SELLO} placeholder="Ej: Precinto" onChange={(e) => cambiar(i, { tipo: e.target.value })} />
              </div>
            )}
            <div className="form-group" style={{ minWidth: 150 }}>
              <label htmlFor={`${idBase}-${i}-numero`}>N.º o código (opcional)</label>
              <input id={`${idBase}-${i}-numero`} value={s.numero} maxLength={MAX_NUMERO_SELLO} placeholder="Ej: 123456" onChange={(e) => cambiar(i, { numero: e.target.value })} />
            </div>
            <button
              type="button" className="btn-secondary icon-btn" title={`Quitar el sello ${i + 1}`} aria-label={`Quitar el sello ${i + 1}`}
              onClick={() => onChange(sellos.filter((_, j) => j !== i))}
            >
              <Trash2 size={14} color="#c53030" />
            </button>
          </div>
        );
      })}
      <button
        type="button" className="btn-secondary" disabled={maximoRestante <= 0}
        style={{ padding: '6px 14px', fontSize: '0.82rem' }}
        onClick={() => onChange([...sellos, { id: nuevoId(), tipo: '', numero: '' }])}
      >
        <Plus size={14} /> Agregar sello
      </button>
      {maximoRestante <= 0 && <span style={{ fontSize: '0.72rem', color: '#718096', marginLeft: 8 }}>Máximo {MAX_SELLOS} sellos por viaje.</span>}
    </div>
  );
}
