import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EstadoViaje, ViajeCampo } from '../../types/custodiaCampo';
import type { PermisoUbicacion, SeguimientoCampo } from '../../types/custodiaSeguimiento';
import { clasificarError, enviarUbicaciones, tomarUbicacion } from '../../services/custodiaCampo.service';
import { haySalidaPendienteSinEspera, listarPendientes, type Pendiente } from '../../utils/colaCampo';
import {
  SEGUIMIENTO_DEFECTO, ahoraServidorMs, cercaDePuntoRuta, desfaseReloj, evaluarQuietud, guardarUltimaMarcacionLocal,
  leerUltimaMarcacionLocal, proximaMarcacionMs, registrarServidorEn,
} from '../../utils/seguimientoCampo';
import {
  MAX_POR_ENVIO, agregarPunto, consultarPermisoUbicacion, guardarAncla, leerAncla, leerBateria, leerPuntos,
  limpiarBuffersAjenos, probarUbicacion, quitarPuntos,
} from '../../utils/ubicacionCampo';
import {
  alVolverALaApp, abrirAjustesApp, alarmaNativaProgramada, cancelarAlarma, esNativo, iniciarRecorrido, leerPermisoVoz, leerPermisosAlarma,
  pedirPermisoVoz, pedirPermisosAlarma, programarAlarma, quitarAvisosEntregados, recorridoNativoDisponible, recordarUbicacionApp, ubicacionAppConcedida,
} from '../../utils/nativoCampo';
import {
  alCambiarAudio, desbloquearAudio, detenerVibracion, estadoAudio, estadoAvisos, mantenerPantalla, mostrarAviso, pantallaEncendidaSoportada,
  pedirAvisos, quitarAviso, sonarTanda, vibrarAlarma, type EstadoAudio, type EstadoAvisos,
} from '../../utils/alarmaCampo';

/** Lo que las pantallas del celular necesitan saber del seguimiento (marcaciones, alarma, ubicación, parada). */
export interface SeguimientoVista {
  /** El viaje va EN_CAMINO y la sesión está abierta: hay que marcar. */
  activo: boolean;
  intervaloMin: number;
  /** Cuándo toca la próxima marcación (ms), ya corregido con lo que se hizo en este celular. */
  proximaMs: number | null;
  /** Ya pasó la hora de marcar y no se ha marcado. */
  vencida: boolean;
  paradaMotivos: string[];
  ubicacionAutoMin: number;
  permiso: PermisoUbicacion;
  pidiendoPermiso: boolean;
  pedirPermiso: () => Promise<void>;
  ultimoPuntoEn: number | null;
  audio: EstadoAudio;
  /** Desbloquea el sonido (llamar desde un toque). */
  activarAlarma: () => Promise<void>;
  /** Corta la tanda que está sonando; vuelve a sonar a los 30 s si sigue sin marcarse. */
  silenciar: () => void;
  /** Mientras se llena la hoja de marcación la alarma no suena. */
  pausarAlarma: (pausada: boolean) => void;
  avisos: EstadoAvisos;
  activarAvisos: () => Promise<void>;
  pantalla: { soportada: boolean; activa: boolean; quiere: boolean; alternar: () => void };
  /** Lleva un rato quieto sin haber dicho por qué: hay que preguntar «¿Estás detenido?». */
  quieto: { desde: number; minutos: number } | null;
  descartarQuieto: () => void;
  /** El reloj del celular está desfasado más de 90 segundos del servidor (ya se corrige solo). */
  relojDesfasadoMin: number;
  /** Lo propio de la app de Android (en el navegador `nativa` es false y lo demás no se usa). */
  app: PermisosAppVista;
}

/** Permisos y ayudas de la app de Android «Gemeseg Custodio» (`utils/nativoCampo.ts`). */
export interface PermisosAppVista {
  nativa: boolean;
  /** Permiso de alarmas exactas; null si no se sabe. */
  exacta: boolean | null;
  /** Permiso del micrófono (dictado); null si no se sabe. */
  microfono: boolean | null;
  pidiendo: boolean;
  /** Pide, uno por uno y ya explicados, los permisos que faltan: avisos y alarmas, ubicación y micrófono. */
  pedirTodo: () => Promise<void>;
  /** Abre los ajustes de la app en Android (permiso de ubicación bloqueado). */
  abrirAjustes: () => Promise<void>;
}

