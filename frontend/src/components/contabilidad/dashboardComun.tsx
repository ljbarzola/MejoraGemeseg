import FilterField from '../common/FilterField';
import SelectPropio from './SelectPropio';
import type { SalesClientFieldOption } from '../../services/ventas.service';

/** Características del cliente del Directorio por las que se filtran los dashboards (las mismas de Ventas). */
export interface Segmento { sector: string; tipoNegocio: string }
export const SEGMENTO_VACIO: Segmento = { sector: '', tipoNegocio: '' };

/** Opciones de los campos «Público / Privado» y «Tipo de negocio» configurados en Ventas. */
export interface OpcionesSegmento { sector: SalesClientFieldOption[]; tipoNegocio: SalesClientFieldOption[] }

export const COLOR_SECTOR: Record<string, string> = { PUBLICO: '#2b6cb0', PRIVADO: '#2f855a', MIXTO: '#6b46c1', SIN_DEFINIR: '#cbd5e1' };
export const COLORES_SERIE = ['#2b6cb0', '#2f855a', '#d97706', '#6b46c1', '#c53030', '#0e7490', '#be185d', '#64748b'];

/** «Banca y finanzas» para BANCA_FINANZAS; lo que no está configurado se muestra tal cual y «Sin definir» si no se eligió. */
export function etiquetaOpcion(opciones: SalesClientFieldOption[], clave: string): string {
  if (clave === 'SIN_DEFINIR') return 'Sin definir';
  return opciones.find((o) => o.key === clave)?.label ?? clave;
}

/** Una lista desplegable de la barra de filtros, con su nombre encima (mismo formato que el Dashboard comercial). */
export function SelectFiltro({
  etiqueta, valor, onChange, opciones, todos = 'Todos', ayuda,
}: {
  etiqueta: string;
  valor: string;
  onChange: (v: string) => void;
  opciones: { valor: string; etiqueta: string }[];
  todos?: string;
  ayuda?: string;
}) {
  return (
    <FilterField label={etiqueta}>
      <SelectPropio className="filter-select" value={valor} onChange={(e) => onChange(e.target.value)} title={ayuda}>
        <option value="">{todos}</option>
        {opciones.map((o) => <option key={o.valor} value={o.valor}>{o.etiqueta}</option>)}
      </SelectPropio>
    </FilterField>
  );
}
