import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic } from 'lucide-react';
import {
  IDIOMA_DICTADO, IDIOMA_RESPALDO, constructorVoz, dictadoSinInternet, pedirAvisoUnaVez, unirDictado,
  type EventoErrorVoz, type EventoResultadoVoz, type ReconocimientoVoz,
} from '../../utils/dictadoCampo';

/**
 * Dictado por voz para los textos libres de la pantalla de campo. Un solo componente (`CampoTextoDictado`) que se
 * usa en TODOS los campos de texto libre: es el campo de siempre más un botón de micrófono al lado. Lo dictado se
 * AGREGA al final de lo que ya está escrito y pasa por el mismo `onChange` que el teclado, así que el borrador, las
 * validaciones y el máximo de caracteres siguen funcionando igual.
 *
 * Si el navegador no trae reconocimiento de voz el botón se oculta; sin internet queda apagado (Chrome en Android
 * reconoce la voz en los servidores de Google). En los dos casos se avisa UNA vez que el micrófono del teclado
 * (Gboard) dicta sin internet.
 */

const TEXTO_SIN_INTERNET = 'Sin internet usa el micrófono del teclado (Gboard) para dictar.';
const TEXTO_SIN_API = 'Este navegador no dicta por voz. Usa el micrófono del teclado (Gboard) para dictar.';

type Fallo = '' | 'nada' | 'permiso' | 'microfono' | 'red';

const MENSAJE_FALLO: Record<Exclude<Fallo, ''>, string> = {
  nada: 'No se escuchó nada. Toca el micrófono e inténtalo otra vez.',
  permiso: 'Permite el micrófono en el navegador para dictar. Mientras tanto usa el micrófono del teclado (Gboard).',
  microfono: 'No se pudo usar el micrófono del celular. Usa el del teclado (Gboard).',
  red: TEXTO_SIN_INTERNET,
};

/** Dentro de la app de Android los mensajes cambian: el permiso se da en los ajustes de la app y «sin internet» significa que falta el paquete de voz. */
const MENSAJE_FALLO_APP: Record<Exclude<Fallo, ''>, string> = {
  ...MENSAJE_FALLO,
  permiso: 'Permite el micrófono a Gemeseg Custodio (Ajustes → Aplicaciones → Gemeseg Custodio → Permisos). Mientras tanto usa el micrófono del teclado (Gboard).',
  red: 'Para dictar sin internet descarga el español en Ajustes → Idioma y entrada → Voz. Mientras tanto usa el micrófono del teclado (Gboard).',
};

function useDictado(valor: string, alTexto: (t: string) => void, maxLength?: number) {
  const Ctor = constructorVoz();
  // La app de Android dicta con el paquete de voz del celular: sin internet sigue funcionando.
  const sinInternetOk = dictadoSinInternet();
  const [enLinea, setEnLinea] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  const [escuchando, setEscuchando] = useState(false);
  const [fallo, setFallo] = useState<Fallo>('');

  const rec = useRef<ReconocimientoVoz | null>(null);
  const quiereEscuchar = useRef(false);
  const textoActual = useRef(valor);
  const base = useRef(valor);
  const hubo = useRef(false); // hubo voz en esta tanda de dictado
  const huboAqui = useRef(false); // hubo voz en la sesión actual del reconocedor
  const huboError = useRef(false);
  const idioma = useRef(IDIOMA_DICTADO);
  const alTextoRef = useRef(alTexto);
  textoActual.current = valor;
  alTextoRef.current = alTexto;

  useEffect(() => {
    const alConectar = () => setEnLinea(true);
    const alDesconectar = () => setEnLinea(false);
    window.addEventListener('online', alConectar);
    window.addEventListener('offline', alDesconectar);
    return () => { window.removeEventListener('online', alConectar); window.removeEventListener('offline', alDesconectar); };
  }, []);

  const soltar = useCallback(() => {
    const r = rec.current;
    rec.current = null;
    if (!r) return;
    r.onresult = null; r.onerror = null; r.onend = null;
    try { r.abort(); } catch { /* ya estaba parado */ }
  }, []);

  const terminar = useCallback(() => {
    quiereEscuchar.current = false;
    setEscuchando(false);
  }, []);

  const arrancar = useCallback((lang: string) => {
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = lang;
    r.continuous = false; // una frase por sesión; se reabre sola mientras siga el dictado (evita el texto repetido de Android)
    r.interimResults = true;
    r.maxAlternatives = 1;
    base.current = textoActual.current;
    huboAqui.current = false;
    huboError.current = false;
    let reintentarIdioma = false;

    r.onresult = (e: EventoResultadoVoz) => {
      let dicho = '';
      for (let i = 0; i < e.results.length; i += 1) dicho += e.results[i][0].transcript;
      if (!dicho.trim()) return;
      huboAqui.current = true;
      hubo.current = true;
      const nuevo = unirDictado(base.current, dicho, maxLength);
      textoActual.current = nuevo;
      alTextoRef.current(nuevo);
    };
    r.onerror = (e: EventoErrorVoz) => {
      switch (e.error) {
        case 'aborted': return;
        case 'no-speech':
          // Si ya había dictado algo, el silencio final es solo el fin del dictado.
          if (!hubo.current) setFallo('nada');
          break;
        case 'language-not-supported':
          if (lang === IDIOMA_DICTADO) { reintentarIdioma = true; idioma.current = IDIOMA_RESPALDO; return; }
          setFallo('microfono');
          break;
        case 'network': setFallo('red'); break;
        case 'not-allowed': case 'service-not-allowed': setFallo('permiso'); break;
        default: setFallo('microfono');
      }
      huboError.current = true;
    };
    r.onend = () => {
      if (rec.current !== r) return;
      rec.current = null;
      if (reintentarIdioma && quiereEscuchar.current) { arrancar(IDIOMA_RESPALDO); return; }
      // Mientras la persona no lo detenga, se reabre para seguir escuchando después de cada pausa.
      if (quiereEscuchar.current && !huboError.current && huboAqui.current) { arrancar(idioma.current); return; }
      terminar();
    };
    rec.current = r;
    try { r.start(); } catch { rec.current = null; terminar(); setFallo('microfono'); }
  }, [Ctor, maxLength, terminar]);

  const iniciar = useCallback(() => {
    if (!Ctor || quiereEscuchar.current) return;
    quiereEscuchar.current = true;
    hubo.current = false;
    idioma.current = IDIOMA_DICTADO;
    setFallo('');
    setEscuchando(true);
    arrancar(IDIOMA_DICTADO);
  }, [Ctor, arrancar]);

  const parar = useCallback(() => {
    if (!quiereEscuchar.current) return;
    quiereEscuchar.current = false;
    setEscuchando(false);
    // `stop` deja llegar lo último que se alcanzó a oír; `onend` limpia el reconocedor.
    try { rec.current?.stop(); } catch { soltar(); }
  }, [soltar]);

  // Al salir de la hoja o ponerse la pantalla en segundo plano el micrófono se apaga.
  useEffect(() => {
    const alOcultar = () => { if (document.visibilityState === 'hidden') parar(); };
    document.addEventListener('visibilitychange', alOcultar);
    return () => {
      document.removeEventListener('visibilitychange', alOcultar);
      quiereEscuchar.current = false;
      soltar();
    };
  }, [parar, soltar]);

  return { hayApi: !!Ctor, sinInternet: !enLinea && !sinInternetOk, escuchando, fallo, iniciar, parar };
}

