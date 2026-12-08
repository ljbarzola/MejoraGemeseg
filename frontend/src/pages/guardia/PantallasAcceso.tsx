import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Delete, Link2, Loader2, RefreshCw, WifiOff } from 'lucide-react';
import {
  abrirSesionGuardia, aceptarConsentimientoGuardia, clasificarErrorGuardia, guardarSesionGuardia, guardarTokenCelularGuardia,
  vincularCelularGuardia, type SesionGuardadaGuardia,
} from '../../services/guardiaApp.service';
import type { EstadoCelularGuardia } from '../../types/guardia';

/** Mensaje de arriba de la pantalla; si cambia, se lleva a la vista (la pantalla puede tener scroll). */
function Mensaje({ tono, children }: { tono: 'error' | 'aviso'; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, []);
  return <div ref={ref} className={`gd-msg gd-msg--${tono}`} role={tono === 'error' ? 'alert' : 'status'}>{children}</div>;
}

/** Cabecera de las pantallas de acceso: marino con la marca y una línea #EE3B1B abajo (eco del logo). */
function CabeceraAcceso({ titulo, subtitulo }: { titulo: string; subtitulo?: string }) {
  return (
    <header className="gd-acceso-cab">
      <img className="gd-logo-acceso" src="/resources/logo-gemeseg-bgblue.png" alt="Gemeseg" />
      <h1 className="gd-acceso-titulo">{titulo}</h1>
      {subtitulo && <p className="gd-acceso-sub">{subtitulo}</p>}
    </header>
  );
}

export function Marco({ children, titulo = 'Guardia', subtitulo }: { children: ReactNode; titulo?: string; subtitulo?: string }) {
  return (
    <main className="gd-acceso">
      <CabeceraAcceso titulo={titulo} subtitulo={subtitulo} />
      <div className="gd-acceso-panel">{children}</div>
    </main>
  );
}

/** «ABCD-1234»: mayúsculas y el guion se pone solo. */
function formatearCodigo(texto: string): string {
  const limpio = texto.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return limpio.length > 4 ? `${limpio.slice(0, 4)}-${limpio.slice(4)}` : limpio;
}

export function PantallaVincular({ aviso, onVinculado }: { aviso: string; onVinculado: () => void }) {
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function vincular() {
    if (codigo.replace('-', '').length < 8) { setError('El código tiene 8 letras y números. Revísalo.'); return; }
    setError('');
    setEnviando(true);
    try {
      const r = await vincularCelularGuardia(codigo);
      guardarTokenCelularGuardia(r.token);
      onVinculado();
    } catch (err) {
      const c = clasificarErrorGuardia(err, 'Código incorrecto o vencido. Pide uno nuevo a la oficina.');
      setError(c.clase === 'sin_red' ? 'Sin señal. Conéctate e inténtalo otra vez.' : c.clase === 'reintentar' ? 'No se pudo vincular ahora. Inténtalo en un momento.' : c.mensaje);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Marco titulo="Vincular celular" subtitulo="Pide el código a la oficina.">
      {aviso && <Mensaje key={aviso} tono="aviso">{aviso}</Mensaje>}
      {error && <Mensaje key={error} tono="error">{error}</Mensaje>}
      <div className="gd-campo">
        <label htmlFor="gd-codigo" className="gd-etiqueta">Código de vinculación</label>
        <input
          id="gd-codigo"
          className="gd-input gd-input--codigo gd-input--grande"
          data-testid="vincular-codigo"
          value={codigo}
          onChange={(e) => setCodigo(formatearCodigo(e.target.value))}
          onKeyDown={(e) => { if (e.key === 'Enter') void vincular(); }}
          placeholder="XXXX-XXXX"
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
        />
      </div>
      <button type="button" className="gd-btn gd-btn--primario" data-testid="vincular" onClick={() => { void vincular(); }} disabled={enviando}>
        {enviando ? <Loader2 size={20} className="gd-gira" /> : <Link2 size={20} />} {enviando ? 'Vinculando…' : 'Vincular celular'}
      </button>
    </Marco>
  );
}

const TECLAS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'vacia', '0', 'borrar'] as const;

