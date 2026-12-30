import type { SalesClientFieldOption } from './ventas.service';
import { api } from './auth.service';

// Contabilidad (2026-11-16): el dinero de las custodias (tarifas, nómina, ganancias por cédula).
export interface TarifaHistorial {
  id: number;
  tipo: string;
  valorPorPersona: number;
  vigenteDesde: string;
  creadaEn: string;
  /** Ya está en vigor (su día de inicio es hoy o pasó). */
  rige: boolean;
}

export interface TarifasRespuesta {
  hoy: string;
  personasPorViaje: number;
  /** Tarifa vigente HOY de cada tipo; null = sin definir. */
  vigentes: Record<string, number | null>;
  historial: TarifaHistorial[];
}

export const getContabilidadDashboard = (params?: { mes?: string; desde?: string; hasta?: string; tipo?: string; cliente?: string; sector?: string; tipoNegocio?: string }) =>
  api.get('/contabilidad/dashboard', { params }).then((r) => r.data);

export const getTarifas = (): Promise<TarifasRespuesta> =>
  api.get('/contabilidad/tarifas').then((r) => r.data);
export const crearTarifa = (data: { tipo: string; valorPorPersona: number; vigenteDesde: string }): Promise<TarifasRespuesta> =>
  api.post('/contabilidad/tarifas', data).then((r) => r.data);
export const actualizarTarifa = (id: number, data: { valorPorPersona: number; vigenteDesde: string }): Promise<TarifasRespuesta> =>
  api.patch(`/contabilidad/tarifas/${id}`, data).then((r) => r.data);
export const eliminarTarifa = (id: number): Promise<TarifasRespuesta> =>
  api.delete(`/contabilidad/tarifas/${id}`).then((r) => r.data);

/** Un pago es lo que cobra UNA persona por UN viaje que llegó a su destino. */
export interface Pago {
  /** El pago está conciliado con el banco (ver Conciliación bancaria). */
  conciliado?: boolean;
  id: string;
  /** Fecha del viaje (salida o, sin hora de salida, registro). */
  fecha: string;
  numeroGuia: string;
  tipo: string;
  rol: string;
  persona: string;
  cedula: string;
  cliente: string;
  placa: string;
  /** Lo de la tarifa. */
  monto: number;
  /** Extras menos descuentos ligados a este viaje y esta persona. */
  ajuste: number;
  /** Tarifa + ajuste. */
  total: number;
  custodiaId: number;
  sinTarifa: boolean;
  /** Día (YYYY-MM-DD) con el que se busca la tarifa del viaje. */
  diaViaje: string;
  /** Si no hay tarifa: desde qué día existe la primera de este tipo (null = este tipo no tiene ninguna). */
  tarifaDesde: string | null;
  /** Ya se registró como pagado; en ese caso monto, ajuste y total son los que se congelaron. */
  pagado: boolean;
  pagoId: number | null;
  /** Día del pago (YYYY-MM-DD). */
  pagadoEn: string | null;
  referencia: string | null;
  /** Empresa a la que se pagó; si aún no se paga, la sugerida por la línea de servicio del cliente; null = «Por asignar». */
  emisorId: number | null;
  emisorNombre: string | null;
  /** true = la empresa es solo una sugerencia (se confirma al registrar el pago). */
  empresaSugerida?: boolean;
}

/** Extra (suma) o descuento (resta) a una persona al liquidar, ligado a un viaje o suelto en una fecha. */
export interface Ajuste {
  id: number;
  tipo: 'EXTRA' | 'DESCUENTO';
  cedula: string;
  persona: string;
  /** Día (YYYY-MM-DD). */
  fecha: string;
  /** Siempre positivo; el signo lo da el tipo. */
  monto: number;
  firmado: number;
  concepto: string;
  custodiaId: number | null;
  numeroGuia: string | null;
  /** Empresa a la que pertenece el ajuste. */
  emisorId: number | null;
  emisorNombre: string | null;
}
export interface AjusteForm {
  tipo: string;
  persona: string;
  cedula: string;
  fecha?: string;
  monto: number;
  concepto: string;
  custodiaId?: number | null;
  /** Empresa (obligatoria al crear; al editar, si falta se conserva la de antes). */
  emisorId?: number | null;
}

export const getAjustes = (): Promise<{ ajustes: Ajuste[] }> => api.get('/contabilidad/ajustes').then((r) => r.data);
export const crearAjuste = (data: AjusteForm) => api.post('/contabilidad/ajustes', data).then((r) => r.data);
export const actualizarAjuste = (id: number, data: AjusteForm) => api.patch(`/contabilidad/ajustes/${id}`, data).then((r) => r.data);
export const eliminarAjuste = (id: number) => api.delete(`/contabilidad/ajustes/${id}`).then((r) => r.data);

export const getPagos = (): Promise<{ pagos: Pago[]; tarifasHoy: Record<string, number | null> }> =>
  api.get('/contabilidad/pagos').then((r) => r.data);

/** Registrar como pagados (con día y referencia), corregir el registro y deshacerlo. */
export const registrarPagos = (data: { items: { custodiaId: number; rol: string }[]; fecha?: string; referencia?: string; /** Empresa que paga (obligatoria). */ emisorId: number }): Promise<{ registrados: number; yaPagados: number }> =>
  api.post('/contabilidad/pagos/registrar', data).then((r) => r.data);
export const editarPagoRegistrado = (id: number, data: { fecha: string; referencia?: string }) =>
  api.patch(`/contabilidad/pagos/registrados/${id}`, data).then((r) => r.data);
export const deshacerPagos = (ids: number[]): Promise<{ deshechos: number }> =>
  api.post('/contabilidad/pagos/deshacer', { ids }).then((r) => r.data);

