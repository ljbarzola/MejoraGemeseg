import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Phone, ShieldAlert } from 'lucide-react';
import {
  cerrarSesionGuardia, clasificarErrorGuardia, enviarRegistroGuardia, getEstadoGuardia, getPantallaGuardia,
  guardarPantalla, guardarSesionGuardia, guardarTokenCelularGuardia, leerPantallaGuardada, sesionGuardadaGuardia,
  tokenCelularGuardia, type SesionGuardadaGuardia,
} from '../../services/guardiaApp.service';
import {
  CATEGORIA_NOVEDAD_LABEL, TIPO_PANICO_LABEL,
  type EstadoCelularGuardia, type PantallaGuardia, type RegistroEnvio, type TurnoDelGuardia,
} from '../../types/guardia';
import {
  aplicarResultadoGuardia, encolarGuardia, listarPendientesGuardia, nuevoUuidGuardia, procesarColaGuardia, resumenVacioGuardia,
  type PendienteGuardia, type ResultadoEnvioGuardia,
} from '../../utils/colaGuardia';
import { camposUbicacion, tomarUbicacionGuardia } from '../../utils/ubicacionGuardia';
import { registrarSwGuardia } from '../../utils/registrarSwGuardia';
import { Panel } from '../../components/guardia/Hoja';
import { PantallaConsentimiento, PantallaEntrar, PantallaSinConexion, PantallaVincular } from './PantallasAcceso';
import PantallaTurno, { horaCorta, type EstadoBanda } from './PantallaTurno';
import type { AccionesGuardia } from './accionesGuardia';
import './guardia.css';

type Fase = 'cargando' | 'vincular' | 'entrar' | 'consentimiento' | 'turno' | 'sin_conexion';
type ResultadoPanico = null | 'enviando' | 'enviada' | 'sin_senal' | { rechazada: string };

const COLOR_TEMA = '#0f2236';
const REINTENTO_MS = 15_000;
const REINTENTO_PANICO_MS = 5_000;

/** Manda UN registro de la cola y clasifica la respuesta. */
async function enviarUno(p: PendienteGuardia): Promise<ResultadoEnvioGuardia> {
  try {
    const resultado = await enviarRegistroGuardia(p.payload, p.foto ?? null);
    return { ok: true, resultado: resultado ?? null };
  } catch (err) {
    const c = clasificarErrorGuardia(err, 'El servidor no aceptó este registro.');
    return { ok: false, clase: c.clase, mensaje: c.mensaje };
  }
}

const recortar = (t: string, n = 60) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** Inserta el manifiesto y el color de la barra del celular solo mientras la app del guardia está abierta. */
function useCabeceraPwa() {
  useEffect(() => {
    const tituloAntes = document.title;
    document.title = 'Guardia';
    const manifest = document.createElement('link');
    manifest.rel = 'manifest';
    manifest.href = '/manifest-guardia.webmanifest';
    const tema = document.createElement('meta');
    tema.name = 'theme-color';
    tema.content = COLOR_TEMA;
    document.head.appendChild(manifest);
    document.head.appendChild(tema);
    return () => {
      manifest.remove();
      tema.remove();
      document.title = tituloAntes;
    };
  }, []);
}

/**
 * App del guardia (`/guardia`, 2026-12-07). PWA del celular del guardia (personal o fijo del puesto): vincular el
 * celular una vez, entrar con cédula + PIN, aceptar el consentimiento, y registrar llegada, consignas, recepción y
 * entrega de turno, novedades, rondas, visitas, vehículos, salida y pánico.
 *
 * Todo registro va primero a la cola del celular (`utils/colaGuardia.ts`) y la pantalla se actualiza al instante con
 * lo pendiente; después se sube en orden con la sesión de quien lo hizo.
 */
