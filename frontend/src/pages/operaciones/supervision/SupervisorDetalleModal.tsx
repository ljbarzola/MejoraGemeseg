import { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, Plus, Trash2, X } from 'lucide-react';
import ConfirmDialog from '../../../components/common/ConfirmDialog';
import { PROVINCIAS } from '../../../utils/entidadClasificacion';
import { enlaceMapa, tomarUbicacionActual } from '../../../utils/ubicacionActual';
import {
  asignarPuestos,
  fijarUbicacionPuesto,
  getPuestosFijos,
  getSupervisor,
  getUsuariosParaEnlazar,
  guardarPerfilSupervisor,
  quitarPuestoSupervisor,
  quitarUbicacionPuesto,
} from '../../../services/supervision.service';
import type { DetalleSupervisor, PuestoFijo, RolSupervisor, UsuarioEnlazable } from '../../../types/supervision';
import { fechaLarga, mensajeErrorSupervision } from './supervisionUi';

const TIPO_TEXTO = { PUBLICA: 'Pública', PRIVADA: 'Privada' } as const;
const ROL_TEXTO: Record<RolSupervisor, string> = { TITULAR: 'Titular', SUPLENTE: 'Suplente' };

type PuestoDelSupervisor = DetalleSupervisor['puestosFijos'][number];

/**
 * Un supervisor: su zona, el usuario de la app enlazado (necesario para registrar visitas) y sus puestos fijos (titular o
 * suplente), agrupados por entidad. Desde aquí se agregan y se quitan puestos y se fija la ubicación de cada puesto.
 */
