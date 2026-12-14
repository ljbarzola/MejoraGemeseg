import { api } from './auth.service';

// Etapa 2 de Contabilidad (2026-12-07): retenciones EMITIDAS a proveedores (las que la empresa hace al pagarles) y sus códigos.

export type ImpuestoRetencion = 'RENTA' | 'IVA';
export type EstadoRetencion = 'EMITIDA' | 'ANULADA';

export interface CodigoRetencion {
  id: number;
  impuesto: ImpuestoRetencion;
  codigo: string;
  descripcion: string;
  porcentaje: number;
  activo: boolean;
  orden: number;
}

/** Numeración de retenciones de UNA empresa: vive en la empresa (Configuración → Empresas), no en Retenciones. */
export interface SerieRetencion { emisorId: number; emisorNombre: string; establecimiento: string; puntoEmision: string; siguiente: number }
export interface ConfigRetenciones { series: SerieRetencion[]; codigos: CodigoRetencion[] }

export interface RetencionResumen {
  id: number;
  numero: string;
  /** Empresa que emitió la retención (la del gasto). */
  emisorId?: number | null;
  emisorNombre?: string;
  fecha: string;
  estado: EstadoRetencion;
  gastoId: number;
  gastoNumero: string;
  proveedorId: number;
  proveedorNombre: string;
  proveedorIdentificacion: string;
  totalRenta: number;
  totalIva: number;
  total: number;
  autorizacion: string;
  /** Texto corto de lo retenido, p. ej. «312 2% · IVA 30%». */
  codigos: string;
}

export interface LineaRetencion { impuesto: ImpuestoRetencion; codigo: string; descripcion: string; base: number; porcentaje: number; valor: number }

export interface Retencion extends RetencionResumen {
  lineas: LineaRetencion[];
  anuladoMotivo: string | null;
  gasto: { fechaEmision: string; tipoComprobante: string; subtotal: number; iva: number; total: number };
  ejercicioFiscal: string;
  /** Solo al emitir: avisos que no bloquean (p. ej. fuera de los 5 días de la ley). */
  avisos?: string[];
}

export interface PropuestaRetencion {
  gasto: {
    id: number; numero: string; fechaEmision: string; proveedorNombre: string; proveedorIdentificacion: string;
    tipoComprobante: string; subtotal: number; iva: number; total: number; saldo: number;
  };
  baseRenta: number;
  baseIva: number;
  codigos: CodigoRetencion[];
  emisorId?: number | null;
  emisorNombre?: string;
  /** Serie de la empresa del gasto (cada empresa numera con la suya). */
  serie: SerieRetencion;
  siguienteNumero: string;
  retencionVigente: RetencionResumen | null;
  puedeRetener: boolean;
  motivo: string | null;
}

export interface EmitirRetencionDto { fecha: string; autorizacion?: string; lineas: { codigoId: number; base: number }[] }

const R = '/contabilidad/retenciones-emitidas';

export const getConfigRetenciones = (): Promise<ConfigRetenciones> => api.get(`${R}/config`).then((r) => r.data);
export const crearCodigoRetencion = (dto: { impuesto: ImpuestoRetencion; codigo: string; descripcion: string; porcentaje: number }): Promise<CodigoRetencion> =>
  api.post(`${R}/codigos`, dto).then((r) => r.data);
export const actualizarCodigoRetencion = (id: number, dto: { descripcion?: string; porcentaje?: number; activo?: boolean }): Promise<CodigoRetencion> =>
  api.patch(`${R}/codigos/${id}`, dto).then((r) => r.data);

export const getPropuestaRetencion = (gastoId: number): Promise<PropuestaRetencion> =>
  api.get(`/contabilidad/gastos/${gastoId}/retencion/propuesta`).then((r) => r.data);
export const emitirRetencion = (gastoId: number, dto: EmitirRetencionDto): Promise<Retencion> =>
  api.post(`/contabilidad/gastos/${gastoId}/retencion`, dto).then((r) => r.data);

export const getRetencionesEmitidas = (params: { desde?: string; hasta?: string }): Promise<RetencionResumen[]> =>
  api.get(R, { params }).then((r) => r.data);
export const getRetencionEmitida = (id: number): Promise<Retencion> => api.get(`${R}/${id}`).then((r) => r.data);
export const getRetencionEmitidaPdf = (id: number): Promise<Blob> => api.get(`${R}/${id}/pdf`, { responseType: 'blob' }).then((r) => r.data);
export const anularRetencionEmitida = (id: number, motivo: string): Promise<Retencion> => api.post(`${R}/${id}/anular`, { motivo }).then((r) => r.data);
export const actualizarAutorizacionRetencion = (id: number, autorizacion: string): Promise<Retencion> =>
  api.patch(`${R}/${id}`, { autorizacion }).then((r) => r.data);
