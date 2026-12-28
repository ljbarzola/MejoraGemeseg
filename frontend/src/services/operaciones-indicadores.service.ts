import { api } from './auth.service';

export type TipoNegocioFactor = 'PUBLICA' | 'PRIVADA';
export type VistaFactor = 'TODOS' | TipoNegocioFactor;
export type SemaforoFactor = 'VERDE' | 'AMARILLO' | 'ROJO';

/** Un puesto de un contrato activo, con el supervisor que le asignó Operaciones → Supervisión (cronograma vigente) o null. */
export interface PuestoFactor {
  id: number;
  puesto: string;
  entidad: string;
  contratoId: number;
  contrato: string;
  provincia: string;
  tipo: TipoNegocioFactor;
  /** Uno o dos, sin rango; vacío = sin supervisor. */
  supervisores: { clave: string; nombre: string }[];
}

export interface FactorSupervisores {
  /** Máximo recomendado de puestos por supervisor. */
  umbral: number;
  umbralPorDefecto: number;
  umbralMin: number;
  umbralMax: number;
  puestos: PuestoFactor[];
}

const BASE = '/operaciones/indicadores';

/** Puestos activos con su supervisor asignado (cronogramas de Supervisión vigentes) y el máximo recomendado por supervisor. */
export const getFactorSupervisores = (): Promise<FactorSupervisores> => api.get(`${BASE}/factor-supervisores`).then((r) => r.data);
export const guardarUmbralFactorSupervisores = (umbral: number): Promise<FactorSupervisores> =>
  api.put(`${BASE}/factor-supervisores/umbral`, { umbral }).then((r) => r.data);
