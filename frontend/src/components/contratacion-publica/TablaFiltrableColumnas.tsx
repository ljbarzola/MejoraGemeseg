import { type ComponentProps } from 'react';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import TablaFiltrable from './TablaFiltrable';

/**
 * TablaFiltrable con el botón «Columnas» (2026-12-22): cada persona elige qué columnas ve y en qué orden, y se le recuerda en su cuenta.
 * La primera columna (o la que diga `fija`) va siempre; las demás son elegibles. `claveColumnas` identifica la tabla en las preferencias.
 */
export default function TablaFiltrableColumnas<T>({ claveColumnas, fija, siempre, ocultas, ...props }: ComponentProps<typeof TablaFiltrable<T>> & { claveColumnas: string; fija?: string; /** Columna que va siempre, al final, sin pasar por «Columnas». */ siempre?: string; /** Columnas que empiezan ocultas (se encienden en «Columnas»). */ ocultas?: string[] }) {
  const fijaKey = fija ?? props.columnas[0]?.key;
  const elegibles = props.columnas.filter((c) => c.key !== fijaKey && c.key !== siempre);
  const prefs = useColumnPreferences(claveColumnas, elegibles.filter((c) => !ocultas?.includes(c.key)).map((c) => c.key));
  const visibles = [...(fijaKey ? [fijaKey] : []), ...prefs.visible.filter((k) => elegibles.some((c) => c.key === k)), ...(siempre ? [siempre] : [])];
  const selector = elegibles.length > 1 ? (
    <ColumnPickerMenu
      columns={elegibles.map((c) => ({ key: c.key, label: c.etiqueta }))}
      visible={prefs.visible.filter((k) => elegibles.some((c) => c.key === k))}
      pinned={prefs.pinned}
      maxPinned={prefs.maxPinned}
      fixedLabel={props.columnas.find((c) => c.key === fijaKey)?.etiqueta ?? 'Nombre'}
      onApply={async (keys, fijas) => { await prefs.set(keys, fijas); }}
    />
  ) : null;
  // «Columnas» va dentro de la barra de la tabla, junto a «Limpiar filtros» (una sola línea).
  return <TablaFiltrable<T> {...(props as ComponentProps<typeof TablaFiltrable<T>>)} visibles={visibles} acciones={selector} fijas={prefs.fijas} />;
}
