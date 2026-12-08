// Sirena de la alarma de pánico de la app del guardia (oficina, 2026-12-07). Copia de `alertaSonora.ts` (la de
// Custodias) con su PROPIO AudioContext y su propio estado, para que atender una alarma no apague la otra.
// Web Audio, sin archivos: un tono que sube y baja, en bucle, hasta `detenerAlarmaGuardia()`.
//
// Los navegadores no dejan sonar nada hasta que la persona ha tocado la página alguna vez: el estado queda en
// 'bloqueada' y el aviso muestra «Activar sonido»; el primer clic o tecla en cualquier parte también lo desbloquea.

import { useSyncExternalStore } from 'react';

export type EstadoSonidoGuardia = 'detenida' | 'sonando' | 'bloqueada';

let ctx: AudioContext | null = null;
let timer: number | null = null;
let deseada = false;
let estado: EstadoSonidoGuardia = 'detenida';
let desbloqueoInstalado = false;
const oyentes = new Set<() => void>();

function poner(nuevo: EstadoSonidoGuardia) {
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

/** Un ciclo de ~1 s que sube y baja (distinto del de Custodias, para saber cuál suena). */
function sirena(c: AudioContext) {
  const t0 = c.currentTime;
  const ganancia = c.createGain();
  ganancia.connect(c.destination);
  ganancia.gain.setValueAtTime(0.0001, t0);
  ganancia.gain.exponentialRampToValueAtTime(0.28, t0 + 0.03);
  ganancia.gain.setValueAtTime(0.28, t0 + 0.95);
  ganancia.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.05);
  const o = c.createOscillator();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(600, t0);
  o.frequency.linearRampToValueAtTime(1100, t0 + 0.5);
  o.frequency.linearRampToValueAtTime(600, t0 + 1.0);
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
export function iniciarAlarmaGuardia(): void {
  instalarDesbloqueo();
  if (deseada) return;
  deseada = true;
  intentarReanudar();
  recalcular();
  tocar();
  timer = window.setInterval(tocar, 1150);
}

export function detenerAlarmaGuardia(): void {
  if (!deseada) return;
  deseada = false;
  if (timer !== null) { window.clearInterval(timer); timer = null; }
  recalcular();
}

/** Para el botón «Activar sonido»: el clic es el gesto que el navegador pide. */
export function desbloquearSonidoGuardia(): void {
  intentarReanudar();
  // Un pitido corto confirma que ya suena.
  window.setTimeout(tocar, 50);
}

/** Un solo ciclo de la sirena, para «Probar sonido». Devuelve false si el navegador no lo deja sonar. */
export async function probarSonidoGuardia(): Promise<boolean> {
  const c = contexto();
  if (!c) return false;
  try { await c.resume(); } catch { /* se revisa abajo */ }
  if (c.state !== 'running') return false;
  sirena(c);
  return true;
}

export function useEstadoSonidoGuardia(): EstadoSonidoGuardia {
  return useSyncExternalStore(
    (f) => { oyentes.add(f); return () => { oyentes.delete(f); }; },
    () => estado,
    () => 'detenida' as EstadoSonidoGuardia,
  );
}
