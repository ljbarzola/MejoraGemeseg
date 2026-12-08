import { Navigate, useSearchParams } from 'react-router-dom';
import PuntualidadGuardiasTab from './PuntualidadGuardiasTab';

/**
 * Puntualidad, pestaña de Operaciones › Resumen (`?vista=puntualidad`): el resumen por guardia en un rango de fechas
 * (a tiempo, tarde, no llegó). Lo de «hoy por puesto» es la pestaña «Hoy», y la tolerancia y el control de llegada por
 * puesto se movieron a Configuración › App del guardia › Llegada (2026-12-08).
 * Enlaces viejos: `?pestana=ajustes` lleva a la nueva ubicación y `?pestana=hoy` (o cualquier otro) abre «Por guardia».
 */
export default function PuntualidadVista() {
  const [params] = useSearchParams();
  if (params.get('pestana') === 'ajustes') {
    return <Navigate to="/operaciones/configuracion?pestana=guardia&sub=llegada" replace />;
  }
  return <PuntualidadGuardiasTab />;
}
