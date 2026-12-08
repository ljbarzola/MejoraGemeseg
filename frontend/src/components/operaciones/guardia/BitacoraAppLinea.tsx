import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, Check, ChevronDown, ChevronUp, Clock, MapPin, X } from 'lucide-react';
import { aceptarItemPropuesto, descartarItemPropuesto, getBitacoraApp, getFotoRegistro, getItemsPropuestos } from '../../../services/guardiaOficina.service';
import {
  CATEGORIA_NOVEDAD_LABEL,
  TIPO_PANICO_LABEL,
  TIPO_REGISTRO_LABEL,
  type AlertaGuardia,
  type BitacoraAppDelDia,
  type EstadoAlerta,
  type ItemChecklist,
  type ItemPropuesto,
  type RegistroOficina,
  type TipoRegistroGuardia,
} from '../../../types/guardia';
import { hora } from '../../../utils/bitacoraFechas';
import { mensajeError } from '../../../utils/entregasCp';
import '../../../styles/operaciones-bitacoras.css';

const COLOR_TIPO: Partial<Record<TipoRegistroGuardia, string>> = {
  LLEGADA: '#276749',
  SALIDA: '#2b6cb0',
  NOVEDAD: '#b45309',
  RONDA: '#6b46c1',
  PANICO: '#c53030',
  ENTREGA_TURNO: '#2c7a7b',
  RECEPCION_TURNO: '#2c7a7b',
};

export const ESTADO_ALERTA_LABEL: Record<EstadoAlerta, string> = { ABIERTA: 'Abierta', ATENDIENDO: 'En atención', CERRADA: 'Cerrada' };
const ESTADO_ALERTA_COLOR: Record<EstadoAlerta, { bg: string; fg: string }> = {
  ABIERTA: { bg: '#fed7d7', fg: '#c53030' },
  ATENDIENDO: { bg: '#feebc8', fg: '#b45309' },
  CERRADA: { bg: '#e2e8f0', fg: '#4a5568' },
};

type Filtro = 'TODO' | 'ALERTAS' | 'NOVEDADES' | 'RONDAS' | 'LLEGADAS' | 'FOTO';

type Item =
  | { clave: string; ts: number; tipo: 'reg'; r: RegistroOficina }
  | { clave: string; ts: number; tipo: 'alerta'; a: AlertaGuardia };

/** Minutos entre la hora del celular y la hora en que llegó al servidor (null si alguna no se puede leer). */
function desfaseMin(r: RegistroOficina): number | null {
  const a = Date.parse(r.horaCelular);
  const b = Date.parse(r.recibidoEn);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 60000);
}

const esAlerta = (i: Item) => i.tipo === 'alerta' || i.r.tipo === 'PANICO';

/** Miniatura de 40x40; al pulsarla se abre la vista grande. */
function Foto({ id, cache, onAbrir }: { id: number; cache: React.MutableRefObject<Map<number, string>>; onAbrir: (url: string) => void }) {
  const [url, setUrl] = useState<string | null>(() => cache.current.get(id) ?? null);
  const [fallo, setFallo] = useState(false);
  useEffect(() => {
    if (url) return;
    let vivo = true;
    getFotoRegistro(id)
      .then((blob) => {
        const u = URL.createObjectURL(blob);
        // Si el componente ya se fue, la URL queda en la caché del padre, que la libera al cerrar.
        cache.current.set(id, u);
        if (vivo) setUrl(u);
      })
      .catch(() => { if (vivo) setFallo(true); });
    return () => { vivo = false; };
  }, [id, url, cache]);
  if (fallo) return <span className="bt-thumb bt-thumb--vacia" title="No se pudo cargar la foto" role="img" aria-label="No se pudo cargar la foto"><Camera size={16} /></span>;
  if (!url) return <span className="bt-thumb bt-thumb--vacia" title="Cargando foto…" role="img" aria-label="Cargando foto"><Camera size={16} /></span>;
  return (
    <button type="button" className="bt-thumb" onClick={() => onAbrir(url)} title="Ver la foto en grande" aria-label="Ver la foto en grande">
      <img src={url} alt="Foto del registro" />
    </button>
  );
}

