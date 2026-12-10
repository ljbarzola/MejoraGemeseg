/**
 * Reintentos y límite de concurrencia de la lectura de Drive del padrón (2026-12-10). Funciones puras (sin Google), para
 * poder probarlas con errores simulados.
 *
 * Qué se reintenta (con espera creciente y aleatoria, respetando `Retry-After` si Drive lo manda):
 *   - 429 (demasiadas consultas) y 403 por límite de cuota (`rateLimitExceeded`, `userRateLimitExceeded`, `quotaExceeded`
 *     por minuto), 5xx (500/502/503/504) y cortes de red (ECONNRESET, ETIMEDOUT…).
 * Qué NO se reintenta:
 *   - 403 por permisos (la cuenta de servicio no puede ver esa carpeta) y 404: se informa como «sin acceso» y se sigue
 *     con las demás carpetas.
 */

export type TipoErrorDrive = 'LIMITE' | 'SERVIDOR' | 'RED' | 'SIN_ACCESO' | 'NO_EXISTE' | 'OTRO';

export interface ErrorDriveClasificado {
  tipo: TipoErrorDrive;
  /** true = vale la pena esperar y reintentar. */
  reintentable: boolean;
  /** Espera pedida por Drive (cabecera Retry-After), en ms. */
  esperaPedidaMs?: number;
}

const RAZONES_LIMITE = new Set(['ratelimitexceeded', 'userratelimitexceeded', 'quotaexceeded', 'sharingratelimitexceeded', 'concurrentlimitexceeded']);
const CODIGOS_RED = new Set(['ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED', 'EAI_AGAIN', 'ENOTFOUND', 'EPIPE', 'ENETUNREACH']);

interface ErrorConEstado {
  code?: number | string;
  status?: number;
  response?: { status?: number; headers?: Record<string, unknown>; data?: { error?: { errors?: { reason?: string }[]; status?: string } } };
  errors?: { reason?: string }[];
}

export function clasificarErrorDrive(err: unknown): ErrorDriveClasificado {
  const e = (err ?? {}) as ErrorConEstado;
  const estado = Number(e.response?.status ?? e.status ?? (typeof e.code === 'number' ? e.code : NaN));
  const razones = [...(e.response?.data?.error?.errors ?? []), ...(e.errors ?? [])].map((x) => String(x?.reason ?? '').toLowerCase());
  const retryAfter = Number(e.response?.headers?.['retry-after']);
  const esperaPedidaMs = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(retryAfter * 1000, 60_000) : undefined;
  if (estado === 429) return { tipo: 'LIMITE', reintentable: true, esperaPedidaMs };
  if (estado === 403) {
    if (razones.some((r) => RAZONES_LIMITE.has(r))) return { tipo: 'LIMITE', reintentable: true, esperaPedidaMs };
    return { tipo: 'SIN_ACCESO', reintentable: false };
  }
  if (estado === 404) return { tipo: 'NO_EXISTE', reintentable: false };
  if (estado >= 500 && estado <= 599) return { tipo: 'SERVIDOR', reintentable: true, esperaPedidaMs };
  if (typeof e.code === 'string' && CODIGOS_RED.has(e.code)) return { tipo: 'RED', reintentable: true };
  return { tipo: 'OTRO', reintentable: false };
}

/** Error que sale de la lectura cuando no se pudo (ya sin reintentos). Lleva el tipo para decidir qué se guarda. */
export class ErrorLecturaDrive extends Error {
  constructor(
    readonly tipo: TipoErrorDrive,
    mensaje: string,
  ) {
    super(mensaje);
    this.name = 'ErrorLecturaDrive';
  }
}

export interface OpcionesReintento {
  /** Intentos en total (el primero cuenta). */
  maxIntentos: number;
  /** Espera base: 1.er reintento ≈ base, 2.º ≈ 2×base… con tope y un poco de azar. */
  baseMs: number;
  topeMs: number;
  /** Para probar sin esperar de verdad. */
  esperar?: (ms: number) => Promise<void>;
  azar?: () => number;
  /** Aviso de cada reintento (para contarlos). */
  alReintentar?: (info: { intento: number; tipo: TipoErrorDrive; esperaMs: number }) => void;
}

export const ESPERA_REAL = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Espera antes del reintento nº `intento` (1 = el primero): exponencial con azar de hasta +25 %, o lo que pida Drive. */
export function esperaDeReintento(intento: number, o: Pick<OpcionesReintento, 'baseMs' | 'topeMs' | 'azar'>, esperaPedidaMs?: number): number {
  const exp = Math.min(o.topeMs, o.baseMs * 2 ** (intento - 1));
  const conAzar = exp * (1 + 0.25 * (o.azar ?? Math.random)());
  return Math.round(Math.min(o.topeMs, Math.max(conAzar, esperaPedidaMs ?? 0)));
}

export async function conReintentos<T>(fn: () => Promise<T>, o: OpcionesReintento): Promise<T> {
  const esperar = o.esperar ?? ESPERA_REAL;
  for (let intento = 1; ; intento++) {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof ErrorLecturaDrive) throw err;
      const c = clasificarErrorDrive(err);
      if (!c.reintentable || intento >= o.maxIntentos) {
        const detalle = (err as Error)?.message ?? '';
        throw new ErrorLecturaDrive(c.tipo, detalle.slice(0, 160));
      }
      const esperaMs = esperaDeReintento(intento, o, c.esperaPedidaMs);
      o.alReintentar?.({ intento, tipo: c.tipo, esperaMs });
      await esperar(esperaMs);
    }
  }
}

/** Semáforo: como mucho `n` tareas a la vez, el resto espera su turno (en orden). */
export class Limitador {
  private activas = 0;
  private cola: (() => void)[] = [];
  constructor(private readonly n: number) {}

  async ejecutar<T>(fn: () => Promise<T>): Promise<T> {
    if (this.activas >= this.n) await new Promise<void>((r) => this.cola.push(r));
    this.activas++;
    try {
      return await fn();
    } finally {
      this.activas--;
      this.cola.shift()?.();
    }
  }
}