const K_PANTALLA = 'campo:pantalla-encendida';

const leerPreferencia = (): boolean => {
  try { return localStorage.getItem(K_PANTALLA) !== 'no'; } catch { return true; }
};

const aMs = (iso?: string | null): number | null => {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? null : t;
};

/**
 * Marcaciones, alarma, pantalla encendida, ubicación automática y parada del celular. Vive en `CampoPage` (no en la
 * pantalla del viaje) para que los temporizadores sigan mientras hay una hoja abierta.
 *
 *  - La alarma se calcula con marcas ABSOLUTAS (hora de la próxima marcación), no con cuentas regresivas: así
 *    aguanta que el navegador frene los temporizadores, y se vuelve a evaluar cuando la pantalla vuelve a verse.
 *  - Los puntos de ubicación van a su propio buffer (`utils/ubicacionCampo.ts`) y se suben en `vaciarUbicaciones`,
 *    que `CampoPage` llama en el envío periódico junto a la cola estricta.
 */
export function useSeguimientoCampo(args: {
  viaje: ViajeCampo | null;
  estado: EstadoViaje | null;
  horaSalida: string | null;
  pendientes: Pendiente[];
  /** Hay sesión abierta en la pantalla del viaje. */
  sesionActiva: boolean;
  /** El servidor mandó un seguimiento más nuevo (respuesta de /ubicaciones): hay que ponerlo en el viaje. */
  onSeguimiento: (s: SeguimientoCampo) => void;
}) {
  const { viaje, estado, horaSalida, pendientes, sesionActiva, onSeguimiento } = args;
  const viajeId = viaje?.id ?? null;
  const seg = viaje?.seguimiento;
  const activo = !!viaje && !viaje.soloLectura && estado === 'EN_CAMINO' && sesionActiva;
  const intervaloMin = seg?.intervaloMin ?? SEGUIMIENTO_DEFECTO.intervaloMin;
  const ubicacionAutoMin = seg?.ubicacionAutoMin ?? SEGUIMIENTO_DEFECTO.ubicacionAutoMin;
  const paradaMinutos = seg?.paradaMinutos ?? SEGUIMIENTO_DEFECTO.paradaMinutos;
  const paradaRadioM = seg?.paradaRadioM ?? SEGUIMIENTO_DEFECTO.paradaRadioM;
  const puntoRutaRadioM = seg?.puntoRutaRadioM ?? SEGUIMIENTO_DEFECTO.puntoRutaRadioM;
  const paradaMotivos = seg?.paradaMotivos?.length ? seg.paradaMotivos : SEGUIMIENTO_DEFECTO.paradaMotivos;

  // ---- Próxima marcación ----
  const [ultimaLocal, setUltimaLocal] = useState<number | null>(() => (viajeId ? leerUltimaMarcacionLocal(viajeId) : null));
  useEffect(() => { setUltimaLocal(viajeId ? leerUltimaMarcacionLocal(viajeId) : null); }, [viajeId]);
  const ultimaEnCola = useMemo(() => {
    let max: number | null = null;
    for (const p of pendientes) {
      if (p.tipo !== 'evento' || p.payload.tipo !== 'MARCACION') continue;
      const t = aMs(p.payload.ocurridoEn);
      if (t !== null && (max === null || t > max)) max = t;
    }
    return max;
  }, [pendientes]);
  const ultimaLocalMs = useMemo(() => {
    const a = ultimaLocal;
    const b = ultimaEnCola;
    return a === null ? b : b === null ? a : Math.max(a, b);
  }, [ultimaLocal, ultimaEnCola]);
  const proximaMs = useMemo(
    () => proximaMarcacionMs({ seg, horaSalida, ultimaLocalMs }),
    [seg, horaSalida, ultimaLocalMs],
  );

  // ---- Alarma (en la app de Android también: permisos de avisos, alarmas exactas y micrófono) ----
  const nativa = esNativo();
  const [exacta, setExacta] = useState<boolean | null>(null);
  const [microfono, setMicrofono] = useState<boolean | null>(null);
  const [pidiendoApp, setPidiendoApp] = useState(false);
  const [vencida, setVencida] = useState(false);
  const pausadaRef = useRef(false);
  const corteRef = useRef<() => void>(() => undefined);
  const [audio, setAudio] = useState<EstadoAudio>(() => estadoAudio());
  const [avisos, setAvisos] = useState<EstadoAvisos>(() => estadoAvisos());
  useEffect(() => alCambiarAudio(() => { if (!nativa) setAudio(estadoAudio()); }), [nativa]);

  /** Lee los permisos de la app (avisos, alarmas exactas, micrófono) y los refleja en la pantalla. */
  const leerPermisosApp = useCallback(async () => {
    const p = await leerPermisosAlarma();
    if (p) {
      setAvisos(p.avisos);
      setAudio(p.avisos === 'activos' ? 'activo' : 'bloqueado');
      setExacta(p.exacta);
    }
    setMicrofono(await leerPermisoVoz());
  }, []);
  const pedirAvisosApp = useCallback(async () => {
    setPidiendoApp(true);
    try { await pedirPermisosAlarma(); await leerPermisosApp(); } finally { setPidiendoApp(false); }
  }, [leerPermisosApp]);
  // Al abrir la pantalla y cada vez que la app vuelve a primer plano (el custodio pudo cambiar un permiso en Ajustes).
  useEffect(() => {
    if (!nativa) return undefined;
    void leerPermisosApp();
    return alVolverALaApp(() => {
      void leerPermisosApp();
      // Con la pantalla apagada los temporizadores de la página se frenan: se avisa para que cada uno reevalúe.
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }, [nativa, leerPermisosApp]);

  useEffect(() => {
    if (!activo || proximaMs === null) { setVencida(false); return undefined; }
    let timer = 0;
    const evaluar = () => {
      window.clearTimeout(timer);
      const falta = proximaMs - ahoraServidorMs();
      if (falta <= 0) { setVencida(true); return; }
      setVencida(false);
      timer = window.setTimeout(evaluar, Math.min(falta + 50, 2_000_000_000));
    };
    evaluar();
    const alVolver = () => { if (document.visibilityState === 'visible') evaluar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => { window.clearTimeout(timer); document.removeEventListener('visibilitychange', alVolver); };
  }, [activo, proximaMs]);

  const guia = viaje?.numeroGuia ?? '';
  useEffect(() => {
    if (!vencida) { void quitarAviso(); void quitarAvisosEntregados(); detenerVibracion(); return undefined; }
    const tanda = () => {
      if (pausadaRef.current) return;
      // En la app de Android los avisos programados ya suenan y vibran (también con el celular bloqueado): repetirlo
      // aquí sería sonar doble. Si no se pudieron programar (falta el permiso de avisos), esta es la alarma.
      if (alarmaNativaProgramada()) return;
      corteRef.current();
      corteRef.current = sonarTanda(8000);
      vibrarAlarma();
      if (document.visibilityState === 'hidden') void mostrarAviso('Toca marcar', `Viaje ${guia}: ya toca marcar. Abre la pantalla de campo.`);
    };
    tanda();
    const cada30 = window.setInterval(tanda, 30_000);
    const alVolver = () => { if (document.visibilityState === 'visible') tanda(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      window.clearInterval(cada30);
      document.removeEventListener('visibilitychange', alVolver);
      corteRef.current();
      corteRef.current = () => undefined;
      detenerVibracion();
    };
  }, [vencida, guia]);

  // En la app de Android la alarma real la programa el sistema (suena con el celular bloqueado, no depende de que esta
  // página siga corriendo). Se reprograma cada vez que cambia la hora de la próxima marcación (al marcar, al
  // sincronizar con el servidor) y se cancela solo cuando el viaje termina o se cierra la sesión: NO por un estado
  // pasajero (por ejemplo, mientras la pantalla todavía carga), para no perder una alarma ya programada.
  const sesionPrevia = useRef(false);
  useEffect(() => {
    if (!nativa) return;
    const cerroSesion = sesionPrevia.current && !sesionActiva;
    sesionPrevia.current = sesionActiva;
    const viajeTerminado = !!viaje && estado !== null && estado !== 'EN_CAMINO';
    if (cerroSesion || viajeTerminado || viaje?.soloLectura) { void cancelarAlarma(); return; }
    if (activo && proximaMs !== null && avisos === 'activos') {
      void programarAlarma({ cuandoMs: proximaMs - desfaseReloj(), guia: viaje?.numeroGuia || 'en curso' });
    }
  }, [nativa, activo, sesionActiva, viaje, estado, proximaMs, avisos]);

  const silenciar = useCallback(() => { corteRef.current(); detenerVibracion(); void quitarAvisosEntregados(); }, []);
  const pausarAlarma = useCallback((p: boolean) => {
    pausadaRef.current = p;
    if (p) { corteRef.current(); detenerVibracion(); }
  }, []);
  const activarAlarma = useCallback(async () => {
    if (nativa) { await pedirAvisosApp(); return; }
    await desbloquearAudio();
    setAudio(estadoAudio());
  }, [nativa, pedirAvisosApp]);
  const activarAvisos = useCallback(async () => {
    if (nativa) { await pedirAvisosApp(); return; }
    setAvisos(await pedirAvisos());
  }, [nativa, pedirAvisosApp]);

  // ---- Pantalla encendida ----
  const [quierePantalla, setQuierePantalla] = useState(leerPreferencia);
  const [pantallaActiva, setPantallaActiva] = useState(false);
  const alternarPantalla = useCallback(() => {
    setQuierePantalla((v) => {
      try { localStorage.setItem(K_PANTALLA, v ? 'no' : 'si'); } catch { /* sin almacenamiento */ }
      return !v;
    });
  }, []);
  useEffect(() => {
    if (!activo || !quierePantalla || !pantallaEncendidaSoportada()) { setPantallaActiva(false); return undefined; }
    let cancelado = false;
    let centinela: Awaited<ReturnType<typeof mantenerPantalla>> = null;
    const pedir = async () => {
      if (document.visibilityState !== 'visible' || centinela) return;
      const c = await mantenerPantalla();
      if (cancelado) { void c?.release().catch(() => undefined); return; }
      centinela = c;
      setPantallaActiva(!!c);
      c?.addEventListener('release', () => { centinela = null; setPantallaActiva(false); });
    };
    void pedir();
    const alVolver = () => { if (document.visibilityState === 'visible') void pedir(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      cancelado = true;
      document.removeEventListener('visibilitychange', alVolver);
      void centinela?.release().catch(() => undefined);
      setPantallaActiva(false);
    };
  }, [activo, quierePantalla]);

  // ---- Permiso de ubicación ----
  // En la app de Android el WebView no recuerda el permiso entre aperturas: se parte de lo anotado (`ubicacionAppConcedida`).
  const permisoInicial: PermisoUbicacion = nativa && ubicacionAppConcedida() ? 'granted' : 'unknown';
  const [permiso, setPermiso] = useState<PermisoUbicacion>(permisoInicial);
  const permisoRef = useRef<PermisoUbicacion>(permisoInicial);
  const [pidiendoPermiso, setPidiendoPermiso] = useState(false);
  const ponerPermiso = useCallback((p: PermisoUbicacion) => {
    if (nativa) {
      // «prompt» es lo que el WebView dice siempre al abrir; no le quita lo ya concedido.
      if (p === 'prompt' && ubicacionAppConcedida()) return;
      if (p === 'granted') recordarUbicacionApp(true);
      else if (p === 'denied') recordarUbicacionApp(false);
    }
    permisoRef.current = p;
    setPermiso(p);
  }, [nativa]);
  useEffect(() => {
    let quitar: () => void = () => undefined;
    let vivo = true;
    const consultar = () => consultarPermisoUbicacion().then((r) => {
      if (!vivo) return;
      // Los navegadores que no saben decirlo («unknown») no pisan lo que ya se supo por una prueba.
      if (r.permiso !== 'unknown' || permisoRef.current === 'unknown') ponerPermiso(r.permiso);
      quitar = r.escuchar(ponerPermiso);
    });
    void consultar();
    return () => { vivo = false; quitar(); };
  }, [ponerPermiso]);
  const pedirPermiso = useCallback(async () => {
    setPidiendoPermiso(true);
    try {
      const r = await probarUbicacion();
      if (r === 'ok') ponerPermiso('granted');
      else if (r === 'denegado') ponerPermiso('denied');
    } finally {
      setPidiendoPermiso(false);
    }
  }, [ponerPermiso]);

  // ---- Puntos automáticos y parada ----
  const [ultimoPuntoEn, setUltimoPuntoEn] = useState<number | null>(null);
  const ultimoPuntoRef = useRef(0);
  const tomandoRef = useRef(false);
  const [quietoCrudo, setQuietoCrudo] = useState<{ desde: number; minutos: number; lat: number; lng: number } | null>(null);
  const [descartadaDesde, setDescartadaDesde] = useState<number | null>(null);
  const configRef = useRef({ paradaMinutos, paradaRadioM });
  configRef.current = { paradaMinutos, paradaRadioM };

  useEffect(() => { if (viajeId) limpiarBuffersAjenos(viajeId); }, [viajeId]);

  /** Guarda un punto en el buffer y evalúa si el celular lleva un rato quieto (lo usan la ubicación de la página y la nativa). */
  const registrarUbicacion = useCallback((u: { lat: number; lng: number; precisionM?: number | null }, tomadaEn: Date) => {
    if (!viajeId) return;
    const p = agregarPunto(viajeId, u, tomadaEn);
    const t = new Date(p.tomadaEn).getTime();
    ultimoPuntoRef.current = t;
    setUltimoPuntoEn(t);
    ponerPermiso('granted');
    const r = evaluarQuietud(leerAncla(viajeId), { lat: u.lat, lng: u.lng, tomadaEn: t }, configRef.current.paradaMinutos, configRef.current.paradaRadioM);
    guardarAncla(viajeId, r.ancla);
    setQuietoCrudo(r.enParada ? { desde: r.ancla.desde, minutos: Math.floor(r.quietoMin), lat: u.lat, lng: u.lng } : null);
  }, [viajeId, ponerPermiso]);

  const tomarPunto = useCallback(async () => {
    if (tomandoRef.current || !viajeId) return;
    tomandoRef.current = true;
    try {
      const u = await tomarUbicacion();
      if (!u) return;
      registrarUbicacion(u, new Date());
    } finally {
      tomandoRef.current = false;
    }
  }, [viajeId, registrarUbicacion]);

  useEffect(() => {
    if (!activo || !viajeId) return undefined;
    ultimoPuntoRef.current = 0;
    const revisar = () => {
      if (document.visibilityState !== 'visible' || permisoRef.current === 'denied') return;
      if (Date.now() - ultimoPuntoRef.current >= ubicacionAutoMin * 60_000 - 1_000) void tomarPunto();
    };
    revisar();
    // Se revisa cada 15 s contra la hora del último punto (no un temporizador largo): el navegador frena los largos.
    const t = window.setInterval(revisar, 15_000);
    document.addEventListener('visibilitychange', revisar);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', revisar); };
  }, [activo, viajeId, ubicacionAutoMin, tomarPunto]);

  const quieto = useMemo(() => {
    if (!activo || !quietoCrudo || descartadaDesde === quietoCrudo.desde) return null;
    const desde = quietoCrudo.desde;
    const justificada =
      (viaje?.novedades ?? []).some((n) => n.novedadTipo === 'PARADA' && (aMs(n.ocurridoEn) ?? 0) >= desde)
      || pendientes.some((p) => p.tipo === 'evento' && p.payload.tipo === 'NOVEDAD' && p.payload.novedadTipo === 'PARADA' && (aMs(p.payload.ocurridoEn) ?? 0) >= desde);
    if (justificada) return null;
    const puntosRuta = (viaje?.ruta?.puntos ?? []).flatMap((p) => (typeof p.lat === 'number' && typeof p.lng === 'number' ? [{ lat: p.lat, lng: p.lng }] : []));
    if (puntosRuta.length && cercaDePuntoRuta(quietoCrudo, puntosRuta, puntoRutaRadioM)) return null;
    return { desde, minutos: quietoCrudo.minutos };
  }, [activo, quietoCrudo, descartadaDesde, viaje?.novedades, viaje?.ruta?.puntos, pendientes, puntoRutaRadioM]);
  const descartarQuieto = useCallback(() => { if (quietoCrudo) setDescartadaDesde(quietoCrudo.desde); }, [quietoCrudo]);

  // ---- Envío de los puntos (lo llama CampoPage en el envío periódico, junto a la cola estricta) ----
  /** Hora (ms) en que empezó el envío en curso; 0 = ninguno. */
  const enviandoDesdeRef = useRef(0);
  /** Envíos seguidos que fallaron (la app de Android espera más entre intentos mientras fallen). */
  const fallosEnvioRef = useRef(0);
  const ultimoLatidoRef = useRef(0);
  const activoRef = useRef(activo);
  activoRef.current = activo;
  const onSeguimientoRef = useRef(onSeguimiento);
  onSeguimientoRef.current = onSeguimiento;

  const vaciarUbicaciones = useCallback(async () => {
    // Un envío colgado (red caída a medias, página congelada) no puede bloquear los siguientes: pasados 2 min se
    // considera perdido. Se compara con la hora (no con temporizadores: con la pantalla apagada no corren).
    const ahora = Date.now();
    if (!viajeId || (enviandoDesdeRef.current !== 0 && ahora - enviandoDesdeRef.current < 120_000)) return;
    enviandoDesdeRef.current = ahora;
    try {
      // Si la salida todavía no subió, el servidor descartaría los puntos: se esperan. En la app de Android se mira el
      // espejo síncrono (IndexedDB no responde con la pantalla apagada); si no se sabe, no se frena: el servidor ya
      // descarta lo anterior a la salida.
      if (nativa) {
        if (haySalidaPendienteSinEspera(viajeId)) return;
      } else {
        const cola = await listarPendientes();
        if (cola.some((p) => p.custodiaId === viajeId && p.tipo === 'evento' && p.payload.tipo === 'SALIDA')) return;
      }
      for (let vuelta = 0; vuelta < 5; vuelta += 1) {
        const lote = leerPuntos(viajeId).slice(0, MAX_POR_ENVIO);
        // Sin puntos solo se manda el latido (cada minuto, y solo en camino): le dice a la oficina que hay señal.
        if (lote.length === 0 && (!activoRef.current || Date.now() - ultimoLatidoRef.current < 60_000)) return;
        const bateria = await leerBateria();
        const enviado = Date.now();
        try {
          const r = await enviarUbicaciones({ items: lote, permiso: permisoRef.current, bateria });
          quitarPuntos(viajeId, lote.map((p) => p.clientUuid));
          ultimoLatidoRef.current = Date.now();
          fallosEnvioRef.current = 0;
          registrarServidorEn(r.seguimiento.servidorEn, enviado, Date.now());
          onSeguimientoRef.current(r.seguimiento);
          if (lote.length < MAX_POR_ENVIO) return;
        } catch (err) {
          fallosEnvioRef.current += 1;
          // Sin señal o servidor ocupado: los puntos se quedan. Si el servidor los rechaza no se reintentan eternamente.
          if (clasificarError(err).clase === 'rechazado') quitarPuntos(viajeId, lote.map((p) => p.clientUuid));
          return;
        }
      }
    } finally {
      // Solo suelta su propio turno (si pasó por «colgado» y otro envío ya empezó, no se lo quita).
      if (enviandoDesdeRef.current === ahora) enviandoDesdeRef.current = 0;
    }
  }, [viajeId, nativa]);

  // App de Android: la ubicación llega de un servicio en primer plano que sigue con la pantalla bloqueada (aviso fijo
  // «registrando el recorrido»). El servicio da un punto por segundo: solo se guarda el que toca según
  // `ubicacionAutoMin`. Como esos puntos actualizan `ultimoPuntoRef`, la revisión de la página (la que solo corre con
  // la pantalla a la vista) no toma otro mientras el servicio funcione, y vuelve a tomarlos si falla.
  //
  // Con la pantalla apagada los temporizadores de la página (el envío periódico de CampoPage) se frenan, pero esta
  // devolución de llamada del servicio SÍ se sigue ejecutando: por eso el envío al servidor (mismo lote con
  // clientUuid, mismo endpoint, por la red de Android: ver `enviarUbicaciones`) se dispara desde aquí, sin esperar
  // al temporizador. Un solo envío a la vez (`vaciarUbicaciones` lo cuida) y, si falla, se espera más entre intentos.
  const ultimoIntentoNativoRef = useRef(0);
  useEffect(() => {
    if (!activo || !viajeId || !recorridoNativoDisponible()) return undefined;
    ultimoIntentoNativoRef.current = 0;
    const subir = () => {
      const espera = fallosEnvioRef.current === 0 ? 15_000 : Math.min(15_000 * 2 ** fallosEnvioRef.current, 300_000);
      if (Date.now() - ultimoIntentoNativoRef.current < espera) return;
      ultimoIntentoNativoRef.current = Date.now();
      void vaciarUbicaciones();
    };
    const parar = iniciarRecorrido({
      alPunto: (p) => {
        if (p.tomadaEn - ultimoPuntoRef.current >= ubicacionAutoMin * 60_000 - 1_000) {
          registrarUbicacion({ lat: p.lat, lng: p.lng, precisionM: p.precisionM }, new Date(p.tomadaEn));
          // Punto nuevo: se sube ya (sin esperar los 15 s), salvo que toque esperar por fallos seguidos.
          ultimoIntentoNativoRef.current = Math.min(ultimoIntentoNativoRef.current, Date.now() - 15_000);
        }
        // Sin punto nuevo solo puede tocar el latido (cada minuto, lo decide `vaciarUbicaciones`).
        subir();
      },
      alSinPermiso: () => ponerPermiso('denied'),
    });
    return () => { parar?.(); };
  }, [activo, viajeId, ubicacionAutoMin, registrarUbicacion, ponerPermiso, vaciarUbicaciones]);

  /** Se hizo una marcación aquí: la próxima se recalcula en el acto, sin esperar al servidor. */
  const alMarcar = useCallback((ocurridoEnMs: number) => {
    if (viajeId) guardarUltimaMarcacionLocal(viajeId, ocurridoEnMs);
    setUltimaLocal((a) => (a === null || ocurridoEnMs > a ? ocurridoEnMs : a));
  }, [viajeId]);

  const desfase = desfaseReloj();
  const vista: SeguimientoVista = {
    activo, intervaloMin, proximaMs, vencida, paradaMotivos, ubicacionAutoMin,
    permiso, pidiendoPermiso, pedirPermiso, ultimoPuntoEn,
    audio, activarAlarma, silenciar, pausarAlarma, avisos, activarAvisos,
    pantalla: { soportada: pantallaEncendidaSoportada(), activa: pantallaActiva, quiere: quierePantalla, alternar: alternarPantalla },
    quieto, descartarQuieto,
    relojDesfasadoMin: Math.round(Math.abs(desfase) / 60_000),
    app: {
      nativa, exacta, microfono, pidiendo: pidiendoApp || pidiendoPermiso, abrirAjustes: abrirAjustesApp,
      // Uno por uno y en el orden que se le explicó al custodio: avisos y alarmas, ubicación, micrófono.
      pedirTodo: async () => {
        await pedirAvisosApp();
        if (permisoRef.current !== 'granted') await pedirPermiso();
        await pedirPermisoVoz();
        await leerPermisosApp();
      },
    },
  };
  return { vista, vaciarUbicaciones, alMarcar };
}
