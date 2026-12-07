/**
 * Dictado por voz en la pantalla de campo (`/campo`): ayudas puras sobre la Web Speech API del navegador.
 *
 * Chrome en Android reconoce la voz EN LOS SERVIDORES de Google: sin internet falla con el error «network». Por eso
 * el dictado se ofrece solo cuando hay API y conexión; si no, el custodio usa el micrófono del teclado (Gboard),
 * que sí puede dictar sin internet. Estas funciones no tocan React: el botón y el estado están en
 * `components/campo/Dictado.tsx`.
 *
 * Dentro de la app de Android («Gemeseg Custodio») `constructorVoz()` devuelve un reconocedor NATIVO con la misma
 * forma que el del navegador (`ReconocimientoVoz`), así `Dictado.tsx` no cambia: el reconocedor de Android usa el
 * paquete de voz en español del celular y por eso dicta también sin internet (si el paquete está descargado).
 */

import { detenerVoz, escucharVoz, esNativo, vozNativaDisponible } from './nativoCampo';

// ---- Tipos mínimos de la API (TypeScript no los trae) ----

interface AlternativaVoz { readonly transcript: string }
interface ResultadoVoz { readonly isFinal: boolean; readonly length: number; readonly [i: number]: AlternativaVoz }
export interface EventoResultadoVoz extends Event { readonly resultIndex: number; readonly results: { readonly length: number; readonly [i: number]: ResultadoVoz } }
export interface EventoErrorVoz extends Event { readonly error: string }

export interface ReconocimientoVoz {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: EventoResultadoVoz) => void) | null;
  onerror: ((e: EventoErrorVoz) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type ConstructorVoz = new () => ReconocimientoVoz;

/**
 * El reconocedor de Android con la forma de `SpeechRecognition`. Escucha UNA frase por sesión (como la API del
 * navegador con `continuous = false`); `Dictado.tsx` lo reabre solo mientras la persona siga dictando. No muestra
 * texto a medias: entrega la frase completa cuando la persona calla.
 */
class ReconocimientoVozNativo implements ReconocimientoVoz {
  lang = 'es-EC';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onresult: ((e: EventoResultadoVoz) => void) | null = null;
  onerror: ((e: EventoErrorVoz) => void) | null = null;
  onend: (() => void) | null = null;
  private cortado = false;

  start(): void { void this.correr(); }

  /** Termina de escuchar y deja llegar lo último que se alcanzó a oír. */
  stop(): void { void detenerVoz(); }

  /** Termina de escuchar y descarta lo que llegue. */
  abort(): void { this.cortado = true; void detenerVoz(); }

  private async correr(): Promise<void> {
    const r = await escucharVoz(this.lang);
    if (this.cortado) return;
    if ('texto' in r) {
      const alternativa: AlternativaVoz = { transcript: r.texto };
      const resultado: ResultadoVoz = { isFinal: true, length: 1, 0: alternativa };
      this.onresult?.(Object.assign(new Event('result'), { resultIndex: 0, results: { length: 1, 0: resultado } }));
    } else {
      this.onerror?.(Object.assign(new Event('error'), { error: r.error }));
    }
    this.onend?.();
  }
}

/** El reconocedor de voz del navegador (o el de la app de Android), o null si no hay (Firefox, algunos navegadores integrados). */
export function constructorVoz(): ConstructorVoz | null {
  if (typeof window === 'undefined') return null;
  if (esNativo() && vozNativaDisponible()) return ReconocimientoVozNativo;
  const w = window as unknown as { SpeechRecognition?: ConstructorVoz; webkitSpeechRecognition?: ConstructorVoz };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const hayDictado = (): boolean => constructorVoz() !== null;

/** Dictar con el reconocedor de la app de Android: funciona sin internet si el celular tiene el paquete de voz en español. */
export const dictadoSinInternet = (): boolean => esNativo() && vozNativaDisponible();

/** Idioma preferido y el de respaldo si el navegador no reconoce «es-EC». */
export const IDIOMA_DICTADO = 'es-EC';
export const IDIOMA_RESPALDO = 'es-ES';

/** Pega lo dictado al final del texto que ya había (con un espacio entre los dos) y respeta el máximo del campo. */
export function unirDictado(base: string, dicho: string, maxLength?: number): string {
  const nuevo = dicho.replace(/\s+/g, ' ').trim();
  if (!nuevo) return base;
  const separador = !base || /\s$/.test(base) ? '' : ' ';
  const texto = `${base}${separador}${nuevo}`;
  return maxLength ? texto.slice(0, maxLength) : texto;
}

// ---- Aviso de una sola vez («usa el micrófono del teclado») ----

const K_TIP = 'campo:dictado:tip-visto';
let tipVisto: boolean | null = null;
let duenoTip: object | null = null;

function leerTipVisto(): boolean {
  if (tipVisto !== null) return tipVisto;
  try { tipVisto = localStorage.getItem(K_TIP) === '1'; } catch { tipVisto = false; }
  return tipVisto;
}

/**
 * Pide mostrar el aviso. Solo UN campo de la pantalla lo muestra, y solo la primera vez en este celular: el que lo
 * pide primero queda como dueño (volver a pedirlo desde el mismo campo es seguro) y queda anotado como visto.
 */
export function pedirAvisoUnaVez(dueno: object): boolean {
  if (duenoTip === dueno) return true;
  if (duenoTip !== null || leerTipVisto()) return false;
  duenoTip = dueno;
  tipVisto = true;
  try { localStorage.setItem(K_TIP, '1'); } catch { /* sin almacenamiento: se vuelve a mostrar la próxima vez */ }
  return true;
}
