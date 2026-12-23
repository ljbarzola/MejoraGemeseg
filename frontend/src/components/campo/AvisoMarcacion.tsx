import { useEffect, useState, type ReactNode } from 'react';
import { BellRing, CheckCircle2, MapPin, MapPinOff, Mic, MonitorSmartphone, PauseOctagon, Settings, Volume2, VolumeX } from 'lucide-react';
import { ahoraServidorMs, formatoCuenta, segundosHasta } from '../../utils/seguimientoCampo';
import { horaEC } from '../../utils/formatoCampo';
import type { SeguimientoVista } from './useSeguimientoCampo';
import '../common/controlesPropios.css';

/** «Ahora» en milisegundos, que se actualiza cada segundo solo mientras la pantalla se ve. */
function useAhora(activo: boolean): number {
  const [ahora, setAhora] = useState(() => ahoraServidorMs());
  useEffect(() => {
    if (!activo) return undefined;
    const tic = () => { if (document.visibilityState === 'visible') setAhora(ahoraServidorMs()); };
    tic();
    const t = window.setInterval(tic, 1000);
    document.addEventListener('visibilitychange', tic);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', tic); };
  }, [activo]);
  return ahora;
}

/** Banner rojo de la cabecera (fija): aparece cuando ya toca marcar y no se ha marcado. */
export function AlarmaMarcacion({ s, onMarcar }: { s: SeguimientoVista; onMarcar: () => void }) {
  if (!s.activo || !s.vencida) return null;
  return (
    <div className="cp-alarma" role="alert">
      <BellRing size={26} aria-hidden="true" />
      <strong>Toca marcar</strong>
      <button type="button" className="cp-alarma-btn" onClick={onMarcar}>Marcar ahora</button>
      {s.audio === 'activo' && <button type="button" className="cp-alarma-btn cp-alarma-btn--suave" onClick={s.silenciar}><VolumeX size={18} /> Silenciar</button>}
    </div>
  );
}

const textoUbicacion = (s: SeguimientoVista) =>
  s.permiso === 'granted' || s.ultimoPuntoEn
    ? `Ubicación activa${s.ultimoPuntoEn ? ` · último punto ${horaEC(new Date(s.ultimoPuntoEn).toISOString())}` : ''}`
    : 'Falta permitir la ubicación';

/** Permiso de ubicación: botón con toque (el navegador lo exige) o, si se bloqueó, cómo activarlo. */
export function AvisoUbicacion({ s }: { s: SeguimientoVista }) {
  if (s.permiso === 'granted' || (s.permiso === 'unknown' && s.ultimoPuntoEn)) return null;
  if (s.permiso === 'denied') {
    return (
      <div className="cp-msg cp-msg--error" role="alert">
        <MapPinOff size={20} style={{ verticalAlign: 'text-bottom' }} /> La ubicación está bloqueada. Sin ella Operaciones no puede ver dónde van.
        <p style={{ margin: '6px 0 0', fontWeight: 600 }}>
          {s.app.nativa
            ? 'Para activarla: abre los ajustes de la app, entra a «Permisos», elige «Ubicación» y marca «Permitir» (o «Permitir todo el tiempo»). Luego vuelve aquí.'
            : 'Para activarla: toca el candado junto a la dirección de esta página, entra a «Permisos», elige «Ubicación» y marca «Permitir». Luego vuelve aquí.'}
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {s.app.nativa && <button type="button" onClick={() => { void s.app.abrirAjustes(); }}><Settings size={18} style={{ verticalAlign: 'text-bottom' }} /> Abrir ajustes</button>}
          <button type="button" onClick={() => { void s.pedirPermiso(); }} disabled={s.pidiendoPermiso}>{s.pidiendoPermiso ? 'Comprobando...' : 'Ya la activé'}</button>
        </div>
      </div>
    );
  }
  return (
    <div className="cp-msg cp-msg--aviso">
      Permite la ubicación de este celular: Operaciones la usa para seguir el viaje.
      <div><button type="button" onClick={() => { void s.pedirPermiso(); }} disabled={s.pidiendoPermiso}><MapPin size={18} style={{ verticalAlign: 'text-bottom' }} /> {s.pidiendoPermiso ? 'Esperando...' : 'Permitir ubicación'}</button></div>
    </div>
  );
}

