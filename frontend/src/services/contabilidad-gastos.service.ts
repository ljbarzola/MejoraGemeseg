import { api } from './auth.service';

// Lote 1 «Gastos y proveedores» de Contabilidad (2026-12-07): proveedores, gastos, cuentas por pagar y reportes.

export type TipoIdProveedor = 'RUC' | 'CEDULA' | 'PASAPORTE' | 'EXTERIOR';
export type FormaPagoGasto = 'CONTADO' | 'CREDITO';
export type EstadoPagoGasto = 'PAGADO' | 'VENCIDO' | 'PARCIAL' | 'PENDIENTE' | 'ANULADO';

export interface Proveedor {
  id: number;
  tipoIdentificacion: TipoIdProveedor;
  identificacion: string;
  razonSocial: string;
  nombreComercial: string;
  email: string;
  telefono: string;
  direccion: string;
  diasCredito: number | null;
  categoriaDefecto: string;
  activo: boolean;
  gastos?: number;
  totalGastado?: number;
  saldo?: number;
  vencido?: number;
  ultimoGasto?: string | null;
}
export type ProveedorForm = Partial<Omit<Proveedor, 'id' | 'gastos' | 'totalGastado' | 'saldo' | 'vencido' | 'ultimoGasto'>>;

export interface Catalogos {
  tiposComprobante: Record<string, string>;
  tiposConSerie: string[];
  tiposConAutorizacion: string[];
  sustentos: Record<string, string>;
  categorias: Record<string, string>;
  mediosPago: Record<string, string>;
  /** M-054: medios de transporte de un pasaje. */
  mediosTransporte?: Record<string, string>;
}

export interface PagoGasto {
  /** El pago está conciliado con un movimiento del banco: al deshacerlo, ese movimiento vuelve a pendiente. */
  conciliado?: boolean;
  id: number;
  fecha: string;
  monto: number;
  medio: string;
  referencia: string;
  banco: string;
  observaciones: string;
  automatico: boolean;
  /** Si el pago viene de una retención emitida (medio RETENCION): id de esa retención. */
  retencionId?: number | null;
}

export interface Gasto {
  id: number;
  proveedorId: number;
  proveedorNombre: string;
  proveedorIdentificacion: string;
  tipoComprobante: string;
  numero: string;
  autorizacion: string;
  fechaEmision: string;
  sustento: string;
  categoria: string;
  centroCosto: string;
  viajeRef?: string | null;
  medioTransporte?: string | null;
  descripcion: string;
  subtotal15: number;
  subtotal5: number;
  subtotal0: number;
  subtotalNoObjeto: number;
  subtotalExento: number;
  subtotal: number;
  iva: number;
  total: number;
  formaPago: FormaPagoGasto;
  fechaVencimiento: string | null;
  origen: 'MANUAL' | 'XML';
  estado: 'REGISTRADO' | 'ANULADO';
  anuladoMotivo: string | null;
  adjuntoNombre: string | null;
  adjuntoTipo: string | null;
  pagado: number;
  pagosManuales: number;
  /** Empresa del gasto (la elige quien lo registra; los pagos y retenciones la heredan). */
  emisorId?: number | null;
  emisorNombre?: string;
  /** Cuenta contable de la categoría del gasto según el plan de cuentas de su empresa (null si no tiene asignada). */
  cuentaCodigo?: string | null;
  cuentaNombre?: string | null;
  /** Suma de lo retenido al proveedor (pagos RETENCION); ya está descontado del saldo. */
  retenido?: number;
  /** Retención emitida vigente de este gasto. */
  retencion?: { id: number; numero: string; total: number } | null;
  saldo: number;
  estadoPago: EstadoPagoGasto;
  diasParaVencer: number | null;
  createdAt: string;
}
export interface GastoDetalle extends Gasto { pagos: PagoGasto[] }

export interface GastoForm {
  /** Empresa del gasto: obligatoria al crear; al editar no se cambia. */
  emisorId?: number | null;
  proveedorId?: number;
  tipoComprobante: string;
  numero: string;
  autorizacion: string;
  fechaEmision: string;
  sustento: string;
  categoria: string;
  centroCosto: string;
  viajeRef?: string | null;
  medioTransporte?: string | null;
  descripcion: string;
  subtotal15: number;
  subtotal5: number;
  subtotal0: number;
  subtotalNoObjeto: number;
  subtotalExento: number;
  iva: number;
  formaPago: FormaPagoGasto;
  fechaVencimiento?: string | null;
  medioPago?: string;
  fechaPago?: string;
  referenciaPago?: string;
  origen?: 'MANUAL' | 'XML';
}

export interface VistaPreviaXml {
  proveedor: { identificacion: string; razonSocial: string; nombreComercial: string; direccion: string };
  tipoComprobante: string;
  numero: string;
  autorizacion: string;
  fechaEmision: string;
  compradorIdentificacion: string;
  compradorRazonSocial: string;
  subtotales: { subtotal15: number; subtotal5: number; subtotal0: number; subtotalNoObjeto: number; subtotalExento: number };
  iva: number;
  importeTotal: number;
  descripcion: string;
  avisos: string[];
  proveedorExistente: { id: number; razonSocial: string } | null;
  categoriaSugerida: string;
  formaPagoSugerida: FormaPagoGasto;
  fechaVencimientoSugerida: string | null;
  duplicado: { id: number; fechaEmision: string } | null;
  /** Empresa cuyo RUC es el comprador del XML (si coincide con una); la pantalla la propone. */
  emisorSugeridoId?: number | null;
}

