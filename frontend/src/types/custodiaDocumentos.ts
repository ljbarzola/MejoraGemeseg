// Tipos de «Custodias · Fase D (D1)»: control de documentos (BASC/ISO), reporte de trazabilidad en PDF, envío al cliente
// de uno o varios documentos y envío automático al llegar (2026-12-03). Copia del contrato del servidor
// (backend/src/modules/custodias/custodias-documentos.util.ts, custodias-envio.service.ts y custodias-trazabilidad.*):
// si el servidor cambia una forma, cambia aquí también.
//
// Todas las fechas viajan como texto ISO 8601 (UTC), salvo `vigenteDesde` que es un día «aaaa-mm-dd».

export type TipoDocumentoCustodia = 'GUIA' | 'TRAZABILIDAD';

export const DOCUMENTOS_CUSTODIA: { tipo: TipoDocumentoCustodia; etiqueta: string }[] = [
  { tipo: 'GUIA', etiqueta: 'Guía de custodia' },
  { tipo: 'TRAZABILIDAD', etiqueta: 'Reporte de trazabilidad' },
];

// ───────────────────────────── Control de documentos (BASC/ISO) ─────────────────────────────

/**
 * Código del documento que sale en la cabecera del PDF: «Código: FOR-SC-119 · Versión 02 · Vigente desde 01/03/2026».
 * Solo se imprime si `mostrar` es true y hay algo escrito. Todo opcional; límites del servidor: `codigo` 40, `version` 20.
 */
export interface ControlDocumento {
  codigo: string;
  version: string;
  /** «aaaa-mm-dd» o null. */
  vigenteDesde: string | null;
  mostrar: boolean;
}

export type ControlDocumentos = Record<TipoDocumentoCustodia, ControlDocumento>;

/**
 * Campos NUEVOS de `GET /custodias/config` (los de siempre no cambian) y de `PUT /custodias/config` (todos opcionales;
 * en el PUT `controlDocumentos` puede traer solo el tipo que se edita y solo los campos que cambian).
 */
export interface ConfigDocumentosCustodia {
  controlDocumentos: ControlDocumentos;
  /** Al llegar el viaje (celular u oficina) el servidor envía solo los documentos al cliente. Por defecto true. */
  envioAutomaticoLlegada: boolean;
  /** Qué documentos van en el envío automático (al menos uno). Por defecto los dos. */
  documentosAutomaticos: TipoDocumentoCustodia[];
  /** Si el reporte automático lista también las marcaciones que no se hicieron. Por defecto false. */
  incluirNoRealizadasAutomatico: boolean;
}

// ───────────────────────────── Reporte de trazabilidad (PDF) ─────────────────────────────

/**
 * GET /custodias/:id/trazabilidad.pdf?incluirNoRealizadas=true|false   (OPERACIONES, ver)
 * Responde `application/pdf` (inline) con nombre `Trazabilidad_<GEM-xxxx>_<cliente>.pdf`. Sin JSON: se abre en otra
 * pestaña o se descarga. `incluirNoRealizadas` por defecto false.
 *
 * El PDF lleva: cabecera (logo de la empresa, título, código del documento, fecha y página X/Y), tres cifras (duración,
 * marcaciones cumplidas, # de pedido = `guia.numeroGuiaCliente`), detalle del servicio, recursos asignados, custodios,
 * bitácora de trayecto, anexo fotográfico (hasta 25 fotos con su hora y «Ver mapa») y una página con el mapa de las
 * marcaciones GPS (esquema vectorial + leyenda + enlace a OpenStreetMap).
 */
export interface OpcionesTrazabilidad {
  incluirNoRealizadas?: boolean;
}

// ───────────────────────────── Envío al cliente ─────────────────────────────

export type OrigenDestinatario = 'CLIENTE' | 'CONTACTO' | 'HISTORIAL';

/**
 * GET /custodias/:id/destinatarios   (OPERACIONES, ver)
 * Correos sugeridos para marcar con casilla en «Enviar al cliente». Sin repetidos (en minúsculas).
 */
export interface DestinatarioSugerido {
  correo: string;
  /** Nombre de la persona o del cliente. */
  nombre: string;
  /** Texto listo para la casilla: «Cliente · Inmobiliaria X», «Contacto · Ana Pérez (Bodega)», «Usado antes». */
  etiqueta: string;
  origen: OrigenDestinatario;
  /** El correo del cliente va marcado de entrada; el resto, desmarcado. */
  marcadoPorDefecto: boolean;
}

export interface DestinatariosCustodia {
  destinatarios: DestinatarioSugerido[];
  /** Copias que la empresa dejó en su configuración (van en «Cc» si se envía). */
  copia: string[];
  /** true = el entorno no es producción: solo se envía a las cuentas de prueba permitidas. */
  entornoDePruebas: boolean;
  /** Solo si `entornoDePruebas`: las únicas direcciones a las que se enviará. */
  permitidosEnPruebas: string[];
}

/**
 * POST /custodias/:id/enviar   (OPERACIONES, escribir). Sigue aceptando el cuerpo de siempre
 * `{ para, copia?, asunto, texto }` (= solo la guía). Campos nuevos:
 *  - `destinatarios`: los correos marcados por la oficina; si viene, manda sobre `para`. Hace falta uno de los dos.
 *  - `documentos`: qué se adjunta; por defecto `['GUIA']`.
 *  - `incluirNoRealizadas`: solo cuenta si `documentos` incluye `TRAZABILIDAD`; por defecto false.
 */
export interface EnviarDocumentosEnvio {
  para?: string[];
  destinatarios?: string[];
  copia?: string[];
  asunto: string;
  texto: string;
  documentos?: TipoDocumentoCustodia[];
  incluirNoRealizadas?: boolean;
}

/**
 * Cómo terminó un envío. Los envíos anteriores a la Fase D no traen `estado`: el servidor lo deduce de `ok`
 * (`ENVIADO` o `ERROR`).
 *  - ENVIADO: salió el correo.
 *  - ERROR: el correo falló.
 *  - SIN_DESTINATARIO: (solo automático) el cliente no tiene correo; la oficina recibe una notificación en la app.
 *  - OMITIDO_LOCAL: fuera de producción, ninguna dirección estaba en la lista de pruebas permitidas; no se envió nada.
 *  - PENDIENTE: el automático está en curso (o se cortó a medias; pasados 10 minutos se puede reintentar al llegar de nuevo).
 */
export type EstadoEnvio = 'ENVIADO' | 'ERROR' | 'SIN_DESTINATARIO' | 'OMITIDO_LOCAL' | 'PENDIENTE';

/** Cada fila de `GET /custodias/:id/envios`, de `GET /custodias/:id/envio` (`envios`) y la respuesta de POST /custodias/:id/enviar. */
export interface EnvioCustodia {
  id: number;
  custodiaId: number;
  para: string[];
  copia: string[];
  asunto: string;
  enviadoPor: number | null;
  /** «Envío automático» cuando lo mandó el servidor al llegar. */
  enviadoPorNombre: string | null;
  enviadoEn: string;
  ok: boolean;
  /** Mensaje corto para mostrar cuando `ok` es false; nunca texto técnico. */
  error: string | null;
  // Nuevos en la Fase D:
  estado: EstadoEnvio;
  automatico: boolean;
  documentos: TipoDocumentoCustodia[];
  incluirNoRealizadas: boolean;
  /** Si `ok`: aviso corto cuando alguna dirección se omitió por ser entorno de pruebas (no estaba permitida). */
  nota: string | null;
}
