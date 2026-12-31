import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, PhoneCall, Play, Siren, Volume2, VolumeX, X } from 'lucide-react';
import PageTabs from '../../components/common/PageTabs';
import PageHeader from '../../components/common/PageHeader';
import ErrorBanner from '../../components/common/ErrorBanner';
import SoloAdminDialog from '../../components/common/SoloAdminDialog';
import TablaCentral, { type ColumnaCentral } from '../../components/central/TablaCentral';
import EventoModal from '../../components/central/EventoModal';
import GenerarAlarmaModal from '../../components/central/GenerarAlarmaModal';
import EventoManualModal from '../../components/central/EventoManualModal';
import { Estado, Marcas, Prioridad } from '../../components/central/Etiquetas';
import AvisoSoloLectura from './SoloLectura';
import AgruparPor from '../../components/central/AgruparPor';
import { CerrarModal, type DatosCierre } from '../../components/central/DialogosEvento';
import { cerrarVarios, getConfigCentral, tomarEvento, tomarVarios } from '../../services/central.service';
import { ahoraCentral, reactivarCentral, registrarLecturaCentral, releerCentral, silenciarCentral, sinTomar, sonando, useCentral } from '../../services/central.store';
import { desbloquearSonido, probarSonido, useEstadoSonido } from '../../utils/alertaSonora';
import { mensajeDeError } from '../../components/custodias/ClienteSelect';
import { usePerm } from '../../contexts/PermissionsContext';
import { BANDEJAS, grupoDe, antiguedad, type CriterioGrupo, ETIQUETA_ESTADO, ETIQUETA_PRIORIDAD, ORDEN_ESTADO } from '../../utils/central';
import { horaEC } from '../../utils/formatoCampo';
import { getUser } from '../../services/auth.service';
import type { EventoCentral, ItemCatalogo, ResultadoVarios } from '../../types/central';

/** Qué se va a cerrar, contado por cuenta y evento, con aviso si se mezclan cosas distintas. */
function ResumenCierre({ eventos }: { eventos: EventoCentral[] }) {
  const cuenta = new Map<string, number>();
  for (const e of eventos) {
    const k = `${e.cuentaNumero} · ${e.titulo}${e.zona ? ` · zona ${e.zona}` : ''}`;
    cuenta.set(k, (cuenta.get(k) ?? 0) + 1);
  }
  return (
    <div className="central-bloque">
      <ul className="central-resumen-cierre">
        {[...cuenta].map(([k, n]) => <li key={k}><span>{k}</span><strong>{n}</strong></li>)}
      </ul>
      {cuenta.size > 1 && <p className="central-aviso">Son eventos distintos y quedarán todos con la misma resolución y categorización.</p>}
    </div>
  );
}

