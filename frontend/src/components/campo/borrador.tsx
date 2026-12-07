import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Borradores de la pantalla de campo: lo que el custodio va escribiendo en un formulario (novedad, observación,
 * comentario de una foto, datos de la guía, llegada) se guarda en el celular mientras escribe, por viaje y por
 * formulario. Si sale de la pantalla (apaga una alarma, cambia de aplicación, el navegador recarga la página) y
 * vuelve, el formulario se abre con su texto. Se borra al guardar bien y caduca a las 12 horas.
 * Todo va envuelto en try/catch: sin almacenamiento la pantalla funciona igual, solo que sin borradores.
 */

const PREFIJO = 'campo:borrador:';
const VIDA_MS = 12 * 3600_000;

interface Guardado<T> { t: number; v: T }

const clave = (viajeId: number, formulario: string) => `${PREFIJO}${viajeId}:${formulario}`;

export function leerBorrador<T>(viajeId: number, formulario: string): T | null {
  try {
    const bruto = localStorage.getItem(clave(viajeId, formulario));
    if (!bruto) return null;
    const g = JSON.parse(bruto) as Guardado<T>;
    if (!g || typeof g.t !== 'number' || Date.now() - g.t > VIDA_MS) {
      localStorage.removeItem(clave(viajeId, formulario));
      return null;
    }
    return g.v ?? null;
  } catch { return null; }
}

export function guardarBorrador<T>(viajeId: number, formulario: string, valor: T): void {
  try { localStorage.setItem(clave(viajeId, formulario), JSON.stringify({ t: Date.now(), v: valor } satisfies Guardado<T>)); } catch { /* sin almacenamiento */ }
}

export function borrarBorrador(viajeId: number, formulario: string): void {
  try { localStorage.removeItem(clave(viajeId, formulario)); } catch { /* sin almacenamiento */ }
}

/** El viaje al que pertenecen los borradores de los formularios que están dentro. */
const ViajeBorradorContext = createContext<number>(0);
export function ViajeBorrador({ viajeId, children }: { viajeId: number; children: ReactNode }) {
  return <ViajeBorradorContext.Provider value={viajeId}>{children}</ViajeBorradorContext.Provider>;
}

export interface ControlBorrador<T> {
  valor: T;
  /** Cambia solo algunos campos del formulario. */
  poner: (parcial: Partial<T>) => void;
  /** El formulario se abrió con texto recuperado de una vez anterior. */
  recuperado: boolean;
  /** Se guardó bien: se borra el borrador y deja de guardarse. */
  terminar: () => void;
  /** «Empezar de nuevo»: vuelve a los valores iniciales y borra el borrador. */
  reiniciar: () => void;
}

/**
 * Estado de un formulario que se guarda como borrador. `inicial` son los valores de un formulario vacío; lo que se
 * recupera se monta encima. Con valores iguales a los iniciales no queda borrador.
 */
export function useBorrador<T extends object>(formulario: string, inicial: T): ControlBorrador<T> {
  const viajeId = useContext(ViajeBorradorContext);
  const base = useRef(inicial);
  const textoBase = useRef(JSON.stringify(inicial));
  const [valor, setValor] = useState<T>(() => {
    const guardado = viajeId ? leerBorrador<Partial<T>>(viajeId, formulario) : null;
    return guardado ? { ...base.current, ...guardado } : base.current;
  });
  const [recuperado, setRecuperado] = useState(() => !!viajeId && JSON.stringify(valor) !== textoBase.current);
  const terminado = useRef(false);

  useEffect(() => {
    if (!viajeId || terminado.current) return;
    if (JSON.stringify(valor) === textoBase.current) borrarBorrador(viajeId, formulario);
    else guardarBorrador(viajeId, formulario, valor);
  }, [valor, viajeId, formulario]);

  const poner = useCallback((parcial: Partial<T>) => setValor((v) => ({ ...v, ...parcial })), []);
  const terminar = useCallback(() => {
    terminado.current = true;
    if (viajeId) borrarBorrador(viajeId, formulario);
  }, [viajeId, formulario]);
  const reiniciar = useCallback(() => {
    setValor(base.current);
    setRecuperado(false);
    if (viajeId) borrarBorrador(viajeId, formulario);
  }, [viajeId, formulario]);

  return { valor, poner, recuperado, terminar, reiniciar };
}

/** Aviso «Recuperamos lo que habías escrito» con la salida para empezar de cero. */
export function AvisoBorrador({ control }: { control: Pick<ControlBorrador<object>, 'recuperado' | 'reiniciar'> }) {
  if (!control.recuperado) return null;
  return (
    <div className="cp-msg cp-msg--aviso" role="status">
      Recuperamos lo que estabas escribiendo.
      <div><button type="button" onClick={control.reiniciar}>Empezar de nuevo</button></div>
    </div>
  );
}

// ---- Hoja abierta: para volver a abrirla tras una recarga ----

const claveHoja = (viajeId: number) => `campo:hoja:${viajeId}`;

export function leerHojaAbierta<T>(viajeId: number): T | null {
  try {
    const bruto = localStorage.getItem(claveHoja(viajeId));
    if (!bruto) return null;
    const g = JSON.parse(bruto) as Guardado<T>;
    if (!g || typeof g.t !== 'number' || Date.now() - g.t > VIDA_MS) return null;
    return g.v ?? null;
  } catch { return null; }
}

export function guardarHojaAbierta<T>(viajeId: number, hoja: T | null): void {
  try {
    if (hoja === null) localStorage.removeItem(claveHoja(viajeId));
    else localStorage.setItem(claveHoja(viajeId), JSON.stringify({ t: Date.now(), v: hoja } satisfies Guardado<T>));
  } catch { /* sin almacenamiento */ }
}
