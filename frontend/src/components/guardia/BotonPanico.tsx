import { useEffect, useRef, useState } from 'react';
import { Siren } from 'lucide-react';
import { TIPO_PANICO_LABEL, type TipoPanico } from '../../types/guardia';
import { Panel } from './Hoja';

const MANTENER_MS = 2000;
const TIPOS = Object.keys(TIPO_PANICO_LABEL) as TipoPanico[];

/**
 * Botón de pánico. Para evitar toques por error: mantenerlo presionado 2 s (anillo de progreso) lo manda de una vez;
 * un toque corto abre un panel para elegir el tipo y confirmar.
 */
export default function BotonPanico({ onEnviar }: { onEnviar: (tipo: TipoPanico) => void }) {
  const [presionado, setPresionado] = useState(false);
  const [panel, setPanel] = useState(false);
  const [tipo, setTipo] = useState<TipoPanico>('PANICO');
  const temporizador = useRef(0);
  const disparado = useRef(false);

  useEffect(() => () => window.clearTimeout(temporizador.current), []);

  function empezar() {
    disparado.current = false;
    setPresionado(true);
    window.clearTimeout(temporizador.current);
    temporizador.current = window.setTimeout(() => {
      disparado.current = true;
      setPresionado(false);
      try { navigator.vibrate?.(200); } catch { /* sin vibración */ }
      onEnviar('PANICO');
    }, MANTENER_MS);
  }
  function soltar() {
    window.clearTimeout(temporizador.current);
    setPresionado(false);
  }

  return (
    <>
      <button
        type="button"
        className={`gd-panico${presionado ? ' gd-panico--presionado' : ''}`}
        data-testid="btn-panico"
        aria-label="Pánico: mantén presionado 2 segundos o toca para elegir"
        onPointerDown={empezar}
        onPointerUp={soltar}
        onPointerLeave={soltar}
        onPointerCancel={soltar}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => { if (!disparado.current) { setTipo('PANICO'); setPanel(true); } disparado.current = false; }}
      >
        <svg className="gd-panico-anillo" viewBox="0 0 100 100" aria-hidden="true">
          <circle cx="50" cy="50" r="46" />
        </svg>
        <Siren size={24} aria-hidden="true" />
        <span>Pánico</span>
      </button>
      {panel && (
        <Panel
          titulo="¿Enviar alerta a la central?"
          tono="alerta"
          onCerrar={() => setPanel(false)}
          acciones={(
            <>
              <button type="button" className="gd-btn gd-btn--peligro" data-testid="panico-confirmar" onClick={() => { setPanel(false); onEnviar(tipo); }}>
                <Siren size={20} /> Enviar alerta
              </button>
              <button type="button" className="gd-btn gd-btn--suave" onClick={() => setPanel(false)}>Cancelar</button>
            </>
          )}
        >
          <div className="gd-chips gd-chips--panico" role="radiogroup" aria-label="Tipo de emergencia">
            {TIPOS.map((t) => (
              <button key={t} type="button" role="radio" aria-checked={tipo === t} className={`gd-chip${tipo === t ? ' gd-chip--on' : ''}`} onClick={() => setTipo(t)}>
                {TIPO_PANICO_LABEL[t]}
              </button>
            ))}
          </div>
          <p className="gd-nota">No reemplaza la radio ni el 911.</p>
        </Panel>
      )}
    </>
  );
}
