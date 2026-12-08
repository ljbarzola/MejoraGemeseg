/**
 * Cola sin señal de la app del guardia (`/guardia`). Copia adaptada de la cola del custodio (no la importa: cada app
 * evoluciona por su lado).
 *
 * TODO lo que el guardia registra (llegada, consigna leída, novedad, ronda, visita, entrega, salida, pánico) se guarda
 * primero AQUÍ (IndexedDB `gemeseg-guardia`) y se sube cuando hay conexión. Cada elemento lleva su `clientUuid` y el
 * servidor es idempotente por él: reenviar uno que ya llegó no lo duplica.
 *
 * Celular compartido del puesto: cada elemento guarda la CÉDULA de quien lo hizo y solo se envía con la sesión de
 * esa misma cédula. Lo de un guardia nunca sale con la sesión de otro.
 *
 * Reglas del envío (`procesarColaGuardia`):
 *  - Estricto en orden (el pánico se encola delante de todo).
 *  - Red o servidor caído (5xx, 408, 429): reintento con espera creciente (5 s, 10 s, 20 s… máx. 60 s).
 *  - Rechazado (4xx): se quita y se avisa con el mensaje corto del servidor.
 *  - 401: se detiene; hay que volver a entrar y la cola NO se pierde.
 * Sin IndexedDB (ventana privada de algunos navegadores) se usa la memoria de la pestaña.
 */

import type { RegistroEnvio, ResultadoRegistro } from '../types/guardia';

export interface PendienteGuardia {
  clientUuid: string;
  payload: RegistroEnvio;
  foto?: Blob | null;
  /** Cédula de quien lo registró: solo se envía con su sesión. */
  cedula: string;
  intentos: number;
  orden: number;
  /** No se intenta antes de este instante (ms). */
  proximoIntento: number;
  /** Texto corto para la bitácora y para avisar si se rechaza («Llegada», «Novedad · Acceso»…). */
  titulo: string;
}

const BASE = 'gemeseg-guardia';
const ALMACEN = 'pendientes';

let dbPromesa: Promise<IDBDatabase | null> | null = null;
const memoria = new Map<string, PendienteGuardia>();

function abrirDb(): Promise<IDBDatabase | null> {
  if (dbPromesa) return dbPromesa;
  dbPromesa = new Promise((resolver) => {
    try {
      if (typeof indexedDB === 'undefined') { resolver(null); return; }
      const pedido = indexedDB.open(BASE, 1);
      pedido.onupgradeneeded = () => {
        const db = pedido.result;
        if (!db.objectStoreNames.contains(ALMACEN)) db.createObjectStore(ALMACEN, { keyPath: 'clientUuid' });
      };
      pedido.onsuccess = () => resolver(pedido.result);
      pedido.onerror = () => resolver(null);
      pedido.onblocked = () => resolver(null);
    } catch {
      resolver(null);
    }
  });
  return dbPromesa;
}

function pedir<T>(db: IDBDatabase, modo: IDBTransactionMode, usar: (a: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolver, rechazar) => {
    const tx = db.transaction(ALMACEN, modo);
    const r = usar(tx.objectStore(ALMACEN));
    r.onsuccess = () => resolver(r.result);
    r.onerror = () => rechazar(r.error);
    tx.onabort = () => rechazar(tx.error);
  });
}

let ultimoOrden = 0;
const siguienteOrden = () => {
  ultimoOrden = Math.max(Date.now(), ultimoOrden + 1);
  return ultimoOrden;
};
/** El pánico va delante de todo lo demás (y entre pánicos, en el orden en que se tocaron). */
const ORDEN_URGENTE = Number.MIN_SAFE_INTEGER / 2;

/** UUID para un registro nuevo (`crypto.randomUUID` solo existe en páginas seguras: se respalda). */
export function nuevoUuidGuardia(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch { /* se cae al respaldo */ }
  const hex = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256));
  hex[6] = (hex[6] & 0x0f) | 0x40;
  hex[8] = (hex[8] & 0x3f) | 0x80;
  const h = hex.map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export async function encolarGuardia(
  payload: RegistroEnvio,
  cedula: string,
  titulo: string,
  opciones: { foto?: Blob | null; delante?: boolean } = {},
): Promise<PendienteGuardia> {
  const p: PendienteGuardia = {
    clientUuid: payload.clientUuid,
    payload,
    foto: opciones.foto ?? null,
    cedula,
    intentos: 0,
    orden: opciones.delante ? ORDEN_URGENTE + siguienteOrden() : siguienteOrden(),
    proximoIntento: 0,
    titulo,
  };
  const db = await abrirDb();
  if (db) {
    try { await pedir(db, 'readwrite', (a) => a.put(p)); return p; } catch { /* se guarda en memoria */ }
  }
  memoria.set(p.clientUuid, p);
  return p;
}

