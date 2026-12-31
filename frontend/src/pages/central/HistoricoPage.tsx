import { useEffect, useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import ErrorBanner from '../../components/common/ErrorBanner';
import FilterField from '../../components/common/FilterField';
import DateInput from '../../components/common/DateInput';
import TablaCentral, { type ColumnaCentral } from '../../components/central/TablaCentral';
import EventoModal from '../../components/central/EventoModal';
import { Estado, Prioridad } from '../../components/central/Etiquetas';
import { mensajeDeError } from '../../components/custodias/ClienteSelect';
import { getHistorico, problemaDePeriodo, ultimosDias, type ModoPeriodo, type PeriodoElegido } from '../../services/central-reportes.service';
import { duracion, ETIQUETA_ESTADO, ETIQUETA_PRIORIDAD, ORDEN_ESTADO } from '../../utils/central';
import { fechaHoraEC } from '../../utils/formatoCampo';
import type { EventoHistorico, Historico } from '../../types/central-reportes';
import '../../styles/central-reportes.css';

/** El selector de periodo de «Histórico» y «Reportes»: 7, 30, 90 días o dos fechas. */
export function SelectorPeriodo({ valor, onCambio }: { valor: PeriodoElegido; onCambio: (p: PeriodoElegido) => void }) {
  return (
    <>
      <FilterField label="Periodo">
        <select className="filter-select" value={valor.modo}
          onChange={(e) => {
            const modo = e.target.value as ModoPeriodo;
            onCambio(modo === 'fechas' ? { ...valor, modo } : ultimosDias(modo));
          }}>
          <option value="7">Últimos 7 días</option>
          <option value="30">Últimos 30 días</option>
          <option value="90">Últimos 90 días</option>
          <option value="fechas">Elegir fechas</option>
        </select>
      </FilterField>
      {valor.modo === 'fechas' && (
        <>
          <FilterField label="Desde">
            <span className="central-periodo-fecha">
              <DateInput className="filter-select" style={{ maxWidth: 'none' }} value={valor.desde} onChange={(desde) => onCambio({ ...valor, desde })} />
            </span>
          </FilterField>
          <FilterField label="Hasta">
            <span className="central-periodo-fecha">
              <DateInput className="filter-select" style={{ maxWidth: 'none' }} value={valor.hasta} onChange={(hasta) => onCambio({ ...valor, hasta })} />
            </span>
          </FilterField>
        </>
      )}
    </>
  );
}

const minutos = (s: number | null) => (s === null ? null : Math.round(s / 6) / 10);
const sinDato = <span className="central-vacio">—</span>;
const atendio = (e: EventoHistorico) => e.cerradoPorNombre ?? e.operadorNombre;

function valorExportado(e: EventoHistorico, key: string): string {
  switch (key) {
    case 'entro': return fechaHoraEC(e.creadoEn);
    case 'cuenta': return `${e.cuentaNumero} ${e.cuentaNombre ?? 'Sin registrar'}`;
    case 'evento': return e.titulo;
    case 'prioridad': return ETIQUETA_PRIORIDAD[e.prioridad] ?? '';
    case 'estado': return ETIQUETA_ESTADO[e.estado];
    case 'atendio': return atendio(e) ?? '';
    case 'tomar': return e.segundosTomar === null ? '' : duracion(e.segundosTomar);
    case 'cerrar': return e.segundosCerrar === null ? '' : duracion(e.segundosCerrar);
    case 'resolucion': return e.resolucion ?? '';
    case 'categorizacion': return e.categorizacion ?? '';
    case 'observacion': return e.observacion ?? '';
    default: return '';
  }
}

export default function HistoricoPage() {
  const [periodo, setPeriodo] = useState(() => ultimosDias('7'));
  const [texto, setTexto] = useState('');
  const [textoListo, setTextoListo] = useState('');
  const [datos, setDatos] = useState<Historico | null>(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(true);
  const [recarga, setRecarga] = useState(0);
  const [abierto, setAbierto] = useState<number | null>(null);
  const problema = problemaDePeriodo(periodo);
  const { desde, hasta } = periodo;

  useEffect(() => {
    const t = window.setTimeout(() => setTextoListo(texto.trim()), 350);
    return () => window.clearTimeout(t);
  }, [texto]);

  useEffect(() => {
    if (problema) return;
    // Una respuesta que llega tarde (ya cambiaron los filtros) se descarta.
    let vigente = true;
    setCargando(true);
    getHistorico(desde, hasta, textoListo)
      .then((d) => { if (vigente) { setDatos(d); setError(''); } })
      .catch((e) => {
        console.error(e);
        if (vigente) { setDatos(null); setError(mensajeDeError(e, 'No se pudo cargar el histórico. Inténtalo de nuevo.')); }
      })
      .finally(() => { if (vigente) setCargando(false); });
    return () => { vigente = false; };
  }, [desde, hasta, textoListo, problema, recarga]);

  const columnas: ColumnaCentral<EventoHistorico>[] = [
    {
      key: 'entro', label: 'Entró', ancho: 122,
      filtro: { tipo: 'fecha', getValue: (e) => e.creadoEn },
      render: (e) => (
        <button type="button" className="central-rep-enlace" onClick={(ev) => { ev.stopPropagation(); setAbierto(e.id); }} title="Ver el evento">
          {fechaHoraEC(e.creadoEn)}
        </button>
      ),
    },
    {
      key: 'cuenta', label: 'Cuenta', ancho: 140,
      filtro: { tipo: 'texto', getValue: (e) => `${e.cuentaNumero} ${e.cuentaNombre ?? ''}` },
      render: (e) => <div className="central-doble"><strong>{e.cuentaNumero}</strong><span>{e.cuentaNombre ?? 'Sin registrar'}</span></div>,
    },
    { key: 'evento', label: 'Evento', ancho: 150, filtro: { tipo: 'valores', getValues: (e) => e.titulo }, render: (e) => <strong>{e.titulo}</strong> },
    {
      key: 'prioridad', label: 'Prioridad', ancho: 142,
      filtro: { tipo: 'valores', orden: ['1', '2', '3', '4'], getValues: (e) => ({ valor: String(e.prioridad), etiqueta: ETIQUETA_PRIORIDAD[e.prioridad] }) },
      render: (e) => <Prioridad valor={e.prioridad} />,
    },
    {
      key: 'estado', label: 'Estado', ancho: 138,
      filtro: { tipo: 'valores', orden: ORDEN_ESTADO, getValues: (e) => ({ valor: e.estado, etiqueta: ETIQUETA_ESTADO[e.estado] }) },
      render: (e) => <Estado valor={e.estado} />,
    },
    { key: 'atendio', label: 'Atendió', ancho: 118, filtro: { tipo: 'valores', vacio: 'Nadie', getValues: atendio }, render: (e) => atendio(e) ?? <span className="central-vacio">Nadie</span> },
    {
      key: 'tomar', label: 'Hasta tomar', ancho: 150, oculta: true,
      filtro: { tipo: 'numero', getValue: (e) => minutos(e.segundosTomar), formato: (n) => `${n} min` },
      render: (e) => (e.segundosTomar === null ? sinDato : duracion(e.segundosTomar)),
    },
    {
      key: 'cerrar', label: 'Hasta cerrar', ancho: 155, oculta: true,
      filtro: { tipo: 'numero', getValue: (e) => minutos(e.segundosCerrar), formato: (n) => `${n} min` },
      render: (e) => (e.segundosCerrar === null ? sinDato : duracion(e.segundosCerrar)),
    },
    { key: 'resolucion', label: 'Resolución', ancho: 150, filtro: { tipo: 'valores', vacio: 'Sin resolución', getValues: (e) => e.resolucion }, render: (e) => e.resolucion ?? sinDato },
    { key: 'categorizacion', label: 'Categorización', ancho: 186, filtro: { tipo: 'valores', vacio: 'Sin categorización', getValues: (e) => e.categorizacion }, render: (e) => e.categorizacion ?? sinDato },
    { key: 'observacion', label: 'Observación', ancho: 220, oculta: true, filtro: { tipo: 'texto', getValue: (e) => e.observacion }, render: (e) => e.observacion ?? sinDato },
  ];

  return (
    <div className="page-container">
      <PageHeader eyebrow="Central" title="Histórico"
        description="Eventos abiertos y cerrados según el día en que entraron. Solo para consultar." />
      <div className="filter-bar central-periodo-barra">
        <SelectorPeriodo valor={periodo} onCambio={setPeriodo} />
        <FilterField label="Cuenta">
          <input className="filter-select central-periodo-texto" style={{ maxWidth: 'none' }} value={texto} maxLength={80}
            onChange={(e) => setTexto(e.target.value)} placeholder="Número o nombre" />
        </FilterField>
        {cargando && !problema && datos && <span className="central-nota" role="status">Actualizando...</span>}
      </div>
      <ErrorBanner mensaje={problema || error} />
      {error && !problema && (
        <button type="button" className="btn-secondary" onClick={() => { setError(''); setRecarga((n) => n + 1); }}>Reintentar</button>
      )}
      {!problema && datos && datos.total > datos.eventos.length && (
        <p className="central-solo-lectura" role="status">
          Se muestran los {datos.tope} más recientes de {datos.total}: acorta las fechas.
        </p>
      )}
      {!problema && !error && (!datos ? <div className="loading-state">Cargando...</div> : (
        <TablaCentral
          clave="central-historico"
          filas={datos.eventos}
          columnas={columnas}
          idFila={(e) => e.id}
          buscar={(e) => `${e.cuentaNumero} ${e.cuentaNombre ?? ''} ${e.titulo} ${atendio(e) ?? ''} ${e.resolucion ?? ''} ${e.observacion ?? ''}`}
          ejemploBusqueda="Buscar en estos resultados"
          vacio={textoListo ? 'Ninguna cuenta con ese texto tiene eventos en estas fechas.' : 'No entraron eventos en estas fechas.'}
          onFila={(e) => setAbierto(e.id)}
          exportar={{ titulo: 'Histórico de eventos', valor: valorExportado }}
        />
      ))}
      {/* Desde la ficha se puede recategorizar un evento cerrado: al cerrarla se vuelve a consultar. */}
      {abierto !== null && <EventoModal eventoId={abierto} soloVer onClose={() => { setAbierto(null); setRecarga((n) => n + 1); }} />}
    </div>
  );
}
