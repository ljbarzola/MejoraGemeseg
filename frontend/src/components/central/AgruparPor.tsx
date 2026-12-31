import type { CriterioGrupo } from '../../utils/central';

/** «Agrupar por» de la bandeja: nada, evento, prioridad o cuenta (los mismos criterios de SoftGuard). */
export default function AgruparPor({ value, onChange }: { value: CriterioGrupo; onChange: (v: CriterioGrupo) => void }) {
  return (
    <label className="central-agrupar">
      Agrupar por
      <select value={value} onChange={(e) => onChange(e.target.value as CriterioGrupo)}>
        <option value="">Nada</option>
        <option value="evento">Evento</option>
        <option value="prioridad">Prioridad</option>
        <option value="cuenta">Cuenta</option>
      </select>
    </label>
  );
}
