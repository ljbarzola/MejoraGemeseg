import type { IndicadorDef } from '../evolucion.types';
import { INDICADORES_CONTABILIDAD } from './contabilidad.series';
import { INDICADORES_RRHH } from './rrhh.series';
import { INDICADORES_CUSTODIAS } from './custodias.series';
import { INDICADORES_CACAO } from './cacao.series';
import { INDICADORES_OPERACIONES } from './operaciones.series';
import { INDICADORES_VENTAS } from './ventas.series';
import { INDICADORES_OTROS } from './otros.series';

/** Todos los indicadores de evolución. Para sumar uno: agregarlo a la lista de su módulo (cada módulo tiene su archivo). */
export const INDICADORES: IndicadorDef[] = [
  ...INDICADORES_CONTABILIDAD,
  ...INDICADORES_RRHH,
  ...INDICADORES_CUSTODIAS,
  ...INDICADORES_CACAO,
  ...INDICADORES_OPERACIONES,
  ...INDICADORES_VENTAS,
  ...INDICADORES_OTROS,
];

export const buscarIndicador = (modulo: string, clave: string): IndicadorDef | undefined =>
  INDICADORES.find((d) => d.modulo === modulo && d.clave === clave);
