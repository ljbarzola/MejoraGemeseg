import { api } from './auth.service';

/** Avisos de «datos pendientes» por área (2026-12-16). Backend: `backend/src/modules/datos-pendientes/`. */
export type AreaPendiente = 'OPERACIONES' | 'RRHH' | 'CONTRATACION_PUBLICA';

export interface DatoPendiente {
  id: number;
  area: AreaPendiente;
  /** Tipos conocidos: PUESTO_SIN_DEFINIR, PUESTO_A_CONFIRMAR, PUESTOS_POR_REVISAR, ESTADO_POR_CONFIRMAR, SALIDA_POR_CONFIRMAR, ORDEN_REPETIDA, ORDEN_SIN_FECHAS. Puede venir otro. */
  tipo: string;
  cedula: string | null;
  nombre: string;
  detalle: string;
  /** Lo que decía el Excel de origen (Cedula, Colaborador, Contacto, Cargo, Fecha Ingreso…). */
  datos: Record<string, unknown>;
  creadoEn: string;
  resuelto: boolean;
  /** Id de la persona en el padrón si ya existe; null si todavía no está en la plataforma. */
  personaId: number | null;
  /** Ruta donde se corrige (acceso rápido); null = se resuelve desde la ficha de la persona. */
  destino: string | null;
}

const RUTAS: Record<AreaPendiente, string> = {
  OPERACIONES: '/datos-pendientes/operaciones',
  RRHH: '/datos-pendientes/rrhh',
  CONTRATACION_PUBLICA: '/datos-pendientes/contratacion-publica',
};
export const getDatosPendientes = (area: AreaPendiente): Promise<DatoPendiente[]> => api.get(RUTAS[area]).then((r) => r.data);
export const marcarDatoPendiente = (area: AreaPendiente, id: number, resuelto: boolean) => api.patch(`${RUTAS[area]}/${id}`, { resuelto }).then((r) => r.data);
