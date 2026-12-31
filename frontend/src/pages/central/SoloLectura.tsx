import { usePermisosCentral } from '../../hooks/usePermisosCentral';

/** Aviso fijo para quien solo puede ver (UX §21). `configurar`: pantallas que solo cambian supervisores y administradores. */
export default function AvisoSoloLectura({ configurar = false }: { configurar?: boolean }) {
  const { cargando, atiende, puedeConfigurar } = usePermisosCentral();
  if (cargando || (configurar ? puedeConfigurar : atiende)) return null;
  return (
    <p className="central-solo-lectura" role="status">
      {atiende
        ? 'Aquí puedes ver todo. Los cambios los hacen los supervisores de la Central y los administradores.'
        : 'Estás viendo la Central en modo solo lectura: para atender o cambiar algo pide a un administrador el permiso «Escribir».'}
    </p>
  );
}
