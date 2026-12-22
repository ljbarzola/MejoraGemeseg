import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight, MapPin } from 'lucide-react';
import { getCampoDeViaje } from '../../services/custodia.service';
import {
  ETIQUETA_MOMENTO_FOTO, etiquetaNovedad,
  type CampoDeViaje, type EventoRecorrido, type FotoRecorrido, type ObservacionCustodio, type SelloRecorrido,
} from '../../types/custodiaCampo';
import { fechaHoraEC, horaEC, urlMapa } from '../../utils/formatoCampo';
import { FirmaAutenticada, FotoAutenticada } from './FotoAutenticada';
import MapaRecorrido from './MapaRecorrido';
import { ETIQUETA_FASE_FOTO, FASES_FOTO, faseDeFoto } from '../../utils/fasesFotos';

const titulo: CSSProperties = { fontSize: '0.78rem', fontWeight: 700, color: '#1e3a5f', marginBottom: 8, textTransform: 'uppercase' };
const caja: CSSProperties = { padding: 12, background: '#f8fafc', borderRadius: 10 };
// Dentro de cada tanda (salida, ruta o llegada) las fotos van por tipo y luego por hora.
const ORDEN_MOMENTOS = ['SALIDA', 'CARGA', 'SELLO', 'PUNTO', 'MARCACION', 'NOVEDAD', 'LIBRE', 'LLEGADA'];

