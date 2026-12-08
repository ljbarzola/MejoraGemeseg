import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, MapPin, Siren, Volume2 } from 'lucide-react';
import { usePerm } from '../../../contexts/PermissionsContext';
import { atenderAlerta, cerrarAlerta, getAlertasAbiertas } from '../../../services/guardiaOficina.service';
import { TIPO_PANICO_LABEL, type AlertaGuardia } from '../../../types/guardia';
import { desbloquearSonidoGuardia, detenerAlarmaGuardia, iniciarAlarmaGuardia, useEstadoSonidoGuardia } from '../../../utils/alarmaGuardia';
import { hora } from '../../../utils/bitacoraFechas';
import { mensajeError } from '../../../utils/entregasCp';
import SoloAdminDialog from '../../common/SoloAdminDialog';
import '../../../styles/guardiaAlarma.css';

const CADA_MS = 15_000;

function CerrarAlertaModal({ alerta, onClose, onCerrada }: { alerta: AlertaGuardia; onClose: () => void; onCerrada: (a: AlertaGuardia) => void }) {
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const confirmar = async () => {
    if (!nota.trim()) {
      setError('Escribe qué pasó y cómo se resolvió.');
      return;
    }
    setGuardando(true);
    setError('');
    try {
      onCerrada(await cerrarAlerta(alerta.id, nota.trim()));
    } catch (err) {
      setError(mensajeError(err, 'No se pudo cerrar la alerta. Intenta de nuevo.'));
      setGuardando(false);
    }
  };

  return (
    <div className="guardia-alarma-capa-modal">
      <div className="modal-overlay" onClick={() => { if (!guardando) onClose(); }}>
        <div className="modal" style={{ maxWidth: 480 }} role="dialog" aria-modal="true" aria-label="Cerrar la alerta" onClick={(e) => e.stopPropagation()}>
          <div className="modal-header">
            <h3>Cerrar la alerta</h3>
            <button type="button" className="modal-close" onClick={onClose} disabled={guardando} aria-label="Cerrar">✕</button>
          </div>
          <div className="modal-body">
            <p style={{ margin: 0, color: '#4a5568', fontSize: '0.88rem' }}>
              {TIPO_PANICO_LABEL[alerta.tipo]} · {alerta.puestoNombre} · {alerta.guardiaNombre} · {hora(alerta.creadaEn)}
            </p>
            {error && <div ref={errorRef} className="form-error">{error}</div>}
            <div className="form-group">
              <label htmlFor="alarma-nota">Qué pasó y cómo se resolvió</label>
              <textarea
                id="alarma-nota" data-testid="alarma-nota" rows={4} value={nota} autoFocus
                onChange={(e) => setNota(e.target.value)}
                placeholder="Ej.: Se llamó al guardia, fue una falsa alarma; el supervisor llegó a las 22:40."
              />
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose} disabled={guardando}>Cancelar</button>
            <button type="button" className="auth-btn" onClick={() => void confirmar()} disabled={guardando} data-testid="alarma-cerrar-confirmar">
              {guardando ? 'Cerrando…' : 'Cerrar alerta'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function AlarmaActiva({ puedeEscribir }: { puedeEscribir: boolean }) {
  const [alertas, setAlertas] = useState<AlertaGuardia[]>([]);
  const [error, setError] = useState('');
  const [ocupada, setOcupada] = useState<number | null>(null);
  const [cerrando, setCerrando] = useState<AlertaGuardia | null>(null);
  const [sinPermiso, setSinPermiso] = useState(false);
  const [expandida, setExpandida] = useState(false);
  const sonido = useEstadoSonidoGuardia();
  const pedido = useRef(0);

  const leer = useCallback(() => {
    const mio = ++pedido.current;
    getAlertasAbiertas()
      .then((a) => { if (mio === pedido.current) setAlertas(a.filter((x) => x.estado !== 'CERRADA')); })
      .catch(() => { /* sin red o sin servidor: se reintenta en la próxima lectura, sin molestar */ });
  }, []);

  // Cada 15 s con la pestaña a la vista, y al volver a ella.
  useEffect(() => {
    leer();
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') leer(); }, CADA_MS);
    const alVolver = () => { if (document.visibilityState === 'visible') leer(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', alVolver); };
  }, [leer]);

  const abiertas = alertas.filter((a) => a.estado === 'ABIERTA');
  const hayAbiertas = abiertas.length > 0;
  useEffect(() => {
    if (hayAbiertas) iniciarAlarmaGuardia();
    else detenerAlarmaGuardia();
  }, [hayAbiertas]);
  useEffect(() => () => detenerAlarmaGuardia(), []);
  // Con alguna ABIERTA el aviso es grande; cuando todas se están atendiendo, queda como franja (se puede abrir).
  useEffect(() => { setExpandida(hayAbiertas); }, [hayAbiertas]);

  const reemplazar = (a: AlertaGuardia) =>
    setAlertas((prev) => (a.estado === 'CERRADA' ? prev.filter((x) => x.id !== a.id) : prev.map((x) => (x.id === a.id ? a : x))));

  const atender = async (a: AlertaGuardia) => {
    if (!puedeEscribir) return setSinPermiso(true);
    setOcupada(a.id);
    setError('');
    try {
      reemplazar(await atenderAlerta(a.id));
      leer();
    } catch (err) {
      setError(mensajeError(err, 'No se pudo marcar la alerta como atendida.'));
    } finally {
      setOcupada(null);
    }
  };
  const pedirCerrar = (a: AlertaGuardia) => (puedeEscribir ? setCerrando(a) : setSinPermiso(true));

  if (alertas.length === 0 && !sinPermiso) return null;

  // ABIERTAS primero, luego las que ya se están atendiendo; dentro, la más reciente arriba.
  const orden = [...alertas].sort((a, b) => (a.estado === b.estado ? Date.parse(b.creadaEn) - Date.parse(a.creadaEn) : a.estado === 'ABIERTA' ? -1 : 1));
  const grande = hayAbiertas || expandida;

  return (
    <>
      {alertas.length > 0 && !grande && (
        <button type="button" className="guardia-alarma-franja" onClick={() => setExpandida(true)} data-testid="alarma-guardia" title="Ver las alertas en atención">
          <AlertTriangle size={16} /> {alertas.length === 1 ? '1 alerta del guardia en atención' : `${alertas.length} alertas del guardia en atención`}
        </button>
      )}
      {alertas.length > 0 && grande && (
        <div className={`guardia-alarma${hayAbiertas ? ' guardia-alarma--abierta' : ''}`} role="alertdialog" aria-live="assertive" aria-label="Alarma de la app del guardia" data-testid="alarma-guardia">
          <div className="guardia-alarma-cabecera">
            <Siren size={22} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="guardia-alarma-titulo">{hayAbiertas ? 'ALERTA DEL GUARDIA' : 'Alertas en atención'}</div>
              <div style={{ fontSize: '0.8rem', opacity: 0.95 }}>
                {hayAbiertas ? `${abiertas.length} sin atender` : 'Ciérrala con una nota cuando se resuelva'}
              </div>
            </div>
            {!hayAbiertas && (
              <button type="button" onClick={() => setExpandida(false)} aria-label="Minimizar" title="Minimizar" style={{ background: 'none', border: 'none', color: '#fff', cursor: 'pointer' }}>
                <ChevronDown size={20} />
              </button>
            )}
          </div>
          <div className="guardia-alarma-cuerpo">
            {hayAbiertas && sonido === 'bloqueada' && (
              <button type="button" className="auth-btn" onClick={desbloquearSonidoGuardia} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, justifyContent: 'center' }} data-testid="alarma-activar-sonido">
                <Volume2 size={16} /> Activar sonido
              </button>
            )}
            {error && <div className="form-error">{error}</div>}
            {orden.map((a) => (
              <div key={a.id} className={`guardia-alarma-item${a.estado === 'ATENDIENDO' ? ' guardia-alarma-item--atendiendo' : ''}`}>
                <div className="guardia-alarma-item-titulo">
                  {TIPO_PANICO_LABEL[a.tipo]} · {hora(a.creadaEn)}
                </div>
                <div className="guardia-alarma-item-datos">
                  <strong>{a.puestoNombre}</strong> · {a.entidadNombre}
                </div>
                <div className="guardia-alarma-item-datos">
                  Guardia: {a.guardiaNombre}
                  {a.latitud != null && a.longitud != null && (
                    <>
                      {' · '}
                      <a href={`https://www.google.com/maps?q=${a.latitud},${a.longitud}`} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
                        <MapPin size={13} /> Ver en el mapa
                      </a>
                    </>
                  )}
                </div>
                {a.texto && <div className="guardia-alarma-item-datos" style={{ fontStyle: 'italic' }}>«{a.texto}»</div>}
                {a.estado === 'ATENDIENDO' && a.atendidaPorNombre && (
                  <div className="guardia-alarma-item-datos" style={{ color: '#975a16' }}>
                    La atiende {a.atendidaPorNombre}{a.atendidaEn ? ` desde las ${hora(a.atendidaEn)}` : ''}
                  </div>
                )}
                <div className="guardia-alarma-item-acciones">
                  {a.estado === 'ABIERTA' && (
                    <button type="button" className="auth-btn" onClick={() => void atender(a)} disabled={ocupada === a.id} data-testid="alarma-atender">
                      {ocupada === a.id ? 'Guardando…' : 'Atender'}
                    </button>
                  )}
                  <button type="button" className="btn-secondary" onClick={() => pedirCerrar(a)} disabled={ocupada === a.id} data-testid="alarma-cerrar">
                    Cerrar
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {cerrando && (
        <CerrarAlertaModal
          alerta={cerrando}
          onClose={() => setCerrando(null)}
          onCerrada={(a) => { setCerrando(null); reemplazar(a); leer(); }}
        />
      )}
      {sinPermiso && (
        <div className="guardia-alarma-capa-modal">
          <SoloAdminDialog accion="atienda esta alerta por ti (o te dé permiso de escribir en Operaciones)" onClose={() => setSinPermiso(false)} />
        </div>
      )}
    </>
  );
}

/**
 * Alarma de pánico de la app del guardia en la oficina, montada UNA vez en el marco de la app. Solo para quien ve
 * Operaciones dentro de una empresa (no el super admin). Lee las alertas cada 15 s con la pestaña a la vista; mientras
 * haya alguna ABIERTA suena una sirena propia (`utils/alarmaGuardia.ts`, distinta de la de Custodias) y se ve un aviso
 * rojo que parpadea abajo a la derecha. «Atender» la pasa a ATENDIENDO (la sirena para si no quedan abiertas y el
 * aviso queda como franja) y «Cerrar» pide una nota.
 */
export default function GuardiaAlarmaGlobal() {
  const { canView, canWrite, isSuperAdmin, loading } = usePerm();
  if (loading || isSuperAdmin || !canView('OPERACIONES')) return null;
  return <AlarmaActiva puedeEscribir={canWrite('OPERACIONES')} />;
}