export default function GuardiaPage() {
  useCabeceraPwa();
  useEffect(() => { registrarSwGuardia(); }, []);

  const [fase, setFase] = useState<Fase>('cargando');
  const [aviso, setAviso] = useState('');
  const [estado, setEstado] = useState<EstadoCelularGuardia | null>(null);
  const [sesion, setSesion] = useState<SesionGuardadaGuardia | null>(() => sesionGuardadaGuardia());
  const [pantalla, setPantalla] = useState<PantallaGuardia | null>(null);
  const [pendientes, setPendientes] = useState<PendienteGuardia[]>([]);
  const [pendientesTodos, setPendientesTodos] = useState(0);
  const [enviando, setEnviando] = useState(false);
  const [sinSenalServidor, setSinSenalServidor] = useState(false);
  const [enLinea, setEnLinea] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  const [rechazos, setRechazos] = useState<{ titulo: string; mensaje: string }[]>([]);
  const [toast, setToast] = useState<{ texto: string; tono: 'ok' | 'aviso' } | null>(null);
  const [relojCorrido, setRelojCorrido] = useState(false);
  const [panico, setPanico] = useState<ResultadoPanico>(null);
  const [confirmarSalir, setConfirmarSalir] = useState<number | null>(null);

  const sesionRef = useRef<SesionGuardadaGuardia | null>(sesion);
  const pantallaRef = useRef<PantallaGuardia | null>(null);
  const vaciandoRef = useRef(false);
  const ultimaRondaRef = useRef<{ uuid: string; hora: string } | null>(null);
  const toastTimer = useRef(0);

  const mostrarToast = useCallback((texto: string, tono: 'ok' | 'aviso' = 'ok') => {
    setToast({ texto, tono });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 6_000);
  }, []);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const ponerSesion = useCallback((s: SesionGuardadaGuardia | null) => {
    sesionRef.current = s;
    setSesion(s);
  }, []);
  const ponerPantalla = useCallback((p: PantallaGuardia | null) => {
    pantallaRef.current = p;
    setPantalla(p);
  }, []);

  const refrescarPendientes = useCallback(async () => {
    const todos = await listarPendientesGuardia();
    const cedula = sesionRef.current?.cedula;
    setPendientes(cedula ? todos.filter((p) => p.cedula === cedula) : []);
    setPendientesTodos(todos.length);
  }, []);

  // ── Celular desvinculado / sesión cerrada ──

  const celularRevocado = useCallback(() => {
    guardarTokenCelularGuardia(null);
    guardarSesionGuardia(null);
    ponerSesion(null);
    ponerPantalla(null);
    setEstado(null);
    setAviso('Este celular ya no está vinculado. Pide un código nuevo a la oficina.');
    setFase('vincular');
  }, [ponerPantalla, ponerSesion]);

  const sesionCerrada = useCallback((e: EstadoCelularGuardia | null, texto: string) => {
    guardarSesionGuardia(null);
    ponerSesion(null);
    ponerPantalla(null);
    if (e) setEstado(e);
    setAviso(texto);
    setFase('entrar');
    void refrescarPendientes();
  }, [ponerPantalla, ponerSesion, refrescarPendientes]);

  /** Un 401 puede ser del celular (revocado) o de la sesión del guardia: el estado del celular lo aclara. */
  const resolverNoAutorizado = useCallback(async () => {
    try {
      const e = await getEstadoGuardia();
      if (e.sesion) return;
      sesionCerrada(e, 'Tu sesión se cerró. Entra de nuevo; lo que quedó sin enviar se enviará.');
    } catch (err) {
      if (clasificarErrorGuardia(err).clase === 'no_autorizado') celularRevocado();
    }
  }, [celularRevocado, sesionCerrada]);

  // ── Pantalla del turno ──

  const cargarPantalla = useCallback(async (): Promise<boolean> => {
    const s = sesionRef.current;
    if (!s) return false;
    try {
      const p = await getPantallaGuardia();
      ponerPantalla(p);
      guardarPantalla(s.cedula, p);
      setSinSenalServidor(false);
      const desfase = Math.abs(Date.parse(p.ahora) - Date.now());
      setRelojCorrido(Number.isFinite(desfase) && desfase > 5 * 60_000);
      return true;
    } catch (err) {
      const c = clasificarErrorGuardia(err);
      if (c.clase === 'no_autorizado') await resolverNoAutorizado();
      else setSinSenalServidor(true);
      return false;
    }
  }, [ponerPantalla, resolverNoAutorizado]);

  const vaciar = useCallback(async (forzar = false) => {
    const s = sesionRef.current;
    if (!s || vaciandoRef.current) return;
    vaciandoRef.current = true;
    setEnviando(true);
    try {
      const r = await procesarColaGuardia(s.cedula, enviarUno, forzar);
      setSinSenalServidor(r.sinSenal);
      if (r.rechazados.length) setRechazos((prev) => [...prev, ...r.rechazados]);
      const ronda = ultimaRondaRef.current;
      const deRonda = ronda && r.enviados.find((x) => x.clientUuid === ronda.uuid)?.resultado?.ronda;
      if (ronda && deRonda) {
        mostrarToast(`Punto ${deRonda.puntoNombre} · ${ronda.hora}${deRonda.dentroDelRadio === false ? ' · lejos del punto' : ''}`, deRonda.dentroDelRadio === false ? 'aviso' : 'ok');
        ultimaRondaRef.current = null;
      }
      if (r.sesionVencida) await resolverNoAutorizado();
      else if (r.enviados.length || r.rechazados.length) {
        const quedan = (await listarPendientesGuardia()).filter((p) => p.cedula === s.cedula).length;
        if (quedan === 0) await cargarPantalla();
      }
    } finally {
      vaciandoRef.current = false;
      setEnviando(false);
      await refrescarPendientes();
    }
  }, [cargarPantalla, mostrarToast, refrescarPendientes, resolverNoAutorizado]);

  // ── Arranque ──

  const cargarEstado = useCallback(async () => {
    if (!tokenCelularGuardia()) { setFase('vincular'); return; }
    try {
      const e = await getEstadoGuardia();
      setEstado(e);
      setSinSenalServidor(false);
      const guardada = sesionGuardadaGuardia();
      if (!e.sesion || !guardada) {
        if (guardada) guardarSesionGuardia(null);
        ponerSesion(null);
        await refrescarPendientes();
        setFase('entrar');
        return;
      }
      const s: SesionGuardadaGuardia = { ...guardada, cedula: e.sesion.cedula, nombre: e.sesion.nombre };
      ponerSesion(s);
      await refrescarPendientes();
      if (!e.consentimiento.aceptado) { setFase('consentimiento'); return; }
      const previa = leerPantallaGuardada(s.cedula);
      if (previa) { ponerPantalla(previa); setFase('turno'); }
      const ok = await cargarPantalla();
      if (ok) setFase('turno');
      else if (!previa && sesionRef.current) setFase('sin_conexion');
    } catch (err) {
      const c = clasificarErrorGuardia(err);
      if (c.clase === 'no_autorizado') { celularRevocado(); return; }
      // Sin señal: se abre con lo último que vio este guardia.
      setSinSenalServidor(true);
      const s = sesionGuardadaGuardia();
      const previa = s ? leerPantallaGuardada(s.cedula) : null;
      if (s && previa) {
        ponerSesion(s);
        ponerPantalla(previa);
        await refrescarPendientes();
        setFase('turno');
      } else if (s) {
        ponerSesion(s);
        setFase('sin_conexion');
      } else {
        await refrescarPendientes();
        setFase('entrar');
      }
    }
  }, [cargarPantalla, celularRevocado, ponerPantalla, ponerSesion, refrescarPendientes]);

  useEffect(() => { void cargarEstado(); }, [cargarEstado]);

  useEffect(() => {
    const on = () => setEnLinea(true);
    const off = () => setEnLinea(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  // Con la sesión abierta: reintento cada 15 s, al volver la señal y al volver a la pestaña.
  useEffect(() => {
    if (fase !== 'turno') return;
    void vaciar(false);
    const t = window.setInterval(() => { void vaciar(false); }, REINTENTO_MS);
    const alConectar = () => { void vaciar(true); };
    const alVolver = () => { if (document.visibilityState === 'visible') { void vaciar(true); void cargarPantalla(); } };
    window.addEventListener('online', alConectar);
    document.addEventListener('visibilitychange', alVolver);
    return () => {
      window.clearInterval(t);
      window.removeEventListener('online', alConectar);
      document.removeEventListener('visibilitychange', alVolver);
    };
  }, [fase, vaciar, cargarPantalla]);

  // Un pánico sin enviar se reintenta cada pocos segundos, sin esperar la espera creciente de la cola.
  const hayPanicoPendiente = pendientes.some((p) => p.payload.tipo === 'PANICO');
  useEffect(() => {
    if (!hayPanicoPendiente || fase !== 'turno') return;
    const t = window.setInterval(() => { void vaciar(true); }, REINTENTO_PANICO_MS);
    return () => window.clearInterval(t);
  }, [hayPanicoPendiente, fase, vaciar]);

  // Cuando el pánico pendiente sale, el aviso pasa a «enviada».
  const panicoAntes = useRef(false);
  useEffect(() => {
    if (panicoAntes.current && !hayPanicoPendiente && panico === 'sin_senal') setPanico('enviada');
    panicoAntes.current = hayPanicoPendiente;
  }, [hayPanicoPendiente, panico]);

  // ── Registrar: primero a la cola, después se intenta enviar ──

  const registrar = useCallback(async (
    t: TurnoDelGuardia,
    tipo: RegistroEnvio['tipo'],
    titulo: string,
    extra: Partial<RegistroEnvio>,
    opciones: { foto?: Blob | null; horaCelular?: string; sinEnviar?: boolean } = {},
  ): Promise<string> => {
    const s = sesionRef.current;
    if (!s) throw new Error('sin sesión');
    const clientUuid = nuevoUuidGuardia();
    const payload: RegistroEnvio = {
      clientUuid, tipo, puestoId: t.puestoId, horaCelular: opciones.horaCelular ?? new Date().toISOString(), ...extra,
      ...(opciones.foto ? { origenFoto: 'CAMARA' as const } : {}),
    };
    await encolarGuardia(payload, s.cedula, titulo, { foto: opciones.foto ?? null });
    await refrescarPendientes();
    if (!opciones.sinEnviar) void vaciar(true);
    return clientUuid;
  }, [refrescarPendientes, vaciar]);

  const enviarPanico = useCallback(async (t: TurnoDelGuardia | null, tipoPanico: keyof typeof TIPO_PANICO_LABEL) => {
    const s = sesionRef.current;
    if (!s) return;
    setPanico('enviando');
    const horaCelular = new Date().toISOString();
    const puestoId = t?.puestoId ?? pantallaRef.current?.turnos[0]?.puestoId ?? 0;
    const u = await tomarUbicacionGuardia(5_000, 60_000);
    const payload: RegistroEnvio = {
      clientUuid: nuevoUuidGuardia(), tipo: 'PANICO', puestoId, horaCelular, ...camposUbicacion(u), datos: { tipoPanico },
    };
    const p = await encolarGuardia(payload, s.cedula, `Pánico · ${TIPO_PANICO_LABEL[tipoPanico]}`, { delante: true });
    await refrescarPendientes();
    // Se manda de inmediato, sin esperar a la cola.
    const resumen = resumenVacioGuardia();
    await aplicarResultadoGuardia(p, await enviarUno(p), resumen);
    await refrescarPendientes();
    if (resumen.enviados.length) {
      setPanico('enviada');
      void vaciar(true);
    } else if (resumen.rechazados.length) {
      setPanico({ rechazada: resumen.rechazados[0].mensaje });
    } else {
      setPanico('sin_senal');
      if (resumen.sesionVencida) void resolverNoAutorizado();
    }
  }, [refrescarPendientes, resolverNoAutorizado, vaciar]);

  const salirAhora = useCallback(async () => {
    setConfirmarSalir(null);
    const s = sesionRef.current;
    try { await cerrarSesionGuardia(); } catch { /* sin red: se borra la sesión local igual */ }
    if (s) guardarPantalla(s.cedula, null);
    guardarSesionGuardia(null);
    ponerSesion(null);
    ponerPantalla(null);
    setRechazos([]);
    setPanico(null);
    setAviso('');
    setFase('entrar');
    await refrescarPendientes();
  }, [ponerPantalla, ponerSesion, refrescarPendientes]);

  const pedirSalir = useCallback(() => {
    const n = pendientes.length;
    if (n > 0) setConfirmarSalir(n);
    else void salirAhora();
  }, [pendientes.length, salirAhora]);

  const acciones: AccionesGuardia = useMemo(() => ({
    marcarLlegada: async (t) => {
      const horaCelular = new Date().toISOString();
      const u = await tomarUbicacionGuardia(10_000);
      await registrar(t, 'LLEGADA', 'Llegada', { ...camposUbicacion(u), datos: { fechaTurno: t.fecha } }, { horaCelular });
      if (u.motivoSinUbicacion) mostrarToast('Llegada guardada sin ubicación.', 'aviso');
    },
    leerConsigna: async (t, consignaId, titulo) => {
      await registrar(t, 'CONSIGNA_LEIDA', `Leyó consigna · ${recortar(titulo, 40)}`, { datos: { consignaId } });
    },
    recibirTurno: async (t, entregaId, conObservacion, texto, checklist) => {
      await registrar(t, 'RECEPCION_TURNO', conObservacion ? 'Recibió el turno con observación' : 'Recibió el turno', {
        texto: texto || null, datos: { entregaId, conObservacion, ...(checklist?.length ? { checklist } : {}) },
      });
    },
    novedad: async (t, d) => {
      const etiqueta = CATEGORIA_NOVEDAD_LABEL[d.categoria];
      await registrar(t, 'NOVEDAD', d.texto ? `${etiqueta}: ${recortar(d.texto)}` : etiqueta, { categoria: d.categoria, texto: d.texto || null }, { foto: d.foto });
      mostrarToast('Novedad guardada');
    },
    ronda: async (t, d) => {
      const horaCelular = new Date().toISOString();
      const u = await tomarUbicacionGuardia(10_000);
      const uuid = await registrar(t, 'RONDA', `Ronda · punto ${d.codigoPunto}`, {
        ...camposUbicacion(u), texto: d.texto || null, datos: { codigoPunto: d.codigoPunto },
      }, { foto: d.foto, horaCelular, sinEnviar: true });
      const hora = horaCorta(horaCelular);
      ultimaRondaRef.current = { uuid, hora };
      mostrarToast(`Punto ${d.codigoPunto} · ${hora}`);
      void vaciar(true);
    },
    visitaEntrada: async (t, d) => {
      const datos: Record<string, unknown> = { nombre: d.nombre };
      if (d.documento) datos.documento = d.documento;
      if (d.destino) datos.destino = d.destino;
      if (d.autorizadoPor) datos.autorizadoPor = d.autorizadoPor;
      await registrar(t, 'VISITA_ENTRADA', `Entró visita · ${d.nombre}`, { datos });
    },
    vehiculoEntrada: async (t, d) => {
      const datos: Record<string, unknown> = { placa: d.placa };
      if (d.conductor) datos.conductor = d.conductor;
      if (d.motivo) datos.motivo = d.motivo;
      await registrar(t, 'VEHICULO_ENTRADA', `Entró vehículo · ${d.placa}`, { datos });
    },
    salidaVisita: async (t, tipo, entradaUuid, registroId, nombre) => {
      await registrar(t, tipo, `${tipo === 'VISITA_SALIDA' ? 'Salió visita' : 'Salió vehículo'} · ${nombre}`, {
        datos: { entradaUuid, ...(registroId ? { entradaId: registroId } : {}) },
      });
    },
    entregar: async (t, d) => {
      const u = await tomarUbicacionGuardia(10_000);
      await registrar(t, 'ENTREGA_TURNO', 'Entregó el turno', {
        texto: d.texto || null, ...(d.checklist?.length ? { datos: { checklist: d.checklist } } : {}),
      }, { sinEnviar: true });
      await registrar(t, 'SALIDA', 'Salida', { ...camposUbicacion(u), datos: { fechaTurno: t.fecha } });
    },
    panico: (t, tipo) => { void enviarPanico(t, tipo); },
    salir: pedirSalir,
    reintentar: () => { setRechazos([]); void vaciar(true); },
    recargar: () => { void cargarPantalla(); },
  }), [registrar, mostrarToast, vaciar, enviarPanico, pedirSalir, cargarPantalla]);

  // ── Banda de envío ──
  const banda: EstadoBanda = rechazos.length
    ? { tipo: 'rechazado', titulo: rechazos[0].titulo, mensaje: rechazos[0].mensaje }
    : pendientes.length && enviando && enLinea
      ? { tipo: 'enviando', pendientes: pendientes.length }
      : pendientes.length
        ? { tipo: 'pendientes', pendientes: pendientes.length, sinSenal: !enLinea || sinSenalServidor }
        : { tipo: 'ok' };

  // ── Pantallas ──

  let contenido: React.ReactNode;
  if (fase === 'cargando') {
    contenido = <main className="gd-acceso"><div className="gd-cargando"><Loader2 size={32} className="gd-gira" aria-label="Cargando" /></div></main>;
  } else if (fase === 'vincular') {
    contenido = <PantallaVincular aviso={aviso} onVinculado={() => { setAviso(''); setFase('cargando'); void cargarEstado(); }} />;
  } else if (fase === 'entrar') {
    contenido = (
      <PantallaEntrar
        estado={estado}
        aviso={aviso}
        pendientesSinEnviar={pendientesTodos}
        onEntrar={(s) => { ponerSesion(s); setAviso(''); setFase('cargando'); void cargarEstado(); }}
      />
    );
  } else if (fase === 'consentimiento' && estado) {
    contenido = (
      <PantallaConsentimiento
        consentimiento={estado.consentimiento}
        onAceptado={() => { setFase('cargando'); void cargarEstado(); }}
        onSalir={() => { void salirAhora(); }}
      />
    );
  } else if (fase === 'turno' && pantalla && sesion) {
    contenido = (
      <PantallaTurno
        pantalla={pantalla}
        pendientes={pendientes}
        banda={banda}
        relojCorrido={relojCorrido}
        aviso={toast}
        acciones={acciones}
        onCerrarRechazo={() => setRechazos((r) => r.slice(1))}
      />
    );
  } else {
    contenido = <PantallaSinConexion onReintentar={() => { setFase('cargando'); void cargarEstado(); }} />;
  }

  return (
    <div className="gd-raiz">
      {contenido}

      {panico && (
        <Panel
          titulo={panico === 'enviando' ? 'Enviando alerta…' : panico === 'enviada' ? 'Alerta enviada a la central' : panico === 'sin_senal' ? 'Sin señal' : 'La alerta no se aceptó'}
          tono="alerta"
          onCerrar={panico === 'enviando' ? undefined : () => setPanico(null)}
          acciones={(
            <>
              <a className="gd-btn gd-btn--peligro" href="tel:911"><Phone size={20} /> Llamar al 911</a>
              {panico !== 'enviando' && <button type="button" className="gd-btn gd-btn--suave" onClick={() => setPanico(null)}>Cerrar</button>}
            </>
          )}
        >
          <div className="gd-panico-res" data-testid="panico-resultado">
            {panico === 'enviando' ? <Loader2 size={32} className="gd-gira" aria-hidden="true" /> : <ShieldAlert size={32} aria-hidden="true" />}
            <p>
              {panico === 'enviando' && 'Tomando la ubicación y avisando a la central.'}
              {panico === 'enviada' && 'La central ya recibió tu alerta.'}
              {panico === 'sin_senal' && 'Se enviará apenas haya señal. Usa también la radio o llama al 911.'}
              {typeof panico === 'object' && `${panico.rechazada} Usa la radio o llama al 911.`}
            </p>
          </div>
        </Panel>
      )}

      {confirmarSalir !== null && (
        <Panel
          titulo={`Quedan ${confirmarSalir} sin enviar`}
          onCerrar={() => setConfirmarSalir(null)}
          acciones={(
            <>
              <button type="button" className="gd-btn gd-btn--primario" data-testid="salir-esperar" onClick={() => { setConfirmarSalir(null); void vaciar(true); }}>Esperar</button>
              <button type="button" className="gd-btn gd-btn--suave" data-testid="salir-igual" onClick={() => { void salirAhora(); }}>Salir igual</button>
            </>
          )}
        >
          <p className="gd-panel-texto">Se enviarán cuando vuelvas a entrar en este celular.</p>
        </Panel>
      )}
    </div>
  );
}
