import SelectorPropio from './SelectorPropio';
import './filtroTipoEntidad.css';

/** El mismo selector «Tipo» en todas las pantallas que mezclan clientes públicos y privados (ver useTipoEntidad). */
export default function FiltroTipoEntidad({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className={`filtro-tipo${value ? ' filtro-tipo--activo' : ''}`} title="Separar lo de entidades públicas de lo de clientes privados">
      <span className="filtro-tipo-et">Tipo</span>
      <div className="filtro-tipo-caja">
        <SelectorPropio value={value} onChange={onChange} vacio="Públicos y privados" placeholder="Públicos y privados" options={[{ value: 'PUBLICA', label: 'Solo públicos' }, { value: 'PRIVADA', label: 'Solo privados' }]} />
      </div>
    </div>
  );
}
