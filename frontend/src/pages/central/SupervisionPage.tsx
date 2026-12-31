import { useEffect, useMemo, useState } from 'react';
import PageHeader from '../../components/common/PageHeader';
import ErrorBanner from '../../components/common/ErrorBanner';
import TablaCentral, { type ColumnaCentral } from '../../components/central/TablaCentral';
import EventoModal from '../../components/central/EventoModal';
import AgruparPor from '../../components/central/AgruparPor';
import { Estado, Marcas, Prioridad } from '../../components/central/Etiquetas';
import { getSupervision } from '../../services/central.service';
import { grupoDe, antiguedad, type CriterioGrupo, ETIQUETA_ESTADO, ETIQUETA_PRIORIDAD, ORDEN_ESTADO } from '../../utils/central';
import { horaEC } from '../../utils/formatoCampo';
import type { EventoCentral, Supervision } from '../../types/central';

export default function SupervisionPage() {
  const [datos, setDatos] = useState<Supervision | null>(null);
  const [error, setError] = useState(false);
  const [agrupar, setAgrupar] = useState<CriterioGrupo>('');
  const grupo = useMemo(() => grupoDe(agrupar), [agrupar]);
  const [abierto, setAbierto] = useState<number | null>(null);

  useEffect(() => {
    const leer = () => getSupervision().then((d) => { setDatos(d); setError(false); }).catch((e) => { console.error(e); setError(true); });
    void leer();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void leer(); }, 5000);
    return () => window.clearInterval(t);
  }, []);

  const eventos = datos?.eventos ?? [];
  const abiertos = eventos.filter((e) => e.estado !== 'CERRADO');
  const ahora = datos ? Date.parse(datos.ahora) : Date.now();
  const cifras = [
    { etiqueta: 'Sin tomar', valor: abiertos.filter((e) => e.estado === 'PENDIENTE').length },
    { etiqueta: `Demorados (más de ${datos?.minutosDemorado ?? 10} min)`, valor: abiertos.filter((e) => e.demorado).length },
    { etiqueta: 'En atención', valor: abiertos.filter((e) => e.estado === 'EN_ATENCION').length },
    { etiqueta: 'En espera', valor: abiertos.filter((e) => e.estado === 'EN_ESPERA').length },
  ];

  const columnas: ColumnaCentral<EventoCentral>[] = [
    {
      key: 'prioridad', label: 'Prioridad', ancho: 135,
      filtro: { tipo: 'valores', orden: ['1', '2', '3', '4'], getValues: (e) => ({ valor: String(e.prioridad), etiqueta: ETIQUETA_PRIORIDAD[e.prioridad] }) },
      render: (e) => <Prioridad valor={e.prioridad} />,
    },
    {
      key: 'hora', label: 'Entró', ancho: 110,
      filtro: { tipo: 'fecha', getValue: (e) => e.creadoEn },
      render: (e) => (
        <div className="central-doble">
          <strong>{horaEC(e.creadoEn)}</strong>
          <span>{e.estado === 'CERRADO' ? `cerrado ${horaEC(e.cerradoEn)}` : antiguedad(e.creadoEn, ahora)}</span>
        </div>
      ),
    },
    {
      key: 'cuenta', label: 'Cuenta', ancho: 165,
      filtro: { tipo: 'texto', getValue: (e) => `${e.cuentaNumero} ${e.cuentaNombre ?? ''}` },
      render: (e) => <div className="central-doble"><strong>{e.cuentaNumero}</strong><span>{e.cuentaNombre ?? 'Sin registrar'}</span></div>,
    },
    {
      key: 'evento', label: 'Evento', ancho: 215,
      filtro: { tipo: 'valores', getValues: (e) => e.titulo },
      render: (e) => <strong>{e.titulo} <Marcas enPrueba={e.cuentaEnPrueba} baja={e.cuentaEstado === 'BAJA'} /></strong>,
    },
    {
      key: 'estado', label: 'Estado', ancho: 150,
      filtro: { tipo: 'valores', orden: ORDEN_ESTADO, getValues: (e) => ({ valor: e.estado, etiqueta: ETIQUETA_ESTADO[e.estado] }) },
      render: (e) => <Estado valor={e.estado} />,
    },
    {
      key: 'atiende', label: 'Atiende', ancho: 130,
      filtro: { tipo: 'valores', vacio: 'Nadie', getValues: (e) => e.operadorNombre },
      render: (e) => e.operadorNombre ?? <span className="central-vacio">Nadie</span>,
    },
    {
      key: 'demora', label: 'Demora', ancho: 120,
      filtro: { tipo: 'valores', getValues: (e) => (e.demorado ? 'Demorado' : 'A tiempo') },
      render: (e) => (e.demorado ? <strong className="central-rojo">Demorado</strong> : <span className="central-vacio">A tiempo</span>),
    },
  ];

  return (
    <div className="page-container">
      <PageHeader eyebrow="Central" title="Supervisión"
        description="En vivo y solo para mirar: todo lo abierto y lo cerrado en las últimas 24 horas, y quién atiende cada evento." />
      <ErrorBanner mensaje={error && !datos ? 'No se pudo cargar la supervisión. Se reintenta sola.' : ''} />
      {error && datos && <p className="central-solo-lectura" role="status">No se pudo actualizar: se muestra lo último que llegó.</p>}
      <div className="central-kpis">
        {cifras.map((c) => (
          <div key={c.etiqueta} className="central-kpi"><span className="central-kpi-valor">{datos ? c.valor : '—'}</span><span>{c.etiqueta}</span></div>
        ))}
      </div>
      {!datos ? <div className="loading-state">Cargando...</div> : (
        <TablaCentral
          clave="central-supervision"
          grupo={grupo}
          resumenGrupo={(fs) => `${fs.filter((e) => e.estado === 'PENDIENTE').length} sin tomar`}
          barra={<AgruparPor value={agrupar} onChange={setAgrupar} />}
          filas={eventos}
          columnas={columnas}
          idFila={(e) => e.id}
          buscar={(e) => `${e.cuentaNumero} ${e.cuentaNombre ?? ''} ${e.titulo} ${e.operadorNombre ?? ''}`}
          ejemploBusqueda="Ej: 9001, Farmacia o el nombre del operador"
          vacio="No hay eventos abiertos ni cerrados en las últimas 24 horas."
          anchoAcciones="col-acciones--dos"
          onFila={(e) => setAbierto(e.id)}
          acciones={(e) => <button type="button" className="btn-secondary central-btn-fila" onClick={() => setAbierto(e.id)}>Ver</button>}
        />
      )}
      {abierto !== null && <EventoModal eventoId={abierto} soloVer onClose={() => setAbierto(null)} />}
    </div>
  );
}
