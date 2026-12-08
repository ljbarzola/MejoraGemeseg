// App del guardia (`/guardia`, 2026-12-07): contrato entre la página del celular, la oficina y el servidor.
// Fase 1: llegada y salida, consignas, novedades con foto o dictado, entrega/recepción de turno, cola sin señal, pánico.
// Fase 2: rondas con QR y visitas/vehículos donde el puesto lo active.

import type { EstadoLlegada } from './llegadas';

// ───────────────────────────── Tipos de registro ─────────────────────────────

export type TipoRegistroGuardia =
  | 'LLEGADA'
  | 'SALIDA'
  | 'NOVEDAD'
  | 'RONDA'
  | 'VISITA_ENTRADA'
  | 'VISITA_SALIDA'
  | 'VEHICULO_ENTRADA'
  | 'VEHICULO_SALIDA'
  | 'ENTREGA_TURNO'
  | 'RECEPCION_TURNO'
  | 'CONSIGNA_LEIDA'
  | 'PANICO';

export const TIPO_REGISTRO_LABEL: Record<TipoRegistroGuardia, string> = {
  LLEGADA: 'Llegada',
  SALIDA: 'Salida',
  NOVEDAD: 'Novedad',
  RONDA: 'Ronda',
  VISITA_ENTRADA: 'Entró visita',
  VISITA_SALIDA: 'Salió visita',
  VEHICULO_ENTRADA: 'Entró vehículo',
  VEHICULO_SALIDA: 'Salió vehículo',
  ENTREGA_TURNO: 'Entregó el turno',
  RECEPCION_TURNO: 'Recibió el turno',
  CONSIGNA_LEIDA: 'Leyó consigna',
  PANICO: 'Pánico',
};

/** Las mismas categorías de la bitácora en papel (CPBitacoraNovedad.categoria). */
export type CategoriaNovedad = 'SIN_NOVEDAD' | 'ACCESO' | 'VEHICULOS' | 'RONDA' | 'EQUIPOS' | 'INCIDENTE' | 'OTRO';

export const CATEGORIA_NOVEDAD_LABEL: Record<CategoriaNovedad, string> = {
  SIN_NOVEDAD: 'Sin novedad',
  ACCESO: 'Acceso',
  VEHICULOS: 'Vehículos',
  RONDA: 'Ronda',
  EQUIPOS: 'Equipos',
  INCIDENTE: 'Incidente',
  OTRO: 'Otro',
};

/** Tipo de emergencia del botón de pánico. */
export type TipoPanico = 'PANICO' | 'INTRUSION' | 'ROBO' | 'FUEGO' | 'HERIDO' | 'APOYO';

export const TIPO_PANICO_LABEL: Record<TipoPanico, string> = {
  PANICO: 'Pánico',
  INTRUSION: 'Intrusión',
  ROBO: 'Robo',
  FUEGO: 'Fuego',
  HERIDO: 'Persona herida',
  APOYO: 'Necesito apoyo',
};

export type MotivoSinUbicacion = 'PERMISO_NEGADO' | 'NO_DISPONIBLE' | 'TIEMPO_AGOTADO' | 'NO_SOPORTADO';