/** Matriz cronológica (sin `cedula`) o rol de pago de una persona (con `cedula`) de un período, en PDF o en Excel. */
export const getNominaArchivo = (
  formato: 'pdf' | 'excel',
  params: { fechaInicio: string; fechaFin: string; cedula?: string; /** Para quien no tiene cédula: su nombre. */ persona?: string; documento?: 'resumen' | 'persona' | 'detalle' | 'cronologica' },
  /** Para cancelar una vista previa que ya no sirve (la persona cambió las opciones). */
  signal?: AbortSignal,
): Promise<Blob> =>
  api.get(`/contabilidad/nomina/${formato}`, { params, responseType: 'blob', signal }).then((r) => r.data);

// ── Facturación propia (Fase 1: facturas INTERNAS, sin validez tributaria) ──────────────────────────────────
export type FacturaEstado = 'BORRADOR' | 'EMITIDA' | 'ANULADA';
export type FacturaEstadoCobro = 'PENDIENTE' | 'PARCIAL' | 'COBRADA' | 'ACREDITADA' | 'VENCIDA';
export type FacturaTipoId = 'CEDULA' | 'RUC' | 'PASAPORTE' | 'EXTERIOR' | 'CONSUMIDOR_FINAL';
export type CobroForma = 'TRANSFERENCIA' | 'CHEQUE' | 'EFECTIVO' | 'RETENCION' | 'TARJETA' | 'DEBITO' | 'OTRO';
export type DescuentoTipo = 'none' | 'percent' | 'fixed';

export interface Factura {
  id: number;
  /** Empresa que factura (cada una con su RUC y su numeración). */
  emisorId: number | null;
  emisorNombre: string | null;
  numero: string | null;
  estado: FacturaEstado;
  origen: 'OPORTUNIDAD' | 'MANUAL' | 'CONTRATO' | 'VIAJES';
  fechaEmision: string;
  fechaVencimiento: string | null;
  salesClientId: number | null;
  opportunityId: number | null;
  agreementId?: number | null;
  periodo?: string | null;
  /** Orden de Contratación Pública y mes que cubre la factura (por ids). */
  cpContratoId?: number | null;
  cpMes?: string | null;
  /** Resultado del último envío por correo: ENVIADO, ERROR o null si nunca se envió. */
  ultimoEnvio?: 'ENVIADO' | 'ERROR' | null;
  quoteId: number | null;
  clienteTipoId: FacturaTipoId;
  clienteIdentificacion: string;
  clienteNombre: string;
  clienteEmail: string | null;
  subtotalBruto: number;
  descuento: number;
  baseImponible: number;
  iva: number;
  total: number;
  cobrado: number;
  /** Suma de las notas de crédito emitidas sobre la factura. */
  acreditado?: number;
  saldo: number;
  estadoCobro: FacturaEstadoCobro | null;
  diasVencida: number | null;
  createdAt: string;
  emitidaAt: string | null;
  anuladaMotivo: string | null;
}

export interface FacturaLinea {
  id?: number;
  orden?: number;
  codigo: string | null;
  descripcion: string;
  cantidad: number;
  precioUnitario: number;
  ivaPct: number;
  total?: number;
}

export interface FacturaCobro {
  conciliado?: boolean;
  id: number;
  fecha: string;
  monto: number;
  forma: CobroForma;
  referencia: string | null;
  banco: string | null;
  observaciones: string | null;
  createdAt: string;
}

export interface FacturaDetalle extends Factura {
  clienteDireccion: string | null;
  clienteTelefono: string | null;
  observaciones: string | null;
  descuentoTipo: DescuentoTipo;
  descuentoValor: number;
  lineas: (FacturaLinea & { id: number; orden: number; total: number })[];
  cobros: FacturaCobro[];
  notasCredito?: FacturaNotaCredito[];
  retenciones?: FacturaRetencion[];
  /** Guías de los viajes de custodia que esta factura cobra. */
  viajes?: { custodiaId: number; numeroGuia: string }[];
}

export interface FacturaNotaCredito {
  id: number;
  numero: string;
  fecha: string;
  motivo: string;
  baseImponible: number;
  iva: number;
  total: number;
}
export interface FacturaRetencion {
  cobroId: number;
  numeroComprobante: string;
  ivaValor: number;
  rentaValor: number;
  total: number;
}

export interface FacturaForm {
  salesClientId?: number | null;
  /** Oportunidad ganada de la que sale esta factura (la que se crea a mano porque no tiene cotización). */
  opportunityId?: number | null;
  clienteTipoId: FacturaTipoId;
  clienteIdentificacion: string;
  clienteNombre: string;
  clienteDireccion?: string;
  clienteEmail?: string;
  clienteTelefono?: string;
  /** Empresa que factura (obligatoria al crear; se puede cambiar mientras es borrador). */
  emisorId?: number | null;
  fechaEmision?: string;
  fechaVencimiento?: string | null;
  observaciones?: string;
  descuentoTipo: DescuentoTipo;
  descuentoValor: number;
  lineas: { codigo?: string; descripcion: string; cantidad: number; precioUnitario: number; ivaPct: number }[];
  /** Orden de Contratación Pública y mes que cubre (opcional). `null` = sin orden. */
  cpContratoId?: number | null;
  cpMes?: string | null;
}

export interface CobroForm {
  fecha: string;
  monto: number;
  forma: CobroForma;
  referencia?: string;
  banco?: string;
  observaciones?: string;
}

export interface Cobro {
  conciliado?: boolean;
  id: number;
  emisorId?: number | null;
  emisorNombre?: string | null;
  facturaId: number;
  facturaNumero: string | null;
  clienteNombre: string;
  fecha: string;
  monto: number;
  forma: CobroForma;
  referencia: string | null;
  banco: string | null;
  observaciones: string | null;
  createdAt: string;
}

