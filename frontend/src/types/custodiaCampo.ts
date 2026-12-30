// Tipos de «Custodias en campo · Fase 2» (el celular del custodio). Copia del contrato del servidor:
// si el servidor cambia una forma, cambia aquí también.

import type { CampoGuia, GuiaCustodia, MomentoFirma, SelloGuia } from './custodiaGuia';
import type { SeguimientoCampo } from './custodiaSeguimiento';

export type EstadoViaje = 'LISTO_PARA_CUSTODIAR' | 'EN_CAMINO' | 'LLEGO';
export type MomentoFoto = 'SALIDA' | 'PUNTO' | 'LLEGADA' | 'NOVEDAD' | 'LIBRE' | 'SELLO' | 'MARCACION' | 'CARGA';
/** De dónde salió una foto: tomada con la cámara en ese momento o elegida de la galería del celular. */
export type OrigenFoto = 'CAMARA' | 'GALERIA';
export type TipoEvento = 'SALIDA' | 'PUNTO' | 'LLEGADA' | 'NOVEDAD' | 'OBSERVACION' | 'MARCACION';
/** 'PARADA' no se elige en la lista de novedades: sale de la hoja de parada (ver `NOVEDADES`). */
export type TipoNovedad = 'TRAFICO' | 'RETEN' | 'DESVIO' | 'AVERIA' | 'ACCIDENTE' | 'OTRO' | 'PARADA';
export type RolCustodio = 'chofer' | 'custodio1' | 'custodio2' | 'custodio3' | 'custodio4';

export const NOVEDADES: { valor: TipoNovedad; etiqueta: string }[] = [
  { valor: 'TRAFICO', etiqueta: 'Tráfico' },
  { valor: 'RETEN', etiqueta: 'Retén' },
  { valor: 'DESVIO', etiqueta: 'Desvío' },
  { valor: 'AVERIA', etiqueta: 'Avería' },
  { valor: 'ACCIDENTE', etiqueta: 'Accidente' },
  { valor: 'OTRO', etiqueta: 'Otro' },
];

export const etiquetaNovedad = (t?: string | null): string => (t === 'PARADA' ? 'Parada' : NOVEDADES.find((n) => n.valor === t)?.etiqueta ?? 'Incidente');

export const ETIQUETA_ESTADO: Record<string, string> = {
  LISTO_PARA_CUSTODIAR: 'Listo para salir',
  EN_CAMINO: 'En camino',
  LLEGO: 'Llegó',
};

export const ETIQUETA_MOMENTO_FOTO: Record<string, string> = {
  SALIDA: 'Salida',
  PUNTO: 'Punto de control',
  LLEGADA: 'Llegada',
  NOVEDAD: 'Incidente',
  LIBRE: 'Otras fotos',
  SELLO: 'Sellos',
  MARCACION: 'Marcación',
  CARGA: 'Carga',
};

// ---- Oficina (JWT) ----

/** Numeración automática de las guías: el prefijo de la empresa y el número que tendrá la próxima (solo vista previa). */
export interface NumeracionGuias {
  prefijo: string;
  siguiente: string;
}

export interface PinCustodio {
  cedula: string;
  nombre: string;
  creadoEn: string;
  actualizadoEn: string;
}

export interface PinCreado {
  cedula: string;
  nombre: string;
  pin: string;
}

export interface EspacioFotos {
  fotos: number;
  bytes: number;
  desde: string | null;
  hasta: string | null;
  almacenamiento: 'NUBE' | 'BASE_LOCAL';
}

export interface EventoRecorrido {
  id?: number;
  clientUuid?: string;
  tipo: TipoEvento;
  puntoId?: number | null;
  puntoNombre?: string | null;
  novedadTipo?: TipoNovedad | null;
  texto?: string | null;
  ocurridoEn: string;
  lat?: number | null;
  lng?: number | null;
  precisionM?: number | null;
  autorNombre?: string | null;
}

export interface FotoRecorrido {
  id: number;
  clientUuid?: string;
  momento: MomentoFoto;
  puntoId?: number | null;
  puntoNombre?: string | null;
  etiqueta?: string | null;
  comentario?: string | null;
  tomadaEn: string;
  lat?: number | null;
  lng?: number | null;
  autorNombre?: string | null;
  /** Nulo en las fotos anteriores a la galería: se tomaron con la cámara. */
  origen?: OrigenFoto | null;
  borrada: boolean;
}

