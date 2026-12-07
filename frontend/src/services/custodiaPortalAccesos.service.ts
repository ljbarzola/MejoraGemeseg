import { api } from './auth.service';
import type {
  AccesoPortal,
  CrearAccesoPortalRequest,
  ResultadoEnlaceAccesoPortal,
} from '../types/custodiaPortal';

/**
 * Accesos de los clientes al portal desde «Custodias › Clientes» (`/custodias-clientes/:salesClientId/accesos`). Va con el
 * JWT normal de la app (permisos de OPERACIONES: ver para listar, escribir para el resto). Es lo contrario del portal:
 * esto lo usa la oficina, y el portal del cliente usa `custodiaPortal.service.ts` con su propio token.
 */

const base = (salesClientId: number) => `/custodias-clientes/${salesClientId}/accesos`;

export const getAccesosPortal = (salesClientId: number) =>
  api.get(base(salesClientId)).then((r) => r.data as AccesoPortal[]);

export const crearAccesoPortal = (salesClientId: number, datos: CrearAccesoPortalRequest) =>
  api.post(base(salesClientId), datos).then((r) => r.data as ResultadoEnlaceAccesoPortal);

export const reenviarAccesoPortal = (salesClientId: number, accesoId: number) =>
  api.post(`${base(salesClientId)}/${accesoId}/reenviar`).then((r) => r.data as ResultadoEnlaceAccesoPortal);

export const desactivarAccesoPortal = (salesClientId: number, accesoId: number) =>
  api.post(`${base(salesClientId)}/${accesoId}/desactivar`).then((r) => r.data as AccesoPortal);

export const activarAccesoPortal = (salesClientId: number, accesoId: number) =>
  api.post(`${base(salesClientId)}/${accesoId}/activar`).then((r) => r.data as AccesoPortal);
