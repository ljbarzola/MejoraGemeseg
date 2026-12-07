// Contrato del portal de clientes de Custodias (2026-12-04). Copia de lo que devuelve el servidor
// (backend/src/modules/custodias-portal/): si uno cambia, cambia el otro.
//
// REGLAS PARA EL FRONT
//  - El portal NO usa el JWT de la app ni su interceptor Axios: tiene su propia instancia y su propio token `cp_…`
//    (guardarlo aparte, p. ej. localStorage `portalCustodiasToken`). Un 401 en el portal manda a /portal/ingresar,
//    nunca a /login.
//  - Cabecera: `Authorization: Bearer <token>`. Las fotos y los PDF también la exigen: NO sirven en <img src> ni
//    en <a href>. Descárgalos con la instancia del portal como `responseType: 'blob'` y usa `URL.createObjectURL`.
//  - Base: `${VITE_API_URL}/portal-custodias`. Todos los mensajes de error vienen en `message` (texto corto en español).
//  - Lo que no es del cliente responde 404 «Viaje no encontrado.» (nunca 403). 429 = demasiados intentos.

// ───────────────────────────── Marca de la empresa ─────────────────────────────

/** Mismos campos que `Company` en el login de la app. `logoUrl` va CRUDO: pásalo por `resolveLogoUrl(logoUrl, slug)`. */
export interface EmpresaPortal {
  nombre: string;
  slug: string;
  logoUrl: string | null;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  bgColor: string;
  textColor: string;
}

// ───────────────────────────── Entrar y contraseña ─────────────────────────────

/** POST /portal-custodias/ingresar  (200; 401 «Correo o contraseña incorrectos.»; 429 tras 5 fallos en 15 min). */
export interface IngresarPortalRequest {
  email: string;
  password: string;
  /** Opcional: slug de la empresa (viene en `?empresa=` de los enlaces). Solo desempata si un correo existe en dos empresas. */
  empresa?: string;
}

export interface PerfilPortal {
  nombre: string;
  email: string;
  cliente: { id: number; nombre: string };
  empresa: EmpresaPortal;
}

/** Respuesta de `ingresar` y de `definir-contrasena` (en ambos la sesión ya queda abierta). */
export interface SesionPortal {
  token: string;
  /** ISO. La sesión se renueva sola con el uso (7 días desde el último uso, tope 30). */
  vence: string;
  perfil: PerfilPortal;
}

/** POST /portal-custodias/definir-contrasena/validar  — para pintar la pantalla del enlace del correo. Siempre 200. */
export interface ValidarEnlaceRequest {
  token: string;
}
export type ValidarEnlaceResponse =
  | { valido: false }
  | {
      valido: true;
      nombre: string;
      email: string;
      /** true = primera contraseña (invitación); false = restablecer. */
      esInvitacion: boolean;
      empresa: EmpresaPortal;
    };

/**
 * POST /portal-custodias/definir-contrasena  → SesionPortal. 400 con el motivo si la contraseña no sirve
 * («al menos 8 caracteres», «una letra y un número», «muy común»…) o «El enlace no es válido o ya venció…».
 * El enlace sirve UNA vez. Reglas: 8–128 caracteres, al menos una letra y un número, no una de las más comunes,
 * no contener la parte local de su correo.
 */
export interface DefinirContrasenaRequest {
  token: string;
  password: string;
}

/** POST /portal-custodias/olvide  → siempre 200 con el mismo mensaje, exista o no el correo. */
export interface OlvideRequest {
  email: string;
  empresa?: string;
}
export interface OlvideResponse {
  mensaje: string;
}

/** POST /portal-custodias/salir → { ok: true } (revoca la sesión). */
/** GET /portal-custodias/yo → PerfilPortal. */

// ───────────────────────────── Viajes ─────────────────────────────

export type EstadoViajePortal = 'LISTO_PARA_CUSTODIAR' | 'EN_CAMINO' | 'LLEGO';
export type TipoViajePortal = 'HACIENDA' | 'PUERTO' | 'VIP';

/** Una fila de «Mis viajes». */
export interface ViajePortalLista {
  id: number;
  numeroGuia: string;
  /** El número de guía o pedido del propio cliente, si la oficina lo anotó. */
  numeroGuiaCliente: string | null;
  tipo: TipoViajePortal | string;
  estado: EstadoViajePortal | string;
  /** ISO (UTC). Muéstralas en hora de Ecuador. */
  fechaHoraSalida: string | null;
  fechaHoraLlegada: string | null;
  origen: string;
  destino: string;
  /** «Guayaquil → Machala», o el nombre de la ruta; '' si no hay dato. */
  ruta: string;
  placa: string;
  /** Cantidad de fotos del recorrido. */
  fotos: number;
}

