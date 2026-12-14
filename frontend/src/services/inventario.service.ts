import { api } from './auth.service';
import type {
  Arma,
  Articulo,
  DatosArma,
  DatosArticulo,
  DatosMantenimiento,
  EstadoArma,
  EventoArma,
  InventarioDePuesto,
  InventarioPorContratos,
  MantenimientoArma,
  MovimientoInventario,
  NuevoMovimiento,
  ResultadoImportacion,
  ResumenInventario,
  Tenencia,
  TipoMovimiento,
} from '../types/inventario';

const BASE = '/operaciones/inventario';

export const getResumenInventario = (): Promise<ResumenInventario> =>
  api.get(`${BASE}/resumen`).then((r) => r.data);

export const getArticulos = (): Promise<Articulo[]> => api.get(`${BASE}/articulos`).then((r) => r.data);
export const crearArticulo = (d: DatosArticulo): Promise<Articulo> => api.post(`${BASE}/articulos`, d).then((r) => r.data);
export const actualizarArticulo = (id: number, d: DatosArticulo): Promise<Articulo> =>
  api.patch(`${BASE}/articulos/${id}`, d).then((r) => r.data);

export const getMovimientos = (f: { articuloId?: number; tipo?: TipoMovimiento; desde?: string; hasta?: string } = {}): Promise<MovimientoInventario[]> =>
  api
    .get(`${BASE}/movimientos`, { params: Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== '')) })
    .then((r) => r.data);
export const registrarMovimiento = (d: NuevoMovimiento): Promise<{ movimientoId: number; stock: number }> =>
  api.post(`${BASE}/movimientos`, d).then((r) => r.data);
export const getTenencias = (articuloId?: number): Promise<Tenencia[]> =>
  api.get(`${BASE}/tenencias`, { params: articuloId ? { articuloId } : undefined }).then((r) => r.data);

/** Armas y equipo de cada puesto de un contrato (pestaña «Armas y equipo» del contrato en Operaciones). */
export const getInventarioPorContrato = (contratoId: number): Promise<InventarioDePuesto[]> =>
  api.get(`${BASE}/por-contrato/${contratoId}`).then((r) => r.data);

/** Todos los contratos con sus totales de armas y equipo (pestaña «Por contrato» de Inventario). */
export const getInventarioPorContratos = (): Promise<InventarioPorContratos> =>
  api.get(`${BASE}/por-contratos`).then((r) => r.data);

/** TEMPORAL: carga desde el Excel de inventario de Operaciones. Sin `confirmar` solo muestra qué se cargaría. */
export const importarExcelInventario = (archivo: File, confirmar: boolean): Promise<ResultadoImportacion> => {
  const fd = new FormData();
  fd.append('archivo', archivo);
  return api
    .post(`${BASE}/importar-excel`, fd, {
      params: confirmar ? { confirmar: 'true' } : undefined,
      timeout: 120000,
      // El cliente axios manda JSON por defecto: sin este encabezado serializaría el FormData como JSON.
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    .then((r) => r.data);
};

export const getArmas = (estado?: EstadoArma): Promise<Arma[]> =>
  api.get(`${BASE}/armas`, { params: estado ? { estado } : undefined }).then((r) => r.data);
export const crearArma = (d: DatosArma): Promise<Arma> => api.post(`${BASE}/armas`, d).then((r) => r.data);
export const actualizarArma = (id: number, d: DatosArma): Promise<Arma> => api.patch(`${BASE}/armas/${id}`, d).then((r) => r.data);
export const getEventosArma = (id: number): Promise<EventoArma[]> => api.get(`${BASE}/armas/${id}/eventos`).then((r) => r.data);
export const asignarArma = (
  id: number,
  d: { puestoId?: number | null; guardiaCedula?: string | null; guardiaNombre?: string | null },
): Promise<Arma> => api.post(`${BASE}/armas/${id}/asignar`, d).then((r) => r.data);
export const devolverArma = (id: number, motivo?: string): Promise<Arma> =>
  api.post(`${BASE}/armas/${id}/devolver`, { motivo }).then((r) => r.data);
export const mantenimientoArma = (id: number, motivo: string): Promise<Arma> =>
  api.post(`${BASE}/armas/${id}/mantenimiento`, { motivo }).then((r) => r.data);
/** «Volvió del mantenimiento»: con `vuelta` queda también el registro del mantenimiento (si no, con la fecha de hoy). */
export const reactivarArma = (id: number, vuelta?: Partial<DatosMantenimiento>): Promise<Arma> =>
  api.post(`${BASE}/armas/${id}/reactivar`, vuelta ?? {}).then((r) => r.data);

export const getMantenimientosArma = (id: number): Promise<MantenimientoArma[]> =>
  api.get(`${BASE}/armas/${id}/mantenimientos`).then((r) => r.data);
export const registrarMantenimientoArma = (id: number, d: DatosMantenimiento): Promise<Arma> =>
  api.post(`${BASE}/armas/${id}/mantenimientos`, d).then((r) => r.data);
export const corregirMantenimientoArma = (id: number, mid: number, d: DatosMantenimiento): Promise<Arma> =>
  api.patch(`${BASE}/armas/${id}/mantenimientos/${mid}`, d).then((r) => r.data);
export const borrarMantenimientoArma = (id: number, mid: number): Promise<Arma> =>
  api.delete(`${BASE}/armas/${id}/mantenimientos/${mid}`).then((r) => r.data);

export const getConfigInventario = (): Promise<{ mantenimientoMeses: number }> =>
  api.get(`${BASE}/config`).then((r) => r.data);
export const guardarConfigInventario = (mantenimientoMeses: number): Promise<{ mantenimientoMeses: number }> =>
  api.put(`${BASE}/config`, { mantenimientoMeses }).then((r) => r.data);
export const bajaArma = (id: number, motivo: string): Promise<Arma> =>
  api.post(`${BASE}/armas/${id}/baja`, { motivo }).then((r) => r.data);