export default function SupervisorDetalleModal({
  supervisorId,
  puedeEditar,
  onClose,
}: {
  supervisorId: number;
  puedeEditar: boolean;
  onClose: () => void;
}) {
  const errorRef = useRef<HTMLDivElement>(null);
  const [d, setD] = useState<DetalleSupervisor | null>(null);
  const [usuarios, setUsuarios] = useState<UsuarioEnlazable[]>([]);
  const [provincia, setProvincia] = useState('');
  const [ciudad, setCiudad] = useState('');
  const [userId, setUserId] = useState('');
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [agregando, setAgregando] = useState(false);
  const [quitando, setQuitando] = useState<PuestoDelSupervisor | null>(null);
  const [ubicando, setUbicando] = useState<PuestoDelSupervisor | null>(null);

  const aplicar = (det: DetalleSupervisor) => {
    setD(det);
    setProvincia(det.provincia ?? '');
    setCiudad(det.ciudad ?? '');
    setUserId(det.userId ? String(det.userId) : '');
  };

  useEffect(() => {
    getSupervisor(supervisorId).then(aplicar).catch((err) => setError(mensajeErrorSupervision(err, 'No se pudo cargar el supervisor.')));
    if (puedeEditar) getUsuariosParaEnlazar().then(setUsuarios).catch(() => setUsuarios([]));
  }, [supervisorId, puedeEditar]);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const avisar = (t: string) => { setAviso(t); window.setTimeout(() => setAviso(''), 4000); };

  const guardarFicha = async () => {
    if (!d) return;
    setGuardando(true);
    setError('');
    try {
      aplicar(await guardarPerfilSupervisor(d.id, { provincia: provincia || null, ciudad: ciudad || null, userId: userId ? Number(userId) : null }));
      avisar('Datos del supervisor guardados.');
      if (puedeEditar) getUsuariosParaEnlazar().then(setUsuarios).catch(() => undefined);
    } catch (err) {
      setError(mensajeErrorSupervision(err, 'No se pudieron guardar los datos.'));
    } finally {
      setGuardando(false);
    }
  };

  const quitar = async () => {
    if (!d || !quitando) return;
    const p = quitando;
    setQuitando(null);
    try {
      aplicar(await quitarPuestoSupervisor(d.id, p.puestoId));
      avisar(`«${p.puesto}» ya no es de este supervisor.`);
    } catch (err) {
      setError(mensajeErrorSupervision(err, 'No se pudo quitar el puesto.'));
    }
  };

  const porEntidad = useMemo(() => {
    const m = new Map<number, { entidad: string; tipo: PuestoDelSupervisor['tipo']; provincia: string; puestos: PuestoDelSupervisor[] }>();
    for (const p of d?.puestosFijos ?? []) {
      const g = m.get(p.entidadId) ?? { entidad: p.entidad, tipo: p.tipo, provincia: p.provincia, puestos: [] };
      g.puestos.push(p);
      m.set(p.entidadId, g);
    }
    return [...m.entries()].map(([id, g]) => ({ id, ...g }));
  }, [d]);

  const cambioFicha = !!d && (provincia !== (d.provincia ?? '') || ciudad !== (d.ciudad ?? '') || userId !== (d.userId ? String(d.userId) : ''));
  const opcionesUsuario = usuarios.filter((u) => !u.enlazado || String(u.id) === userId);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal modal-ventas-lg" role="dialog" aria-modal="true" aria-label="Supervisor" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{d?.nombre ?? 'Supervisor'}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div className="modal-body">
          {error && <div ref={errorRef} className="form-error">{error}</div>}
          {aviso && <div style={{ background: '#f0fff4', border: '1px solid #9ae6b4', color: '#276749', borderRadius: 8, padding: '8px 12px', marginBottom: 12, fontSize: '0.85rem' }}>{aviso}</div>}
          {!d && !error && <div className="loading-state">Cargando...</div>}
          {d && (
            <>
              <div className="admin-section" style={{ margin: '0 0 14px' }}>
                <h4 style={{ margin: '0 0 10px', fontSize: '0.92rem' }}>Zona y usuario de la app</h4>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <div className="form-group" style={{ flex: '1 1 170px' }}>
                    <label>Provincia</label>
                    <select value={provincia} onChange={(e) => setProvincia(e.target.value)} disabled={!puedeEditar}>
                      <option value="">— Sin zona —</option>
                      {PROVINCIAS.map((p) => <option key={p} value={p}>{p}</option>)}
                    </select>
                  </div>
                  <div className="form-group" style={{ flex: '1 1 150px' }}>
                    <label>Ciudad</label>
                    <input type="text" value={ciudad} maxLength={80} disabled={!puedeEditar} onChange={(e) => setCiudad(e.target.value)} placeholder="Ej. Guayaquil" />
                  </div>
                  <div className="form-group" style={{ flex: '2 1 280px' }}>
                    <label>Su usuario de la app</label>
                    {puedeEditar ? (
                      <select value={userId} onChange={(e) => setUserId(e.target.value)}>
                        <option value="">— Sin usuario (no registra visitas) —</option>
                        {opcionesUsuario.map((u) => <option key={u.id} value={u.id}>{u.nombre} · {u.correo}</option>)}
                      </select>
                    ) : (
                      <input type="text" disabled value={d.usuarioNombre ?? 'Sin usuario'} />
                    )}
                  </div>
                  {puedeEditar && (
                    <div className="form-group">
                      <button type="button" className="auth-btn" disabled={!cambioFicha || guardando} onClick={() => void guardarFicha()}>
                        {guardando ? 'Guardando...' : 'Guardar datos'}
                      </button>
                    </div>
                  )}
                </div>
                <small style={{ color: '#718096' }}>El usuario se enlaza una vez: con él, el supervisor registra sus visitas y la camioneta desde el celular.</small>
              </div>

              <div className="admin-section" style={{ margin: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
                  <h4 style={{ margin: 0, fontSize: '0.92rem' }}>Puestos fijos ({d.puestosFijos.length})</h4>
                  {puedeEditar && <button type="button" className="auth-btn" onClick={() => setAgregando(true)}><Plus size={16} /> Agregar puestos</button>}
                </div>
                {d.puestosFijos.length === 0 ? (
                  <div className="empty-state" style={{ padding: 12 }}>Todavía no atiende ningún puesto. {puedeEditar ? 'Usa «Agregar puestos».' : ''}</div>
                ) : (
                  <div className="tasks-table-wrapper">
                    <table className="tasks-table">
                      <thead>
                        <tr><th>Puesto</th><th>Contrato</th><th>Rol</th><th>Última visita</th><th>Ubicación</th>{puedeEditar && <th className="col-acciones"><span className="visually-hidden">Acciones</span></th>}</tr>
                      </thead>
                      <tbody>
                        {porEntidad.map((g) => (
                          <PuestosDeEntidad key={g.id} g={g} puedeEditar={puedeEditar} onUbicar={setUbicando} onQuitar={setQuitando} />
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cerrar</button>
        </div>
      </div>

      {agregando && d && (
        <AgregarPuestosModal
          supervisor={d}
          onClose={() => setAgregando(false)}
          onAgregados={(det, texto) => { aplicar(det); setAgregando(false); avisar(texto); }}
        />
      )}
      {ubicando && (
        <UbicacionPuestoModal
          puesto={ubicando}
          onClose={() => setUbicando(null)}
          onGuardada={async () => { setUbicando(null); avisar('Ubicación del puesto guardada.'); try { aplicar(await getSupervisor(supervisorId)); } catch { /* se mantiene lo que había */ } }}
        />
      )}
      {quitando && (
        <ConfirmDialog
          title="Quitar puesto"
          message={`¿Quitar «${quitando.puesto}» de este supervisor? El puesto queda sin supervisor (o con el otro que lo atienda).`}
          confirmLabel="Quitar"
          danger
          onConfirm={() => void quitar()}
          onCancel={() => setQuitando(null)}
        />
      )}
    </div>
  );
}

function PuestosDeEntidad({
  g,
  puedeEditar,
  onUbicar,
  onQuitar,
}: {
  g: { entidad: string; tipo: PuestoDelSupervisor['tipo']; provincia: string; puestos: PuestoDelSupervisor[] };
  puedeEditar: boolean;
  onUbicar: (p: PuestoDelSupervisor) => void;
  onQuitar: (p: PuestoDelSupervisor) => void;
}) {
  return (
    <>
      <tr>
        <td colSpan={puedeEditar ? 6 : 5} style={{ background: '#f7fafc', fontWeight: 700, color: 'var(--azul-oscuro)' }}>
          {g.entidad} <span style={{ fontWeight: 400, color: '#718096' }}>· {TIPO_TEXTO[g.tipo]} · {g.provincia}</span>
        </td>
      </tr>
      {g.puestos.map((p) => (
        <tr key={p.puestoId}>
          <td style={{ fontWeight: 600, paddingLeft: 22 }}>{p.puesto}</td>
          <td>{p.contrato}</td>
          <td>
            <span className="status-badge" style={{ background: p.rol === 'TITULAR' ? '#bee3f8' : '#edf2f7', color: p.rol === 'TITULAR' ? '#2b6cb0' : '#4a5568' }}>{ROL_TEXTO[p.rol]}</span>
          </td>
          <td>{p.ultimaVisita ? fechaLarga(p.ultimaVisita) : <span style={{ color: '#a0aec0' }}>Sin visitas</span>}</td>
          <td>
            {puedeEditar ? (
              <button type="button" className="btn-secondary" onClick={() => onUbicar(p)} title="Fijar dónde queda el puesto para comparar con la visita">
                <MapPin size={14} /> {p.conUbicacion ? 'Fijada' : 'Fijar'}
              </button>
            ) : p.conUbicacion ? 'Fijada' : '—'}
          </td>
          {puedeEditar && (
            <td className="col-acciones">
              <button type="button" className="btn-secondary icon-btn" title="Quitar el puesto" aria-label={`Quitar ${p.puesto}`} onClick={() => onQuitar(p)}><Trash2 size={15} /></button>
            </td>
          )}
        </tr>
      ))}
    </>
  );
}

/** Elegir puestos para sumarlos al supervisor: los de su zona primero, con filtro público/privado y buscador. */
function AgregarPuestosModal({
  supervisor,
  onClose,
  onAgregados,
}: {
  supervisor: DetalleSupervisor;
  onClose: () => void;
  onAgregados: (d: DetalleSupervisor, texto: string) => void;
}) {
  const errorRef = useRef<HTMLDivElement>(null);
  const [puestos, setPuestos] = useState<PuestoFijo[]>([]);
  const [rol, setRol] = useState<RolSupervisor>('TITULAR');
  const [tipo, setTipo] = useState('');
  const [soloZona, setSoloZona] = useState(!!supervisor.provincia);
  const [soloLibres, setSoloLibres] = useState(true);
  const [q, setQ] = useState('');
  const [marcados, setMarcados] = useState<Set<number>>(new Set());
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getPuestosFijos().then(setPuestos).catch((err) => setError(mensajeErrorSupervision(err, 'No se pudieron cargar los puestos.')));
  }, []);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const propios = useMemo(() => new Set(supervisor.puestosFijos.map((p) => p.puestoId)), [supervisor]);
  const visibles = puestos.filter((p) => {
    if (propios.has(p.puestoId)) return false;
    if (tipo && p.tipo !== tipo) return false;
    if (soloZona && supervisor.provincia && p.provincia !== supervisor.provincia) return false;
    // Titular: solo puestos sin titular. Suplente: cualquiera.
    if (rol === 'TITULAR' && p.asignados.some((a) => a.rol === 'TITULAR')) return false;
    if (soloLibres && rol === 'SUPLENTE' && p.asignados.length > 0) return false;
    const t = q.trim().toLowerCase();
    return !t || p.puesto.toLowerCase().includes(t) || p.entidad.toLowerCase().includes(t) || p.contrato.toLowerCase().includes(t);
  });
  const porEntidad = useMemo(() => {
    const m = new Map<number, { entidad: string; tipo: PuestoFijo['tipo']; provincia: string; puestos: PuestoFijo[] }>();
    for (const p of visibles) {
      const g = m.get(p.entidadId) ?? { entidad: p.entidad, tipo: p.tipo, provincia: p.provincia, puestos: [] };
      g.puestos.push(p);
      m.set(p.entidadId, g);
    }
    return [...m.entries()].map(([id, g]) => ({ id, ...g }));
  }, [visibles]);

  const alternar = (id: number) => setMarcados((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const entidadCompleta = (ids: number[]) => ids.every((i) => marcados.has(i));
  const alternarEntidad = (ids: number[]) => setMarcados((s) => { const n = new Set(s); const todos = ids.every((i) => n.has(i)); ids.forEach((i) => (todos ? n.delete(i) : n.add(i))); return n; });

  const agregar = async () => {
    const ids = [...marcados].filter((id) => visibles.some((p) => p.puestoId === id));
    if (!ids.length) return;
    setGuardando(true);
    setError('');
    try {
      const det = await asignarPuestos(supervisor.id, ids, rol);
      onAgregados(det, `${ids.length} ${ids.length === 1 ? 'puesto agregado' : 'puestos agregados'} a ${supervisor.nombre}.`);
    } catch (err) {
      setError(mensajeErrorSupervision(err, 'No se pudieron agregar los puestos.'));
      setGuardando(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose} style={{ zIndex: 1100 }}>
      <div className="modal modal-ventas-md" role="dialog" aria-modal="true" aria-label="Agregar puestos" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Agregar puestos a {supervisor.nombre}</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div className="modal-body">
          {error && <div ref={errorRef} className="form-error">{error}</div>}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
            <div className="form-group" style={{ flex: '1 1 130px', margin: 0 }}>
              <label>Como</label>
              <select value={rol} onChange={(e) => { setRol(e.target.value as RolSupervisor); setMarcados(new Set()); }}>
                <option value="TITULAR">Titular</option>
                <option value="SUPLENTE">Suplente</option>
              </select>
            </div>
            <div className="form-group" style={{ flex: '1 1 130px', margin: 0 }}>
              <label>Tipo</label>
              <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
                <option value="">Públicos y privados</option>
                <option value="PUBLICA">Públicos</option>
                <option value="PRIVADA">Privados</option>
              </select>
            </div>
            <div className="form-group" style={{ flex: '2 1 200px', margin: 0 }}>
              <label>Buscar</label>
              <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Puesto, entidad o contrato" />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginBottom: 10, fontSize: '0.85rem' }}>
            {supervisor.provincia && (
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input type="checkbox" checked={soloZona} onChange={(e) => setSoloZona(e.target.checked)} /> Solo de su zona ({supervisor.provincia})
              </label>
            )}
            {rol === 'SUPLENTE' && (
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input type="checkbox" checked={soloLibres} onChange={(e) => setSoloLibres(e.target.checked)} /> Solo puestos sin supervisor
              </label>
            )}
          </div>
          {rol === 'TITULAR' && <small style={{ color: '#718096', display: 'block', marginBottom: 8 }}>Solo se ofrecen puestos que todavía no tienen titular.</small>}
          <div style={{ maxHeight: 320, overflow: 'auto', border: '1px solid #e2e8f0', borderRadius: 8 }}>
            {porEntidad.length === 0 && <div className="empty-state" style={{ padding: 14 }}>No hay puestos con esos filtros.</div>}
            {porEntidad.map((g) => {
              const ids = g.puestos.map((p) => p.puestoId);
              return (
                <div key={g.id}>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 12px', background: '#f7fafc', fontWeight: 700, cursor: 'pointer' }}>
                    <input type="checkbox" checked={entidadCompleta(ids)} onChange={() => alternarEntidad(ids)} aria-label={`Todos los puestos de ${g.entidad}`} />
                    {g.entidad} <span style={{ fontWeight: 400, color: '#718096' }}>· {TIPO_TEXTO[g.tipo]} · {g.provincia}</span>
                  </label>
                  {g.puestos.map((p) => (
                    <label key={p.puestoId} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 12px 6px 30px', cursor: 'pointer', borderTop: '1px solid #edf2f7' }}>
                      <input type="checkbox" checked={marcados.has(p.puestoId)} onChange={() => alternar(p.puestoId)} />
                      <span style={{ flex: 1 }}>{p.puesto} <span style={{ color: '#a0aec0', fontSize: '0.8rem' }}>· {p.contrato}</span></span>
                      {p.asignados.length > 0 && <span style={{ fontSize: '0.78rem', color: '#718096' }}>{p.asignados.map((a) => `${ROL_TEXTO[a.rol]}: ${a.nombre}`).join(', ')}</span>}
                    </label>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
          <button type="button" className="auth-btn" disabled={guardando || marcados.size === 0} onClick={() => void agregar()}>
            {guardando ? 'Agregando...' : `Agregar ${marcados.size || ''} ${marcados.size === 1 ? 'puesto' : 'puestos'}`.replace('  ', ' ')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Fijar dónde queda el puesto (para comparar con la ubicación de cada visita): con el GPS de quien está ahí o escribiendo las coordenadas. */
function UbicacionPuestoModal({ puesto, onClose, onGuardada }: { puesto: PuestoDelSupervisor; onClose: () => void; onGuardada: () => void }) {
  const errorRef = useRef<HTMLDivElement>(null);
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const usarMia = async () => {
    setOcupado(true);
    setError('');
    const u = await tomarUbicacionActual();
    setOcupado(false);
    if (!u) { setError('No se pudo tomar tu ubicación. Revisa el permiso del navegador o escribe las coordenadas.'); return; }
    setLat(u.lat.toFixed(6));
    setLng(u.lng.toFixed(6));
  };

  const guardar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const la = Number(lat.replace(',', '.'));
    const lo = Number(lng.replace(',', '.'));
    if (!lat.trim() || !lng.trim() || !Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) {
      setError('Escribe una latitud (entre -90 y 90) y una longitud (entre -180 y 180) válidas.');
      return;
    }
    setOcupado(true);
    setError('');
    try {
      await fijarUbicacionPuesto(puesto.puestoId, { lat: la, lng: lo });
      onGuardada();
    } catch (err) {
      setError(mensajeErrorSupervision(err, 'No se pudo guardar la ubicación.'));
      setOcupado(false);
    }
  };

  const quitar = async () => {
    setOcupado(true);
    try {
      await quitarUbicacionPuesto(puesto.puestoId);
      onGuardada();
    } catch (err) {
      setError(mensajeErrorSupervision(err, 'No se pudo quitar la ubicación.'));
      setOcupado(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose} style={{ zIndex: 1100 }}>
      <div className="modal modal-ventas-sm" role="dialog" aria-modal="true" aria-label="Ubicación del puesto" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Ubicación del puesto</h3>
          <button className="modal-close" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </div>
        <form onSubmit={guardar}>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            <p style={{ margin: '0 0 10px', fontWeight: 700 }}>{puesto.puesto}<span style={{ fontWeight: 400, color: '#718096' }}> · {puesto.entidad}</span></p>
            <p style={{ fontSize: '0.82rem', color: '#4a5568', marginTop: 0 }}>
              Con esta ubicación se comprueba si cada visita se hizo en el puesto. Si estás ahí, usa tu ubicación actual; si no, escribe las coordenadas.
              {puesto.conUbicacion && <> Ya hay una guardada; guardar reemplaza la anterior.</>}
            </p>
            <button type="button" className="btn-secondary" disabled={ocupado} onClick={() => void usarMia()} style={{ marginBottom: 10 }}>
              <MapPin size={15} /> Usar mi ubicación actual
            </button>
            <div style={{ display: 'flex', gap: 12 }}>
              <div className="form-group" style={{ flex: 1 }}>
                <label>Latitud</label>
                <input type="text" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="-2.170998" />
              </div>
              <div className="form-group" style={{ flex: 1 }}>
                <label>Longitud</label>
                <input type="text" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="-79.922356" />
              </div>
            </div>
            {lat && lng && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && (
              <a href={enlaceMapa(Number(lat), Number(lng))} target="_blank" rel="noreferrer" style={{ fontSize: '0.82rem' }}>Ver en el mapa</a>
            )}
          </div>
          <div className="modal-actions">
            {puesto.conUbicacion && <button type="button" className="btn-secondary" style={{ color: '#c53030', marginRight: 'auto' }} disabled={ocupado} onClick={() => void quitar()}>Quitar ubicación</button>}
            <button type="button" className="btn-secondary" onClick={onClose}>Cancelar</button>
            <button type="submit" className="auth-btn" disabled={ocupado}>Guardar</button>
          </div>
        </form>
      </div>
    </div>
  );
}
