import { useMemo } from 'react';
import ColumnFilter, { FilaSinResultados } from '../../common/ColumnFilter';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useSortableTable } from '../../../hooks/useSortableTable';
import type { EventoMovimiento, PerfilRrhh } from '../../../services/padron.service';
import { SinDatos, Tarjeta } from '../../ventas/dashboard/DashboardBits';
import { SIN_DATO, filasDeMovimientos, type ListaAbierta } from './perfil';
import { dia, plural } from './util';

interface Fila {
  entidad: string;
  salidas: EventoMovimiento[];
  cuentan: EventoMovimiento[];
  hoy: number;
}

/**
 * «¿De qué entidad se nos va más gente?»: las salidas del año por la entidad donde estaba la persona AL SALIR, junto a cuántas
 * trabajan allí hoy. La entidad se guarda desde `entidadDesde`; lo anterior puede estar incompleto y se avisa.
 */
export default function RotacionEntidades({ perfil, onAbrir }: { perfil: PerfilRrhh; onAbrir: (l: ListaAbierta) => void }) {
  const m = perfil.movimientos;
  const salidas = useMemo(() => m.eventos.filter((e) => e.tipo === 'salida'), [m.eventos]);
  const sinEntidad = salidas.filter((e) => !e.entidades?.length);

  const filas = useMemo<Fila[]>(() => {
    const mapa = new Map<string, EventoMovimiento[]>();
    // Quien estaba en varias entidades cuenta en cada una, igual que en «Comparar entidades».
    for (const e of salidas) for (const ent of e.entidades ?? []) mapa.set(ent, [...(mapa.get(ent) ?? []), e]);
    return [...mapa].map(([entidad, lista]) => ({
      entidad,
      salidas: lista,
      cuentan: lista.filter((e) => e.cuentaRotacion),
      hoy: perfil.personas.filter((p) => p.activo && (p.g.entidad ?? []).includes(entidad)).length,
    }));
  }, [salidas, perfil.personas]);

  const cf = useColumnFilters<Fila>(filas, [
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'texto', getValue: (f) => f.entidad },
    { key: 'salidas', etiqueta: 'Salidas', tipo: 'numero', getValue: (f) => f.salidas.length, formato: (n) => String(n) },
    { key: 'cuentan', etiqueta: 'Cuentan para rotación', tipo: 'numero', getValue: (f) => f.cuentan.length, formato: (n) => String(n) },
    { key: 'hoy', etiqueta: 'Trabajan hoy', tipo: 'numero', getValue: (f) => f.hoy, formato: (n) => String(n) },
  ]);
  const { filas: ordenadas, thProps, ordenDe } = useSortableTable(
    cf.filas,
    { entidad: (f) => f.entidad, salidas: (f) => f.salidas.length, cuentan: (f) => f.cuentan.length, hoy: (f) => f.hoy },
    'salidas',
    'desc',
  );
  const columnas: { key: string; label: string; ancho?: number }[] = [
    { key: 'entidad', label: 'Entidad' },
    { key: 'salidas', label: 'Salidas', ancho: 160 },
    { key: 'cuentan', label: 'Cuentan para rotación', ancho: 270 },
    { key: 'hoy', label: 'Trabajan hoy', ancho: 180 },
  ];
  const tablaRef = useResizableColumns('rrhh-dashboard-rotacion-entidad', columnas.map((c) => c.key));

  const abrir = (titulo: string, eventos: EventoMovimiento[]) =>
    onAbrir({ titulo, descripcion: `Año ${m.anio}.`, modo: 'salida', filas: filasDeMovimientos(perfil, eventos) });
  const celda = (eventos: EventoMovimiento[], titulo: string) => (eventos.length === 0
    ? <span style={{ color: '#a0aec0' }}>0</span>
    : <button type="button" className="rd-celda-btn" title={`Ver ${plural(eventos.length, 'salida', 'salidas')}`} onClick={() => abrir(titulo, eventos)}>{eventos.length}</button>);

  return (
    <Tarjeta titulo={`Rotación por entidad en ${m.anio}`} hint="Según la entidad donde estaba la persona al salir. Pulsa un número para ver quiénes."
      accion={cf.hayFiltros ? <ClearFiltersButton onClear={cf.limpiar} disabled={false} /> : undefined}>
      {sinEntidad.length > 0 && (
        <div className="rd-aviso-dato" role="note">
          <span>
            {sinEntidad.length === salidas.length ? 'Ninguna' : `${sinEntidad.length} de ${salidas.length}`} {sinEntidad.length === salidas.length ? 'salida de este año tiene entidad' : 'salidas de este año no tienen entidad'}.
            {m.entidadDesde ? ` La entidad se guarda al registrar cada salida desde el ${dia(m.entidadDesde)}; antes de esa fecha no hay dato completo.` : ''}
          </span>
          <button type="button" className="enlace-tabla" style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer' }} onClick={() => abrir(`Salidas de ${m.anio} sin entidad`, sinEntidad)}>Ver quiénes</button>
        </div>
      )}
      {filas.length === 0 ? <SinDatos texto={salidas.length === 0 ? 'Sin salidas este año.' : `${SIN_DATO}: ninguna salida del año está ligada a una entidad.`} /> : (
        <div className="tasks-table-wrapper rd-rot-entidades" data-tablas-vivas="off">
          <table className="tasks-table resizable-table" ref={tablaRef} style={{ minWidth: 820 }}>
            <thead>
              <tr>
                {columnas.map((c) => (
                  <th key={c.key} {...thProps(c.key)} style={c.ancho ? { width: c.ancho } : undefined}>
                    {c.label} <ColumnFilter cf={cf} col={c.key} orden={ordenDe(c.key)} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ordenadas.length === 0 && <FilaSinResultados columnas={columnas.length} mensaje="No hay entidades con estos filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />}
              {ordenadas.map((f) => (
                <tr key={f.entidad}>
                  <td><span className="truncate" title={f.entidad} style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{f.entidad}</span></td>
                  <td>{celda(f.salidas, `Salidas de ${f.entidad}`)}</td>
                  <td>{celda(f.cuentan, `Salidas que cuentan: ${f.entidad}`)}</td>
                  <td>{f.hoy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Tarjeta>
  );
}
