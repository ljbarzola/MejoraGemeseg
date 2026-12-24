import { useMemo, useState } from 'react';
import type { EstadoPerfil, PerfilPersona } from '../../../services/padron.service';
import FilterField from '../../common/FilterField';
import { RANGOS_ANTIGUEDAD, RANGOS_EDAD } from '../padron/fechas';
import { Tarjeta } from '../../ventas/dashboard/DashboardBits';
import { EJES_CRUCE, SIN_DATO, estadoCoincide, type ListaAbierta } from './perfil';

const ORDEN_EJE: Record<string, readonly string[]> = {
  sexo: ['Masculino', 'Femenino'],
  edad: RANGOS_EDAD,
  antiguedad: RANGOS_ANTIGUEDAD,
  tipo: ['Público', 'Privado'],
  entrenamiento: ['Vigente', 'Por vencer', 'Vencido', 'No aplica (ya salió)'],
};
const MAX_COLUMNAS = 7;

/** Valores de un eje en su orden natural (rangos, sexo…) o de más a menos; «Sin dato» siempre al final. */
function valoresDelEje(personas: PerfilPersona[], clave: string): string[] {
  const cuenta = new Map<string, number>();
  for (const p of personas) { const v = p.g[clave]?.[0] ?? SIN_DATO; cuenta.set(v, (cuenta.get(v) ?? 0) + 1); }
  const orden = ORDEN_EJE[clave];
  return [...cuenta.keys()].sort((a, b) => {
    if (a === SIN_DATO || b === SIN_DATO) return a === SIN_DATO ? 1 : -1;
    if (orden) return (orden.indexOf(a) < 0 ? 99 : orden.indexOf(a)) - (orden.indexOf(b) < 0 ? 99 : orden.indexOf(b));
    return (cuenta.get(b) ?? 0) - (cuenta.get(a) ?? 0) || a.localeCompare(b, 'es');
  });
}

/**
 * «Cruzar datos»: dos ejes a elegir (por defecto antigüedad por sexo) y la tabla de cuántas personas hay en cada cruce. Sirve
 * para lo que pidió Dirección: antigüedad por área y por sexo, rangos de edad por sexo o por tipo de puesto, entrenamiento por
 * provincia… Cada número es un botón que abre la lista. Se arma con las mismas personas de las tarjetas.
 */
export default function CruceDatos({
  personas, estado, onAbrir, className,
}: { personas: PerfilPersona[]; estado: EstadoPerfil; onAbrir: (l: ListaAbierta) => void; className?: string }) {
  const [filas, setFilas] = useState('antiguedad');
  const [cols, setCols] = useState('sexo');
  // Al cruzar por entrenamiento solo entran los cargos que cuentan para entrenamiento.
  const soloEntrenan = filas === 'entrenamiento' || cols === 'entrenamiento';
  const base = useMemo(
    () => personas.filter((p) => estadoCoincide(p, estado) && (!soloEntrenan || p.cuentaEntrenamiento)),
    [personas, estado, soloEntrenan],
  );
  const etiquetaDe = (clave: string) => EJES_CRUCE.find((e) => e.clave === clave)?.etiqueta ?? clave;

  const datos = useMemo(() => {
    const valoresFila = valoresDelEje(base, filas);
    const todasCols = valoresDelEje(base, cols);
    const visibles = todasCols.length > MAX_COLUMNAS ? todasCols.slice(0, MAX_COLUMNAS - 1) : todasCols;
    const otras = todasCols.slice(visibles.length);
    const columnas = otras.length ? [...visibles, 'Otros'] : visibles;
    const celdas = new Map<string, PerfilPersona[]>();
    for (const p of base) {
      const f = p.g[filas]?.[0] ?? SIN_DATO;
      const c0 = p.g[cols]?.[0] ?? SIN_DATO;
      const c = otras.includes(c0) ? 'Otros' : c0;
      const k = `${f}\u0001${c}`;
      celdas.set(k, [...(celdas.get(k) ?? []), p]);
    }
    return { valoresFila, columnas, celdas };
  }, [base, filas, cols]);

  const abrir = (personasLista: PerfilPersona[], titulo: string) =>
    onAbrir({ titulo, descripcion: `${etiquetaDe(filas)} y ${etiquetaDe(cols).toLowerCase()}.`, filas: personasLista, modo: 'perfil' });
  const celda = (lista: PerfilPersona[] | undefined, titulo: string, fuerte = false) => {
    const n = lista?.length ?? 0;
    return n === 0
      ? <span style={{ color: '#cbd5e0' }}>0</span>
      : <button type="button" className="rd-celda-btn" style={fuerte ? { fontWeight: 800 } : undefined} onClick={() => abrir(lista as PerfilPersona[], titulo)} title={`Ver las ${n} personas`}>{n}</button>;
  };
  const totalFila = (f: string) => datos.columnas.flatMap((c) => datos.celdas.get(`${f}\u0001${c}`) ?? []);
  const totalCol = (c: string) => datos.valoresFila.flatMap((f) => datos.celdas.get(`${f}\u0001${c}`) ?? []);

  return (
    <Tarjeta
      className={className}
      titulo="Cruzar datos"
      hint="Elige dos datos y mira cuántas personas hay en cada cruce. Pulsa un número para ver quiénes son."
    >
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 12 }}>
        <FilterField label="Filas">
          <select className="filter-select" value={filas} onChange={(e) => setFilas(e.target.value)}>
            {EJES_CRUCE.filter((e) => e.clave !== cols).map((e) => <option key={e.clave} value={e.clave}>{e.etiqueta}</option>)}
          </select>
        </FilterField>
        <FilterField label="Columnas">
          <select className="filter-select" value={cols} onChange={(e) => setCols(e.target.value)}>
            {EJES_CRUCE.filter((e) => e.clave !== filas).map((e) => <option key={e.clave} value={e.clave}>{e.etiqueta}</option>)}
          </select>
        </FilterField>
      </div>
      {base.length === 0 ? (
        <p style={{ margin: 0, color: '#a0aec0', fontSize: 13 }}>Sin personas con este filtro.</p>
      ) : (
        <div className="tasks-table-wrapper" data-tablas-vivas="off">
          <table className="tasks-table rd-cruce">
            <thead>
              <tr>
                <th>{etiquetaDe(filas)}</th>
                {datos.columnas.map((c) => <th key={c} style={{ textAlign: 'right' }}>{c}</th>)}
                <th style={{ textAlign: 'right' }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {datos.valoresFila.map((f) => (
                <tr key={f}>
                  <td style={{ fontWeight: 600 }}>{f}</td>
                  {datos.columnas.map((c) => <td key={c} style={{ textAlign: 'right' }}>{celda(datos.celdas.get(`${f}\u0001${c}`), `${f} · ${c}`)}</td>)}
                  <td style={{ textAlign: 'right' }}>{celda(totalFila(f), f, true)}</td>
                </tr>
              ))}
              <tr className="rd-cruce-total">
                <td style={{ fontWeight: 700 }}>Total</td>
                {datos.columnas.map((c) => <td key={c} style={{ textAlign: 'right' }}>{celda(totalCol(c), c, true)}</td>)}
                <td style={{ textAlign: 'right' }}>{celda(base, 'Todas las personas', true)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </Tarjeta>
  );
}
