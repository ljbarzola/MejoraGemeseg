import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import ColumnFilter, { FilaSinResultados } from '../../common/ColumnFilter';
import ClearFiltersButton from '../../common/ClearFiltersButton';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { useResizableColumns } from '../../../hooks/useResizableColumns';
import { useSortableTable } from '../../../hooks/useSortableTable';
import { getRepartoPuestos, type CoberturaPuestos, type RepartoPuestosDetalle } from '../../../services/padron.service';
import { BarraH, Cargando, Contador, KpiFila, SinDatos, Tarjeta } from '../../ventas/dashboard/DashboardBits';
import { Dona } from '../../ventas/dashboard/DashboardGraficos';
import { botonPeq, plural } from './util';

// Reparto del personal ASIGNADO a puestos (2026-12-10, decisión de Leidy). El flujo es entidad → contrato → puestos →
// RRHH registra guardias → Operaciones los asigna: un puesto sin guardia NO es lo normal, así que no se pinta
// «cobertura» como protagonista. Arriba, las cifras; si falta gente, una alerta compacta «Puestos por cubrir» con su
// lista; debajo, cómo se reparten los guardias asignados por sector, provincia, tipo de turno y público/privado.
// Datos: GET /personal/padron/dashboard/puestos (backend de Operaciones/RRHH).

const AZUL = '#2b6cb0';
const TURNO: Record<string, string> = { '8H': '8 h', '12H': '12 h', '24H': '24 h' };
// Los turnos tienen orden (8 < 12 < 24 h): un solo azul, de claro a oscuro.
const COLOR_TURNO: Record<string, string> = { '8H': '#63b3ed', '12H': '#2b6cb0', '24H': '#1a365d' };
type FilaDetalle = RepartoPuestosDetalle['detalle'][number];
/** Fila de reparto con nombre (sector, provincia, turno…). */
type Grupo = { clave: string; etiqueta: string } & CoberturaPuestos;

/** Sector de la entidad (`porSector` del backend: { sector, … }). Null si el servidor aún no lo manda. */
function porSector(d: RepartoPuestosDetalle): Grupo[] | null {
  if (!d.porSector?.length) return null;
  return d.porSector.map((x) => {
    const nombre = x.sector || 'Sin sector';
    return { clave: nombre, etiqueta: nombre, puestos: x.puestos, requeridos: x.requeridos, asignados: x.asignados, faltan: x.faltan };
  });
}

/** Barras de guardias asignados, de más a menos («Sin …» al final). Un solo color: es magnitud, no identidad. */
function BarrasAsignados({ grupos, limite = 8 }: { grupos: Grupo[]; limite?: number }) {
  const [verTodos, setVerTodos] = useState(false);
  const orden = [...grupos].sort((a, b) => (a.etiqueta.startsWith('Sin ') ? 1 : b.etiqueta.startsWith('Sin ') ? -1 : b.asignados - a.asignados));
  const visibles = verTodos ? orden : orden.slice(0, limite);
  const max = Math.max(1, ...orden.map((g) => g.asignados));
  return (
    <>
      {visibles.map((g) => (
        <BarraH key={g.clave} etiqueta={g.etiqueta} valor={g.asignados} max={max} color={g.etiqueta.startsWith('Sin ') ? '#a0aec0' : AZUL}
          detalle={`${plural(g.asignados, 'guardia', 'guardias')} · ${plural(g.puestos, 'puesto', 'puestos')}`} />
      ))}
      {orden.length > limite && (
        <button type="button" className="btn-secondary" style={{ ...botonPeq, marginTop: 4, alignSelf: 'flex-start' }} onClick={() => setVerTodos((v) => !v)}>
          {verTodos ? `Ver solo los ${limite} primeros` : `Ver todos (${orden.length})`}
        </button>
      )}
    </>
  );
}