/**
 * Solo en la app de Android: explica, ANTES de que el sistema pregunte, para qué sirve cada permiso. El botón los pide
 * uno por uno (avisos y alarmas, ubicación, micrófono). Desaparece cuando ya está todo dado.
 */
export function PermisosApp({ s }: { s: SeguimientoVista }) {
  if (!s.app.nativa) return null;
  const ubicacionOk = s.permiso === 'granted' || !!s.ultimoPuntoEn;
  const avisosOk = s.avisos === 'activos' && s.app.exacta !== false;
  const microfonoOk = s.app.microfono !== false;
  if (ubicacionOk && avisosOk && microfonoOk) return null;
  const fila = (ok: boolean, icono: ReactNode, titulo: string, texto: string) => (
    <div className="cp-estado-fila" style={{ alignItems: 'flex-start' }}>
      {icono}
      <span><strong>{titulo}{ok ? ' ✓' : ''}</strong><br />{texto}</span>
    </div>
  );
  return (
    <div className="cp-msg cp-msg--aviso" role="status">
      <strong>Antes de salir, permite lo que usa la app</strong>
      <div className="cp-estados">
        {fila(ubicacionOk, <MapPin size={20} />, 'Ubicación', 'Para que Operaciones siga el viaje aunque bloquees el celular. Elige «Permitir» (o «Mientras se usa la app»): el aviso fijo «registrando el recorrido» mantiene el seguimiento.')}
        {fila(avisosOk, <BellRing size={20} />, 'Avisos y alarmas', 'Para que suene «Toca marcar» a la hora exacta con el celular bloqueado. Si se abre «Alarmas y recordatorios», activa «Permitir».')}
        {fila(microfonoOk, <Mic size={20} />, 'Micrófono', 'Para dictar los textos con la voz, también sin internet.')}
      </div>
      <p style={{ margin: 0, fontWeight: 600 }}>Android te irá preguntando uno por uno. Si dices que no, puedes darlos después en los ajustes de la app.</p>
      <div><button type="button" onClick={() => { void s.app.pedirTodo(); }} disabled={s.app.pidiendo}>{s.app.pidiendo ? 'Esperando...' : 'Permitir ahora'}</button></div>
    </div>
  );
}

/** Antes de salir: permisos y qué se espera durante el viaje. */
export function PreparacionSalida({ s }: { s: SeguimientoVista }) {
  return (
    <>
      {s.app.nativa ? (
        <>
          <PermisosApp s={s} />
          {s.permiso === 'denied' && <AvisoUbicacion s={s} />}
        </>
      ) : <AvisoUbicacion s={s} />}
      <p className="cp-campo-ayuda" style={{ margin: 0 }}>
        {s.app.nativa
          ? `Durante el viaje marcarás cada ${s.intervaloMin} min y el celular enviará tu ubicación. Puedes bloquear el celular: la alarma suena y la ubicación sigue.`
          : `Durante el viaje marcarás cada ${s.intervaloMin} min y el celular enviará tu ubicación. Deja esta pantalla abierta y encendida.`}
      </p>
    </>
  );
}

/** «¿Estás detenido? ¿Por qué?»: aparece cuando el celular lleva un rato quieto sin explicación. */
export function PreguntaParada({ s, onContestar }: { s: SeguimientoVista; onContestar: () => void }) {
  if (!s.quieto) return null;
  return (
    <div className="cp-msg cp-msg--aviso" role="status">
      <strong>¿Estás detenido? ¿Por qué?</strong>
      <div style={{ fontWeight: 600 }}>Llevas {s.quieto.minutos > 0 ? `unos ${s.quieto.minutos} min` : 'un rato'} detenido en el mismo lugar. Registra la parada e indica el motivo.</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" onClick={onContestar}>Decir por qué</button>
        <button type="button" onClick={s.descartarQuieto}>No estoy detenido</button>
      </div>
    </div>
  );
}

