import { useCallback, useEffect, useRef, useState } from 'react';
import { getAvanceTarea, publicarAvance } from '../../services/task.service';
import type { TareaAvance } from '../../types/task';

interface Props {
  taskId: number;
  /** Avance actual de la tarea (0-100) o nulo. */
  progress: number | null;
  /** ¿Puede escribir un comentario y poner el %? (lo decide el servidor). */
  puedeComentar: boolean;
  /** Se llama tras publicar, con el avance que quedó, para que la ventana y la lista de atrás lo reflejen. */
  onPublicado: (progress: number | null) => void;
}

const fechaHora = (iso: string) =>
  new Date(iso).toLocaleString('es-EC', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const ESQUEMA_SISTEMA: TareaAvance['kind'][] = ['STATUS', 'ASSIGNEES', 'DUE_DATE'];

/**
 * Bloque «Avance» de la ventana de tarea: % actual, caja para escribir un comentario (con % opcional) y el
 * historial con fecha, autor y texto (comentarios, cambios de %, de etapa, de responsables y de fecha).
 * No hay checklist ni pasos.
 */
export default function AvanceTarea({ taskId, progress, puedeComentar, onPublicado }: Props) {
  const [historial, setHistorial] = useState<TareaAvance[] | null>(null);
  const [errorCarga, setErrorCarga] = useState(false);
  const [texto, setTexto] = useState('');
  const [porcentaje, setPorcentaje] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);

  const cargar = useCallback(() => {
    setErrorCarga(false);
    getAvanceTarea(taskId).then(setHistorial).catch(() => setErrorCarga(true));
  }, [taskId]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  // Un error pintado arriba pasa desapercibido si la persona ya bajó hasta el botón.
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const pct = porcentaje.trim() === '' ? null : Number(porcentaje);
  const pctInvalido = pct !== null && (!Number.isInteger(pct) || pct < 0 || pct > 100);
  const hayAlgo = texto.trim().length > 0 || (pct !== null && !pctInvalido && pct !== progress);

  const publicar = async () => {
    setError('');
    if (pctInvalido) {
      setError('El avance debe ser un número entero entre 0 y 100.');
      return;
    }
    setEnviando(true);
    try {
      await publicarAvance(taskId, {
        comment: texto.trim() || undefined,
        progress: pct ?? undefined,
      });
      setTexto('');
      setPorcentaje('');
      onPublicado(pct !== null ? pct : progress);
      cargar();
    } catch (err: any) {
      const msg = err?.response?.data?.message;
      setError(typeof msg === 'string' && msg.length < 160 ? msg : 'No se pudo publicar el avance. Inténtalo de nuevo.');
    } finally {
      setEnviando(false);
    }
  };

  const lineaDe = (a: TareaAvance) => {
    if (a.kind === 'PROGRESS') return `Puso el avance en ${a.progress} %.`;
    return a.text ?? '';
  };

  return (
    <div className="avance-bloque" aria-label="Avance de la tarea">
      <div className="avance-bloque-cabecera">
        <h4>Avance</h4>
        <div className="avance-bloque-barra" aria-hidden>
          <span style={{ width: `${progress ?? 0}%` }} />
        </div>
        <span className="avance-bloque-valor">{progress == null ? 'Sin avance' : `${progress} %`}</span>
      </div>

      {puedeComentar ? (
        <div className="avance-form">
          {error && (
            <div ref={errorRef} className="auth-error-banner">{error}</div>
          )}
          <textarea
            className="form-textarea"
            rows={2}
            maxLength={2000}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="¿Cómo va? Escribe un comentario para quienes están en la tarea…"
            aria-label="Comentario de avance"
            style={{ resize: 'none' }}
          />
          <div className="avance-form-fila">
            <label htmlFor={`avance-pct-${taskId}`}>Avance (%)</label>
            <input
              id={`avance-pct-${taskId}`}
              type="number"
              min={0}
              max={100}
              step={1}
              value={porcentaje}
              placeholder={progress == null ? '0-100' : String(progress)}
              onChange={(e) => setPorcentaje(e.target.value)}
            />
            <button
              type="button"
              className="auth-btn"
              style={{ marginLeft: 'auto' }}
              onClick={publicar}
              disabled={enviando || !hayAlgo || pctInvalido}
            >
              {enviando ? 'Publicando...' : 'Publicar avance'}
            </button>
          </div>
        </div>
      ) : (
        <p className="avance-vacio" style={{ marginTop: 0 }}>Solo lectura: no tienes permiso para comentar esta tarea.</p>
      )}

      {errorCarga ? (
        <p className="avance-vacio">No se pudo cargar el historial. <button type="button" className="enlace-tabla" onClick={cargar}>Reintentar</button></p>
      ) : historial === null ? (
        <p className="avance-vacio">Cargando historial...</p>
      ) : historial.length === 0 ? (
        <p className="avance-vacio">Todavía no hay comentarios ni cambios.</p>
      ) : (
        <ul className="avance-historial">
          {historial.map((a) => (
            <li key={a.id} className={`avance-item${ESQUEMA_SISTEMA.includes(a.kind) ? ' avance-item-sistema' : ''}`}>
              <span className="kanban-avatar avance-item-avatar" aria-hidden>{a.author.fullName.charAt(0)}</span>
              <div className="avance-item-cuerpo">
                <div className="avance-item-meta">
                  <strong>{a.author.fullName}</strong> · {fechaHora(a.createdAt)}
                  {a.kind === 'COMMENT' && a.progress != null && <span className="avance-item-pct">{a.progress} %</span>}
                </div>
                <div className="avance-item-texto">{lineaDe(a)}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
