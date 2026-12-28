import { useTipoEntidad } from '../../hooks/useTipoEntidad';
import { useCallback, useEffect, useMemo, useState } from 'react';
import SelectorPropio from '../common/SelectorPropio';
import { Link } from 'react-router-dom';
import { Settings2 } from 'lucide-react';
import { Cargando, Tarjeta } from '../ventas/dashboard/DashboardBits';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../common/ColumnFilter';
import FormModal from '../common/FormModal';
import { useColumnFilters } from '../../hooks/useColumnFilters';
import { usePerm } from '../../contexts/PermissionsContext';
import {
  getFactorSupervisores,
  guardarUmbralFactorSupervisores,
  type FactorSupervisores as Datos,
  type PuestoFactor,
  type SemaforoFactor,
  type VistaFactor,
} from '../../services/operaciones-indicadores.service';

const MARGEN_AMARILLO = 1.25;
const COLOR: Record<SemaforoFactor, { bg: string; fg: string; texto: string }> = {
  VERDE: { bg: '#c6f6d5', fg: '#276749', texto: 'Dentro del máximo' },
  AMARILLO: { bg: '#fefcbf', fg: '#975a16', texto: 'Pasa un poco del máximo' },
  ROJO: { bg: '#fed7d7', fg: '#c53030', texto: 'Muchos puestos' },
};
const ORDEN_SEMAFORO = ['ROJO', 'AMARILLO', 'VERDE'];
const VISTAS: { key: VistaFactor; label: string }[] = [
  { key: 'TODOS', label: 'Todos los puestos' },
  { key: 'PUBLICA', label: 'Públicos' },
  { key: 'PRIVADA', label: 'Privados' },
];

const num = (n: number) => String(Math.round(n * 10) / 10).replace('.', ',');
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const pPorSup = (n: number) => (n === 1 ? 'puesto por supervisor' : 'puestos por supervisor');
const mensajeError = (err: unknown, porDefecto: string) => {
  const m = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  return typeof m === 'string' ? m : Array.isArray(m) && typeof m[0] === 'string' ? m[0] : porDefecto;
};
const semaforoDe = (puestos: number, umbral: number): SemaforoFactor =>
  puestos <= umbral ? 'VERDE' : puestos <= umbral * MARGEN_AMARILLO ? 'AMARILLO' : 'ROJO';
const textoTipo = (t: string) => (t === 'PUBLICA' ? 'Público' : 'Privado');

interface FilaSupervisor {
  clave: string;
  nombre: string;
  puestos: PuestoFactor[];
  publicos: number;
  privados: number;
  provincias: string[];
  semaforo: SemaforoFactor;
}

/** Agrupa los puestos con supervisor por persona: cada supervisor sale UNA vez, con sus puestos de la vista actual. */
function agruparPorSupervisor(puestos: PuestoFactor[], umbral: number): FilaSupervisor[] {
  const m = new Map<string, FilaSupervisor>();
  for (const p of puestos) {
    for (const s of p.supervisores) {
      let f = m.get(s.clave);
      if (!f) {
        f = { clave: s.clave, nombre: s.nombre || 'Sin nombre', puestos: [], publicos: 0, privados: 0, provincias: [], semaforo: 'VERDE' };
        m.set(s.clave, f);
      }
      f.puestos.push(p);
      if (p.tipo === 'PUBLICA') f.publicos += 1;
      else f.privados += 1;
      if (!f.provincias.includes(p.provincia)) f.provincias.push(p.provincia);
    }
  }
  return [...m.values()]
    .map((f) => ({ ...f, provincias: f.provincias.sort((a, b) => a.localeCompare(b, 'es')), semaforo: semaforoDe(f.puestos.length, umbral) }))
    .sort((a, b) => b.puestos.length - a.puestos.length || a.nombre.localeCompare(b.nombre, 'es'));
}

const botonNumero = { background: 'none', border: 'none', padding: 0, font: 'inherit', fontWeight: 700, color: '#2b6cb0', textDecoration: 'underline', cursor: 'pointer', textAlign: 'left' } as const;

function Semaforo({ s }: { s: SemaforoFactor }) {
  return <span className="status-badge" style={{ background: COLOR[s].bg, color: COLOR[s].fg }}>{COLOR[s].texto}</span>;
}

