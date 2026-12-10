import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../common/ColumnFilter';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { normalizar } from '../../../utils/columnFilters';
import type { DetalleLecturaDrive } from '../../../services/padron.service';
import { PROBLEMAS } from './LecturaDriveTextos';

type FilaCon = DetalleLecturaDrive['conCarpeta'][number];
type FilaSin = DetalleLecturaDrive['sinCarpeta'][number];

const vacioCelda = <span style={{ color: '#a0aec0' }}>—</span>;
const texto = (v?: string | null) => (v ? <span className="truncate" title={v}>{v}</span> : vacioCelda);

function Buscador({ valor, onChange, placeholder }: { valor: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 0, maxWidth: 360 }}>
      <Search size={14} aria-hidden style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#a0aec0' }} />
      <input
        type="search" value={valor} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder}
        style={{ width: '100%', paddingLeft: 30, boxSizing: 'border-box' }}
      />
    </div>
  );
}

/** Personas con carpeta: una fila por persona, con el estado de su carpeta y qué pasa si algo está mal. */
export function LecturaDriveTablaConCarpeta({ filas }: { filas: FilaCon[] }) {
  const [busca, setBusca] = useState('');
  const base = useMemo(() => {
    const q = normalizar(busca.trim());
    return q ? filas.filter((f) => normalizar(`${f.nombre} ${f.cedula ?? ''} ${f.carpeta}`).includes(q)) : filas;
  }, [filas, busca]);

  const cf = useColumnFilters<FilaCon>(base, [
    { key: 'nombre', etiqueta: 'Persona', tipo: 'texto', getValue: (f) => f.nombre },
    { key: 'cedula', etiqueta: 'Cédula', tipo: 'texto', getValue: (f) => f.cedula },
    { key: 'carpeta', etiqueta: 'Carpeta en Drive', tipo: 'texto', getValue: (f) => f.carpeta },
    { key: 'entidadCarpeta', etiqueta: 'Entidad de la carpeta', tipo: 'valores', vacio: 'Sin entidad', getValues: (f) => f.entidadCarpeta },
    { key: 'entidadListado', etiqueta: 'Entidad en el listado', tipo: 'valores', vacio: 'Sin entidad', getValues: (f) => f.entidadListado },
    { key: 'documentos', etiqueta: 'Documentos', tipo: 'numero', getValue: (f) => f.documentos },
    {
      key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['OK', ...Object.keys(PROBLEMAS)],
      getValues: (f) => (f.problemas.length === 0
        ? { valor: 'OK', etiqueta: 'En orden' }
        : f.problemas.map((p) => ({ valor: p.tipo, etiqueta: PROBLEMAS[p.tipo]?.corto ?? p.tipo }))),
    },
  ]);

  const columnas = [
    { key: 'nombre', label: 'Persona', ancho: 200 },
    { key: 'cedula', label: 'Cédula', ancho: 110 },
    { key: 'carpeta', label: 'Carpeta en Drive', ancho: 200 },
    { key: 'entidadCarpeta', label: 'Entidad de la carpeta', ancho: 190 },
    { key: 'entidadListado', label: 'Entidad en el listado', ancho: 190 },
    { key: 'documentos', label: 'Documentos', ancho: 110 },
    { key: 'estado', label: 'Estado', ancho: 130 },
    { key: 'quePasa', label: 'Qué pasa', ancho: 360 },
  ];
  const tablaRef = useResizableColumns('rrhh-lectura-drive-con-carpeta', columnas.map((c) => c.key));
  const minimo = columnas.reduce((t, c) => t + c.ancho, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Buscador valor={busca} onChange={setBusca} placeholder="Buscar por nombre, cédula o carpeta" />
        <ClearFiltersButton onClear={() => { cf.limpiar(); setBusca(''); }} disabled={!cf.hayFiltros && !busca} />
        <span style={{ fontSize: '0.78rem', color: '#718096' }}>{cf.filas.length} de {filas.length}</span>
      </div>
      <ChipsFiltros cf={cf} />
      <div className="tasks-table-wrapper">
        <table className="tasks-table resizable-table" ref={tablaRef} style={{ minWidth: minimo }}>
          <thead>
            <tr>
              {columnas.map((c) => (
                <th key={c.key} style={{ width: c.ancho }}>
                  {c.label}{c.key !== 'quePasa' && <> <ColumnFilter cf={cf} col={c.key} orden={cf.ordenDe(c.key)} /></>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cf.filas.length === 0 && (
              <FilaSinResultados
                columnas={columnas.length}
                mensaje={filas.length === 0 ? 'Nadie tiene carpeta en esta lectura.' : 'No hay personas con estos filtros.'}
                onLimpiar={cf.hayFiltros || busca ? () => { cf.limpiar(); setBusca(''); } : undefined}
              />
            )}
            {cf.filas.map((f) => (
              <tr key={f.personaId}>
                <td><span className="truncate" title={f.nombre} style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{f.nombre}</span></td>
                <td style={{ fontFamily: 'monospace' }}>{f.cedula || vacioCelda}</td>
                <td>{texto(f.carpeta)}</td>
                <td>{texto(f.entidadCarpeta)}</td>
                <td>{texto(f.entidadListado)}</td>
                <td>{f.documentos}</td>
                <td>
                  {f.problemas.length === 0
                    ? <span className="status-badge" style={{ background: '#c6f6d5', color: '#276749' }}>En orden</span>
                    : <span className="status-badge" style={{ background: '#feebc8', color: '#975a16' }}>{f.problemas.length} {f.problemas.length === 1 ? 'problema' : 'problemas'}</span>}
                </td>
                <td style={{ whiteSpace: 'normal' }}>
                  {f.problemas.length === 0 ? vacioCelda : (
                    <ul style={{ margin: 0, paddingLeft: 16, fontSize: '0.8rem', color: '#4a5568', display: 'flex', flexDirection: 'column', gap: 2 }}>
                      {f.problemas.map((p, i) => (
                        <li key={`${p.tipo}-${i}`}><strong>{PROBLEMAS[p.tipo]?.corto ?? p.tipo}:</strong> {p.detalle}</li>
                      ))}
                    </ul>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Personas activas de seguridad que no tienen carpeta en Drive. */
export function LecturaDriveTablaSinCarpeta({ filas }: { filas: FilaSin[] }) {
  const [busca, setBusca] = useState('');
  const base = useMemo(() => {
    const q = normalizar(busca.trim());
    return q ? filas.filter((f) => normalizar(`${f.nombre} ${f.cedula ?? ''}`).includes(q)) : filas;
  }, [filas, busca]);

  const cf = useColumnFilters<FilaSin>(base, [
    { key: 'nombre', etiqueta: 'Persona', tipo: 'texto', getValue: (f) => f.nombre },
    { key: 'cedula', etiqueta: 'Cédula', tipo: 'texto', getValue: (f) => f.cedula },
    { key: 'entidad', etiqueta: 'Entidad en el listado', tipo: 'valores', vacio: 'Sin entidad', getValues: (f) => f.entidadListado },
  ]);
  const columnas = [
    { key: 'nombre', label: 'Persona', ancho: 260 },
    { key: 'cedula', label: 'Cédula', ancho: 130 },
    { key: 'entidad', label: 'Entidad en el listado', ancho: 260 },
  ];
  const tablaRef = useResizableColumns('rrhh-lectura-drive-sin-carpeta', columnas.map((c) => c.key));
  const minimo = columnas.reduce((t, c) => t + c.ancho, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Buscador valor={busca} onChange={setBusca} placeholder="Buscar por nombre o cédula" />
        <ClearFiltersButton onClear={() => { cf.limpiar(); setBusca(''); }} disabled={!cf.hayFiltros && !busca} />
        <span style={{ fontSize: '0.78rem', color: '#718096' }}>{cf.filas.length} de {filas.length}</span>
      </div>
      <ChipsFiltros cf={cf} />
      <div className="tasks-table-wrapper">
        <table className="tasks-table resizable-table" ref={tablaRef} style={{ minWidth: minimo }}>
          <thead>
            <tr>
              {columnas.map((c) => (
                <th key={c.key} style={{ width: c.ancho }}>{c.label} <ColumnFilter cf={cf} col={c.key} orden={cf.ordenDe(c.key)} /></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cf.filas.length === 0 && (
              <FilaSinResultados
                columnas={columnas.length}
                mensaje={filas.length === 0 ? 'Todas las personas tienen carpeta.' : 'No hay personas con estos filtros.'}
                onLimpiar={cf.hayFiltros || busca ? () => { cf.limpiar(); setBusca(''); } : undefined}
              />
            )}
            {cf.filas.map((f) => (
              <tr key={f.personaId}>
                <td><span className="truncate" title={f.nombre} style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{f.nombre}</span></td>
                <td style={{ fontFamily: 'monospace' }}>{f.cedula || vacioCelda}</td>
                <td>{texto(f.entidadListado)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
