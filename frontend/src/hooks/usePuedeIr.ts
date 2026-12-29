import { useCallback } from 'react';
import { usePerm } from '../contexts/PermissionsContext';
import { getUser } from '../services/auth.service';
import { seccionDeRuta } from '../utils/seccionDeRuta';

/**
 * ¿Esta persona puede abrir esa ruta de la app? Regla: ningún enlace, botón ni atajo lleva a un módulo sin permiso.
 * Se pregunta antes de pintar cualquier cosa que lleve a otro módulo; las rutas pueden venir del servidor (avisos).
 */
export function usePuedeIr() {
  const { canView, loading } = usePerm();
  return useCallback((ruta: string | null | undefined): boolean => {
    if (!ruta || loading) return false;
    const seccion = seccionDeRuta(ruta);
    if (!seccion) return true;
    if (seccion === 'OFICINA') {
      const rol = getUser()?.role;
      return canView('SISTEMAS') || rol === 'ADMIN' || rol === 'MANAGER';
    }
    return canView(seccion);
  }, [canView, loading]);
}
