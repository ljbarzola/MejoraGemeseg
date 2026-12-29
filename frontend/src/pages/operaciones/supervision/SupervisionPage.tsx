import { useEffect, useMemo, useRef, useState } from 'react';
import { useEstadoRecordado } from '../../../hooks/useEstadoRecordado';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ClipboardList, Gauge, Plus, Route, Truck, Users, X, AlertTriangle, MapPin, CheckCircle2, ChevronDown } from 'lucide-react';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import FiltroTipoEntidad from '../../../components/common/FiltroTipoEntidad';
import { useFiltroEntidad } from '../../../hooks/useTipoEntidad';
import { usePerm } from '../../../contexts/PermissionsContext';
import OperacionesPageHeader from '../../../components/operaciones/OperacionesPageHeader';
import PageTabs from '../../../components/common/PageTabs';
import { getContratos } from '../../../services/contratacion-publica.service';
import {
  crearCronograma,
  getCronogramas,
  getMisVisitasHoy,
  getPropuestaCronograma,
  getSinVisita,
  getPuestosFijos,
  getSupervisores,
  getYoSupervision,
  guardarPerfilSupervisor,
} from '../../../services/supervision.service';
import type { CPContrato } from '../../../types/contratacion-publica';
import type { CronogramaResumen, MisVisitasHoy, PropuestaCronograma, PuestoFijo, SinVisita, SupervisorFila, YoSupervision } from '../../../types/supervision';
import BuscadorSelect, { type OpcionBuscador } from '../../../components/common/BuscadorSelect';
import { getUser } from '../../../services/auth.service';
import { proponerCiclo } from '../../../utils/cicloMensual';
import RegistrarVisitaModal, { textoUbicacionVisita } from './RegistrarVisitaModal';
import SupervisoresTab from './SupervisoresTab';
import CumplimientoTab from './CumplimientoTab';
import CamionetaTab from './CamionetaTab';
import { UBICACION_ESTILO, mensajeErrorSupervision } from './supervisionUi';
import './supervision.css';
import DateInput from '../../../components/common/DateInput';

type Pestana = 'hoy' | 'supervisores' | 'cronogramas' | 'cumplimiento' | 'camioneta';
const PESTANAS = [
  { key: 'hoy' as const, label: 'Mis visitas de hoy', icon: ClipboardList },
  { key: 'supervisores' as const, label: 'Supervisores', icon: Users },
  { key: 'cronogramas' as const, label: 'Cronogramas', icon: Route },
  { key: 'cumplimiento' as const, label: 'Cumplimiento', icon: Gauge },
  { key: 'camioneta' as const, label: 'Camioneta', icon: Truck },
];
/** Un supervisor sin escritura en Operaciones solo ve lo suyo: sus visitas y la camioneta. */
const PESTANAS_SUPERVISOR: Pestana[] = ['hoy', 'camioneta'];

const fechaCorta = (iso: string) => iso.split('-').reverse().slice(0, 2).join('/');
const PRESENTE_TEXTO = { SI: 'Guardia presente', NO: 'Guardia ausente', NO_APLICA: 'Sin guardia' } as const;
/** Una frase corta arriba de cada pestaña (no más de 8 palabras). */
const DESCRIPCION: Record<Pestana, string> = {
  hoy: 'Tus puestos de hoy y su visita.',
  supervisores: 'Quién supervisa cada puesto.',
  cronogramas: 'Días planeados de visita por contrato.',
  cumplimiento: 'Visitas hechas frente a las planeadas.',
  camioneta: 'Salidas y llegadas de la camioneta.',
};

/**
 * Supervisión: lo que cada supervisor debe visitar hoy y registra desde el celular, y el cronograma de
 * visitas de cada contrato (qué días se planea visitar cada punto, con su Excel firmable).
 */
