import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import ErrorBanner from './ErrorBanner';
import ConfirmDialog from './ConfirmDialog';
import FaltaLista, { type FaltaFormulario } from './FaltaLista';

export type { FaltaFormulario };

interface FormModalProps {
  title: string;
  /** Una frase bajo el título que explica para qué sirve lo que se va a guardar. */
  descripcion?: string;
  onClose: () => void;
  /** Se llama al pulsar el botón principal o la tecla Enter dentro de un campo. */
  onSubmit: () => void;
  submitLabel?: string;
  saving?: boolean;
  /** Error ya traducido a un mensaje corto; se muestra arriba y se trae a la vista. */
  error?: string;
  /** Ancho máximo del cuadro en px (por defecto 520). */
  ancho?: number;
  /** Tamaño de UX §30 (`modal-ventas-sm|md|lg`); si se indica, manda sobre `ancho`. */
  tamano?: 'sm' | 'md' | 'lg';
  /**
   * Lo que todavía impide guardar (UX §33): mientras haya algo, el botón principal queda desactivado y al lado
   * se lista «Falta: Cliente, Fecha de salida», cada nombre es un botón que lleva hasta ese campo.
   */
  faltan?: FaltaFormulario[];
  /** Se llama al pulsar un nombre de «Falta: …», justo antes de llevar a la persona al campo (p. ej. para marcarlos en rojo). */
  onIrACampo?: (id: string) => void;
  /** Alinea los campos de una misma fila: etiquetas de una sola línea y filas con `align-items: start` (UX §33). */
  alineado?: boolean;
  /** Solo consulta (p. ej. la ficha abierta desde Contratación Pública): sin botón de guardar y «Cancelar» pasa a «Cerrar». */
  soloLectura?: boolean;
  /**
   * Hay datos escritos que se perderían (2026-12-22): al cerrar (✕, Cancelar, Escape o clic afuera) se pregunta «¿Descartar lo
   * escrito?» con el diálogo propio. Sin esto se cierra directo, como siempre.
   */
  conCambios?: boolean;
  children: ReactNode;
}

/**
 * Ventana para CREAR o EDITAR un registro sin salir de la lista (2026-10-28): antes cada pantalla de
 * Cacao abría un formulario suelto encima de la tabla, que empujaba el listado hacia abajo y dejaba
 * el error fuera de pantalla. Aquí el foco cae en el primer campo, Enter guarda, Escape cierra y el
 * error aparece dentro de la ventana. Los campos van dentro como `.form-group` / `.form-row`.
 */
export default function FormModal({
  title, descripcion, onClose, onSubmit, submitLabel = 'Guardar', saving = false, error = '', ancho = 520, tamano, faltan = [], onIrACampo, alineado = false, soloLectura = false, conCambios = false, children,
}: FormModalProps) {
  const [preguntandoDescarte, setPreguntandoDescarte] = useState(false);
  const cerrar = () => { if (preguntandoDescarte) { setPreguntandoDescarte(false); return; } if (conCambios && !soloLectura) setPreguntandoDescarte(true); else onClose(); };
  const cerrarRef = useRef(cerrar);
  cerrarRef.current = cerrar;
  const titleId = useId();
  const cuerpoRef = useRef<HTMLDivElement>(null);
  const superficieRef = useRef<HTMLDivElement>(null);

  // El primer campo editable recibe el foco para poder escribir de inmediato.
  useEffect(() => {
    cuerpoRef.current?.querySelector<HTMLElement>('input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled])')?.focus();
  }, []);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || saving) return;
      // Con otra ventana abierta encima (p. ej. «Crear cliente» sobre el viaje) Escape solo actúa en la de arriba.
      const ventanas = document.querySelectorAll('.modal-overlay');
      const ultima = ventanas[ventanas.length - 1];
      if (ultima && !(superficieRef.current?.contains(ultima))) return;
      cerrarRef.current();
    };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [saving]);

  const alEnviar = (e: FormEvent) => {
    e.preventDefault();
    if (!saving && faltan.length === 0) onSubmit();
  };

  return (
    <div className="modal-overlay" ref={superficieRef} onClick={() => { if (!saving) cerrar(); }}>
      <div className={tamano ? `modal modal-ventas-${tamano}` : 'modal'} style={tamano ? undefined : { maxWidth: ancho }} role="dialog" aria-modal="true" aria-labelledby={titleId} onClick={(e) => e.stopPropagation()}>
        <form onSubmit={alEnviar} noValidate>
          <div className="modal-header">
            <h3 id={titleId}>{title}</h3>
            <button type="button" className="modal-close" onClick={cerrar} disabled={saving} aria-label="Cerrar">✕</button>
          </div>
          <div className={alineado ? 'modal-body form-alineado' : 'modal-body'} ref={cuerpoRef}>
            {descripcion && <p style={{ margin: 0, color: '#718096', fontSize: '13px' }}>{descripcion}</p>}
            <ErrorBanner mensaje={error} />
            {children}
          </div>
          <div className="modal-actions">
            <FaltaLista faltan={faltan} onIrACampo={onIrACampo} />
            <button type="button" className="btn-secondary" onClick={cerrar} disabled={saving}>{soloLectura ? 'Cerrar' : 'Cancelar'}</button>
            {!soloLectura && <button type="submit" className="auth-btn" disabled={saving || faltan.length > 0}>{saving ? 'Guardando…' : submitLabel}</button>}
          </div>
        </form>
      </div>
      {preguntandoDescarte && (
        <ConfirmDialog
          title="¿Descartar lo escrito?"
          message="Si sales ahora, lo que escribiste no se guardará."
          confirmLabel="Descartar"
          cancelLabel="Seguir editando"
          danger
          onConfirm={() => { setPreguntandoDescarte(false); onClose(); }}
          onCancel={() => setPreguntandoDescarte(false)}
        />
      )}
    </div>
  );
}
