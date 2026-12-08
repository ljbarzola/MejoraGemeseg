import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import {
  IDIOMA_DICTADO_GUARDIA, IDIOMA_RESPALDO_GUARDIA, constructorVozGuardia, unirDictadoGuardia,
  type EventoErrorVozGuardia, type EventoResultadoVozGuardia, type ReconocimientoVozGuardia,
} from '../../utils/dictadoGuardia';

/**
 * Texto libre con micrófono para la app del guardia. Lo dictado se AGREGA al final de lo escrito y pasa por el mismo
 * `onChange` que el teclado. Sin reconocimiento de voz en el navegador el botón no aparece; sin internet queda
 * apagado y se sugiere el micrófono del teclado.
 */

type Fallo = '' | 'nada' | 'permiso' | 'microfono' | 'red';
const MENSAJE: Record<Exclude<Fallo, ''>, string> = {
  nada: 'No se escuchó nada. Toca el micrófono otra vez.',
  permiso: 'Permite el micrófono en el navegador, o usa el micrófono del teclado.',
  microfono: 'No se pudo usar el micrófono. Usa el del teclado.',
  red: 'Sin internet: usa el micrófono del teclado para dictar.',
};

export default function TextoDictado({
  id, value, onChange, placeholder, maxLength = 2000, filas = 4, invalido, testId,
}: {
  id: string;
  value: string;
  onChange: (t: string) => void;
  placeholder?: string;
  maxLength?: number;
  filas?: number;
  invalido?: boolean;
  testId?: string;
}) {
  const Ctor = constructorVozGuardia();
  const [enLinea, setEnLinea] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  const [escuchando, setEscuchando] = useState(false);
  const [fallo, setFallo] = useState<Fallo>('');
  const rec = useRef<ReconocimientoVozGuardia | null>(null);
  const quiere = useRef(false);
  const actual = useRef(value);
  const base = useRef(value);
  const hubo = useRef(false);
  const huboAqui = useRef(false);
  const huboError = useRef(false);
  const idioma = useRef(IDIOMA_DICTADO_GUARDIA);
  const onChangeRef = useRef(onChange);
  actual.current = value;
  onChangeRef.current = onChange;

  useEffect(() => {
    const on = () => setEnLinea(true);
    const off = () => setEnLinea(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  const soltar = useCallback(() => {
    const r = rec.current;
    rec.current = null;
    if (!r) return;
    r.onresult = null; r.onerror = null; r.onend = null;
    try { r.abort(); } catch { /* ya parado */ }
  }, []);

  const arrancar = useCallback((lang: string) => {
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = lang;
    r.continuous = false;
    r.interimResults = true;
    r.maxAlternatives = 1;
    base.current = actual.current;
    huboAqui.current = false;
    huboError.current = false;
    let otroIdioma = false;
    r.onresult = (e: EventoResultadoVozGuardia) => {
      let dicho = '';
      for (let i = 0; i < e.results.length; i += 1) dicho += e.results[i][0].transcript;
      if (!dicho.trim()) return;
      huboAqui.current = true;
      hubo.current = true;
      const nuevo = unirDictadoGuardia(base.current, dicho, maxLength);
      actual.current = nuevo;
      onChangeRef.current(nuevo);
    };
    r.onerror = (e: EventoErrorVozGuardia) => {
      switch (e.error) {
        case 'aborted': return;
        case 'no-speech': if (!hubo.current) setFallo('nada'); break;
        case 'language-not-supported':
          if (lang === IDIOMA_DICTADO_GUARDIA) { otroIdioma = true; idioma.current = IDIOMA_RESPALDO_GUARDIA; return; }
          setFallo('microfono'); break;
        case 'network': setFallo('red'); break;
        case 'not-allowed': case 'service-not-allowed': setFallo('permiso'); break;
        default: setFallo('microfono');
      }
      huboError.current = true;
    };
    r.onend = () => {
      if (rec.current !== r) return;
      rec.current = null;
      if (otroIdioma && quiere.current) { arrancar(IDIOMA_RESPALDO_GUARDIA); return; }
      if (quiere.current && !huboError.current && huboAqui.current) { arrancar(idioma.current); return; }
      quiere.current = false;
      setEscuchando(false);
    };
    rec.current = r;
    try { r.start(); } catch { rec.current = null; quiere.current = false; setEscuchando(false); setFallo('microfono'); }
  }, [Ctor, maxLength]);

  const parar = useCallback(() => {
    if (!quiere.current) return;
    quiere.current = false;
    setEscuchando(false);
    try { rec.current?.stop(); } catch { soltar(); }
  }, [soltar]);

  useEffect(() => {
    const alOcultar = () => { if (document.visibilityState === 'hidden') parar(); };
    document.addEventListener('visibilitychange', alOcultar);
    return () => { document.removeEventListener('visibilitychange', alOcultar); quiere.current = false; soltar(); };
  }, [parar, soltar]);

  function tocarMic() {
    if (!enLinea) { setFallo('red'); return; }
    if (escuchando) { parar(); return; }
    quiere.current = true;
    hubo.current = false;
    idioma.current = IDIOMA_DICTADO_GUARDIA;
    setFallo('');
    setEscuchando(true);
    arrancar(IDIOMA_DICTADO_GUARDIA);
  }

  return (
    <div className="gd-dictado">
      <div className="gd-dictado-fila">
        <textarea
          id={id}
          className="gd-input gd-textarea"
          rows={filas}
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          aria-invalid={invalido || undefined}
          data-testid={testId}
          onChange={(e) => { parar(); onChange(e.target.value); }}
        />
        {Ctor && (
          <button
            type="button"
            className={`gd-mic${escuchando ? ' gd-mic--on' : ''}${!enLinea ? ' gd-mic--off' : ''}`}
            aria-label={escuchando ? 'Terminar de dictar' : 'Dictar con la voz'}
            aria-pressed={escuchando}
            onClick={tocarMic}
          >
            {escuchando ? <Square size={22} fill="currentColor" /> : <Mic size={26} />}
          </button>
        )}
      </div>
      {escuchando && <p className="gd-ayuda gd-ayuda--viva" role="status">Escuchando… toca el cuadro para terminar</p>}
      {!escuchando && fallo && <p className="gd-ayuda" role="status">{MENSAJE[fallo]}</p>}
    </div>
  );
}
