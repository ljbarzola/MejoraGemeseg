// Tipos de la guía digital de la custodia (Fase 1). Es copia del contrato del servidor
// (backend/src/modules/custodias/custodia-guia.types.ts): si uno cambia, cambia el otro.

import type { ConfigSeguimiento } from './custodiaSeguimiento';
import type { ConfigDocumentosCustodia, EnvioCustodia } from './custodiaDocumentos';

export type RefCustodio = 'custodio1' | 'custodio2' | 'custodio3' | 'custodio4';
export type ValorCampo = string | number | boolean | null;
export type MomentoFirma = 'SALIDA' | 'LLEGADA' | 'AMBOS';
/** Lo que vale para un viaje ya resuelto: un momento o «sin firma». */
export type MomentoFirmaEfectivo = MomentoFirma | 'NINGUNA';
/** Lo que se configura para un tipo de servicio: un momento, sin firma o «GENERAL» (como el acuerdo general). */
export type FirmaTipoValor = MomentoFirmaEfectivo | 'GENERAL';
export type TipoFirma = 'HACIENDA' | 'PUERTO' | 'VIP';
export type FirmaPorTipo = Record<TipoFirma, FirmaTipoValor>;

export interface GuiaContenedor {
  numero: string;
  choferNombre: string;
  choferCedula: string;
  placaCabezal: string;
  guia: string;
  lote: string;
  cabina?: { custodio: RefCustodio | null; placa: string; tipoVehiculo: string } | null;
  /** Campos del bloque CONTENEDOR (incluye los sellos); la clave es el id del campo. */
  campos?: Record<string, ValorCampo>;
}

export interface GuiaFurgon {
  placa: string;
  choferNombre: string;
  choferCedula: string;
}

export interface GuiaHacienda {
  nombre: string;
  guia: string;
  sacos: number | null;
  campos?: Record<string, ValorCampo>;
}

export type EstadoSello = 'POR_CONFIRMAR' | 'CONFIRMADO' | 'CORREGIDO' | 'CUSTODIO';

/**
 * Un sello del viaje tal como se ve en el celular y en el detalle: los que la oficina escribió en un campo-sello
 * (por confirmar) y los que registró el custodio, ya juntos (el servidor los une: `custodias-sellos.util.ts`).
 */
export interface SelloGuia {
  id: string;
  tipo: string;
  numero: string;
  /** Índice (desde 0) en `contenedores`; null = del viaje en general. */
  contenedor: number | null;
  /** `clientUuid` de la foto del sello, si la hay. */
  fotoUuid: string | null;
  estado: EstadoSello;
  registradoPor?: string | null;
}

export interface EtiquetaCampo {
  nombre: string;
  tipo: string;
  bloque: string;
  enPdf: boolean;
  esSello: boolean;
  orden: number;
}

export interface GuiaCustodia {
  /** Número de guía o pedido del propio cliente (texto libre, hasta 40 caracteres); aparte del número automático. */
  numeroGuiaCliente?: string;
  contactoSitio?: { nombre: string; telefono: string } | null;
  /** Supervisor del viaje (M-090): texto libre; sale arriba en «Recursos asignados». */
  supervisor?: string;
  /** Ajuste de este viaje; null = usa el del cliente o el general. */
  firmaMomento?: MomentoFirma | null;
  campos?: Record<string, ValorCampo>;
  contenedores?: GuiaContenedor[];
  furgon?: GuiaFurgon | null;
  haciendas?: GuiaHacienda[];
  /** Foto de los campos usados al guardar: así un viaje viejo se lee igual aunque se renombre u oculte un campo. */
  etiquetas?: Record<string, EtiquetaCampo>;
  /** Solo en la vista del celular: los sellos ya juntos (ver `SelloGuia`). En el detalle de la oficina vienen aparte, en `/custodias/:id/campo`. */
  sellos?: SelloGuia[];
}

// ---- Configuración de Custodias ----

export type TipoServicioCampo = 'PUERTO' | 'HACIENDA' | 'VIP' | 'TODOS';
export type BloqueCampo = 'GENERAL' | 'CONTENEDOR' | 'HACIENDA';
export type TipoDatoCampo = 'TEXTO' | 'NUMERO' | 'FECHA' | 'LISTA' | 'SI_NO';

export interface CampoGuia {
  id: number;
  tipoServicio: TipoServicioCampo;
  bloque: BloqueCampo;
  nombre: string;
  tipo: TipoDatoCampo;
  opciones: string[];
  obligatorio: boolean;
  /** AMBOS: lo llenan y corrigen la oficina y el custodio (por ejemplo, los datos de la guía del cliente). */
  llenaQuien: 'OFICINA' | 'CUSTODIO' | 'AMBOS';
  orden: number;
  enPdf: boolean;
  esSello: boolean;
  activo: boolean;
}

export type CampoGuiaForm = Omit<CampoGuia, 'id' | 'orden' | 'esSello' | 'activo'>;

export interface RutaPunto {
  id?: number;
  orden?: number;
  nombre: string;
  minutosDesdeAnterior: number;
  /** Coordenadas opcionales del punto («Ubicar en el mapa»): o están las dos o ninguna. */
  lat?: number | null;
  lng?: number | null;
}

