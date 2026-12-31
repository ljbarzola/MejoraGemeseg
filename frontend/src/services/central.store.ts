// Estado compartido de la Central (mismo patrón que monitoreo.store.ts): UNA sola lectura de GET /central/bandeja que
// alimenta la Consola, la alarma en el resto de la app y la insignia del menú. Solo se pide con la pestaña a la vista.

import { useSyncExternalStore } from 'react';
import { alCerrarSesion, getUser } from './auth.service';
import { getBandeja } from './central.service';
import type { Bandeja, EventoCentral } from '../types/central';

export interface EstadoCentral {
  datos: Bandeja | null;
  /** Reloj local (ms) del momento en que llegó `datos`: corrige el desfase con la hora del servidor. */
  recibidoEn: number;
  error: boolean;
  /** Lecturas seguidas que fallaron. */
  fallos: number;
  /** Más de 20 s sin una lectura buena: lo que se ve puede no ser lo que hay. */
  viejos: boolean;
  silenciadaHasta: number;
}

const INICIAL: EstadoCentral = { datos: null, recibidoEn: 0, error: false, fallos: 0, viejos: false, silenciadaHasta: 0 };
const VIEJOS_MS = 20_000;
let estado: EstadoCentral = INICIAL;
const oyentes = new Set<() => void>();
let urgentesConocidos = new Set<number>();

function poner(parcial: Partial<EstadoCentral>) {
  estado = { ...estado, ...parcial };
  oyentes.forEach((f) => f());
}

/** Lo que hace sonar la sirena: sin tomar y con un código que suena. */
export const sonando = (datos: Bandeja | null): EventoCentral[] => (datos?.eventos ?? []).filter((e) => e.estado === 'PENDIENTE' && e.suena);

/** Todo lo que nadie ha tomado, suene o no: el número de la bandeja y del menú. */
export const sinTomar = (datos: Bandeja | null): EventoCentral[] => (datos?.eventos ?? []).filter((e) => e.estado === 'PENDIENTE');

export function ahoraCentral(): number {
  if (!estado.datos) return Date.now();
  return Date.now() + (Date.parse(estado.datos.ahora) - estado.recibidoEn);
}

let enVuelo: Promise<void> | null = null;
/** Cambia al olvidar: una respuesta pedida por la sesión anterior se descarta. */
let sesion = 0;
let duenio: number | null | undefined;
let esperandoDesde = Date.now();

export function refrescarCentral(): Promise<void> {
  // Cubre también el cambio de usuario hecho desde otra pestaña.
  const yo = getUser()?.id ?? null;
  if (duenio !== undefined && duenio !== yo) olvidarCentral();
  duenio = yo;
  if (enVuelo) return enVuelo;
  const mia = sesion;
  const lectura: Promise<void> = getBandeja()
    .then((d) => {
      if (mia !== sesion) return;
      const urgentes = sonando(d);
      const hayNuevo = urgentes.some((e) => !urgentesConocidos.has(e.id));
      urgentesConocidos = new Set(urgentes.map((e) => e.id));
      // Una alarma nueva rompe el silencio.
      poner({ datos: d, recibidoEn: Date.now(), error: false, fallos: 0, viejos: false, ...(hayNuevo ? { silenciadaHasta: 0 } : {}) });
    })
    .catch((err) => {
      console.error(err);
      if (mia === sesion) poner({ error: true, fallos: estado.fallos + 1 });
    })
    .finally(() => { if (enVuelo === lectura) enVuelo = null; });
  enVuelo = lectura;
  return lectura;
}

function vigilar() {
  const viejos = Date.now() - (estado.datos ? estado.recibidoEn : esperandoDesde) > VIEJOS_MS;
  if (viejos !== estado.viejos) poner({ viejos });
}
let vigia: number | null = null;
// Al volver a la pestaña se lee enseguida: oculta, el navegador espacia los relojes.
const alVolver = () => { if (document.visibilityState === 'visible') void refrescarCentral(); };

/** Después de una acción: si hay una lectura vieja en curso se espera y se pide otra. */
export async function releerCentral(): Promise<void> {
  if (enVuelo) await enVuelo;
  await refrescarCentral();
}

const lectores = new Map<symbol, number>();
let reloj: number | null = null;
let relojCada = 0;

function recalcularReloj() {
  const cada = lectores.size ? Math.min(...lectores.values()) : 0;
  if (cada > 0 && vigia === null) {
    esperandoDesde = Date.now();
    vigia = window.setInterval(vigilar, 2000);
    document.addEventListener('visibilitychange', alVolver);
  } else if (cada === 0 && vigia !== null) {
    window.clearInterval(vigia);
    vigia = null;
    document.removeEventListener('visibilitychange', alVolver);
  }
  if (cada === relojCada) return;
  if (reloj !== null) { window.clearInterval(reloj); reloj = null; }
  relojCada = cada;
  // Sigue pidiendo con la pestaña oculta si hay quien atiende: el navegador lo espacia, pero la sirena no se pierde.
  if (cada > 0) reloj = window.setInterval(() => void refrescarCentral(), cada);
}

/** Pide lecturas cada `ms` mientras no se llame a lo que devuelve. */
export function registrarLecturaCentral(ms: number): () => void {
  const id = Symbol('lector');
  lectores.set(id, ms);
  recalcularReloj();
  if (!estado.datos || Date.now() - estado.recibidoEn > 2000) void refrescarCentral();
  return () => {
    lectores.delete(id);
    recalcularReloj();
  };
}

/** Al cerrar sesión o cambiar de usuario no se conserva nada del anterior. */
export function olvidarCentral() {
  sesion += 1;
  enVuelo = null;
  duenio = undefined;
  esperandoDesde = Date.now();
  urgentesConocidos = new Set();
  estado = INICIAL;
  oyentes.forEach((f) => f());
}
alCerrarSesion.add(olvidarCentral);

export function silenciarCentral(ms: number) { poner({ silenciadaHasta: Date.now() + ms }); }
export function reactivarCentral() { poner({ silenciadaHasta: 0 }); }

const clavePermisos = () => {
  const yo = estado.datos?.yo;
  return yo ? ['leido', yo.puedeConfigurar && 'configura', yo.esAdmin && 'admin'].filter(Boolean).join(' ') : '';
};
/** Solo los permisos, como texto: quien lo usa no se repinta con cada lectura. Vacío mientras no hay lectura. */
export function usePermisosBandeja(): string {
  return useSyncExternalStore((f) => { oyentes.add(f); return () => { oyentes.delete(f); }; }, clavePermisos, () => '');
}

export function useCentral(): EstadoCentral {
  return useSyncExternalStore(
    (f) => { oyentes.add(f); return () => { oyentes.delete(f); }; },
    () => estado,
    () => INICIAL,
  );
}