function Mapa({ lat, lng, texto }: { lat: number; lng: number; texto: string }) {
  return (
    <a className="bt-mapa" href={`https://www.google.com/maps?q=${lat},${lng}`} target="_blank" rel="noreferrer" title={texto} aria-label={texto}>
      <MapPin size={16} />
    </a>
  );
}

/** El texto de una fila: hasta 2 líneas; si es largo, un clic lo despliega entero. */
function TextoFila({ children, largo }: { children: React.ReactNode; largo: boolean }) {
  const [abierto, setAbierto] = useState(false);
  return (
    <div
      className={`bt-texto-p${abierto ? '' : ' bt-texto-p--corto'}${largo ? ' bt-texto-p--largo' : ''}`}
      onClick={largo ? () => setAbierto((v) => !v) : undefined}
      title={largo ? (abierto ? 'Pulsa para recoger' : 'Pulsa para ver todo el texto') : undefined}
    >
      {children}
    </div>
  );
}

function FilaAlerta({ a }: { a: AlertaGuardia }) {
  const c = ESTADO_ALERTA_COLOR[a.estado];
  const texto = a.texto ?? '';
  return (
    <li className={`bt-fila bt-fila--alerta${a.estado === 'ABIERTA' ? ' bt-fila--abierta' : ''}`}>
      <span className="bt-hora">{hora(a.creadaEn)}</span>
      <span className="bt-tipo" style={{ color: '#c53030' }} title={TIPO_PANICO_LABEL[a.tipo]}>
        <AlertTriangle size={14} aria-hidden />
        <span>{TIPO_PANICO_LABEL[a.tipo]}</span>
      </span>
      <div className="bt-texto">
        <TextoFila largo={texto.length > 110}>
          <span className="status-badge" style={{ background: c.bg, color: c.fg }}>{ESTADO_ALERTA_LABEL[a.estado]}</span>
          {texto || 'Alerta del botón de pánico'}
        </TextoFila>
        {(a.atendidaPorNombre || a.cerradaPorNombre || a.estado === 'ABIERTA') && (
          <div className="bt-sub">
            {a.atendidaPorNombre && <span>Atendió {a.atendidaPorNombre}{a.atendidaEn ? ` a las ${hora(a.atendidaEn)}` : ''}</span>}
            {a.cerradaPorNombre && <span>Cerró {a.cerradaPorNombre}{a.cerradaEn ? ` a las ${hora(a.cerradaEn)}` : ''}{a.notaCierre ? `: «${a.notaCierre}»` : ''}</span>}
            {!a.atendidaPorNombre && a.estado === 'ABIERTA' && <span className="bt-sub--rojo">Nadie la ha atendido todavía</span>}
          </div>
        )}
        <div className="bt-guardia-sub">{a.guardiaNombre}</div>
      </div>
      <span className="bt-guardia" title={a.guardiaNombre}>{a.guardiaNombre}</span>
      <span className="bt-media">
        {a.latitud != null && a.longitud != null && <Mapa lat={a.latitud} lng={a.longitud} texto="Ver en el mapa" />}
      </span>
    </li>
  );
}

const COLOR_ESTADO_ITEM: Record<ItemChecklist['estado'], { bg: string; fg: string; texto: string }> = {
  OK: { bg: '#c6f6d5', fg: '#276749', texto: 'En orden' },
  FALTA: { bg: '#feebc8', fg: '#b45309', texto: 'Falta' },
  DANADO: { bg: '#fbd38d', fg: '#744210', texto: 'Dañado' },
};

/** La lista de ítems que marcó el guardia en una entrega o recepción de turno (`datos.checklist`), o null. */
function checklistDe(r: RegistroOficina): ItemChecklist[] | null {
  if (r.tipo !== 'ENTREGA_TURNO' && r.tipo !== 'RECEPCION_TURNO') return null;
  const c = r.datos?.checklist;
  if (!Array.isArray(c) || c.length === 0) return null;
  const lista = c.filter((x): x is ItemChecklist => !!x && typeof x === 'object' && typeof (x as ItemChecklist).item === 'string' && typeof (x as ItemChecklist).estado === 'string');
  return lista.length ? lista : null;
}