export default function ConsolaPage() {
  const { canWrite } = usePerm();
  const puedeEscribir = canWrite('CENTRAL');
  const yo = getUser()?.id;
  const { datos, error, fallos, viejos, silenciadaHasta } = useCentral();
  const sonido = useEstadoSonido();
  const [params, setParams] = useSearchParams();
  const [abierto, setAbierto] = useState<number | null>(null);
  const [generar, setGenerar] = useState(false);
  const [eventoManual, setEventoManual] = useState(false);
  const [sinPermiso, setSinPermiso] = useState('');
  const [aviso, setAviso] = useState('');
  const [fallo, setFallo] = useState('');
  const [tomando, setTomando] = useState<number | null>(null);
  // Uno a la vez: el ref corta también el doble clic que llega antes de repintar.
  const tomaEnCurso = useRef(false);
  // La antigüedad avanza aunque no llegue nada nuevo.
  const [, setTic] = useState(0);

  useEffect(() => registrarLecturaCentral(4000), []);
  useEffect(() => {
    const t = window.setInterval(() => setTic((n) => n + 1), 15_000);
    return () => window.clearInterval(t);
  }, []);

  const prioridadEnlace = Number(params.get('prioridad')) || null;
  const demoradosEnlace = params.get('demorados') === '1';
  // Los enlaces del Resumen (por prioridad o demorados) cuentan todo lo abierto: abren en «Lista».
  const bandeja = BANDEJAS.find((b) => b.key === params.get('bandeja')) ?? BANDEJAS.find((b) => b.key === (prioridadEnlace || demoradosEnlace ? 'lista' : 'pendientes'))!;
  const abiertos = useMemo(
    () => (datos?.eventos ?? []).filter((e) => (!prioridadEnlace || e.prioridad === prioridadEnlace) && (!demoradosEnlace || e.demorado)),
    [datos, prioridadEnlace, demoradosEnlace],
  );
  const [agrupar, setAgrupar] = useState<CriterioGrupo>('');
  const grupo = useMemo(() => grupoDe(agrupar), [agrupar]);
  const [marcados, setMarcados] = useState<Set<number>>(new Set());
  const [enLote, setEnLote] = useState(false);
  const [cierre, setCierre] = useState<{ eventos: EventoCentral[]; catalogos: ItemCatalogo[] } | null>(null);
  const esMio = (e: EventoCentral) => e.operadorId === yo && (e.estado === 'EN_ATENCION' || e.estado === 'EN_ESPERA');
  const nombreDe = (e: EventoCentral) => `${e.titulo} de la cuenta ${e.cuentaNumero}`;

  /** Lo hecho y, si algo falló, cuál y por qué (p. ej. otro operador lo tomó antes). */
  function contarLote(r: ResultadoVarios, eventos: EventoCentral[], verbo: string) {
    if (r.hechos.length) setAviso(`${verbo} ${r.hechos.length} de ${eventos.length} eventos.`);
    if (r.fallidos.length) {
      const detalle = r.fallidos.slice(0, 3).map((f) => { const e = eventos.find((x) => x.id === f.id); return `${e ? nombreDe(e) : 'Evento'}: ${f.motivo}`; }).join(' ');
      setFallo(`No se pudo con ${r.fallidos.length}. ${detalle}${r.fallidos.length > 3 ? ' Y otros más.' : ''}`);
    }
  }

  async function enGrupo(hacer: () => Promise<void>, error: string) {
    if (!puedeEscribir) return setSinPermiso('atienda los eventos');
    setFallo('');
    setAviso('');
    setEnLote(true);
    try {
      await hacer();
    } catch (err) {
      console.error(err);
      setFallo(mensajeDeError(err, error));
    } finally {
      setEnLote(false);
    }
  }

  const tomarMarcados = (eventos: EventoCentral[]) => enGrupo(async () => {
    // Quedan marcados: lo siguiente suele ser cerrarlos juntos.
    const r = await tomarVarios(eventos.map((e) => e.id));
    contarLote(r, eventos, 'Tomaste');
    setMarcados((m) => new Set([...m].filter((id) => !r.fallidos.some((f) => f.id === id))));
    await releerCentral();
    // Lo tomado sale de «Pendientes»: se sigue en «Mis eventos» con las marcas puestas.
    if (r.hechos.length && bandeja.key === 'pendientes') irABandeja('mios');
  }, 'No se pudieron tomar los eventos. Inténtalo de nuevo.');

  const abrirCierre = (eventos: EventoCentral[]) => enGrupo(async () => {
    setCierre({ eventos, catalogos: (await getConfigCentral()).catalogos });
  }, 'No se pudieron cargar las resoluciones. Inténtalo de nuevo.');

  async function cerrarMarcados(d: DatosCierre) {
    if (!cierre) return;
    const r = await cerrarVarios({ ids: cierre.eventos.map((e) => e.id), ...d });
    contarLote(r, cierre.eventos, 'Cerraste');
    setMarcados((m) => new Set([...m].filter((id) => !r.hechos.includes(id))));
    await releerCentral();
  }

  const filas = useMemo(() => {
    const deLaBandeja = abiertos.filter((e) => bandeja.incluye(e, yo));
    if (bandeja.key !== 'pendientes') return deLaBandeja;
    // Lo que no suena por estar la cuenta en prueba va al final; el resto conserva su orden.
    const callado = (e: EventoCentral) => Number(!e.suena && e.cuentaEnPrueba);
    return [...deLaBandeja].sort((a, b) => callado(a) - callado(b));
  }, [abiertos, bandeja, yo]);
  const irABandeja = (key: string) => setParams((p) => { const n = new URLSearchParams(p); n.set('bandeja', key); return n; });

  const urgentes = sonando(datos);
  const silenciada = silenciadaHasta > Date.now();

  async function tomar(e: EventoCentral) {
    if (!puedeEscribir) return setSinPermiso('tome el evento');
    if (tomaEnCurso.current) return;
    tomaEnCurso.current = true;
    setFallo('');
    setAviso('');
    setTomando(e.id);
    try {
      await tomarEvento(e.id);
      setAbierto(e.id);
    } catch (err) {
      console.error(err);
      setFallo(mensajeDeError(err, 'No se pudo tomar el evento. Inténtalo de nuevo.'));
    } finally {
      await releerCentral();
      tomaEnCurso.current = false;
      setTomando(null);
    }
  }

  /** El evento hecho a mano queda a nombre de quien lo creó; si no se puede tomar, se abre igual. */
  async function tomarGenerado(id: number) {
    setEventoManual(false);
    setFallo('');
    setAviso('');
    tomaEnCurso.current = true;
    setTomando(id);
    try {
      await tomarEvento(id);
      setAviso('Evento generado y tomado a tu nombre.');
    } catch (err) {
      console.error(err);
      setAviso('Evento generado a mano: ya está en la bandeja.');
      setFallo(mensajeDeError(err, 'No se pudo tomar a tu nombre. Tómalo desde la ficha.'));
    } finally {
      setAbierto(id);
      await releerCentral();
      tomaEnCurso.current = false;
      setTomando(null);
    }
  }

  const columnas: ColumnaCentral<EventoCentral>[] = [
    {
      key: 'prioridad', label: 'Prioridad', ancho: 165,
      filtro: { tipo: 'valores', orden: ['1', '2', '3', '4'], getValues: (e) => ({ valor: String(e.prioridad), etiqueta: ETIQUETA_PRIORIDAD[e.prioridad] }) },
      render: (e) => <Prioridad valor={e.prioridad} />,
    },
    {
      key: 'hora', label: 'Entró', ancho: 105,
      filtro: { tipo: 'fecha', getValue: (e) => e.creadoEn },
      render: (e) => <div className="central-doble"><strong>{horaEC(e.creadoEn)}</strong><span>{antiguedad(e.creadoEn, ahoraCentral())}</span></div>,
    },
    {
      key: 'cuenta', label: 'Cuenta', ancho: 190,
      filtro: { tipo: 'texto', getValue: (e) => `${e.cuentaNumero} ${e.cuentaNombre ?? ''}` },
      render: (e) => <div className="central-doble"><strong>{e.cuentaNumero}</strong><span>{e.cuentaNombre ?? 'Sin registrar'}</span></div>,
    },
    {
      key: 'evento', label: 'Evento', ancho: 250,
      filtro: { tipo: 'valores', getValues: (e) => e.titulo },
      render: (e) => (
        <div className="central-doble">
          <strong>{e.titulo} <Marcas enPrueba={e.cuentaEnPrueba} baja={e.cuentaEstado === 'BAJA'} demorado={e.demorado} /></strong>
          <span>{e.codigo}{e.zona ? ` · zona ${e.zona}${e.zonaNombre ? ` ${e.zonaNombre}` : ''}` : ''}</span>
        </div>
      ),
    },
    {
      key: 'estado', label: 'Estado', ancho: 145,
      filtro: { tipo: 'valores', orden: ORDEN_ESTADO, getValues: (e) => ({ valor: e.estado, etiqueta: ETIQUETA_ESTADO[e.estado] }) },
      render: (e) => <Estado valor={e.estado} />,
    },
    {
      key: 'atiende', label: 'Atiende', ancho: 135,
      filtro: { tipo: 'valores', vacio: 'Nadie', getValues: (e) => e.operadorNombre },
      render: (e) => (e.operadorNombre ? <span className={e.operadorId === yo ? 'central-mio' : ''}>{e.operadorId === yo ? 'Tú' : e.operadorNombre}</span> : <span className="central-vacio">Nadie</span>),
    },
  ];

  const buscar = (e: EventoCentral) => `${e.cuentaNumero} ${e.cuentaNombre ?? ''} ${e.titulo} ${e.codigo} ${e.operadorNombre ?? ''}`;
  const chip = prioridadEnlace ? `Prioridad ${ETIQUETA_PRIORIDAD[prioridadEnlace]}` : demoradosEnlace ? 'Demorados' : '';

  return (
    <div className="page-container central-consola">
      <PageHeader
        eyebrow="Central"
        title="Consola"
        actions={(
          <>
            <button type="button" className="btn-secondary" title="Hace sonar la sirena un momento"
              onClick={async () => { if (!(await probarSonido())) setAviso('El navegador no deja sonar todavía. Haz clic en la página e inténtalo de nuevo.'); }}>
              <Volume2 size={16} /> Probar sonido
            </button>
            <button type="button" className="btn-secondary" onClick={() => (puedeEscribir ? setEventoManual(true) : setSinPermiso('genere el evento'))}>
              <PhoneCall size={16} /> Generar evento
            </button>
            {datos?.ejemploDisponible && (
              <button type="button" className="btn-secondary central-ejemplo" onClick={() => (puedeEscribir ? setGenerar(true) : setSinPermiso('genere la alarma'))}>
                <Siren size={16} /> Generar alarma de ejemplo
              </button>
            )}
          </>
        )}
      />
      <AvisoSoloLectura />
      <ErrorBanner mensaje={fallo || (error && !datos ? 'No se pudo cargar la bandeja. Se reintenta sola.' : '')} />
      {aviso && <p className="central-ok" role="status">{aviso}</p>}
      {/* A quien atiende se lo dice la franja «Sin conexión»; quien solo mira se entera aquí. */}
      {!puedeEscribir && datos && (error || viejos || fallos > 0) && <p className="central-solo-lectura" role="status">No se pudo actualizar: se muestra lo último que llegó.</p>}

      {!datos ? <div className="loading-state">Cargando la bandeja...</div> : (
        <>
          {/* La sirena va en la misma fila que las bandejas para no restar filas a la tabla. */}
          <div className="central-cab-bandejas">
            <PageTabs label="Bandejas" value={bandeja.key} onChange={irABandeja}
              tabs={BANDEJAS.map((b) => ({ key: b.key, label: <>{b.label} <span className="central-tab-cuenta">{abiertos.filter((e) => b.incluye(e, yo)).length}</span></> }))} />
            {puedeEscribir && urgentes.length > 0 && (
              <div className="central-sirena" role="alert">
                <Siren size={17} aria-hidden="true" />
                <strong>{sinTomar(datos).length} sin tomar · {urgentes.length} con sirena</strong>
                {silenciada ? (
                  <button type="button" className="btn-secondary" title={`Silenciado hasta ${horaEC(new Date(silenciadaHasta).toISOString())}`} onClick={reactivarCentral}><Volume2 size={15} /> Reactivar sonido</button>
                ) : sonido === 'bloqueada' ? (
                  <button type="button" className="btn-secondary" onClick={desbloquearSonido}><Volume2 size={15} /> Activar sonido</button>
                ) : (
                  <button type="button" className="btn-secondary" onClick={() => silenciarCentral(5 * 60_000)}><VolumeX size={15} /> Silenciar 5 min</button>
                )}
              </div>
            )}
          </div>
        <TablaCentral
          clave="central-consola"
          filas={filas}
          columnas={columnas}
          idFila={(e) => e.id}
          buscar={buscar}
          ejemploBusqueda="Ej: 9001, Farmacia o Robo"
          vacio={chip ? 'No hay eventos con ese criterio en esta pestaña.' : bandeja.vacio}
          claseFila={(e) => (e.estado === 'PENDIENTE' && e.suena ? 'central-fila--urgente' : e.operadorId === yo ? 'central-fila--mia' : '')}
          onFila={(e) => setAbierto(e.id)}
          grupo={grupo}
          resumenGrupo={(fs) => `${fs.filter((e) => e.estado === 'PENDIENTE').length} sin tomar`}
          seleccion={!puedeEscribir ? undefined : {
            ids: marcados,
            onCambio: setMarcados,
            puede: (e) => e.estado === 'PENDIENTE' || esMio(e),
            nombre: nombreDe,
            acciones: (fs) => {
              const libres = fs.filter((e) => e.estado === 'PENDIENTE');
              const mios = fs.filter(esMio);
              return (
                <>
                  {libres.length > 0 && (
                    <button type="button" className="auth-btn" disabled={enLote || tomando !== null} onClick={() => void tomarMarcados(libres.slice(0, 100))}>
                      <Play size={15} /> {libres.length > 100 ? 'Tomar los primeros 100' : `Tomar ${libres.length}`}
                    </button>
                  )}
                  {mios.length > 0 && <button type="button" className="auth-btn" disabled={enLote || mios.length > 100} onClick={() => void abrirCierre(mios)}><Check size={15} /> Cerrar {mios.length}</button>}
                  {mios.length > 100 && <span>Para cerrar, marca hasta 100 a la vez.</span>}
                </>
              );
            },
          }}
          barra={(
            <>
              <AgruparPor value={agrupar} onChange={setAgrupar} />
              {chip && (
                <button type="button" className="btn-secondary central-chip" onClick={() => setParams({ bandeja: bandeja.key })} title="Quitar">
                  {chip} <X size={13} />
                </button>
              )}
            </>
          )}
          acciones={(e) => (e.estado === 'PENDIENTE' ? (
            <button type="button" className="auth-btn central-btn-fila" disabled={tomando !== null} onClick={() => void tomar(e)}>
              {tomando === e.id ? 'Tomando…' : 'Tomar'}
            </button>
          ) : e.operadorId === yo && e.estado === 'EN_ESPERA' ? (
            <button type="button" className="btn-secondary central-btn-fila" disabled={tomando !== null} onClick={() => void tomar(e)}>Retomar</button>
          ) : (
            <button type="button" className="btn-secondary central-btn-fila" onClick={() => setAbierto(e.id)}>{e.operadorId === yo ? 'Seguir' : 'Ver'}</button>
          ))}
        />
        </>
      )}

      {abierto !== null && <EventoModal key={abierto} eventoId={abierto} esSupervisor={datos?.yo.esSupervisor} onClose={() => setAbierto(null)} />}
      {cierre && (
        <CerrarModal titulo={cierre.eventos.length === 1 ? 'Cerrar evento' : `Cerrar ${cierre.eventos.length} eventos`} catalogos={cierre.catalogos}
          onClose={() => setCierre(null)} onConfirmar={cerrarMarcados}>
          <ResumenCierre eventos={cierre.eventos} />
        </CerrarModal>
      )}
      {eventoManual && (
        <EventoManualModal
          onClose={() => setEventoManual(false)}
          onGenerado={(eventoId) => void tomarGenerado(eventoId)}
        />
      )}
      {generar && <GenerarAlarmaModal onClose={() => setGenerar(false)} onGenerada={(m) => { setAviso(m); void releerCentral(); }} />}
      {sinPermiso && <SoloAdminDialog accion={`te dé permiso de «Escribir» en la Central, o que un operador ${sinPermiso}`} onClose={() => setSinPermiso('')} />}
    </div>
  );
}
