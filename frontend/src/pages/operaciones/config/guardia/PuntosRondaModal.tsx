import { useEffect, useRef, useState } from 'react';
import { MapPin, Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import { crearPuntoRonda, editarPuntoRonda, getPuntosRonda, quitarPuntoRonda } from '../../../../services/guardiaOficina.service';
import type { PuestoApp, PuntoRonda } from '../../../../types/guardia';
import ConfirmDialog from '../../../../components/common/ConfirmDialog';
import { mensajeError } from '../../../../utils/entregasCp';
import ImprimirQrRonda from './ImprimirQrRonda';

interface Borrador {
  id: number | null;
  nombre: string;
  latitud: string;
  longitud: string;
  radioM: string;
}

const VACIO: Borrador = { id: null, nombre: '', latitud: '', longitud: '', radioM: '' };

const numero = (v: string): number | null => {
  const t = v.trim().replace(',', '.');
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};

/** Puntos de ronda de un puesto: lista, alta, edición, baja e impresión de sus QR. */
export default function PuntosRondaModal({ puesto, puedeEscribir, onClose, onCambio }: {
  puesto: PuestoApp;
  puedeEscribir: boolean;
  onClose: () => void;
  /** Para refrescar el conteo de puntos de la tabla de puestos. */
  onCambio: () => void;
}) {
  const [puntos, setPuntos] = useState<PuntoRonda[] | null>(null);
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const [quitando, setQuitando] = useState<PuntoRonda | null>(null);
  const [imprimiendo, setImprimiendo] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);

  const cargar = () => {
    getPuntosRonda(puesto.puestoId)
      .then((p) => setPuntos([...p].sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es'))))
      .catch((err) => setError(mensajeError(err, 'No se pudieron cargar los puntos de ronda.')));
  };
  useEffect(cargar, [puesto.puestoId]);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);
  useEffect(() => {
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape' && !guardando && !imprimiendo && !quitando) onClose(); };
    window.addEventListener('keydown', alTeclear);
    return () => window.removeEventListener('keydown', alTeclear);
  }, [onClose, guardando, imprimiendo, quitando]);

  const guardar = async () => {
    if (!borrador) return;
    const lat = numero(borrador.latitud);
    const lng = numero(borrador.longitud);
    const radio = numero(borrador.radioM);
    if (!borrador.nombre.trim()) return setError('Escribe el nombre del punto.');
    if (Number.isNaN(lat) || Number.isNaN(lng) || (lat == null) !== (lng == null)) return setError('Las coordenadas van las dos (latitud y longitud) o ninguna.');
    if (lat != null && (lat < -90 || lat > 90)) return setError('La latitud va entre -90 y 90.');
    if (lng != null && (lng < -180 || lng > 180)) return setError('La longitud va entre -180 y 180.');
    if (Number.isNaN(radio) || (radio != null && (radio < 5 || radio > 2000))) return setError('El radio va entre 5 y 2000 metros.');
    setGuardando(true);
    setError('');
    try {
      const datos = { nombre: borrador.nombre.trim(), latitud: lat, longitud: lng, radioM: radio };
      if (borrador.id) await editarPuntoRonda(borrador.id, datos);
      else await crearPuntoRonda(puesto.puestoId, datos);
      setBorrador(null);
      cargar();
      onCambio();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo guardar el punto.'));
    } finally {
      setGuardando(false);
    }
  };

  const confirmarQuitar = async () => {
    const p = quitando;
    setQuitando(null);
    if (!p) return;
    try {
      await quitarPuntoRonda(p.id);
      cargar();
      onCambio();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo quitar el punto.'));
    }
  };

  const activos = (puntos ?? []).filter((p) => p.activo);

  return (
    <>
      <div className="modal-overlay" onClick={() => { if (!guardando) onClose(); }}>
        <div className="modal modal-ventas-md" role="dialog" aria-modal="true" aria-label={`Puntos de ronda de ${puesto.puestoNombre}`} onClick={(e) => e.stopPropagation()} data-testid="cfg-guardia-puntos">
          <div className="modal-header">
            <h3 style={{ margin: 0 }}>
              Puntos de ronda · {puesto.puestoNombre}
              <div style={{ fontSize: '0.8rem', fontWeight: 400, color: '#718096' }}>{puesto.entidadNombre} · cada punto lleva un QR que el guardia escanea al pasar</div>
            </h3>
            <button type="button" className="modal-close" onClick={onClose} disabled={guardando} aria-label="Cerrar">✕</button>
          </div>
          <div className="modal-body">
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            {!puntos ? (
              !error && <div className="loading-state">Cargando puntos…</div>
            ) : puntos.length === 0 && !borrador ? (
              <div className="empty-state">Este puesto aún no tiene puntos de ronda.{puedeEscribir ? ' Agrega el primero (p. ej. «Portón trasero»).' : ''}</div>
            ) : (
              <div className="tasks-table-wrapper">
                <table className="tasks-table">
                  <thead>
                    <tr>
                      <th style={{ width: '34%' }}>Punto</th>
                      <th style={{ width: '22%' }}>Código</th>
                      <th style={{ width: '26%' }}>Ubicación</th>
                      <th className="col-acciones" title="Acciones"><span className="visually-hidden">Acciones</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {puntos.map((p) => (
                      <tr key={p.id} style={p.activo ? undefined : { opacity: 0.6 }}>
                        <td><span className="truncate" style={{ fontWeight: 600 }}>{p.nombre}</span>{!p.activo && <div style={{ fontSize: '0.75rem', color: '#718096' }}>Inactivo</div>}</td>
                        <td><span className="truncate" style={{ fontFamily: 'monospace' }}>{p.codigo}</span></td>
                        <td>
                          {p.latitud != null && p.longitud != null ? (
                            <a href={`https://www.google.com/maps?q=${p.latitud},${p.longitud}`} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: '0.85rem' }}>
                              <MapPin size={13} /> Radio {p.radioM} m
                            </a>
                          ) : <span style={{ color: '#a0aec0' }}>Sin coordenadas</span>}
                        </td>
                        <td className="col-acciones">
                          {puedeEscribir && (
                            <div className="acciones-iconos">
                              <button type="button" className="btn-secondary icon-btn" title="Editar" aria-label={`Editar ${p.nombre}`}
                                onClick={() => setBorrador({ id: p.id, nombre: p.nombre, latitud: p.latitud?.toString() ?? '', longitud: p.longitud?.toString() ?? '', radioM: String(p.radioM) })}>
                                <Pencil size={15} />
                              </button>
                              <button type="button" className="btn-secondary icon-btn" style={{ color: '#c53030' }} title="Quitar" aria-label={`Quitar ${p.nombre}`} onClick={() => setQuitando(p)}>
                                <Trash2 size={15} />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {borrador && (
              <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 12, background: '#f7fafc' }} data-testid="cfg-guardia-punto-form">
                <strong style={{ fontSize: '0.92rem', color: 'var(--azul-oscuro)' }}>{borrador.id ? 'Editar punto' : 'Nuevo punto'}</strong>
                <div className="form-group" style={{ marginTop: 8 }}>
                  <label htmlFor="punto-nombre">Nombre</label>
                  <input id="punto-nombre" value={borrador.nombre} maxLength={80} autoFocus onChange={(e) => setBorrador({ ...borrador, nombre: e.target.value })} placeholder="Ej.: Portón trasero" data-testid="cfg-guardia-punto-nombre" />
                </div>
                <div className="form-row">
                  <div className="form-group">
                    <label htmlFor="punto-lat">Latitud (opcional)</label>
                    <input id="punto-lat" value={borrador.latitud} inputMode="decimal" onChange={(e) => setBorrador({ ...borrador, latitud: e.target.value })} placeholder="-2.1709" />
                  </div>
                  <div className="form-group">
                    <label htmlFor="punto-lng">Longitud (opcional)</label>
                    <input id="punto-lng" value={borrador.longitud} inputMode="decimal" onChange={(e) => setBorrador({ ...borrador, longitud: e.target.value })} placeholder="-79.9224" />
                  </div>
                  <div className="form-group">
                    <label htmlFor="punto-radio">Radio (m)</label>
                    <input id="punto-radio" value={borrador.radioM} inputMode="numeric" onChange={(e) => setBorrador({ ...borrador, radioM: e.target.value })} placeholder="50" />
                  </div>
                </div>
                <small style={{ color: '#718096' }}>Con coordenadas, la app avisa si el guardia escaneó lejos del punto. Puedes copiarlas de Google Maps (clic derecho en el lugar).</small>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 10 }}>
                  <button type="button" className="btn-secondary" onClick={() => { setBorrador(null); setError(''); }} disabled={guardando}>Cancelar</button>
                  <button type="button" className="auth-btn" onClick={() => void guardar()} disabled={guardando} data-testid="cfg-guardia-punto-guardar">{guardando ? 'Guardando…' : 'Guardar punto'}</button>
                </div>
              </div>
            )}
          </div>
          <div className="modal-actions">
            {puedeEscribir && !borrador && (
              <button type="button" className="btn-secondary" onClick={() => setBorrador({ ...VACIO })} data-testid="cfg-guardia-punto-nuevo">
                <Plus size={16} /> Agregar punto
              </button>
            )}
            <button type="button" className="btn-secondary" onClick={() => setImprimiendo(true)} disabled={activos.length === 0} title={activos.length === 0 ? 'No hay puntos activos' : 'Una tarjeta por punto con su QR'} data-testid="cfg-guardia-qr-btn">
              <Printer size={16} /> Imprimir QR
            </button>
            <button type="button" className="auth-btn" onClick={onClose} disabled={guardando}>Listo</button>
          </div>
        </div>
      </div>

      {quitando && (
        <ConfirmDialog
          title="Quitar punto de ronda"
          message={`¿Quitar «${quitando.nombre}»? Su QR dejará de servir; las rondas ya marcadas se conservan.`}
          confirmLabel="Quitar"
          danger
          onConfirm={() => void confirmarQuitar()}
          onCancel={() => setQuitando(null)}
        />
      )}
      {imprimiendo && <ImprimirQrRonda puestoNombre={puesto.puestoNombre} entidadNombre={puesto.entidadNombre} puntos={activos} onClose={() => setImprimiendo(false)} />}
    </>
  );
}
