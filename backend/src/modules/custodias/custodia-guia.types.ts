/**
 * Forma del campo `Custodia.guia` (JSONB): la hoja de ruta digital (2026-11-24, Fase 1).
 * La copia del frontend vive en `frontend/src/types/custodiaGuia.ts`: si cambia una, cambia la otra.
 */
export type RefCustodio = 'custodio1' | 'custodio2' | 'custodio3' | 'custodio4';
export type ValorCampo = string | number | boolean | null;

export interface GuiaContenedor {
  numero: string;
  choferNombre: string;
  choferCedula: string;
  placaCabezal: string;
  guia: string;
  lote: string;
  cabina?: {
    custodio: RefCustodio | null;
    placa: string;
    tipoVehiculo: string;
  } | null;
  /** Campos de bloque CONTENEDOR (incluye los 5 sellos). */
  campos?: Record<string, ValorCampo>;
}

export interface GuiaHacienda {
  nombre: string;
  guia: string;
  sacos: number | null;
  campos?: Record<string, ValorCampo>;
}

/**
 * Un sello del viaje (2026-12-03). Los llena el custodio en el celular: hay de muchos tipos y no son fijos. Va en
 * `guia.sellos`. Un sello que la oficina ya había escrito en un campo-sello del contenedor (`etiquetas[..].esSello`)
 * no se copia aquí: se muestra como «por confirmar» y, cuando el custodio lo confirma, lo corrige o lo quita, se
 * guarda aquí con el MISMO `id` (`campo:<campoId>:<n.º de contenedor>`) y manda sobre el de la oficina.
 */
export interface GuiaSello {
  /** UUID que genera el celular, o `campo:<campoId>:<indice>` si viene de un campo-sello de la oficina. */
  id: string;
  /** Perno, Cable, Botella… o el texto libre de «Otro». */
  tipo: string;
  numero: string;
  /** Índice (desde 0) en `guia.contenedores`; null = del viaje en general. */
  contenedor: number | null;
  /** `clientUuid` de la foto del sello (momento SELLO), si el custodio la tomó. */
  fotoUuid: string | null;
  /** Solo si viene de un campo-sello de la oficina. */
  campoId?: string | null;
  /** Solo con `campoId`: el custodio quitó el sello de la oficina. */
  eliminado?: boolean;
  registradoPor?: string | null;
  registradoEn?: string | null;
  /** 'OFICINA' = lo escribió la oficina en el formulario del viaje; espera que el custodio lo confirme o corrija. */
  origen?: 'OFICINA';
  /** Solo con `origen`: lo que hizo el custodio con el sello de la oficina. */
  revision?: 'CONFIRMADO' | 'CORREGIDO';
}

/** Foto de un campo configurable al guardar, para que un viaje viejo se lea igual aunque se renombre u oculte. */
export interface GuiaEtiqueta {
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
  /** Supervisor del viaje (M-090): texto libre, hasta 120 caracteres; sale arriba en «Recursos asignados». */
  supervisor?: string;
  /** Ajuste de este viaje; null = usa el del cliente o el general. */
  firmaMomento?: 'SALIDA' | 'LLEGADA' | 'AMBOS' | null;
  /** Campos GENERALES configurables, clave = id del campo (texto). */
  campos?: Record<string, ValorCampo>;
  /** Máximo 4, solo si el tipo es PUERTO. */
  contenedores?: GuiaContenedor[];
  /** Solo HACIENDA. */
  furgon?: { placa: string; choferNombre: string; choferCedula: string } | null;
  /** Máximo 3, solo HACIENDA. */
  haciendas?: GuiaHacienda[];
  etiquetas?: Record<string, GuiaEtiqueta>;
  /** Sellos que registra el custodio en el celular (ver `GuiaSello`). */
  sellos?: GuiaSello[];
}

export const MAX_CONTENEDORES = 4;
export const MAX_HACIENDAS = 3;
/** Largo máximo del número de guía del cliente. */
export const MAX_GUIA_CLIENTE = 40;
/** Id con el que el celular del custodio edita el «N.º de guía del cliente» como si fuera un campo más de la guía. */
export const ID_GUIA_CLIENTE = -1;

/** Máximo de sellos por viaje y largo de sus textos. */
export const MAX_SELLOS = 40;
export const MAX_TIPO_SELLO = 40;
export const MAX_NUMERO_SELLO = 60;
