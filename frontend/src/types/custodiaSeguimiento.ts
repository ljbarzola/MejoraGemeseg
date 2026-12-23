// Tipos de «Custodias · Fase C»: marcaciones periódicas, alarmas y monitoreo (2026-12-03). Copia del contrato del
// servidor (backend/src/modules/custodias/custodias-seguimiento.*): si el servidor cambia una forma, cambia aquí también.
//
// Todas las fechas viajan como texto ISO 8601 (UTC). El celular manda la hora de SU reloj; el servidor revalida.
//
// OJO con custodiaCampo.ts (no se toca desde aquí): su `TipoEvento` debe aceptar también 'MARCACION' y su
// `TipoNovedad` también 'PARADA'. 'PARADA' NO es una novedad que el custodio elija en la lista de novedades: se manda
// desde la hoja de parada (ver `NovedadParadaCampo`), así que la lista NOVEDADES de la pantalla no debe mostrarla.
// `MomentoFoto` suma 'MARCACION' y 'CARGA'.

export type MomentoFotoSeguimiento = 'MARCACION' | 'CARGA';

export type TipoAlerta = 'MARCACION_ATRASADA' | 'CARGA_ALTERADA' | 'PARADA_NO_AUTORIZADA' | 'PARADA_SIN_JUSTIFICAR' | 'CUSTODIA_SIN_INICIAR';
/** ALARMA = suena en la oficina hasta que alguien la atiende; AVISO = solo queda anotado. */
export type SeveridadAlerta = 'ALARMA' | 'AVISO';
/** Estado del permiso de ubicación del navegador del celular (Permissions API). */
export type PermisoUbicacion = 'granted' | 'denied' | 'prompt' | 'unknown';
export type OrigenUbicacion = 'AUTO' | 'MARCACION' | 'EVENTO';
// (Las coordenadas opcionales de un punto de la ruta, `lat`/`lng`, viajan en `puntos[]` de GET/POST/PUT /custodias/rutas
// y en `ruta.puntos[]` de GET /custodias/campo/viaje; son `number | null`.)

export const ETIQUETA_ALERTA: Record<TipoAlerta, string> = {
  MARCACION_ATRASADA: 'Marcación atrasada',
  CARGA_ALTERADA: 'Carga alterada',
  PARADA_NO_AUTORIZADA: 'Parada no autorizada',
  PARADA_SIN_JUSTIFICAR: 'Parada sin justificar',
  CUSTODIA_SIN_INICIAR: 'Custodia sin iniciar',
};

// ───────────────────────────── Celular (X-Sesion-Custodio) ─────────────────────────────

/** `datos` de un evento `MARCACION` (POST /custodias/campo/eventos). Con `intacta:false` el servidor exige `texto`. */
export interface DatosMarcacion {
  intacta: boolean;
}

/** `datos` de un evento `NOVEDAD` con `novedadTipo:'PARADA'`. `motivo` es texto libre (máx. 80). */
export interface DatosParada {
  motivo: string;
  autorizada: boolean;
}

/**
 * Evento nuevo que el celular puede mandar a POST /custodias/campo/eventos, además de los de siempre:
 *  - `{ clientUuid, tipo:'MARCACION', ocurridoEn, lat?, lng?, precisionM?, texto?, datos:{ intacta } }` (viaje EN_CAMINO).
 *  - `{ clientUuid, tipo:'NOVEDAD', novedadTipo:'PARADA', ocurridoEn, lat?, lng?, precisionM?, texto?, datos:{ motivo, autorizada } }`.
 * Sus fotos van por POST /custodias/campo/fotos con momento 'MARCACION' (y `eventoUuid` = el clientUuid del evento) o
 * 'CARGA' para fotos de la carga.
 */
export interface EventoSeguimientoEnvio {
  clientUuid: string;
  tipo: 'MARCACION' | 'NOVEDAD';
  novedadTipo?: 'PARADA';
  ocurridoEn: string;
  lat?: number | null;
  lng?: number | null;
  precisionM?: number | null;
  texto?: string | null;
  datos: DatosMarcacion | DatosParada;
}

export interface MarcacionCampo {
  clientUuid: string;
  ocurridoEn: string;
  intacta: boolean;
  /** Comentario del custodio en esa marcación, si lo escribió. */
  texto?: string | null;
}

