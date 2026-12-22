import { useEffect, useRef, useState, type ReactNode } from 'react';
import ConfirmDialog from '../components/common/ConfirmDialog';

/**
 * «¿Descartar lo escrito?» al cerrar un formulario con datos sin guardar (revisión de CP/Operaciones, 2026-12-22). Antes, Cancelar,
 * la X y el clic fuera de la ventana borraban todo sin preguntar. Se pasa el contenido actual del formulario (cualquier valor que se pueda
 * convertir a texto): si es distinto al del primer momento, al cerrar se pregunta; si no, se cierra directo.
 *
 *   const { cerrar, dialogo } = useDescartarCambios({ numero, objeto }, onClose);
 *   ... onClick={cerrar} ... {dialogo}
 */
// Ventanas con este aviso abiertas, de la más vieja a la más nueva: Esc solo actúa sobre la de más arriba.
const pila: symbol[] = [];

export function useDescartarCambios(contenido: unknown, onClose: () => void): { cerrar: () => void; dialogo: ReactNode } {
  const inicial = useRef<string>(JSON.stringify(contenido));
  const [preguntando, setPreguntando] = useState(false);
  const sinGuardar = JSON.stringify(contenido) !== inicial.current;
  const cerrar = () => (sinGuardar ? setPreguntando(true) : onClose());

  // Esc hace lo mismo que Cancelar o la X (si ya está la pregunta, Esc es «Seguir editando»).
  const ref = useRef({ cerrar, preguntando });
  ref.current = { cerrar, preguntando };
  useEffect(() => {
    const yo = Symbol('descartar');
    pila.push(yo);
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || pila[pila.length - 1] !== yo) return;
      if (ref.current.preguntando) setPreguntando(false);
      else ref.current.cerrar();
    };
    document.addEventListener('keydown', alTeclear);
    return () => {
      document.removeEventListener('keydown', alTeclear);
      const i = pila.indexOf(yo);
      if (i >= 0) pila.splice(i, 1);
    };
  }, []);
  const dialogo = preguntando ? (
    <ConfirmDialog
      title="¿Descartar lo escrito?"
      message="Si cierras ahora, se pierde lo que escribiste y no se guarda nada."
      confirmLabel="Descartar"
      cancelLabel="Seguir editando"
      danger
      onConfirm={() => { setPreguntando(false); onClose(); }}
      onCancel={() => setPreguntando(false)}
    />
  ) : null;
  return { cerrar, dialogo };
}
