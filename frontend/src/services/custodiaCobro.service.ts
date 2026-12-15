// Fase 2 (2026-12-15): inicio de custodia («Por salir», aviso «sin iniciar») y hechos del viaje para el cobro.
// Archivo aparte a propósito (no toca custodia.service.ts). Operaciones nunca ve ni manda dinero aquí.
import { api } from './auth.service';

export interface ConfigInicio { sinIniciarMin: number; porSalirMin: number }

export interface ViajePorSalir {
  custodiaId: number;
  numeroGuia: string;
  cliente: string;
  placa: string;
  tipo: string;
  programadaEn: string;
  minutosParaSalir: number;
  conFoto: boolean;
  alertaAbierta: boolean;
  custodioNombre?: string | null;
  custodioTelefono?: string | null;
}
export interface PorSalirRespuesta { ahora: string; porSalirMin: number; sinIniciarMin: number; viajes: ViajePorSalir[] }

export const getConfigInicio = () => api.get('/custodias/inicio/config').then((r) => r.data as ConfigInicio);
export const guardarConfigInicio = (d: Partial<ConfigInicio>) => api.put('/custodias/inicio/config', d).then((r) => r.data as ConfigInicio);
export const getPorSalir = () => api.get('/custodias/inicio/por-salir').then((r) => r.data as PorSalirRespuesta);

export type TipoNovedadCobro = 'ESPERA_CLIENTE' | 'KM_ADICIONALES' | 'GASTO_ADICIONAL' | 'CUSTODIO_EXTRA' | 'PERNOCTA' | 'VEHICULO_DANADO' | 'OTRO';
export const ETIQUETA_NOVEDAD_COBRO: Record<TipoNovedadCobro, string> = {
  ESPERA_CLIENTE: 'Espera extra del cliente',
  KM_ADICIONALES: 'Km adicionales',
  GASTO_ADICIONAL: 'Gasto adicional',
  CUSTODIO_EXTRA: 'Custodio extra',
  PERNOCTA: 'Pernocta',
  VEHICULO_DANADO: 'Vehículo dañado',
  OTRO: 'Otra novedad cobrable',
};
/** Ayuda corta de cada tipo, para elegir bien. */
export const AYUDA_NOVEDAD_COBRO: Record<TipoNovedadCobro, string> = {
  ESPERA_CLIENTE: 'El cliente hizo esperar al equipo (en origen o destino) más de lo normal.',
  KM_ADICIONALES: 'Se recorrieron más km de la ruta acordada (desvío, otro destino…).',
  GASTO_ADICIONAL: 'Peaje, parqueo, combustible u otro gasto que no estaba previsto.',
  CUSTODIO_EXTRA: 'Hizo falta más personal del previsto.',
  PERNOCTA: 'El equipo tuvo que quedarse a dormir.',
  VEHICULO_DANADO: 'Daño al vehículo por causa del cliente o de la ruta.',
  OTRO: 'Cualquier otra cosa que Contabilidad deba cobrar.',
};
/** Unidad de la cantidad (sin unidad = no se pide cantidad). Nunca dinero: el precio lo pone Contabilidad. */
export const UNIDAD_NOVEDAD_COBRO: Partial<Record<TipoNovedadCobro, { corta: string; larga: string; max: number }>> = {
  ESPERA_CLIENTE: { corta: 'h', larga: 'Horas de espera extra', max: 72 },
  KM_ADICIONALES: { corta: 'km', larga: 'Km adicionales', max: 5000 },
  CUSTODIO_EXTRA: { corta: 'custodios', larga: 'Custodios extra', max: 20 },
  PERNOCTA: { corta: 'noches', larga: 'Noches', max: 30 },
};
export interface NovedadCobro {
  id: string;
  tipo: TipoNovedadCobro;
  cantidad: number | null;
  detalle: string;
  registradoPor: string | null;
  registradoEn: string | null;
}
/** «Espera extra del cliente: 2 h». */
export function tituloNovedad(n: Pick<NovedadCobro, 'tipo' | 'cantidad'>): string {
  const u = UNIDAD_NOVEDAD_COBRO[n.tipo];
  return `${ETIQUETA_NOVEDAD_COBRO[n.tipo]}${u && n.cantidad !== null ? `: ${String(n.cantidad).replace('.', ',')} ${u.corta}` : ''}`;
}

export interface HechosCobro {
  custodiaId: number;
  numeroGuia: string;
  estado: string;
  horaProgramada: string | null;
  salidaReal: string | null;
  llegada: string | null;
  esperaCalculadaHoras: number | null;
  esperaHoras: number | null;
  kmExtra: number | null;
  novedades: NovedadCobro[];
  guiaFirmada: { digital: boolean; manual: boolean | null; valor: boolean };
  observacionesConta: string;
  actualizadoEn: string | null;
  actualizadoPor: string | null;
  facturaNumero: string | null;
  facturado: boolean;
  delCampo: { tipo: string; texto: string; ocurridoEn: string; autor: string | null }[];
}
export interface DatosViajeCobroEnvio {
  horaProgramada?: string | null;
  guiaFirmadaManual: boolean | null;
  observacionesConta: string;
}

export const getHechosCobro = (id: number) => api.get(`/custodias/${id}/cobro-hechos`).then((r) => r.data as HechosCobro);
export const guardarHechosCobro = (id: number, d: DatosViajeCobroEnvio) => api.put(`/custodias/${id}/cobro-hechos`, d).then((r) => r.data as HechosCobro);
export const registrarNovedadCobro = (id: number, d: { tipo: TipoNovedadCobro; cantidad: number | null; detalle: string }) =>
  api.post(`/custodias/${id}/cobro-novedades`, d).then((r) => r.data as HechosCobro);
export const quitarNovedadCobro = (id: number, novedadId: string) =>
  api.delete(`/custodias/${id}/cobro-novedades/${encodeURIComponent(novedadId)}`).then((r) => r.data as HechosCobro);