/**
 * GET /portal-custodias/viajes?estado=&desde=&hasta=&q=&pagina=&limite=
 *  - estado: LISTO_PARA_CUSTODIAR | EN_CAMINO | LLEGO (otro valor → 400).
 *  - desde / hasta: AAAA-MM-DD, días de Ecuador, sobre la fecha de salida; `hasta` incluye todo ese día.
 *  - q: busca en número de guía, guía del cliente y placa.
 *  - pagina (desde 1, def. 1) y limite (def. 50, máx. 200). Orden: salida más reciente primero (sin salida, arriba).
 */
export interface ViajesPortalQuery {
  estado?: EstadoViajePortal;
  desde?: string;
  hasta?: string;
  q?: string;
  pagina?: number;
  limite?: number;
}
export interface ViajesPortalResponse {
  total: number;
  pagina: number;
  limite: number;
  items: ViajePortalLista[];
}

export interface PersonalViajePortal {
  rol: 'chofer' | 'custodio1' | 'custodio2' | 'custodio3' | 'custodio4';
  /** «Chofer custodio», «Custodio 1»… */
  etiqueta: string;
  /** Solo el nombre: nunca cédula ni teléfono. */
  nombre: string;
}

/** Un hito del recorrido. Las observaciones internas no se incluyen. */
export interface HitoRecorridoPortal {
  tipo: 'SALIDA' | 'PUNTO' | 'LLEGADA' | 'NOVEDAD' | 'MARCACION' | string;
  /** «Salida», «Llegada», nombre del punto, «Marcación», «Tráfico», «Retén»… */
  etiqueta: string;
  en: string;
}

/**
 * GET /portal-custodias/viajes/:id. Sin cédulas, teléfonos, PIN, observaciones internas, costos, alertas ni datos del
 * celular. Es la fila de la lista MÁS lo siguiente.
 */
export interface ViajePortalDetalle extends ViajePortalLista {
  direccionSalida: string;
  direccionLlegada: string;
  ciudadSalida: string;
  ciudadLlegada: string;
  personal: PersonalViajePortal[];
  carga: {
    nombreHacienda: string | null;
    cantidadSacos: number | null;
    contenedores: { numero: string; placaCabezal: string; choferNombre: string; guia: string; lote: string }[];
    haciendas: { nombre: string; guia: string; sacos: number | null }[];
    furgon: { placa: string; choferNombre: string } | null;
    sellos: { tipo: string; numero: string; /** índice (desde 0) del contenedor, o null = del viaje */ contenedor: number | null }[];
  };
  /** La ruta planeada de la guía (`ruta` de la fila es solo el texto «Origen → Destino»). */
  rutaPlaneada: { nombre: string; puntos: string[] } | null;
  recorrido: HitoRecorridoPortal[];
}

// ───────────────────────────── En curso y mapa ─────────────────────────────

/**
 * GET /portal-custodias/en-curso. Solo viajes EN_CAMINO del cliente. Refrescable cada ~15–30 s (es solo lectura).
 */
export interface EnCursoPortalResponse {
  ahora: string;
  viajes: ViajeEnCursoPortal[];
}
export interface ViajeEnCursoPortal extends ViajePortalLista {
  /** Última posición conocida; null si el celular aún no envió ninguna. */
  ubicacion: { lat: number; lng: number; precisionM: number | null; tomadaEn: string } | null;
  ultimaMarcacionEn: string | null;
  /** Cuándo toca la próxima marcación; null si no hay seguimiento abierto. */
  proximaMarcacionEn: string | null;
}

export type ClasePuntoMapaPortal = 'INICIO' | 'AUTO' | 'MARCACION' | 'PARADA' | 'PUNTO' | 'NOVEDAD' | 'FIN';

export interface PuntoMapaPortal {
  clase: ClasePuntoMapaPortal;
  lat: number;
  lng: number;
  precisionM: number | null;
  /** ISO */
  en: string;
  etiqueta: string;
}

/**
 * GET /portal-custodias/viajes/:id/mapa. Es el mapa de la oficina SIN su lectura interna: no hay alertas, una marcación
 * tardía o con la carga alterada sale como «Marcación» normal y una parada no autorizada como «Parada».
 * `polilinea` ya está ordenada por hora: [lat, lng][].
 */