/** Lista desplegable de los puestos por cubrir, con el formato de tablas de la app. */
function TablaPorCubrir({ filas }: { filas: FilaDetalle[] }) {
  const cf = useColumnFilters<FilaDetalle>(filas, [
    { key: 'puesto', etiqueta: 'Puesto', tipo: 'texto', getValue: (f) => f.puesto },
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'valores', getValues: (f) => f.entidad },
    { key: 'provincia', etiqueta: 'Provincia', tipo: 'valores', vacio: 'Sin provincia', getValues: (f) => f.provincia },
    { key: 'turno', etiqueta: 'Turno', tipo: 'valores', getValues: (f) => ({ valor: f.tipoTurno, etiqueta: TURNO[f.tipoTurno] ?? f.tipoTurno }) },
  ]);
  const { filas: ordenadas, thProps, ordenDe } = useSortableTable(
    cf.filas,
    { puesto: (f) => f.puesto, entidad: (f) => f.entidad, provincia: (f) => f.provincia, turno: (f) => f.tipoTurno, faltan: (f) => f.faltan },
    'faltan',
    'desc',
  );
  const columnas: { key: string; label: string; ancho?: number; filtro?: boolean }[] = [
    { key: 'puesto', label: 'Puesto', filtro: true },
    { key: 'entidad', label: 'Entidad', ancho: 280, filtro: true },
    { key: 'provincia', label: 'Provincia', ancho: 150, filtro: true },
    { key: 'turno', label: 'Turno', ancho: 110, filtro: true },
    { key: 'faltan', label: 'Faltan', ancho: 110 },
  ];
  const tablaRef = useResizableColumns('rrhh-dashboard-puestos-por-cubrir', columnas.map((c) => c.key));
  return (
    <div style={{ marginTop: 10 }}>
      {cf.hayFiltros && <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 6 }}><ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} /></div>}
      <div className="tasks-table-wrapper">
        <table className="tasks-table resizable-table" ref={tablaRef} style={{ minWidth: columnas.reduce((t, c) => t + (c.ancho ?? 200), 0) }}>
          <thead>
            <tr>
              {columnas.map((c) => (
                <th key={c.key} {...thProps(c.key)} style={c.ancho ? { width: c.ancho } : undefined}>
                  {c.label} <ColumnFilter cf={cf} col={c.key} orden={ordenDe(c.key)} etiqueta={c.filtro ? undefined : c.label} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ordenadas.length === 0 && <FilaSinResultados columnas={columnas.length} mensaje="No hay puestos con estos filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />}
            {ordenadas.map((f) => (
              <tr key={f.puestoId}>
                <td><span className="truncate" title={f.puesto} style={{ fontWeight: 700, color: 'var(--azul-oscuro)' }}>{f.puesto}</span></td>
                <td><span className="truncate" title={`${f.entidad} · ${f.contrato}`}>{f.entidad}</span></td>
                <td>{f.provincia || '—'}</td>
                <td>{TURNO[f.tipoTurno] ?? f.tipoTurno}</td>
                <td style={{ fontWeight: 700, color: '#c53030' }}>{f.faltan}{f.asignados === 0 ? ' (sin guardia)' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Alerta «Puestos por cubrir»: solo existe si falta alguien. Compacta, con la lista desplegable. */
function AlertaPorCubrir({ filas, faltan, abierta, setAbierta }: { filas: FilaDetalle[]; faltan: number; abierta: boolean; setAbierta: (v: boolean) => void }) {
  return (
    <div id="rrhh-por-cubrir" role="alert" style={{ background: '#fff5f5', border: '1px solid #fed7d7', color: '#9b2c2c', borderRadius: 12, padding: '10px 14px', fontSize: '0.85rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <AlertTriangle size={16} aria-hidden style={{ flex: 'none' }} />
        <span style={{ flex: '1 1 320px' }}>
          <strong>Por cubrir: {plural(faltan, 'guardia', 'guardias')}</strong>{faltan === filas.length ? '' : ` en ${plural(filas.length, 'puesto', 'puestos')}`}. RRHH contrata; Operaciones asigna.
        </span>
        <button type="button" className="btn-secondary" style={{ ...botonPeq, display: 'inline-flex', alignItems: 'center', gap: 4 }} onClick={() => setAbierta(!abierta)} aria-expanded={abierta}>
          {abierta ? 'Ocultar lista' : 'Ver lista'} {abierta ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
      </div>
      {abierta && <TablaPorCubrir filas={filas} />}
    </div>
  );
}

/** `extraFila1` y `extraFila2`: tarjetas del personal activo (cargo y área) que completan cada fila de tres. */
export default function RepartoPuestos({ extraFila1, extraFila2 }: { extraFila1?: ReactNode; extraFila2?: ReactNode }) {
  const [d, setD] = useState<RepartoPuestosDetalle | null>(null);
  const [error, setError] = useState(false);
  const [verPorCubrir, setVerPorCubrir] = useState(false);
  const abrirPorCubrir = () => {
    setVerPorCubrir(true);
    window.setTimeout(() => document.getElementById('rrhh-por-cubrir')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };
  const cargar = useCallback(async () => {
    setError(false);
    try { setD(await getRepartoPuestos()); } catch { setError(true); }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  if (!d) return <Cargando error={error} onReintentar={() => void cargar()} />;
  const r = d.resumen;
  if (r.puestos === 0) {
    return <Tarjeta titulo="Personal asignado" hint="Cómo se reparten los guardias asignados a los puestos."><SinDatos texto="Todavía no hay puestos de servicio en contratos activos. Se crean en Operaciones › Contratos." /></Tarjeta>;
  }
  const porCubrir = d.detalle.filter((f) => f.faltan > 0);
  const sectores = porSector(d);
  const negocio = d.porTipoNegocio.filter((t) => t.asignados > 0);
  const sinGuardiaNegocio = d.porTipoNegocio.filter((t) => t.asignados === 0 && t.puestos > 0);

  return (
    <>
      <KpiFila>
        <Contador titulo="Personal asignado" valor={r.guardiasAsignados} color={AZUL} detalle="En un puesto de contrato activo" />
        <Contador titulo="Puestos" valor={r.puestos} color={AZUL} detalle="De los contratos activos" />
        <Contador titulo="Contratos" valor={r.contratos} color={AZUL} detalle="Activos con puestos" />
        <Contador titulo="Entidades" valor={r.entidades} color={AZUL} detalle="Clientes con puestos" />
        {r.faltan > 0 && <Contador titulo="Por cubrir" valor={r.faltan} color="#c53030" detalle={`En ${plural(porCubrir.length, 'puesto', 'puestos')}`} onClick={abrirPorCubrir} />}
      </KpiFila>
      <p style={{ margin: '-6px 4px 0', fontSize: '0.76rem', color: '#718096' }}>
        «Personal asignado» cuenta a los guardias que tienen un puesto en un contrato activo de Operaciones. En el listado de Guardias, «Con asignación»
        suma además a quienes RRHH asignó a una entidad sin puesto; por eso esa cifra puede ser mayor.
      </p>

      {r.faltan > 0 && <AlertaPorCubrir filas={porCubrir} faltan={r.faltan} abierta={verPorCubrir} setAbierta={setVerPorCubrir} />}

      <div className="dash-grid dash-grid--3">
        <Tarjeta titulo="Por sector" hint="Guardias asignados según el sector de la entidad.">
          {sectores ? <BarrasAsignados grupos={sectores} limite={7} /> : <SinDatos texto="Sin datos aún: falta que el reparto traiga el sector de cada entidad." />}
        </Tarjeta>
        <Tarjeta titulo="Por provincia" hint="Guardias asignados según la provincia de la entidad.">
          <BarrasAsignados grupos={d.porProvincia} limite={7} />
        </Tarjeta>
        {extraFila1}
      </div>
      <div className="dash-grid dash-grid--3">
        <Tarjeta titulo="Por tipo de turno" hint="Guardias asignados en puestos de 8, 12 y 24 horas.">
          <Dona
            aria="Guardias asignados por tipo de turno"
            centroValor={r.guardiasAsignados}
            centroTitulo="asignados"
            segmentos={d.porTurno.map((t) => ({ key: t.tipoTurno, etiqueta: `${t.etiqueta} · ${plural(t.puestos, 'puesto', 'puestos')}`, valor: t.asignados, color: COLOR_TURNO[t.tipoTurno] ?? '#a0aec0' }))}
          />
        </Tarjeta>
        <Tarjeta titulo="Público y privado" hint={`Guardias asignados en contratos con el sector público y con empresas privadas. Los puestos suman ${r.puestos}${sinGuardiaNegocio.length ? `; aún sin guardia: ${sinGuardiaNegocio.map((t) => `${plural(t.puestos, 'puesto', 'puestos')} ${t.etiqueta.toLowerCase() === 'privado' ? 'privados' : t.etiqueta.toLowerCase() === 'público' ? 'públicos' : t.etiqueta.toLowerCase()}`).join(' y ')}` : ''}.`}>
          {negocio.length === 0 ? <SinDatos texto="Sin guardias asignados." /> : (
            <Dona
              aria="Guardias asignados en contratos públicos y privados"
              centroValor={negocio.reduce((s, t) => s + t.asignados, 0)}
              centroTitulo="asignados"
              segmentos={negocio.map((t) => ({ key: t.clave, etiqueta: `${t.etiqueta} · ${plural(t.asignados, 'guardia', 'guardias')} en ${plural(t.puestos, 'puesto', 'puestos')} (de ${r.puestos})`, valor: t.asignados, color: t.clave === 'PRIVADA' ? '#d97706' : AZUL }))}
            />
          )}
        </Tarjeta>
        {extraFila2}
      </div>
    </>
  );
}
