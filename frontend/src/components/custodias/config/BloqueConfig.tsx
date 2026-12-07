import type { ComponentType, ReactNode } from 'react';
import '../../../styles/custodiaConfig.css';

/**
 * Un bloque de la Configuración de Custodias: tarjeta con borde y fondo, título (con icono), una frase que dice para
 * qué sirve y, a la derecha, su botón principal. El `id` es el ancla de la pestaña: `cfg-<id>` (ver `ANCLAS`).
 */
export default function BloqueConfig({
  id, titulo, icono: Icono, descripcion, acciones, children,
}: {
  id: string;
  titulo: string;
  icono?: ComponentType<{ size?: number }>;
  descripcion?: ReactNode;
  acciones?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="cfgb" id={`cfg-${id}`} aria-labelledby={`cfg-${id}-titulo`}>
      <header className="cfgb-cab">
        <div style={{ minWidth: 0 }}>
          <h3 className="cfgb-titulo" id={`cfg-${id}-titulo`}>{Icono && <Icono size={18} />}{titulo}</h3>
          {descripcion && <p className="cfgb-desc">{descripcion}</p>}
        </div>
        {acciones && <div className="cfgb-acciones">{acciones}</div>}
      </header>
      {children}
    </section>
  );
}
