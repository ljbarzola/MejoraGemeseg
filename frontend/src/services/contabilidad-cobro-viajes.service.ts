import type { EntradaCustodia } from '../utils/cotizador/custodia';

/** Extra por viaje con concepto libre (cotizador de Contabilidad). */
export interface ExtraLibre { concepto: string; valor: number }
// Cobro de custodias en UN solo lugar: Contabilidad → Facturas → «Viajes por cobrar» (Fase 2, 2026-12-15).
// Archivo aparte a propósito (no toca contabilidad.service.ts).
import { api } from './auth.service';
import type { NovedadCobro } from './custodiaCobro.service';
import type { FacturaDetalle } from './contabilidad.service';
import type { CalculoPorQue } from '../utils/cotizador/porQuePrecio';

export type AvisoCobro = 'SIN_PRECIO' | 'SIN_FIRMA' | 'SIN_HORA_SOLICITADA';
export const TEXTO_AVISO: Record<AvisoCobro, string> = {
  SIN_PRECIO: 'Falta el precio',
  SIN_FIRMA: 'Falta la guía firmada',
  SIN_HORA_SOLICITADA: 'Sin hora solicitada',
};

/** Borrador de precio y de dónde sale. */
export interface Sugerencia {
  monto: number;
  origen: 'COTIZACION' | 'CLIENTE' | 'RUTA' | 'COTIZADOR';
  /** Frase completa: va a la bitácora y es el respaldo de la pantalla. */
  texto: string;
  /** Solo de una cotización: sus datos por separado (para agrupar sus líneas). */
  cotizacion?: {
    numero: string; fecha: string; descripcion: string; porDia?: { dias: number; tarifa: number };
    quoteId?: number; cliente?: string; oportunidad?: { id: number; titulo: string } | null;
    aviso?: string;
  };
  /** Solo del historial: la factura de la que sale el precio. */
  factura?: { numero: string; fecha: string; id?: number };
  /** Solo del historial: el viaje cuyo precio se toma. */
  viaje?: { id: number; numeroGuia: string };
  /** Parámetros del cotizador con que se calculó ese precio (se heredan al abrir el cotizador). */
  entrada?: EntradaCustodia;
  /** Extras por viaje con concepto libre que Contabilidad agregó en el cotizador (su suma va en «otros gastos»). */
  extrasLibres?: ExtraLibre[];
  /** Solo en pantalla: el cálculo hecho en el cotizador (completo y del viaje solo), para mostrar su desglose. */
  calculo?: { total: CalculoPorQue; viaje: CalculoPorQue | null };
  /** Solo del cotizador: lo que va como «adicionales» (segunda línea de la factura); monto = solo el viaje. */
  adicionales?: { monto: number; detalle: string };
  /** Solo del cálculo automático con el cotizador (viajes sin cotización): de dónde salen km y origen, y su desglose. */
  automatico?: {
    fuenteKm: string; origenFuente: string; notas?: Record<string, string>;
    conceptos: { clave: string; concepto: string; unidades: number; costoUnitario: number; total: number }[];
    imprevistosPct: number; imprevistos: number; costoDirecto: number; margenPct: number; utilidad: number;
    /** El mismo cálculo sin los adicionales (solo si hay adicionales). */
    viaje?: {
      conceptos: { clave: string; concepto: string; unidades: number; costoUnitario: number; total: number }[];
      imprevistosPct: number; imprevistos: number; costoDirecto: number; margenPct: number; utilidad: number; precioSinIva: number;
    };
  };
  /** Solo del cotizador: lo que se usó para calcular. */
  detalle?: string;
}

export interface ClienteFacturable { id: number; nombre: string; identificacion: string }