export interface CuentasPorPagar {
  hoy: string;
  totales: { total: number; documentos: number; proveedores: number; vencido: number; porVencer: number; venceEn7: number };
  tramos: { alDia: number; d1a30: number; d31a60: number; d61a90: number; mas90: number };
  proveedores: { proveedorId: number; proveedorNombre: string; proveedorIdentificacion: string; documentos: number; saldo: number; vencido: number; porVencer: number; venceProximo: string | null }[];
  documentos: Gasto[];
  /** Empresas incluidas en las cifras (según el filtro). */
  empresas?: string[];
}

interface Acum { gastos: number; subtotal: number; iva: number; total: number; saldo: number }
export interface ReporteGastos {
  periodo: { desde: string; hasta: string };
  totales: Acum;
  meses: (Acum & { mes: string })[];
  categorias: (Acum & { categoria: string; etiqueta: string })[];
  proveedores: (Acum & { proveedorId: number; proveedorNombre: string; proveedorIdentificacion: string })[];
  /** M-054: viáticos y pasajes por viaje y pasajes por medio de transporte (sin IVA). */
  viaticosPasajes?: {
    viajes: { viaje: string; gastos: number; viaticos: number; pasajes: number; total: number }[];
    mediosTransporte: { medio: string; etiqueta: string; gastos: number; total: number; promedio: number }[];
    totalViaticos: number;
    totalPasajes: number;
    sinViaje: number;
  };
  empresas?: string[];
  /** Cada gasto del periodo (sin anulados): lo usa el Dashboard para sumar el periodo exacto. */
  detalle?: { fechaEmision: string; total: number }[];
}
export interface ResultadoGestion {
  mes: string;
  facturas: number;
  facturado: number;
  notasCredito: number;
  ventasNetas: number;
  gastos: number;
  cantidadGastos: number;
  resultado: number;
  categorias: { categoria: string; etiqueta: string; subtotal: number }[];
}

// El cliente axios manda JSON por defecto: sin este encabezado serializa el FormData y el servidor no recibe el archivo.
const MULTIPART = { timeout: 60000, headers: { 'Content-Type': 'multipart/form-data' } };

export const getCatalogosGastos = (): Promise<Catalogos> => api.get('/contabilidad/gastos/catalogos').then((r) => r.data);

export const getProveedores = (): Promise<Proveedor[]> => api.get('/contabilidad/proveedores').then((r) => r.data);
export const crearProveedor = (dto: ProveedorForm): Promise<Proveedor> => api.post('/contabilidad/proveedores', dto).then((r) => r.data);
export const actualizarProveedor = (id: number, dto: ProveedorForm): Promise<Proveedor> =>
  api.patch(`/contabilidad/proveedores/${id}`, dto).then((r) => r.data);

export const getGastos = (params: { desde?: string; hasta?: string; proveedorId?: number }): Promise<Gasto[]> =>
  api.get('/contabilidad/gastos', { params }).then((r) => r.data);
export const getGasto = (id: number): Promise<GastoDetalle> => api.get(`/contabilidad/gastos/${id}`).then((r) => r.data);
export const crearGasto = (dto: GastoForm): Promise<GastoDetalle> => api.post('/contabilidad/gastos', dto).then((r) => r.data);
export const actualizarGasto = (id: number, dto: GastoForm): Promise<GastoDetalle> => api.patch(`/contabilidad/gastos/${id}`, dto).then((r) => r.data);
export const anularGasto = (id: number, motivo: string): Promise<GastoDetalle> =>
  api.post(`/contabilidad/gastos/${id}/anular`, { motivo }).then((r) => r.data);

export const subirAdjuntoGasto = (id: number, archivo: File): Promise<GastoDetalle> => {
  const fd = new FormData();
  fd.append('archivo', archivo);
  return api.post(`/contabilidad/gastos/${id}/adjunto`, fd, MULTIPART).then((r) => r.data);
};
export const getAdjuntoGasto = (id: number): Promise<Blob> =>
  api.get(`/contabilidad/gastos/${id}/adjunto`, { responseType: 'blob' }).then((r) => r.data);
export const quitarAdjuntoGasto = (id: number): Promise<GastoDetalle> => api.delete(`/contabilidad/gastos/${id}/adjunto`).then((r) => r.data);

export const vistaPreviaXml = (archivo: File, emisorId?: number | null): Promise<VistaPreviaXml> => {
  const fd = new FormData();
  fd.append('archivo', archivo);
  if (emisorId) fd.append('emisorId', String(emisorId));
  return api.post('/contabilidad/gastos/importar-xml', fd, MULTIPART).then((r) => r.data);
};

export const registrarPagoGasto = (id: number, dto: { fecha: string; monto: number; medio: string; referencia?: string; banco?: string; observaciones?: string }): Promise<GastoDetalle> =>
  api.post(`/contabilidad/gastos/${id}/pagos`, dto).then((r) => r.data);
export const deshacerPagoGasto = (pagoId: number): Promise<GastoDetalle> => api.delete(`/contabilidad/pagos-gasto/${pagoId}`).then((r) => r.data);

export const getCuentasPorPagar = (): Promise<CuentasPorPagar> => api.get('/contabilidad/gastos/por-pagar').then((r) => r.data);
export const getCuentasPorPagarExcel = (): Promise<Blob> =>
  api.get('/contabilidad/gastos/por-pagar/excel', { responseType: 'blob' }).then((r) => r.data);
export const getReporteGastos = (params: { desde: string; hasta: string }): Promise<ReporteGastos> =>
  api.get('/contabilidad/gastos/reporte', { params }).then((r) => r.data);
export const getReporteGastosExcel = (params: { desde: string; hasta: string }): Promise<Blob> =>
  api.get('/contabilidad/gastos/reporte/excel', { params, responseType: 'blob' }).then((r) => r.data);
export const getResultadoGestion = (mes: string): Promise<ResultadoGestion> =>
  api.get('/contabilidad/gastos/resultado', { params: { mes } }).then((r) => r.data);
