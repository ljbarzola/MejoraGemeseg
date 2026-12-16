import './inventario-resumen.css';

/** Dónde está cada parte del total: en el rastrillo, entregado o fuera de servicio. Un color fijo por sitio en todo Inventario. */
export type SitioReparto = 'rastrillo' | 'entregado' | 'fuera';
export interface ParteReparto {
  n: number;
  texto: string;
  sitio: SitioReparto;
}

/** Barra partida en colores: cada tramo mide lo que pesa su parte en el total. */
export function BarraReparto({ partes, total }: { partes: ParteReparto[]; total: number }) {
  const resumen = partes.map((p) => `${p.n} ${p.texto}`).join(', ');
  return (
    <span className="inv-reparto-barra" role="img" aria-label={`${total} en total: ${resumen}`}>
      {total > 0 && partes.filter((p) => p.n > 0).map((p) => <i key={p.sitio} className={`inv-sitio--${p.sitio}`} style={{ flexGrow: p.n }} />)}
    </span>
  );
}

/** Punto de color de un sitio, para la leyenda escrita dentro de una frase. */
export function PuntoSitio({ sitio }: { sitio: SitioReparto }) {
  return <i className={`inv-punto inv-sitio--${sitio}`} aria-hidden="true" />;
}

/**
 * Existencia de una fila: barra y texto corto «12 · 8 en el rastrillo · 4 entregados». Las partes en cero no se escriben.
 * `conPuntos`: cada parte lleva su punto de color (cuando no hay una leyenda cerca que explique los colores).
 */
export default function Reparto({ total, partes, conPuntos, unidad }: { total: number; partes: ParteReparto[]; conPuntos?: boolean; unidad?: string }) {
  const visibles = partes.filter((p) => p.n > 0);
  return (
    <span className="inv-reparto">
      <BarraReparto partes={partes} total={total} />
      <span className="inv-reparto-txt">
        <b>{total}</b>
        {unidad && <> {unidad}</>}
        {visibles.map((p) => (
          <span key={p.sitio} className="inv-reparto-parte">
            {conPuntos ? <PuntoSitio sitio={p.sitio} /> : <span className="inv-reparto-sep" aria-hidden="true">·</span>}
            {p.n} {p.texto}
          </span>
        ))}
      </span>
    </span>
  );
}
