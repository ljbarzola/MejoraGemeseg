import { useEffect, useRef, useState } from 'react';
import { Camera, Image as ImageIcon, MapPin, Truck, X } from 'lucide-react';
import ColumnFilter, { ChipsFiltros, FilaSinResultados } from '../../../components/common/ColumnFilter';
import ClearFiltersButton from '../../../components/common/ClearFiltersButton';
import DateInput from '../../../components/common/DateInput';
import { useColumnFilters } from '../../../hooks/useColumnFilters';
import { filtroDeValores, type FiltrosColumna } from '../../../utils/columnFilters';
import { enlaceMapa, tomarUbicacionActual } from '../../../utils/ubicacionActual';
import {
  getFotoRecorridoBlob,
  getMiCamioneta,
  getRecorridos,
  marcarUsoIndebido,
  registrarLlegadaCamioneta,
  registrarSalidaCamioneta,
} from '../../../services/supervision.service';
import type { MiCamioneta, Recorrido, RecorridosDelDia, Ubicacion } from '../../../types/supervision';
import { fechaLarga, mensajeErrorSupervision } from './supervisionUi';
import './supervision.css';

const hoyEcuador = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10);

function EnlaceUbicacion({ u }: { u: Ubicacion | null }) {
  if (!u) return <span style={{ color: '#a0aec0' }}>sin ubicación</span>;
  return <a href={enlaceMapa(u.lat, u.lng)} target="_blank" rel="noreferrer"><MapPin size={12} style={{ verticalAlign: -2 }} /> mapa</a>;
}

/**
 * Pestaña «Camioneta»: el supervisor registra la salida y la llegada de la camioneta (kilometraje, foto del tablero y la hora y la
 * ubicación de ese momento, sin rastreo); Operaciones ve los recorridos del día y puede marcar «uso indebido» con una nota.
 */
