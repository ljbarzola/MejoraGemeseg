import { api } from './auth.service';

export type ModeloPrueba = 'gemini-3.5-flash-lite' | 'gemini-3.8-flash' | 'qwen3-vl:2b';

export interface EstadoPrueba { geminiListo: boolean; localListo: boolean; consultasGemini: number; topeGemini: number }

export interface RecursosEquipo {
  cpu: number;
  ramUsadaGb: number;
  ramTotalGb: number;
  gpu: { uso: number; memoriaMb: number; memoriaTotalMb: number; temperatura: number; vatios: number | null } | null;
  modeloCargado: { memoriaMb: number; enGpu: number } | null;
}

export interface ResultadoAnalisis {
  modelo: ModeloPrueba;
  accion: string;
  nivel: 'normal' | 'revisar' | 'alarma';
  respuesta: string;
  alertas?: string[];
  ms: number;
  msCarga: number | null;
  tokensEntrada: number;
  tokensSalida: number;
  costoUsd: number;
}

export const getEstadoPrueba = () => api.get<EstadoPrueba>('/central/prueba-camara/estado', { timeout: 10_000 }).then((r) => r.data);
export const getRecursos = () => api.get<RecursosEquipo>('/central/prueba-camara/recursos', { timeout: 10_000 }).then((r) => r.data);
export const analizarFotos = (body: { modelo: ModeloPrueba; fotos: string[]; pregunta?: string; pensar?: boolean; origen?: string }) =>
  api.post<ResultadoAnalisis>('/central/prueba-camara/analizar', body, { timeout: 300_000 }).then((r) => r.data);
