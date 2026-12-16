import type { PrismaService } from '../../prisma/prisma.service';
import type { OrigenPunto, PuntoMes } from '../../common/utils/serie-mensual.util';

export type Unidad = 'usd' | 'n' | 'kg' | 'pct' | 'dias';
export type TipoGrafico = 'linea' | 'barras' | 'barras-apiladas';

export interface SerieDef {
  /** Clave estable de la serie dentro del indicador (también es la «dimensión» de KpiFotoMensual). */
  clave: string;
  nombre: string;
  color: string;
}

/** Contexto con el que se calcula un indicador: una empresa y la lista de meses pedida (incluye los 12 del año anterior). */
export interface CtxSerie {
  prisma: PrismaService;
  companyId: number;
  /** Meses YYYY-MM, del más viejo al más nuevo. */
  meses: string[];
  /** Primer día (YYYY-MM-DD) del primer mes. */
  desde: string;
  /** Último día (YYYY-MM-DD) del último mes. */
  hasta: string;
  /** Mes actual de Ecuador. */
  mesActual: string;
}

/** Resultado de calcular: por clave de serie, mes → valor. Lo que falte se rellena según `vacio`. */
export type ResultadoSerie = Record<string, Map<string, number>>;

export interface IndicadorDef {
  modulo: string;
  /** Sección de permisos que da acceso (se exige «Ver»). */
  seccion: string;
  /** Clave dentro del módulo: `/evolucion/<modulo>/<clave>/serie`. */
  clave: string;
  titulo: string;
  ayuda?: string;
  unidad: Unidad;
  tipo: TipoGrafico;
  /** `flujo`: lo ocurrido en el mes (el mes en curso está incompleto). `stock`: una foto al cierre del mes. */
  valor: 'flujo' | 'stock';
  /** `cero`: un mes sin hechos vale 0. `hueco`: no hay dato, se dibuja como hueco. */
  vacio: 'cero' | 'hueco';
  series: SerieDef[];
  /** Ruta del módulo en la app (enlace desde la Dashboard de Gerencia). */
  ruta: string;
  /** Aparece como mini-línea en la Dashboard de Gerencia; `serieResumen` = serie cuya cifra se muestra. */
  principal?: { orden: number; serieResumen: string };
  /**
   * R+F: se reconstruye, pero un dato editable reescribe el pasado → el cierre de cada mes se congela en
   * KpiFotoMensual (los meses reconstruidos se pintan punteados).
   */
  congelar?: boolean;
  /**
   * F: no se puede reconstruir (solo existe el estado de hoy). `calcularAhora` da el valor de hoy por serie;
   * se anota en KpiFotoMensual al abrir el gráfico y con el cierre mensual, y la línea cuenta desde ese día.
   */
  foto?: { calcularAhora: (ctx: CtxSerie) => Promise<Record<string, number>> };
  calcular: (ctx: CtxSerie) => Promise<ResultadoSerie>;
}

export interface SerieRespuesta {
  clave: string;
  nombre: string;
  color: string;
  puntos: PuntoMes[];
  /** El mismo tramo, 12 meses antes (para comparar con el año anterior). */
  anioAnterior: PuntoMes[];
}

export interface IndicadorRespuesta {
  modulo: string;
  clave: string;
  titulo: string;
  ayuda: string | null;
  unidad: Unidad;
  tipo: TipoGrafico;
  valor: 'flujo' | 'stock';
  ruta: string;
  mesActual: string;
  meses: number;
  /** Hay meses reconstruidos / foto que se pintan distinto. */
  aproximada: boolean;
  /** Solo para indicadores de foto: primer mes con dato. */
  cuentaDesde: string | null;
  series: SerieRespuesta[];
}

export type { OrigenPunto };