export default function CamionetaTab({ puedeEditar, onAviso }: { puedeEditar: boolean; onAviso: (t: string) => void }) {
  const [mia, setMia] = useState<MiCamioneta | null>(null);
  const [fecha, setFecha] = useState(hoyEcuador());
  const [dia, setDia] = useState<RecorridosDelDia | null>(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(true);
  const [foto, setFoto] = useState<{ id: number; tipo: 'salida' | 'llegada'; titulo: string } | null>(null);
  const [marcando, setMarcando] = useState<Recorrido | null>(null);
  const [abrirForm, setAbrirForm] = useState(false);

  const cargar = () => {
    setError('');
    return Promise.all([getMiCamioneta(), getRecorridos(fecha)])
      .then(([m, d]) => { setMia(m); setDia(d); })
      .catch((err) => setError(mensajeErrorSupervision(err, 'No se pudo cargar la camioneta.')))
      .finally(() => setCargando(false));
  };
  useEffect(() => { void cargar(); }, [fecha]);

  const cf = useColumnFilters<Recorrido>(dia?.recorridos ?? [], [
    { key: 'supervisor', etiqueta: 'Supervisor', tipo: 'valores', getValues: (r) => ({ valor: r.supervisorNombre, etiqueta: r.supervisorNombre }) },
    { key: 'vehiculo', etiqueta: 'Vehículo', tipo: 'valores', vacio: 'Sin dato', getValues: (r) => (r.vehiculo ? { valor: r.vehiculo, etiqueta: r.vehiculo } : null) },
    { key: 'km', etiqueta: 'Km recorridos', tipo: 'numero', getValue: (r) => r.kmRecorridos ?? 0 },
    { key: 'estado', etiqueta: 'Estado', tipo: 'valores', orden: ['ABIERTO', 'CERRADO'], etiquetasConocidas: { ABIERTO: 'En ruta', CERRADO: 'Terminado' }, getValues: (r) => ({ valor: r.abierto ? 'ABIERTO' : 'CERRADO', etiqueta: r.abierto ? 'En ruta' : 'Terminado' }) },
    { key: 'indebido', etiqueta: 'Uso indebido', tipo: 'valores', orden: ['SI', 'NO'], etiquetasConocidas: { SI: 'Marcado', NO: 'Sin marca' }, getValues: (r) => ({ valor: r.usoIndebido ? 'SI' : 'NO', etiqueta: r.usoIndebido ? 'Marcado' : 'Sin marca' }) },
  ]);

  return (
    <>
      {error && <div className="form-error" style={{ marginBottom: 14 }}>{error}</div>}
      {cargando && <div className="loading-state">Cargando...</div>}

      {!cargando && mia?.puedeRegistrar && (!dia?.verTodos || !!mia.abierto || abrirForm) && (
        <div className="sv-mi-reco" style={{ marginBottom: 16 }}><MiRecorrido
          mia={mia}
          onHecho={(texto) => { onAviso(texto); void cargar(); }}
        /></div>
      )}

      {!cargando && dia && dia.verTodos && dia.recorridos.length > 0 && <ResumenDia dia={dia} onFiltrar={(f) => { cf.limpiar(); cf.fijarVarios(f); }} />}

      {!cargando && dia && (
        <div className="admin-section" style={{ marginTop: 0 }}>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
            <h3 style={{ margin: 0, fontSize: '0.95rem' }}>{dia.verTodos ? 'Recorridos del día' : 'Mis recorridos del día'}</h3>
            <div style={{ width: 160 }}><DateInput value={fecha} onChange={setFecha} /></div>
            {dia.verTodos && <ClearFiltersButton onClear={cf.limpiar} disabled={!cf.hayFiltros} />}
            {mia?.puedeRegistrar && dia.verTodos && !mia.abierto && !abrirForm && (
              <button type='button' className='btn-secondary' style={{ marginLeft: 'auto' }} onClick={() => setAbrirForm(true)}><Truck size={15} /> Registrar mi salida</button>
            )}
          </div>
          {dia.verTodos && <ChipsFiltros cf={cf} />}
          {dia.recorridos.length === 0 ? (
            <div className="empty-state" style={{ padding: 14 }}>No hay recorridos el {fechaLarga(dia.fecha)}.</div>
          ) : !dia.verTodos ? (
            <ul className="sv-reco">
              {dia.recorridos.map((r) => (
                <li key={r.id}>
                  <div>
                    <b>{r.salida.hora} → {r.llegada ? r.llegada.hora : '…'}</b>
                    <small>{r.vehiculo ?? 'Sin placa'} · {r.salida.km.toLocaleString('es-EC')} km{r.llegada ? ` → ${r.llegada.km?.toLocaleString('es-EC')} km` : ''}</small>
                  </div>
                  <span className="sv-reco-km">{r.kmRecorridos === null ? '' : `${r.kmRecorridos} km`}</span>
                  <span className="status-badge" style={{ background: r.usoIndebido ? '#fed7d7' : r.abierto ? '#fefcbf' : '#c6f6d5', color: r.usoIndebido ? '#c53030' : r.abierto ? '#975a16' : '#276749' }}>{r.usoIndebido ? 'Observado' : r.abierto ? 'En ruta' : 'Terminado'}</span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="tasks-table-wrapper">
              <table className="tasks-table">
                <thead>
                  <tr>
                    <th>Supervisor <ColumnFilter cf={cf} col="supervisor" orden={cf.ordenDe('supervisor')} /></th>
                    <th>Vehículo <ColumnFilter cf={cf} col="vehiculo" orden={cf.ordenDe('vehiculo')} /></th>
                    <th>Salida</th>
                    <th>Llegada</th>
                    <th>Km recorridos <ColumnFilter cf={cf} col="km" orden={cf.ordenDe('km')} /></th>
                    <th>Estado <ColumnFilter cf={cf} col="estado" orden={cf.ordenDe('estado')} /></th>
                    <th>Uso indebido <ColumnFilter cf={cf} col="indebido" orden={cf.ordenDe('indebido')} /></th>
                  </tr>
                </thead>
                <tbody>
                  {cf.filas.length === 0 && <FilaSinResultados columnas={7} mensaje="No hay recorridos que coincidan con los filtros." onLimpiar={cf.limpiar} />}
                  {cf.filas.map((r) => (
                    <tr key={r.id}>
                      <td style={{ fontWeight: 600 }}>{r.supervisorNombre}</td>
                      <td>{r.vehiculo ?? '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {r.salida.hora} · {r.salida.km.toLocaleString('es-EC')} km<br />
                        <EnlaceUbicacion u={r.salida.ubicacion} />{' '}
                        {r.salida.conFoto && <button type="button" className="btn-secondary" style={{ padding: '2px 8px', minHeight: 26 }} onClick={() => setFoto({ id: r.id, tipo: 'salida', titulo: `Salida de ${r.supervisorNombre}` })}><ImageIcon size={12} /> Foto</button>}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {r.llegada ? (
                          <>
                            {r.llegada.hora} · {r.llegada.km?.toLocaleString('es-EC')} km<br />
                            <EnlaceUbicacion u={r.llegada.ubicacion} />{' '}
                            {r.llegada.conFoto && <button type="button" className="btn-secondary" style={{ padding: '2px 8px', minHeight: 26 }} onClick={() => setFoto({ id: r.id, tipo: 'llegada', titulo: `Llegada de ${r.supervisorNombre}` })}><ImageIcon size={12} /> Foto</button>}
                          </>
                        ) : <span style={{ color: '#9c4221' }}>Aún sin llegada</span>}
                      </td>
                      <td>{r.kmRecorridos === null ? '—' : `${r.kmRecorridos} km`}</td>
                      <td>
                        <span className="status-badge" style={{ background: r.abierto ? '#fefcbf' : '#c6f6d5', color: r.abierto ? '#975a16' : '#276749' }}>{r.abierto ? 'En ruta' : 'Terminado'}</span>
                      </td>
                      <td>
                        {r.usoIndebido ? (
                          <>
                            <span className="status-badge" style={{ background: '#fed7d7', color: '#c53030' }}>Marcado</span>
                            <div style={{ fontSize: '0.78rem', color: '#4a5568', marginTop: 4 }}>{r.usoIndebidoNota}{r.usoIndebidoPor ? ` — ${r.usoIndebidoPor}` : ''}</div>
                            {puedeEditar && <button type="button" className="btn-secondary" style={{ padding: '2px 8px', minHeight: 26, marginTop: 4 }} onClick={() => setMarcando(r)}>Cambiar</button>}
                          </>
                        ) : puedeEditar ? (
                          <button type="button" className="btn-secondary" onClick={() => setMarcando(r)}>Marcar uso indebido</button>
                        ) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {foto && <FotoModal {...foto} onClose={() => setFoto(null)} />}
      {marcando && (
        <UsoIndebidoModal
          recorrido={marcando}
          onClose={() => setMarcando(null)}
          onGuardado={(t) => { setMarcando(null); onAviso(t); void cargar(); }}
        />
      )}
    </>
  );
}

/** El registro del supervisor: «Salí» (si no hay salida abierta) o «Llegué» (si la hay). */
function MiRecorrido({ mia, onHecho }: { mia: MiCamioneta; onHecho: (texto: string) => void }) {
  const errorRef = useRef<HTMLDivElement>(null);
  const [km, setKm] = useState('');
  const [vehiculo, setVehiculo] = useState('');
  const [foto, setFoto] = useState<File | null>(null);
  const [claveFoto, setClaveFoto] = useState(0);
  const [previa, setPrevia] = useState('');
  const [ocupado, setOcupado] = useState<'' | 'ubicacion' | 'guardando'>('');
  const [error, setError] = useState('');
  const abierto = mia.abierto;

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);
  useEffect(() => {
    if (!foto) { setPrevia(''); return; }
    const url = URL.createObjectURL(foto);
    setPrevia(url);
    return () => URL.revokeObjectURL(url);
  }, [foto]);

  const enviar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const n = Number(km);
    if (!km.trim() || !Number.isInteger(n) || n < 0) { setError('Escribe el kilometraje del tablero (un número entero).'); return; }
    if (!foto) { setError('Toma la foto del tablero con el kilometraje.'); return; }
    setError('');
    try {
      setOcupado('ubicacion');
      const u = await tomarUbicacionActual();
      setOcupado('guardando');
      if (abierto) {
        await registrarLlegadaCamioneta(abierto.id, { km: n, foto, ubicacion: u });
        onHecho(`Llegada registrada${u ? '' : ' sin ubicación'}.`);
      } else {
        await registrarSalidaCamioneta({ km: n, foto, ubicacion: u, vehiculo });
        onHecho(`Salida registrada${u ? '' : ' sin ubicación'}.`);
      }
      setKm(''); setFoto(null); setClaveFoto((c) => c + 1);
    } catch (err) {
      setError(mensajeErrorSupervision(err, 'No se pudo registrar. Inténtalo de nuevo.'));
    } finally {
      setOcupado('');
    }
  };

  return (
    <div className="admin-section" style={{ borderLeft: `4px solid ${abierto ? '#ecc94b' : '#4299e1'}` }}>
      <h3 style={{ marginTop: 0, fontSize: '0.95rem' }}><Truck size={16} style={{ verticalAlign: -3 }} /> {abierto ? 'Registrar la llegada de la camioneta' : 'Registrar la salida de la camioneta'}</h3>
      {abierto && (
        <p style={{ fontSize: '0.85rem', color: '#4a5568', margin: '0 0 10px' }}>
          Saliste a las {abierto.salida.hora} con {abierto.salida.km} km{abierto.vehiculo ? ` (${abierto.vehiculo})` : ''}.
        </p>
      )}
      <form onSubmit={enviar}>
        {error && <div ref={errorRef} className="form-error">{error}</div>}
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="form-group" style={{ flex: '1 1 150px', margin: 0 }}>
            <label>Kilometraje *</label>
            <input type="number" inputMode="numeric" min={abierto ? abierto.salida.km : 0} value={km} onChange={(e) => setKm(e.target.value)} placeholder={mia.ultimoKm !== null && !abierto ? `Último: ${mia.ultimoKm}` : ''} />
          </div>
          {!abierto && (
            <div className="form-group" style={{ flex: '1 1 150px', margin: 0 }}>
              <label>Vehículo (placa)</label>
              <input type="text" maxLength={40} value={vehiculo} onChange={(e) => setVehiculo(e.target.value)} placeholder="Ej. GBA-1234" />
            </div>
          )}
          <div className="form-group" style={{ flex: '1 1 190px', margin: 0 }}>
            <label>Foto del tablero *</label>
            <label className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', minHeight: 44 }}>
              <Camera size={16} /> {foto ? 'Cambiar foto' : 'Tomar foto'}
              <input key={claveFoto} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={(e) => setFoto(e.target.files?.[0] ?? null)} />
            </label>
          </div>
          <button type="submit" className="auth-btn" style={{ minHeight: 44 }} disabled={ocupado !== ''}>
            {ocupado === 'ubicacion' ? 'Tomando ubicación...' : ocupado === 'guardando' ? 'Guardando...' : abierto ? 'Registrar llegada' : 'Registrar salida'}
          </button>
        </div>
        {previa && <img src={previa} alt="Vista previa de la foto del tablero" style={{ maxWidth: '100%', maxHeight: 140, borderRadius: 8, marginTop: 10 }} />}
        <p style={{ margin: '10px 0 0', fontSize: '0.8rem', color: '#718096' }}>
          <MapPin size={13} style={{ verticalAlign: -2 }} /> Se guarda la hora y tu ubicación de ese momento.
        </p>
      </form>
    </div>
  );
}

function FotoModal({ id, tipo, titulo, onClose }: { id: number; tipo: 'salida' | 'llegada'; titulo: string; onClose: () => void }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let actual = '';
    getFotoRecorridoBlob(id, tipo)
      .then((b) => { actual = URL.createObjectURL(b); setUrl(actual); })
      .catch(() => setError('No se pudo cargar la foto.'));
    return () => { if (actual) URL.revokeObjectURL(actual); };
  }, [id, tipo]);
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-md" role="dialog" aria-modal="true" aria-label={titulo} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header"><h3>{titulo}</h3><button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={18} /></button></div>
        <div className="modal-body" style={{ textAlign: 'center' }}>
          {error ? <div className="form-error">{error}</div> : url ? <img src={url} alt={titulo} style={{ maxWidth: '100%', maxHeight: '65vh', borderRadius: 8 }} /> : <div className="loading-state">Cargando...</div>}
        </div>
      </div>
    </div>
  );
}

/** Marcar (o quitar) el «uso indebido» de un recorrido, con una nota. Solo Operaciones. */
function UsoIndebidoModal({ recorrido, onClose, onGuardado }: { recorrido: Recorrido; onClose: () => void; onGuardado: (texto: string) => void }) {
  const errorRef = useRef<HTMLDivElement>(null);
  const [nota, setNota] = useState(recorrido.usoIndebidoNota ?? '');
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const enviar = async (usoIndebido: boolean) => {
    if (usoIndebido && !nota.trim()) { setError('Escribe una nota que explique el uso indebido.'); return; }
    setGuardando(true);
    setError('');
    try {
      await marcarUsoIndebido(recorrido.id, { usoIndebido, nota: nota.trim() });
      onGuardado(usoIndebido ? 'Recorrido marcado como uso indebido.' : 'Se quitó la marca de uso indebido.');
    } catch (err) {
      setError(mensajeErrorSupervision(err, 'No se pudo guardar la marca.'));
      setGuardando(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-sm" role="dialog" aria-modal="true" aria-label="Uso indebido" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header"><h3>Uso indebido de la camioneta</h3><button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={18} /></button></div>
        <div className="modal-body">
          {error && <div ref={errorRef} className="form-error">{error}</div>}
          <p style={{ margin: '0 0 10px', fontWeight: 700 }}>{recorrido.supervisorNombre}<span style={{ fontWeight: 400, color: '#718096' }}> · {fechaLarga(recorrido.fecha)} · {recorrido.salida.hora}</span></p>
          <div className="form-group">
            <label>Nota *</label>
            <textarea rows={4} maxLength={500} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Qué pasó (por qué se considera uso indebido)" />
          </div>
        </div>
        <div className="modal-actions">
          {recorrido.usoIndebido && <button type="button" className="btn-secondary" style={{ marginRight: 'auto' }} disabled={guardando} onClick={() => void enviar(false)}>Quitar marca</button>}
          <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button type="button" className="auth-btn" disabled={guardando} onClick={() => void enviar(true)}>{guardando ? 'Guardando...' : 'Marcar'}</button>
        </div>
      </div>
    </div>
  );
}

/** Cifras del día para Operaciones: recorridos, km, en ruta y uso indebido. */
/** Cifras del día; cada una filtra la tabla de abajo y su tooltip dice cuáles. */
function ResumenDia({ dia, onFiltrar }: { dia: RecorridosDelDia; onFiltrar: (f: FiltrosColumna) => void }) {
  const r = dia.recorridos;
  const km = r.reduce((n, x) => n + (x.kmRecorridos ?? 0), 0);
  const enRuta = r.filter((x) => x.abierto);
  const indebido = r.filter((x) => x.usoIndebido);
  const personas = new Set(r.map((x) => x.supervisorUserId)).size;
  const masKm = [...r].filter((x) => x.kmRecorridos !== null).sort((a, b) => (b.kmRecorridos ?? 0) - (a.kmRecorridos ?? 0));
  const tip = (titulo: string, filas: string[], vacio: string) => (
    <span className="sv-tip2" role="tooltip"><b>{titulo}</b>{filas.length ? filas.map((f) => <span key={f}>{f}</span>) : <span>{vacio}</span>}</span>
  );
  return (
    <div className="dash-kpis" style={{ marginBottom: 14, borderRadius: 14, overflow: 'visible' }}>
      <button type="button" className="dash-kpi sv-con-tip" style={{ ['--kpi' as string]: '#1e4fa3' }} onClick={() => onFiltrar({})}>
        <span className="dash-kpi-t">Recorridos</span>
        <span className="dash-kpi-v">{r.length}</span>
        <span className="dash-kpi-d">{personas} {personas === 1 ? 'supervisor' : 'supervisores'}</span>
        {tip('Quiénes salieron', r.map((x) => `${x.supervisorNombre}: ${x.salida.hora}`), 'Nadie salió.')}
      </button>
      <button type="button" className="dash-kpi sv-con-tip" style={{ ['--kpi' as string]: '#100F31' }} onClick={() => onFiltrar({ estado: filtroDeValores(['CERRADO']) })}>
        <span className="dash-kpi-t">Km recorridos</span>
        <span className="dash-kpi-v">{km.toLocaleString('es-EC')}</span>
        <span className="dash-kpi-d">De los recorridos terminados</span>
        {tip('Quiénes recorrieron más', masKm.map((x) => `${x.supervisorNombre}: ${x.kmRecorridos} km`), 'Ningún recorrido terminado.')}
      </button>
      <button type="button" className="dash-kpi sv-con-tip" style={{ ['--kpi' as string]: '#a86b12' }} onClick={() => onFiltrar({ estado: filtroDeValores(['ABIERTO']) })}>
        <span className="dash-kpi-t">En ruta</span>
        <span className="dash-kpi-v">{enRuta.length}</span>
        <span className="dash-kpi-d">Sin llegada registrada</span>
        {tip('Aún sin llegada', enRuta.map((x) => `${x.supervisorNombre}: salió ${x.salida.hora}`), 'Todos registraron su llegada.')}
      </button>
      <button type="button" className="dash-kpi sv-con-tip" style={{ ['--kpi' as string]: '#c0392b' }} onClick={() => onFiltrar({ indebido: filtroDeValores(['SI']) })}>
        <span className="dash-kpi-t">Uso indebido</span>
        <span className="dash-kpi-v">{indebido.length}</span>
        <span className="dash-kpi-d">Marcados por Operaciones</span>
        {tip('Marcados', indebido.map((x) => `${x.supervisorNombre} (${x.vehiculo ?? 'sin placa'})`), 'Ninguno marcado.')}
      </button>
    </div>
  );
}