/** Los ítems de un relevo en chips; los agregados por el guardia traen sus botones «Aceptar en la dotación» / «Descartar». */
function ChipsRelevo({ r, lista, propuestos, ocupado, onResolver }: {
  r: RegistroOficina;
  lista: ItemChecklist[];
  propuestos: ItemPropuesto[];
  ocupado: number | null;
  onResolver: (p: ItemPropuesto, accion: 'aceptar' | 'descartar') => void;
}) {
  const propuestoDe = (it: ItemChecklist) => {
    const mismos = propuestos.filter((p) => p.item.toLowerCase() === it.item.toLowerCase());
    return mismos.find((p) => p.registroId === r.id) ?? mismos[0];
  };
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }} data-testid="relevo-items">
      {lista.map((it) => {
        const c = COLOR_ESTADO_ITEM[it.estado] ?? COLOR_ESTADO_ITEM.OK;
        const p = it.agregado ? propuestoDe(it) : undefined;
        return (
          <span key={it.item} style={{ display: 'inline-flex', flexDirection: 'column', gap: 4, padding: '4px 10px', borderRadius: 14, background: c.bg, color: c.fg, fontSize: '0.78rem', lineHeight: 1.25, border: it.agregado ? `1px dashed ${c.fg}` : '1px solid transparent' }}>
            <span>
              <strong>{it.item}</strong>{it.cantidad != null ? ` ×${it.cantidad}` : ''}
              {' · '}{c.texto}{it.nota ? ` (${it.nota})` : ''}
              {it.ambito === 'CLIENTE' ? ' · de la entidad' : ''}
            </span>
            {it.agregado && (
              <span style={{ display: 'inline-flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                <em>Agregado por el guardia</em>
                {p?.estado === 'PENDIENTE' && (
                  <>
                    <button type="button" className="btn-secondary" style={{ padding: '2px 8px', fontSize: '0.74rem', height: 'auto', minHeight: 0 }} disabled={ocupado === p.id} data-testid="item-aceptar" onClick={() => onResolver(p, 'aceptar')}>
                      <Check size={12} /> Aceptar en la dotación
                    </button>
                    <button type="button" className="btn-secondary" style={{ padding: '2px 8px', fontSize: '0.74rem', height: 'auto', minHeight: 0 }} disabled={ocupado === p.id} data-testid="item-descartar" onClick={() => onResolver(p, 'descartar')}>
                      <X size={12} /> Descartar
                    </button>
                  </>
                )}
                {p?.estado === 'ACEPTADO' && <strong data-testid="item-aceptado">Aceptado en la dotación{p.resueltoPorNombre ? ` · ${p.resueltoPorNombre}` : ''}</strong>}
                {p?.estado === 'DESCARTADO' && <strong data-testid="item-descartado">Descartado{p.resueltoPorNombre ? ` · ${p.resueltoPorNombre}` : ''}</strong>}
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
}

function FilaRegistro({ r, cache, onAbrir, propuestos, ocupado, onResolver }: {
  r: RegistroOficina;
  cache: React.MutableRefObject<Map<number, string>>;
  onAbrir: (url: string) => void;
  propuestos: ItemPropuesto[];
  ocupado: number | null;
  onResolver: (p: ItemPropuesto, accion: 'aceptar' | 'descartar') => void;
}) {
  const [verItems, setVerItems] = useState(false);
  const color = r.urgente ? '#c53030' : COLOR_TIPO[r.tipo] ?? '#4a5568';
  const desfase = desfaseMin(r);
  const etiqueta = TIPO_REGISTRO_LABEL[r.tipo];
  const categoria = r.categoria && r.tipo === 'NOVEDAD' ? CATEGORIA_NOVEDAD_LABEL[r.categoria] : '';
  // Una sola línea de texto: el resumen del servidor repite el tipo («Ronda · Puerta: …») que ya está en su columna.
  let texto = r.texto || r.resumen || '';
  let aparte = '';
  if (r.resumen && r.tipo !== 'NOVEDAD') {
    const sinTipo = (r.resumen.startsWith(etiqueta) ? r.resumen.slice(etiqueta.length).replace(/^[\s·:]+/, '') : r.resumen) || r.resumen;
    if (!r.texto || sinTipo.includes(r.texto)) texto = sinTipo;
    else if (sinTipo !== r.texto) aparte = sinTipo;
  }
  // El texto que solo repite el tipo («Recibió el turno» bajo «Recibió el turno») no aporta: va un guion gris.
  const repiteTipo = !categoria && texto.trim().replace(/[.\s]+$/, '').toLowerCase() === etiqueta.toLowerCase();
  const esPanico = r.tipo === 'PANICO';
  const relevo = checklistDe(r);
  const conProblemas = !!relevo?.some((x) => x.estado !== 'OK');
  const pendientesDeAceptar = !!relevo?.some((x) => x.agregado && propuestos.some((p) => p.estado === 'PENDIENTE' && p.item.toLowerCase() === x.item.toLowerCase()));
  return (
    <li className={`bt-fila${esPanico ? ' bt-fila--alerta' : ''}`}>
      <span className="bt-hora">{r.hora}</span>
      <span className="bt-tipo" style={{ color }} title={etiqueta}>
        {esPanico ? <AlertTriangle size={14} aria-hidden /> : <span className="bt-punto" style={{ background: color }} aria-hidden />}
        <span>{etiqueta}</span>
      </span>
      <div className="bt-texto">
        {relevo ? (
          <>
            <TextoFila largo={(r.texto ?? '').length > 110}>
              <span data-testid="relevo-resumen" style={{ color: conProblemas ? '#b45309' : '#276749', fontWeight: 700 }}>{r.texto || (conProblemas ? 'Con novedades' : 'En orden')}</span>
            </TextoFila>
            <button type="button" className="btn-secondary" style={{ padding: '2px 10px', fontSize: '0.76rem', height: 'auto', minHeight: 0, marginTop: 4 }} aria-expanded={verItems} data-testid="relevo-ver-items" onClick={() => setVerItems((v) => !v)}>
              {verItems ? <ChevronUp size={13} /> : <ChevronDown size={13} />} {verItems ? 'Ocultar ítems' : `Ver los ${relevo.length} ítems`}
              {pendientesDeAceptar && !verItems ? ' · hay uno por aceptar' : ''}
            </button>
            {(verItems || pendientesDeAceptar) && <ChipsRelevo r={r} lista={relevo} propuestos={propuestos} ocupado={ocupado} onResolver={(p, accion) => { setVerItems(true); onResolver(p, accion); }} />}
          </>
        ) : (
          <TextoFila largo={texto.length + categoria.length > 110}>
            {r.urgente && <span className="status-badge" style={{ background: '#fed7d7', color: '#c53030' }}>Urgente</span>}
            {categoria && <span className="bt-cat">{categoria}</span>}
            {repiteTipo ? <span style={{ color: '#a0aec0' }} aria-label="Sin más detalle">—</span> : texto}
          </TextoFila>
        )}
        {(!relevo && aparte || (desfase != null && Math.abs(desfase) > 5)) && (
          <div className="bt-sub">
            {!relevo && aparte && <span>{aparte}</span>}
            {desfase != null && Math.abs(desfase) > 5 && (
              <span className="bt-sub--ambar" title="Se registró sin señal y se envió después, o el reloj del celular está corrido">
                <Clock size={11} style={{ verticalAlign: '-1px' }} /> Hora del celular {hora(r.horaCelular)} · recibido {hora(r.recibidoEn)}
              </span>
            )}
          </div>
        )}
        <div className="bt-guardia-sub">{r.guardiaNombre}</div>
      </div>
      <span className="bt-guardia" title={r.guardiaNombre}>{r.guardiaNombre}</span>
      <span className="bt-media">
        {r.latitud != null && r.longitud != null && (
          <Mapa lat={r.latitud} lng={r.longitud} texto={r.distanciaM != null ? `Ver en el mapa (a ${r.distanciaM} m del puesto)` : 'Ver en el mapa'} />
        )}
        {r.conFoto && <Foto id={r.id} cache={cache} onAbrir={onAbrir} />}
      </span>
    </li>
  );
}

/**
 * Lo que registraron los guardias en un puesto un día, desde la app del guardia: una franja-resumen, las alertas abiertas
 * destacadas y una línea de tiempo compacta (una fila por registro; las alertas de pánico son filas con borde rojo).
 * Se usa en «Bitácora del día» (Resumen › Hoy) y en el detalle de una bitácora que armó la app. Las fotos se piden una
 * vez y se liberan al cerrar.
 */
export default function BitacoraAppLinea({ puestoId, fecha, refrescarCadaMs, onCargada, recientePrimero }: {
  puestoId: number;
  fecha: string;
  /** Si se pasa, vuelve a pedir la bitácora cada tantos ms (p. ej. hoy, cada 60 s). */
  refrescarCadaMs?: number;
  onCargada?: (b: BitacoraAppDelDia) => void;
  /** Lo más reciente arriba (el modal «Bitácora del día»). Por defecto, en el orden del turno. */
  recientePrimero?: boolean;
}) {
  const [datos, setDatos] = useState<BitacoraAppDelDia | null>(null);
  const [error, setError] = useState('');
  const [grande, setGrande] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('TODO');
  const [propuestos, setPropuestos] = useState<ItemPropuesto[]>([]);
  const [ocupado, setOcupado] = useState<number | null>(null);
  const fotos = useRef<Map<number, string>>(new Map());
  const errorRef = useRef<HTMLDivElement>(null);
  const pedido = useRef(0);
  const onCargadaRef = useRef(onCargada);
  onCargadaRef.current = onCargada;

  const cargar = useCallback(() => {
    const mio = ++pedido.current;
    getBitacoraApp(puestoId, fecha)
      .then((d) => { if (mio === pedido.current) { setDatos(d); setError(''); onCargadaRef.current?.(d); } })
      .catch((err) => { if (mio === pedido.current) setError(mensajeError(err, 'No se pudo cargar lo que registraron los guardias.')); });
    // Lo que los guardias agregaron a la lista de relevo (sin esto la bitácora se ve igual, solo sin los botones).
    getItemsPropuestos(puestoId).then((p) => { if (mio === pedido.current) setPropuestos(p); }).catch(() => undefined);
  }, [puestoId, fecha]);

  const resolver = (p: ItemPropuesto, accion: 'aceptar' | 'descartar') => {
    setOcupado(p.id);
    setError('');
    (accion === 'aceptar' ? aceptarItemPropuesto(p.id) : descartarItemPropuesto(p.id))
      .then((nuevo) => setPropuestos((lista) => lista.map((x) => (x.id === nuevo.id ? nuevo : x))))
      .catch((err) => {
        setError(mensajeError(err, accion === 'aceptar' ? 'No se pudo aceptar el ítem en la dotación.' : 'No se pudo descartar el ítem.'));
        getItemsPropuestos(puestoId).then(setPropuestos).catch(() => undefined);
      })
      .finally(() => setOcupado(null));
  };

  useEffect(cargar, [cargar]);
  useEffect(() => {
    if (!refrescarCadaMs) return;
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') cargar(); }, refrescarCadaMs);
    return () => window.clearInterval(t);
  }, [cargar, refrescarCadaMs]);
  // Las fotos se liberan al cerrar.
  useEffect(() => {
    const mapa = fotos.current;
    return () => { mapa.forEach((u) => URL.revokeObjectURL(u)); mapa.clear(); };
  }, []);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  if (!datos) {
    return error ? <div ref={errorRef} className="form-error">{error}</div> : <div className="loading-state">Cargando lo que registraron los guardias…</div>;
  }

  // Los registros «Pánico» que ya salen como alerta (mismo guardia, misma hora) no se repiten.
  const sinRepetir = datos.registros.filter((r) => {
    if (r.tipo !== 'PANICO' || r.conFoto) return true;
    const t = Date.parse(r.horaCelular);
    return !datos.alertas.some((a) => a.guardiaNombre === r.guardiaNombre && Math.abs(Date.parse(a.creadaEn) - t) < 5 * 60000);
  });
  const items: Item[] = [
    ...sinRepetir.map((r): Item => ({ clave: `r${r.id}`, ts: Date.parse(r.horaCelular), tipo: 'reg', r })),
    ...datos.alertas.map((a): Item => ({ clave: `a${a.id}`, ts: Date.parse(a.creadaEn), tipo: 'alerta', a })),
  ].sort((x, y) => (recientePrimero ? y.ts - x.ts : x.ts - y.ts));

  const cuenta = (t: TipoRegistroGuardia) => sinRepetir.filter((r) => r.tipo === t).length;
  const abiertas = datos.alertas.filter((a) => a.estado === 'ABIERTA');
  const nAlertas = items.filter(esAlerta).length;
  const nFotos = sinRepetir.filter((r) => r.conFoto).length;
  const nTurno = cuenta('LLEGADA') + cuenta('SALIDA');

  const coincide = (i: Item): boolean => {
    switch (filtro) {
      case 'ALERTAS': return esAlerta(i);
      case 'NOVEDADES': return i.tipo === 'reg' && i.r.tipo === 'NOVEDAD';
      case 'RONDAS': return i.tipo === 'reg' && i.r.tipo === 'RONDA';
      case 'LLEGADAS': return i.tipo === 'reg' && (i.r.tipo === 'LLEGADA' || i.r.tipo === 'SALIDA');
      case 'FOTO': return i.tipo === 'reg' && i.r.conFoto;
      default: return true;
    }
  };
  const visibles = items.filter(coincide);

  const chips: { id: Filtro; texto: string; n: number }[] = [
    { id: 'TODO', texto: 'Todo', n: items.length },
    { id: 'ALERTAS', texto: 'Alertas', n: nAlertas },
    { id: 'NOVEDADES', texto: 'Novedades', n: cuenta('NOVEDAD') },
    { id: 'RONDAS', texto: 'Rondas', n: cuenta('RONDA') },
    { id: 'LLEGADAS', texto: 'Llegadas y salidas', n: nTurno },
    { id: 'FOTO', texto: 'Con foto', n: nFotos },
  ];

  return (
    <div className="bt-linea">
      {error && <div ref={errorRef} className="form-error">{error}</div>}

      {items.length === 0 ? (
        <div className="empty-state">Ningún guardia registró nada este día desde la app.</div>
      ) : (
        <>
          <div className="bt-resumen" role="group" aria-label="Resumen del turno">
            <span className="bt-resumen-item">Llegadas<b>{cuenta('LLEGADA')}</b></span>
            <span className="bt-resumen-item">Salidas<b>{cuenta('SALIDA')}</b></span>
            <span className="bt-resumen-item">Novedades<b>{cuenta('NOVEDAD')}</b></span>
            <span className="bt-resumen-item">Rondas<b>{cuenta('RONDA')}</b></span>
            <span className={`bt-resumen-item${abiertas.length > 0 ? ' bt-resumen-item--alerta' : ''}`}>
              Alertas<b>{nAlertas}</b>
              {nAlertas > 0 && (abiertas.length > 0
                ? <small>({abiertas.length} {abiertas.length === 1 ? 'abierta' : 'abiertas'})</small>
                : <small className="bt-resumen-gris">(todas cerradas)</small>)}
            </span>
            <span className="bt-resumen-item">Fotos<b>{nFotos}</b></span>
          </div>

          {abiertas.length > 0 && (
            <div className="bt-abiertas" role="alert">
              <AlertTriangle size={16} aria-hidden />
              <strong>{abiertas.length === 1 ? '1 alerta abierta' : `${abiertas.length} alertas abiertas`}</strong>
              {abiertas.map((a) => (
                <span key={a.id}>{TIPO_PANICO_LABEL[a.tipo]} · {hora(a.creadaEn)} · {a.guardiaNombre}</span>
              ))}
            </div>
          )}

          <div className="bt-chips" role="group" aria-label="Filtrar la línea de tiempo">
            {chips.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`bt-chip${filtro === c.id ? ' bt-chip--on' : ''}`}
                aria-pressed={filtro === c.id}
                disabled={c.n === 0 && c.id !== 'TODO'}
                onClick={() => setFiltro(filtro === c.id ? 'TODO' : c.id)}
              >
                {c.texto} <small>{c.n}</small>
              </button>
            ))}
            {recientePrimero && <span className="bt-orden-nota">Lo más reciente arriba</span>}
          </div>

          {visibles.length === 0 ? (
            <div className="empty-state">Nada de este tipo en el turno.</div>
          ) : (
            <ol className="bt-lista">
              {visibles.map((i) => (i.tipo === 'alerta'
                ? <FilaAlerta key={i.clave} a={i.a} />
                : <FilaRegistro key={i.clave} r={i.r} cache={fotos} onAbrir={setGrande} propuestos={propuestos} ocupado={ocupado} onResolver={resolver} />))}
            </ol>
          )}
        </>
      )}

      {grande && (
        <div className="modal-overlay bt-visor" onClick={() => setGrande(null)}>
          <img src={grande} alt="Foto del registro" />
        </div>
      )}
    </div>
  );
}