export interface PorFacturar {
  opportunityId: number;
  nombre: string;
  salesClientId: number | null;
  clienteNombre: string;
  monto: number;
  ganadaEn: string;
  tieneCotizacion: boolean;
  facturaBorradorId: number | null;
  /** Empresa que se propone por el pilar de la cotización (null = no se sabe: se elige al facturar). */
  emisorSugeridoId?: number | null;
  emisorSugeridoNombre?: string | null;
}

export interface FacturacionDashboard {
  mes: string;
  periodo: { desde: string; hasta: string };
  /** Lo facturado, cobrado y por cobrar de cada empresa emisora (de las marcadas en el filtro «Empresas»). */
  porEmisor?: { emisorId: number; nombre: string; facturado: number; cobrado: number; porCobrar: number; nFacturas: number }[];
  /** Lo facturado en el periodo, por característica del cliente (clave SIN_DEFINIR si no se eligió). */
  porSector: { clave: string; monto: number; cantidad: number }[];
  porTipoNegocio: { clave: string; monto: number; cantidad: number }[];
  porOrigen: { clave: string; monto: number; cantidad: number }[];
  clientes: { id: number; nombre: string }[];
  facturadoMes: number;
  cobradoMes: number;
  /** Parte de lo cobrado en el periodo que viene de viajes de custodia. */
  cobradoCustodiasMes: number;
  notasCreditoMes?: number;
  porCobrar: number;
  vencido: number;
  nFacturasMes: number;
  nBorradores: number;
  nPorFacturar: number;
  serie: { mes: string; facturado: number; cobrado: number }[];
  porEstadoCobro: { estado: string; cantidad: number; monto: number }[];
  topSaldos: { clienteNombre: string; saldo: number; nFacturas: number }[];
  antiguedad: { rango: string; monto: number; cantidad: number }[];
}

export const getFacturacionDashboard = (params?: { mes?: string; desde?: string; hasta?: string; sector?: string; tipoNegocio?: string; origen?: string; clienteId?: number }): Promise<FacturacionDashboard> =>
  api.get('/contabilidad/facturacion/dashboard', { params }).then((r) => r.data);

export const getFacturas = (params?: { desde?: string; hasta?: string; estado?: string }): Promise<Factura[]> =>
  api.get('/contabilidad/facturas', { params }).then((r) => r.data);
export const getFactura = (id: number): Promise<FacturaDetalle> =>
  api.get(`/contabilidad/facturas/${id}`).then((r) => r.data);
export const crearFactura = (data: FacturaForm): Promise<FacturaDetalle> =>
  api.post('/contabilidad/facturas', data).then((r) => r.data);
export const actualizarFactura = (id: number, data: FacturaForm): Promise<FacturaDetalle> =>
  api.patch(`/contabilidad/facturas/${id}`, data).then((r) => r.data);
export interface SugerenciaOrdenCP {
  contratoId: number;
  numero: string;
  entidad: string;
  estado: string;
  /** Primer mes sin factura ni CUR (el que se propone). */
  sugerido: string | null;
  meses: { mes: string; etiqueta: string; cerrado: boolean; enCurso: boolean; facturaNumero: string | null; conCur: boolean }[];
}
export const getSugerenciasOrdenCP = (p: { salesClientId?: number | null; identificacion?: string; nombre?: string; facturaId?: number | null }): Promise<{ ordenes: SugerenciaOrdenCP[] }> =>
  api.get('/contabilidad/facturas-orden-cp/sugerencias', { params: Object.fromEntries(Object.entries(p).filter(([, v]) => v != null && v !== '')) }).then((r) => r.data);
export const ligarFacturaOrdenCP = (id: number, data: { contratoId: number | null; mes: string | null }): Promise<{ ok: boolean }> =>
  api.put(`/contabilidad/facturas/${id}/orden-cp`, data).then((r) => r.data);

export const eliminarFactura = (id: number) =>
  api.delete(`/contabilidad/facturas/${id}`).then((r) => r.data);
export const emitirFactura = (id: number): Promise<FacturaDetalle> =>
  api.post(`/contabilidad/facturas/${id}/emitir`).then((r) => r.data);
export const anularFactura = (id: number, motivo: string): Promise<FacturaDetalle> =>
  api.post(`/contabilidad/facturas/${id}/anular`, { motivo }).then((r) => r.data);
/** La guía del viaje en PDF, con el permiso de Contabilidad. */
export const getGuiaPdf = (custodiaId: number): Promise<Blob> =>
  api.get(`/contabilidad/guias/${custodiaId}/pdf`, { responseType: 'blob' }).then((r) => r.data);
/** Saca un viaje de un borrador: vuelve a «Viajes por cobrar» con su precio. */
export const quitarViajeFactura = (id: number, custodiaId: number): Promise<FacturaDetalle> =>
  api.post(`/contabilidad/facturas/${id}/viajes/${custodiaId}/quitar`).then((r) => r.data);
export const getFacturaPdf = (id: number): Promise<Blob> =>
  api.get(`/contabilidad/facturas/${id}/pdf`, { responseType: 'blob' }).then((r) => r.data);
export const getPorFacturar = (): Promise<PorFacturar[]> =>
  api.get('/contabilidad/facturas/por-facturar').then((r) => r.data);
export const crearFacturaDesdeOportunidad = (opportunityId: number, emisorId?: number | null): Promise<FacturaDetalle> =>
  api.post(`/contabilidad/facturas/desde-oportunidad/${opportunityId}`, { emisorId: emisorId ?? undefined }).then((r) => r.data);

export const registrarCobro = (facturaId: number, data: CobroForm): Promise<FacturaDetalle> =>
  api.post(`/contabilidad/facturas/${facturaId}/cobros`, data).then((r) => r.data);