export interface RutaCustodia {
  id: number;
  nombre: string;
  origen: string;
  destino: string;
  activo: boolean;
  minutosTotal: number;
  puntos: Array<RutaPunto & { id: number; orden: number }>;
}

export interface FirmaPorCliente {
  salesClientId: number;
  cliente: string;
  firmaMomento: MomentoFirma;
}

/** Una foto que se pide al custodio al salir o al llegar. */
export interface FotoPedidaConfig {
  nombre: string;
  obligatoria: boolean;
  varias: boolean;
}

export type TipoServicioFotos = 'PUERTO' | 'HACIENDA' | 'VIP';
export type MomentoFotosPedidas = 'SALIDA' | 'LLEGADA';
export type FotosPedidasConfig = Record<TipoServicioFotos, Record<MomentoFotosPedidas, FotoPedidaConfig[]>>;

export const MAX_FOTOS_PEDIDAS = 8;
export const MAX_NOMBRE_FOTO_PEDIDA = 40;

export interface ConfigCustodias extends ConfigSeguimiento, ConfigDocumentosCustodia {
  firmaMomento: MomentoFirma;
  firmaObligatoria: boolean;
  correoCopias: string[];
  correoAsunto: string;
  correoTexto: string;
  telefonoOperaciones: string | null;
  /** Fotos que se piden al custodio, por tipo de servicio y momento. */
  fotosPedidas?: FotosPedidasConfig;
  /** Cuándo firma el cliente según el tipo de servicio (viaje > cliente > tipo > general). */
  firmaPorTipo?: FirmaPorTipo;
  /** Tipos de sello que ofrece el celular (sin «Otro», que siempre se ofrece al final con texto libre). */
  tiposSello?: string[];
  /** M-087: horas antes de la salida desde las que el celular del custodio ve la ruta, el contenedor y la hora (0 = siempre; por defecto 2). */
  horasDetalleCampo: number;
  firmasPorCliente: FirmaPorCliente[];
}

export interface ContactoCliente {
  id: number;
  name: string;
  role?: string | null;
  emails: string[];
  phones: string[];
}

export interface ClienteDirectorio {
  id: number;
  name: string;
  ruc?: string | null;
  email?: string | null;
  phone?: string | null;
  contactos: ContactoCliente[];
}

export interface CorreoSugerido {
  nombre: string;
  correo: string;
  origen: 'CLIENTE' | 'CONTACTO';
}

/** Cada envío al cliente del historial (Fase D: con estado, documentos y si fue automático). */
export type EnvioGuia = EnvioCustodia;

export interface DatosEnvio {
  sugeridos: CorreoSugerido[];
  copia: string[];
  asunto: string;
  texto: string;
  envios: EnvioGuia[];
}

export const MOMENTOS_FIRMA: { valor: MomentoFirma; etiqueta: string }[] = [
  { valor: 'SALIDA', etiqueta: 'Al salir' },
  { valor: 'LLEGADA', etiqueta: 'Al llegar' },
  { valor: 'AMBOS', etiqueta: 'En los dos momentos' },
];

/** Las opciones de la firma por tipo de servicio: los tres momentos, «sin firma» y «como el acuerdo general». */
export const MOMENTOS_FIRMA_TIPO: { valor: FirmaTipoValor; etiqueta: string }[] = [
  ...MOMENTOS_FIRMA,
  { valor: 'NINGUNA', etiqueta: 'Sin firma' },
  { valor: 'GENERAL', etiqueta: 'Como el acuerdo general' },
];

export const TIPOS_FIRMA: { valor: TipoFirma; etiqueta: string }[] = [
  { valor: 'HACIENDA', etiqueta: 'Hacienda' },
  { valor: 'PUERTO', etiqueta: 'Contenedores' },
  { valor: 'VIP', etiqueta: 'VIP' },
];

/** De entrada: Hacienda firma al llegar, Contenedores no lleva firma y VIP sigue el acuerdo general. */
export const FIRMA_POR_TIPO_DEFECTO: FirmaPorTipo = { HACIENDA: 'LLEGADA', PUERTO: 'NINGUNA', VIP: 'GENERAL' };

export const etiquetaMomento = (m?: string | null): string =>
  MOMENTOS_FIRMA_TIPO.find((x) => x.valor === m)?.etiqueta ?? '—';

/** Los tipos de sello de entrada (copia de `TIPOS_SELLO_DEFECTO` del servidor, por si el celular tiene un viaje guardado de antes). */
export const TIPOS_SELLO_DEFECTO = ['Perno', 'Cable', 'Botella', 'Etiqueta / adhesivo', 'Candado'];
export const MAX_SELLOS = 40;
export const MAX_TIPO_SELLO = 40;
export const MAX_NUMERO_SELLO = 60;

export const MAX_CONTENEDORES = 4;
/** Id con el que el celular edita el «N.º de guía del cliente» como un campo más (copia del servidor). */
export const ID_GUIA_CLIENTE = -1;
export const MAX_HACIENDAS = 3;
/** Largo máximo del número de guía del cliente. */
export const MAX_GUIA_CLIENTE = 40;
