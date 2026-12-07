/**
 * Puente con la app de Android «Gemeseg Custodio» (`app-custodio-android/`, Capacitor).
 *
 * La pantalla `/campo` es UNA sola: en el navegador se comporta como siempre y dentro de la app aprovecha lo que
 * solo Android puede hacer (alarma con el celular bloqueado, ubicación con la pantalla apagada, dictado sin
 * internet, compartir con foto y pantalla encendida). Este archivo es lo único que sabe distinguir los dos casos;
 * el resto de `/campo` pregunta aquí y, si no está en la app, sigue por el camino de la web.
 *
 * Por qué se usa `window.Capacitor.Plugins` y NO los paquetes `@capacitor/*` de npm:
 *  - La app carga esta página desde el servidor (`server.url`) y Capacitor le inyecta, al abrirla, el objeto
 *    `window.Capacitor` con cada plugin nativo ya listo (`Capacitor.Plugins.LocalNotifications`, etc.).
 *  - Así el código nativo NO entra en el paquete de la web (ni en el navegador ni en el service worker de /campo) y
 *    no hay que mantener sus versiones aquí: las fija `app-custodio-android/package.json`.
 *  - En el navegador `window.Capacitor` no existe y todo lo de este archivo devuelve «no disponible».
 * Los tipos de abajo son los mínimos de cada plugin (los de `app-custodio-android/node_modules/*` son la referencia).
 */

// ───────────────────────────── Detección ─────────────────────────────

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  Plugins?: Record<string, unknown>;
}