/**
 * Campo de texto libre con micrófono. Es el `<input>` o `<textarea>` de siempre (los estilos `.cp-campo` ya los
 * cubren): va DENTRO de un `<Campo>` y recibe el mismo `id` que el `<Campo>`.
 */
export default function CampoTextoDictado({
  id, value, onChange, multiline = false, maxLength, placeholder, invalido, autoComplete = 'off',
}: {
  id: string;
  value: string;
  onChange: (texto: string) => void;
  multiline?: boolean;
  maxLength?: number;
  placeholder?: string;
  invalido?: boolean;
  autoComplete?: string;
}) {
  const d = useDictado(value, onChange, maxLength);
  const dueno = useRef({});
  const [avisoUnaVez, setAvisoUnaVez] = useState(false);
  const [avisoPedido, setAvisoPedido] = useState(false);
  const noDisponible = !d.hayApi || d.sinInternet;

  // El aviso de «usa el micrófono del teclado» sale una sola vez por celular, en un solo campo de la pantalla.
  useEffect(() => {
    if (noDisponible && pedirAvisoUnaVez(dueno.current)) setAvisoUnaVez(true);
  }, [noDisponible]);

  const comun = {
    id, value, maxLength, placeholder, autoComplete,
    'aria-invalid': invalido || undefined,
    onChange: (e: { target: { value: string } }) => { d.parar(); onChange(e.target.value); },
  };
  const textoAviso = !d.hayApi ? TEXTO_SIN_API : TEXTO_SIN_INTERNET;

  return (
    <>
      <div className="cp-dictado">
        {multiline ? <textarea {...comun} /> : <input {...comun} />}
        {d.hayApi && (
          <button
            type="button"
            className={`cp-mic${d.escuchando ? ' cp-mic--on' : ''}${d.sinInternet ? ' cp-mic--off' : ''}`}
            aria-label={d.escuchando ? 'Terminar de dictar' : 'Dictar con el micrófono'}
            aria-pressed={d.escuchando}
            aria-disabled={d.sinInternet || undefined}
            onClick={() => {
              if (d.sinInternet) { setAvisoPedido(true); return; }
              if (d.escuchando) d.parar(); else d.iniciar();
            }}
          >
            <Mic size={24} />
          </button>
        )}
      </div>
      {d.escuchando && <span className="cp-dictado-estado" role="status">Escuchando… toca para terminar</span>}
      {!d.escuchando && d.fallo && <span className="cp-campo-ayuda" role="status">{(dictadoSinInternet() ? MENSAJE_FALLO_APP : MENSAJE_FALLO)[d.fallo]}</span>}
      {noDisponible && (avisoUnaVez || avisoPedido) && !d.escuchando && d.fallo !== 'red' && (
        <span className="cp-campo-ayuda" role="status">{textoAviso}</span>
      )}
    </>
  );
}
