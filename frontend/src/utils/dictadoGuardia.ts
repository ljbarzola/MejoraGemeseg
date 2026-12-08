/**
 * Dictado por voz de la app del guardia: ayudas sobre la Web Speech API del navegador (copia reducida de la del
 * custodio, sin la app nativa). Chrome en Android reconoce la voz en los servidores de Google: sin internet falla,
 * y entonces se sugiere el micrófono del teclado (Gboard), que sí dicta sin internet.
 */

interface AlternativaVoz { readonly transcript: string }
interface ResultadoVoz { readonly isFinal: boolean; readonly length: number; readonly [i: number]: AlternativaVoz }
export interface EventoResultadoVozGuardia extends Event { readonly resultIndex: number; readonly results: { readonly length: number; readonly [i: number]: ResultadoVoz } }
export interface EventoErrorVozGuardia extends Event { readonly error: string }

export interface ReconocimientoVozGuardia {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: EventoResultadoVozGuardia) => void) | null;
  onerror: ((e: EventoErrorVozGuardia) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type ConstructorVoz = new () => ReconocimientoVozGuardia;

export function constructorVozGuardia(): ConstructorVoz | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: ConstructorVoz; webkitSpeechRecognition?: ConstructorVoz };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const IDIOMA_DICTADO_GUARDIA = 'es-EC';
export const IDIOMA_RESPALDO_GUARDIA = 'es-ES';

/** Pega lo dictado al final de lo que ya había escrito, con un espacio, sin pasar del máximo. */
export function unirDictadoGuardia(base: string, dicho: string, maxLength?: number): string {
  const nuevo = dicho.replace(/\s+/g, ' ').trim();
  if (!nuevo) return base;
  const sep = !base || /\s$/.test(base) ? '' : ' ';
  const texto = `${base}${sep}${nuevo}`;
  return maxLength ? texto.slice(0, maxLength) : texto;
}
