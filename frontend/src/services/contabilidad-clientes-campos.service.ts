// Campos propios de Contabilidad para los clientes (2026-12-29). Ventas no los ve.
import { api } from './auth.service';

export type TipoCampo = 'TEXTO' | 'NUMERO' | 'FECHA' | 'LISTA' | 'SI_NO';
export const TIPO_CAMPO_LABEL: Record<TipoCampo, string> = { TEXTO: 'Texto', NUMERO: 'Número', FECHA: 'Fecha', LISTA: 'Lista de opciones', SI_NO: 'Sí / No' };
export interface CampoPropio {
  id: number; nombre: string; tipo: TipoCampo; opciones: string[]; obligatorio: boolean; orden: number; visible: boolean; eliminado: boolean;
}
export interface CamposClientes { campos: CampoPropio[]; valores: Record<number, Record<number, string>> }
export type CampoForm = Pick<CampoPropio, 'nombre' | 'tipo' | 'opciones' | 'obligatorio'>;

const base = '/contabilidad/clientes-campos';
export const getCamposPropios = (): Promise<CamposClientes> => api.get(base).then((r) => r.data);
export const crearCampoPropio = (d: CampoForm): Promise<CamposClientes> => api.post(base, d).then((r) => r.data);
export const editarCampoPropio = (id: number, d: Partial<CampoForm> & { visible?: boolean }): Promise<CamposClientes> => api.patch(`${base}/${id}`, d).then((r) => r.data);
export const ordenarCamposPropios = (ids: number[]): Promise<CamposClientes> => api.put(`${base}/orden`, { ids }).then((r) => r.data);
export const quitarCampoPropio = (id: number): Promise<CamposClientes> => api.delete(`${base}/${id}`).then((r) => r.data);
export const restaurarCampoPropio = (id: number): Promise<CamposClientes> => api.post(`${base}/${id}/restaurar`).then((r) => r.data);
export const guardarValoresCliente = (salesClientId: number, valores: Record<number, string>): Promise<CamposClientes> =>
  api.put(`${base}/cliente/${salesClientId}`, { valores }).then((r) => r.data);