/** Todo lo pendiente (de cualquier guardia), en el orden de envío. */
export async function listarPendientesGuardia(): Promise<PendienteGuardia[]> {
  const db = await abrirDb();
  let lista: PendienteGuardia[] = [];
  if (db) {
    try { lista = await pedir(db, 'readonly', (a) => a.getAll() as IDBRequest<PendienteGuardia[]>); } catch { lista = []; }
  }
  const vistos = new Set(lista.map((p) => p.clientUuid));
  const todos = [...lista, ...Array.from(memoria.values()).filter((p) => !vistos.has(p.clientUuid))];
  return todos.sort((a, b) => a.orden - b.orden);
}

export async function quitarPendienteGuardia(clientUuid: string): Promise<void> {
  memoria.delete(clientUuid);
  const db = await abrirDb();
  if (db) { try { await pedir(db, 'readwrite', (a) => a.delete(clientUuid)); } catch { /* ya no estaba */ } }
}

async function guardarCambios(p: PendienteGuardia): Promise<void> {
  if (memoria.has(p.clientUuid)) { memoria.set(p.clientUuid, p); return; }
  const db = await abrirDb();
  if (db) { try { await pedir(db, 'readwrite', (a) => a.put(p)); } catch { memoria.set(p.clientUuid, p); } }
}

// ---- Envío ----

export type ResultadoEnvioGuardia =
  | { ok: true; resultado: ResultadoRegistro | null }
  | { ok: false; clase: 'sin_red' | 'reintentar' | 'no_autorizado' | 'rechazado'; mensaje: string };

export interface ResumenColaGuardia {
  enviados: { clientUuid: string; resultado: ResultadoRegistro | null }[];
  rechazados: { titulo: string; mensaje: string }[];
  sesionVencida: boolean;
  sinSenal: boolean;
}

const esperaPorIntento = (intentos: number) => Math.min(60_000, 5_000 * 2 ** Math.min(Math.max(intentos - 1, 0), 4));

/** Aplica el resultado de UN envío a la cola. Devuelve true si se puede seguir con el siguiente. */
export async function aplicarResultadoGuardia(p: PendienteGuardia, r: ResultadoEnvioGuardia, resumen: ResumenColaGuardia): Promise<boolean> {
  if (r.ok) {
    await quitarPendienteGuardia(p.clientUuid);
    resumen.enviados.push({ clientUuid: p.clientUuid, resultado: r.resultado });
    return true;
  }
  if (r.clase === 'rechazado') {
    await quitarPendienteGuardia(p.clientUuid);
    resumen.rechazados.push({ titulo: p.titulo, mensaje: r.mensaje });
    return true;
  }
  if (r.clase === 'no_autorizado') { resumen.sesionVencida = true; return false; }
  p.intentos += 1;
  p.proximoIntento = Date.now() + esperaPorIntento(p.intentos);
  await guardarCambios(p);
  resumen.sinSenal = true;
  return false;
}

export const resumenVacioGuardia = (): ResumenColaGuardia => ({ enviados: [], rechazados: [], sesionVencida: false, sinSenal: false });

/**
 * Envía en orden lo pendiente de la cédula `cedula`. Con `forzar` se ignoran las esperas (vuelve la señal, vuelve a
 * la pestaña, pánico).
 */
export async function procesarColaGuardia(
  cedula: string,
  enviar: (p: PendienteGuardia) => Promise<ResultadoEnvioGuardia>,
  forzar = false,
): Promise<ResumenColaGuardia> {
  const resumen = resumenVacioGuardia();
  const lista = (await listarPendientesGuardia()).filter((p) => p.cedula === cedula);
  for (const p of lista) {
    if (!forzar && p.proximoIntento > Date.now()) { resumen.sinSenal = true; break; }
    const seguir = await aplicarResultadoGuardia(p, await enviar(p), resumen);
    if (!seguir) break;
  }
  return resumen;
}
