// Reglas puras de las marcaciones, alarmas y el mapa del recorrido (2026-12-03, Fase C). Sin base de datos, para poder
// probarlas. El celular (frontend/src/utils/seguimientoCampo.ts) repite el cálculo de la próxima marcación: si cambia
// aquí, cambia allá.

import { MOTIVOS_PARADA_DEFECTO } from './custodias-seguimiento.schema';

export const TIPOS_ALERTA = [
  'MARCACION_ATRASADA',
  'CARGA_ALTERADA',
  'PARADA_NO_AUTORIZADA',
  'PARADA_SIN_JUSTIFICAR',
  // Fase 2 (2026-12-15): pasó la hora programada y el viaje no se inició ni hay foto (ver custodias-inicio.service.ts).
  'CUSTODIA_SIN_INICIAR',
] as const;
export type TipoAlerta = (typeof TIPOS_ALERTA)[number];
export type SeveridadAlerta = 'ALARMA' | 'AVISO';

export const SEVERIDAD_ALERTA: Record<TipoAlerta, SeveridadAlerta> = {
  MARCACION_ATRASADA: 'ALARMA',
  CARGA_ALTERADA: 'ALARMA',
  PARADA_NO_AUTORIZADA: 'ALARMA',
  PARADA_SIN_JUSTIFICAR: 'AVISO',
  CUSTODIA_SIN_INICIAR: 'ALARMA',
};

export const PERMISOS_UBICACION = [
  'granted',
  'denied',
  'prompt',
  'unknown',
] as const;
export type PermisoUbicacion = (typeof PERMISOS_UBICACION)[number];

export const MAX_UBICACIONES_POR_ENVIO = 100;
/** Los puntos automáticos se guardan este tiempo; después se borran en lote desde el cron. */
export const RETENCION_UBICACION_AUTO_DIAS = 400;
/** Las ubicaciones que llegan tarde se aceptan hasta este margen después de la llegada (como las fotos). */
export const MARGEN_UBICACION_TRAS_LLEGADA_MS = 10 * 60_000;
export const MAX_MOTIVO_PARADA = 80;

const MIN_MS = 60_000;

// ───────────────────────────── Próxima marcación y claves ─────────────────────────────

/** Cuándo toca la siguiente marcación: la última (o la salida, si aún no hubo) más el intervalo. */
export function calcularProxima(base: Date, intervaloMin: number): Date {
  return new Date(base.getTime() + intervaloMin * MIN_MS);
}

/** Segundos (con signo) desde `ahora` hasta `proxima`; negativo = ya pasó la hora. */
export function segundosHasta(
  proxima: Date | null,
  ahora: Date,
): number | null {
  return proxima
    ? Math.round((proxima.getTime() - ahora.getTime()) / 1000)
    : null;
}

/** Pasada la hora más la tolerancia, la marcación se considera atrasada. */
export function estaAtrasada(
  proxima: Date,
  toleranciaMin: number,
  ahora: Date,
): boolean {
  return ahora.getTime() > proxima.getTime() + toleranciaMin * MIN_MS;
}

/**
 * Clave de la alerta «marcación atrasada»: la hora esperada (en segundos) y cuántos intervalos completos han pasado
 * desde ella. Así hay una alerta por cada intervalo vencido y nunca se repite la misma. Debe dar lo mismo que el SQL
 * de `detectar` (CustodiasSeguimientoService.detectar).
 */
export function claveAtrasada(
  venceEn: Date,
  ahora: Date,
  intervaloMin: number,
): string {
  const n = Math.max(
    0,
    Math.floor((ahora.getTime() - venceEn.getTime()) / (intervaloMin * MIN_MS)),
  );
  return `${Math.floor(venceEn.getTime() / 1000)}:${n}`;
}

/** Clave de la alerta «parada sin justificar»: el instante (segundos) en que empezó la parada. */
export const claveParada = (paradaDesde: Date): string =>
  `p${Math.floor(paradaDesde.getTime() / 1000)}`;

