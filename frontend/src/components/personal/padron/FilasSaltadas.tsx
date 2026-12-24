import type { FilaSaltadaImportacion, HojaImportacion } from '../../../services/padron.service';

/** Qué se reconoció en la hoja además de las personas: grupos (entidades) y filas que no se toman, con la opción de rescatarlas. */
export default function FilasSaltadas({ hoja, onRescatar }: { hoja: HojaImportacion; onRescatar: (s: FilaSaltadaImportacion) => void }) {
  const personas = hoja.filas.length;
  const grupos = [...new Set(hoja.filas.map((f) => f.grupo).filter((g): g is string => !!g))];
  return (
    <div className="imp-lectura">
      <p>
        <b>{personas}</b> {personas === 1 ? 'persona' : 'personas'}
        {grupos.length > 0 && <> en <b>{grupos.length}</b> {grupos.length === 1 ? 'grupo' : 'grupos'}</>}
        {hoja.saltadas.length > 0 && <> · <b>{hoja.saltadas.length}</b> {hoja.saltadas.length === 1 ? 'fila no es una persona' : 'filas no son personas'}</>}
      </p>
      {grupos.length > 0 && <div className="imp-ejemplos">{grupos.map((g) => <span key={g}>{g}</span>)}</div>}
      {hoja.saltadas.length > 0 && (
        <details>
          <summary>Ver las filas que no se toman como personas</summary>
          <ul>
            {hoja.saltadas.map((s) => (
              <li key={s.fila}>
                <span className="imp-lectura-fila">Fila {s.fila}</span>
                <span className="imp-lectura-texto">{s.texto}</span>
                <span className="imp-lectura-motivo">{s.motivo}</span>
                {s.tipo !== 'ENCABEZADO' && <button type="button" className="btn-secondary" onClick={() => onRescatar(s)}>Es una persona</button>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
