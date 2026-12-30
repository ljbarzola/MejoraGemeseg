import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, RefreshCw, Smartphone } from 'lucide-react';
import {
  abrirSesionCampo, cambiarViajeCampo, cerrarSesionCampo, clasificarError, enviarCambiosGuia, enviarCarga, enviarEventos, enviarFirma, enviarFoto,
  getEstadoCampo, getViajeCampo, guardarSesion, guardarSnapshot, leerSnapshot,
  olvidarCelularViejo, sesionGuardada, tomarUbicacion,
  type DatosFoto, type EventoEnvio, type SesionGuardada,
} from '../../services/custodiaCampo.service';
import type {
  CambioGuia, EstadoCampo, EstadoViaje, MomentoFoto, TipoNovedad, Ubicacion, ViajeCampo,
} from '../../types/custodiaCampo';
import {
  encolar, listarPendientes, nuevoUuid, procesarCola, type Pendiente, type ResultadoEnvio,
} from '../../utils/colaCampo';
import { aplicarCambios, aplicarCarga, gruposDelCustodio } from '../../utils/guiaCampo';
import { ahoraServidorISO, registrarServidorEn } from '../../utils/seguimientoCampo';
import type { SeguimientoCampo } from '../../types/custodiaSeguimiento';
import { useSeguimientoCampo } from '../../components/campo/useSeguimientoCampo';
import { registrarSwCampo } from '../../utils/registrarSwCampo';
import Campo, { Req } from '../../components/campo/Campo';
import { irAlCampo, useErrores } from '../../components/campo/errores';
import { HojaMisViajes, type MisViajesDatos } from '../../components/campo/MisViajes';
import PantallaViaje, {
  type AccionesViaje, type FotoTomada, type FotoVista, type VistaViaje,
} from '../../components/campo/PantallaViaje';
import '../../styles/campo.css';

type Pantalla = 'cargando' | 'entrar' | 'viaje' | 'sin_conexion';

const ubicacionDe = (u: Ubicacion | null) => (u ? { lat: u.lat, lng: u.lng, precisionM: u.precisionM } : {});

/** Manda UN elemento de la cola al servidor y dice qué hacer con el resultado. */
async function enviarUno(p: Pendiente): Promise<ResultadoEnvio> {
  try {
    switch (p.tipo) {
      case 'evento': {
        const resultados = await enviarEventos([p.payload]);
        const mio = resultados.find((r) => r.clientUuid === p.payload.clientUuid) ?? resultados[0];
        if (mio && !mio.ok) return { ok: false, clase: 'rechazado', mensaje: (mio.error || 'El servidor no aceptó este registro.').slice(0, 240) };
        return { ok: true };
      }
      case 'foto':
        await enviarFoto(p.payload.foto, p.payload.miniatura, p.payload.datos);
        return { ok: true };
      case 'firma':
        await enviarFirma(p.payload);
        return { ok: true };
      case 'guia':
        await enviarCambiosGuia(p.payload.cambios);
        return { ok: true };
      case 'carga':
        await enviarCarga(p.payload.operaciones);
        return { ok: true };
      default:
        return { ok: true };
    }
  } catch (err) {
    const c = clasificarError(err, 'El servidor no aceptó este registro.');
    return { ok: false, clase: c.clase, mensaje: c.mensaje };
  }
}

function Centro({ titulo, texto, children }: { titulo: string; texto?: string; children?: React.ReactNode }) {
  return (
    <main className="cp-centro">
      <Smartphone size={44} color="#12375f" aria-hidden="true" />
      <h1 className="cp-titulo">{titulo}</h1>
      {texto && <p className="cp-texto">{texto}</p>}
      {children}
    </main>
  );
}

