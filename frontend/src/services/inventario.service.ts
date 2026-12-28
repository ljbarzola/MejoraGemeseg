import { api } from './auth.service';
import type {
  Arma,
  ArmaRastrillo,
  MaterialRastrillo,
  ArmaSinPuesto,
  ConfigInventario,
  InventarioCP,
  DotacionContrato,
  ArticuloDotacion,
  MovimientoDotacion,
  InventarioPuestos,
  Articulo,
  DatosArma,
  DatosArticulo,
  DatosInspeccion,
  DatosMantenimiento,
  EstadoArma,
  EventoArma,
  InventarioDePuesto,
  InventarioPorContratos,
  LotesArticulo,
  MantenimientoArma,
  PlanCaducidad,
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
/** Lotes de un artículo que caduca, con lo que hay en el rastrillo de cada uno (para elegir de cuál se entrega). */
export const getLotesArticulo = (id: number): Promise<LotesArticulo> => api.get(`${BASE}/articulos/${id}/lotes`).then((r) => r.data);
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
  d: { puestoId?: number | null; guardiaCedula?: string | null; guardiaNombre?: string | null; inspeccion?: DatosInspeccion },
): Promise<Arma> => api.post(`${BASE}/armas/${id}/asignar`, d).then((r) => r.data);
/** Devolver al rastrillo: con `inspeccion` queda anotada la revisión al devolverla (si sale «no apta», el arma queda no operativa). */
export const devolverArma = (id: number, motivo?: string, inspeccion?: DatosInspeccion): Promise<Arma> =>
  api.post(`${BASE}/armas/${id}/devolver`, { motivo, ...(inspeccion ? { inspeccion } : {}) }).then((r) => r.data);
/** Pasar un arma ya asignada a otro guardia u otro puesto, sin pasar por el rastrillo. */
export const moverArma = (
  id: number,
  d: { puestoId?: number | null; guardiaCedula?: string | null; guardiaNombre?: string | null; motivo?: string | null },
): Promise<Arma> => api.post(`${BASE}/armas/${id}/mover`, d).then((r) => r.data);
/** La misma inspección para varias armas. */
export const inspeccionarArmasLote = (armaIds: number[], inspeccion: DatosInspeccion): Promise<{ inspeccionadas: number; resultado: string }> =>
  api.post(`${BASE}/armas/inspecciones-lote`, { armaIds, inspeccion }).then((r) => r.data);

/** Los puestos con lo que tienen hoy (armas y material). */
export const getInventarioPuestos = (): Promise<InventarioPuestos> => api.get(`${BASE}/puestos`).then((r) => r.data);
/** Armas entregadas sin puesto, con su observación (solo lectura; lo ven Operaciones y Contratación Pública). */
export const getArmasSinPuesto = (): Promise<ArmaSinPuesto[]> => api.get(`${BASE}/sin-puesto`).then((r) => r.data);
export const enviarAPuesto = (
  puestoId: number,
  d: { armas: number[]; material: { articuloId: number; cantidad: number; lote?: string | null }[]; guardiaCedula?: string | null; guardiaNombre?: string | null; motivo?: string | null; inspeccion?: DatosInspeccion },
): Promise<{ puesto: string; armas: number; material: number }> => api.post(`${BASE}/puestos/${puestoId}/enviar`, d).then((r) => r.data);
export const retirarDePuesto = (d: {
  puestoId?: number | null;
  puestoNombre?: string | null;
  armas: { id: number; revision: 'BIEN' | 'NOVEDAD' | 'NO_APTA'; observaciones?: string | null }[];
  material: { articuloId: number; cantidad: number; estadoDevuelto: 'NUEVO' | 'USADO' | 'DANADO' }[];
  motivo?: string | null;
}): Promise<{ puesto: string; armas: number; material: number; noAptas: number }> => api.post(`${BASE}/puestos/retirar`, d).then((r) => r.data);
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

export const getConfigInventario = (): Promise<ConfigInventario> => api.get(`${BASE}/config`).then((r) => r.data);
export const guardarConfigInventario = (mantenimientoMeses: number, inspeccionMeses: number): Promise<ConfigInventario> =>
  api.put(`${BASE}/config`, { mantenimientoMeses, inspeccionMeses }).then((r) => r.data);