/** Bloque `seguimiento` de GET /custodias/campo/viaje. Nunca trae cédulas ni teléfonos. */
export interface SeguimientoCampo {
  /** true mientras el viaje está EN_CAMINO y el seguimiento sigue abierto. */
  activo: boolean;
  /** Cada cuántos minutos hay que marcar. Antes de salir es el valor que tendrá. */
  intervaloMin: number;
  /** Cuándo toca la próxima marcación (null si no está activo). Se calcula como última marcación (o salida) + intervalo. */
  proximaMarcacionEn: string | null;
  ultimaMarcacionEn: string | null;
  /** Minutos de gracia: la oficina solo se alarma pasada la hora + tolerancia. */
  toleranciaMin: number;
  /** Cada cuántos minutos el celular toma un punto de ubicación automático. */
  ubicacionAutoMin: number;
  /** Si estás quieto más de estos minutos dentro de `paradaRadioM` metros, se pregunta «¿Estás detenido?». */
  paradaMinutos: number;
  paradaRadioM: number;
  /** Cerca de un punto de la ruta con coordenadas (a menos de estos metros) NO se pregunta ni se alerta. */
  puntoRutaRadioM: number;
  /** Motivos que se ofrecen en la hoja de parada (el celular agrega «Otro» al final con texto libre). */
  paradaMotivos: string[];
  /** Marcaciones ya registradas (más antiguas primero). */
  marcaciones: MarcacionCampo[];
  /** Hora del servidor al responder: sirve para detectar un reloj del celular desfasado. */
  servidorEn: string;
}

/** Un punto de ubicación automático. `clientUuid` hace el envío idempotente. */
export interface UbicacionEnvio {
  clientUuid: string;
  tomadaEn: string;
  lat: number;
  lng: number;
  precisionM?: number | null;
}

/**
 * POST /custodias/campo/ubicaciones. Hasta 100 puntos; también vale como latido con `items: []` (actualiza
 * `permiso`/`bateria` y la «última señal» que ve la oficina).
 */
export interface UbicacionesEnvio {
  items: UbicacionEnvio[];
  permiso?: PermisoUbicacion;
  /** Batería en porcentaje (0–100), si el celular la informa. */
  bateria?: number | null;
}

/** Respuesta de POST /custodias/campo/ubicaciones. */
export interface UbicacionesRespuesta {
  /** Cuántos puntos se guardaron nuevos (los repetidos no cuentan). */
  guardados: number;
  /** Puntos que el servidor no aceptó (mal formados o fuera de tiempo): el celular debe quitarlos de su buffer igual. */
  descartados: number;
  seguimiento: SeguimientoCampo;
}

// ───────────────────────────── Oficina (JWT) ─────────────────────────────

/** Una alerta de un viaje (abierta o ya atendida). */
export interface AlertaSeguimiento {
  id: number;
  custodiaId: number;
  numeroGuia: string;
  tipo: TipoAlerta;
  severidad: SeveridadAlerta;
  /** Hora a la que se esperaba la marcación (solo MARCACION_ATRASADA) o null. */
  venceEn: string | null;
  creadaEn: string;
  atendidaEn: string | null;
  atendidaNombre: string | null;
  nota: string | null;
  /** true si se cerró sola (la marcación llegó a tiempo, o el viaje terminó). */
  resueltaAuto: boolean;
  /** Texto corto para mostrar, p. ej. «No marcó a las 14:30». */
  texto: string;
  lat: number | null;
  lng: number | null;
}

export interface UltimaMarcacionMonitoreo {
  ocurridoEn: string;
  intacta: boolean;
  autorNombre: string | null;
}

export interface UltimaUbicacionMonitoreo {
  lat: number;
  lng: number;
  precisionM: number | null;
  tomadaEn: string;
}

/** Un viaje EN_CAMINO en la pantalla de Monitoreo. */
export interface ViajeMonitoreo {
  custodiaId: number;
  numeroGuia: string;
  cliente: string;
  tipo: string;
  placa: string;
  patrulla: string;
  salioEn: string | null;
  /** Nombre del custodio que lleva el celular (el «a cargo», o el custodio 1 si no hay), o null. */
  custodioNombre: string | null;
  /** Teléfono para «Llamar al custodio». Solo se da a la oficina; null si no se conoce. */
  custodioTelefono: string | null;
  intervaloMin: number;
  toleranciaMin: number;
  proximaMarcacionEn: string | null;
  /** Segundos hasta la próxima marcación según la hora del servidor (negativo = ya pasó la hora). */
  segundosParaProxima: number | null;
  /** true cuando ya pasó la hora de la marcación (aún dentro de la tolerancia): se pinta en rojo. */
  atrasado: boolean;
  /** true cuando además pasó la tolerancia: ya hay (o está por haber) una alerta «no marcó». */
  alarmada: boolean;
  ultimaMarcacion: UltimaMarcacionMonitoreo | null;
  ultimaUbicacion: UltimaUbicacionMonitoreo | null;
  /** Última vez que el celular dio señal (un punto, una marcación o un latido). */
  ultimaSenalEn: string | null;
  permisoUbicacion: PermisoUbicacion | null;
  bateria: number | null;
  /** Cuántas alertas abiertas tiene este viaje. */
  alertasAbiertas: number;
}