export const deshacerCobro = (cobroId: number): Promise<FacturaDetalle> =>
  api.delete(`/contabilidad/cobros/${cobroId}`).then((r) => r.data);
export const getCobros = (params?: { desde?: string; hasta?: string }): Promise<Cobro[]> =>
  api.get('/contabilidad/cobros', { params }).then((r) => r.data);

// ───────────── Fase 2: contratos del mes, viajes de custodia y correo ─────────────

export interface ContratoDelMes {
  agreementId: number;
  titulo: string;
  salesClientId: number;
  clienteNombre: string;
  servicios: string[];
  valorMensual: number | null;
  inicio: string;
  fin: string | null;
  factura: { id: number; numero: string | null; estado: FacturaEstado; emisorNombre?: string | null } | null;
  /** Empresa de la factura del mes o, si aún no hay, la sugerida por la línea de servicio; null = por asignar. */
  emisorId: number | null;
  emisorNombre: string | null;
  empresaSugerida: boolean;
}
export interface GenerarContratosResultado {
  mes: string;
  creadas: { agreementId: number; facturaId: number }[];
  omitidas: { agreementId: number; clienteNombre: string; motivo: string }[];
}
export const getContratosDelMes = (mes: string): Promise<{ mes: string; contratos: ContratoDelMes[] }> =>
  api.get('/contabilidad/facturas/contratos', { params: { mes } }).then((r) => r.data);
export const generarFacturasContratos = (mes: string, agreementIds: number[], emisorId: number): Promise<GenerarContratosResultado> =>
  api.post('/contabilidad/facturas/contratos/generar', { mes, agreementIds, emisorId }).then((r) => r.data);

export interface ViajePorFacturar {
  id: number;
  numeroGuia: string;
  tipo: string;
  cliente: string;
  origen: string;
  destino: string;
  fecha: string;
  /** Empresa sugerida por la línea de servicio del cliente; null = por asignar. */
  emisorSugeridoId: number | null;
  emisorSugeridoNombre: string | null;
}
export const getViajesPorFacturar = (params: { desde?: string; hasta?: string; cliente?: string }): Promise<ViajePorFacturar[]> =>
  api.get('/contabilidad/facturas/viajes', { params }).then((r) => r.data);
export const facturarViajes = (data: { cliente: string; custodiaIds: number[]; precios: Record<string, number>; emisorId: number }): Promise<FacturaDetalle> =>
  api.post('/contabilidad/facturas/viajes', data).then((r) => r.data);

export interface EnvioFactura {
  id: number;
  destinatario: string;
  estado: 'ENVIADO' | 'ERROR';
  error: string;
  createdAt: string;
  enviadoPor: string | null;
}
export const getEnviosFactura = (id: number): Promise<EnvioFactura[]> =>
  api.get(`/contabilidad/facturas/${id}/envios`).then((r) => r.data);
export interface ResultadoEmisionLote { facturaId: number; estado: 'EMITIDA' | 'ERROR'; numero: string | null; cliente: string; total: number; mensaje: string }
export interface ResultadoEnvioLote { facturaId: number; estado: 'ENVIADA' | 'YA_ENVIADA' | 'SIN_CORREO' | 'OMITIDA' | 'RECHAZADA' | 'FALLA' | 'ERROR'; numero: string | null; cliente: string; destinatario: string; mensaje: string }
/** Emite varios borradores (en orden de fecha); un error no detiene a los demás. */
export const emitirFacturasLote = (ids: number[]): Promise<{ resultados: ResultadoEmisionLote[]; emitidas: number; conError: number; totalEmitido: number }> =>
  api.post('/contabilidad/facturas-lote/emitir', { ids }, { timeout: 180000 }).then((r) => r.data);
export const enviarFacturasLote = (ids: number[], reenviar = false): Promise<{ resultados: ResultadoEnvioLote[]; enviadas: number; yaEnviadas: number; sinCorreo: number; omitidas: number; rechazadas: number; fallas: number; conError: number }> =>
  api.post('/contabilidad/facturas-lote/enviar', { ids, reenviar }, { timeout: 180000 }).then((r) => r.data);

export const enviarFactura = (id: number, destinatario?: string): Promise<{ ok: boolean; destinatario: string }> =>
  api.post(`/contabilidad/facturas/${id}/enviar`, { destinatario }).then((r) => r.data);

// ───────────── Datos del cliente del Directorio, editables desde Contabilidad ─────────────
/** Lo que Contabilidad ve y corrige de un cliente: solo los datos fiscales y de contacto (no la ficha completa de Ventas). */
export interface ClienteFiscal {
  id: number;
  name: string;
  ruc: string | null;
  tipoIdentificacion: string | null;
  razonSocial: string | null;
  emailFacturacion: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  /** Público/Privado y tipo de negocio (claves `sector` y `tipo_negocio`). */
  extra: { sector: string; tipo_negocio: string };
}
/** Resultado del buscador de «Nueva factura». */
export type ClienteBusqueda = Omit<ClienteFiscal, 'extra'>;
export interface CampoCliente {
  key: string;
  label: string;
  fieldType: string;
  options: SalesClientFieldOption[];
  allowOther: boolean;
}
export type ClienteFiscalForm = Partial<Omit<ClienteFiscal, 'id' | 'name' | 'extra'>> & { extra?: Partial<ClienteFiscal['extra']> };
export const buscarClientesContab = (q: string): Promise<ClienteBusqueda[]> =>
  api.get('/contabilidad/clientes', { params: { q } }).then((r) => r.data);
/** Fila de la pantalla «Clientes»: datos fiscales, lo facturado y lo que le falta para facturarle. */
export interface ClienteConCuenta extends ClienteFiscal {
  facturado: number;
  porCobrar: number;
  facturas: number;
  ultima: string | null;
  ultimaNumero: string | null;
  problemas: string[];
}
export const getClientesContab = (): Promise<ClienteConCuenta[]> =>
  api.get('/contabilidad/clientes/lista').then((r) => r.data);
