/**
 * Alarma de la marcación en el celular (Fase C): sonido, vibración, aviso del sistema y pantalla encendida.
 *
 * Dentro de la app de Android («Gemeseg Custodio», `utils/nativoCampo.ts`) la pantalla se mantiene encendida con el
 * sistema y la alarma real son avisos programados por Android que suenan aunque el celular esté bloqueado; lo de
 * este archivo sigue siendo el respaldo y lo único que existe en el navegador.
 *
 * Límites de la web que todo esto respeta (la app de Android los quita):
 *  - El sonido solo se puede reproducir si el navegador lo permitió con un TOQUE del custodio: `desbloquearAudio`
 *    se llama desde el toque de «Salimos» o desde «Activar alarma». Si el navegador lo vuelve a suspender (pantalla
 *    apagada un rato), `estadoAudio()` lo dice y la pantalla ofrece «Activar alarma» otra vez.
 *  - Con el celular bloqueado o la pestaña en segundo plano no se puede garantizar nada: por eso la pantalla pide
 *    dejarla abierta con la pantalla encendida (Wake Lock) y la oficina se entera igual por el servidor.
 *  - La vibración solo funciona en Android (Chrome) y después de que la persona tocó la página.
 */

import { mantenerPantallaNativa, pantallaNativaDisponible } from './nativoCampo';

export type EstadoAudio = 'activo' | 'bloqueado' | 'no_disponible';

let contexto: AudioContext | null = null;
const oyentes = new Set<() => void>();

function crearContexto(): AudioContext | null {
  if (contexto) return contexto;
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    contexto = new Ctor();
    contexto.addEventListener('statechange', () => oyentes.forEach((f) => f()));
  } catch {
    contexto = null;
  }
  return contexto;
}

export function estadoAudio(): EstadoAudio {
  if (typeof window === 'undefined') return 'no_disponible';
  if (!contexto) return window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext ? 'bloqueado' : 'no_disponible';
  return contexto.state === 'running' ? 'activo' : 'bloqueado';
}

/** Avisa cuando el audio se desbloquea o el navegador lo vuelve a suspender. */
export function alCambiarAudio(f: () => void): () => void {
  oyentes.add(f);
  return () => { oyentes.delete(f); };
}

/**
 * Desbloquea el audio. Llamar SIEMPRE desde un toque (el gesto es lo que el navegador exige). Suena un tic casi
 * inaudible para que el navegador lo cuente como reproducción permitida. Devuelve si quedó activo.
 */
export async function desbloquearAudio(): Promise<boolean> {
  const c = crearContexto();
  if (!c) return false;
  try {
    if (c.state !== 'running') await c.resume();
    const osc = c.createOscillator();
    const g = c.createGain();
    g.gain.value = 0.0001;
    osc.connect(g).connect(c.destination);
    osc.start();
    osc.stop(c.currentTime + 0.05);
  } catch { /* si no se pudo, queda bloqueado y la pantalla lo muestra */ }
  oyentes.forEach((f) => f());
  return c.state === 'running';
}

/**
 * Una tanda de pitidos alternados (agudo-grave) durante `duracionMs`. Devuelve la función que la corta antes.
 * Si el audio está bloqueado no suena nada (devuelve una función vacía).
 */
export function sonarTanda(duracionMs = 8000): () => void {
  const c = contexto;
  if (!c || c.state !== 'running') return () => undefined;
  try {
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'square';
    const t0 = c.currentTime;
    const fin = t0 + duracionMs / 1000;
    // Pitido de 0,25 s: agudo y grave, sin pausa larga, fuerte pero sin saturar.
    for (let t = t0, agudo = true; t < fin; t += 0.25, agudo = !agudo) osc.frequency.setValueAtTime(agudo ? 988 : 740, t);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(0.5, t0 + 0.03);
    g.gain.setValueAtTime(0.5, Math.max(t0 + 0.03, fin - 0.1));
    g.gain.linearRampToValueAtTime(0.0001, fin);
    osc.connect(g).connect(c.destination);
    osc.start(t0);
    osc.stop(fin + 0.05);
    let cortada = false;
    return () => {
      if (cortada) return;
      cortada = true;
      try {
        g.gain.cancelScheduledValues(c.currentTime);
        g.gain.setValueAtTime(0.0001, c.currentTime);
        osc.stop();
      } catch { /* ya había terminado */ }
    };
  } catch {
    return () => undefined;
  }
}