function TablaSupervisores({ filas, onVer }: { filas: FilaSupervisor[]; onVer: (clave: string) => void }) {
  const cf = useColumnFilters<FilaSupervisor>(filas, [
    { key: 'nombre', etiqueta: 'Supervisor', tipo: 'texto', getValue: (f) => f.nombre },
    { key: 'puestos', etiqueta: 'Puestos', tipo: 'numero', getValue: (f) => f.puestos.length },
    { key: 'publicos', etiqueta: 'Públicos', tipo: 'numero', getValue: (f) => f.publicos },
    { key: 'privados', etiqueta: 'Privados', tipo: 'numero', getValue: (f) => f.privados },
    { key: 'provincias', etiqueta: 'Provincias', tipo: 'texto', getValue: (f) => f.provincias.join(' ') },
    { key: 'semaforo', etiqueta: 'Estado', tipo: 'valores', orden: ORDEN_SEMAFORO, getValues: (f) => ({ valor: f.semaforo, etiqueta: COLOR[f.semaforo].texto }) },
  ]);
  return (
    <>
      <ChipsFiltros cf={cf} />
      <div className="tasks-table-wrapper">
        <table className="tasks-table">
          <thead>
            <tr>
              <th>Supervisor <ColumnFilter cf={cf} col="nombre" orden={cf.ordenDe('nombre')} /></th>
              <th>Puestos <ColumnFilter cf={cf} col="puestos" orden={cf.ordenDe('puestos')} /></th>
              <th>Públicos <ColumnFilter cf={cf} col="publicos" orden={cf.ordenDe('publicos')} /></th>
              <th>Privados <ColumnFilter cf={cf} col="privados" orden={cf.ordenDe('privados')} /></th>
              <th>Provincias <ColumnFilter cf={cf} col="provincias" orden={cf.ordenDe('provincias')} /></th>
              <th>Estado <ColumnFilter cf={cf} col="semaforo" orden={cf.ordenDe('semaforo')} /></th>
            </tr>
          </thead>
          <tbody>
            {cf.filas.length === 0 && <FilaSinResultados columnas={6} mensaje="No hay supervisores que coincidan con los filtros." onLimpiar={cf.hayFiltros ? cf.limpiar : undefined} />}
            {cf.filas.map((f) => (
              <tr key={f.clave}>
                <td style={{ fontWeight: 600 }}>
                  <button type="button" style={botonNumero} title="Ver sus puestos" onClick={() => onVer(f.clave)}>{f.nombre}</button>
                </td>
                <td style={{ fontWeight: 700 }}>{f.puestos.length}</td>
                <td>{f.publicos}</td>
                <td>{f.privados}</td>
                <td style={{ fontSize: '0.85rem' }}>{f.provincias.join(', ')}</td>
                <td><Semaforo s={f.semaforo} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

type Lista = { quien: 'supervisor'; clave: string } | { quien: 'sinSupervisor' };

/** La lista de puestos que hay detrás de un número: los de un supervisor o los que no tienen ninguno. Solo lectura. */
function ListaModal({ lista, puestos, filas, onClose }: { lista: Lista; puestos: PuestoFactor[]; filas: FilaSupervisor[]; onClose: () => void }) {
  const esSin = lista.quien === 'sinSupervisor';
  const sup = esSin ? null : filas.find((f) => f.clave === lista.clave);
  const items = esSin ? puestos.filter((p) => p.supervisores.length === 0) : sup?.puestos ?? [];
  const titulo = esSin ? `Puestos sin supervisor asignado (${items.length})` : `Puestos de ${sup?.nombre ?? 'este supervisor'} (${items.length})`;
  return (
    <FormModal
      title={titulo}
      descripcion={esSin
        ? 'Puestos de contratos vigentes hoy que no tienen supervisor en ningún cronograma vigente. Se asignan en Operaciones → Supervisión.'
        : 'Puestos que tiene asignados en los cronogramas de supervisión vigentes (los que se ven con el filtro actual).'}
      onClose={onClose}
      onSubmit={onClose}
      soloLectura
      tamano="md"
    >
      <div className="tasks-table-wrapper" style={{ maxHeight: 360, overflow: 'auto' }}>
        <table className="tasks-table">
          <thead><tr><th>Puesto</th><th>Entidad</th><th>Contrato</th><th>Provincia</th><th>Tipo</th></tr></thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id}><td style={{ fontWeight: 600 }}>{p.puesto}</td><td>{p.entidad}</td><td>{p.contrato}</td><td>{p.provincia}</td><td>{textoTipo(p.tipo)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {esSin && <Link to="/operaciones/supervision" className="btn-secondary" style={{ textDecoration: 'none', alignSelf: 'flex-start' }}>Ir a Supervisión</Link>}
    </FormModal>
  );
}

function UmbralModal({ datos, onClose, onSaved }: { datos: Datos; onClose: () => void; onSaved: (d: Datos) => void }) {
  const [valor, setValor] = useState(String(datos.umbral));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const n = Number(valor.replace(',', '.'));
  const invalido = !Number.isFinite(n) || n < datos.umbralMin || n > datos.umbralMax;
  const guardar = async () => {
    if (invalido) return setError(`Escribe un número entre ${datos.umbralMin} y ${datos.umbralMax}.`);
    setSaving(true);
    setError('');
    try {
      onSaved(await guardarUmbralFactorSupervisores(n));
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar el máximo.'));
    } finally {
      setSaving(false);
    }
  };
  return (
    <FormModal
      title="Máximo recomendado de puestos por supervisor"
      descripcion="Cuántos puestos puede atender, como máximo, cada supervisor. Con 2, un supervisor por cada 2 puestos."
      onClose={onClose}
      onSubmit={guardar}
      submitLabel="Guardar máximo"
      saving={saving}
      error={error}
      tamano="sm"
    >
      <div className="form-group">
        <label>Puestos por supervisor (máximo)</label>
        <input type="text" inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value)} />
        <small style={{ color: '#718096' }}>Recomendados: 1,5, 2 (por defecto) o 2,5. Verde hasta el máximo, amarillo hasta un 25 % más y rojo después.</small>
      </div>
    </FormModal>
  );
}

/**
 * «Puestos por supervisor» (M-121). Usa lo que ya existe en Operaciones → Supervisión: el supervisor de cada puesto en los cronogramas
 * vigentes. `compacto` = una franja para el «Hoy» del Resumen; completo = tarjeta con cifras, tabla por supervisor y los puestos sin
 * supervisor. El filtro por tipo y provincia solo filtra puestos; un supervisor nunca se cuenta dos veces.
 */
export default function FactorSupervisores({ compacto = false }: { compacto?: boolean }) {
  const { canWrite } = usePerm();
  const puedeEscribir = canWrite('OPERACIONES');
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState(false);
  // La vista sigue al «Tipo» elegido en CP y Operaciones (y lo cambia).
  const [tipoElegido, setTipoElegido] = useTipoEntidad();
  const vista: VistaFactor = tipoElegido || 'TODOS';
  const setVista = (v: VistaFactor) => setTipoElegido(v === 'TODOS' ? '' : v);
  const [provincia, setProvincia] = useState('');
  const [editando, setEditando] = useState(false);
  const [lista, setLista] = useState<Lista | null>(null);

  const cargar = useCallback(() => {
    setError(false);
    getFactorSupervisores().then(setDatos).catch(() => setError(true));
  }, []);
  useEffect(cargar, [cargar]);

  const provincias = useMemo(() => [...new Set((datos?.puestos ?? []).map((p) => p.provincia))].sort((a, b) => a.localeCompare(b, 'es')), [datos]);
  const puestos = useMemo(
    () => (datos?.puestos ?? []).filter((p) => (vista === 'TODOS' || p.tipo === vista) && (!provincia || p.provincia === provincia)),
    [datos, vista, provincia],
  );
  const filas = useMemo(() => (datos ? agruparPorSupervisor(puestos, datos.umbral) : []), [datos, puestos]);

  if (!datos) return compacto ? null : <Cargando error={error} onReintentar={cargar} />;

  const total = puestos.length;
  const sinSupervisor = puestos.filter((p) => p.supervisores.length === 0).length;
  // Un puesto compartido cuenta para cada uno de sus dos supervisores.
  const promedio = filas.length > 0 ? filas.reduce((n, f) => n + f.puestos.length, 0) / filas.length : 0;
  const necesarios = Math.ceil(total / datos.umbral);

  if (compacto) {
    const todos = datos.puestos;
    if (todos.length === 0) return null;
    const conSup = todos.filter((p) => p.supervisores.length > 0);
    const sup = new Set(conSup.flatMap((p) => p.supervisores.map((x) => x.clave))).size;
    const prom = sup > 0 ? conSup.reduce((n, p) => n + p.supervisores.length, 0) / sup : 0;
    const sin = todos.length - conSup.length;
    const s = sup === 0 ? 'ROJO' : semaforoDe(prom, datos.umbral);
    // Con puestos sin supervisor la caja nunca es verde: es amarilla si el promedio entra en el máximo y roja si faltan más de la mitad.
    const falta = Math.max(0, Math.ceil(todos.length / datos.umbral) - sup);
    const c = sin > 0 && s === 'VERDE' ? (sin / todos.length > 0.5 ? COLOR.ROJO : COLOR.AMARILLO) : COLOR[s];
    return (
      <div className="fs-compacto" style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', padding: '10px 16px', borderRadius: 12, background: c.bg, border: `1px solid ${c.fg}33`, marginBottom: 16 }}>
        <strong className="fs-cifra" style={{ fontSize: '1.4rem', color: c.fg }}>{sup > 0 ? num(prom) : '—'}</strong>
        <span style={{ fontSize: '0.85rem', color: '#4a5568', flex: '1 1 260px' }}>
          {pPorSup(prom === 1 ? 1 : 2)} en promedio entre quienes ya tienen puestos.
          <span className="fs-largo"> Hoy hay {plural(todos.length, 'puesto vigente hoy', 'puestos vigentes hoy')} y {plural(sup, 'supervisor con puestos asignados', 'supervisores con puestos asignados')} (máximo recomendado {num(datos.umbral)}).</span>
          {sin > 0 ? <span className="fs-sin"> {plural(sin, 'puesto sin supervisor asignado', 'puestos sin supervisor asignado')}<span className="fs-largo">; con ese máximo harían falta {plural(Math.ceil(todos.length / datos.umbral), 'supervisor', 'supervisores')} y hay {sup}</span>{falta > 0 ? ` (faltan ${falta})` : ''}.</span> : null}
        </span>
        <Link to="/operaciones?vista=puestos" className="btn-secondary" style={{ textDecoration: 'none' }}>Ver detalle</Link>
      </div>
    );
  }

  // Nunca verde si hay puestos sin supervisor: el promedio solo mide a quienes ya tienen puestos.
  const sCard = filas.length === 0 ? 'ROJO' : semaforoDe(promedio, datos.umbral);
  const c = sinSupervisor > 0 && sCard === 'VERDE' ? (sinSupervisor / Math.max(1, total) > 0.5 ? COLOR.ROJO : COLOR.AMARILLO) : COLOR[sCard];
  return (
    <Tarjeta
      titulo="Puestos por supervisor"
      hint="Cuántos puestos atiende cada supervisor, según lo asignado en Supervisión."
      accion={
        puedeEscribir ? (
          <button type="button" className="btn-secondary" style={{ padding: '6px 12px', fontSize: '0.85rem', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setEditando(true)}>
            <Settings2 size={14} /> Máximo recomendado: {num(datos.umbral)}
          </button>
        ) : (
          <span style={{ fontSize: '0.85rem', color: '#718096', whiteSpace: 'nowrap' }}>Máximo recomendado: {num(datos.umbral)}</span>
        )
      }
    >
      <div data-testid="factor-explicacion" style={{ padding: '10px 14px', borderRadius: 10, background: '#ebf8ff', border: '1px solid #bee3f8', color: '#2a4365', fontSize: 13, lineHeight: 1.5, marginBottom: 12 }}>
        Los supervisores salen de <Link to="/operaciones/supervision">Operaciones → Supervisión → Supervisores</Link>: cada puesto tiene uno o dos supervisores fijos. Son las mismas cifras de esa pestaña.
        Para asignar o cambiar supervisor, hazlo allí; un puesto sin supervisor fijo cuenta como «sin supervisor».
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        <div role="group" aria-label="Tipo de puesto" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {VISTAS.map((x) => (
            <button key={x.key} type="button" className={vista === x.key ? 'auth-btn' : 'btn-secondary'} style={{ padding: '6px 14px', fontSize: '0.85rem' }} aria-pressed={vista === x.key} onClick={() => setVista(x.key)}>
              {x.label}
            </button>
          ))}
        </div>
        <div style={{ minWidth: 220 }}>
          <SelectorPropio value={provincia} onChange={setProvincia} vacio="Todas las provincias" placeholder="Todas las provincias" options={provincias.map((p) => ({ value: p, label: p }))} />
        </div>
      </div>

      <div data-testid="factor-resumen" style={{ padding: '12px 16px', borderRadius: 12, background: c.bg, border: `1px solid ${c.fg}33`, marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 22, flexWrap: 'wrap' }}>
          <span><strong style={{ fontSize: '1.6rem', color: c.fg }}>{total}</strong> <span style={{ fontSize: '0.85rem', color: '#4a5568' }}>{total === 1 ? 'puesto vigente hoy' : 'puestos vigentes hoy'}</span></span>
          <span><strong style={{ fontSize: '1.6rem', color: c.fg }}>{filas.length}</strong> <span style={{ fontSize: '0.85rem', color: '#4a5568' }}>{filas.length === 1 ? 'supervisor con puestos asignados' : 'supervisores con puestos asignados'}</span></span>
          <span><strong style={{ fontSize: '1.6rem', color: c.fg }}>{filas.length > 0 ? num(promedio) : '—'}</strong> <span style={{ fontSize: '0.85rem', color: '#4a5568' }}>{pPorSup(filas.length > 0 && Math.round(promedio * 10) / 10 === 1 ? 1 : 2)}, en promedio</span></span>
          <span style={{ fontSize: '0.85rem', color: '#4a5568' }}>máximo recomendado <strong>{num(datos.umbral)}</strong></span>
        </div>
        {total > 0 && (
          <div style={{ fontSize: '0.85rem', color: '#4a5568', marginTop: 6 }}>
            Con un máximo de {num(datos.umbral)} puestos por supervisor, para {plural(total, 'puesto', 'puestos')} se necesitan {plural(necesarios, 'supervisor', 'supervisores')} ({total} ÷ {num(datos.umbral)}, redondeado hacia arriba); hoy hay {filas.length}{necesarios > filas.length ? `, faltan ${necesarios - filas.length}` : ''}.
          </div>
        )}
      </div>

      {total === 0 ? (
        <p style={{ margin: 0, color: '#a0aec0', fontSize: 13 }}>No hay puestos vigentes hoy con este filtro. Los puestos se crean dentro de cada contrato (pestaña Puestos).</p>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', padding: '10px 14px', borderRadius: 10, marginBottom: 14, background: sinSupervisor > 0 ? '#fffaf0' : '#f0fff4', border: `1px solid ${sinSupervisor > 0 ? '#fbd38d' : '#9ae6b4'}` }}>
            <span style={{ fontSize: '0.92rem' }}>
              Puestos sin supervisor asignado:{' '}
              {sinSupervisor > 0
                ? <button type="button" style={botonNumero} onClick={() => setLista({ quien: 'sinSupervisor' })}>{sinSupervisor}</button>
                : <strong>0</strong>}
            </span>
            {sinSupervisor > 0
              ? <span style={{ fontSize: '0.82rem', color: '#744210' }}>Toca el número para ver cuáles son y asígnales supervisor en Supervisión.</span>
              : <span style={{ fontSize: '0.82rem', color: '#276749' }}>Todos los puestos tienen supervisor.</span>}
          </div>
          {filas.length === 0
            ? <p style={{ margin: 0, color: '#a0aec0', fontSize: 13 }}>Ningún puesto de este filtro tiene supervisor en un cronograma vigente.</p>
            : <TablaSupervisores key={`${vista}|${provincia}`} filas={filas} onVer={(clave) => setLista({ quien: 'supervisor', clave })} />}
        </>
      )}

      {lista && <ListaModal lista={lista} puestos={puestos} filas={filas} onClose={() => setLista(null)} />}
      {editando && <UmbralModal datos={datos} onClose={() => setEditando(false)} onSaved={(d) => { setDatos(d); setEditando(false); }} />}
    </Tarjeta>
  );
}