/** Marca de una foto que el custodio subió de la galería de su celular (no la tomó en ese momento). */
function EtiquetaGaleria() {
  return (
    <span style={{ display: 'inline-block', padding: '0 6px', borderRadius: 999, background: '#e0e7ff', color: '#3730a3', fontSize: '0.66rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
      De la galería
    </span>
  );
}

/** `datos` de un evento (lo que el servidor guarda aparte: «¿intacta?» en las marcaciones, motivo y permiso en las paradas). */
function datosDe(e: EventoRecorrido): Record<string, unknown> {
  const d = (e as { datos?: unknown }).datos;
  return d && typeof d === 'object' ? (d as Record<string, unknown>) : {};
}
/** Una parada del custodio llega como novedad de tipo PARADA. */
const esParada = (e: EventoRecorrido) => e.tipo === 'NOVEDAD' && (e.novedadTipo as string | null | undefined) === 'PARADA';
const esMarcacion = (e: EventoRecorrido) => (e.tipo as string) === 'MARCACION';

function describirEvento(e: EventoRecorrido): { titulo: string; detalle: string } {
  if (esMarcacion(e)) return { titulo: 'Marcación', detalle: e.texto ?? '' };
  if (esParada(e)) {
    const motivo = typeof datosDe(e).motivo === 'string' ? (datosDe(e).motivo as string) : '';
    return { titulo: motivo ? `Parada: ${motivo}` : 'Parada', detalle: e.texto ?? '' };
  }
  switch (e.tipo) {
    case 'SALIDA': return { titulo: 'Salida', detalle: e.texto ?? '' };
    case 'LLEGADA': return { titulo: 'Llegada', detalle: e.texto ?? '' };
    case 'PUNTO': return e.puntoNombre
      ? { titulo: e.puntoNombre, detalle: e.texto ?? '' }
      : { titulo: 'Punto no previsto', detalle: e.texto ?? '' };
    default: return { titulo: `Novedad: ${etiquetaNovedad(e.novedadTipo)}`, detalle: e.texto ?? '' };
  }
}

const COLOR_EVENTO: Record<string, string> = { SALIDA: '#3b82f6', PUNTO: '#718096', NOVEDAD: '#dd6b20', LLEGADA: '#22c55e', MARCACION: '#22c55e' };

/** Chip pequeño de la línea de tiempo: «Carga intacta», «Parada autorizada»… */
function Chip({ texto, bueno }: { texto: string; bueno: boolean }) {
  return (
    <span style={{ display: 'inline-block', marginLeft: 6, padding: '0 7px', borderRadius: 999, fontSize: '0.68rem', fontWeight: 700, verticalAlign: 'middle', background: bueno ? '#dcfce7' : '#fed7d7', color: bueno ? '#14532d' : '#9b2c2c' }}>
      {texto}
    </span>
  );
}

/** Lo que dice de más un evento de marcación o de parada (sus datos propios). */
function ChipsEvento({ e }: { e: EventoRecorrido }) {
  if (esMarcacion(e)) {
    const intacta = datosDe(e).intacta;
    if (typeof intacta !== 'boolean') return null;
    return <Chip texto={intacta ? 'Carga y sellos intactos: Sí' : 'Carga y sellos intactos: No'} bueno={intacta} />;
  }
  if (esParada(e)) {
    const autorizada = datosDe(e).autorizada;
    if (typeof autorizada !== 'boolean') return null;
    return <Chip texto={autorizada ? 'Autorizada' : 'No autorizada'} bueno={autorizada} />;
  }
  return null;
}

/** Línea de tiempo: salida, puntos, novedades y llegada, con la hora, quién lo marcó y dónde. */
function LineaDeTiempo({ eventos }: { eventos: EventoRecorrido[] }) {
  const orden = useMemo(() => [...eventos].sort((a, b) => new Date(a.ocurridoEn).getTime() - new Date(b.ocurridoEn).getTime()), [eventos]);
  if (!orden.length) return <div style={{ fontSize: '0.84rem', color: '#a0aec0' }}>Todavía no hay marcas del celular.</div>;
  return (
    <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {orden.map((e, i) => {
        const d = describirEvento(e);
        const color = esParada(e) && datosDe(e).autorizada === false ? '#ff6f61'
          : esMarcacion(e) && datosDe(e).intacta === false ? '#e53e3e'
          : COLOR_EVENTO[e.tipo] ?? '#718096';
        return (
          <li key={e.id ?? e.clientUuid ?? i} style={{ display: 'flex', gap: 12, paddingBottom: 12 }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <span style={{ width: 12, height: 12, borderRadius: '50%', background: color, marginTop: 4 }} />
              {i < orden.length - 1 && <span style={{ flex: 1, width: 2, background: '#e2e8f0', marginTop: 2 }} />}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '0.86rem', fontWeight: 700 }}>
                {horaEC(e.ocurridoEn)} <span style={{ color }}>· {d.titulo}</span><ChipsEvento e={e} />
              </div>
              {d.detalle && <div style={{ fontSize: '0.82rem', color: '#4a5568', whiteSpace: 'pre-wrap' }}>{d.detalle}</div>}
              <div style={{ fontSize: '0.74rem', color: '#718096', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <span>{fechaHoraEC(e.ocurridoEn)}</span>
                {e.autorNombre && <span>Marcó: {e.autorNombre}</span>}
                {typeof e.lat === 'number' && typeof e.lng === 'number' && (
                  <a href={urlMapa(e.lat, e.lng)} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 3, color: '#2b6cb0' }}>
                    <MapPin size={12} /> Ver en mapa
                  </a>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function pie(f: FotoRecorrido): string {
  return [f.etiqueta, f.puntoNombre, f.comentario].filter(Boolean).join(' · ');
}

/** La foto grande, con anterior/siguiente (también con las flechas del teclado). */
function Visor({ fotos, indice, onCambiar, onClose }: { fotos: FotoRecorrido[]; indice: number; onCambiar: (i: number) => void; onClose: () => void }) {
  const f = fotos[indice];
  const ir = useCallback((d: number) => {
    const n = fotos.length;
    onCambiar((indice + d + n) % n);
  }, [fotos.length, indice, onCambiar]);

  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      else if (e.key === 'ArrowLeft') ir(-1);
      else if (e.key === 'ArrowRight') ir(1);
    };
    window.addEventListener('keydown', alTeclear, true);
    return () => window.removeEventListener('keydown', alTeclear, true);
  }, [ir, onClose]);

  if (!f) return null;
  return (
    <div className="modal-overlay" style={{ zIndex: 1200, background: 'rgba(0,0,0,0.82)' }} onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label="Foto del recorrido" onClick={(e) => e.stopPropagation()}
        style={{ position: 'relative', width: 'min(92vw, 980px)', display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#fff' }}>
          <span style={{ fontSize: '0.86rem' }}>{indice + 1} de {fotos.length} · {ETIQUETA_MOMENTO_FOTO[f.momento] ?? f.momento}</span>
          <button type="button" className="modal-close" style={{ color: '#fff' }} onClick={onClose} aria-label="Cerrar">✕</button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button type="button" className="btn-secondary icon-btn" onClick={() => ir(-1)} disabled={fotos.length < 2} aria-label="Foto anterior"><ChevronLeft size={18} /></button>
          <div style={{ flex: 1, minWidth: 0, display: 'flex', justifyContent: 'center' }}>
            <FotoAutenticada fotoId={f.id} miniatura={false} borrada={f.borrada} alt={pie(f) || 'Foto del recorrido'}
              style={{ maxWidth: '100%', maxHeight: '72vh', width: '100%', height: '72vh', borderRadius: 8 }} />
          </div>
          <button type="button" className="btn-secondary icon-btn" onClick={() => ir(1)} disabled={fotos.length < 2} aria-label="Foto siguiente"><ChevronRight size={18} /></button>
        </div>
        <div style={{ color: '#fff', fontSize: '0.84rem', textAlign: 'center' }}>
          {pie(f) && <div style={{ fontWeight: 600 }}>{pie(f)}</div>}
          <div style={{ opacity: 0.85 }}>
            {f.origen === 'GALERIA' ? 'De la galería · ' : ''}{fechaHoraEC(f.tomadaEn)}{f.autorNombre ? ` · ${f.autorNombre}` : ''}
            {typeof f.lat === 'number' && typeof f.lng === 'number' && (
              <> · <a href={urlMapa(f.lat, f.lng)} target="_blank" rel="noopener noreferrer" style={{ color: '#90cdf4' }}>Ver en mapa</a></>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Fotos({ fotos, eventos }: { fotos: FotoRecorrido[]; eventos: EventoRecorrido[] }) {
  const [abierta, setAbierta] = useState<number | null>(null);
  // M-090: tres tandas, salida / ruta / llegada. El visor recorre las fotos en el mismo orden en que se ven.
  const salidaEn = eventos.find((e) => e.tipo === 'SALIDA')?.ocurridoEn ?? null;
  const llegadaEn = eventos.find((e) => e.tipo === 'LLEGADA')?.ocurridoEn ?? null;
  const ordenadas = useMemo(() => {
    const rango = (m: string) => { const i = ORDEN_MOMENTOS.indexOf(m); return i < 0 ? 99 : i; };
    const fase = (f: FotoRecorrido) => FASES_FOTO.indexOf(faseDeFoto(f.momento, f.tomadaEn, salidaEn, llegadaEn));
    return [...fotos].sort((a, b) => fase(a) - fase(b) || rango(a.momento) - rango(b.momento) || new Date(a.tomadaEn).getTime() - new Date(b.tomadaEn).getTime());
  }, [fotos, salidaEn, llegadaEn]);
  const grupos = useMemo(() => {
    const m = new Map<string, { foto: FotoRecorrido; i: number }[]>();
    ordenadas.forEach((foto, i) => {
      const clave = faseDeFoto(foto.momento, foto.tomadaEn, salidaEn, llegadaEn);
      const l = m.get(clave) ?? [];
      l.push({ foto, i });
      m.set(clave, l);
    });
    return Array.from(m.entries());
  }, [ordenadas, salidaEn, llegadaEn]);

  if (!fotos.length) return <div style={{ fontSize: '0.84rem', color: '#a0aec0' }}>Todavía no hay fotos.</div>;
  return (
    <>
      {grupos.map(([momento, lista]) => (
        <div key={momento} style={{ marginBottom: 12 }}>
          <div style={{ fontSize: '0.74rem', fontWeight: 700, color: '#718096', marginBottom: 6 }}>{ETIQUETA_FASE_FOTO[momento as keyof typeof ETIQUETA_FASE_FOTO] ?? momento} ({lista.length})</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: 8 }}>
            {lista.map(({ foto, i }) => (
              <button key={foto.id} type="button" onClick={() => setAbierta(i)}
                style={{ padding: 0, border: '1px solid #e2e8f0', borderRadius: 8, background: '#fff', cursor: 'pointer', overflow: 'hidden', textAlign: 'left' }}
                aria-label={`Abrir foto: ${pie(foto) || ETIQUETA_MOMENTO_FOTO[foto.momento]}`}>
                <FotoAutenticada fotoId={foto.id} miniatura borrada={foto.borrada} alt={pie(foto) || 'Foto'} style={{ width: '100%', height: 90, display: 'block' }} />
                <div style={{ padding: '4px 6px', fontSize: '0.7rem', color: '#4a5568', lineHeight: 1.3 }}>
                  <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{foto.etiqueta || foto.puntoNombre || ETIQUETA_MOMENTO_FOTO[foto.momento]}</div>
                  <div style={{ color: '#718096' }}>{horaEC(foto.tomadaEn)}</div>
                  {foto.comentario && <div style={{ color: '#4a5568', overflowWrap: 'anywhere', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }} title={foto.comentario}>{foto.comentario}</div>}
                  {foto.origen === 'GALERIA' && <EtiquetaGaleria />}
                </div>
              </button>
            ))}
          </div>
        </div>
      ))}
      {abierta !== null && <Visor fotos={ordenadas} indice={abierta} onCambiar={setAbierta} onClose={() => setAbierta(null)} />}
    </>
  );
}

const ESTADO_SELLO: Record<string, { texto: string; color: string; fondo: string }> = {
  POR_CONFIRMAR: { texto: 'Por confirmar', color: '#78350f', fondo: '#fef3c7' },
  CONFIRMADO: { texto: 'Confirmado en campo', color: '#14532d', fondo: '#dcfce7' },
  CORREGIDO: { texto: 'Corregido en campo', color: '#14532d', fondo: '#dcfce7' },
  CUSTODIO: { texto: 'Anotado en campo', color: '#1e3a5f', fondo: '#e0e7ff' },
};

/** Todos los sellos del viaje, los de la oficina y los que anotó el custodio, con su estado y la foto si la hay. */
function Sellos({ sellos, contenedores }: { sellos: SelloRecorrido[]; contenedores: { numero?: string }[] }) {
  if (!sellos.length) return <div style={{ fontSize: '0.84rem', color: '#a0aec0' }}>Todavía no hay sellos.</div>;
  const donde = (n: number | null) => (n === null ? (contenedores.length ? 'Todo el viaje' : '') : `Contenedor ${n + 1}${contenedores[n]?.numero ? ` · ${contenedores[n].numero}` : ''}`);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
      {sellos.map((s) => {
        const e = ESTADO_SELLO[s.estado] ?? ESTADO_SELLO.CUSTODIO;
        return (
          <div key={s.id} style={{ display: 'flex', gap: 10, padding: 10, background: '#fff', borderRadius: 8, border: '1px solid #e2e8f0' }}>
            {s.fotoId !== null && (
              <FotoAutenticada fotoId={s.fotoId} miniatura borrada={s.fotoBorrada} alt={`Foto del sello ${s.tipo} ${s.numero}`.trim()} style={{ width: 64, height: 64, borderRadius: 6, flex: 'none' }} />
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '0.7rem', color: '#718096', fontWeight: 700, textTransform: 'uppercase' }}>{s.tipo}</div>
              <div style={{ fontSize: '0.92rem', fontWeight: 700, overflowWrap: 'anywhere', ...(s.numero ? {} : { color: '#a0aec0', fontWeight: 500 }) }}>{s.numero || 'Sin número'}</div>
              {donde(s.contenedor) && <div style={{ fontSize: '0.76rem', color: '#4a5568' }}>{donde(s.contenedor)}</div>}
              <span style={{ display: 'inline-block', marginTop: 3, padding: '0 7px', borderRadius: 999, background: e.fondo, color: e.color, fontSize: '0.68rem', fontWeight: 700 }}>{e.texto}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Quién cambió qué y cuándo en los datos de la guía del cliente (oficina o celular). */
function CambiosGuia({ cambios }: { cambios: NonNullable<CampoDeViaje['cambiosGuia']> }) {
  const val = (v: string | null) => (v && v.trim() ? v : '—');
  return (
    <div style={{ display: 'grid', gap: 6 }}>
      {cambios.map((c) => (
        <div key={c.id} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'baseline', padding: '8px 10px', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, fontSize: '0.84rem' }}>
          <strong style={{ color: '#1e3a5f' }}>{c.campo}</strong>
          <span><s style={{ color: '#a0aec0' }}>{val(c.antes)}</s> → <strong>{val(c.despues)}</strong></span>
          <span style={{ marginLeft: 'auto', color: '#718096', fontSize: '0.76rem' }}>
            {c.autorNombre || 'Sin nombre'} · {c.origen === 'CAMPO' ? 'desde el celular' : 'desde la oficina'} · {fechaHoraEC(c.cambiadoEn)}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Quién firma por el equipo: el chofer o el custodio que va a cargo (el cargo lo pone el servidor). */
const quien = (cargo?: string | null) => (cargo?.startsWith('Chofer') ? 'Chofer a cargo' : 'Custodio a cargo');

function Firmas({ firmas, sinFirmaMotivo }: { firmas: CampoDeViaje['firmas']; sinFirmaMotivo?: string | null }) {
  if (!firmas.length && !sinFirmaMotivo) return <div style={{ fontSize: '0.84rem', color: '#a0aec0' }}>Todavía no hay firmas.</div>;
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
      {sinFirmaMotivo && !firmas.some((f) => f.momento === 'LLEGADA') && (
        <div style={{ padding: 10, background: '#fffaf0', borderRadius: 8, border: '1px solid #fbd38d' }} role="status">
          <div style={{ fontSize: '0.7rem', color: '#975a16', fontWeight: 700, textTransform: 'uppercase' }}>Recepción en destino</div>
          <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>El cliente no firmó</div>
          <div style={{ fontSize: '0.78rem', color: '#4a5568', overflowWrap: 'anywhere' }}>Motivo: {sinFirmaMotivo}</div>
        </div>
      )}
      {firmas.map((f) => (
        <div key={f.id} style={{ padding: 10, background: '#fff', borderRadius: 8, border: '1px solid #e2e8f0' }}>
          <div style={{ fontSize: '0.7rem', color: '#718096', fontWeight: 700, textTransform: 'uppercase' }}>
            {f.momento === 'SALIDA' ? 'Entrega en origen' : f.momento === 'LLEGADA' ? 'Recepción en destino' : f.momento === 'EQUIPO:SALIDA' ? `${quien(f.cargo)}, al salir` : `${quien(f.cargo)}, al llegar`}
          </div>
          <FirmaAutenticada firmaId={f.id} alt={`Firma de ${f.nombre}`} style={{ width: '100%', height: 90, background: '#fff', borderBottom: '1px solid #cbd5e0' }} />
          <div style={{ fontSize: '0.84rem', fontWeight: 600, marginTop: 4, overflowWrap: 'anywhere' }}>{f.nombre}{f.cargo ? ` · ${f.cargo}` : ''}</div>
          <div style={{ fontSize: '0.74rem', color: '#718096' }}>
            {f.cedula ? `${f.cedula} · ` : ''}{fechaHoraEC(f.firmadaEn)}{f.autorNombre ? ` · registrada por ${f.autorNombre}` : ''}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Lo que el celular del viaje fue registrando (Fase 2): «Recorrido», «Fotos» y «Firmas». Mientras el viaje está
 * EN CAMINO se actualiza solo cada 30 s si la pestaña está a la vista.
 */
export default function RecorridoCampo({ custodiaId, estado, esperaCampo, conSellos, contenedores = [], onObservaciones, sinFirmaMotivo }: {
  /** Si el viaje se cerró sin la firma del cliente: su motivo (la sección «Firmas» lo dice en vez de quedar vacía). */
  sinFirmaMotivo?: string | null;
  custodiaId: number;
  estado: string;
  /** El viaje todavía no llegó: se muestra aunque el custodio no haya registrado nada. */
  esperaCampo: boolean;
  /** Los sellos son de los contenedores: solo hay sección en viajes de Puerto (o si ya hay sellos guardados). */
  conSellos: boolean;
  /** Los contenedores del viaje, para decir a cuál va cada sello. */
  contenedores?: { numero?: string }[];
  /** Entrega las observaciones del custodio cada vez que se leen (el detalle las muestra arriba). */
  onObservaciones?: (lista: ObservacionCustodio[]) => void;
}) {
  const [datos, setDatos] = useState<CampoDeViaje | null>(null);
  const [error, setError] = useState(false);
  const avisarObs = useRef(onObservaciones);
  avisarObs.current = onObservaciones;

  const cargar = useCallback(() => {
    getCampoDeViaje(custodiaId)
      .then((d) => { setDatos(d); setError(false); avisarObs.current?.(d.observaciones ?? []); })
      .catch(() => setError(true));
  }, [custodiaId]);

  useEffect(() => { setDatos(null); cargar(); }, [cargar]);

  useEffect(() => {
    if (estado !== 'EN_CAMINO') return;
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') cargar(); }, 30_000);
    return () => window.clearInterval(t);
  }, [estado, cargar]);

  const hayDatos = !!datos && ((datos.cambiosGuia ?? []).length > 0 || datos.eventos.length > 0 || datos.fotos.length > 0 || datos.firmas.length > 0 || (datos.sellos ?? []).length > 0);
  if (!datos) return error ? <div style={{ fontSize: '0.8rem', color: '#a0aec0' }}>No se pudo cargar el recorrido del celular.</div> : null;
  // Un viaje sin celular y sin nada registrado no necesita estas secciones.
  if (!hayDatos && !esperaCampo) return null;

  return (
    <>
      {(esperaCampo || hayDatos) && (
        <div style={caja}>
          <div style={titulo}>Mapa del recorrido{estado === 'EN_CAMINO' ? ' · se actualiza solo' : ''}</div>
          <MapaRecorrido custodiaId={custodiaId} estado={estado} />
        </div>
      )}
      <div style={caja}>
        <div style={titulo}>Recorrido{estado === 'EN_CAMINO' ? ' · se actualiza solo' : ''}</div>
        <LineaDeTiempo eventos={datos.eventos} />
      </div>
      <div style={caja}>
        <div style={titulo}>Fotos ({datos.fotos.length})</div>
        <Fotos fotos={datos.fotos} eventos={datos.eventos} />
      </div>
      {((datos.sellos ?? []).length > 0 || (esperaCampo && conSellos)) && (
        <div style={caja}>
          <div style={titulo}>Sellos ({(datos.sellos ?? []).length})</div>
          <Sellos sellos={datos.sellos ?? []} contenedores={contenedores} />
        </div>
      )}
      <div style={caja}>
        <div style={titulo}>Firmas</div>
        <Firmas firmas={datos.firmas} sinFirmaMotivo={sinFirmaMotivo} />
      </div>
      {(datos.cambiosGuia ?? []).length > 0 && (
        <div style={caja}>
          <div style={titulo}>Cambios en los datos de la guía del cliente ({datos.cambiosGuia!.length})</div>
          <CambiosGuia cambios={datos.cambiosGuia!} />
        </div>
      )}
    </>
  );
}
