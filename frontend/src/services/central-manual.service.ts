import { api } from './auth.service';

/** Cuenta que devuelve el buscador de «Generar evento» (sin las de baja). */
export interface CuentaBusqueda {
  id: number;
  numero: string;
  nombre: string;
  estado: 'ACTIVA' | 'PRUEBA';
  zonas: { numero: string; nombre: string }[];
}

export interface EventoManualDatos {
  cuentaId: number;
  codigoId: number;
  zona?: string;
  motivo: string;
}

export const buscarCuentasManuales = (q: string) =>
  api.get<CuentaBusqueda[]>('/central/eventos-manuales/cuentas', { params: { q } }).then((r) => r.data);

export const generarEventoManual = (body: EventoManualDatos) =>
  api.post<{ eventoId: number }>('/central/eventos-manuales', body).then((r) => r.data);
