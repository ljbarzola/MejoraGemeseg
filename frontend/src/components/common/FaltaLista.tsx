import { irAlCampo } from '../../utils/irAlCampo';
import '../../styles/formFalta.css';

/** Algo que impide guardar: `id` es el del campo en pantalla y `etiqueta` el nombre corto que se lista en «Falta: …». */
export interface FaltaFormulario {
  id: string;
  etiqueta: string;
  /** `falta` (por defecto) = dato obligatorio vacío; `revisar` = dato escrito que no sirve (p. ej. llegada antes de salida). */
  tipo?: 'falta' | 'revisar';
}

/**
 * «Falta: Cliente, Fecha de salida» junto al botón principal (UX §33). Cada nombre es un botón que lleva hasta ese
 * campo. Lo escrito pero inválido va aparte, como «Revisar: …». Sin nada pendiente no pinta nada.
 * `FormModal` lo pone solo; los formularios que no son ventana (pestañas de Configuración) lo usan al lado de su «Guardar».
 */
export default function FaltaLista({ faltan, onIrACampo }: { faltan: FaltaFormulario[]; onIrACampo?: (id: string) => void }) {
  if (faltan.length === 0) return null;
  const faltantes = faltan.filter((f) => f.tipo !== 'revisar');
  const porRevisar = faltan.filter((f) => f.tipo === 'revisar');
  const irA = (id: string) => { onIrACampo?.(id); irAlCampo(id); };
  const lista = (items: FaltaFormulario[]) => items.map((f) => (
    <span key={`${f.id}-${f.etiqueta}`}>
      <button type="button" className="form-falta-item" onClick={() => irA(f.id)}>{f.etiqueta}</button>
    </span>
  ));
  return (
    <div className="form-falta" role="status">
      {faltantes.length > 0 && <div className="form-falta-grupo"><strong>Falta:</strong>{lista(faltantes)}</div>}
      {porRevisar.length > 0 && <div className="form-falta-grupo"><strong>Revisar:</strong>{lista(porRevisar)}</div>}
    </div>
  );
}