/** El navegador solo deja vibrar después de que la persona tocó la página (si no, escribe un error en consola). */
const puedeVibrar = (): boolean => typeof navigator !== 'undefined' && !!navigator.vibrate && (navigator.userActivation?.hasBeenActive ?? true);

/** Vibra con el patrón de la alarma. No hace nada donde el navegador no lo permite. */
export function vibrarAlarma(): void {
  try { if (puedeVibrar()) navigator.vibrate([500, 250, 500]); } catch { /* sin vibración */ }
}
export function detenerVibracion(): void {
  try { if (puedeVibrar()) navigator.vibrate(0); } catch { /* sin vibración */ }
}

// ───────────────────────────── Avisos del sistema ─────────────────────────────

export type EstadoAvisos = 'activos' | 'pendiente' | 'denegado' | 'no_disponible';

export function estadoAvisos(): EstadoAvisos {
  if (typeof Notification === 'undefined') return 'no_disponible';
  return Notification.permission === 'granted' ? 'activos' : Notification.permission === 'denied' ? 'denegado' : 'pendiente';
}

/** Pide permiso para los avisos (desde un toque). */
export async function pedirAvisos(): Promise<EstadoAvisos> {
  if (typeof Notification === 'undefined') return 'no_disponible';
  try { await Notification.requestPermission(); } catch { /* el navegador no dejó preguntar */ }
  return estadoAvisos();
}

const ETIQUETA_AVISO = 'campo-marcacion';

/**
 * Muestra el aviso por el service worker de /campo (la única forma que Android acepta; `new Notification` falla allí).
 * Sin service worker (servidor de desarrollo) se intenta el aviso directo y, si no se puede, no pasa nada.
 */
export async function mostrarAviso(titulo: string, cuerpo: string): Promise<void> {
  if (estadoAvisos() !== 'activos') return;
  const opciones: NotificationOptions & { renotify?: boolean; vibrate?: number[] } = {
    body: cuerpo, tag: ETIQUETA_AVISO, renotify: true, requireInteraction: true, vibrate: [500, 250, 500],
  };
  try {
    const reg = await navigator.serviceWorker?.getRegistration('/campo');
    if (reg) { await reg.showNotification(titulo, opciones); return; }
  } catch { /* se prueba el aviso directo */ }
  try { new Notification(titulo, opciones); } catch { /* no se pudo */ }
}

/** Quita el aviso del sistema cuando ya se marcó. */
export async function quitarAviso(): Promise<void> {
  try {
    const reg = await navigator.serviceWorker?.getRegistration('/campo');
    const lista = (await reg?.getNotifications({ tag: ETIQUETA_AVISO })) ?? [];
    lista.forEach((n) => n.close());
  } catch { /* nada que quitar */ }
}

// ───────────────────────────── Pantalla encendida ─────────────────────────────

export const pantallaEncendidaSoportada = (): boolean =>
  pantallaNativaDisponible() || (typeof navigator !== 'undefined' && 'wakeLock' in navigator);

type Centinela = { release: () => Promise<void>; addEventListener: (t: 'release', f: () => void) => void };

/** Pide que la pantalla no se apague. Devuelve el centinela (para soltarlo) o null si el navegador no lo deja. */
export async function mantenerPantalla(): Promise<Centinela | null> {
  if (pantallaNativaDisponible()) {
    // En la app es Android quien la mantiene (no hay que volver a pedirla al desbloquear).
    const soltar = await mantenerPantallaNativa();
    return soltar ? { release: soltar, addEventListener: () => undefined } : null;
  }
  try {
    const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Centinela> } }).wakeLock;
    if (!wl) return null;
    return await wl.request('screen');
  } catch {
    return null;
  }
}
