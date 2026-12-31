import { COLOR_ESTADO, COLOR_PRIORIDAD, ETIQUETA_ESTADO, ETIQUETA_PRIORIDAD } from '../../utils/central';
import type { EstadoEvento } from '../../types/central';

export function Prioridad({ valor }: { valor: number }) {
  const c = COLOR_PRIORIDAD[valor];
  return <span className="status-badge" style={{ background: c?.fondo, color: c?.color }}>{ETIQUETA_PRIORIDAD[valor]}</span>;
}

export function Estado({ valor }: { valor: EstadoEvento }) {
  const c = COLOR_ESTADO[valor];
  return <span className="status-badge" style={{ background: c.fondo, color: c.color }}>{ETIQUETA_ESTADO[valor]}</span>;
}

/** Marcas que cambian cómo se atiende el evento. */
export function Marcas({ enPrueba, baja, demorado }: { enPrueba?: boolean; baja?: boolean; demorado?: boolean }) {
  return (
    <>
      {enPrueba && <span className="central-marca central-marca--prueba">En prueba</span>}
      {baja && <span className="central-marca central-marca--baja">De baja</span>}
      {demorado && <span className="central-marca central-marca--demorado">Demorado</span>}
    </>
  );
}