export const getCamposClientesContab = (): Promise<CampoCliente[]> =>
  api.get('/contabilidad/clientes/campos').then((r) => r.data);
export const getClienteContab = (id: number): Promise<ClienteFiscal> =>
  api.get(`/contabilidad/clientes/${id}`).then((r) => r.data);
export const actualizarClienteContab = (id: number, data: ClienteFiscalForm): Promise<ClienteFiscal> =>
  api.patch(`/contabilidad/clientes/${id}`, data).then((r) => r.data);

// ───────────── Fase 4: facturación electrónica (SRI), solo ambiente de pruebas ─────────────
// (La configuración del emisor y su certificado .p12 viven ahora POR EMPRESA: ver services/contabilidad-empresas.service.ts.)

export type EstadoSri = 'RECIBIDA' | 'DEVUELTA' | 'EN_PROCESO' | 'AUTORIZADO' | 'NO_AUTORIZADO';
export interface FacturaSriEstado {
  emitida: boolean;
  certificadoCargado: boolean;
  /** Por qué no se puede enviar (p. ej. «Sube el certificado .p12 para probar»); vacío si se puede. */
  certificadoMensaje: string;
  estado: EstadoSri | null;
  estadoTexto: string;
  mensaje: string;
  numeroAutorizacion: string | null;
  fechaAutorizacion: string | null;
  enviadoEl: string | null;
  intentos: number;
  claveAcceso: string | null;
  tieneXmlAutorizado: boolean;
}
export const getFacturaSriEstado = (id: number): Promise<FacturaSriEstado> => api.get(`/contabilidad/facturas/${id}/sri/estado`).then((r) => r.data);
/** El envío espera la autorización del SRI (puede tardar hasta ~20 s). */
export const enviarFacturaSri = (id: number): Promise<FacturaSriEstado> => api.post(`/contabilidad/facturas/${id}/sri/enviar`, {}, { timeout: 120000 }).then((r) => r.data);
export const consultarFacturaSri = (id: number): Promise<FacturaSriEstado> => api.post(`/contabilidad/facturas/${id}/sri/consultar`, {}, { timeout: 120000 }).then((r) => r.data);
export const getFacturaXmlAutorizadoSri = (id: number): Promise<Blob> =>
  api.get(`/contabilidad/facturas/${id}/sri/autorizado`, { responseType: 'blob' }).then((r) => r.data);
export const getFacturaXmlSri = (id: number, firmar: boolean): Promise<Blob> =>
  api.get(`/contabilidad/facturas/${id}/sri/xml`, { params: { firmar: firmar ? 1 : 0 }, responseType: 'blob' }).then((r) => r.data);

// ───────────── Fase 3: notas de crédito, retenciones recibidas, reportes y anexo ─────────────

export interface NotaCreditoForm {
  fecha?: string;
  motivo: string;
  descuentoTipo: DescuentoTipo;
  descuentoValor: number;
  /** `facturaLineaId` = la línea de la factura original que se acredita (el servidor valida contra ella). */
  lineas: { facturaLineaId?: number; codigo?: string; descripcion: string; cantidad: number; precioUnitario: number; ivaPct: number }[];
}
export interface NotaCreditoFila {
  id: number;
  emisorId?: number | null;
  emisorNombre?: string | null;
  facturaId: number;
  numero: string;
  fecha: string;
  motivo: string;
  facturaNumero: string | null;
  clienteNombre: string;
  clienteIdentificacion: string;
  baseImponible: number;
  iva: number;
  total: number;
}
export const getNotasCredito = (params?: { desde?: string; hasta?: string }): Promise<NotaCreditoFila[]> =>
  api.get('/contabilidad/notas-credito', { params }).then((r) => r.data);
export const crearNotaCredito = (facturaId: number, data: NotaCreditoForm): Promise<FacturaDetalle> =>
  api.post(`/contabilidad/facturas/${facturaId}/notas-credito`, data).then((r) => r.data);
export const getNotaCreditoPdf = (id: number): Promise<Blob> =>
  api.get(`/contabilidad/notas-credito/${id}/pdf`, { responseType: 'blob' }).then((r) => r.data);

export interface RetencionForm {
  fecha?: string;
  numeroComprobante: string;
  autorizacion?: string;
  ivaPct: number;
  rentaPct: number;
}
export interface RetencionFila {
  id: number;
  emisorId?: number | null;
  emisorNombre?: string | null;
  cobroId: number;
  facturaId: number;
  facturaNumero: string | null;
  clienteNombre: string;
  clienteIdentificacion: string;
  fecha: string;
  numeroComprobante: string;
  autorizacion: string;
  ivaPct: number;
  ivaBase: number;
  ivaValor: number;
  rentaPct: number;
  rentaBase: number;
  rentaValor: number;
  total: number;
}
export const getBasesRetencion = (facturaId: number): Promise<{ ivaBase: number; rentaBase: number }> =>
  api.get(`/contabilidad/facturas/${facturaId}/bases-retencion`).then((r) => r.data);
export const registrarRetencion = (facturaId: number, data: RetencionForm): Promise<FacturaDetalle> =>
  api.post(`/contabilidad/facturas/${facturaId}/retenciones`, data).then((r) => r.data);
export const getRetenciones = (params?: { desde?: string; hasta?: string }): Promise<RetencionFila[]> =>
  api.get('/contabilidad/retenciones', { params }).then((r) => r.data);