/** Tarjeta fija de «En ruta»: cuenta regresiva, «Marcar ahora» y el estado de ubicación, pantalla y sonido. */
export default function AvisoMarcacion({ s, ocupado, onMarcar, onParada }: {
  s: SeguimientoVista;
  ocupado: boolean;
  onMarcar: () => void;
  onParada: () => void;
}) {
  const ahora = useAhora(s.activo);
  if (!s.activo) return null;
  const falta = s.proximaMs === null ? null : segundosHasta(s.proximaMs, ahora);
  const atrasada = falta !== null && falta <= 0;

  return (
    <section className={`cp-card cp-marca${atrasada ? ' cp-marca--vencida' : ''}`}>
      <h2>Marcación</h2>
      <div className="cp-cuenta" aria-live="off">
        {falta === null ? (
          <span className="cp-texto">Marcas cada {s.intervaloMin} min.</span>
        ) : atrasada ? (
          <>
            <small>Ya toca marcar</small>
            <b>{falta > -5 ? 'Ahora' : `hace ${formatoCuenta(Math.abs(falta))}`}</b>
          </>
        ) : (
          <>
            <small>Próxima marcación en</small>
            <b>{formatoCuenta(falta)}</b>
          </>
        )}
      </div>
      <button type="button" className="cp-btn cp-btn--ok" disabled={ocupado} onClick={onMarcar}><CheckCircle2 size={26} /> Marcar ahora</button>

      <PreguntaParada s={s} onContestar={onParada} />
      <button type="button" className="cp-btn" disabled={ocupado} onClick={onParada}><PauseOctagon size={22} /> Registrar una parada</button>

      <AvisoUbicacion s={s} />
      <div className="cp-estados">
        <div className="cp-estado-fila">
          {s.permiso === 'denied' ? <MapPinOff size={20} /> : <MapPin size={20} />}
          <span>{s.permiso === 'denied' ? 'Ubicación bloqueada' : textoUbicacion(s)}</span>
        </div>
        <div className="cp-estado-fila">
          <MonitorSmartphone size={20} />
          <span>{!s.pantalla.soportada ? 'Este navegador no puede mantener la pantalla encendida' : s.pantalla.activa ? 'Pantalla se mantiene encendida' : 'La pantalla se apagará sola'}</span>
        </div>
        {s.pantalla.soportada && (
          <label className="cp-interruptor">
            <input type="checkbox" className="chk-propio" checked={s.pantalla.quiere} onChange={s.pantalla.alternar} />
            <span>Mantener pantalla encendida</span>
          </label>
        )}
        <div className="cp-estado-fila">
          {s.audio === 'activo' ? <Volume2 size={20} /> : <VolumeX size={20} />}
          <span>{s.audio === 'activo' ? 'Alarma lista' : s.audio === 'bloqueado' ? 'Alarma sin sonido: falta activarla' : 'Este navegador no puede sonar la alarma'}</span>
        </div>
        {s.audio === 'bloqueado' && (
          <button type="button" className="cp-btn cp-btn--chico" onClick={() => { void s.activarAlarma(); }}><Volume2 size={20} /> Activar alarma</button>
        )}
        {s.avisos === 'pendiente' && (
          <button type="button" className="cp-btn cp-btn--chico" onClick={() => { void s.activarAvisos(); }}><BellRing size={20} /> Activar avisos</button>
        )}
        {s.relojDesfasadoMin >= 2 && (
          <div className="cp-msg cp-msg--aviso">La hora de este celular está desfasada unos {s.relojDesfasadoMin} min. Se corrige sola, pero activa la hora automática en los ajustes.</div>
        )}
      </div>
      <p className="cp-campo-ayuda" style={{ margin: 0 }}>
        {s.app.nativa
          ? 'Puedes bloquear el celular: la alarma suena a la hora y la ubicación sigue enviándose mientras el aviso «registrando el recorrido» esté en la barra.'
          : 'Deja esta pantalla abierta: con el celular bloqueado la alarma no suena y no se envía la ubicación.'}
      </p>
    </section>
  );
}