export default function SupervisionPage() {
  const navigate = useNavigate();
  const { canWrite } = usePerm();
  const puedeEditar = canWrite('OPERACIONES');
  const [params, setParams] = useSearchParams();
  const [yo, setYo] = useState<YoSupervision | null>(null);
  useEffect(() => { getYoSupervision().then(setYo).catch(() => setYo(null)); }, []);
  const soloSupervisor = !puedeEditar && !!yo?.supervisor;
  const pestanasVisibles = soloSupervisor ? PESTANAS.filter((p) => PESTANAS_SUPERVISOR.includes(p.key)) : PESTANAS;
  const puedeRegistrar = puedeEditar || !!yo?.puedeRegistrar;
  const pedida = params.get('pestana');
  // Quien escribe en Operaciones abre en «Supervisores»; el supervisor, en lo suyo de hoy.
  const pestana: Pestana = pestanasVisibles.some((p) => p.key === pedida) ? (pedida as Pestana) : puedeEditar ? 'supervisores' : 'hoy';

  const [mis, setMis] = useState<MisVisitasHoy | null>(null);
  const [sin, setSin] = useState<SinVisita | null>(null);
  const [crons, setCrons] = useState<CronogramaResumen[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [visitando, setVisitando] = useState<{ puestoId: number; puestoNombre: string; fecha: string } | null>(null);
  const [aviso, setAviso] = useState('');
  const [nuevo, setNuevo] = useState(false);

  const mostrarAviso = (texto: string) => {
    setAviso(texto);
    window.setTimeout(() => setAviso(''), 5000);
  };

  const cargar = () => {
    setCargando(true);
    setError('');
    Promise.all([getMisVisitasHoy(), getSinVisita(7), getCronogramas()])
      .then(([m, s, c]) => { setMis(m); setSin(s); setCrons(c); })
      .catch((err) => setError(mensajeErrorSupervision(err, 'No se pudo cargar la supervisión.')))
      .finally(() => setCargando(false));
  };
  useEffect(cargar, []);

  return (
    <div className="page-container">
      <OperacionesPageHeader
        pantalla="supervision"
        title="Supervisión"
        description={DESCRIPCION[pestana]}
        actions={
          pestana === 'cronogramas' && puedeEditar ? (
            <button className="auth-btn" onClick={() => setNuevo(true)}><Plus size={16} /> Nuevo cronograma</button>
          ) : undefined
        }
      />
      <PageTabs label="Supervisión" tabs={pestanasVisibles} value={pestana} onChange={(key) => setParams({ pestana: key }, { replace: true })} />

      {error && <div className="form-error" style={{ marginBottom: 16 }}>{error}</div>}
      {aviso && (
        <div style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: '0.88rem' }}>{aviso}</div>
      )}
      {cargando && (pestana === 'hoy' || pestana === 'cronogramas') && <div className="loading-state">Cargando...</div>}

      {pestana === 'supervisores' && <SupervisoresTab puedeEditar={puedeEditar} onAviso={mostrarAviso} />}
      {pestana === 'cumplimiento' && <CumplimientoTab puedeEditar={puedeEditar} />}
      {pestana === 'camioneta' && <CamionetaTab puedeEditar={puedeEditar} onAviso={mostrarAviso} />}

      {!cargando && pestana === 'hoy' && mis && (
        <MisVisitasHoyVista
          mis={mis}
          puedeRegistrar={puedeRegistrar}
          puedeEditar={puedeEditar}
          onRegistrar={(puestoId, puestoNombre, fecha) => setVisitando({ puestoId, puestoNombre, fecha })}
          onEnlazado={() => { mostrarAviso('Listo: tu usuario quedó enlazado a esa ficha de supervisor.'); getYoSupervision().then(setYo).catch(() => setYo(null)); cargar(); }}
          onIrASupervisores={() => setParams({ pestana: 'supervisores' }, { replace: true })}
        />
      )}

      {!cargando && pestana === 'cronogramas' && (
        <CronogramasVista crons={crons} sin={sin} puedeEditar={puedeEditar} onAbrir={(id) => navigate(`/operaciones/supervision/${id}`)} />
      )}

      {visitando && (
        <RegistrarVisitaModal
          {...visitando}
          onClose={() => setVisitando(null)}
          onRegistrada={(v) => {
            setVisitando(null);
            mostrarAviso(`Visita registrada · ${textoUbicacionVisita(v)}.`);
            cargar();
          }}
        />
      )}
      {nuevo && <NuevoCronogramaModal cronogramas={crons} onClose={() => setNuevo(false)} onCreado={(id) => navigate(`/operaciones/supervision/${id}`)} />}
    </div>
  );
}