export interface FirmaRecorrido {
  id: number;
  /** `SALIDA` o `LLEGADA` (el cliente) o `EQUIPO:<rol>` (chofer o custodio del viaje, ej. `EQUIPO:custodio1`). */
  momento: string;
  /** Quien firmó: su nombre, cédula (si la dio) y cargo (si lo dio). */
  nombre: string;
  cedula?: string | null;
  cargo?: string | null;
  firmadaEn: string;
  autorNombre?: string | null;
}

/** Un sello del viaje en el detalle de la oficina (ya junto: los de la oficina y los del custodio). */
export interface SelloRecorrido extends Omit<SelloGuia, 'fotoUuid'> {
  fotoId: number | null;
  fotoBorrada: boolean;
}

/** Algo de los datos del viaje que el custodio avisó que está mal o distinto (interno: no va al PDF ni al enlace público). */
export interface ObservacionCustodio {
  id: number;
  texto: string | null;
  ocurridoEn: string;
  autorNombre?: string | null;
}

export interface CampoDeViaje {
  eventos: EventoRecorrido[];
  fotos: FotoRecorrido[];
  firmas: FirmaRecorrido[];
  observaciones: ObservacionCustodio[];
  sellos: SelloRecorrido[];
  /** Historial de cambios de los datos de la guía del cliente (quién, qué y cuándo). */
  cambiosGuia?: CambioGuiaHistorial[];
}

export interface CambioGuiaHistorial {
  id: number;
  campo: string;
  antes: string | null;
  despues: string | null;
  origen: 'OFICINA' | 'CAMPO';
  autorNombre: string | null;
  cambiadoEn: string;
}

// ---- Celular (cabeceras propias, sin sesión de la app) ----

export interface EstadoCampo {
  /** Teléfono de Operaciones de la empresa (Configuración › Correo), con la sesión abierta. */
  telefonoOperaciones?: string | null;
  viaje: { id: number; numeroGuia: string; tipo: string; estado: EstadoViaje; cliente: string } | null;
  /** «Mis viajes de hoy»: los viajes que esta persona puede ver ahora (el de la sesión incluido). Un servidor viejo no lo trae. */
  viajes?: ViajeDelDia[];
  sesion: { nombre: string; rol: string } | null;
}

/** Un viaje de la lista «Mis viajes de hoy». */
export interface ViajeDelDia {
  id: number;
  numeroGuia: string;
  tipo: string;
  estado: EstadoViaje;
  cliente: string;
  /** null mientras falta mucho para la salida (la hora aún no se muestra). */
  fechaHoraSalida: string | null;
  fechaHoraLlegada: string | null;
  cerradoSinFirma: boolean;
  /** Mayor que 0: el detalle del viaje todavía no se muestra (faltan estos segundos). */
  verDesdeEnSegundos: number;
}

export interface SesionCampo {
  sesion: string;
  /** El viaje que la persona ve al entrar. */
  custodiaId: number;
  nombre: string;
  rol: string;
}

export interface PuntoCampo {
  id: number;
  orden: number;
  nombre: string;
  minutosDesdeAnterior: number;
  marcadoEn: string | null;
  /** Coordenadas del punto, si la oficina lo ubicó en el mapa (cerca de él detenerse es normal). */
  lat?: number | null;
  lng?: number | null;
}

export type CampoDefinicion = CampoGuia;

/** Una foto que se pide al custodio (viene de la configuración, por tipo de servicio y momento). */
export interface FotoPedida {
  nombre: string;
  obligatoria: boolean;
  varias: boolean;
}