/** Lo que el celular manda por cada registro (va en el campo `datos` del multipart, como JSON). */
export interface RegistroEnvio {
  /** Idempotencia: reenviar el mismo clientUuid no duplica. */
  clientUuid: string;
  tipo: TipoRegistroGuardia;
  puestoId: number;
  /** Hora del celular cuando el guardia tocó el botón (ISO). Es la que vale (el servidor la valida). */
  horaCelular: string;
  latitud?: number | null;
  longitud?: number | null;
  precisionM?: number | null;
  motivoSinUbicacion?: MotivoSinUbicacion | null;
  /** NOVEDAD. */
  categoria?: CategoriaNovedad | null;
  /** Texto escrito o dictado (novedad, entrega de turno, observación de ronda o recepción). */
  texto?: string | null;
  /**
   * Datos según el tipo:
   * - RONDA: { codigoPunto: string }   (lo leído del QR o escrito a mano)
   * - VISITA_ENTRADA: { nombre, documento?, destino?, autorizadoPor? }
   * - VISITA_SALIDA / VEHICULO_SALIDA: { entradaUuid: string }   (clientUuid de la entrada)
   * - VEHICULO_ENTRADA: { placa, conductor?, motivo? }
   * - ENTREGA_TURNO: { checklist?: ItemChecklist[] }   (con lista de relevo; el servidor arma el resumen en `texto`)
   * - RECEPCION_TURNO: { entregaId?: number; entregaUuid?: string; conObservacion: boolean; checklist?: ItemChecklist[] }
   * - CONSIGNA_LEIDA: { consignaId: number }
   * - PANICO: { tipoPanico: TipoPanico }
   * - SALIDA: { fechaTurno?: string }   (turno de noche que empezó ayer)
   */
  datos?: Record<string, unknown> | null;
  /** Si la foto se tomó con la cámara en ese momento o se eligió de la galería. */
  origenFoto?: 'CAMARA' | 'GALERIA' | null;
}

export interface ResultadoRegistro {
  ok: true;
  id: number;
  /** Ya había llegado antes (reenvío). */
  duplicado: boolean;
  /** Solo LLEGADA. */
  llegada?: { hora: string; estado: EstadoLlegada; minutosRespectoEntrada: number | null; dentroDelRadio: boolean | null; distanciaM: number | null; sinUbicacion: boolean };
  /** Solo RONDA. */
  ronda?: { puntoNombre: string; dentroDelRadio: boolean | null };
  /** Solo PANICO. */
  alertaId?: number;
}

// ───────────────────────────── Celular y sesión ─────────────────────────────

export interface EstadoCelularGuardia {
  celular: { nombre: string; puestoNombre: string | null };
  /** null = no hay nadie con sesión en este celular. */
  sesion: { nombre: string; cedula: string } | null;
  consentimiento: { version: string; texto: string; aceptado: boolean; pendienteRevisionLegal: boolean };
}

export interface SesionGuardia {
  sesion: string;
  nombre: string;
  cedula: string;
}

// ───────────────────────────── Pantalla principal ─────────────────────────────

export interface ConsignaGuardia {
  id: number;
  titulo: string;
  texto: string;
  tipo: 'FIJA' | 'EVENTUAL';
  /** Eventual: desde/hasta (ISO). */
  desde: string | null;
  hasta: string | null;
  /** Cuándo la leyó ESTE guardia (ISO) o null. */
  leidaEn: string | null;
}

export interface RegistroBitacoraGuardia {
  id: number;
  clientUuid: string | null;
  tipo: TipoRegistroGuardia;
  categoria: CategoriaNovedad | null;
  texto: string | null;
  /** Resumen de una línea para la lista (ya armado por el servidor). */
  resumen: string;
  /** HH:mm (Ecuador). */
  hora: string;
  fecha: string;
  guardiaNombre: string;
  conFoto: boolean;
  urgente: boolean;
}

/** Estado de un ítem de la lista de relevo (entrega y recepción de turno). */
export type EstadoItemEntrega = 'OK' | 'FALTA' | 'DANADO';
export type AmbitoItemEntrega = 'GEMESEG' | 'CLIENTE';

/** Un ítem que el puesto debe tener: sale de la «Dotación del puesto» (Inventario + lo cargado en el contrato). */
export interface ItemRelevo {
  item: string;
  /** Cuántos debe haber (null = sin cantidad registrada). */
  cantidad: number | null;
  ambito: AmbitoItemEntrega;
  /** Lo agregó un guardia en un relevo y la oficina aún no lo resuelve. */
  porConfirmar?: boolean;
}

