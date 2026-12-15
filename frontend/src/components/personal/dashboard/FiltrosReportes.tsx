import ClearFiltersButton from '../../common/ClearFiltersButton';
import FilterField from '../../common/FilterField';
import type { EstadoPerfil, PerfilRrhh } from '../../../services/padron.service';

export interface FiltrosPerfil { estado: EstadoPerfil; entidad: string; provincia: string; anio: number | null }

/**
 * Barra de filtros de los reportes de RRHH (perfil y altas y salidas): estado de la persona, entidad y provincia de trabajo.
 * En «Altas y salidas» no va el estado (ahí cuentan todos los periodos) y se suma el año. Las opciones salen de TODO el
 * personal, así que no se vacían al filtrar. Mismo formato que la barra de filtros del Dashboard comercial.
 */
export default function FiltrosReportes({
  perfil, valor, onChange, conEstado, conAnio, nota,
}: {
  perfil: PerfilRrhh | null;
  valor: FiltrosPerfil;
  onChange: (cambio: Partial<FiltrosPerfil>) => void;
  conEstado: boolean;
  conAnio: boolean;
  nota?: string;
}) {
  const entidades = perfil?.opciones.entidades ?? [];
  const provincias = perfil?.opciones.provincias ?? [];
  // Si el filtro guardado en la URL ya no existe en la lista, se muestra igual para poder quitarlo.
  const conActual = (lista: string[], actual: string) => (actual && !lista.includes(actual) ? [actual, ...lista] : lista);
  const hayFiltros = valor.entidad !== '' || valor.provincia !== '' || (conEstado && valor.estado !== 'activos');
  return (
    <div className="dash-barra">
      {conEstado && (
        <FilterField label="Personal">
          <select className="filter-select" value={valor.estado} onChange={(e) => onChange({ estado: e.target.value as EstadoPerfil })}>
            <option value="activos">Activos (en servicio)</option>
            <option value="inactivos">Inactivos (ya salieron)</option>
            <option value="todos">Todos</option>
          </select>
        </FilterField>
      )}
      <FilterField label="Entidad">
        <select className="filter-select" value={valor.entidad} onChange={(e) => onChange({ entidad: e.target.value })}>
          <option value="">Todas</option>
          {conActual(entidades, valor.entidad).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </FilterField>
      <FilterField label="Provincia de trabajo">
        <select className="filter-select" value={valor.provincia} onChange={(e) => onChange({ provincia: e.target.value })}>
          <option value="">Todas</option>
          {conActual(provincias, valor.provincia).map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </FilterField>
      {conAnio && perfil && (
        <FilterField label="Año">
          <select className="filter-select" value={valor.anio ?? perfil.movimientos.anio} onChange={(e) => onChange({ anio: Number(e.target.value) })}>
            {perfil.movimientos.anios.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </FilterField>
      )}
      <ClearFiltersButton onClear={() => onChange({ estado: 'activos', entidad: '', provincia: '' })} disabled={!hayFiltros} />
      {nota && <p className="dash-barra-nota">{nota}</p>}
    </div>
  );
}
