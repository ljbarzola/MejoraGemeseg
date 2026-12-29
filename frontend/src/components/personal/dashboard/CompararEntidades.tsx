import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import ColumnFilter, { FilaSinResultados } from '../../common/ColumnFilter';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useSortableTable } from '../../../hooks/useSortableTable';
import type { PerfilPersona } from '../../../services/padron.service';
import { SIN_DATO } from './perfil';
import { num1 } from './util';

interface FilaEntidad {
  entidad: string;
  personas: PerfilPersona[];
  total: number;
  mujeres: number;
  edad: number | null;
  conEdad: number;
  /** Años. */
  antiguedad: number | null;
  conAntiguedad: number;
}

const promedio = (valores: number[]) => (valores.length ? valores.reduce((s, v) => s + v, 0) / valores.length : null);

/**
 * «¿Cuál es la edad o la antigüedad promedio de cada entidad?»: todas las entidades lado a lado, sin tener que elegirlas
 * una por una en el filtro de arriba. Sale de las mismas personas que las tarjetas; la cifra de personas abre su lista.
 */
export default function CompararEntidades({ personas, onAbrir }: { personas: PerfilPersona[]; onAbrir: (titulo: string, filas: PerfilPersona[]) => void }) {
  const [abierta, setAbierta] = useState(false);
  const filas = useMemo<FilaEntidad[]>(() => {
    const porEntidad = new Map<string, PerfilPersona[]>();
    for (const p of personas) {
      // Quien trabaja en varias entidades cuenta en cada una, igual que en la tarjeta «Entidades».
      for (const e of p.g.entidad ?? []) {
        if (e !== SIN_DATO) porEntidad.set(e, [...(porEntidad.get(e) ?? []), p]);
      }
    }
    return [...porEntidad].map(([entidad, lista]) => {
      const edades = lista.flatMap((p) => (p.edad === null ? [] : [p.edad]));
      const meses = lista.flatMap((p) => (p.antiguedadMeses === null ? [] : [p.antiguedadMeses]));
      const antig = promedio(meses);
      return {
        entidad, personas: lista, total: lista.length, mujeres: lista.filter((p) => p.sexo === 'Femenino').length,
        edad: promedio(edades), conEdad: edades.length, antiguedad: antig === null ? null : antig / 12, conAntiguedad: meses.length,
      };
    });
  }, [personas]);

  const cf = useColumnFilters<FilaEntidad>(filas, [
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'texto', getValue: (f) => f.entidad },
    { key: 'total', etiqueta: 'Personas', tipo: 'numero', getValue: (f) => f.total, formato: (n) => String(n) },
    { key: 'mujeres', etiqueta: 'Mujeres', tipo: 'numero', getValue: (f) => f.mujeres, formato: (n) => String(n) },
    { key: 'edad', etiqueta: 'Edad promedio', tipo: 'numero', getValue: (f) => f.edad, formato: (n) => `${num1(n)} años` },
    { key: 'antiguedad', etiqueta: 'Antigüedad promedio', tipo: 'numero', getValue: (f) => f.antiguedad, formato: (n) => `${num1(n)} años` },
  ]);
  const { filas: ordenadas, thProps, ordenDe } = useSortableTable(
    cf.filas,
    { entidad: (f) => f.entidad, total: (f) => f.total, mujeres: (f) => f.mujeres, edad: (f) => f.edad, antiguedad: (f) => f.antiguedad },
    'total',
    'desc',
  );
  const columnas: { key: string; label: string; ancho?: number }[] = [
    { key: 'entidad', label: 'Entidad' },
    { key: 'total', label: 'Personas', ancho: 155 },
    { key: 'mujeres', label: 'Mujeres', ancho: 130 },
    { key: 'edad', label: 'Edad promedio', ancho: 200 },
    { key: 'antiguedad', label: 'Antigüedad promedio', ancho: 230 },
  ];
  const tablaRef = useResizableColumns('rrhh-dashboard-comparar-entidades', columnas.map((c) => c.key));
  const conDato = (valor: number | null, n: number, total: number) => (valor === null
    ? <span style={{ color: '#a0aec0' }}>Sin dato</span>
    : <>{num1(valor)} años{n < total && <span style={{ color: '#718096', fontSize: '0.75rem' }}> ({n} de {total})</span>}</>);

  return (
    <section className="dash-card">
      <button type="button" className="rd-plegable-cab" aria-expanded={abierta} onClick={() => setAbierta((v) => !v)}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h3>Comparar entidades<span className="rd-cuenta">{filas.length}</span></h3>
          <p className="dash-card-hint">Personas, mujeres, edad y antigüedad promedio de cada entidad, lado a lado.</p>
        </div>
        <ChevronDown size={20} aria-hidden />
      </button>
      {abierta && (
        <div style={{ marginTop: 14 }}>
          {cf.hayFiltros && <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}><ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} /></div>}
          <div className="tasks-table-wrapper" data-tablas-vivas="off">
            <table className="tasks-table resizable-table" ref={tablaRef} style={{ minWidth: 940 }}>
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
                    <td><button type="button" className="rd-celda-btn" title={`Ver las personas de ${f.entidad}`} onClick={() => onAbrir(`Personas de ${f.entidad}`, f.personas)}>{f.total}</button></td>
                    <td>{f.mujeres}</td>
                    <td>{conDato(f.edad, f.conEdad, f.total)}</td>
                    <td>{conDato(f.antiguedad, f.conAntiguedad, f.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
