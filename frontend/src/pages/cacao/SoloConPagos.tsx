import type { ReactNode } from 'react';
import { usePerm } from '../../contexts/PermissionsContext';
import { PantallaSinAcceso } from '../../components/common/PantallaSinAcceso';

/**
 * Pantallas de Cacao que muestran datos de clientes, ventas o ajustes de dinero (Clientes, Embarques, Configuración):
 * solo con el permiso «Cacao · Pagos y cobros». Quien opera la báscula las abre por dirección y ve el aviso de
 * «No tienes acceso»; el servidor también las cierra (403), esto solo evita una pantalla rota.
 */
export default function SoloConPagos({ children }: { children: ReactNode }) {
  const { canView, loading } = usePerm();
  if (loading) return null;
  if (!canView('CACAO_PAGOS')) return <PantallaSinAcceso />;
  return <>{children}</>;
}