/** Lo que el guardia marcó de un ítem (va en `datos.checklist` de ENTREGA_TURNO y RECEPCION_TURNO). */
export interface ItemChecklist {
  item: string;
  estado: EstadoItemEntrega;
  /** Solo en Falta o Dañado. */
  nota?: string;
  cantidad?: number | null;
  ambito?: AmbitoItemEntrega;
  /** Lo agregó un guardia (todavía no está en la Dotación del puesto). */
  agregado?: boolean;
}

/** Un ítem que un guardia agregó al relevo; la oficina lo acepta (pasa a la Dotación) o lo descarta. */
export interface ItemPropuesto {
  id: number;
  item: string;
  cantidad: number | null;
  ambito: AmbitoItemEntrega;
  estado: 'PENDIENTE' | 'ACEPTADO' | 'DESCARTADO';
  registroId: number | null;
  propuestoPorNombre: string;
  propuestoEn: string;
  resueltoPorNombre: string | null;
  resueltoEn: string | null;
}

export const ESTADO_ITEM_LABEL: Record<EstadoItemEntrega, string> = { OK: 'En orden', FALTA: 'Falta', DANADO: 'Dañado' };

export interface PuntoRondaGuardia {
  id: number;
  nombre: string;
  /** HH:mm de la última vez que se marcó hoy, o null. */
  ultimaHora: string | null;
}

export interface VisitaAbierta {
  registroId: number;
  clientUuid: string | null;
  nombre: string;
  documento: string | null;
  destino: string | null;
  hora: string;
}

export interface VehiculoAdentro {
  registroId: number;
  clientUuid: string | null;
  placa: string;
  conductor: string | null;
  hora: string;
}

export interface TurnoDelGuardia {
  puestoId: number;
  puestoNombre: string;
  entidadNombre: string;
  /** Día del turno (puede ser ayer si es de noche y sigue abierto). */
  fecha: string;
  codigo: string;
  horaInicio: string | null;
  horaFin: string | null;
  puestoConUbicacion: boolean;
  estadoLlegada: EstadoLlegada;
  puedeMarcarLlegada: boolean;
  motivoNoLlegada: string | null;
  llegada: { hora: string; minutosRespectoEntrada: number | null; dentroDelRadio: boolean | null; distanciaM: number | null; sinUbicacion: boolean } | null;
  salida: { hora: string } | null;
  /** Ya entregó el turno. */
  entregado: boolean;
  /** Lista de relevo del puesto (su Dotación). Vacía = la entrega es de texto libre. */
  entregaItems: ItemRelevo[];
  /** Quién recibe el puesto después de este turno, si el horario lo dice. */
  entrante: string | null;
  modulos: { rondas: boolean; visitas: boolean; vehiculos: boolean };
  consignas: ConsignaGuardia[];
  /** Otro guardia entregó el turno en este puesto y nadie lo ha recibido. */
  recibirTurno: { entregaId: number; deNombre: string; hora: string; texto: string | null; checklist: ItemChecklist[] | null } | null;
  puntosRonda: PuntoRondaGuardia[];
  visitasAbiertas: VisitaAbierta[];
  vehiculosAdentro: VehiculoAdentro[];
  /** Lo registrado en el puesto en las últimas 24 h (todos los guardias), lo más nuevo primero. */
  bitacora: RegistroBitacoraGuardia[];
}

export interface PantallaGuardia {
  fecha: string;
  /** Hora del servidor (ISO), para avisar si el reloj del celular está muy corrido. */
  ahora: string;
  guardia: { nombre: string; cedula: string };
  /** Turnos de hoy (y el de anoche si sigue abierto). Normalmente uno. */
  turnos: TurnoDelGuardia[];
}

// ───────────────────────────── Oficina ─────────────────────────────

export interface CelularGuardia {
  id: number;
  nombre: string;
  puestoId: number | null;
  puestoNombre: string | null;
  creadoEn: string;
  ultimoUso: string | null;
  revocado: boolean;
  /** Quién tiene sesión abierta ahora en ese celular. */
  sesionDe: string | null;
}