export interface ReporteVentas {
  periodo: { desde: string; hasta: string };
  /** Empresas incluidas (las marcadas en el filtro). */
  empresas?: string[];
  totales: { facturas: number; base: number; iva: number; total: number; notasCredito: number; neto: number };
  meses: { mes: string; facturas: number; base: number; iva: number; total: number; notasCredito: number; neto: number }[];
  clientes: { clienteNombre: string; identificacion: string; facturas: number; base: number; iva: number; total: number; notasCredito: number; neto: number }[];
}
export interface FilaCartera {
  clienteNombre: string;
  identificacion: string;
  facturas: number;
  alDia: number;
  d1a30: number;
  d31a60: number;
  d61a90: number;
  masDe90: number;
  total: number;
  /** M-043: semáforo del cliente. Solo viene en las filas de clientes, no en el total. */
  semaforo?: 'AL_DIA' | 'POR_VENCER' | 'VENCIDO';
  proximoVencimiento?: string | null;
}
export interface ReporteCartera {
  hoy: string;
  empresas?: string[];
  clientes: FilaCartera[];
  totales: FilaCartera;
  facturas: { id: number; numero: string | null; clienteNombre: string; fechaEmision: string; fechaVencimiento: string | null; total: number; saldo: number; diasVencida: number | null; emisorNombre?: string | null }[];
}
export interface EstadoCuenta {
  cliente: string;
  identificacion: string;
  movimientos: { fecha: string; tipo: string; documento: string; detalle: string; cargo: number; abono: number; saldo: number }[];
  cargos: number;
  abonos: number;
  saldo: number;
}
export interface AnexoMensual {
  mes: string;
  periodo: { desde: string; hasta: string };
  ventas: { tipoComprobante: string; fecha: string; numero: string; tipoId: string; identificacion: string; cliente: string; base0: number; baseGravada: number; iva: number; total: number }[];
  notasCredito: { tipoComprobante: string; fecha: string; numero: string; tipoId: string; identificacion: string; cliente: string; facturaModificada: string; base0: number; baseGravada: number; iva: number; total: number }[];
  retenciones: RetencionFila[];
  resumen: {
    ventasBase0: number; ventasBaseGravada: number; ventasIva: number; ventasTotal: number;
    notasCreditoBase0: number; notasCreditoBaseGravada: number; notasCreditoIva: number; notasCreditoTotal: number;
    retencionesIva: number; retencionesRenta: number;
  };
}
export const getReporteVentas = (params: { desde?: string; hasta?: string }): Promise<ReporteVentas> =>
  api.get('/contabilidad/reportes/ventas', { params }).then((r) => r.data);
// ───────────── Indicadores de resumen (2026-12-15) ─────────────

export interface PromedioDias { dias: number | null; cobros: number; monto: number }
export interface DiasPromedio {
  desde: string;
  hasta: string;
  cobro: { publico: PromedioDias; privado: PromedioDias; sinDefinir: PromedioDias; todos: PromedioDias };
  pagoProveedores: PromedioDias;
}
export const getDiasPromedio = (params: { desde: string; hasta: string }): Promise<DiasPromedio> =>
  api.get('/contabilidad/resumen/dias', { params }).then((r) => r.data);

export interface ItemBalance { clave: string; etiqueta: string; monto: number; nota: string }
export interface BalanceAproximado {
  fecha: string;
  aviso: string;
  activo: { items: ItemBalance[]; total: number };
  pasivo: { items: ItemBalance[]; total: number };
  diferencia: number;
  noIncluye: string;
}
export const getBalanceAproximado = (): Promise<BalanceAproximado> =>
  api.get('/contabilidad/resumen/balance').then((r) => r.data);

/** Forma común del panel «Pendientes y recomendaciones» (la misma en el servidor: common/utils/pendientes.util.ts). */
export interface Pendiente {
  clave: string;
  titulo: string;
  detalle: string;
  cantidad: number;
  monto?: number;
  gravedad: 'alta' | 'media' | 'baja';
  enlace: string;
  accion: string;
}
export interface PendientesRespuesta { generado: string; pendientes: Pendiente[]; revisadas: number }
export const getPendientesContabilidad = (): Promise<PendientesRespuesta> =>
  api.get('/contabilidad/pendientes').then((r) => r.data);

export const getReporteCartera = (): Promise<ReporteCartera> =>
  api.get('/contabilidad/reportes/cartera').then((r) => r.data);
export const getClientesConFacturas = (): Promise<{ clienteNombre: string; identificacion: string; facturas: number }[]> =>
  api.get('/contabilidad/reportes/clientes').then((r) => r.data);
export const getEstadoCuenta = (cliente: string, identificacion: string): Promise<EstadoCuenta> =>
  api.get('/contabilidad/reportes/estado-cuenta', { params: { cliente, identificacion } }).then((r) => r.data);
export const getAnexoMensual = (mes: string): Promise<AnexoMensual> =>
  api.get('/contabilidad/reportes/anexo', { params: { mes } }).then((r) => r.data);
export const getReporteExcel = (
  tipo: 'ventas' | 'cartera' | 'estado-cuenta' | 'notas-credito' | 'retenciones' | 'anexo',
  params?: Record<string, string | undefined>,
): Promise<Blob> => api.get(`/contabilidad/reportes/${tipo}/excel`, { params, responseType: 'blob' }).then((r) => r.data);