/**
 * Una marcación hecha a tiempo cierra sola la alerta de esa hora: debe ser anterior a la hora esperada más la
 * tolerancia y de la ventana de ese intervalo (no una marcación de hace horas).
 */
export function cierraAlertaAtrasada(
  ocurridoEn: Date,
  venceEn: Date,
  toleranciaMin: number,
  intervaloMin: number,
): boolean {
  const t = ocurridoEn.getTime();
  return (
    t <= venceEn.getTime() + toleranciaMin * MIN_MS &&
    t > venceEn.getTime() - intervaloMin * MIN_MS
  );
}

// ───────────────────────────── Hora de Ecuador y textos ─────────────────────────────

const dos = (n: number) => String(n).padStart(2, '0');

/** «HH:mm» en hora de Ecuador (UTC-5). */
export function horaEcuador(fecha: Date): string {
  const d = new Date(fecha.getTime() - 5 * 3600_000);
  return `${dos(d.getUTCHours())}:${dos(d.getUTCMinutes())}`;
}

/** Texto corto de una alerta, para la pantalla y para la notificación en la app. */
export function textoAlerta(
  tipo: string,
  guia: string,
  venceEn: Date | null,
): string {
  switch (tipo) {
    case 'MARCACION_ATRASADA':
      return venceEn
        ? `${guia} no marcó a las ${horaEcuador(venceEn)}`
        : `${guia} no marcó a tiempo`;
    case 'CARGA_ALTERADA':
      return `Carga alterada en ${guia}`;
    case 'PARADA_NO_AUTORIZADA':
      return `Parada no autorizada en ${guia}`;
    case 'PARADA_SIN_JUSTIFICAR':
      return `${guia} lleva un rato detenido sin justificar`;
    case 'CUSTODIA_SIN_INICIAR':
      return venceEn
        ? `${guia} no se inició (estaba programada a las ${horaEcuador(venceEn)})`
        : `${guia} no se ha iniciado`;
    default:
      return `Alerta en ${guia}`;
  }
}

export const TITULO_ALERTA: Record<TipoAlerta, string> = {
  MARCACION_ATRASADA: 'Marcación atrasada',
  CARGA_ALTERADA: 'Carga alterada',
  PARADA_NO_AUTORIZADA: 'Parada no autorizada',
  PARADA_SIN_JUSTIFICAR: 'Parada sin justificar',
  CUSTODIA_SIN_INICIAR: 'Custodia sin iniciar',
};

// ───────────────────────────── Configuración ─────────────────────────────

export interface ConfigSeguimiento {
  intervaloMarcacionMin: number;
  ubicacionAutoMin: number;
  toleranciaMarcacionMin: number;
  paradaMinutos: number;
  paradaRadioM: number;
  puntoRutaRadioM: number;
  paradaMotivos: string[];
}

export const CONFIG_SEGUIMIENTO_DEFECTO: ConfigSeguimiento = {
  intervaloMarcacionMin: 30,
  ubicacionAutoMin: 5,
  toleranciaMarcacionMin: 5,
  paradaMinutos: 10,
  paradaRadioM: 150,
  puntoRutaRadioM: 300,
  paradaMotivos: MOTIVOS_PARADA_DEFECTO,
};

/** Intervalos mínimos: en producción 5 min para marcar y 2 para la ubicación; fuera de ella se puede probar con 1. */
const minimoMarcacion = (produccion: boolean) => (produccion ? 5 : 1);
const minimoUbicacion = (produccion: boolean) => (produccion ? 2 : 1);

/**
 * El intervalo de marcación de UN viaje: entero de 1 a 240 minutos (en producción desde 5), o null para «el de la
 * empresa». Devuelve el mensaje de error para la oficina o null si está bien.
 */