export interface MapaPortal {
  custodiaId: number;
  numeroGuia: string;
  estado: EstadoViajePortal | string;
  puntos: PuntoMapaPortal[];
  polilinea: [number, number][];
  /** Los puntos planeados de la ruta que tienen coordenadas. */
  rutaPuntos: { nombre: string; lat: number; lng: number }[];
}

// ───────────────────────────── Documentos y fotos ─────────────────────────────

// GET /portal-custodias/viajes/:id/guia.pdf            → application/pdf (blob)
// GET /portal-custodias/viajes/:id/trazabilidad.pdf    → application/pdf (blob; sin marcaciones no realizadas)
//   Generar cuesta: límite de 30 por 10 min por persona (429). Si falla: 500 «No se pudo generar el documento…».

export interface FotoPortal {
  id: number;
  /** SALIDA | PUNTO | LLEGADA | NOVEDAD | LIBRE | SELLO | MARCACION | CARGA */
  momento: string;
  puntoNombre: string | null;
  etiqueta: string | null;
  comentario: string | null;
  tomadaEn: string;
}
// GET /portal-custodias/viajes/:id/fotos                       → FotoPortal[] (más antigua primero)
// GET /portal-custodias/viajes/:id/fotos/:fotoId[?miniatura=1] → image/jpeg (blob)

// ───────────────────────────── Procedimientos ─────────────────────────────

/** GET /portal-custodias/procedimientos: los marcados «visible para clientes», sin archivar ni vencer. Son de la empresa. */
export interface ProcedimientoPortal {
  id: number;
  titulo: string;
  categoria: string;
  descripcion: string | null;
  texto: string | null;
  tieneArchivo: boolean;
  archivoNombre: string | null;
  /** MIME */
  archivoTipo: string | null;
  archivoTamano: number | null;
  /** AAAA-MM-DD o null */
  venceEl: string | null;
  version: number;
  actualizadoEn: string;
}
// GET /portal-custodias/procedimientos/:id/archivo → el archivo (blob), con su Content-Type.

// ───────────────────────────── API de la oficina (Custodias › Clientes) ─────────────────────────────
// Va con el JWT normal de la app (permisos de OPERACIONES: ver para listar, escribir para el resto).

export type EstadoAccesoPortal = 'PENDIENTE' | 'ACTIVO' | 'DESACTIVADO';

/** Nunca lleva contraseña, hashes ni el enlace. */
export interface AccesoPortal {
  id: number;
  salesClientId: number;
  nombre: string;
  email: string;
  /** PENDIENTE: aún no creó su contraseña. ACTIVO: puede entrar. DESACTIVADO: no entra. */
  estado: EstadoAccesoPortal;
  /** Hasta cuándo vale el último enlace enviado (ISO) o null. */
  enlaceVence: string | null;
  enlaceVencido: boolean;
  ultimoIngresoEn: string | null;
  creadoEn: string;
  desactivadoEn: string | null;
}

/** GET /custodias-clientes/:salesClientId/accesos → AccesoPortal[] */

/** POST /custodias-clientes/:salesClientId/accesos  (400 si el correo ya tiene acceso o no es válido; máx. 20 por cliente). */
export interface CrearAccesoPortalRequest {
  nombre: string;
  email: string;
}

/**
 * Respuesta de crear y de reenviar. `enlace` solo viaja aquí (no se guarda en claro): muéstralo en la ventana con botón
 * «Copiar» para que la oficina lo mande por WhatsApp si `correoEnviado` es false. Vale 72 h (invitación) o 2 h
 * (restablecer a quien ya tenía contraseña). Fuera de producción el correo solo sale a las cuentas de prueba
 * permitidas: allí `correoEnviado` será false con `correoMensaje` explicándolo.
 */
export interface ResultadoEnlaceAccesoPortal {
  acceso: AccesoPortal;
  enlace: string;
  correoEnviado: boolean;
  /** Texto corto para mostrar cuando no se envió; null si se envió. */
  correoMensaje: string | null;
}

// POST /custodias-clientes/:salesClientId/accesos/:accesoId/reenviar    → ResultadoEnlaceAccesoPortal (el enlace anterior deja de valer; 400 si está desactivado)
// POST /custodias-clientes/:salesClientId/accesos/:accesoId/desactivar  → AccesoPortal (cierra sus sesiones al instante)
// POST /custodias-clientes/:salesClientId/accesos/:accesoId/activar     → AccesoPortal (si seguía PENDIENTE, usar «reenviar» para darle enlace nuevo)