// ───────────── Facturar el mes (2026-12-09) ─────────────
export interface ContratoPropuesta {
  agreementId: number;
  titulo: string;
  servicios: string[];
  valorMensual: number;
  inicio: string;
  fin: string | null;
}
export interface ClientePropuesta {
  salesClientId: number;
  clienteNombre: string;
  identificacion: string;
  email: string;
  contratos: ContratoPropuesta[];
  yaFacturados: { agreementId: number; facturaId: number; numero: string | null; estado: string }[];
  avisos: string[];
  /** Empresa propuesta según la línea de servicio de los contratos (null = elegir). */
  emisorSugeridoId?: number | null;
  emisorSugeridoNombre?: string | null;
}
export interface PropuestaMes {
  mes: string;
  clientes: ClientePropuesta[];
}
export interface GenerarMesResultado {
  mes: string;
  creadas: { salesClientId: number; clienteNombre: string; facturaId: number; total: number }[];
  omitidas: { salesClientId: number; clienteNombre: string; motivo: string }[];
}
export const getPropuestaMes = (mes: string): Promise<PropuestaMes> =>
  api.get('/contabilidad/facturas/mes/propuesta', { params: { mes } }).then((r) => r.data);
export const generarFacturasMes = (
  mes: string,
  clientes: { salesClientId: number; emisorId: number; contratos: { agreementId: number; valor: number }[] }[],
): Promise<GenerarMesResultado> =>
  api.post('/contabilidad/facturas/mes/generar', { mes, clientes }).then((r) => r.data);

// ───────────── Recordatorios de cobro (2026-12-09) ─────────────
export interface ConfigRecordatorios {
  activo: boolean;
  diasAntes: number;
  diasDespues: string;
  asuntoPorVencer: string;
  cuerpoPorVencer: string;
  asuntoVencida: string;
  cuerpoVencida: string;
  variables: string[];
}
export interface FacturaPorCobrar {
  facturaId: number;
  emisorId?: number | null;
  emisorNombre?: string | null;
  numero: string | null;
  clienteNombre: string;
  clienteEmail: string;
  fechaVencimiento: string;
  total: number;
  saldo: number;
  /** Positivo = días de atraso; negativo = días que faltan. */
  diasAtraso: number;
  situacion: 'VENCIDA' | 'POR_VENCER';
  ultimoRecordatorio: string | null;
  recordatorios: number;
}
export interface RecordatorioHistorial {
  id: number;
  facturaId: number;
  facturaNumero: string | null;
  clienteNombre: string;
  emisorNombre?: string | null;
  destinatario: string;
  tipo: 'MANUAL' | 'AUTO';
  hito: string;
  diasAtraso: number;
  estado: 'ENVIADO' | 'ERROR' | 'OMITIDO';
  error: string;
  createdAt: string;
  enviadoPor: string | null;
}
export interface ResultadoRecordatorio {
  facturaId: number;
  numero: string | null;
  cliente: string;
  estado: 'ENVIADO' | 'ERROR' | 'OMITIDO';
  mensaje: string;
}
export interface EnvioRecordatoriosRespuesta { resultados: ResultadoRecordatorio[]; enviados: number; omitidos: number; errores: number }
export const getConfigRecordatorios = (): Promise<ConfigRecordatorios> =>
  api.get('/contabilidad/recordatorios/config').then((r) => r.data);
export const guardarConfigRecordatorios = (data: Partial<Omit<ConfigRecordatorios, 'variables'>>): Promise<ConfigRecordatorios> =>
  api.put('/contabilidad/recordatorios/config', data).then((r) => r.data);
export const getFacturasPorCobrar = (ventana?: number): Promise<FacturaPorCobrar[]> =>
  api.get('/contabilidad/recordatorios/pendientes', { params: ventana === undefined ? undefined : { ventana } }).then((r) => r.data);
export const getHistorialRecordatorios = (): Promise<RecordatorioHistorial[]> =>
  api.get('/contabilidad/recordatorios/historial').then((r) => r.data);
export const enviarRecordatorios = (data: { facturaIds: number[]; asunto?: string; cuerpo?: string }): Promise<EnvioRecordatoriosRespuesta> =>
  api.post('/contabilidad/recordatorios/enviar', data).then((r) => r.data);
export interface RevisionAutomatica { activo: boolean; simulacion: boolean; candidatos: FacturaPorCobrar[]; enviados: number; omitidos: number; errores: number }
export const revisarRecordatoriosAhora = (simular: boolean): Promise<RevisionAutomatica> =>
  api.post('/contabilidad/recordatorios/automatico/ejecutar', null, { params: simular ? { simular: 'true' } : undefined }).then((r) => r.data);