function PantallaEntrar({ aviso, porSubir, onEntrar }: {
  aviso: string;
  porSubir: number;
  onEntrar: (s: SesionGuardada) => void;
}) {
  const [cedula, setCedula] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [olvido, setOlvido] = useState(false);
  const { errores, limpiar, fallar } = useErrores();
  useEffect(() => { if (olvido) irAlCampo('pin-olvidado'); }, [olvido]);

  async function entrar() {
    setError('');
    const fallos = [];
    if (!cedula.trim()) fallos.push({ id: 'cedula', mensaje: 'Escribe tu cédula.' });
    if (pin.length < 4) fallos.push({ id: 'pin', mensaje: 'Escribe tu PIN de 4 números.' });
    if (fallos.length) { fallar(fallos); return; }
    setEnviando(true);
    try {
      const r = await abrirSesionCampo(cedula.trim(), pin);
      const s: SesionGuardada = { token: r.sesion, custodiaId: r.custodiaId, nombre: r.nombre, rol: r.rol };
      guardarSesion(s);
      onEntrar(s);
    } catch (err) {
      const c = clasificarError(err, 'Cédula o PIN incorrectos');
      setError(c.clase === 'sin_red' ? 'Sin señal. Se necesita señal para entrar.' : c.clase === 'reintentar' ? 'No se pudo entrar ahora. Inténtalo en un momento.' : c.mensaje);
      setPin('');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Centro titulo="Entrar" texto="Escribe tu cédula y tu PIN de 4 números para ver tu viaje.">
      {aviso && <div className="cp-msg cp-msg--aviso">{aviso}</div>}
      {porSubir > 0 && <div className="cp-msg cp-msg--aviso">Hay {porSubir} por subir. Se enviarán apenas entres con señal.</div>}
      {error && <div className="cp-msg cp-msg--error" role="alert">{error}</div>}
      <p className="cp-leyenda">Los campos con <Req /> son obligatorios.</p>
      <Campo id="cedula" etiqueta="Cédula" obligatorio error={errores.cedula}>
        <input id="cedula" value={cedula} onChange={(e) => { setCedula(e.target.value.replace(/[^A-Za-z0-9]/g, '').toUpperCase()); limpiar('cedula'); }} inputMode="text" autoCapitalize="characters" autoComplete="off" spellCheck={false} maxLength={20} aria-invalid={!!errores.cedula} />
      </Campo>
      <Campo id="pin" etiqueta="PIN" obligatorio error={errores.pin}>
        <input id="pin" className="cp-pin" type="password" value={pin} onChange={(e) => { setPin(e.target.value.replace(/\D/g, '').slice(0, 4)); limpiar('pin'); }} inputMode="numeric" autoComplete="off" maxLength={4} placeholder="••••" aria-invalid={!!errores.pin} />
      </Campo>
      <button type="button" className="cp-btn cp-btn--primario" onClick={entrar} disabled={enviando}>{enviando ? 'Entrando...' : 'Entrar'}</button>
      <button type="button" className="cp-btn cp-btn--suave" onClick={() => setOlvido((v) => !v)} aria-expanded={olvido}>¿Olvidaste tu PIN?</button>
      {olvido && (
        <div className="cp-msg cp-msg--aviso" role="status" id="pin-olvidado">
          Comunícate con Operaciones para que te genere un nuevo PIN.
        </div>
      )}
      <p className="cp-texto">Entra quien va a cargo del viaje (el chofer o un custodio), con su PIN. Si no puedes entrar, pide a Operaciones que te asignen el viaje.</p>
    </Centro>
  );
}

/**
 * Pantalla de campo (`/campo`, 2026-11-24, Fase 2 de «Custodias en campo»). La usa el custodio en el celular de la
 * empresa: vincular el celular una vez, entrar con cédula y PIN, y registrar salida, puntos, novedades, fotos, firmas
 * y llegada. Es una página pública (sin sesión de la app, sin menú ni chat): todo pasa por el servidor con el token
 * del celular y el de la sesión del custodio.
 *
 * Sin señal, TODO lo que se hace se guarda primero en el celular (`utils/colaCampo.ts`) y se sube después en orden;
 * el estado en pantalla sale del servidor más lo que está en esa cola, así «Salimos» se ve hecho aunque no haya señal.
 */
export default function CampoPage() {
  const [pantalla, setPantalla] = useState<Pantalla>('cargando');
  const [estado, setEstado] = useState<EstadoCampo | null>(null);
  const [cambiandoViaje, setCambiandoViaje] = useState(false);
  const [errorCambio, setErrorCambio] = useState('');
  // En la pantalla «el detalle se mostrará más tarde» también se puede ir a otro de los viajes de hoy.
  const [verMisViajesOculto, setVerMisViajesOculto] = useState(false);
  const [viaje, setViaje] = useState<ViajeCampo | null>(null);
  const [sesion, setSesion] = useState<SesionGuardada | null>(() => sesionGuardada());
  const [pendientes, setPendientes] = useState<Pendiente[]>([]);
  const [rechazos, setRechazos] = useState<{ id: number; titulo: string; mensaje: string }[]>([]);
  const [conectado, setConectado] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [sinSenalServidor, setSinSenalServidor] = useState(false);
  const [aviso, setAviso] = useState('');
  const [enProceso, setEnProceso] = useState<{ uuid: string; momento: MomentoFoto; etiqueta: string }[]>([]);

  const estadoRef = useRef<EstadoCampo | null>(null);
  const viajeRef = useRef<ViajeCampo | null>(null);
  const custodiaIdRef = useRef<number | null>(null);
  const sesionRef = useRef<SesionGuardada | null>(sesion);
  const vaciandoRef = useRef(false);
  // Los puntos de ubicación y la última marcación los maneja `useSeguimientoCampo` (más abajo); estos enlaces dejan
  // que el envío periódico y las acciones lo usen sin reordenar todo el archivo.
  const vaciarUbicacionesRef = useRef<() => Promise<void>>(async () => undefined);
  const alMarcarRef = useRef<(ms: number) => void>(() => undefined);
  const contadorRef = useRef(0);
  // Miniaturas de las fotos tomadas en este celular (las que ya subieron no se vuelven a bajar).
  const urlsRef = useRef<Map<string, string>>(new Map());

  useEffect(() => { document.title = 'Custodia en campo'; }, []);
  // Para que la pantalla abra aunque no haya señal (solo en la versión publicada; ver `utils/registrarSwCampo.ts`).
  useEffect(() => { registrarSwCampo(); }, []);
  useEffect(() => {
    const urls = urlsRef.current;
    return () => { urls.forEach((u) => URL.revokeObjectURL(u)); urls.clear(); };
  }, []);

  const refrescarPendientes = useCallback(async () => {
    const id = custodiaIdRef.current;
    if (!id) { setPendientes([]); return; }
    const lista = (await listarPendientes()).filter((p) => p.custodiaId === id);
    for (const p of lista) {
      if (p.tipo === 'foto' && !urlsRef.current.has(p.clientUuid)) urlsRef.current.set(p.clientUuid, URL.createObjectURL(p.payload.miniatura));
    }
    setPendientes(lista);
  }, []);

  const cargarViaje = useCallback(async () => {
    if (!sesionRef.current) return;
    try {
      const enviadoMs = Date.now();
      const v = await getViajeCampo();
      // La hora del servidor sirve para corregir un reloj de celular desfasado (marcaciones y alarma).
      if (v.seguimiento?.servidorEn) registrarServidorEn(v.seguimiento.servidorEn, enviadoMs, Date.now());
      viajeRef.current = v;
      setViaje(v);
      setSinSenalServidor(false);
      // «Mis viajes de hoy» se renueva junto con el viaje (puede haber entrado otro viaje al día).
      try {
        const e = await getEstadoCampo();
        if (e.sesion && e.viaje && e.viaje.id === v.id) { estadoRef.current = e; setEstado(e); }
      } catch (err) { console.error(err); }
      if (estadoRef.current) guardarSnapshot({ estado: estadoRef.current, viaje: v, guardadoEn: Date.now() });
    } catch (err) {
      const c = clasificarError(err);
      if (c.clase === 'no_autorizado') await resolverNoAutorizado();
      else setSinSenalServidor(true);
    }
    // `resolverNoAutorizado` solo usa refs y setters estables.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Un 401: la sesión del custodio se cerró (venció, otra persona entró en su lugar o ya no está en el viaje).
  const resolverNoAutorizado = useCallback(async () => {
    try {
      const e = await getEstadoCampo();
      if (e.sesion) return; // la sesión sigue buena: fue un tropiezo
    } catch {
      return; // sin señal: se intenta de nuevo luego
    }
    guardarSesion(null);
    sesionRef.current = null;
    setSesion(null);
    setAviso('Tu sesión se cerró. Entra de nuevo; lo que quedó por subir se enviará.');
    setPantalla('entrar');
  }, []);

  const vaciar = useCallback(async (forzar = false) => {
    const id = custodiaIdRef.current;
    if (!id || !sesionRef.current || vaciandoRef.current) return;
    vaciandoRef.current = true;
    try {
      const r = await procesarCola(id, enviarUno, forzar);
      await refrescarPendientes();
      setSinSenalServidor(r.sinSenal);
      if (r.rechazados.length) {
        setRechazos((prev) => [...prev, ...r.rechazados.map((x) => ({ id: ++contadorRef.current, ...x }))]);
      }
      if (r.sesionVencida) await resolverNoAutorizado();
      else if (r.enviados > 0 || r.rechazados.length) await cargarViaje();
    } finally {
      vaciandoRef.current = false;
    }
    // Los puntos de ubicación van aparte de la cola estricta: no la frenan ni se frenan con ella.
    void vaciarUbicacionesRef.current();
  }, [cargarViaje, refrescarPendientes, resolverNoAutorizado]);

  const cargarEstado = useCallback(async () => {
    olvidarCelularViejo();
    const s = sesionGuardada();
    // Sin sesión guardada: se pide cédula y PIN (no hace falta señal para mostrar la pantalla).
    if (!s) {
      custodiaIdRef.current = null;
      sesionRef.current = null;
      setSesion(null);
      await refrescarPendientes();
      setPantalla('entrar');
      return;
    }
    try {
      const e = await getEstadoCampo();
      setSinSenalServidor(false);
      estadoRef.current = e;
      setEstado(e);
      custodiaIdRef.current = e.viaje?.id ?? null;
      if (e.sesion && e.viaje && s.custodiaId === e.viaje.id) {
        sesionRef.current = s;
        setSesion(s);
        await refrescarPendientes();
        setPantalla('viaje');
        await cargarViaje();
      } else {
        // La sesión ya no vale o el viaje cambió: se entra de nuevo (lo que quedó por subir se conserva).
        guardarSesion(null);
        sesionRef.current = null;
        setSesion(null);
        viajeRef.current = null;
        setViaje(null);
        await refrescarPendientes();
        setAviso(e.sesion && !e.viaje ? 'Ya no tienes un viaje asignado. Pide a Operaciones que te agreguen.' : 'Tu sesión se cerró. Entra de nuevo.');
        setPantalla('entrar');
      }
    } catch (err) {
      const c = clasificarError(err);
      // Sin señal: se abre con lo último que se vio, si hay una sesión guardada de ese mismo viaje.
      if (c.clase === 'sin_red' || c.clase === 'reintentar') setSinSenalServidor(true);
      const snap = leerSnapshot();
      if (snap?.estado.viaje && snap.viaje && s.custodiaId === snap.estado.viaje.id) {
        estadoRef.current = snap.estado;
        viajeRef.current = snap.viaje;
        custodiaIdRef.current = snap.estado.viaje.id;
        sesionRef.current = s;
        setEstado(snap.estado);
        setViaje(snap.viaje);
        setSesion(s);
        await refrescarPendientes();
        setPantalla('viaje');
      } else {
        setPantalla('sin_conexion');
      }
    }
  }, [cargarViaje, refrescarPendientes]);

  useEffect(() => { void cargarEstado(); }, [cargarEstado]);

  // Con el viaje abierto: se reenvía lo pendiente cada 20 s, al volver la señal y al volver a la pantalla.
  useEffect(() => {
    if (pantalla !== 'viaje') return;
    void vaciar(false);
    const t1 = window.setInterval(() => { void vaciar(false); }, 20_000);
    const t2 = window.setInterval(() => { if (document.visibilityState === 'visible') void cargarViaje(); }, 30_000);
    const alConectar = () => { setConectado(true); void vaciar(true); void cargarViaje(); };
    const alDesconectar = () => setConectado(false);
    const alVolver = () => { if (document.visibilityState === 'visible') { void vaciar(true); void cargarViaje(); } };
    window.addEventListener('online', alConectar);
    window.addEventListener('offline', alDesconectar);
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      window.clearInterval(t1);
      window.clearInterval(t2);
      window.removeEventListener('online', alConectar);
      window.removeEventListener('offline', alDesconectar);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [pantalla, vaciar, cargarViaje]);

  // ---- Lo que se registra: primero a la cola del celular, después se intenta subir ----

  const despues = useCallback(async () => {
    await refrescarPendientes();
    void vaciar(true);
  }, [refrescarPendientes, vaciar]);

  const idViaje = () => custodiaIdRef.current as number;

  const encolarEvento = useCallback(async (tipo: EventoEnvio['tipo'], extra: Partial<EventoEnvio>, titulo: string, ocurridoEn: string, u: Ubicacion | null, uuid?: string) => {
    const clientUuid = uuid ?? nuevoUuid();
    await encolar({ tipo: 'evento', payload: { clientUuid, tipo, ocurridoEn, ...extra, ...ubicacionDe(u) } }, idViaje(), titulo);
    return clientUuid;
  }, []);

  const encolarFoto = useCallback(async (
    f: FotoTomada,
    meta: { uuid?: string; momento: MomentoFoto; etiqueta?: string; puntoId?: number; eventoUuid?: string; comentario?: string },
    u: Ubicacion | null,
  ) => {
    const uuid = meta.uuid ?? nuevoUuid();
    if (!urlsRef.current.has(uuid)) urlsRef.current.set(uuid, URL.createObjectURL(f.miniatura));
    const datos: DatosFoto = {
      clientUuid: uuid, momento: meta.momento, tomadaEn: f.tomadaEn, origen: f.origen,
      ...(meta.etiqueta ? { etiqueta: meta.etiqueta } : {}),
      ...(meta.puntoId !== undefined ? { puntoId: meta.puntoId } : {}),
      ...(meta.eventoUuid ? { eventoUuid: meta.eventoUuid } : {}),
      ...(meta.comentario ? { comentario: meta.comentario } : {}),
      ...ubicacionDe(u),
    };
    await encolar({ tipo: 'foto', payload: { foto: f.foto, miniatura: f.miniatura, datos } }, idViaje(), `Foto${meta.etiqueta ? ` «${meta.etiqueta}»` : ''}`);
    return uuid;
  }, []);

  const acciones: AccionesViaje = useMemo(() => ({
    onFotoSlot: async (momento, etiqueta, fotos) => {
      // Cada foto lleva su propio uuid; la ubicación se toma una sola vez para todas.
      const lista = fotos.map((f) => ({ f, uuid: nuevoUuid() }));
      for (const { f, uuid } of lista) urlsRef.current.set(uuid, URL.createObjectURL(f.miniatura));
      setEnProceso((l) => [...l, ...lista.map(({ uuid }) => ({ uuid, momento, etiqueta }))]);
      try {
        const u = await tomarUbicacion();
        for (const { f, uuid } of lista) await encolarFoto(f, { uuid, momento, etiqueta }, u);
        await despues();
      } finally {
        const usados = new Set(lista.map((x) => x.uuid));
        setEnProceso((l) => l.filter((x) => !usados.has(x.uuid)));
      }
    },
    onSalida: async (texto) => {
      // La salida abre el seguimiento: su hora va corregida con el reloj del servidor para que la próxima marcación salga bien.
      const ocurridoEn = ahoraServidorISO();
      const u = await tomarUbicacion();
      await encolarEvento('SALIDA', texto ? { texto: texto.slice(0, 500) } : {}, 'Salimos', ocurridoEn, u);
      await despues();
    },
    onLlegada: async ({ texto, direccion, ciudad, firma, sinFirmaMotivo }) => {
      const u = await tomarUbicacion();
      // La firma va primero en la cola: el servidor la exige antes de aceptar la llegada. Las dos se guardan con la hora de ahora.
      if (firma) {
        await encolar({
          tipo: 'firma',
          payload: { clientUuid: nuevoUuid(), momento: 'LLEGADA', nombre: firma.nombre, ...(firma.cedula ? { cedula: firma.cedula } : {}), ...(firma.cargo ? { cargo: firma.cargo } : {}), imagenPng: firma.png, firmadaEn: new Date().toISOString(), ...(u ? { lat: u.lat, lng: u.lng } : {}) },
        }, idViaje(), 'Firma de recepción');
      }
      const lugar = { ...(direccion ? { direccionLlegada: direccion.slice(0, 200) } : {}), ...(ciudad ? { ciudadLlegada: ciudad.slice(0, 100) } : {}) };
      await encolarEvento('LLEGADA', { ...(texto ? { texto: texto.slice(0, 500) } : {}), ...lugar, ...(sinFirmaMotivo && !firma ? { sinFirmaMotivo: sinFirmaMotivo.slice(0, 300) } : {}) }, 'Llegamos', new Date().toISOString(), u);
      await despues();
    },
    onPunto: async ({ puntoId, texto }, foto) => {
      const ocurridoEn = new Date().toISOString();
      const u = await tomarUbicacion();
      const eventoUuid = await encolarEvento('PUNTO', { ...(puntoId !== undefined ? { puntoId } : {}), ...(texto ? { texto } : {}) }, puntoId !== undefined ? 'Punto de control' : 'Punto no previsto', ocurridoEn, u);
      if (foto) await encolarFoto(foto, { momento: 'PUNTO', puntoId, eventoUuid, comentario: texto }, u);
      await despues();
    },
    onNovedad: async ({ tipo, texto }, foto) => {
      const ocurridoEn = new Date().toISOString();
      const u = await tomarUbicacion();
      const eventoUuid = await encolarEvento('NOVEDAD', { novedadTipo: tipo, ...(texto ? { texto } : {}) }, 'Incidente', ocurridoEn, u);
      if (foto) await encolarFoto(foto, { momento: 'NOVEDAD', eventoUuid, comentario: texto }, u);
      await despues();
    },
    onFotoLibre: async (foto, comentario) => {
      const u = await tomarUbicacion();
      await encolarFoto(foto, { momento: 'LIBRE', comentario }, u);
      await despues();
    },
    onFirmaEquipo: async (cuando, png) => {
      const u = await tomarUbicacion();
      await encolar({
        tipo: 'firma',
        payload: { clientUuid: nuevoUuid(), momento: 'EQUIPO', cuando, imagenPng: png, firmadaEn: new Date().toISOString(), ...(u ? { lat: u.lat, lng: u.lng } : {}) },
      }, idViaje(), `Firma del ${viajeRef.current?.aCargo === 'chofer' ? 'chofer' : 'custodio'} a cargo`);
      await despues();
    },
    onFirma: async (momento, f) => {
      const firmadaEn = new Date().toISOString();
      const u = await tomarUbicacion();
      await encolar({
        tipo: 'firma',
        payload: { clientUuid: nuevoUuid(), momento, nombre: f.nombre, ...(f.cedula ? { cedula: f.cedula } : {}), ...(f.cargo ? { cargo: f.cargo } : {}), imagenPng: f.png, firmadaEn, ...(u ? { lat: u.lat, lng: u.lng } : {}) },
      }, idViaje(), momento === 'SALIDA' ? 'Firma de entrega' : 'Firma de recepción');
      await despues();
    },
    onDatos: async (cambios: CambioGuia[]) => {
      await encolar({ tipo: 'guia', payload: { cambios } }, idViaje(), 'Datos de la guía');
      await despues();
    },
    onCarga: async (operaciones, foto) => {
      // La foto del sello va ANTES en la cola: así, cuando el servidor recibe el sello, la foto ya está subida.
      if (foto) {
        const u = await tomarUbicacion();
        await encolarFoto(foto.foto, { uuid: foto.uuid, momento: 'SELLO', etiqueta: foto.etiqueta }, u);
      }
      await encolar({ tipo: 'carga', payload: { operaciones } }, idViaje(), 'Sellos y carga');
      await despues();
    },
    onMarcacion: async ({ intacta, texto }, foto) => {
      const ocurridoEn = ahoraServidorISO();
      const u = await tomarUbicacion();
      // La marcación va primero en la cola y su foto después (la cola es estricta y en orden).
      const eventoUuid = await encolarEvento('MARCACION', { datos: { intacta }, ...(texto ? { texto: texto.slice(0, 500) } : {}) }, 'Marcación', ocurridoEn, u);
      if (foto) await encolarFoto(foto, { momento: 'MARCACION', eventoUuid, comentario: texto || undefined }, u);
      // La próxima marcación se recalcula en el acto, sin esperar al servidor.
      alMarcarRef.current(new Date(ocurridoEn).getTime());
      await despues();
    },
    onParada: async ({ motivo, autorizada, texto }, foto) => {
      const ocurridoEn = ahoraServidorISO();
      const u = await tomarUbicacion();
      const eventoUuid = await encolarEvento('NOVEDAD', { novedadTipo: 'PARADA', datos: { motivo, autorizada }, ...(texto ? { texto: texto.slice(0, 500) } : {}) }, 'Parada', ocurridoEn, u);
      if (foto) await encolarFoto(foto, { momento: 'NOVEDAD', eventoUuid, comentario: texto || undefined }, u);
      await despues();
    },
    onObservacion: async (texto) => {
      // Sin ubicación: no hace falta y evita esperar al GPS para algo que es solo texto.
      await encolarEvento('OBSERVACION', { texto: texto.slice(0, 500) }, 'Observación', new Date().toISOString(), null);
      await despues();
    },
  }), [despues, encolarEvento, encolarFoto]);

  /** «Pasar a mi siguiente viaje»: solo cuando lo de este viaje ya subió (la cola es de UN viaje y el servidor aplica todo al de la sesión). */
  async function cambiarViaje(id: number) {
    const s = sesionRef.current;
    if (!s || cambiandoViaje) return;
    if (pendientes.length > 0) {
      setErrorCambio('Todavía hay registros de este viaje por subir. Espera a que se envíen con señal.');
      return;
    }
    setCambiandoViaje(true);
    setErrorCambio('');
    try {
      const r = await cambiarViajeCampo(id);
      const nueva: SesionGuardada = { ...s, custodiaId: r.custodiaId, nombre: r.nombre, rol: r.rol };
      guardarSesion(nueva);
      guardarSnapshot(null);
      sesionRef.current = nueva;
      setSesion(nueva);
      viajeRef.current = null;
      setViaje(null);
      setPantalla('cargando');
      await cargarEstado();
    } catch (err) {
      console.error(err);
      const c = clasificarError(err, 'No se pudo pasar al otro viaje. Inténtalo de nuevo.');
      setErrorCambio(c.clase === 'sin_red' ? 'Sin señal. Se necesita señal para cambiar de viaje.' : c.clase === 'no_autorizado' ? 'Ese viaje ya no está disponible para ti.' : c.mensaje);
    } finally {
      setCambiandoViaje(false);
    }
  }

  async function salir() {
    try { await cerrarSesionCampo(); } catch { /* sin señal: la sesión se cierra en el celular igual */ }
    guardarSesion(null);
    sesionRef.current = null;
    setSesion(null);
    setAviso('');
    setPantalla('entrar');
  }

  // ---- Lo que se ve: servidor + cola ----

  const vista: VistaViaje | null = useMemo(() => {
    if (!viaje) return null;
    const eventos = pendientes.flatMap((p) => (p.tipo === 'evento' ? [p.payload] : []));
    const fotosCola = pendientes.flatMap((p) => (p.tipo === 'foto' ? [p.payload.datos] : []));
    const firmasCola = pendientes.flatMap((p) => (p.tipo === 'firma' ? [p.payload] : []));
    const cambios = pendientes.flatMap((p) => (p.tipo === 'guia' ? p.payload.cambios : []));
    const cargas = pendientes.flatMap((p) => (p.tipo === 'carga' ? p.payload.operaciones : []));

    let est: EstadoViaje = viaje.estado;
    const salidaCola = eventos.find((e) => e.tipo === 'SALIDA');
    const llegadaCola = eventos.find((e) => e.tipo === 'LLEGADA');
    if (est === 'LISTO_PARA_CUSTODIAR' && salidaCola) est = 'EN_CAMINO';
    if (est === 'EN_CAMINO' && llegadaCola) est = 'LLEGO';

    const guia = aplicarCambios(aplicarCarga(viaje.guia ?? {}, cargas), cambios);

    const puntos = (viaje.ruta?.puntos ?? []).map((p) => {
      const cola = eventos.find((e) => e.tipo === 'PUNTO' && e.puntoId === p.id);
      return { ...p, marcado: p.marcadoEn ?? cola?.ocurridoEn ?? null, pendiente: !p.marcadoEn && !!cola };
    });
    // Los que ya subieron (del servidor) más los de la cola local aún sin subir: antes solo se veían estos últimos y el punto
    // «desaparecía» de la pantalla del custodio apenas se enviaba (2026-12-22).
    const puntosLibres = [
      ...(viaje.puntosLibres ?? []).filter((p) => p.texto).map((p) => ({ clientUuid: p.clientUuid, texto: p.texto as string, ocurridoEn: p.ocurridoEn })),
      ...eventos
        .filter((e) => e.tipo === 'PUNTO' && e.puntoId === undefined && e.texto && !(viaje.puntosLibres ?? []).some((p) => p.clientUuid === e.clientUuid))
        .map((e) => ({ clientUuid: e.clientUuid, texto: e.texto as string, ocurridoEn: e.ocurridoEn })),
    ];

    const novedades = [
      ...viaje.novedades.map((n) => ({ ...n, pendiente: false })),
      ...eventos
        .filter((e) => e.tipo === 'NOVEDAD' && !viaje.novedades.some((n) => n.clientUuid === e.clientUuid))
        .map((e) => ({ clientUuid: e.clientUuid, novedadTipo: (e.novedadTipo ?? 'OTRO') as TipoNovedad, texto: e.texto ?? null, ocurridoEn: e.ocurridoEn, pendiente: true })),
    ].sort((a, b) => new Date(a.ocurridoEn).getTime() - new Date(b.ocurridoEn).getTime());

    const observaciones = [
      ...(viaje.observaciones ?? []).map((o) => ({ clientUuid: o.clientUuid, texto: o.texto ?? '', ocurridoEn: o.ocurridoEn, autorNombre: o.autorNombre, pendiente: false })),
      ...eventos
        .filter((e) => e.tipo === 'OBSERVACION' && !(viaje.observaciones ?? []).some((o) => o.clientUuid === e.clientUuid))
        .map((e) => ({ clientUuid: e.clientUuid, texto: e.texto ?? '', ocurridoEn: e.ocurridoEn, autorNombre: null as string | null, pendiente: true })),
    ].sort((a, b) => new Date(a.ocurridoEn).getTime() - new Date(b.ocurridoEn).getTime());

    const fotos = new Map<string, FotoVista>();
    for (const f of viaje.fotos) {
      fotos.set(f.clientUuid, { uuid: f.clientUuid, momento: f.momento, etiqueta: f.etiqueta, puntoId: f.puntoId, url: urlsRef.current.get(f.clientUuid) ?? null, tomadaEn: f.tomadaEn, pendiente: false });
    }
    for (const d of fotosCola) {
      if (fotos.has(d.clientUuid)) continue;
      fotos.set(d.clientUuid, { uuid: d.clientUuid, momento: d.momento as MomentoFoto, etiqueta: d.etiqueta, puntoId: d.puntoId, url: urlsRef.current.get(d.clientUuid) ?? null, tomadaEn: d.tomadaEn, pendiente: true });
    }
    for (const x of enProceso) {
      if (fotos.has(x.uuid)) continue;
      fotos.set(x.uuid, { uuid: x.uuid, momento: x.momento, etiqueta: x.etiqueta, puntoId: null, url: urlsRef.current.get(x.uuid) ?? null, tomadaEn: new Date().toISOString(), pendiente: true });
    }

    const firmas = new Map<string, VistaViaje['firmas'][number]>();
    for (const f of viaje.firmas) firmas.set(f.momento, { ...f, pendiente: false });
    for (const f of firmasCola) {
      // La firma del custodio a cargo se guarda en el servidor como «EQUIPO:SALIDA» o «EQUIPO:LLEGADA»; aquí se junta igual para que no salga repetida.
      const clave = f.momento === 'EQUIPO' ? `EQUIPO:${f.cuando ?? ''}` : f.momento;
      const persona = f.momento === 'EQUIPO' ? viaje.personal.find((p) => p.rol === viaje.aCargo) : undefined;
      firmas.set(clave, { momento: clave, nombre: persona?.nombre ?? f.nombre ?? '', cargo: persona?.etiqueta ?? f.cargo, firmadaEn: f.firmadaEn, pendiente: true });
    }

    // El destino anotado en el camino y el lugar de llegada que el custodio acaba de escribir se ven aunque todavía no
    // hayan subido. El destino del camino reemplaza al del viaje; el de la llegada solo llena lo que estaba vacío.
    let llegadaVista = viaje.llegada;
    for (const o of cargas) {
      if (o.op === 'DESTINO') llegadaVista = { ciudad: o.ciudad || llegadaVista.ciudad, direccion: o.direccion || llegadaVista.direccion };
    }
    if (llegadaCola && (llegadaCola.direccionLlegada || llegadaCola.ciudadLlegada)) {
      llegadaVista = {
        direccion: llegadaVista.direccion || llegadaCola.direccionLlegada || '',
        ciudad: llegadaVista.ciudad || llegadaCola.ciudadLlegada || '',
      };
    }
    // El lugar de salida recién elegido se ve (y ya no se vuelve a preguntar) aunque todavía no haya subido.
    const lugar = cargas.find((o) => o.op === 'SALIDA_LUGAR');
    const conLlegada: ViajeCampo = llegadaVista === viaje.llegada ? viaje : { ...viaje, llegada: llegadaVista };
    const viajeVisto: ViajeCampo = lugar?.op === 'SALIDA_LUGAR' && !conLlegada.salida.direccion
      ? { ...conLlegada, salida: { ...conLlegada.salida, direccion: lugar.direccion } }
      : conLlegada;

    return {
      viaje: viajeVisto,
      estado: est,
      guia,
      grupos: gruposDelCustodio(viaje.tipo, viaje.campos ?? [], guia),
      horaSalida: salidaCola?.ocurridoEn ?? viaje.fechaHoraSalida,
      horaLlegada: llegadaCola?.ocurridoEn ?? viaje.fechaHoraLlegada,
      puntos,
      puntosLibres,
      novedades,
      observaciones,
      fotos: Array.from(fotos.values()).sort((a, b) => new Date(a.tomadaEn).getTime() - new Date(b.tomadaEn).getTime()),
      firmas: Array.from(firmas.values()),
    };
  }, [viaje, pendientes, enProceso]);

  // Marcaciones, alarma, ubicación automática y parada (hooks: antes de cualquier `return`).
  const alSeguimiento = useCallback((seguimiento: SeguimientoCampo) => {
    const actual = viajeRef.current;
    if (!actual) return;
    const nuevo = { ...actual, seguimiento };
    viajeRef.current = nuevo;
    setViaje(nuevo);
    if (estadoRef.current) guardarSnapshot({ estado: estadoRef.current, viaje: nuevo, guardadoEn: Date.now() });
  }, []);
  const seg = useSeguimientoCampo({
    viaje, estado: vista?.estado ?? null, horaSalida: vista?.horaSalida ?? null, pendientes,
    sesionActiva: pantalla === 'viaje' && !!sesion, onSeguimiento: alSeguimiento,
  });
  vaciarUbicacionesRef.current = seg.vaciarUbicaciones;
  alMarcarRef.current = seg.alMarcar;

  const sinRed = !conectado || sinSenalServidor;
  const senal = {
    tipo: (sinRed ? 'sin' : pendientes.length > 0 ? 'pendiente' : 'ok') as 'ok' | 'pendiente' | 'sin',
    pendientes: pendientes.length,
    onReintentar: () => { void vaciar(true); void cargarViaje(); },
  };

  const misViajes: MisViajesDatos | null = viaje && estado?.viajes && estado.viajes.length > 0
    ? { viajes: estado.viajes, actualId: viaje.id, porSubir: pendientes.length, error: errorCambio, cambiando: cambiandoViaje, onCambiar: (id) => { void cambiarViaje(id); } }
    : null;

  if (pantalla === 'cargando') {
    return <div className="cp-page"><Centro titulo="Cargando..."><Loader2 size={32} className="cp-girar" /></Centro></div>;
  }
  if (pantalla === 'sin_conexion') {
    return (
      <div className="cp-page">
        <Centro titulo="Sin señal" texto="No se pudo conectar. Revisa tu señal e inténtalo otra vez.">
          <button type="button" className="cp-btn cp-btn--primario" onClick={() => { setPantalla('cargando'); void cargarEstado(); }}><RefreshCw size={20} /> Reintentar</button>
        </Centro>
      </div>
    );
  }
  if (pantalla === 'entrar') {
    return (
      <div className="cp-page">
        <PantallaEntrar
          aviso={aviso} porSubir={pendientes.length}
          onEntrar={(s) => { sesionRef.current = s; setSesion(s); setAviso(''); setPantalla('cargando'); void cargarEstado(); }}
        />
      </div>
    );
  }
  // M-087: muy antes de la salida el celular no recibe la ruta, el contenedor ni la hora; se explica y se actualiza solo.
  if (pantalla === 'viaje' && sesion && viaje?.detalleOculto) {
    return (
      <div className="cp-page">
        <Centro titulo={`Viaje ${viaje.numeroGuia}`} texto={viaje.cliente?.nombre ? `Cliente: ${viaje.cliente.nombre}` : undefined}>
          <p className="cp-texto">
            El detalle de este viaje (ruta, contenedor y hora de salida) se mostrará aquí
            {viaje.horasDetalle ? ` desde ${viaje.horasDetalle} hora${viaje.horasDetalle === 1 ? '' : 's'} antes de la salida` : ' cuando se acerque la salida'}.
            Esta pantalla se actualiza sola.
          </p>
          <button type="button" className="cp-btn cp-btn--primario" onClick={() => { void cargarViaje(); }}><RefreshCw size={20} /> Actualizar</button>
          {misViajes && misViajes.viajes.length > 1 && (
            <button type="button" className="cp-btn cp-btn--suave" onClick={() => setVerMisViajesOculto(true)}>Mis viajes de hoy ({misViajes.viajes.length})</button>
          )}
          <button type="button" className="cp-btn cp-btn--suave" onClick={() => { void salir(); }}>Salir</button>
        </Centro>
        {verMisViajesOculto && misViajes && (
          <HojaMisViajes datos={{ ...misViajes, onCambiar: (id) => { setVerMisViajesOculto(false); misViajes.onCambiar(id); } }} onClose={() => setVerMisViajesOculto(false)} />
        )}
      </div>
    );
  }
  if (pantalla === 'viaje' && vista && sesion) {
    return (
      <div className="cp-page">
        <PantallaViaje
          vista={vista}
          acciones={acciones}
          senal={senal}
          seguimiento={seg.vista}
          nombreUsuario={sesion.nombre}
          misViajes={misViajes}
          onSalir={() => { void salir(); }}
          onError={() => { /* el aviso ya se ve dentro de la pantalla */ }}
          alertas={rechazos.map((r) => (
            <div key={r.id} className="cp-msg cp-msg--error" role="alert">
              No se pudo enviar «{r.titulo}»: {r.mensaje}
              <div><button type="button" onClick={() => setRechazos((l) => l.filter((x) => x.id !== r.id))}>Entendido</button></div>
            </div>
          ))}
        />
      </div>
    );
  }
  return <div className="cp-page"><Centro titulo="Cargando..."><Loader2 size={32} className="cp-girar" /></Centro></div>;
}

