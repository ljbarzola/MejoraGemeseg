import { type ComponentProps } from 'react';
import ColumnPickerMenu from '../common/ColumnPickerMenu';
import { useColumnPreferences } from '../../hooks/useColumnPreferences';
import TablaFiltrable from './TablaFiltrable';

/**
 * TablaFiltrable con el botón «Columnas» (2026-12-22): cada persona elige qué columnas ve y en qué orden, y se le recuerda en su cuenta.
 * La primera columna (o la que diga `fija`) va siempre; las demás son elegibles. `claveColumnas` identifica la tabla en las preferencias.
 */
export default function TablaFiltrableColumnas<T>({ claveColumnas, fija, ...props }: ComponentProps<typeof TablaFiltrable<T>> & { claveColumnas: string; fija?: string }) {
  const fijaKey = fija ?? props.columnas[0]?.key;
  const elegibles = props.columnas.filter((c) => c.key !== fijaKey);
  const prefs = useColumnPreferences(claveColumnas, elegibles.map((c) => c.key));
  const visibles = [...(fijaKey ? [fijaKey] : []), ...prefs.visible.filter((k) => elegibles.some((c) => c.key === k))];
  return (
    <>
      {elegibles.length > 1 && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}>
          <ColumnPickerMenu
            columns={elegibles.map((c) => ({ key: c.key, label: c.etiqueta }))}
            visible={prefs.visible.filter((k) => elegibles.some((c) => c.key === k))}
            pinned={prefs.pinned}
            maxPinned={prefs.maxPinned}
            fixedLabel={props.columnas.find((c) => c.key === fijaKey)?.etiqueta ?? 'Nombre'}
            onApply={async (keys, fijas) => { await prefs.set(keys, fijas); }}
          />
        </div>
      )}
      <TablaFiltrable<T> {...(props as ComponentProps<typeof TablaFiltrable<T>>)} visibles={visibles} />
    </>
  );
}