const capacitor = (): CapacitorGlobal | undefined =>
  typeof window === 'undefined' ? undefined : (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;

/** ¿Está corriendo dentro de la app de Android? (En el navegador siempre es false.) */
export function esNativo(): boolean {
  try { return capacitor()?.isNativePlatform?.() === true; } catch { return false; }
}

/** El plugin nativo con ese nombre, o null si no estamos en la app o esa versión del APK no lo trae. */
function plugin<T>(nombre: string): T | null {
  if (!esNativo()) return null;
  const p = capacitor()?.Plugins?.[nombre];
  return p ? (p as T) : null;
}

type Estado = 'granted' | 'denied' | 'prompt' | 'prompt-with-rationale';
interface Oyente { remove: () => Promise<void> | void }

const mensajeDe = (e: unknown): string => (e instanceof Error ? e.message : typeof e === 'string' ? e : (e as { message?: string } | null)?.message ?? '');

// ───────────────────────────── Alarma de marcación (avisos programados) ─────────────────────────────

interface AvisosNativos {
  checkPermissions: () => Promise<{ display: Estado }>;
  requestPermissions: () => Promise<{ display: Estado }>;
  checkExactNotificationSetting: () => Promise<{ exact_alarm: Estado }>;
  changeExactNotificationSetting: () => Promise<{ exact_alarm: Estado }>;
  createChannel: (c: { id: string; name: string; description?: string; importance?: number; visibility?: number; sound?: string; vibration?: boolean; lights?: boolean; lightColor?: string }) => Promise<void>;
  schedule: (o: { notifications: Record<string, unknown>[] }) => Promise<unknown>;
  cancel: (o: { notifications: { id: number }[] }) => Promise<void>;
  removeDeliveredNotificationsById: (o: { ids: number[] }) => Promise<void>;
}

/** Canal de los avisos (importancia máxima: suena y vibra aunque el celular esté bloqueado). El sonido está en res/raw. */
const CANAL_MARCACIONES = 'marcaciones';
/** Identificadores propios de estos avisos (uno por repetición): reprogramar siempre reemplaza los mismos. */
const ID_BASE = 7100;
/** La hora exacta y una repetición cada 30 s durante 10 min: 21 avisos. Pasado eso la oficina ya se enteró por el servidor. */
const REPETIR_CADA_MS = 30_000;
const REPETICIONES = 20;
const IDS_ALARMA = Array.from({ length: REPETICIONES + 1 }, (_, k) => ID_BASE + k);

export interface PermisosAlarma {
  /** Permiso para mostrar avisos (Android 13+ lo pide). */
  avisos: 'activos' | 'pendiente' | 'denegado';
  /** Permiso de alarmas exactas; null si el sistema no lo informa. Sin él el aviso puede llegar con algo de atraso. */
  exacta: boolean | null;
}

const aEstadoAvisos = (e: Estado): PermisosAlarma['avisos'] => (e === 'granted' ? 'activos' : e === 'denied' ? 'denegado' : 'pendiente');

/** Qué permisos de aviso y alarma tiene la app hoy. null fuera de la app. */
export async function leerPermisosAlarma(): Promise<PermisosAlarma | null> {
  const ln = plugin<AvisosNativos>('LocalNotifications');
  if (!ln) return null;
  try {
    const d = await ln.checkPermissions();
    let exacta: boolean | null = null;
    try { exacta = (await ln.checkExactNotificationSetting()).exact_alarm === 'granted'; } catch { /* el sistema no lo informa */ }
    return { avisos: aEstadoAvisos(d.display), exacta };
  } catch {
    return null;
  }
}

/**
 * Pide los permisos de avisos y, si el sistema no los dio solo, lleva a la pantalla «Alarmas y recordatorios».
 * Llamar solo después de explicarle al custodio para qué (ver `PermisosApp`).
 */
export async function pedirPermisosAlarma(): Promise<PermisosAlarma | null> {
  const ln = plugin<AvisosNativos>('LocalNotifications');
  if (!ln) return null;
  try { await ln.requestPermissions(); } catch { /* se lee abajo lo que quedó */ }
  try {
    const e = await ln.checkExactNotificationSetting();
    if (e.exact_alarm !== 'granted') await ln.changeExactNotificationSetting();
  } catch { /* Android antiguo o sin pantalla de alarmas */ }
  return leerPermisosAlarma();
}

// Se atiende de a una llamada: reprogramar mientras otra programación está en curso dejaría avisos de más.
let turnoAlarma: Promise<unknown> = Promise.resolve();
const enTurno = <T>(f: () => Promise<T>): Promise<T> => {
  const r = turnoAlarma.then(f, f);
  turnoAlarma = r.catch(() => undefined);
  return r;
};

let alarmaProgramada = false;
/** ¿Hay avisos nativos programados que sonarán por su cuenta? Si sí, la página no repite el sonido (no sonar doble). */
export const alarmaNativaProgramada = (): boolean => alarmaProgramada;

/**
 * Programa los avisos de «Toca marcar»: uno a la hora exacta y uno cada 30 s durante 10 min (los que ya pasaron no).
 * Reemplaza lo programado antes. `cuandoMs` es la hora del CELULAR (la del servidor menos el desfase del reloj).
 * Devuelve false si no se pudo (sin permiso de avisos): entonces la alarma de la página sigue siendo la única.
 */
export function programarAlarma(args: { cuandoMs: number; guia: string }): Promise<boolean> {
  return enTurno(async () => {
    const ln = plugin<AvisosNativos>('LocalNotifications');
    if (!ln) { alarmaProgramada = false; return false; }
    try {
      const permisos = await leerPermisosAlarma();
      if (!permisos || permisos.avisos !== 'activos') { alarmaProgramada = false; return false; }
      await ln.createChannel({
        id: CANAL_MARCACIONES, name: 'Marcaciones', description: 'Aviso de que ya toca marcar durante un viaje',
        importance: 5, visibility: 1, sound: 'alarma_marcacion.wav', vibration: true, lights: true, lightColor: '#EF3E1E',
      });
      await ln.cancel({ notifications: IDS_ALARMA.map((id) => ({ id })) });
      const ahora = Date.now();
      const avisos = IDS_ALARMA.flatMap((id, k) => {
        const t = args.cuandoMs + k * REPETIR_CADA_MS;
        if (t <= ahora + 1_500) return [];
        return [{
          id,
          title: 'Toca marcar',
          body: `Viaje ${args.guia}: ya toca marcar. Toca aquí para abrir la pantalla de campo.`,
          channelId: CANAL_MARCACIONES,
          schedule: { at: new Date(t).toISOString(), allowWhileIdle: true },
          smallIcon: 'ic_stat_marcacion',
          autoCancel: true,
          foreground: true,
          // Sin permiso de alarmas exactas el plugin abriría la configuración del sistema en pleno viaje: se pide antes
          // (PermisosApp) y aquí, si falta, se programa «casi exacto».
          isExactNotification: permisos.exacta === true,
        }];
      });
      if (avisos.length === 0) { alarmaProgramada = false; return false; }
      await ln.schedule({ notifications: avisos });
      alarmaProgramada = true;
      return true;
    } catch {
      alarmaProgramada = false;
      return false;
    }
  });
}

/** Quita los avisos programados y los que ya están en la barra (se marcó, terminó el viaje o se cerró la sesión). */
export function cancelarAlarma(): Promise<void> {
  return enTurno(async () => {
    alarmaProgramada = false;
    const ln = plugin<AvisosNativos>('LocalNotifications');
    if (!ln) return;
    try { await ln.cancel({ notifications: IDS_ALARMA.map((id) => ({ id })) }); } catch { /* nada programado */ }
    try { await ln.removeDeliveredNotificationsById({ ids: IDS_ALARMA }); } catch { /* nada en la barra */ }
  });
}

/** Quita de la barra los avisos ya entregados sin tocar lo programado (el custodio abrió la app o silenció). */
export function quitarAvisosEntregados(): Promise<void> {
  return enTurno(async () => {
    const ln = plugin<AvisosNativos>('LocalNotifications');
    if (!ln) return;
    try { await ln.removeDeliveredNotificationsById({ ids: IDS_ALARMA }); } catch { /* nada en la barra */ }
  });
}

// ───────────────────────────── Recorrido (ubicación con la pantalla apagada) ─────────────────────────────

interface UbicacionNativa { latitude: number; longitude: number; accuracy?: number; time?: number | null }
interface ErrorNativo { code?: string; message?: string }
interface RecorridoNativo {
  /** Con el puente de Capacitor «a mano» devuelve el id; con `registerPlugin` una promesa del id. Se aceptan los dos. */
  addWatcher: (
    o: { backgroundTitle?: string; backgroundMessage?: string; requestPermissions?: boolean; stale?: boolean; distanceFilter?: number },
    cb: (l: UbicacionNativa | null, e?: ErrorNativo) => void,
  ) => string | Promise<string>;
  removeWatcher: (o: { id: string }) => Promise<void>;
  openSettings: () => Promise<void>;
}

export const recorridoNativoDisponible = (): boolean => plugin<RecorridoNativo>('BackgroundGeolocation') !== null;

const K_WATCHER = 'campo:nativo:watcher';

export interface OpcionesRecorrido {
  alPunto: (p: { lat: number; lng: number; precisionM: number | null; tomadaEn: number }) => void;
  /** Sin permiso de ubicación o con la ubicación del celular apagada. */
  alSinPermiso: () => void;
}

/**
 * Empieza a recibir la ubicación con un servicio de Android en primer plano (aviso fijo «Gemeseg Custodio está
 * registrando el recorrido»): sigue con la pantalla bloqueada. Devuelve la función que lo detiene, o null si no se
 * pudo (fuera de la app). Los puntos llegan aquí cada pocos segundos: quien llama decide cuáles guardar.
 */
export function iniciarRecorrido(op: OpcionesRecorrido): (() => void) | null {
  const bg = plugin<RecorridoNativo>('BackgroundGeolocation');
  if (!bg) return null;
  let vivo = true;
  let id: string | null = null;
  let intentos = 0;

  // Un recorrido que quedó de una recarga de la página sigue vivo en Android: se cierra antes de abrir el nuevo.
  try {
    const viejo = localStorage.getItem(K_WATCHER);
    if (viejo) {
      localStorage.removeItem(K_WATCHER);
      void bg.removeWatcher({ id: viejo }).catch(() => undefined);
    }
  } catch { /* sin almacenamiento */ }

  const abrir = () => {
    if (!vivo) return;
    try {
      const r = bg.addWatcher(
        {
          backgroundTitle: 'Gemeseg Custodio',
          backgroundMessage: 'Gemeseg Custodio está registrando el recorrido',
          // El permiso se pidió antes con una explicación (PermisosApp): aquí no se vuelve a preguntar por sorpresa.
          requestPermissions: false,
          stale: false,
          distanceFilter: 0, // sin filtro: así llegan puntos también con el camión quieto (la parada se detecta con ellos)
        },
        (l, e) => {
          if (!vivo) return;
          if (e || !l) {
            if (e?.code === 'NOT_AUTHORIZED') op.alSinPermiso();
            return;
          }
          if (!Number.isFinite(l.latitude) || !Number.isFinite(l.longitude)) return;
          op.alPunto({ lat: l.latitude, lng: l.longitude, precisionM: typeof l.accuracy === 'number' ? l.accuracy : null, tomadaEn: typeof l.time === 'number' ? l.time : Date.now() });
        },
      );
      void Promise.resolve(r).then((nuevo) => {
        if (typeof nuevo !== 'string') return;
        if (!vivo) { void bg.removeWatcher({ id: nuevo }).catch(() => undefined); return; }
        id = nuevo;
        try { localStorage.setItem(K_WATCHER, nuevo); } catch { /* sin almacenamiento */ }
      }).catch((err: unknown) => {
        // «Service not running»: el servicio de Android aún no está listo justo al abrir la app; se reintenta.
        if (vivo && intentos < 5 && /service not running/i.test(mensajeDe(err))) { intentos += 1; window.setTimeout(abrir, 1_500); } else if (vivo) op.alSinPermiso();
      });
    } catch { /* se quedará la ubicación de la página */ }
  };
  abrir();

  return () => {
    vivo = false;
    try { localStorage.removeItem(K_WATCHER); } catch { /* sin almacenamiento */ }
    if (id) void bg.removeWatcher({ id }).catch(() => undefined);
  };
}

const K_UBICACION_OK = 'campo:nativo:ubicacion';

/**
 * El WebView olvida el permiso de ubicación entre aperturas de la app (el navegador lo recordaría): por eso la app
 * anota aquí que ya se dio, para no volver a pedirlo en cada viaje. Se borra si el recorrido recibe «sin permiso».
 */
export const ubicacionAppConcedida = (): boolean => {
  try { return localStorage.getItem(K_UBICACION_OK) === '1'; } catch { return false; }
};
export function recordarUbicacionApp(concedida: boolean): void {
  try { if (concedida) localStorage.setItem(K_UBICACION_OK, '1'); else localStorage.removeItem(K_UBICACION_OK); } catch { /* sin almacenamiento */ }
}

/** Abre los ajustes de la app en Android (para dar el permiso de ubicación a mano). */
export async function abrirAjustesApp(): Promise<void> {
  try { await plugin<RecorridoNativo>('BackgroundGeolocation')?.openSettings(); } catch { /* sin ajustes que abrir */ }
}

// ───────────────────────────── Pantalla encendida ─────────────────────────────

interface PantallaNativa { keepAwake: () => Promise<void>; allowSleep: () => Promise<void> }

export const pantallaNativaDisponible = (): boolean => plugin<PantallaNativa>('KeepAwake') !== null;

/** Mantiene la pantalla encendida (Android no la apaga mientras la app está a la vista). Devuelve cómo soltarla. */
export async function mantenerPantallaNativa(): Promise<(() => Promise<void>) | null> {
  const k = plugin<PantallaNativa>('KeepAwake');
  if (!k) return null;
  try {
    await k.keepAwake();
    return async () => { try { await k.allowSleep(); } catch { /* ya estaba suelta */ } };
  } catch {
    return null;
  }
}

// ───────────────────────────── Dictado por voz ─────────────────────────────

interface VozNativa {
  available: () => Promise<{ available: boolean }>;
  start: (o: { language?: string; maxResults?: number; partialResults?: boolean; popup?: boolean }) => Promise<{ matches?: string[] }>;
  stop: () => Promise<void>;
  checkPermissions: () => Promise<{ speechRecognition: Estado }>;
  requestPermissions: () => Promise<{ speechRecognition: Estado }>;
}

export const vozNativaDisponible = (): boolean => plugin<VozNativa>('SpeechRecognition') !== null;

export type ErrorVozNativa = 'no-speech' | 'not-allowed' | 'service-not-allowed' | 'network' | 'language-not-supported' | 'aborted' | 'audio-capture';

export type ResultadoVozNativa = { texto: string } | { error: ErrorVozNativa };

/** Traduce el texto de error del reconocedor de Android (en inglés) a los mismos códigos de la Web Speech API. */
export function traducirErrorVoz(mensaje: string, idioma: string): ErrorVozNativa {
  const m = mensaje.toLowerCase();
  if (m.includes('no match') || m.includes('no speech')) return 'no-speech';
  if (m.includes('permission')) return 'not-allowed';
  if (m.includes('network') || m.includes('server')) return 'network';
  if (m.includes('busy')) return 'aborted';
  if (m.includes('language')) return 'language-not-supported';
  // «Client side error» suele ser el idioma sin paquete en el celular: se prueba con el idioma de respaldo.
  if (m.includes('client side') && idioma === 'es-EC') return 'language-not-supported';
  return 'audio-capture';
}

/**
 * Escucha UNA frase (hasta que la persona calla o se llama a `detenerVoz`) y devuelve lo que entendió. Sin internet
 * funciona si el celular tiene el paquete de voz en español descargado (Ajustes → Idioma y entrada → Voz).
 */
export async function escucharVoz(idioma: string): Promise<ResultadoVozNativa> {
  const v = plugin<VozNativa>('SpeechRecognition');
  if (!v) return { error: 'service-not-allowed' };
  try {
    let permiso = (await v.checkPermissions()).speechRecognition;
    if (permiso !== 'granted') permiso = (await v.requestPermissions()).speechRecognition;
    if (permiso !== 'granted') return { error: 'not-allowed' };
    if (!(await v.available()).available) return { error: 'service-not-allowed' };
    const r = await v.start({ language: idioma, maxResults: 1, partialResults: false, popup: false });
    const texto = (r?.matches?.[0] ?? '').trim();
    return texto ? { texto } : { error: 'no-speech' };
  } catch (e) {
    return { error: traducirErrorVoz(mensajeDe(e), idioma) };
  }
}

/** Corta la escucha (lo ya dicho se alcanza a entregar). */
export async function detenerVoz(): Promise<void> {
  try { await plugin<VozNativa>('SpeechRecognition')?.stop(); } catch { /* no estaba escuchando */ }
}

/** Si el micrófono ya tiene permiso, sin preguntar. null fuera de la app o si no se puede saber. */
export async function leerPermisoVoz(): Promise<boolean | null> {
  const v = plugin<VozNativa>('SpeechRecognition');
  if (!v) return null;
  try { return (await v.checkPermissions()).speechRecognition === 'granted'; } catch { return null; }
}

/** Pide el permiso del micrófono (explicado antes en PermisosApp). Devuelve si quedó dado; null fuera de la app. */
export async function pedirPermisoVoz(): Promise<boolean | null> {
  const v = plugin<VozNativa>('SpeechRecognition');
  if (!v) return null;
  try {
    const actual = (await v.checkPermissions()).speechRecognition;
    if (actual === 'granted') return true;
    return (await v.requestPermissions()).speechRecognition === 'granted';
  } catch {
    return null;
  }
}

// ───────────────────────────── Compartir ─────────────────────────────

interface CompartirNativo { share: (o: { text?: string; title?: string; files?: string[]; dialogTitle?: string }) => Promise<unknown> }
interface ArchivosNativos {
  writeFile: (o: { path: string; data: string; directory?: string; recursive?: boolean }) => Promise<{ uri: string }>;
  deleteFile: (o: { path: string }) => Promise<void>;
}

export const compartirNativoDisponible = (): boolean => plugin<CompartirNativo>('Share') !== null;

const blobABase64 = (b: Blob): Promise<string> => new Promise((resolver, rechazar) => {
  const lector = new FileReader();
  lector.onload = () => {
    const r = String(lector.result ?? '');
    resolver(r.slice(r.indexOf(',') + 1));
  };
  lector.onerror = () => rechazar(lector.error);
  lector.readAsDataURL(b);
});

/**
 * Abre la hoja de compartir de Android con el texto y, si hay, la foto (se guarda un momento en la caché de la
 * app porque Android comparte archivos, no datos en memoria). Nunca lanza: compartir no puede impedir guardar.
 */
export function compartirNativo(texto: string, foto: Blob | null | undefined, nombreArchivo: string): boolean {
  const sh = plugin<CompartirNativo>('Share');
  if (!sh) return false;
  void (async () => {
    const fs = plugin<ArchivosNativos>('Filesystem');
    let uri: string | null = null;
    if (foto && fs) {
      try { uri = (await fs.writeFile({ path: `campo-compartir/${Date.now()}-${nombreArchivo}`, data: await blobABase64(foto), directory: 'CACHE', recursive: true })).uri; } catch { uri = null; }
    }
    try {
      await sh.share({ text: texto, ...(uri ? { files: [uri] } : {}), dialogTitle: 'Compartir por WhatsApp' });
    } catch { /* la persona cerró la hoja */ }
    if (uri && fs) void fs.deleteFile({ path: uri }).catch(() => undefined);
  })();
  return true;
}

// ───────────────────────────── Red nativa (solo para el envío de ubicaciones) ─────────────────────────────

interface HttpNativo {
  request: (o: { url: string; method: string; headers?: Record<string, string>; data?: unknown; connectTimeout?: number; readTimeout?: number; responseType?: string }) => Promise<{ status: number; data: unknown }>;
}

export const redNativaDisponible = (): boolean => plugin<HttpNativo>('CapacitorHttp') !== null;

/**
 * POST con JSON por la red de ANDROID (no la del WebView). Con la pantalla apagada Android frena la red del
 * navegador interno, pero no la de la app: por eso el envío de la ubicación usa esta. Una respuesta con error HTTP NO
 * lanza (devuelve su `status`, como `fetch`); sin señal sí lanza. Devuelve null si no hay red nativa.
 */
export async function postJsonNativo(url: string, headers: Record<string, string>, cuerpo: unknown, timeoutMs: number): Promise<{ status: number; data: unknown } | null> {
  const http = plugin<HttpNativo>('CapacitorHttp');
  if (!http) return null;
  return http.request({
    url, method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, data: cuerpo,
    connectTimeout: timeoutMs, readTimeout: timeoutMs, responseType: 'json',
  });
}

// ───────────────────────────── La app vuelve a la pantalla ─────────────────────────────

interface AppNativa { addListener: (e: 'resume', f: () => void) => Oyente | Promise<Oyente> }

/**
 * Avisa cuando la app vuelve a primer plano (desbloqueo, volver desde otra app). Los temporizadores de la página se
 * frenan con la pantalla apagada: al volver hay que reevaluar la alarma y los permisos. Devuelve cómo dejar de avisar.
 */
export function alVolverALaApp(f: () => void): () => void {
  const app = plugin<AppNativa>('App');
  if (!app) return () => undefined;
  let quitado = false;
  let oyente: Oyente | null = null;
  try {
    void Promise.resolve(app.addListener('resume', f)).then((o) => {
      if (quitado) void o.remove(); else oyente = o;
    }).catch(() => undefined);
  } catch { /* sin aviso de «volví» */ }
  return () => { quitado = true; if (oyente) void oyente.remove(); };
}
