import { useRef, useState, type ReactNode } from 'react';
import ConfirmDialog from '../components/common/ConfirmDialog';

/**
 * «¿Descartar lo escrito?» al cerrar un formulario con datos sin guardar (revisión de CP/Operaciones, 2026-12-22). Antes, Cancelar,
 * la X y el clic fuera de la ventana borraban todo sin preguntar. Se pasa el contenido actual del formulario (cualquier valor que se pueda
 * convertir a texto): si es distinto al del primer momento, al cerrar se pregunta; si no, se cierra directo.
 *
 *   const { cerrar, dialogo } = useDescartarCambios({ numero, objeto }, onClose);
 *   ... onClick={cerrar} ... {dialogo}
 */
export function useDescartarCambios(contenido: unknown, onClose: () => void): { cerrar: () => void; dialogo: ReactNode } {
  const inicial = useRef<string>(JSON.stringify(contenido));
  const [preguntando, setPreguntando] = useState(false);
  const sinGuardar = JSON.stringify(contenido) !== inicial.current;
  const cerrar = () => (sinGuardar ? setPreguntando(true) : onClose());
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