/** GET /custodias/monitoreo (antes corre la detección de marcaciones atrasadas). */
export interface MonitoreoRespuesta {
  /** Hora del servidor (la cuenta regresiva se calcula contra ella, no contra el reloj de la oficina). */
  ahora: string;
  viajes: ViajeMonitoreo[];
  /** Viajes que llegaron en las últimas 48 h y se cerraron sin la firma del cliente, con el motivo del custodio. */
  sinFirma?: { custodiaId: number; numeroGuia: string; cliente: string; motivo: string; llegoEn: string }[];
  /**
   * Todas las alertas abiertas de la empresa, las más nuevas primero. Incluye las de incidentes (carga alterada,
   * parada no autorizada) de viajes que ya terminaron: esas siguen abiertas hasta que alguien las atienda.
   */
  alertas: AlertaSeguimiento[];
}

/** Clase de cada punto del mapa del recorrido (de ella depende el color). */
export type ClasePuntoMapa =
  | 'INICIO' // azul
  | 'AUTO' // celeste
  | 'MARCACION' // verde: marcó a tiempo
  | 'MARCACION_TARDIA' // amarillo: marcó fuera de tolerancia
  | 'ALERTA' // amarillo: carga alterada, marcación atrasada (última posición conocida) o parada sin justificar
  | 'PARADA' // paradas autorizadas
  | 'PARADA_NO_AUTORIZADA' // coral
  | 'PUNTO' // punto de control de la ruta marcado
  | 'NOVEDAD'
  | 'FIN'; // violeta

export interface PuntoMapa {
  clase: ClasePuntoMapa;
  lat: number;
  lng: number;
  precisionM: number | null;
  en: string;
  /** Título corto para el globito del mapa. */
  etiqueta: string;
  /** Detalle (texto del custodio, motivo de la parada…) o null. */
  detalle: string | null;
  /** Solo en marcaciones. */
  intacta: boolean | null;
  /** Si el punto es una alerta, su tipo e id. */
  tipoAlerta: TipoAlerta | null;
  alertaId: number | null;
}

/** GET /custodias/:id/mapa: puntos ya clasificados más la línea del recorrido, en orden de tiempo. */
export interface MapaRecorrido {
  custodiaId: number;
  numeroGuia: string;
  estado: string;
  puntos: PuntoMapa[];
  /** [lat, lng] en orden de tiempo, sin las alertas que no tienen punto propio. */
  polilinea: [number, number][];
  /** Puntos de la ruta con coordenadas (referencia gris), si el viaje tiene ruta ubicada. */
  rutaPuntos: { id: number; nombre: string; lat: number; lng: number }[];
  alertas: AlertaSeguimiento[];
}

/** Campos de seguimiento de la configuración (GET/PUT /custodias/config, junto a los que ya había). */
export interface ConfigSeguimiento {
  /** Cada cuántos minutos hay que marcar por defecto (1–240; en producción mínimo 5). */
  intervaloMarcacionMin: number;
  /** Cada cuántos minutos el celular toma un punto automático (1–120; en producción mínimo 2). */
  ubicacionAutoMin: number;
  /** Minutos de gracia antes de alarmar por una marcación atrasada (0–60). */
  toleranciaMarcacionMin: number;
  /** Minutos quieto para preguntar/avisar de una parada (2–240). */
  paradaMinutos: number;
  /** Radio en metros dentro del cual se considera «quieto» (20–2000). */
  paradaRadioM: number;
  /** Radio en metros alrededor de un punto de la ruta donde detenerse es normal (50–5000). */
  puntoRutaRadioM: number;
  /** Motivos de parada que ofrece el celular (hasta 20, 40 caracteres cada uno). */
  paradaMotivos: string[];
}

export const INTERVALOS_MARCACION_SUGERIDOS = [10, 15, 20, 25, 30] as const;

/** Respuesta de POST /custodias/monitoreo/alertas/:id/atender y cuerpo `{ nota?: string }` de la petición. */
export interface AtenderAlertaRespuesta {
  alerta: AlertaSeguimiento;
}