export function PantallaEntrar({ estado, aviso, pendientesSinEnviar, onEntrar }: {
  estado: EstadoCelularGuardia | null;
  aviso: string;
  pendientesSinEnviar: number;
  onEntrar: (s: SesionGuardadaGuardia) => void;
}) {
  const [cedula, setCedula] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function entrar(pinFinal = pin) {
    if (!cedula.trim()) { setError('Escribe tu cédula.'); return; }
    if (pinFinal.length < 4) { setError('Escribe tu PIN de 4 números.'); return; }
    setError('');
    setEnviando(true);
    try {
      const r = await abrirSesionGuardia(cedula.trim(), pinFinal);
      const s: SesionGuardadaGuardia = { token: r.sesion, nombre: r.nombre, cedula: r.cedula };
      guardarSesionGuardia(s);
      onEntrar(s);
    } catch (err) {
      const c = clasificarErrorGuardia(err, 'Cédula o PIN incorrectos.');
      setError(c.clase === 'sin_red' ? 'Sin señal. Para entrar se necesita señal.' : c.clase === 'reintentar' ? 'No se pudo entrar ahora. Inténtalo en un momento.' : c.mensaje);
      setPin('');
    } finally {
      setEnviando(false);
    }
  }

  function tecla(t: (typeof TECLAS)[number]) {
    if (t === 'borrar') { setPin((p) => p.slice(0, -1)); return; }
    if (t === 'vacia') return;
    setPin((p) => (p.length >= 4 ? p : p + t));
  }

  const puesto = estado?.celular.puestoNombre;
  return (
    <Marco titulo="Entrar" subtitulo={puesto ?? estado?.celular.nombre}>
      {aviso && <Mensaje key={aviso} tono="aviso">{aviso}</Mensaje>}
      {pendientesSinEnviar > 0 && <Mensaje tono="aviso">Hay {pendientesSinEnviar} registro{pendientesSinEnviar === 1 ? '' : 's'} sin enviar en este celular. Se enviarán cuando entre quien los hizo.</Mensaje>}
      {error && <Mensaje key={error} tono="error">{error}</Mensaje>}
      <div className="gd-campo">
        <label htmlFor="gd-cedula" className="gd-etiqueta">Cédula</label>
        <input
          id="gd-cedula"
          className="gd-input gd-input--grande"
          data-testid="entrar-cedula"
          value={cedula}
          onChange={(e) => setCedula(e.target.value.replace(/\D/g, '').slice(0, 13))}
          onKeyDown={(e) => { if (e.key === 'Enter') void entrar(); }}
          inputMode="numeric"
          autoComplete="off"
        />
      </div>
      <div className="gd-campo">
        <label htmlFor="gd-pin" className="gd-etiqueta">PIN</label>
        <div className="gd-pin">
          <div className="gd-pin-puntos" role="img" aria-label={`${pin.length} de 4 números`}>
            {[0, 1, 2, 3].map((i) => <span key={i} className={`gd-pin-punto${i < pin.length ? ' gd-pin-punto--lleno' : ''}`} />)}
          </div>
          <input
            id="gd-pin"
            className="gd-sr"
            data-testid="entrar-pin"
            type="password"
            inputMode="none"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
            onKeyDown={(e) => { if (e.key === 'Enter') void entrar(); }}
            maxLength={4}
            autoComplete="off"
          />
          <div className="gd-teclado" role="group" aria-label="Teclado del PIN">
            {TECLAS.map((t) => (
              <button
                key={t}
                type="button"
                className={`gd-tecla${t === 'vacia' ? ' gd-tecla--vacia' : ''}${t === 'borrar' ? ' gd-tecla--borrar' : ''}`}
                aria-label={t === 'borrar' ? 'Borrar' : t}
                aria-hidden={t === 'vacia' ? true : undefined}
                tabIndex={t === 'vacia' ? -1 : undefined}
                onClick={() => tecla(t)}
                disabled={enviando || t === 'vacia'}
              >
                {t === 'borrar' ? <Delete size={24} /> : t === 'vacia' ? '' : t}
              </button>
            ))}
          </div>
        </div>
      </div>
      <button type="button" className="gd-btn gd-btn--primario" data-testid="entrar" onClick={() => { void entrar(); }} disabled={enviando}>
        {enviando ? <Loader2 size={20} className="gd-gira" /> : null} {enviando ? 'Entrando…' : 'Entrar'}
      </button>
      <p className="gd-nota">Si olvidaste tu PIN, pide uno nuevo a la oficina.</p>
    </Marco>
  );
}

export function PantallaConsentimiento({ consentimiento, onAceptado, onSalir }: {
  consentimiento: EstadoCelularGuardia['consentimiento'];
  onAceptado: () => void;
  onSalir: () => void;
}) {
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function aceptar() {
    setError('');
    setEnviando(true);
    try {
      await aceptarConsentimientoGuardia(consentimiento.version);
      onAceptado();
    } catch (err) {
      const c = clasificarErrorGuardia(err, 'No se pudo guardar. Inténtalo otra vez.');
      setError(c.clase === 'sin_red' ? 'Sin señal. Se necesita señal para aceptar.' : c.mensaje);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <main className="gd-acceso">
      <CabeceraAcceso titulo="Antes de empezar" />
      <div className="gd-acceso-panel">
        {error && <Mensaje key={error} tono="error">{error}</Mensaje>}
        <p className="gd-acceso-texto" data-testid="consentimiento-texto">{consentimiento.texto}</p>
        <button type="button" className="gd-btn gd-btn--primario" data-testid="aceptar-consentimiento" onClick={() => { void aceptar(); }} disabled={enviando}>
          {enviando ? <Loader2 size={20} className="gd-gira" /> : null} {enviando ? 'Guardando…' : 'Continuar'}
        </button>
        <button type="button" className="gd-btn-texto" data-testid="btn-salir" onClick={onSalir}>Salir</button>
      </div>
    </main>
  );
}

export function PantallaSinConexion({ onReintentar }: { onReintentar: () => void }) {
  return (
    <Marco titulo="Sin señal" subtitulo="No hay datos guardados en este celular.">
      <div className="gd-icono-grande" aria-hidden="true"><WifiOff size={32} /></div>
      <button type="button" className="gd-btn gd-btn--primario" onClick={onReintentar}><RefreshCw size={20} /> Reintentar</button>
    </Marco>
  );
}
