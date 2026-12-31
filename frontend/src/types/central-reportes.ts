import type { EstadoEvento } from './central';

export interface EventoHistorico {
  id: number;
  creadoEn: string;
  cuentaNumero: string;
  cuentaNombre: string | null;
  codigo: string;
  titulo: string;
  prioridad: number;
  estado: EstadoEvento;
  operadorNombre: string | null;
  tomadoEn: string | null;
  cerradoEn: string | null;
  cerradoPorNombre: string | null;
  resolucion: string | null;
  categorizacion: string | null;
  observacion: string | null;
  segundosTomar: number | null;
  segundosCerrar: number | null;
}

export interface Historico {
  desde: string;
  hasta: string;
  tope: number;
  total: number;
  eventos: EventoHistorico[];
}

export interface OperadorReporte {
  userId: number;
  nombre: string;
  tomados: number;
  cerrados: number;
  segundosHastaTomar: number | null;
  segundosAtencion: number | null;
}

export interface Conteo { nombre: string; total: number }

export interface CuentaReporte {
  numero: string;
  nombre: string | null;
  total: number;
  sinResolucion: number;
  resoluciones: Conteo[];
}

export interface Reportes {
  desde: string;
  hasta: string;
  total: number;
  operadores: OperadorReporte[];
  codigos: { codigo: string; titulo: string; total: number }[];
  resoluciones: Conteo[];
  categorizaciones: Conteo[];
  horas: { hora: number; total: number }[];
  cuentas: CuentaReporte[];
}
