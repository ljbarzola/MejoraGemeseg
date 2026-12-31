// Sirena de la alarma de la oficina (Custodias › Monitoreo, Fase C). Se hace con Web Audio, sin archivos de sonido:
// dos tonos que se alternan, en bucle, hasta que se llama a `detenerAlarma()`.
//
// Los navegadores no dejan sonar nada hasta que la persona ha tocado la página alguna vez. Si la alarma se pide antes
// de eso, el estado queda en 'bloqueada' y la pantalla muestra «Sonido bloqueado: pulsa para activarlo»; el primer
// clic o tecla en cualquier parte de la app también lo desbloquea (ver `instalarDesbloqueo`).

import { useSyncExternalStore } from 'react';

export type EstadoSonido = 'detenida' | 'sonando' | 'bloqueada';

let ctx: AudioContext | null = null;
let timer: number | null = null;
let deseada = false;
// Quién la tiene pedida (Custodias, Central): solo calla cuando todos la sueltan.
const fuentes = new Set<string>();
let estado: EstadoSonido = 'detenida';
let desbloqueoInstalado = false;
const oyentes = new Set<() => void>();

function poner(nuevo: EstadoSonido) {
  if (nuevo === estado) return;
  estado = nuevo;
  oyentes.forEach((f) => f());
}

function contexto(): AudioContext | null {
  if (ctx) return ctx;
  try {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    ctx.addEventListener('statechange', recalcular);
    return ctx;
  } catch {
    return null;
  }
}

function recalcular() {
  if (!deseada) return poner('detenida');
  poner(ctx && ctx.state === 'running' ? 'sonando' : 'bloqueada');
}

/** Un ciclo de sirena de ~1 s: alto, bajo, alto. */
function sirena(c: AudioContext) {
  const t0 = c.currentTime;
  const ganancia = c.createGain();
  ganancia.connect(c.destination);
  ganancia.gain.setValueAtTime(0.0001, t0);
  ganancia.gain.exponentialRampToValueAtTime(0.28, t0 + 0.03);
  ganancia.gain.setValueAtTime(0.28, t0 + 0.95);
  ganancia.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.05);
  const o = c.createOscillator();
  o.type = 'square';
  o.frequency.setValueAtTime(880, t0);
  o.frequency.setValueAtTime(620, t0 + 0.35);
  o.frequency.setValueAtTime(880, t0 + 0.7);
  o.connect(ganancia);
  o.start(t0);
  o.stop(t0 + 1.06);
}

function tocar() {
  if (ctx && ctx.state === 'running') {
    try { sirena(ctx); } catch { /* sin audio: la alarma sigue visible en pantalla */ }
  }
}

/** Intenta activar el audio; si el navegador lo permite el estado pasa a 'sonando'. */
function intentarReanudar() {
  const c = contexto();
  if (!c) return;
  if (c.state === 'running') return recalcular();
  c.resume().then(recalcular, recalcular);
}

/** El primer gesto de la persona en cualquier parte de la página libera el audio. */
function instalarDesbloqueo() {
  if (desbloqueoInstalado) return;
  desbloqueoInstalado = true;
  const alGesto = () => {
    if (deseada) intentarReanudar();
    else contexto()?.resume().catch(() => undefined);
  };
  for (const ev of ['pointerdown', 'keydown', 'touchstart'] as const) {
    window.addEventListener(ev, alGesto, { capture: true, passive: true });
  }
}

/** Empieza a sonar en bucle (si ya suena, no hace nada). */
export function iniciarAlarma(fuente = 'custodias'): void {
  instalarDesbloqueo();
  fuentes.add(fuente);
  if (deseada) return;
  deseada = true;
  intentarReanudar();
  recalcular();
  tocar();
  timer = window.setInterval(tocar, 1150);
}

export function detenerAlarma(fuente = 'custodias'): void {
  fuentes.delete(fuente);
  if (!deseada || fuentes.size > 0) return;
  deseada = false;
  if (timer !== null) { window.clearInterval(timer); timer = null; }
  recalcular();
}

/** Para el botón «Sonido bloqueado: pulsa para activarlo»: el clic es el gesto que el navegador pide. */
export function desbloquearSonido(): void {
  intentarReanudar();
  // Un pitido corto confirma que ya suena.
  window.setTimeout(tocar, 50);
}

/** Un solo ciclo de la sirena, para «Probar sonido». Devuelve false si el navegador no lo deja sonar. */
export async function probarSonido(): Promise<boolean> {
  const c = contexto();
  if (!c) return false;
  try { await c.resume(); } catch { /* se revisa abajo */ }
  if (c.state !== 'running') return false;
  sirena(c);
  return true;
}

export function useEstadoSonido(): EstadoSonido {
  return useSyncExternalStore(
    (f) => { oyentes.add(f); return () => { oyentes.delete(f); }; },
    () => estado,
    () => 'detenida' as EstadoSonido,
  );
}
