import { ChevronLeft, ChevronRight } from 'lucide-react';
import FilterField from '../../common/FilterField';
import './selector-mes.css';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** «2026-12» → «diciembre 2026». */
export const nombreMes = (m: string) => `${MESES[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;

/** El mes de hoy, como «aaaa-mm». */
export const mesDeHoy = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** Suma (o resta) meses a un «aaaa-mm». */
function sumarMeses(m: string, delta: number): string {
  const total = Number(m.slice(0, 4)) * 12 + (Number(m.slice(5, 7)) - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/**
 * Mes a consultar: flechas para ir al anterior o siguiente, con el nombre en español en medio y «Este mes».
 * No usa el selector de mes del navegador (sale en inglés y cambia según el equipo). No deja pasar del mes actual.
 */
export default function SelectorMes({ mes, onChange }: { mes: string; onChange: (mes: string) => void }) {
  const hoy = mesDeHoy();
  return (
    <div className="cus-selector-mes">
      <FilterField label="Mes">
        <div className="cus-selector-mes-caja">
          <button
            type="button"
            className="btn-secondary icon-btn"
            title="Mes anterior"
            aria-label="Mes anterior"
            onClick={() => onChange(sumarMeses(mes, -1))}
          >
            <ChevronLeft size={16} />
          </button>
          <span className="cus-selector-mes-nombre" aria-live="polite">{nombreMes(mes)}</span>
          <button
            type="button"
            className="btn-secondary icon-btn"
            title="Mes siguiente"
            aria-label="Mes siguiente"
            disabled={mes >= hoy}
            onClick={() => onChange(sumarMeses(mes, 1))}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </FilterField>
      <button type="button" className="btn-secondary cus-selector-mes-hoy" disabled={mes === hoy} onClick={() => onChange(hoy)}>
        Este mes
      </button>
    </div>
  );
}
