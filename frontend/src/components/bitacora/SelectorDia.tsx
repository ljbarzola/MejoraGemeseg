import { ChevronLeft, ChevronRight } from 'lucide-react';
import DateInput from '../common/DateInput';
import FilterField from '../common/FilterField';
import { hoyEcuador, sumarDias } from '../../utils/bitacoraFechas';
import '../../styles/bitacora.css';

/**
 * Día a consultar: flechas para ir al anterior o siguiente, calendario y «Hoy». Por defecto no permite días
 * futuros (la Bitácora solo mira lo ya pasado); con `permitirFuturos` sí (Operaciones mira también horarios por venir).
 */
export default function SelectorDia({
  fecha,
  onChange,
  permitirFuturos = false,
  compacto = false,
}: {
  fecha: string;
  onChange: (fecha: string) => void;
  permitirFuturos?: boolean;
  /** Sin el rótulo «Día» encima: ‹ fecha › Hoy en una sola línea (pantallas del celular). */
  compacto?: boolean;
}) {
  const hoy = hoyEcuador();
  return (
    <div className="bit-selector-dia">
      <button
        type="button"
        className="btn-secondary icon-btn"
        title="Día anterior"
        aria-label="Día anterior"
        onClick={() => onChange(sumarDias(fecha, -1))}
      >
        <ChevronLeft size={16} />
      </button>
      {/* Misma clase que los demás filtros de fecha de la app (`filtro-fecha-dia`): sin ella el campo salía
          como un input pelado, sin bordes redondeados ni la altura de los botones de al lado. */}
      {(() => {
        const campo = (
          <div className="bit-fecha-dia">
            <DateInput className="filtro-fecha-dia" value={fecha} max={permitirFuturos ? undefined : hoy} onChange={(v) => v && onChange(v)} />
          </div>
        );
        return compacto ? campo : <FilterField label="Día">{campo}</FilterField>;
      })()}
      <button
        type="button"
        className="btn-secondary icon-btn"
        title="Día siguiente"
        aria-label="Día siguiente"
        disabled={!permitirFuturos && fecha >= hoy}
        onClick={() => onChange(sumarDias(fecha, 1))}
      >
        <ChevronRight size={16} />
      </button>
      <button type="button" className="btn-secondary bit-btn-hoy" disabled={fecha === hoy} onClick={() => onChange(hoy)}>
        Hoy
      </button>
    </div>
  );
}
