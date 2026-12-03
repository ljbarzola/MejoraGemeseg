import { X } from 'lucide-react';
import BuscadorSelect from './BuscadorSelect';

interface Props {
  /** Lo elegido hasta ahora. */
  value: string[];
  /** Todo lo que se puede elegir (lo ya elegido que no esté aquí también se muestra). */
  options: string[];
  onAdd: (opcion: string) => void;
  onRemove: (opcion: string) => void;
  placeholder?: string;
  vacio?: string;
}

/**
 * Selección múltiple para listas largas: lo elegido sale como etiquetas con «×» y se agrega buscando en la lista.
 * Reemplaza a la caja de casillas cuando hay decenas de opciones (p. ej. el catálogo de servicios).
 */
export default function SelectorEtiquetas({ value, options, onAdd, onRemove, placeholder = 'Buscar y agregar…', vacio = 'Nada elegido todavía.' }: Props) {
  const disponibles = options.filter((o) => !value.includes(o)).map((o) => ({ value: o, label: o }));
  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8, minHeight: 30, alignItems: 'center' }}>
        {value.length === 0 && <span style={{ color: '#718096', fontSize: 13 }}>{vacio}</span>}
        {value.map((v) => (
          <span key={v} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 6px 4px 10px', borderRadius: 999, background: '#ebf4ff', color: '#2c5282', fontSize: 13, fontWeight: 500 }}>
            {v}
            <button type="button" onClick={() => onRemove(v)} aria-label={`Quitar ${v}`} title="Quitar"
              style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 18, height: 18, borderRadius: 999, border: 'none', background: 'rgba(44,82,130,.15)', color: '#2c5282', cursor: 'pointer', padding: 0 }}>
              <X size={12} />
            </button>
          </span>
        ))}
      </div>
      <BuscadorSelect value="" options={disponibles} onChange={(v) => { if (v !== '') onAdd(String(v)); }}
        placeholder={placeholder} sinOpciones="Ya elegiste todas las opciones." />
    </div>
  );
}