export interface ViajeCampo {
  id: number;
  numeroGuia: string;
  tipo: 'PUERTO' | 'HACIENDA' | 'VIP' | string;
  estado: EstadoViaje;
  /** Cuándo se creó el viaje: una foto de la galería no puede ser de antes. */
  creadoEn?: string;
  fechaHoraSalida: string | null;
  fechaHoraLlegada: string | null;
  cliente: { nombre: string } | null;
  contactoSitio?: { nombre: string; telefono: string } | null;
  salida: { ciudad: string | null; direccion: string | null };
  /** Solo con el viaje sin lugar de salida: las direcciones del cliente (la predeterminada primero). */
  direccionesSalida?: { id: number; nombre: string; direccion: string; porDefecto: boolean }[];
  llegada: { ciudad: string | null; direccion: string | null };
  patrulla?: string | null;
  placa?: string | null;
  personal: { rol: string; etiqueta?: string; nombre: string }[];
  /** Puesto de quien va a cargo (chofer o un custodio): es el único que firma por el equipo. Un viaje guardado de antes no lo trae. */
  aCargo?: string | null;
  ruta: { nombre: string; puntos: PuntoCampo[] } | null;
  guia: GuiaCustodia;
  campos: CampoDefinicion[];
  firmaMomento: MomentoFirma | null;
  firmaObligatoria: boolean;
  telefonoOperaciones: string | null;
  /** Las fotos que se piden en este viaje, al salir y al llegar. */
  fotosPedidas?: { SALIDA: FotoPedida[]; LLEGADA: FotoPedida[] };
  /** Los tipos de sello que se ofrecen (sin «Otro»). Un viaje guardado en el celular de antes no lo trae. */
  tiposSello?: string[];
  /** Lo que el custodio ya avisó sobre los datos del viaje. */
  observaciones?: { clientUuid: string; texto: string | null; ocurridoEn: string; autorNombre?: string | null }[];
  fotos: { clientUuid: string; momento: MomentoFoto; puntoId?: number | null; etiqueta?: string | null; tomadaEn: string }[];
  firmas: { momento: string; nombre: string; cargo?: string; firmadaEn: string }[];
  novedades: { clientUuid: string; novedadTipo: TipoNovedad; texto?: string | null; ocurridoEn: string }[];
  /** Puntos no previstos que el custodio ya anotó y subieron (los de la cola local aún no vienen aquí). */
  puntosLibres?: { clientUuid: string; texto?: string | null; ocurridoEn: string }[];
  soloLectura: boolean;
  /** Con el viaje terminado: el motivo por el que se cerró sin la firma del cliente (null si firmó o si no aplica). */
  cerradoSinFirmaMotivo?: string | null;
  /** M-087: muy antes de la salida el servidor no manda la ruta, el contenedor ni la hora; esta pantalla lo explica. */
  detalleOculto?: boolean;
  /** Con `detalleOculto`: las horas antes de salir desde las que se verá el viaje y cuántos segundos faltan. */
  horasDetalle?: number;
  segundosParaVer?: number;
  /** Marcaciones y ubicación (Fase C). Un viaje guardado en el celular de antes no lo trae. */
  seguimiento?: SeguimientoCampo;
}

export interface ResultadoEvento {
  clientUuid: string;
  ok: boolean;
  error?: string;
}

export interface CambioGuia {
  bloque: 'GENERAL' | 'CONTENEDOR' | 'HACIENDA';
  indice?: number;
  campoId: string;
  valor: string | number | boolean | null;
}

/**
 * Lo que el custodio llena de la carga desde el celular. Cada operación dice cómo debe QUEDAR la cosa, así que
 * reenviar una que ya llegó no duplica nada (el servidor las aplica en orden dentro de una sola transacción).
 */
export type OperacionCarga =
  | { op: 'SELLO'; id: string; tipo: string; numero: string; contenedor: number | null; fotoUuid?: string | null }
  | { op: 'SELLO_QUITAR'; id: string }
  | { op: 'CONTENEDOR'; indice: number; numero: string; choferNombre: string; placaCabezal: string; guia: string; lote: string }
  | { op: 'HACIENDA'; indice: number; nombre: string; guia: string; sacos: number | null }
  /** Destino que el custodio anota en el camino (2026-12-07): reemplaza al que tenía el viaje. */
  | { op: 'DESTINO'; ciudad: string; direccion: string }
  /** De dónde salen, cuando el viaje se creó sin lugar de salida: una dirección del cliente o una escrita. */
  | { op: 'SALIDA_LUGAR'; direccionId: number | null; direccion: string };

export interface Ubicacion {
  lat: number;
  lng: number;
  precisionM: number;
}

// ---- Enlace público de fotos ----

export interface FotoPublica {
  id: number;
  momento: MomentoFoto;
  puntoNombre?: string | null;
  etiqueta?: string | null;
  comentario?: string | null;
  tomadaEn: string;
  origen?: OrigenFoto | null;
}

export interface GuiaFotosPublica {
  numeroGuia: string;
  cliente: string | null;
  fechaHoraSalida: string | null;
  fechaHoraLlegada: string | null;
  expiraEn: string;
  fotos: FotoPublica[];
}
