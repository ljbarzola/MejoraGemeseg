// Estado compartido del Monitoreo de Custodias (Fase C): UNA sola lectura de GET /custodias/monitoreo que alimentan
// a la vez la pantalla «Monitoreo», la alarma global de la oficina y la insignia del menú. Es un almacén de módulo (no
// un contexto) para que sobreviva a los cambios de pantalla: cada ruta monta su propio marco y un contexto se perdería.
//
// Quien necesite los datos se registra con `registrarLecturaMonitoreo(ms)`: la alarma global pide cada 30 s y la
// pantalla de Monitoreo cada 15 s; mientras haya varias, manda la más rápida. Solo se pide con la pestaña a la vista.

import { useSyncExternalStore } from 'react';
import { atenderAlertaCustodia, getMonitoreo } from './custodia.service';
import type { AlertaSeguimiento, MonitoreoRespuesta } from '../types/custodiaSeguimiento';

export interface EstadoMonitoreo {
  datos: MonitoreoRespuesta | null;
  /** Reloj local (ms) del momento en que llegó `datos`: sirve para corregir el desfase con la hora del servidor. */
  recibidoEn: number;
  /** La última lectura falló (los datos de antes se siguen mostrando). */
  error: boolean;
  cargando: boolean;
  /** Hasta cuándo (ms, reloj local) está silenciada la sirena; 0 = no está silenciada. */
  silenciadaHasta: number;
  /** Sube cada vez que aparece una alarma que la oficina todavía no había visto. */
  novedades: number;
}

const INICIAL: EstadoMonitoreo = { datos: null, recibidoEn: 0, error: false, cargando: false, silenciadaHasta: 0, novedades: 0 };
let estado: EstadoMonitoreo = INICIAL;
const oyentes = new Set<() => void>();
let alarmasConocidas = new Set<number>();

function poner(parcial: Partial<EstadoMonitoreo>) {
  estado = { ...estado, ...parcial };
  oyentes.forEach((f) => f());
}

export const esAlarmaAbierta = (a: AlertaSeguimiento) => a.severidad === 'ALARMA' && !a.atendidaEn;
export const alarmasAbiertas = (d: MonitoreoRespuesta | null): AlertaSeguimiento[] => (d ? d.alertas.filter(esAlarmaAbierta) : []);

/** La hora del servidor «ahora mismo», corrigiendo un reloj de la oficina adelantado o atrasado. */
export function ahoraServidor(): number {
  if (!estado.datos) return Date.now();
  const servidor = Date.parse(estado.datos.ahora);
  if (Number.isNaN(servidor)) return Date.now();
  return Date.now() + (servidor - estado.recibidoEn);
}

function recibir(d: MonitoreoRespuesta) {
  const abiertas = alarmasAbiertas(d);
  const nuevas = abiertas.filter((a) => !alarmasConocidas.has(a.id));
  alarmasConocidas = new Set(abiertas.map((a) => a.id));
  poner({
    datos: d,
    recibidoEn: Date.now(),
    error: false,
    cargando: false,
    // Una alarma nueva rompe el silencio: la oficina tiene que enterarse.
    ...(nuevas.length ? { novedades: estado.novedades + 1, silenciadaHasta: 0 } : {}),
  });
}

let enVuelo: Promise<void> | null = null;

/** Vuelve a leer el monitoreo ahora (si ya hay una lectura en curso, espera esa). */
export function refrescarMonitoreo(): Promise<void> {
  if (enVuelo) return enVuelo;
  if (!estado.datos) poner({ cargando: true });
  enVuelo = getMonitoreo()
    .then(recibir)
    .catch(() => poner({ error: true, cargando: false }))
    .finally(() => { enVuelo = null; });
  return enVuelo;
}

// ───────────── Lectura periódica (con la pestaña a la vista) ─────────────

const lectores = new Map<symbol, number>();
let reloj: number | null = null;
let relojCada = 0;
let olvidar: number | null = null;

function recalcularReloj() {
  const cada = lectores.size ? Math.min(...lectores.values()) : 0;
  if (cada === relojCada) return;
  if (reloj !== null) { window.clearInterval(reloj); reloj = null; }
  relojCada = cada;
  if (cada > 0) {
    reloj = window.setInterval(() => { if (document.visibilityState === 'visible') void refrescarMonitoreo(); }, cada);
  }
}

/** Una lectura reciente (de hace menos de 5 s) basta: el navegador cambia de «visible» a «oculta» a cada rato. */
const estaReciente = () => !!estado.datos && Date.now() - estado.recibidoEn < 5000;

function alVolverALaPestana() {
  if (document.visibilityState === 'visible' && lectores.size && !estaReciente()) void refrescarMonitoreo();
}

/** Pide lecturas cada `ms` mientras no se llame a lo que devuelve. La primera lectura sale de inmediato. */
export function registrarLecturaMonitoreo(ms: number): () => void {
  const id = Symbol('lector');
  if (olvidar !== null) { window.clearTimeout(olvidar); olvidar = null; }
  if (lectores.size === 0) document.addEventListener('visibilitychange', alVolverALaPestana);
  lectores.set(id, ms);
  recalcularReloj();
  if (document.visibilityState === 'visible' && !estaReciente()) void refrescarMonitoreo();
  return () => {
    lectores.delete(id);
    recalcularReloj();
    if (lectores.size === 0) {
      document.removeEventListener('visibilitychange', alVolverALaPestana);
      // Sin nadie leyendo (cerró sesión, o ya no ve Operaciones): no se guarda nada de la empresa anterior. Con una
      // pausa, porque al cambiar de pantalla el marco se desmonta y se vuelve a montar al instante.
      olvidar = window.setTimeout(() => {
        olvidar = null;
        if (lectores.size) return;
        alarmasConocidas = new Set();
        estado = INICIAL;
        oyentes.forEach((f) => f());
      }, 3000);
    }
  };
}

// ───────────── Acciones ─────────────

/** Marca una alerta como atendida (con una nota opcional) y vuelve a leer. Lanza el error si el servidor la rechaza. */
export async function atenderAlertaMonitoreo(id: number, nota?: string): Promise<void> {
  await atenderAlertaCustodia(id, nota?.trim() || undefined);
  if (estado.datos) {
    // Se quita ya de la lista para que la sirena pare en el acto; la lectura siguiente confirma.
    poner({ datos: { ...estado.datos, alertas: estado.datos.alertas.filter((a) => a.id !== id) } });
    alarmasConocidas.delete(id);
  }
  void refrescarMonitoreo();
}

export function silenciarAlarma(ms: number) {
  poner({ silenciadaHasta: Date.now() + ms });
}
export function reactivarAlarma() {
  poner({ silenciadaHasta: 0 });
}

export function useMonitoreo(): EstadoMonitoreo {
  return useSyncExternalStore(
    (f) => { oyentes.add(f); return () => { oyentes.delete(f); }; },
    () => estado,
    () => INICIAL,
  );
}