export function errorIntervaloMarcacion(
  valor: unknown,
  produccion: boolean,
): string | null {
  if (valor === null || valor === undefined) return null;
  const min = minimoMarcacion(produccion);
  if (
    typeof valor !== 'number' ||
    !Number.isInteger(valor) ||
    valor < min ||
    valor > 240
  ) {
    return `«Marcar cada» debe ser un número entero de minutos entre ${min} y 240.`;
  }
  return null;
}

function entero(
  valor: unknown,
  nombre: string,
  min: number,
  max: number,
): number {
  if (
    typeof valor !== 'number' ||
    !Number.isInteger(valor) ||
    valor < min ||
    valor > max
  ) {
    throw new Error(
      `${nombre} debe ser un número entero entre ${min} y ${max}.`,
    );
  }
  return valor;
}

/** Limpia la lista de motivos de parada: sin vacíos ni repetidos, hasta 20 de 40 caracteres. Lanza Error con un mensaje en español. */
export function normalizarMotivosParada(valor: unknown): string[] {
  if (!Array.isArray(valor))
    throw new Error('Los motivos de parada no son válidos.');
  const vistos = new Set<string>();
  const lista: string[] = [];
  for (const m of valor) {
    const t = typeof m === 'string' ? m.trim().slice(0, 40) : '';
    if (!t || vistos.has(t.toLowerCase())) continue;
    vistos.add(t.toLowerCase());
    lista.push(t);
  }
  if (lista.length > 20)
    throw new Error('Puedes tener hasta 20 motivos de parada.');
  if (lista.length === 0)
    throw new Error('Escribe al menos un motivo de parada.');
  return lista;
}

/** Lo guardado en la columna JSONB (nulo = los de por defecto). */
export function resolverMotivosParada(guardado: unknown): string[] {
  if (Array.isArray(guardado)) {
    const lista = guardado.filter(
      (x): x is string => typeof x === 'string' && x.trim() !== '',
    );
    if (lista.length > 0) return lista;
  }
  return [...MOTIVOS_PARADA_DEFECTO];
}

/**
 * Aplica lo que llegó en un PUT de la configuración sobre lo que ya había, con los rangos permitidos.
 * Lanza Error con un mensaje en español (el servicio lo convierte en 400).
 */
export function aplicarConfigSeguimiento(
  actual: ConfigSeguimiento,
  entrada: Partial<Record<keyof ConfigSeguimiento, unknown>>,
  produccion: boolean,
): ConfigSeguimiento {
  const r = { ...actual };
  if (entrada.intervaloMarcacionMin !== undefined) {
    const v = entrada.intervaloMarcacionMin;
    const err =
      v === null
        ? 'Elige cada cuántos minutos se marca.'
        : errorIntervaloMarcacion(v, produccion);
    if (err) throw new Error(err);
    r.intervaloMarcacionMin = v as number;
  }
  if (entrada.ubicacionAutoMin !== undefined) {
    r.ubicacionAutoMin = entero(
      entrada.ubicacionAutoMin,
      'La ubicación automática',
      minimoUbicacion(produccion),
      120,
    );
  }
  if (entrada.toleranciaMarcacionMin !== undefined) {
    r.toleranciaMarcacionMin = entero(
      entrada.toleranciaMarcacionMin,
      'La tolerancia',
      0,
      60,
    );
  }
  if (entrada.paradaMinutos !== undefined) {
    r.paradaMinutos = entero(
      entrada.paradaMinutos,
      'Los minutos de parada',
      2,
      240,
    );
  }
  if (entrada.paradaRadioM !== undefined) {
    r.paradaRadioM = entero(
      entrada.paradaRadioM,
      'El radio de parada',
      20,
      2000,
    );
  }
  if (entrada.puntoRutaRadioM !== undefined) {
    r.puntoRutaRadioM = entero(
      entrada.puntoRutaRadioM,
      'El radio de los puntos de la ruta',
      50,
      5000,
    );
  }
  if (entrada.paradaMotivos !== undefined)
    r.paradaMotivos = normalizarMotivosParada(entrada.paradaMotivos);
  return r;
}