export interface PinGuardia {
  cedula: string;
  nombre: string;
  creadoEn: string;
  actualizadoEn: string;
}

export interface GuardiaParaPin {
  cedula: string;
  nombre: string;
  puestos: string[];
  tienePin: boolean;
}

export interface PuestoApp {
  puestoId: number;
  puestoNombre: string;
  entidadNombre: string;
  contratoNumero: string;
  /** Control de llegada encendido (= el puesto usa la app). */
  controlActivoDesde: string | null;
  visitas: boolean;
  vehiculos: boolean;
  /** Cada cuántos minutos debe hacerse una ronda (null = sin frecuencia). */
  rondasCadaMin: number | null;
  puntos: number;
  consignasActivas: number;
}

export interface PuntoRonda {
  id: number;
  puestoId: number;
  nombre: string;
  /** Lo que lleva el QR (y se imprime debajo, para escribirlo si la cámara falla). */
  codigo: string;
  latitud: number | null;
  longitud: number | null;
  radioM: number;
  orden: number;
  activo: boolean;
}

export interface ConsignaOficina {
  id: number;
  puestoId: number;
  titulo: string;
  texto: string;
  tipo: 'FIJA' | 'EVENTUAL';
  desde: string | null;
  hasta: string | null;
  activa: boolean;
  creadoPorNombre: string;
  creadoEn: string;
  lecturas: { cedula: string; nombre: string; leidaEn: string }[];
}

export interface GuardiaEnPuestoHoy {
  cedula: string;
  nombre: string;
  horaInicio: string | null;
  horaFin: string | null;
  estadoLlegada: EstadoLlegada;
  llegadaHora: string | null;
  salidaHora: string | null;
  dentroDelRadio: boolean | null;
  sinUbicacion: boolean;
  entregoTurno: boolean;
}

export interface PuestoAppHoy {
  puestoId: number;
  guardias: GuardiaEnPuestoHoy[];
  ultimo: { tipo: TipoRegistroGuardia; resumen: string; hora: string; urgente: boolean } | null;
  novedadesHoy: number;
  rondasHoy: number;
  /** Hace cuántos minutos fue la última ronda (null si no hubo). */
  minutosDesdeRonda: number | null;
  /** Con frecuencia configurada y vencida. */
  rondaAtrasada: boolean;
  alertasAbiertas: number;
  consignasSinLeer: number;
}

export interface GuardiaHoy {
  fecha: string;
  puestos: PuestoAppHoy[];
}

export type EstadoAlerta = 'ABIERTA' | 'ATENDIENDO' | 'CERRADA';

export interface AlertaGuardia {
  id: number;
  tipo: TipoPanico;
  estado: EstadoAlerta;
  puestoId: number;
  puestoNombre: string;
  entidadNombre: string;
  guardiaNombre: string;
  cedula: string;
  /** Hora del celular (ISO). */
  creadaEn: string;
  /** Llegó al servidor (ISO). */
  recibidaEn: string;
  latitud: number | null;
  longitud: number | null;
  texto: string | null;
  atendidaPorNombre: string | null;
  atendidaEn: string | null;
  cerradaPorNombre: string | null;
  cerradaEn: string | null;
  notaCierre: string | null;
}

export interface RegistroOficina extends RegistroBitacoraGuardia {
  cedula: string;
  /** Hora del celular y la del servidor (ISO), por si difieren mucho. */
  horaCelular: string;
  recibidoEn: string;
  latitud: number | null;
  longitud: number | null;
  distanciaM: number | null;
  datos: Record<string, unknown> | null;
  celularNombre: string | null;
}

export interface BitacoraAppDelDia {
  puestoId: number;
  puestoNombre: string;
  entidadNombre: string;
  fecha: string;
  registros: RegistroOficina[];
  alertas: AlertaGuardia[];
}