export interface FilaCobro {
  id: number;
  numeroGuia: string;
  tipo: string;
  cliente: string;
  /** Cliente del Directorio al que se factura; null = nombre suelto, hay que elegirlo o crearlo antes de facturar. */
  clienteFacturable: ClienteFacturable | null;
  fecha: string;
  origen: string;
  destino: string;
  contenedores: string;
  lotes: string;
  horaProgramada: string | null;
  salida: string | null;
  llegada: string | null;
  esperaHoras: number | null;
  esperaOrigen: 'ANOTADA' | 'CALCULADA' | null;
  kmExtra: number | null;
  novedades: NovedadCobro[];
  novedadesTexto: string;
  /** Novedades registradas después del último precio: Contabilidad aún no las revisó. */
  novedadesNuevas: number;
  delCampo?: { tipo: string; texto: string; ocurridoEn: string }[];
  observacionesOperaciones: string;
  firmada: boolean;
  firmaOrigen: 'DIGITAL' | 'OPERACIONES' | null;
  precioBase: number | null;
  precioExtras: number;
  extrasDetalle: string;
  total: number | null;
  notaConta: string;
  precioActualizadoEn: string | null;
  facturaId: number | null;
  facturaNumero: string | null;
  facturaEstado: string | null;
  emisorSugeridoId: number | null;
  emisorSugeridoNombre: string | null;
  avisos: AvisoCobro[];
  datosViaje?: { ciudadSalida: string; ciudadLlegada: string; custodios: number; chofer: boolean; placa: string; dias: number };
  sugerencias?: Sugerencia[];
  /** Sin borrador del cotizador: lo que falta para que la app lo calcule sola. */
  faltanCotizador?: string[];
  /** Con qué datos del cotizador se calculó el precio guardado (null si se escribió a mano). */
  cotizadorGuardado?: { entrada: EntradaCustodia; extrasLibres: ExtraLibre[]; precioSinIva: number | null } | null;
}

export interface CambioBitacora { id: number; userNombre: string; campo: string; anterior: string; nuevo: string; motivo: string; creadaEn: string }

export interface NuevoClienteFacturable {
  razonSocial: string;
  identificacion: string;
  tipoIdentificacion?: string;
  correo?: string;
  direccion?: string;
  telefono?: string;
}

export const getViajesPorCobrar = (p: { desde?: string; hasta?: string }) => api.get('/contabilidad/cobro-viajes', { params: p }).then((r) => r.data as FilaCobro[]);
export const guardarPreciosCobro = (d: { custodiaIds: number[]; precioBase?: number | null; precioExtras?: number | null; extrasDetalle?: string; notaConta?: string; motivo?: string; cotizador?: { entrada: EntradaCustodia; precioSinIva: number; extrasLibres?: ExtraLibre[] } }) =>
  api.put('/contabilidad/cobro-viajes/precios', d).then((r) => r.data as { ok: boolean; viajes: number });
export const getBitacoraCobro = (id: number) => api.get(`/contabilidad/cobro-viajes/${id}/bitacora`).then((r) => r.data as CambioBitacora[]);
export const descargarDetalleCobro = (formato: 'excel' | 'pdf', ids: number[]) =>
  api.get(`/contabilidad/cobro-viajes/${formato}`, { params: { ids: ids.join(',') }, responseType: 'blob' }).then((r) => r.data as Blob);
/** Vincula los viajes a un cliente del Directorio: uno que ya existe o uno nuevo creado aquí mismo. */
export const vincularClienteViajes = (d: { custodiaIds: number[]; salesClientId?: number; nuevo?: NuevoClienteFacturable }) =>
  api.put('/contabilidad/cobro-viajes/vincular-cliente', d).then((r) => r.data as { salesClientId: number; nombre: string; viajes: number; yaExistia?: boolean });
/** Crea la factura (borrador) con los precios puestos a cada viaje: una línea por tipo y valor, más los adicionales de cada viaje. */
export const facturarViajesCobrados = (d: { custodiaIds: number[]; emisorId: number | null }) =>
  api.post('/contabilidad/facturas/viajes', { ...d, usarHoja: true }).then((r) => r.data as FacturaDetalle);
