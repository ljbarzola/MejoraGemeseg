import { useEffect, useMemo, useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import ErrorBanner from '../../components/common/ErrorBanner';
import PageTabs from '../../components/common/PageTabs';
import TablaCentral, { type ColumnaCentral } from '../../components/central/TablaCentral';
import { AreaGrafico } from '../../components/ventas/dashboard/DashboardGraficos';
import { mensajeDeError } from '../../components/custodias/ClienteSelect';
import { SelectorPeriodo } from './HistoricoPage';
import { getReportes, problemaDePeriodo, ultimosDias } from '../../services/central-reportes.service';
import { duracion } from '../../utils/central';
import type { Conteo, CuentaReporte, OperadorReporte, Reportes } from '../../types/central-reportes';
import '../../styles/central-reportes.css';

type Pestana = 'operadores' | 'eventos' | 'cuentas';

/** Los reportes llegan sin identificador: se numera una vez cada lista. */
function useConClave<T>(filas: T[]) {
  return useMemo(() => filas.map((f, i) => ({ ...f, clave: i })), [filas]);
}

const tiempo = (s: number | null) => (s === null ? <span className="central-vacio">—</span> : duracion(s));
const textoTiempo = (s: number | null) => (s === null ? '' : duracion(s));
const minutos = (s: number | null) => (s === null ? null : Math.round(s / 6) / 10);
const franja = (hora: number) => `${String(hora).padStart(2, '0')}:00 a ${String(hora).padStart(2, '0')}:59`;

function TablaOperadores({ filas }: { filas: OperadorReporte[] }) {
  const columnas: ColumnaCentral<OperadorReporte>[] = [
    { key: 'nombre', label: 'Operador', ancho: 260, filtro: { tipo: 'texto', getValue: (o) => o.nombre }, render: (o) => <strong>{o.nombre}</strong> },
    { key: 'tomados', label: 'Eventos tomados', ancho: 170, filtro: { tipo: 'numero', getValue: (o) => o.tomados }, render: (o) => o.tomados },
    { key: 'cerrados', label: 'Cerrados', ancho: 130, filtro: { tipo: 'numero', getValue: (o) => o.cerrados }, render: (o) => o.cerrados },
    { key: 'tomar', label: 'Promedio hasta tomar', ancho: 210, filtro: { tipo: 'numero', getValue: (o) => minutos(o.segundosHastaTomar), formato: (n) => `${n} min` }, render: (o) => tiempo(o.segundosHastaTomar) },
    { key: 'atencion', label: 'Promedio de atención', ancho: 210, filtro: { tipo: 'numero', getValue: (o) => minutos(o.segundosAtencion), formato: (n) => `${n} min` }, render: (o) => tiempo(o.segundosAtencion) },
  ];
  const valor = (o: OperadorReporte, key: string) => {
    const celdas: Record<string, string | number> = {
      nombre: o.nombre, tomados: o.tomados, cerrados: o.cerrados,
      tomar: textoTiempo(o.segundosHastaTomar), atencion: textoTiempo(o.segundosAtencion),
    };
    return celdas[key];
  };
  return (
    <>
      <p className="central-nota">Hasta tomar: desde que entró el evento, solo en los que la persona tomó primero. Atención: desde que lo tomó hasta que lo cerró.</p>
      <TablaCentral clave="central-rep-operadores" filas={filas} columnas={columnas} idFila={(o) => o.userId}
        buscar={(o) => o.nombre} ejemploBusqueda="Buscar operador" vacio="Nadie tomó ni cerró eventos en este periodo."
        exportar={{ titulo: 'Reporte de operadores', valor }} />
    </>
  );
}

function TablaConteo({ clave, titulo, etiqueta, filas, vacio }: { clave: string; titulo: string; etiqueta: string; filas: Conteo[]; vacio: string }) {
  const conClave = useConClave(filas);
  const columnas: ColumnaCentral<Conteo>[] = [
    { key: 'nombre', label: etiqueta, ancho: 280, filtro: { tipo: 'texto', getValue: (c) => c.nombre }, render: (c) => <strong>{c.nombre}</strong> },
    { key: 'total', label: 'Eventos', ancho: 120, filtro: { tipo: 'numero', getValue: (c) => c.total }, render: (c) => c.total },
  ];
  return (
    <section>
      <h3 className="central-seccion">{titulo}</h3>
      <TablaCentral clave={clave} filas={conClave} columnas={columnas} idFila={(c) => (c as Conteo & { clave: number }).clave}
        buscar={(c) => c.nombre} ejemploBusqueda="Buscar" vacio={vacio}
        exportar={{ titulo, valor: (c, key) => (key === 'total' ? c.total : c.nombre) }} />
    </section>
  );
}

function ReporteEventos({ datos }: { datos: Reportes }) {
  const codigosConClave = useConClave(datos.codigos);
  type Codigo = (typeof codigosConClave)[number];
  type Hora = Reportes['horas'][number];
  const codigos: ColumnaCentral<Codigo>[] = [
    { key: 'codigo', label: 'Código', ancho: 130, filtro: { tipo: 'texto', getValue: (c) => c.codigo }, render: (c) => (/^[A-Z]+_[A-Z_]+$/.test(c.codigo) ? <span className="central-vacio">Automático</span> : <strong>{c.codigo}</strong>) },
    { key: 'titulo', label: 'Evento', ancho: 420, filtro: { tipo: 'texto', getValue: (c) => c.titulo }, render: (c) => c.titulo },
    { key: 'total', label: 'Eventos', ancho: 130, filtro: { tipo: 'numero', getValue: (c) => c.total }, render: (c) => c.total },
  ];
  const conEventos = datos.horas.filter((h) => h.total > 0);
  const horas: ColumnaCentral<Hora>[] = [
    { key: 'hora', label: 'Hora', ancho: 220, filtro: { tipo: 'numero', getValue: (h) => h.hora }, render: (h) => <strong>{franja(h.hora)}</strong> },
    { key: 'total', label: 'Eventos', ancho: 130, filtro: { tipo: 'numero', getValue: (h) => h.total }, render: (h) => h.total },
  ];
  return (
    <>
      <h3 className="central-seccion">Por código</h3>
      <TablaCentral clave="central-rep-codigos" filas={codigosConClave} columnas={codigos} idFila={(c) => c.clave}
        buscar={(c) => `${c.codigo} ${c.titulo}`} ejemploBusqueda="Buscar código o evento" vacio="No entraron eventos en este periodo."
        exportar={{ titulo: 'Eventos por código', valor: (c, key) => (key === 'total' ? c.total : key === 'codigo' ? (/^[A-Z]+_[A-Z_]+$/.test(c.codigo) ? 'Automático' : c.codigo) : c.titulo) }} />
      <div className="central-rep-dos">
        <TablaConteo clave="central-rep-resoluciones" titulo="Eventos por resolución" etiqueta="Resolución"
          filas={datos.resoluciones} vacio="No hay eventos cerrados en este periodo." />
        <TablaConteo clave="central-rep-categorias" titulo="Eventos por categorización" etiqueta="Categorización"
          filas={datos.categorizaciones} vacio="No hay eventos cerrados en este periodo." />
      </div>
      <h3 className="central-seccion">Por hora del día</h3>
      {conEventos.length > 0 && (
        <div className="admin-section central-rep-grafico">
          <AreaGrafico aria="Eventos por hora del día" puntos={datos.horas.map((h) => ({ etiqueta: `${String(h.hora).padStart(2, '0')}:00`, valor: h.total }))} />
        </div>
      )}
      <TablaCentral clave="central-rep-horas" filas={conEventos} columnas={horas} idFila={(h) => h.hora}
        buscar={(h) => franja(h.hora)} ejemploBusqueda="Ej: 14:00" vacio="No entraron eventos en este periodo."
        exportar={{ titulo: 'Eventos por hora del día', valor: (h, key) => (key === 'total' ? h.total : franja(h.hora)) }} />
    </>
  );
}

function ReporteCuentas({ filas, falsa, onFalsa, resoluciones }: {
  filas: CuentaReporte[]; falsa: string; onFalsa: (v: string) => void; resoluciones: string[];
}) {
  const falsas = (c: CuentaReporte) => (falsa ? (c.resoluciones.find((r) => r.nombre === falsa)?.total ?? 0) : null);
  const desglose = (c: CuentaReporte) => [
    ...c.resoluciones.map((r) => `${r.nombre}: ${r.total}`),
    ...(c.sinResolucion ? [`Sin cerrar: ${c.sinResolucion}`] : []),
  ].join(' · ');
  const conClave = useConClave(filas);
  type Fila = (typeof conClave)[number];
  const columnas: ColumnaCentral<Fila>[] = [
    { key: 'cuenta', label: 'Cuenta', ancho: 250, filtro: { tipo: 'texto', getValue: (c) => `${c.numero} ${c.nombre ?? ''}` }, render: (c) => <div className="central-doble"><strong>{c.numero}</strong><span>{c.nombre ?? 'Sin registrar'}</span></div> },
    { key: 'total', label: 'Eventos', ancho: 120, filtro: { tipo: 'numero', getValue: (c) => c.total }, render: (c) => c.total },
    { key: 'falsas', label: 'Falsas alarmas', ancho: 190, filtro: { tipo: 'numero', getValue: falsas }, render: (c) => falsas(c) ?? <span className="central-vacio">Elige una resolución</span> },
    { key: 'desglose', label: 'Resoluciones', ancho: 440, filtro: { tipo: 'texto', getValue: desglose }, render: (c) => <div className="central-doble">{desglose(c)}</div> },
  ];
  const valor = (c: Fila, key: string) => {
    const celdas: Record<string, string | number> = {
      cuenta: `${c.numero} ${c.nombre ?? 'Sin registrar'}`, total: c.total,
      falsas: falsas(c) ?? 'Elige una resolución', desglose: desglose(c),
    };
    return celdas[key];
  };
  return (
    <TablaCentral clave="central-rep-cuentas" filas={conClave} columnas={columnas} idFila={(c) => c.clave}
      buscar={(c) => `${c.numero} ${c.nombre ?? ''}`} ejemploBusqueda="Buscar número o nombre" vacio="No entraron eventos en este periodo."
      exportar={{ titulo: 'Eventos por cuenta', valor }}
      barra={(
        <label className="central-rep-falsa">
          Contar como falsa alarma
          <select className="filter-select" style={{ maxWidth: 'none' }} value={falsa} onChange={(e) => onFalsa(e.target.value)}>
            <option value="">Elige una resolución</option>
            {[...new Set([...resoluciones, ...(falsa ? [falsa] : [])])].map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
      )} />
  );
}

export default function ReportesPage() {
  const [pestana, setPestana] = useState<Pestana>('operadores');
  const [periodo, setPeriodo] = useState(() => ultimosDias('7'));
  const [falsa, setFalsa] = useState('');
  const [datos, setDatos] = useState<Reportes | null>(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(true);
  const [recarga, setRecarga] = useState(0);
  const problema = problemaDePeriodo(periodo);
  const { desde, hasta } = periodo;

  useEffect(() => {
    if (problema) return;
    // Una respuesta que llega tarde (ya cambiaron las fechas) se descarta.
    let vigente = true;
    setCargando(true);
    getReportes(desde, hasta)
      .then((d) => { if (vigente) { setDatos(d); setError(''); } })
      .catch((e) => {
        console.error(e);
        if (vigente) { setDatos(null); setError(mensajeDeError(e, 'No se pudieron cargar los reportes. Inténtalo de nuevo.')); }
      })
      .finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; };
  }, [desde, hasta, problema, recarga]);

  return (
    <div className="page-container">
      <PageHeader eyebrow="Central" title="Reportes"
        description="Cómo se atendió y qué generó más eventos, según el día en que entraron." />
      <PageTabs label="Reporte" value={pestana} onChange={setPestana}
        tabs={[{ key: 'operadores', label: 'Operadores' }, { key: 'eventos', label: 'Eventos' }, { key: 'cuentas', label: 'Cuentas' }]} />
      <div className="filter-bar central-periodo-barra">
        <SelectorPeriodo valor={periodo} onCambio={setPeriodo} />
        {cargando && !problema && datos && <span className="central-nota" role="status">Actualizando...</span>}
      </div>
      <ErrorBanner mensaje={problema || error} />
      {error && !problema && (
        <button type="button" className="btn-secondary" onClick={() => { setError(''); setRecarga((n) => n + 1); }}>Reintentar</button>
      )}
      {!problema && !error && (!datos ? <div className="loading-state">Cargando...</div> : (
        <>
          {pestana === 'operadores' && <TablaOperadores filas={datos.operadores} />}
          {pestana === 'eventos' && <ReporteEventos datos={datos} />}
          {pestana === 'cuentas' && (
            <ReporteCuentas filas={datos.cuentas} falsa={falsa} onFalsa={setFalsa} resoluciones={datos.resoluciones.map((r) => r.nombre)} />
          )}
        </>
      ))}
    </div>
  );
}