/** Crear el cronograma de un contrato: propone las fechas del siguiente ciclo del contrato. */
function NuevoCronogramaModal({
  cronogramas,
  onClose,
  onCreado,
}: {
  cronogramas: CronogramaResumen[];
  onClose: () => void;
  onCreado: (id: number) => void;
}) {
  const errorRef = useRef<HTMLDivElement>(null);
  const [contratos, setContratos] = useState<CPContrato[]>([]);
  const [contratoId, setContratoId] = useState('');
  const [desde, setDesde] = useEstadoRecordado('desde', '');
  const [hasta, setHasta] = useEstadoRecordado('hasta', '');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [propuesta, setPropuesta] = useState<PropuestaCronograma | null>(null);

  useEffect(() => {
    getContratos().then((c) => setContratos(c.filter((x) => x.estado === 'ACTIVO'))).catch(() => setContratos([]));
  }, []);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const elegir = (id: string) => {
    setContratoId(id);
    setPropuesta(null);
    const c = contratos.find((x) => String(x.id) === id);
    if (!c) return;
    getPropuestaCronograma(c.id).then(setPropuesta).catch(() => setPropuesta(null));
    const fines = cronogramas.filter((x) => x.contratoId === c.id).map((x) => x.fechaFin).sort();
    const hoy = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
    const p = proponerCiclo(c.diaCorte, fines[fines.length - 1] ?? null, hoy);
    setDesde(p.desde);
    setHasta(p.hasta);
  };
  const aviso = useMemo(() => {
    const c = contratos.find((x) => String(x.id) === contratoId);
    return c?.diaCorte && c.diaCorte > 1 ? `Este contrato corta el día ${c.diaCorte}: se proponen las fechas de su siguiente ciclo.` : '';
  }, [contratos, contratoId]);

  const crear = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setGuardando(true);
    setError('');
    try {
      const c = await crearCronograma({ contratoId: Number(contratoId), fechaInicio: desde, fechaFin: hasta });
      onCreado(c.id);
    } catch (err: any) {
      setError(mensajeErrorSupervision(err, 'No se pudo crear el cronograma.'));
      setGuardando(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-sm" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Nuevo cronograma de supervisión</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <form onSubmit={crear}>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            <p style={{ fontSize: '0.85rem', color: '#4a5568', marginTop: 0 }}>
              Se crea con un punto por cada puesto del contrato y visitas planeadas todos los días. Los supervisores salen de la asignación fija (pestaña «Supervisores»); donde no hay, se toma el del cronograma anterior. Luego lo ajustas.
            </p>
            <div className="form-group">
              <label>Contrato *</label>
              <select value={contratoId} onChange={(e) => elegir(e.target.value)} required>
                <option value="">-- Elegir contrato --</option>
                {contratos.map((c) => <option key={c.id} value={c.id}>{c.numero}{c.entidad ? ` · ${c.entidad.nombre}` : ''}</option>)}
              </select>
              {aviso && <small style={{ color: '#718096' }}>{aviso}</small>}
            </div>
            {propuesta && (
              <div style={{ background: propuesta.conSupervisorFijo === propuesta.puestos ? '#f0fff4' : '#fffaf0', border: `1px solid ${propuesta.conSupervisorFijo === propuesta.puestos ? '#9ae6b4' : '#fbd38d'}`, borderRadius: 8, padding: '8px 12px', marginBottom: 12, fontSize: '0.84rem' }}>
                <strong>{propuesta.conSupervisorFijo} de {propuesta.puestos} puestos</strong> ya tienen supervisor fijo.
                {propuesta.supervisores.length > 0 && (
                  <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
                    {propuesta.supervisores.map((s) => <li key={s.nombre}>{s.nombre}: {s.puestos} {s.puestos === 1 ? 'puesto' : 'puestos'}</li>)}
                  </ul>
                )}
                {propuesta.conSupervisorFijo < propuesta.puestos && <div style={{ color: '#9c4221', marginTop: 4 }}>Los demás quedan sin asignar o con el supervisor del cronograma anterior.</div>}
              </div>
            )}
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <div className="form-group" style={{ flex: '1 1 150px' }}>
                <label>Desde *</label>
                <DateInput required value={desde} onChange={setDesde} />
              </div>
              <div className="form-group" style={{ flex: '1 1 150px' }}>
                <label>Hasta *</label>
                <DateInput required min={desde || undefined} value={hasta} onChange={setHasta} />
              </div>
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
            <button type="submit" className="auth-btn" disabled={guardando || !contratoId || !desde || !hasta}>{guardando ? 'Creando...' : 'Crear cronograma'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Elegir cualquier puesto (con entidad y contrato) para registrar una visita en él: solo quien administra Operaciones. */
function ElegirPuestoParaVisita({ onElegido }: { onElegido: (puestoId: number, puestoNombre: string) => void }) {
  const [abierto, setAbierto] = useState(false);
  const [puestos, setPuestos] = useState<PuestoFijo[] | null>(null);
  const [elegido, setElegido] = useState<number | string | ''>('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!abierto || puestos) return;
    getPuestosFijos()
      .then(setPuestos)
      .catch((err) => { console.error(err); setPuestos([]); setError(mensajeErrorSupervision(err, 'No se pudo cargar la lista de puestos.')); });
  }, [abierto, puestos]);

  const opciones: OpcionBuscador[] = (puestos ?? []).map((p) => ({ value: p.puestoId, label: p.puesto, detalle: `${p.entidad} · Contrato ${p.contrato}` }));
  const elegirPuesto = () => {
    const p = puestos?.find((x) => x.puestoId === elegido);
    if (p) onElegido(p.puestoId, p.puesto);
  };

  if (!abierto) {
    return <button type="button" className="auth-btn" onClick={() => setAbierto(true)} data-testid="registrar-visita-puesto"><ClipboardList size={16} /> Registrar una visita en un puesto</button>;
  }
  return (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 12 }}>
      {error && <div className="form-error" style={{ marginBottom: 8 }}>{error}</div>}
      <div className="form-group" style={{ marginBottom: 10 }}>
        <label htmlFor="visita-puesto">¿En qué puesto?</label>
        <BuscadorSelect id="visita-puesto" value={elegido} options={opciones} onChange={setElegido} placeholder="Busca por puesto, entidad o contrato…" sinOpciones={puestos === null ? 'Cargando puestos…' : 'No hay puestos'} />
      </div>
      <div style={{ display: 'flex', gap: 10 }}>
        <button type="button" className="auth-btn" disabled={!elegido} onClick={elegirPuesto}>Continuar</button>
        <button type="button" className="btn-secondary" onClick={() => setAbierto(false)}>Cancelar</button>
      </div>
    </div>
  );
}

/**
 * «Mis visitas de hoy» de quien administra Operaciones y no tiene ficha de supervisor: elige a qué supervisor del padrón
 * corresponde su usuario y queda enlazado (también se puede hacer desde la ficha de cada supervisor, pestaña «Supervisores»).
 */
function EnlazarMiUsuario({ onEnlazado, onIrASupervisores, onRegistrar }: { onEnlazado: () => void; onIrASupervisores: () => void; onRegistrar: (puestoId: number, puestoNombre: string) => void }) {
  const errorRef = useRef<HTMLDivElement>(null);
  const [libres, setLibres] = useState<SupervisorFila[] | null>(null);
  const [elegido, setElegido] = useState<number | string | ''>('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getSupervisores()
      .then((l) => setLibres(l.supervisores.filter((s) => !s.tieneUsuario)))
      .catch((err) => { console.error(err); setLibres([]); setError(mensajeErrorSupervision(err, 'No se pudo cargar la lista de supervisores.')); });
  }, []);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const enlazar = async () => {
    const miId = getUser()?.id;
    if (!elegido || !miId) return;
    setGuardando(true);
    setError('');
    try {
      await guardarPerfilSupervisor(Number(elegido), { userId: miId });
      onEnlazado();
    } catch (err) {
      console.error(err);
      setError(mensajeErrorSupervision(err, 'No se pudo enlazar tu usuario. Inténtalo de nuevo.'));
      setGuardando(false);
    }
  };

  const opciones: OpcionBuscador[] = (libres ?? []).map((s) => ({
    value: s.id,
    label: s.nombre,
    detalle: [s.cedula ? `Cédula ${s.cedula}` : null, [s.provincia, s.ciudad].filter(Boolean).join(' · ') || null].filter(Boolean).join(' · ') || undefined,
  }));

  return (
    <div className="admin-section" style={{ maxWidth: 560 }} data-testid="enlazar-mi-usuario">
      <h3 style={{ margin: '0 0 6px', fontSize: '1rem' }}>Tu usuario no está enlazado a un supervisor</h3>
      <p style={{ margin: '0 0 12px', fontSize: '0.88rem', color: '#4a5568' }}>
        Aquí aparecen los puestos que visitas tú. Como administras Operaciones puedes registrar una visita en cualquier puesto, o
        enlazar tu usuario a una ficha de supervisor para ver aquí sus puestos de hoy.
      </p>
      <div style={{ marginBottom: 14 }}>
        <ElegirPuestoParaVisita onElegido={onRegistrar} />
      </div>
      {error && <div ref={errorRef} className="form-error" style={{ marginBottom: 10 }}>{error}</div>}
      {libres === null ? (
        <div className="loading-state">Cargando supervisores…</div>
      ) : opciones.length === 0 ? (
        <p style={{ margin: 0, fontSize: '0.86rem', color: '#718096' }}>
          Todos los supervisores ya tienen usuario. Puedes cambiar el enlace desde la pestaña «Supervisores».
        </p>
      ) : (
        <div className="form-group" style={{ marginBottom: 12 }}>
          <label htmlFor="enlazar-supervisor">Soy este supervisor ({opciones.length} sin usuario)</label>
          <BuscadorSelect id="enlazar-supervisor" value={elegido} options={opciones} onChange={setElegido} placeholder="Busca por nombre…" />
        </div>
      )}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {opciones.length > 0 && (
          <button type="button" className="auth-btn" disabled={!elegido || guardando} onClick={enlazar}>
            {guardando ? 'Enlazando…' : 'Enlazar mi usuario'}
          </button>
        )}
        <button type="button" className="btn-secondary" onClick={onIrASupervisores}>Ver todos los supervisores</button>
      </div>
    </div>
  );
}

