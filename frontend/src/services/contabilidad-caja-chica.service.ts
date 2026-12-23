import { api } from './auth.service';

// Etapa 2 de Contabilidad: Caja chica (fondo fijo con gastos menores que se reponen y pasan a Gastos).

export type EstadoCaja = 'ABIERTA' | 'CERRADA';
export type EstadoMovimiento = 'PENDIENTE' | 'REPUESTO' | 'ANULADO';

export interface Responsable { id: number; nombre: string; cedula?: string }

export interface CajaChica {
  id: number;
  /** Empresa de la caja: sus movimientos, reposiciones y los gastos que crea al reponer son de esa empresa. */
  emisorId?: number | null;
  emisorNombre?: string;
  nombre: string;
  responsableUserId: number;
  responsableNombre: string;
  responsableCedula?: string;
  montoFondo: number;
  estado: EstadoCaja;
  fechaApertura: string;
  /** Lo gastado que aún no se repone. */
  gastado: number;
  /** Ingresos registrados (dinero que entró fuera de la reposición). */
  ingresos: number;
  /** Fondo más ingresos menos gastado. */
  saldo: number;
  pendientes: number;
  ultimaReposicion: string | null;
  reposiciones: number;
}

export interface MovimientoCaja {
  id: number;
  fecha: string;
  descripcion: string;
  categoria: string;
  conComprobante: boolean;
  proveedorId: number | null;
  proveedorNombre: string | null;
  proveedorIdentificacion: string | null;
  tipoComprobante: string | null;
  numero: string | null;
  autorizacion: string | null;
  sustento: string | null;
  subtotal15: number;
  subtotal0: number;
  iva: number;
  total: number;
  adjuntoNombre: string | null;
  adjuntoTipo: string | null;
  estado: EstadoMovimiento;
  reposicionId: number | null;
  reposicionNumero: number | null;
  gastoId: number | null;
  anuladoMotivo: string | null;
}

export interface ReposicionCaja {
  id: number;
  numero: number;
  fecha: string;
  total: number;
  totalConComprobante: number;
  totalSinComprobante: number;
  medio: string;
  referencia: string;
  movimientos: number;
  gastosCreados: number;
}

export interface IngresoCaja {
  id: number;
  fecha: string;
  concepto: string;
  monto: number;
  estado: 'ACTIVO' | 'ANULADO';
  anuladoMotivo: string | null;
}

export interface CajaChicaDetalle extends CajaChica {
  movimientos: MovimientoCaja[];
  reposicionesLista: ReposicionCaja[];
  ingresosLista: IngresoCaja[];
}

export interface CajaForm { emisorId?: number | null; nombre: string; responsableUserId: number; montoFondo: number; fechaApertura?: string }

export interface MovimientoForm {
  fecha: string;
  descripcion: string;
  categoria: string;
  conComprobante: boolean;
  proveedorId?: number;
  tipoComprobante?: string;
  numero?: string;
  autorizacion?: string;
  sustento?: string;
  subtotal15?: number;
  subtotal0?: number;
  montoSinComprobante?: number;
}

// El cliente axios manda JSON por defecto: sin este encabezado serializa el FormData y el servidor no recibe el archivo.
const MULTIPART = { timeout: 60000, headers: { 'Content-Type': 'multipart/form-data' } };
const base = '/contabilidad/caja-chica';

export const getResponsablesCaja = (): Promise<Responsable[]> => api.get(`${base}/responsables`).then((r) => r.data);
export const getCajasChicas = (): Promise<CajaChica[]> => api.get(base).then((r) => r.data);
export const getCajaChica = (id: number): Promise<CajaChicaDetalle> => api.get(`${base}/${id}`).then((r) => r.data);
export const crearCajaChica = (dto: CajaForm): Promise<CajaChica> => api.post(base, dto).then((r) => r.data);
export const actualizarCajaChica = (id: number, dto: Partial<Omit<CajaForm, 'fechaApertura'>>): Promise<CajaChica> =>
  api.patch(`${base}/${id}`, dto).then((r) => r.data);
export const cerrarCajaChica = (id: number): Promise<CajaChica> => api.post(`${base}/${id}/cerrar`).then((r) => r.data);

export const crearMovimientoCaja = (cajaId: number, dto: MovimientoForm): Promise<MovimientoCaja> =>
  api.post(`${base}/${cajaId}/movimientos`, dto).then((r) => r.data);
export const anularMovimientoCaja = (movId: number, motivo: string): Promise<MovimientoCaja> =>
  api.post(`${base}/movimientos/${movId}/anular`, { motivo }).then((r) => r.data);

export const subirAdjuntoMovimiento = (movId: number, archivo: File): Promise<MovimientoCaja> => {
  const fd = new FormData();
  fd.append('archivo', archivo);
  return api.post(`${base}/movimientos/${movId}/adjunto`, fd, MULTIPART).then((r) => r.data);
};
export const getAdjuntoMovimiento = (movId: number): Promise<Blob> =>
  api.get(`${base}/movimientos/${movId}/adjunto`, { responseType: 'blob' }).then((r) => r.data);
export const quitarAdjuntoMovimiento = (movId: number): Promise<MovimientoCaja> =>
  api.delete(`${base}/movimientos/${movId}/adjunto`).then((r) => r.data);

export const registrarIngresoCaja = (cajaId: number, dto: { fecha: string; concepto: string; monto: number }): Promise<unknown> =>
  api.post(`${base}/${cajaId}/ingresos`, dto).then((r) => r.data);
export const anularIngresoCaja = (ingresoId: number, motivo: string): Promise<unknown> =>
  api.post(`${base}/ingresos/${ingresoId}/anular`, { motivo }).then((r) => r.data);

export const reponerCajaChica = (id: number, dto: { fecha: string; medio: string; referencia: string }): Promise<ReposicionCaja> =>
  api.post(`${base}/${id}/reponer`, dto).then((r) => r.data);
