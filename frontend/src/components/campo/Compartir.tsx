import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Share2 } from 'lucide-react';
import { tomarUbicacion } from '../../services/custodiaCampo.service';
import {
  compartirPorWhatsApp, componerMensaje, guardarPreferenciaCompartir, hayHojaCompartir, leerPreferenciaCompartir, type DatosMensaje,
} from '../../utils/compartirCampo';
import '../common/controlesPropios.css';

/**
 * «Compartir al guardar» (como en Trace). La pantalla del viaje da el encabezado («GEM-0009 · Cliente») y dónde
 * mostrar un aviso corto; cada hoja que guarda algo (foto, novedad, marcación, parada) usa `useCompartir` para
 * mostrar la casilla y mandar el registro por WhatsApp en el mismo toque en que se guarda.
 */

interface ContextoCompartir {
  encabezado: string;
  /** Aviso corto (no es un error) que se ve en el cuerpo de la pantalla al cerrarse la hoja. */
  avisar: (mensaje: string) => void;
}

const CompartirContext = createContext<ContextoCompartir>({ encabezado: '', avisar: () => undefined });
export const ProveedorCompartir = CompartirContext.Provider;

/** Cada cuánto se refresca la ubicación que va en el mensaje mientras la hoja está abierta con la casilla marcada. */
const REFRESCO_UBICACION_MS = 12_000;

export interface DatosCompartir extends Omit<DatosMensaje, 'encabezado' | 'ubicacion'> {
  /** La foto que se guarda con el registro, si la hay: va con el mensaje cuando el celular deja compartir archivos. */
  foto?: Blob | null;
}

export function useCompartir() {
  const { encabezado, avisar } = useContext(CompartirContext);
  const [quiere, setQuiere] = useState(leerPreferenciaCompartir);
  // La ubicación se toma ANTES (al abrir la hoja y cada pocos segundos): al tocar «guardar» hay que llamar a la hoja
  // de compartir sin esperar nada, porque el navegador solo la deja abrir dentro del toque.
  const ubicacion = useRef<{ lat: number; lng: number } | null>(null);

  useEffect(() => {
    if (!quiere) return undefined;
    let vivo = true;
    const tomar = () => { void tomarUbicacion().then((u) => { if (vivo && u) ubicacion.current = { lat: u.lat, lng: u.lng }; }); };
    tomar();
    const t = window.setInterval(tomar, REFRESCO_UBICACION_MS);
    return () => { vivo = false; window.clearInterval(t); };
  }, [quiere]);

  const cambiar = useCallback((valor: boolean) => { setQuiere(valor); guardarPreferenciaCompartir(valor); }, []);

  /**
   * Manda el registro por WhatsApp si la casilla está marcada. SÍNCRONA: llamarla en el manejador del clic, antes de
   * cualquier `await`. Nunca lanza ni impide guardar; si la foto no puede ir con el mensaje, lo avisa en pantalla.
   */
  const compartir = useCallback((datos: DatosCompartir): void => {
    if (!quiere) return;
    try {
      const { foto, ...resto } = datos;
      const texto = componerMensaje({ ...resto, encabezado, ubicacion: ubicacion.current });
      const nombre = `${encabezado.split(' ')[0] || 'viaje'}-${resto.titulo}`;
      const r = compartirPorWhatsApp(texto, foto, nombre);
      if (r?.fotoPendiente) {
        avisar(r.via === 'enlace'
          ? 'Se abrió WhatsApp solo con el texto. Adjunta la foto a mano desde tu galería.'
          : 'Este celular no deja compartir la foto junto con el texto. Adjúntala a mano desde tu galería.');
      }
    } catch { /* compartir nunca debe impedir guardar */ }
  }, [quiere, encabezado, avisar]);

  return { quiere, cambiar, compartir };
}

/** La casilla «Compartir al guardar» de una hoja. Recuerda la última elección en el celular. */
export function CompartirAlGuardar({ control }: { control: Pick<ReturnType<typeof useCompartir>, 'quiere' | 'cambiar'> }) {
  const sinHoja = !hayHojaCompartir();
  return (
    <div className="cp-compartir">
      <label className="cp-interruptor">
        <input type="checkbox" className="chk-propio" checked={control.quiere} onChange={(e) => control.cambiar(e.target.checked)} />
        <span><Share2 size={18} aria-hidden="true" style={{ verticalAlign: '-3px', marginRight: 6 }} />Compartir al guardar</span>
      </label>
      {control.quiere && (
        <p className="cp-campo-ayuda" style={{ margin: 0 }}>
          {sinHoja
            ? 'Se abrirá WhatsApp con el mensaje. Si hay foto, tendrás que adjuntarla tú.'
            : 'Al guardar se abre la lista de aplicaciones: elige WhatsApp y el grupo.'}
        </p>
      )}
    </div>
  );
}
