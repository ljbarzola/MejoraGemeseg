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
  /** Categoría (y centro de costo y sustento) según el historial del proveedor, con el motivo. */
  sugerencia?: SugerenciaGasto;
  /** Gastos parecidos (mismo proveedor y total, fecha cercana, otro número): solo aviso. */
  posiblesDuplicados?: PosibleDuplicado[];
}

export interface SugerenciaGasto {
  categoria: string;
  centroCosto: string;
  sustento: string;
  motivo: string;
  n: number;
  origen?: 'HISTORIAL' | 'HABITUAL' | 'NINGUNA';
}
export interface PosibleDuplicado { id: number; numero: string; fechaEmision: string; total: number }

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

export const getSugerenciaProveedor = (proveedorId: number): Promise<SugerenciaGasto> =>
  api.get(`/contabilidad/proveedores/${proveedorId}/sugerencia`).then((r) => r.data);
export const getPosiblesDuplicados = (p: { proveedorId: number; total: number; fecha: string; numero?: string; excepto?: number }): Promise<PosibleDuplicado[]> =>
  api.get('/contabilidad/gastos/posible-duplicado', { params: p }).then((r) => r.data);

// ───────────── Carga en lote de comprobantes recibidos (2026-12-22) ─────────────

export type EstadoFilaLote = 'NUEVO' | 'DUPLICADO' | 'ERROR' | 'RETENCION' | 'NOTA_CREDITO' | 'IGNORADO' | 'OTRO_RUC';
export interface FilaLote {
  clave: string;
  archivo?: string;
  estado: EstadoFilaLote;
  tipo: string;
  tipoNombre: string;
  mensaje: string;
  numero: string;
  fechaEmision: string;
  contraparteIdentificacion: string;
  contraparteNombre: string;
  total: number;
  avisos: string[];
  gastoId?: number;
  factura?: {
    subtotales: VistaPreviaXml['subtotales'];
    iva: number;
    descripcion: string;
    proveedorExistente: { id: number; razonSocial: string } | null;
    proveedor: VistaPreviaXml['proveedor'];
    formaPago: FormaPagoGasto;
    fechaVencimiento: string | null;
    sugerencia: SugerenciaGasto;
    posiblesDuplicados: PosibleDuplicado[];
    emisorId: number | null;
    emisorNombre: string;
    ajena: boolean;
  };
  retencion?: {
    agente: { identificacion: string; razonSocial: string };
    facturas: { numero: string; renta: number; iva: number }[];
    totalRenta: number;
    totalIva: number;
    coincidencia: { id: number; numero: string; clienteNombre: string; total: number } | null;
  };
  notaCredito?: { numeroFacturaModificada: string; motivo: string; subtotal: number; iva: number; gastoRelacionado: { id: number } | null };
}
export interface ArchivoSriLeido {
  total: number;
  porTipo: Record<string, number>;
  cargables: number;
  ignorados: number;
  repetidas: number;
  invalidas: { fila: number; texto: string }[];
  cantidadInvalidas: number;
  sinClave: number;
  yaRegistradas: number;
  claves: { clave: string; tipo: string; fecha: string; rucEmisor: string; numero: string; razonSocial?: string; total?: number }[];
  tamanoLote: number;
}
export interface DecisionFilaLote { clave: string; categoria?: string; sustento?: string; centroCosto?: string; emisorId?: number | null; formaPago?: string }
export interface ResultadoFilaLote { clave: string; numero: string; estado: 'GUARDADO' | 'DUPLICADO' | 'ERROR' | 'ASOCIADA' | 'PENDIENTE'; mensaje: string; gastoId?: number }
export interface ComprobanteRecibido {
  id: number;
  tipo: string;
  numero: string;
  fechaEmision: string | null;
  contraparteIdentificacion: string;
  contraparteNombre: string;
  documentoRelacionado: string;
  subtotal: number;
  iva: number;
  total: number;
  estado: 'PENDIENTE' | 'ASOCIADA' | 'REVISADA';
  motivo: string;
  facturaId: number | null;
  facturaNumero: string | null;
  gastoId: number | null;
  gastoNumero: string | null;
  createdAt: string;
}

const LARGO = { timeout: 120000 };
export const leerArchivoSriLote = (archivo: File): Promise<ArchivoSriLeido> => {
  const fd = new FormData();
  fd.append('archivo', archivo);
  return api.post('/contabilidad/gastos-lote/leer-archivo', fd, MULTIPART).then((r) => r.data);
};
export const analizarClavesLote = (claves: string[], emisorId?: number | null): Promise<FilaLote[]> =>
  api.post('/contabilidad/gastos-lote/analizar-claves', { claves, emisorId: emisorId || undefined }, LARGO).then((r) => r.data);
export const analizarXmlLote = (archivos: File[], emisorId?: number | null): Promise<FilaLote[]> => {
  const fd = new FormData();
  archivos.forEach((a) => fd.append('archivos', a));
  if (emisorId) fd.append('emisorId', String(emisorId));
  return api.post('/contabilidad/gastos-lote/analizar-xml', fd, { ...MULTIPART, timeout: 120000 }).then((r) => r.data);
};
export const confirmarLote = (filas: DecisionFilaLote[]): Promise<ResultadoFilaLote[]> =>
  api.post('/contabilidad/gastos-lote/confirmar', { filas }, LARGO).then((r) => r.data);
export const getComprobantesRecibidos = (estado?: string): Promise<ComprobanteRecibido[]> =>
  api.get('/contabilidad/comprobantes-recibidos', { params: estado ? { estado } : {} }).then((r) => r.data);
export const reintentarComprobanteRecibido = (id: number): Promise<{ ok: boolean; mensaje: string }> =>
  api.post(`/contabilidad/comprobantes-recibidos/${id}/reintentar`).then((r) => r.data);
export const reabrirComprobanteRecibido = (id: number) => api.post(`/contabilidad/comprobantes-recibidos/${id}/reabrir`).then((r) => r.data as { ok: boolean });
export const marcarComprobanteRevisado = (id: number): Promise<{ ok: boolean }> =>
  api.post(`/contabilidad/comprobantes-recibidos/${id}/revisada`).then((r) => r.data);