// ───────────── Conciliación bancaria (2026-12-09) ─────────────
export type ModoMonto = 'MONTO' | 'DEBITO_CREDITO' | 'MONTO_TIPO';
export interface MapeoExtracto {
  filaEncabezado: number;
  fecha: number;
  descripcion: number;
  referencia: number;
  modo: ModoMonto;
  monto: number;
  debito: number;
  credito: number;
  tipo: number;
}
export interface VistaPreviaExtracto { totalFilas: number; columnas: number; filas: string[][]; mapeoSugerido: MapeoExtracto }
export interface ImportarExtractoResultado { extractoId: number; importados: number; yaExistian: number; ignoradas: number; ejemplosIgnoradas: { fila: number; motivo: string }[] }
export interface ExtractoResumen {
  /** Empresa dueña de la cuenta bancaria: solo se concilia con cobros y pagos de esa empresa. */
  emisorId?: number | null; emisorNombre?: string;
  id: number; nombre: string; banco: string; cuenta: string; desde: string | null; hasta: string | null; createdAt: string;
  movimientos: number; conciliados: number; pendientes: number; sinPareja: number;
}
export type TipoPareja = 'COBRO' | 'PAGO_GASTO' | 'PAGO_CUSTODIA' | 'REPOSICION_CAJA';
export interface PropuestaPareja {
  clave: string; tipo: TipoPareja; tipoEtiqueta: string; ids: number[]; etiqueta: string; monto: number; fecha: string; referencia: string;
  puntos: number; confianza: 'ALTA' | 'MEDIA' | 'BAJA'; razones: string[];
}
export interface MovimientoExtracto {
  id: number; fila: number; fecha: string; descripcion: string; referencia: string;
  /** Con signo: crédito (+) / débito (−). */
  monto: number;
  estado: 'PENDIENTE' | 'CONCILIADO' | 'SIN_PAREJA';
  nota: string; conciliadoAt: string | null;
  /** Nota libre del equipo (2026-12-22): sobrevive a conciliar y deshacer; guarda quién y cuándo. */
  notaLibre: string | null; notaAutor: string | null; notaAt: string | null;
  parejas: { tipo: TipoPareja; etiqueta: string; ids: number[]; monto: number }[];
  propuesta: PropuestaPareja | null;
  otras: (PropuestaPareja | null)[];
}
/** Entradas y salidas por separado y su neto: el «monto» (suma sin signo) ya no se muestra, mezclaba lo que entró con lo que salió. */
export interface FlujoConciliacion { cantidad: number; monto: number; entro: number; salio: number; neto: number }
export interface ExtractoDetalle {
  extracto: { id: number; emisorId?: number | null; emisorNombre?: string; nombre: string; banco: string; cuenta: string; desde: string | null; hasta: string | null; createdAt: string };
  resumen: {
    movimientos: number; creditos: number; debitos: number; conciliadoMov?: number;
    conciliado: FlujoConciliacion; pendiente: FlujoConciliacion; sinPareja: FlujoConciliacion;
    conPropuesta: number;
  };
  movimientos: MovimientoExtracto[];
}
export interface CandidatoPareja { clave: string; tipo: TipoPareja; tipoEtiqueta: string; ids: number[]; etiqueta: string; monto: number; fecha: string; referencia: string; exacto: boolean }
const formExtracto = (archivo: File) => { const f = new FormData(); f.append('archivo', archivo); return f; };
export const vistaPreviaExtracto = (archivo: File): Promise<VistaPreviaExtracto> =>
  api.post('/contabilidad/conciliacion/vista-previa', formExtracto(archivo), { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data);
export const importarExtracto = (archivo: File, mapeo: MapeoExtracto, meta: { emisorId?: number | null; nombre?: string; banco?: string; cuenta?: string }): Promise<ImportarExtractoResultado> => {
  const f = formExtracto(archivo);
  f.append('mapeo', JSON.stringify(mapeo));
  if (meta.emisorId) f.append('emisorId', String(meta.emisorId));
  if (meta.nombre) f.append('nombre', meta.nombre);
  if (meta.banco) f.append('banco', meta.banco);
  if (meta.cuenta) f.append('cuenta', meta.cuenta);
  return api.post('/contabilidad/conciliacion/importar', f, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data);
};
/** Estado de cuenta leído con IA (PDF o imagen): solo se muestra para revisar; no se guarda nada hasta importar. */
export interface MovimientoLeidoIA { fecha: string; descripcion: string; referencia: string; monto: number }
export interface LecturaExtractoIA { banco: string; cuenta: string; desde: string | null; hasta: string | null; movimientos: MovimientoLeidoIA[]; descartadas: number }
export const leerExtractoConIA = (archivo: File): Promise<LecturaExtractoIA> =>
  api.post('/contabilidad/conciliacion/leer-con-ia', formExtracto(archivo), { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 180000 }).then((r) => r.data);
export const importarExtractoRevisado = (body: { emisorId?: number | null; movimientos: MovimientoLeidoIA[]; nombre?: string; banco?: string; cuenta?: string }): Promise<ImportarExtractoResultado> =>
  api.post('/contabilidad/conciliacion/importar-revisado', body).then((r) => r.data);
export const getExtractos = (): Promise<ExtractoResumen[]> => api.get('/contabilidad/conciliacion/extractos').then((r) => r.data);
export const getExtracto = (id: number): Promise<ExtractoDetalle> => api.get(`/contabilidad/conciliacion/extractos/${id}`).then((r) => r.data);
export const eliminarExtracto = (id: number) => api.delete(`/contabilidad/conciliacion/extractos/${id}`).then((r) => r.data);
export const confirmarPropuestas = (extractoId: number, items: { movId: number; clave: string }[]): Promise<{ confirmados: number; omitidos: { movId: number; motivo: string }[] }> =>
  api.post(`/contabilidad/conciliacion/extractos/${extractoId}/confirmar`, { items }).then((r) => r.data);
export const getCandidatosPareja = (movId: number, q?: string): Promise<CandidatoPareja[]> =>
  api.get(`/contabilidad/conciliacion/movimientos/${movId}/candidatos`, { params: q ? { q } : undefined }).then((r) => r.data);
export const conciliarMovimiento = (movId: number, parejas: { tipo: TipoPareja; ids: number[] }[]) =>
  api.post(`/contabilidad/conciliacion/movimientos/${movId}/conciliar`, { parejas }).then((r) => r.data);
export const deshacerConciliacion = (movId: number) => api.post(`/contabilidad/conciliacion/movimientos/${movId}/deshacer`).then((r) => r.data);
/** Guarda la nota libre de un movimiento; texto vacío la borra. */
export const guardarNotaMovimiento = (movId: number, nota: string) => api.put(`/contabilidad/conciliacion/movimientos/${movId}/nota`, { nota }).then((r) => r.data);
export const marcarSinPareja = (movId: number, nota?: string) => api.post(`/contabilidad/conciliacion/movimientos/${movId}/sin-pareja`, { nota }).then((r) => r.data);
/** Un cargo del banco sin comprobante (comisión, mantenimiento): crea el gasto y lo concilia con el movimiento. */
export const registrarCargoBanco = (movId: number, descripcion?: string) =>
  api.post(`/contabilidad/conciliacion/movimientos/${movId}/registrar-gasto`, { descripcion }).then((r) => r.data as { ok: boolean; gastoId: number });
