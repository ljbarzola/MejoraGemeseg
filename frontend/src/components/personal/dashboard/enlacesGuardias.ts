import { VACIO, filtroDeFecha, filtroDeValores, type FiltrosColumna } from '../../../utils/columnFilters';

/** `state` para abrir /rrhh/guardias ya filtrado; la pantalla muestra además la columna filtrada. */
export const estadoGuardias = (filtros: FiltrosColumna, situacion: 'EN_SERVICIO' | 'FUERA' = 'EN_SERVICIO') =>
  ({ state: { filtrosGuardias: { situacion: filtroDeValores([situacion]), ...filtros } } });

const sinFecha = filtroDeFecha({ atajo: '', desde: '', hasta: '', sinFecha: true });

export const FILTRO_GUARDIAS = {
  vencidos: { entrenamiento: filtroDeValores(['VENCIDO']) },
  porVencer: { entrenamiento: filtroDeValores(['POR_VENCER']) },
  conCarpetaCompleta: { faltantes: filtroDeValores(['NADA']) },
  conFaltantes: (etiquetas: string[]) => ({ faltantes: filtroDeValores(etiquetas) }),
  sinCarpeta: { carpeta: filtroDeValores(['SIN', 'SIN_LEER']) },
  sinFechaIngreso: { ingreso: sinFecha },
  sinCargo: { cargo: filtroDeValores([VACIO]) },
  sinFechaSalida: { salida: sinFecha },
  // El motivo de relleno cuenta como «sin motivo» (igual que la cifra del Resumen).
  sinMotivo: { motivo: filtroDeValores([VACIO, 'Sin motivo registrado']) },
} satisfies Record<string, FiltrosColumna | ((e: string[]) => FiltrosColumna)>;
