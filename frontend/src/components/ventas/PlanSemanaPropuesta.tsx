import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarCheck, Check, MapPin, RefreshCw, ShieldAlert, Sparkles, X } from 'lucide-react';
import ErrorBanner from '../common/ErrorBanner';
import ConfirmDialog from '../common/ConfirmDialog';
import FilterField from '../common/FilterField';
import { getUser } from '../../services/auth.service';
import {
  aceptarPropuestaVisita,
  generarSemanaPropuesta,
  getFueraDeZona,
  getSemanaPropuesta,
  getVendedoresVisitas,
  incluirEnSemana,
  rechazarPropuestaVisita,
  type FueraDeZona,
  type FueraDeZonaItem,
  type PropuestaVisita,
  type SemanaPropuesta,
} from '../../services/ventas.service';

const MOTIVOS_RECHAZO = [
  'No es prioridad esta semana',
  'Queda muy lejos',
  'Ya hablé con el cliente',
  'El cliente no está disponible',
  'No es el momento de ofrecerle',
];
const OTRO = '__otro__';

const NOMBRE_DIA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const diaLargo = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  const f = new Date(Date.UTC(y, m - 1, d));
  const nombre = NOMBRE_DIA[f.getUTCDay()];
  return `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
};
const mensajeDe = (e: any, porDefecto: string) => {
  const m = e?.response?.data?.message;
  return typeof m === 'string' ? m : porDefecto;
};

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const textoCuantos = (items: FueraDeZonaItem[]) => {
  const op = items.filter((i) => i.tipoOrigen === 'OPORTUNIDAD').length;
  const cl = items.length - op;
  return [op ? plural(op, 'oportunidad', 'oportunidades') : '', cl ? plural(cl, 'cliente con acción pendiente', 'clientes con acción pendiente') : '']
    .filter(Boolean)
    .join(' y ');
};

const caja: React.CSSProperties = { background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12, padding: 14 };
const etiqueta: React.CSSProperties = { fontSize: 11.5, fontWeight: 700, color: '#718096', textTransform: 'uppercase', letterSpacing: 0.3 };

/**
 * «Semana propuesta» (Planificación y campo): el Agente Planificador arma las visitas de la semana del
 * vendedor y la persona solo aprueba o rechaza cada una. Aceptar crea la visita; rechazar pide un motivo
 * (lo lee el agente la próxima vez). Nada se agenda solo.
 */
export default function PlanSemanaPropuesta({ onVisitaCreada }: { onVisitaCreada: () => void }) {
  const yo = getUser();
  const esGerencia = yo?.role === 'ADMIN' || yo?.role === 'MANAGER';
  // Quién se mira. Un vendedor solo ve lo suyo (el servidor lo impone). Gerencia arranca viendo a todo el equipo
  // y puede elegir «Mi semana» (para planificar la suya) o a un vendedor. Valores: 'todos' | 'mine' | id de la persona.
  const [vista, setVista] = useState<string>(esGerencia ? 'todos' : 'mine');
  const [vendedores, setVendedores] = useState<{ id: number; nombre: string }[]>([]);
  const esMia = vista === 'mine' || vista === String(yo?.id);
  const [semana, setSemana] = useState<SemanaPropuesta | null>(null);
  const [cargando, setCargando] = useState(true);
  const [generando, setGenerando] = useState(false);
  const [trabajando, setTrabajando] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [rechazando, setRechazando] = useState<PropuestaVisita | null>(null);
  const [motivo, setMotivo] = useState('');
  const [otro, setOtro] = useState('');
  const [errorRechazo, setErrorRechazo] = useState('');
  // «Aceptar y agendar» pide confirmación; «Volver a proponer» deja escribir un ajuste opcional.
  const [confirmando, setConfirmando] = useState<PropuestaVisita | null>(null);
  const [reproponer, setReproponer] = useState(false);
  const [feedback, setFeedback] = useState('');
  // Desde dónde se planificó la última vez (el GET de la semana no lo trae).
  const [base, setBase] = useState<SemanaPropuesta['base']>(undefined);
  // Lo que quedó fuera por la zona, y el cuadro para verlo y agregarlo a la semana.
  const [fuera, setFuera] = useState<FueraDeZona | null>(null);
  const [verFuera, setVerFuera] = useState(false);
  const [incluyendo, setIncluyendo] = useState<number | null>(null);
  const [errorFuera, setErrorFuera] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  const errorRechazoRef = useRef<HTMLDivElement>(null);
  const errorFueraRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);
  useEffect(() => {
    if (errorRechazo) errorRechazoRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [errorRechazo]);
  useEffect(() => {
    if (errorFuera) errorFueraRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [errorFuera]);

  const cargar = useCallback(() => {
    setCargando(true);
    // Gerencia siempre manda a quién mira (si no, el servidor le devuelve a todo el equipo); un vendedor no manda nada.
    const quien = !esGerencia ? undefined : vista === 'todos' ? 'todos' : vista === 'mine' ? yo?.id : Number(vista);
    getSemanaPropuesta(undefined, quien)
      .then(setSemana)
      .catch((e) => setError(mensajeDe(e, 'No se pudo cargar la semana propuesta. Intenta de nuevo.')))
      .finally(() => setCargando(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `yo` no cambia mientras la pantalla está abierta.
  }, [esGerencia, vista]);
  const cargarFuera = useCallback(() => {
    getFueraDeZona().then(setFuera).catch(() => setFuera(null));
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  useEffect(() => { cargarFuera(); }, [cargarFuera]);
  useEffect(() => {
    if (esGerencia) getVendedoresVisitas().then(setVendedores).catch(() => setVendedores([]));
  }, [esGerencia]);

  const planificar = async (regenerar: boolean, ajuste?: string) => {
    setGenerando(true);
    setError('');
    setAviso('');
    try {
      const r = await generarSemanaPropuesta({ regenerar, ajuste: ajuste?.trim() || undefined });
      setSemana(r);
      setBase(r.base ?? null);
      cargarFuera();
      const avisos: string[] = [];
      if (r.sinCandidatos) {
        avisos.push(
          r.todosLejos
            ? 'Todas tus oportunidades quedan lejos de tu ubicación o no tienen dirección, así que no propuse ninguna visita para no mezclar ciudades. Puedes verlas y agregarlas tú con el botón de abajo.'
            : 'No encontré clientes u oportunidades asignadas a ti para proponer esta semana. Pide que te asignen clientes o agenda una visita a mano.',
        );
      } else {
        const descartados = r.nuevosDescartados ?? [];
        const listaDescartados = descartados.length
          ? ` (${descartados.slice(0, 5).join(', ')}${descartados.length > 5 ? '…' : ''})`
          : '';
        if (r.planB === 'NUEVOS_NO_CONFIRMADOS') {
          // El agente sí respondió: lo que falló es que sus negocios nuevos no aparecen en el mapa.
          avisos.push(
            `El agente propuso ${descartados.length || 'varios'} negocios nuevos${listaDescartados}, pero ninguno se encontró en el mapa, así que no se muestran (solo se proponen negocios que se pueden ubicar).` +
              (r.propuestas.some((p) => p.estado === 'PENDIENTE' && p.origen === 'REGLAS')
                ? ' Te dejo tus clientes actuales con más urgencia.'
                : ' Vuelve a proponer para que intente con otros.'),
          );
        } else {
          // Solo cuenta lo que se generó ahora; una idea vieja ya agendada con otro origen no debe disparar el aviso.
          const huboReglas = r.origenGeneracion
            ? r.origenGeneracion === 'REGLAS'
            : r.propuestas.some((p) => p.estado === 'PENDIENTE' && p.origen === 'REGLAS');
          if (huboReglas) {
            avisos.push('La semana se armó con reglas fijas porque el agente no respondió' + (ajuste?.trim() ? ', y por eso no pudo aplicar tu ajuste' : '') + '. Puedes aprobar o rechazar igual.');
          } else if (descartados.length) {
            avisos.push(`${descartados.length} negocio(s) nuevo(s) que propuso el agente no se encontraron en el mapa y se dejaron fuera${listaDescartados}.`);
          }
        }
        if (r.creadas === 0 && !r.yaExistia && !r.planB) {
          avisos.push('No quedó ninguna visita para proponer esta semana.');
        }
        if (!r.base) {
          avisos.push('Tu usuario no tiene una Ubicación definida (se asigna en tu perfil de usuario), así que la semana no se filtró por zona.');
        }
      }
      setAviso(avisos.join(' '));
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo armar la semana. Intenta de nuevo.'));
    } finally {
      setGenerando(false);
    }
  };

  const aceptar = async (p: PropuestaVisita) => {
    setConfirmando(null);
    setTrabajando(p.id);
    setError('');
    try {
      await aceptarPropuestaVisita(p.id);
      onVisitaCreada();
      cargar();
    } catch (e) {
      setError(mensajeDe(e, 'No se pudo agendar la visita. Intenta de nuevo.'));
    } finally {
      setTrabajando(null);
    }
  };

  const agregarFuera = async (it: FueraDeZonaItem) => {
    setIncluyendo(it.salesClientId);
    setErrorFuera('');
    try {
      const r = await incluirEnSemana(it.salesClientId);
      setSemana(r);
      cargarFuera();
    } catch (e) {
      setErrorFuera(mensajeDe(e, 'No se pudo agregar a tu semana. Intenta de nuevo.'));
    } finally {
      setIncluyendo(null);
    }
  };

  const abrirRechazo = (p: PropuestaVisita) => {
    setRechazando(p);
    setMotivo('');
    setOtro('');
    setErrorRechazo('');
  };

  const confirmarRechazo = async () => {
    if (!rechazando) return;
    const elegido = motivo === OTRO ? otro.trim() : motivo;
    if (!elegido) {
      setErrorRechazo(motivo === OTRO ? 'Escribe el motivo.' : 'Elige por qué no quieres esta visita.');
      return;
    }
    setTrabajando(rechazando.id);
    setErrorRechazo('');
    try {
      await rechazarPropuestaVisita(rechazando.id, elegido);
      setRechazando(null);
      cargar();
    } catch (e) {
      setErrorRechazo(mensajeDe(e, 'No se pudo guardar. Intenta de nuevo.'));
    } finally {
      setTrabajando(null);
    }
  };

  const propuestas = semana?.propuestas ?? [];
  const porDia = propuestas.reduce<Record<string, PropuestaVisita[]>>((acc, p) => {
    (acc[p.visitaDia] ??= []).push(p);
    return acc;
  }, {});
  const dias = Object.keys(porDia).sort();
  const pendientes = propuestas.filter((p) => p.estado === 'PENDIENTE').length;

  return (
    <div style={{ marginTop: 16 }}>
      <div ref={errorRef}><ErrorBanner mensaje={error} /></div>

      {esGerencia && (
        <div className="filter-bar" style={{ marginBottom: 12 }}>
          <div className="filter-bar-fields filter-bar-fields--etiquetas">
            <FilterField label="Vendedor">
              <select className="filter-select" value={vista} onChange={(e) => setVista(e.target.value)} aria-label="Vendedor">
                <option value="todos">Todos los vendedores</option>
                <option value="mine">Mi semana</option>
                {vendedores.filter((v) => v.id !== yo?.id).map((v) => <option key={v.id} value={String(v.id)}>{v.nombre}</option>)}
              </select>
            </FilterField>
          </div>
        </div>
      )}

      <div style={{ ...caja, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'space-between' }}>
        <div>
          <div style={{ fontWeight: 700, color: '#2d3748', display: 'flex', alignItems: 'center', gap: 6 }}>
            <Sparkles size={16} aria-hidden /> Semana propuesta
            {semana && <span className="cot-muted" style={{ fontWeight: 400 }}>· {diaLargo(semana.semanaInicio)} al {diaLargo(semana.semanaFin)}</span>}
          </div>
          <div className="cot-muted" style={{ fontSize: 13, marginTop: 2 }}>
            {esMia
              ? 'El Agente Planificador de Visitas revisa tus oportunidades, cotizaciones y metas, y aprende de tus ventas ganadas para sugerirte también negocios nuevos cerca de ti (verificados en el mapa). Tú decides cuáles sí.'
              : 'Estás mirando las ideas del Agente Planificador de Visitas de tu equipo. Cada vendedor aprueba o rechaza las suyas; aquí solo puedes verlas.'}
          </div>
          {esMia && base && (
            <div className="cot-muted" style={{ fontSize: 12.5, marginTop: 4, display: 'flex', alignItems: 'center', gap: 4 }}>
              <MapPin size={12} aria-hidden /> Planificado desde: <strong>{[base.ciudad, base.provincia].filter(Boolean).join(', ') || 'tu ubicación'}</strong>
              {base.fuente === 'PERFIL' ? ' (la Ubicación de tu usuario)' : ' (el lugar de tu última visita; tu usuario no tiene Ubicación)'}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {esMia && propuestas.length > 0 && (
            <button className="btn-secondary" onClick={() => { setFeedback(''); setReproponer(true); }} disabled={generando}>
              <RefreshCw size={14} aria-hidden /> {generando ? 'Armando...' : 'Volver a proponer'}
            </button>
          )}
          {esMia && propuestas.length === 0 && (
            <button className="auth-btn" onClick={() => planificar(false)} disabled={generando || cargando}>
              <Sparkles size={14} aria-hidden /> {generando ? 'Armando tu semana...' : 'Planificar mi semana'}
            </button>
          )}
        </div>
      </div>

      <div role="note" style={{ background: '#fffaf0', border: '1px solid #fbd38d', color: '#744210', borderRadius: 10, padding: '10px 14px', marginTop: 12, fontSize: '0.85rem', display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <ShieldAlert size={16} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
        <span>
          <strong>Información generada por IA.</strong> Las sugerencias, los negocios nuevos y los datos que se muestran (dirección, teléfono, sitio web) salen de tus datos y de búsquedas en internet y pueden tener errores. Verifica siempre el nombre, la dirección y los datos de contacto antes de ir.
        </span>
      </div>

      {aviso && (
        <div style={{ background: '#ebf8ff', border: '1px solid #90cdf4', color: '#2b6cb0', borderRadius: 10, padding: '10px 14px', marginTop: 12, fontSize: '0.85rem' }}>{aviso}</div>
      )}

      {esMia && fuera && fuera.lejos.length + fuera.sinUbicacion.length > 0 && (
        <div style={{ ...caja, marginTop: 12, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'space-between' }}>
          <div style={{ fontSize: 13.5, color: '#4a5568' }}>
            <strong>Quedaron fuera de tu semana {textoCuantos([...fuera.lejos, ...fuera.sinUbicacion])}.</strong>{' '}
            {fuera.lejos.length > 0 && `${fuera.lejos.length} por estar lejos de tu ubicación`}
            {fuera.lejos.length > 0 && fuera.sinUbicacion.length > 0 && ' y '}
            {fuera.sinUbicacion.length > 0 && `${fuera.sinUbicacion.length} porque ni la oportunidad ni su cliente tienen dirección o ubicación en el mapa`}
            . Puedes verlas y agregar a tu semana las que te interesen.
          </div>
          <button className="btn-secondary" onClick={() => { setErrorFuera(''); setVerFuera(true); }}>Ver lo que quedó fuera</button>
        </div>
      )}

      {cargando ? (
        <p style={{ color: '#888', fontSize: 13, marginTop: 16 }}>Cargando...</p>
      ) : propuestas.length === 0 ? (
        <div className="empty-state" style={{ marginTop: 16 }}>
          <div style={{ fontSize: 36, marginBottom: 8 }}>🗓️</div>
          <div>
            {esMia
              ? 'Todavía no hay una semana propuesta. Pulsa «Planificar mi semana» y revisa lo que te sugiero.'
              : 'Todavía no hay ideas propuestas esta semana para esta selección. Cada vendedor pulsa «Planificar mi semana» en su pantalla.'}
          </div>
        </div>
      ) : (
        <>
          <p className="cot-muted" style={{ margin: '12px 0 0', fontSize: 13 }}>
            {esMia
              ? (pendientes > 0 ? `Tienes ${pendientes} ${pendientes === 1 ? 'idea' : 'ideas'} por decidir.` : 'Ya decidiste todas las ideas de esta semana.')
              : (pendientes > 0 ? `Hay ${pendientes} ${pendientes === 1 ? 'idea pendiente' : 'ideas pendientes'} de decidir por el equipo.` : 'El equipo ya decidió todas las ideas de esta semana.')}
          </p>
          <div style={{ display: 'grid', gap: 18, marginTop: 10 }}>
            {dias.map((d) => (
              <section key={d} aria-label={diaLargo(d)}>
                <h4 style={{ margin: '0 0 8px', color: '#2d3748', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <CalendarCheck size={15} aria-hidden /> {diaLargo(d)}
                </h4>
                <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))' }}>
                  {porDia[d].map((p) => (
                    <article key={p.id} style={{ ...caja, opacity: p.estado === 'RECHAZADA' ? 0.65 : 1 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                        <div style={{ fontWeight: 700, color: '#2d3748' }}>{p.clienteNombre}</div>
                        {p.estado === 'PENDIENTE' && (
                          <span title={p.origen === 'IA' ? 'La armó el Agente Planificador de Visitas' : p.origen === 'MANUAL' ? 'La agregaste tú desde lo que quedó fuera de tu zona' : 'El agente no respondió: la armaron las reglas fijas'} style={{ fontSize: 11.5, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: p.origen === 'IA' ? '#e9d8fd' : p.origen === 'MANUAL' ? '#fefcbf' : '#e2e8f0', color: p.origen === 'IA' ? '#44337a' : p.origen === 'MANUAL' ? '#744210' : '#4a5568' }}>
                            {p.origen === 'IA' ? 'Sugerida por el agente' : p.origen === 'MANUAL' ? 'Agregada por ti' : 'Reglas fijas'}
                          </span>
                        )}
                        {p.estado !== 'PENDIENTE' && (
                          <span style={{ fontSize: 11.5, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: p.estado === 'ACEPTADA' ? '#c6f6d5' : '#fed7d7', color: p.estado === 'ACEPTADA' ? '#22543d' : '#742a2a' }}>
                            {p.estado === 'ACEPTADA' ? 'Agendada' : 'Rechazada'}
                          </span>
                        )}
                      </div>
                      {p.userId !== yo?.id && (
                        <div className="cot-muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                          Vendedor: <strong>{p.vendedorNombre || 'Sin nombre'}</strong>
                        </div>
                      )}
                      {p.tipo === 'NUEVO' && (
                        <div style={{ marginTop: 6 }}>
                          <span
                            title="Negocio nuevo propuesto por el agente y confirmado en el mapa. Al agendar no se crea un cliente en el Directorio."
                            style={{ fontSize: 11.5, fontWeight: 700, padding: '2px 8px', borderRadius: 999, background: '#bee3f8', color: '#2b6cb0' }}
                          >
                            Cliente nuevo{p.perfil ? ` · ${p.perfil}` : ''}
                          </span>
                        </div>
                      )}
                      {(p.direccion || p.ciudad) && (
                        <div className="cot-muted" style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
                          <MapPin size={12} aria-hidden /> {[p.direccion, p.ciudad].filter(Boolean).join(' · ')}
                        </div>
                      )}
                      {p.tipo === 'NUEVO' && (
                        <div style={{ marginTop: 8, background: '#f7fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 10px', fontSize: 12.5, color: '#4a5568' }}>
                          <div style={etiqueta}>Investigado en internet por el agente</div>
                          {p.datosWeb && (p.datosWeb.direccion || p.datosWeb.telefono || p.datosWeb.sitioWeb || p.datosWeb.detalle) ? (
                            <div style={{ display: 'grid', gap: 2, marginTop: 2 }}>
                              {p.datosWeb.direccion && <div>Dirección: {p.datosWeb.direccion}</div>}
                              {p.datosWeb.telefono && <div>Teléfono: {p.datosWeb.telefono}</div>}
                              {p.datosWeb.sitioWeb && <div>Web: {p.datosWeb.sitioWeb}</div>}
                              {p.datosWeb.detalle && <div>{p.datosWeb.detalle}</div>}
                              {p.datosWeb.fuente && <div className="cot-muted">Fuente: {p.datosWeb.fuente}</div>}
                              {!p.datosWeb.confirmado && <div style={{ color: '#9c4221', fontWeight: 600 }}>No pude confirmar con claridad que exista: verifícalo.</div>}
                            </div>
                          ) : (
                            <div style={{ marginTop: 2 }}>No se encontraron datos en internet. Solo se confirmó que aparece en el mapa.</div>
                          )}
                          <div style={{ marginTop: 4, color: '#9c4221', fontWeight: 600 }}>Generado por IA: verifica antes de ir.</div>
                        </div>
                      )}
                      <div style={{ marginTop: 10, display: 'grid', gap: 8, fontSize: 13.5, color: '#4a5568' }}>
                        <div><div style={etiqueta}>Por qué ahora</div>{p.motivo}</div>
                        {p.ofrecer && <div><div style={etiqueta}>Qué ofrecer</div>{p.ofrecer}</div>}
                        {p.preguntar && <div><div style={etiqueta}>Qué preguntar</div>{p.preguntar}</div>}
                        {p.estado === 'RECHAZADA' && p.motivoRechazo && <div><div style={etiqueta}>{p.userId === yo?.id ? 'Tu motivo' : 'Motivo del rechazo'}</div>{p.motivoRechazo}</div>}
                      </div>
                      {p.estado === 'PENDIENTE' && p.userId === yo?.id && (
                        <div style={{ display: 'flex', gap: 8, marginTop: 12, justifyContent: 'flex-end' }}>
                          <button className="btn-secondary" onClick={() => abrirRechazo(p)} disabled={trabajando === p.id}>
                            <X size={14} aria-hidden /> Rechazar
                          </button>
                          <button className="auth-btn" onClick={() => setConfirmando(p)} disabled={trabajando === p.id}>
                            <Check size={14} aria-hidden /> {trabajando === p.id ? 'Agendando...' : 'Aceptar y agendar'}
                          </button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </>
      )}

      {verFuera && fuera && (
        <div className="modal-overlay" onClick={() => setVerFuera(false)}>
          <div className="modal modal-ventas-md" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="plan-fuera-title" style={{ maxHeight: '86vh', display: 'flex', flexDirection: 'column' }}>
            <div className="modal-header">
              <h3 id="plan-fuera-title">Lo que quedó fuera de tu semana</h3>
              <button className="modal-close" onClick={() => setVerFuera(false)} aria-label="Cerrar">✕</button>
            </div>
            <div className="modal-body" style={{ overflowY: 'auto' }}>
              <div ref={errorFueraRef}><ErrorBanner mensaje={errorFuera} /></div>
              <p className="cot-muted" style={{ marginTop: 0 }}>
                Tu ubicación es <strong>{[fuera.base?.ciudad, fuera.base?.provincia].filter(Boolean).join(', ') || 'la de tu usuario'}</strong>. Si agregas alguna, queda como una idea más de tu semana y la apruebas o rechazas igual que las otras.
              </p>
              {([
                ['Lejos de tu ubicación', fuera.lejos],
                ['Sin dirección ni ubicación en el mapa', fuera.sinUbicacion],
              ] as [string, FueraDeZonaItem[]][]).map(([titulo, lista]) =>
                lista.length === 0 ? null : (
                  <section key={titulo} aria-label={titulo} style={{ marginBottom: 14 }}>
                    <h4 style={{ margin: '0 0 8px', color: '#2d3748' }}>{titulo} ({lista.length})</h4>
                    <div style={{ display: 'grid', gap: 8 }}>
                      {lista.map((it) => (
                        <div key={it.salesClientId} style={{ ...caja, padding: 10, display: 'flex', gap: 12, justifyContent: 'space-between', alignItems: 'center' }}>
                          {/* El texto se ajusta en varias líneas; el botón queda siempre a la derecha, centrado. */}
                          <div style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                            <div style={{ fontWeight: 700, color: '#2d3748' }}>{it.clienteNombre}</div>
                            <div className="cot-muted" style={{ fontSize: 12.5 }}>
                              {it.tipoOrigen === 'OPORTUNIDAD' ? `Oportunidad${it.titulo ? ` «${it.titulo}»` : ''}${it.etapa ? ` · ${it.etapa}` : ''}` : 'Cliente con acción pendiente'}
                              {it.montoCotizado ? ` · cotizado $${it.montoCotizado}` : ''}
                            </div>
                            <div className="cot-muted" style={{ fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 4 }}>
                              <MapPin size={12} aria-hidden />
                              {it.distanciaKm != null
                                ? `${[it.ciudad, it.provincia].filter(Boolean).join(', ') || 'Otra zona'} · a ${it.distanciaKm} km de tu ubicación`
                                : it.ciudad || it.provincia
                                  ? `${[it.ciudad, it.provincia].filter(Boolean).join(', ')}${it.direccion ? ` · ${it.direccion}` : ''}`
                                  : it.direccion || 'Sin dirección'}
                            </div>
                          </div>
                          <button className="auth-btn" style={{ flexShrink: 0, whiteSpace: 'nowrap' }} onClick={() => agregarFuera(it)} disabled={incluyendo === it.salesClientId}>
                            {incluyendo === it.salesClientId ? 'Agregando...' : 'Agregar a la semana'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>
                ),
              )}
              {fuera.lejos.length + fuera.sinUbicacion.length === 0 && <p className="cot-muted">No queda nada fuera: ya agregaste todo.</p>}
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setVerFuera(false)}>Cerrar</button>
            </div>
          </div>
        </div>
      )}

      {confirmando && (
        <ConfirmDialog
          title="Agendar la visita"
          message={
            <>
              ¿Seguro que quieres agendar la visita a <strong>{confirmando.clienteNombre}</strong> el{' '}
              <strong>{diaLargo(confirmando.visitaDia)}</strong>? Se creará en tu lista de Visitas.
              {confirmando.tipo === 'NUEVO' && ' Es un negocio nuevo verificado en el mapa: no se creará un cliente en el Directorio.'}
              {' '}Es una sugerencia generada por IA: verifica los datos antes de ir.
            </>
          }
          confirmLabel="Sí, agendar"
          cancelLabel="Todavía no"
          onConfirm={() => aceptar(confirmando)}
          onCancel={() => setConfirmando(null)}
        />
      )}

      {reproponer && (
        <div className="modal-overlay" onClick={() => setReproponer(false)}>
          <div className="modal modal-ventas-sm" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="plan-repro-title">
            <div className="modal-header">
              <h3 id="plan-repro-title">Volver a proponer</h3>
              <button className="modal-close" onClick={() => setReproponer(false)} aria-label="Cerrar">✕</button>
            </div>
            <div className="modal-body">
              <p className="cot-muted" style={{ marginTop: 0 }}>
                Armo una semana nueva con las ideas que aún no decidiste (lo que ya agendaste se respeta). Por defecto mezclo hasta 3 negocios nuevos con tus clientes actuales: dime si prefieres solo clientes actuales o una distancia máxima.
              </p>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                {['Solo negocios nuevos', 'Solo clientes actuales', 'Hasta 30 km'].map((s) => (
                  <button key={s} type="button" className="btn-secondary" style={{ fontSize: 12, padding: '5px 9px' }} onClick={() => setFeedback(s)}>
                    {s}
                  </button>
                ))}
              </div>
              <div className="form-group">
                <label htmlFor="plan-repro-feedback">¿Qué quieres cambiar? (opcional)</label>
                <textarea
                  id="plan-repro-feedback"
                  rows={4}
                  maxLength={600}
                  autoFocus
                  value={feedback}
                  onChange={(e) => setFeedback(e.target.value)}
                  placeholder="Ej.: solo negocios nuevos; solo clientes actuales; hasta 30 km; el miércoles no puedo salir."
                />
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setReproponer(false)}>Cancelar</button>
              <button className="auth-btn" onClick={() => { setReproponer(false); planificar(true, feedback); }}>
                <RefreshCw size={14} aria-hidden /> Volver a proponer
              </button>
            </div>
          </div>
        </div>
      )}

      {rechazando && (
        <div className="modal-overlay" onClick={() => setRechazando(null)}>
          <div className="modal modal-ventas-sm" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="plan-rechazo-title">
            <div className="modal-header">
              <h3 id="plan-rechazo-title">Rechazar la visita</h3>
              <button className="modal-close" onClick={() => setRechazando(null)} aria-label="Cerrar">✕</button>
            </div>
            <div className="modal-body">
              <div ref={errorRechazoRef}><ErrorBanner mensaje={errorRechazo} /></div>
              <p className="cot-muted" style={{ marginTop: 0 }}>
                ¿Por qué no quieres visitar a <strong>{rechazando.clienteNombre}</strong>? Tu respuesta ayuda a que las próximas semanas salgan mejor.
              </p>
              <div role="radiogroup" aria-label="Motivo" style={{ display: 'grid', gap: 6, marginBottom: 12 }}>
                {[...MOTIVOS_RECHAZO, OTRO].map((m) => (
                  <label key={m} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, cursor: 'pointer' }}>
                    <input type="radio" name="motivo-rechazo-plan" value={m} checked={motivo === m} onChange={() => setMotivo(m)} />
                    {m === OTRO ? 'Otro' : m}
                  </label>
                ))}
              </div>
              {motivo === OTRO && (
                <div className="form-group">
                  <label htmlFor="plan-rechazo-otro">Motivo</label>
                  <input id="plan-rechazo-otro" value={otro} maxLength={200} onChange={(e) => setOtro(e.target.value)} autoFocus />
                </div>
              )}
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setRechazando(null)} disabled={trabajando === rechazando.id}>Volver</button>
              <button className="auth-btn" onClick={confirmarRechazo} disabled={trabajando === rechazando.id}>
                {trabajando === rechazando.id ? 'Guardando...' : 'Rechazar la visita'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