// ───────────────────────────── Distancias y quietud ─────────────────────────────

export interface LatLng {
  lat: number;
  lng: number;
}

/** Distancia en metros entre dos coordenadas (fórmula de haversine). */
export function distanciaM(a: LatLng, b: LatLng): number {
  const R = 6371000;
  const rad = (g: number) => (g * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface EstadoParada {
  paradaDesde: Date | null;
  paradaLat: number | null;
  paradaLng: number | null;
}

export interface ResultadoQuietud {
  estado: EstadoParada;
  /** Minutos que lleva quieto (0 si se movió o es el primer punto). */
  quietoMin: number;
  /** true cuando ya lleva más de `paradaMinutos` dentro del radio. */
  enParada: boolean;
}

/**
 * Regla de quietud: se compara cada punto con el punto donde empezó la parada. Si sigue dentro de `radioM` metros se
 * sigue contando; si se salió, la parada empieza de nuevo en este punto. Los puntos se procesan en orden de hora.
 */
export function evaluarQuietud(
  previo: EstadoParada,
  punto: LatLng & { tomadaEn: Date },
  paradaMinutos: number,
  radioM: number,
): ResultadoQuietud {
  const nuevoAncla = (): EstadoParada => ({
    paradaDesde: punto.tomadaEn,
    paradaLat: punto.lat,
    paradaLng: punto.lng,
  });
  if (
    !previo.paradaDesde ||
    previo.paradaLat === null ||
    previo.paradaLng === null
  ) {
    return { estado: nuevoAncla(), quietoMin: 0, enParada: false };
  }
  if (punto.tomadaEn.getTime() < previo.paradaDesde.getTime()) {
    // Un punto más viejo que el ancla (llegó desordenado): no cambia nada.
    return { estado: previo, quietoMin: 0, enParada: false };
  }
  const d = distanciaM({ lat: previo.paradaLat, lng: previo.paradaLng }, punto);
  if (d > radioM)
    return { estado: nuevoAncla(), quietoMin: 0, enParada: false };
  const quietoMin =
    (punto.tomadaEn.getTime() - previo.paradaDesde.getTime()) / MIN_MS;
  return { estado: previo, quietoMin, enParada: quietoMin >= paradaMinutos };
}

/** ¿Está el punto a menos de `radioM` metros de alguno de los puntos de la ruta que tienen coordenadas? */
export function cercaDePuntoRuta(
  punto: LatLng,
  puntosRuta: LatLng[],
  radioM: number,
): boolean {
  return puntosRuta.some((p) => distanciaM(p, punto) <= radioM);
}

// ───────────────────────────── Purga de ubicaciones ─────────────────────────────

/** La purga corre solo entre las 03:00 y las 03:01 de Ecuador (el Scheduler llama cada minuto). */
export function enVentanaPurga(ahora: Date): boolean {
  const d = new Date(ahora.getTime() - 5 * 3600_000);
  return d.getUTCHours() === 3 && d.getUTCMinutes() <= 1;
}

// ───────────────────────────── Mapa del recorrido ─────────────────────────────

export type ClasePuntoMapa =
  | 'INICIO'
  | 'AUTO'
  | 'MARCACION'
  | 'MARCACION_TARDIA'
  | 'ALERTA'
  | 'PARADA'
  | 'PARADA_NO_AUTORIZADA'
  | 'PUNTO'
  | 'NOVEDAD'
  | 'FIN';

export interface EventoMapa {
  clientUuid: string;
  tipo: string;
  novedadTipo: string | null;
  puntoNombre: string | null;
  texto: string | null;
  ocurridoEn: Date;
  lat: number | null;
  lng: number | null;
  precisionM: number | null;
  datos: unknown;
}

export interface UbicacionMapa {
  lat: number;
  lng: number;
  precisionM: number | null;
  tomadaEn: Date;
}

export interface AlertaMapa {
  id: number;
  tipo: string;
  eventoUuid: string | null;
  creadaEn: Date;
  venceEn: Date | null;
  lat: number | null;
  lng: number | null;
}

export interface PuntoMapa {
  clase: ClasePuntoMapa;
  lat: number;
  lng: number;
  precisionM: number | null;
  en: string;
  etiqueta: string;
  detalle: string | null;
  intacta: boolean | null;
  tipoAlerta: TipoAlerta | null;
  alertaId: number | null;
}

const objeto = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};

/**
 * Marcaciones tardías: se recorre en orden; cada una debía hacerse antes de la anterior + intervalo + tolerancia.
 * `alertasVenceEn` (horas de las alertas «marcación atrasada» ya registradas) también marcan como tardía la que se
 * hizo después de esa hora más la tolerancia y dentro de ese intervalo (cubre un intervalo cambiado a mitad del viaje).
 * El mapa y la bitácora del PDF usan esta misma función para que coincidan.
 */
export function marcacionesTardias(
  salidaEn: Date | null,
  marcaciones: { clientUuid: string; ocurridoEn: Date }[],
  intervaloMin: number,
  toleranciaMin: number,
  alertasVenceEn: Date[] = [],
): Set<string> {
  const tardias = new Set<string>();
  let base = salidaEn;
  const orden = [...marcaciones].sort(
    (a, b) => a.ocurridoEn.getTime() - b.ocurridoEn.getTime(),
  );
  for (const m of orden) {
    if (
      base &&
      estaAtrasada(
        calcularProxima(base, intervaloMin),
        toleranciaMin,
        m.ocurridoEn,
      )
    )
      tardias.add(m.clientUuid);
    else if (
      alertasVenceEn.some((v) => {
        const t = m.ocurridoEn.getTime();
        return (
          t > v.getTime() + toleranciaMin * MIN_MS &&
          t <= v.getTime() + intervaloMin * MIN_MS
        );
      })
    )
      tardias.add(m.clientUuid);
    base = m.ocurridoEn;
  }
  return tardias;
}

/**
 * Arma los puntos del mapa ya clasificados y la línea del recorrido. `eventos` ya viene sin observaciones. Los puntos
 * automáticos vienen de CustodiaUbicacion (origen AUTO). Las alertas de carga alterada y parada no autorizada no
 * agregan un punto propio: pintan el de su evento; las de marcación atrasada y parada sin justificar sí.
 */
export function construirMapa(entrada: {
  eventos: EventoMapa[];
  ubicacionesAuto: UbicacionMapa[];
  alertas: AlertaMapa[];
  intervaloMin: number;
  toleranciaMin: number;
  guia: string;
  /** Hora de salida del viaje (la misma que usa la bitácora del PDF); si falta se usa la del evento SALIDA. */
  salidaEn?: Date | null;
}): { puntos: PuntoMapa[]; polilinea: [number, number][] } {
  const { eventos, ubicacionesAuto, alertas, intervaloMin, toleranciaMin } =
    entrada;
  const salida = eventos.find((e) => e.tipo === 'SALIDA');
  const tardias = marcacionesTardias(
    entrada.salidaEn ?? salida?.ocurridoEn ?? null,
    eventos.filter((e) => e.tipo === 'MARCACION'),
    intervaloMin,
    toleranciaMin,
    alertas
      .filter((a) => a.tipo === 'MARCACION_ATRASADA' && a.venceEn)
      .map((a) => a.venceEn as Date),
  );
  const alertaDeEvento = new Map<string, AlertaMapa>();
  for (const a of alertas)
    if (a.eventoUuid) alertaDeEvento.set(a.eventoUuid, a);

  const marcados: { t: number; punto: PuntoMapa; enLinea: boolean }[] = [];
  const agregar = (t: Date, punto: PuntoMapa, enLinea = true) =>
    marcados.push({ t: t.getTime(), punto, enLinea });

  for (const u of ubicacionesAuto) {
    agregar(u.tomadaEn, {
      clase: 'AUTO',
      lat: u.lat,
      lng: u.lng,
      precisionM: u.precisionM,
      en: u.tomadaEn.toISOString(),
      etiqueta: 'Ubicación automática',
      detalle: null,
      intacta: null,
      tipoAlerta: null,
      alertaId: null,
    });
  }

  for (const e of eventos) {
    if (e.lat === null || e.lng === null) continue;
    const base = {
      lat: e.lat,
      lng: e.lng,
      precisionM: e.precisionM,
      en: e.ocurridoEn.toISOString(),
      detalle: e.texto,
      intacta: null as boolean | null,
      tipoAlerta: null as TipoAlerta | null,
      alertaId: null as number | null,
    };
    const alerta = alertaDeEvento.get(e.clientUuid);
    if (e.tipo === 'SALIDA') {
      agregar(e.ocurridoEn, { ...base, clase: 'INICIO', etiqueta: 'Salida' });
    } else if (e.tipo === 'LLEGADA') {
      agregar(e.ocurridoEn, { ...base, clase: 'FIN', etiqueta: 'Llegada' });
    } else if (e.tipo === 'PUNTO') {
      agregar(e.ocurridoEn, {
        ...base,
        clase: 'PUNTO',
        etiqueta: e.puntoNombre ?? 'Punto de control',
      });
    } else if (e.tipo === 'MARCACION') {
      const intacta = objeto(e.datos).intacta !== false;
      const clase: ClasePuntoMapa = !intacta
        ? 'ALERTA'
        : tardias.has(e.clientUuid)
          ? 'MARCACION_TARDIA'
          : 'MARCACION';
      agregar(e.ocurridoEn, {
        ...base,
        clase,
        etiqueta: !intacta
          ? 'Marcación: carga alterada'
          : tardias.has(e.clientUuid)
            ? 'Marcación tardía'
            : 'Marcación',
        intacta,
        tipoAlerta: alerta ? (alerta.tipo as TipoAlerta) : null,
        alertaId: alerta?.id ?? null,
      });
    } else if (e.tipo === 'NOVEDAD' && e.novedadTipo === 'PARADA') {
      const d = objeto(e.datos);
      const autorizada = d.autorizada !== false;
      const motivo = typeof d.motivo === 'string' ? d.motivo : '';
      agregar(e.ocurridoEn, {
        ...base,
        clase: autorizada ? 'PARADA' : 'PARADA_NO_AUTORIZADA',
        etiqueta: autorizada ? 'Parada' : 'Parada no autorizada',
        detalle: [motivo, e.texto].filter(Boolean).join(' — ') || null,
        tipoAlerta: alerta ? (alerta.tipo as TipoAlerta) : null,
        alertaId: alerta?.id ?? null,
      });
    } else if (e.tipo === 'NOVEDAD') {
      agregar(e.ocurridoEn, { ...base, clase: 'NOVEDAD', etiqueta: 'Novedad' });
    }
  }

  // Alertas que tienen su propio punto (la posición conocida cuando se detectaron): marcación atrasada y parada sin justificar.
  for (const a of alertas) {
    if (a.eventoUuid || a.lat === null || a.lng === null) continue;
    agregar(
      a.creadaEn,
      {
        clase: 'ALERTA',
        lat: a.lat,
        lng: a.lng,
        precisionM: null,
        en: a.creadaEn.toISOString(),
        etiqueta: textoAlerta(a.tipo, entrada.guia, a.venceEn),
        detalle: null,
        intacta: null,
        tipoAlerta: a.tipo as TipoAlerta,
        alertaId: a.id,
      },
      false,
    );
  }

  marcados.sort((x, y) => x.t - y.t);
  return {
    puntos: marcados.map((m) => m.punto),
    polilinea: marcados
      .filter((m) => m.enLinea)
      .map((m) => [m.punto.lat, m.punto.lng] as [number, number]),
  };
}