/** «Mis visitas de hoy»: un resumen y una tarjeta corta por puesto (pensada para el celular). */
function MisVisitasHoyVista({
  mis,
  puedeRegistrar,
  puedeEditar,
  onRegistrar,
  onEnlazado,
  onIrASupervisores,
}: {
  mis: MisVisitasHoy;
  puedeRegistrar: boolean;
  puedeEditar: boolean;
  onRegistrar: (puestoId: number, puestoNombre: string, fecha: string) => void;
  onEnlazado: () => void;
  onIrASupervisores: () => void;
}) {
  const visitados = mis.puntos.filter((p) => p.visitasHoy.length > 0).length;
  const atrasados = mis.puntos.reduce((n, p) => n + p.diasSinVisita.length, 0);
  // Primero lo que falta visitar hoy; lo ya visitado, al final.
  const puntos = [...mis.puntos].sort((a, b) => Number(a.visitasHoy.length > 0) - Number(b.visitasHoy.length > 0) || Number(b.planificadaHoy) - Number(a.planificadaHoy));
  if (mis.puntos.length === 0) {
    // Quien administra Operaciones puede enlazarse él mismo a una ficha de supervisor (antes la pantalla lo mandaba a «pedir a
    // Operaciones», que es justo él). Sin permiso de escribir se mantiene el aviso.
    if (!mis.supervisor && puedeEditar) {
      return <EnlazarMiUsuario onEnlazado={onEnlazado} onIrASupervisores={onIrASupervisores} onRegistrar={(id, nombre) => onRegistrar(id, nombre, mis.fecha)} />;
    }
    return (
      <div className="empty-state">
        No tienes puestos asignados hoy.{!mis.supervisor && ' Pide a Operaciones que enlace tu usuario a tu ficha de supervisor.'}
      </div>
    );
  }
  return (
    <div className="sv">
      <div className="sv-hoy-resumen">
        <span><b>{mis.puntos.length}</b> puestos</span>
        <span><b>{visitados}</b> {visitados === 1 ? 'visitado' : 'visitados'}</span>
        <span><b>{mis.puntos.length - visitados}</b> por visitar</span>
        {atrasados > 0 && <span style={{ borderColor: '#fbd38d', background: '#fffaf0' }}><b>{atrasados}</b> {atrasados === 1 ? 'día atrasado' : 'días atrasados'}</span>}
      </div>
      <div className="sv-hoy-grid">
        {puntos.map((p) => {
          const hecha = p.visitasHoy.length > 0;
          return (
            <div key={p.puestoId} className={`sv-hoy-card ${hecha ? 'sv-hoy-card--hecha' : p.planificadaHoy || p.fijo ? 'sv-hoy-card--pend' : ''}`}>
              <div className="sv-hoy-cab">
                <div>
                  <strong>{p.puestoNombre}</strong>
                  <small>{p.entidadNombre} · {p.contratoNumero}</small>
                </div>
                {hecha ? (
                  <span className="sv-chip" style={{ background: '#c6f6d5', color: '#276749' }}><CheckCircle2 size={12} /> Visitado</span>
                ) : (
                  <span className="sv-chip" style={{ background: p.planificadaHoy ? '#bee3f8' : '#edf2f7', color: p.planificadaHoy ? '#2b6cb0' : '#4a5568' }}>
                    {p.fijo ? 'Puesto fijo' : p.planificadaHoy ? 'Planeado hoy' : 'No planeado'}
                  </span>
                )}
              </div>
              {hecha && (
                <ul className="sv-hoy-visitas">
                  {p.visitasHoy.map((v) => (
                    <li key={v.id}>
                      <b>{v.hora}</b> {PRESENTE_TEXTO[v.guardiaPresente]}
                      <span className="sv-chip" style={{ background: UBICACION_ESTILO[v.ubicacion].fondo, color: UBICACION_ESTILO[v.ubicacion].color }}>
                        <MapPin size={11} /> {UBICACION_ESTILO[v.ubicacion].texto}{v.distanciaM !== null ? ` · ${v.distanciaM} m` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {puedeRegistrar && (
                <button type="button" className={hecha ? 'btn-secondary' : 'auth-btn'} style={{ width: '100%', minHeight: 44, justifyContent: 'center' }} onClick={() => onRegistrar(p.puestoId, p.puestoNombre, mis.fecha)}>
                  <ClipboardList size={16} /> {hecha ? 'Registrar otra visita' : 'Registrar visita'}
                </button>
              )}
              {p.diasSinVisita.length > 0 && (
                <div className="sv-hoy-pend">
                  <AlertTriangle size={13} /> Sin visita:
                  {p.diasSinVisita.map((f) => (
                    <button key={f} type="button" title="Registrar la visita de ese día" onClick={() => onRegistrar(p.puestoId, p.puestoNombre, f)}>{fechaCorta(f)}</button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** «Cronogramas»: la lista con filtros por columna y, plegados, los puntos con días sin visita. */
function CronogramasVista({ crons, sin, puedeEditar, onAbrir }: { crons: CronogramaResumen[]; sin: SinVisita | null; puedeEditar: boolean; onAbrir: (id: number) => void }) {
  const [verSin, setVerSin] = useState(false);
  const [busqueda, setBusqueda] = useEstadoRecordado('busqueda', '');
  const hoy = new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);
  const estado = (c: CronogramaResumen) => (c.fechaFin < hoy ? 'TERMINADO' : c.fechaInicio > hoy ? 'PROXIMO' : 'VIGENTE');
  const ESTADO = { VIGENTE: { t: 'Vigente', f: '#c6f6d5', c: '#276749' }, PROXIMO: { t: 'Próximo', f: '#bee3f8', c: '#2b6cb0' }, TERMINADO: { t: 'Terminado', f: '#edf2f7', c: '#4a5568' } } as const;
  const porTipo = useFiltroEntidad();
  const cf = useColumnFilters<CronogramaResumen>(crons.filter((c) => porTipo.coincide({ nombre: c.entidadNombre })), [
    { key: 'contrato', etiqueta: 'Contrato', tipo: 'texto', getValue: (c) => c.contratoNumero },
    { key: 'entidad', etiqueta: 'Entidad', tipo: 'valores', getValues: (c) => ({ valor: c.entidadNombre, etiqueta: c.entidadNombre }) },
    { key: 'inicio', etiqueta: 'Desde', tipo: 'fecha', getValue: (c) => c.fechaInicio },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['VIGENTE', 'PROXIMO', 'TERMINADO'], getValues: (c) => ({ valor: estado(c), etiqueta: ESTADO[estado(c)].t }) },
    { key: 'puntos', etiqueta: 'Puntos', tipo: 'numero', getValue: (c) => c.puntos },
    { key: 'sinSupervisor', etiqueta: 'Sin supervisor', tipo: 'numero', getValue: (c) => c.sinSupervisor },
  ]);
  const ordenEstado = { VIGENTE: 0, PROXIMO: 1, TERMINADO: 2 } as const;
  const ordenUsuario = ['contrato', 'entidad', 'inicio', 'estado', 'puntos', 'sinSupervisor'].some((k) => !!cf.ordenDe(k).activo);
  const filas = cf.filas
    .filter((c) => { const q = busqueda.trim().toLowerCase(); return !q || c.contratoNumero.toLowerCase().includes(q) || c.entidadNombre.toLowerCase().includes(q); })
    .sort((a, b) => (ordenUsuario ? 0 : ordenEstado[estado(a)] - ordenEstado[estado(b)] || b.fechaInicio.localeCompare(a.fechaInicio)));
  const limpiar = () => { setBusqueda(''); cf.limpiar(); };
  const cfSin = useColumnFilters<SinVisita['puntos'][number]>(sin?.puntos ?? [], [
    { key: 'punto', etiqueta: 'Punto', tipo: 'texto', getValue: (p) => p.puestoNombre },
    { key: 'contrato', etiqueta: 'Contrato', tipo: 'valores', getValues: (p) => ({ valor: p.contratoNumero, etiqueta: p.contratoNumero }) },
    { key: 'supervisor', etiqueta: 'Supervisor', tipo: 'valores', vacio: 'Sin asignar', getValues: (p) => (p.supervisorNombre ? { valor: p.supervisorNombre, etiqueta: p.supervisorNombre } : null) },
    { key: 'dias', etiqueta: 'Días sin visita', tipo: 'numero', getValue: (p) => p.dias.length },
  ]);
  return (
    <div className="sv">
      {crons.length > 0 && (
        <div className="filter-bar" style={{ margin: 0 }}>
          <div className="filter-bar-fields">
            <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar contrato o entidad..." style={{ flex: '1 1 280px', minWidth: 0, padding: '10px 14px', border: '2px solid #e2e8f0', borderRadius: '10px', fontSize: '0.9rem' }} />
            <FiltroTipoEntidad value={porTipo.tipo} onChange={porTipo.setTipo} />
          </div>
          <div className="filter-bar-actions"><ClearFiltersButton onClear={limpiar} disabled={!busqueda && !cf.hayFiltros} /></div>
        </div>
      )}
      <div className="admin-section" style={{ margin: 0 }}>
        {crons.length === 0 ? (
          <div className="empty-state">Todavía no hay cronogramas. {puedeEditar ? 'Pulsa «Nuevo cronograma».' : ''}</div>
        ) : (
          <>

            <ChipsFiltros cf={cf} />
            <div className="tasks-table-wrapper">
              <table className="tasks-table">
                <thead>
                  <tr>
                    <th>Contrato <ColumnFilter cf={cf} col="contrato" orden={cf.ordenDe('contrato')} /></th>
                    <th>Entidad <ColumnFilter cf={cf} col="entidad" orden={cf.ordenDe('entidad')} /></th>
                    <th>Periodo <ColumnFilter cf={cf} col="inicio" orden={cf.ordenDe('inicio')} /></th>
                    <th>Estado <ColumnFilter cf={cf} col="estado" orden={cf.ordenDe('estado')} /></th>
                    <th>Puntos <ColumnFilter cf={cf} col="puntos" orden={cf.ordenDe('puntos')} /></th>
                    <th>Sin supervisor <ColumnFilter cf={cf} col="sinSupervisor" orden={cf.ordenDe('sinSupervisor')} /></th>
                    <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filas.length === 0 && <FilaSinResultados columnas={7} mensaje="No hay cronogramas que coincidan con los filtros." onLimpiar={limpiar} />}
                  {filas.map((c) => {
                    const e = ESTADO[estado(c)];
                    return (
                      <tr key={c.id} onClick={() => onAbrir(c.id)} style={{ cursor: 'pointer' }}>
                        <td style={{ fontWeight: 600 }}>{c.contratoNumero}</td>
                        <td>{c.entidadNombre}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{fechaCorta(c.fechaInicio)} – {fechaCorta(c.fechaFin)}</td>
                        <td><span className="status-badge" style={{ background: e.f, color: e.c }}>{e.t}</span></td>
                        <td>{c.puntos}</td>
                        <td style={{ color: c.sinSupervisor ? '#c53030' : '#a0aec0', fontWeight: c.sinSupervisor ? 700 : 400 }}>{c.sinSupervisor}</td>
                        <td className="col-acciones" onClick={(ev) => ev.stopPropagation()}><button type="button" className="btn-secondary" onClick={() => onAbrir(c.id)}>Abrir</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {sin && sin.puntos.length > 0 && (
        <div className="dash-card">
          <button type="button" className="sv-plegable" aria-expanded={verSin} onClick={() => setVerSin((v) => !v)}>
            <h3>Puntos con días sin visita (últimos {sin.ventanaDias} días)<span className="sv-cuenta">{sin.puntos.length}</span></h3>
            <ChevronDown size={18} />
          </button>
          {verSin && (
            <div style={{ marginTop: 12 }}>
              <ChipsFiltros cf={cfSin} />
              <div className="tasks-table-wrapper" style={{ maxHeight: 360, overflow: 'auto' }}>
                <table className="tasks-table">
                  <thead>
                    <tr>
                      <th>Punto <ColumnFilter cf={cfSin} col="punto" orden={cfSin.ordenDe('punto')} /></th>
                      <th>Contrato <ColumnFilter cf={cfSin} col="contrato" orden={cfSin.ordenDe('contrato')} /></th>
                      <th>Supervisor <ColumnFilter cf={cfSin} col="supervisor" orden={cfSin.ordenDe('supervisor')} /></th>
                      <th>Días sin visita <ColumnFilter cf={cfSin} col="dias" orden={cfSin.ordenDe('dias')} /></th>
                    </tr>
                  </thead>
                  <tbody>
                    {cfSin.filas.length === 0 && <FilaSinResultados columnas={4} mensaje="No hay puntos que coincidan con los filtros." onLimpiar={cfSin.limpiar} />}
                    {cfSin.filas.map((p) => (
                      <tr key={`${p.cronogramaId}-${p.puestoId}`}>
                        <td style={{ fontWeight: 600 }}>{p.puestoNombre}</td>
                        <td>{p.contratoNumero}</td>
                        <td>{p.supervisorNombre ?? <span style={{ color: '#c53030' }}>Sin asignar</span>}</td>
                        <td>{p.dias.map(fechaCorta).join(', ')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
