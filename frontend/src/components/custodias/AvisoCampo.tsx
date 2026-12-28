import type { ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import '../../styles/custodiaForm.css';

/**
 * Aviso ámbar bajo un campo cuando el dato parece mal escrito (placa, contenedor, cédula, teléfono…).
 * Solo avisa: nunca impide guardar. Sin aviso no pinta nada.
 */
export default function AvisoCampo({ aviso }: { aviso: ReactNode }) {
  if (!aviso) return null;
  return (
    <span className="campo-aviso" role="status">
      <AlertTriangle size={13} aria-hidden="true" />
      <span>{aviso}</span>
    </span>
  );
}
