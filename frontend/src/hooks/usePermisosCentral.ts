import { useEffect } from 'react';
import { usePerm } from '../contexts/PermissionsContext';
import { registrarLecturaCentral, usePermisosBandeja } from '../services/central.store';

/**
 * Quién puede qué en la Central: con «Escribir» se atienden alarmas; las cuentas y la configuración, además, solo las
 * cambian los supervisores elegidos y los administradores. El servidor aplica la misma regla.
 *
 * Usa la lectura compartida, pero solo repinta si cambian los permisos (la bandeja cambia cada pocos segundos).
 */
export function usePermisosCentral() {
  const { canWrite, loading } = usePerm();
  const clave = usePermisosBandeja();
  useEffect(() => registrarLecturaCentral(30_000), []);

  const atiende = canWrite('CENTRAL');
  return {
    cargando: loading || !clave,
    atiende,
    puedeConfigurar: atiende && clave.includes('configura'),
    esAdmin: atiende && clave.includes('admin'),
  };
}
