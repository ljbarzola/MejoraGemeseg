// Cobro de custodias en UN solo lugar: Contabilidad → Facturas → «Viajes por cobrar» (Fase 2, 2026-12-15).
// Archivo aparte a propósito (no toca contabilidad.service.ts).
import { api } from './auth.service';
import type { NovedadCobro } from './custodiaCobro.service';
import type { FacturaDetalle } from './contabilidad.service';

export type AvisoCobro = 'SIN_PRECIO' | 'SIN_FIRMA' | 'SIN_HORA_SOLICITADA';
export const TEXTO_AVISO: Record<AvisoCobro, string> = {
  SIN_PRECIO: 'Falta el precio',
  SIN_FIRMA: 'Falta la guía firmada',
  SIN_HORA_SOLICITADA: 'Sin hora solicitada',
};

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
export const guardarPreciosCobro = (d: { custodiaIds: number[]; precioBase?: number | null; precioExtras?: number | null; extrasDetalle?: string; notaConta?: string; motivo?: string }) =>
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