export const bajaArma = (id: number, motivo: string): Promise<Arma> =>
  api.post(`${BASE}/armas/${id}/baja`, { motivo }).then((r) => r.data);

/** Inspección suelta de un arma (recepción de matriz, entrega o revisión). Queda en el historial. */
export const registrarInspeccionArma = (id: number, d: DatosInspeccion): Promise<Arma> =>
  api.post(`${BASE}/armas/${id}/inspecciones`, d).then((r) => r.data);

/** Lotes con caducidad (chalecos…) y plan de reposición. */
export const getCaducidad = (): Promise<PlanCaducidad> => api.get(`${BASE}/caducidad`).then((r) => r.data);
/** Armas por tipo y por contrato (Dashboard de Contratación Pública, solo lectura). Mismos filtros de tipo de entidad y región. */
export const getInventarioCP = (p: { tipo?: string; region?: string } = {}): Promise<InventarioCP> =>
  api.get(`${BASE}/por-contrato-cp`, { params: { tipo: p.tipo || undefined, region: p.region || undefined } }).then((r) => r.data);
/** «Dotación del contrato»: un solo listado. Cada acción devuelve el listado ya actualizado. */
export const getDotacion = (contratoId: number): Promise<DotacionContrato> => api.get(`${BASE}/dotacion`, { params: { contratoId } }).then((r) => r.data);
export const agregarDotacion = (d: { contratoId: number; puestoId: number | null; articulo: ArticuloDotacion; categoria: string | null; clase: string | null; cantidad: number }): Promise<DotacionContrato> =>
  api.post(`${BASE}/dotacion`, d).then((r) => r.data);
export const editarDotacion = (id: number, d: { puestoId?: number | null; articulo?: ArticuloDotacion; categoria?: string | null; clase?: string | null; serie?: string | null; marca?: string | null; modelo?: string | null; vence?: string | null; cantidad?: number }): Promise<DotacionContrato> =>
  api.patch(`${BASE}/dotacion/${id}`, d).then((r) => r.data);
export const quitarFilaDotacion = (id: number): Promise<DotacionContrato> => api.delete(`${BASE}/dotacion/${id}`).then((r) => r.data);
export const elegirArmaDotacion = (id: number, armaId: number, puestoId: number | null): Promise<DotacionContrato> =>
  api.post(`${BASE}/dotacion/${id}/arma`, { armaId, puestoId }).then((r) => r.data);
export const crearArmaDotacion = (id: number, d: { puestoId: number | null; serie: string; clase: string; categoria: string | null; marca: string | null; modelo: string | null; calibre: string | null; permisoVence: string | null; municiones: number | null }): Promise<DotacionContrato> =>
  api.post(`${BASE}/dotacion/${id}/arma-nueva`, d).then((r) => r.data);
export const quitarArmaDotacion = (id: number): Promise<DotacionContrato> => api.delete(`${BASE}/dotacion/${id}/arma`).then((r) => r.data);
export const corregirArmaDotacion = (id: number, d: { marca: string | null; modelo: string | null; calibre: string | null; permisoVence: string | null }): Promise<DotacionContrato> =>
  api.patch(`${BASE}/dotacion/${id}/arma`, d).then((r) => r.data);
export const deshacerAsignacionDotacion = (id: number, armaId: number): Promise<DotacionContrato> => api.post(`${BASE}/dotacion/${id}/deshacer-asignacion`, { armaId }).then((r) => r.data);
export const deshacerDevolucionDotacion = (d: { armaId: number; puestoId: number; filaId: number | null }): Promise<DotacionContrato> => api.post(`${BASE}/dotacion/deshacer-devolucion`, d).then((r) => r.data);
export const getHistorialDotacion = (contratoId: number): Promise<MovimientoDotacion[]> => api.get(`${BASE}/dotacion/historial`, { params: { contratoId } }).then((r) => r.data);
/** Armas libres en el rastrillo (solo lectura; lo ven Operaciones y Contratación Pública). */
export const getRastrilloCP = (): Promise<ArmaRastrillo[]> => api.get(`${BASE}/rastrillo`).then((r) => r.data);
export const getMaterialRastrillo = (): Promise<MaterialRastrillo> => api.get(`${BASE}/rastrillo/material`).then((r) => r.data);
