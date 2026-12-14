export type TipoArticulo = 'UNIFORME' | 'IMPLEMENTO' | 'MUNICION';
export type TipoMovimiento = 'ENTRADA' | 'ENTREGA' | 'DEVOLUCION' | 'BAJA' | 'AJUSTE';
export type EstadoStock = 'SIN_STOCK' | 'BAJO_MINIMO' | 'NORMAL' | 'SOBRE_MAXIMO';
export type EstadoArma = 'DISPONIBLE' | 'ASIGNADA' | 'MANTENIMIENTO' | 'BAJA';
export type EstadoPermiso = 'SIN_PERMISO' | 'VIGENTE' | 'POR_VENCER' | 'VENCIDO';
/** Mantenimiento = la revisión a fondo del arma. Es distinto de la vigencia del permiso. */
export type EstadoMantenimiento = 'AL_DIA' | 'POR_VENCER' | 'VENCIDO' | 'SIN_REGISTRO';
export type ClaseArma = 'PISTOLA' | 'REVOLVER' | 'ESCOPETA' | 'OTRA';
export type CategoriaArma = 'LETAL' | 'TRAUMATICA' | 'FOGUEO' | 'LETAL_MOVIL';

export const TIPOS_ARTICULO: TipoArticulo[] = ['UNIFORME', 'IMPLEMENTO', 'MUNICION'];
export const TIPO_ARTICULO_LABEL: Record<TipoArticulo, string> = {
  UNIFORME: 'Uniforme',
  IMPLEMENTO: 'Implemento',
  MUNICION: 'Munición',
};
export const TIPO_MOVIMIENTO_LABEL: Record<TipoMovimiento, string> = {
  ENTRADA: 'Entrada',
  ENTREGA: 'Entrega',
  DEVOLUCION: 'Devolución',
  BAJA: 'Baja',
  AJUSTE: 'Ajuste',
};
export const ESTADO_STOCK_LABEL: Record<EstadoStock, string> = {
  SIN_STOCK: 'Agotado',
  BAJO_MINIMO: 'Por reponer',
  NORMAL: 'Normal',
  SOBRE_MAXIMO: 'Sobre el máximo',
};
export const ESTADO_ARMA_LABEL: Record<EstadoArma, string> = {
  DISPONIBLE: 'Disponible',
  ASIGNADA: 'Asignada',
  MANTENIMIENTO: 'En mantenimiento',
  BAJA: 'De baja',
};
export const ESTADO_PERMISO_LABEL: Record<EstadoPermiso, string> = {
  SIN_PERMISO: 'Sin permiso registrado',
  VIGENTE: 'Vigente',
  POR_VENCER: 'Por vencer',
  VENCIDO: 'Vencido',
};
export const ESTADO_MANTENIMIENTO_LABEL: Record<EstadoMantenimiento, string> = {
  AL_DIA: 'Al día',
  POR_VENCER: 'Por vencer',
  VENCIDO: 'Vencido',
  SIN_REGISTRO: 'Sin registro',
};
/** Listas del mantenimiento: las mismas claves que el servidor (inventario.util.ts). */
export type TipoMantenimiento = 'PREVENTIVO' | 'CORRECTIVO' | 'INSPECCION' | 'INCIDENTE';
export type TrabajoMantenimiento =
  | 'LIMPIEZA_LUBRICACION' | 'PRUEBA_FUNCIONAMIENTO' | 'CAMBIO_PIEZAS' | 'CANON_ANIMA'
  | 'RESORTES' | 'CARGADORES' | 'AJUSTE_CALIBRACION' | 'PRUEBA_TIRO';
export type ResultadoMantenimiento = 'APTA' | 'APTA_OBSERVACIONES' | 'NO_APTA';
export const TIPO_MANTENIMIENTO_LABEL: Record<TipoMantenimiento, string> = {
  PREVENTIVO: 'Preventivo / limpieza',
  CORRECTIVO: 'Correctivo / reparación',
  INSPECCION: 'Inspección técnica',
  INCIDENTE: 'Revisión por disparo o incidente',
};
export const TRABAJO_MANTENIMIENTO_LABEL: Record<TrabajoMantenimiento, string> = {
  LIMPIEZA_LUBRICACION: 'Limpieza y lubricación',
  PRUEBA_FUNCIONAMIENTO: 'Revisión de funcionamiento (prueba en seco)',
  CAMBIO_PIEZAS: 'Cambio de piezas',
  CANON_ANIMA: 'Revisión del cañón y ánima',
  RESORTES: 'Revisión de resortes',
  CARGADORES: 'Revisión del cargador o cargadores',
  AJUSTE_CALIBRACION: 'Ajuste o calibración',
  PRUEBA_TIRO: 'Prueba de tiro',
};
export const RESULTADO_MANTENIMIENTO_LABEL: Record<ResultadoMantenimiento, string> = {
  APTA: 'Apta para servicio',
  APTA_OBSERVACIONES: 'Apta con observaciones',
  NO_APTA: 'No apta, requiere reparación',
};
export const CATEGORIA_ARMA_LABEL: Record<CategoriaArma, string> = {
  LETAL: 'Letal',
  TRAUMATICA: 'Traumática',
  FOGUEO: 'De fogueo',
  LETAL_MOVIL: 'Letal móvil',
};
export const CLASE_ARMA_LABEL: Record<ClaseArma, string> = {
  PISTOLA: 'Pistola',
  REVOLVER: 'Revólver',
  ESCOPETA: 'Escopeta',
  OTRA: 'Otra',
};

export interface Articulo {
  id: number;
  tipo: TipoArticulo;
  nombre: string;
  variante: string;
  unidad: string;
  stockMinimo: number;
  stockMaximo: number | null;
  activo: boolean;
  enBodega: number;
  entregado: number;
  total: number;
  estado: EstadoStock;
  alerta: boolean;
  reponer: number;
}

export interface MovimientoInventario {
  id: number;
  articuloId: number;
  articulo: string;
  variante: string;
  tipoArticulo: TipoArticulo;
  unidad: string;
  tipo: TipoMovimiento;
  cantidad: number;
  fecha: string;
  puestoNombre: string | null;
  guardiaNombre: string | null;
  guardiaCedula: string | null;
  estadoDevuelto: 'NUEVO' | 'USADO' | 'DANADO' | null;
  motivo: string | null;
  documento: string | null;
  porNombre: string;
  createdAt: string;
}

export interface NuevoMovimiento {
  articuloId: number;
  tipo: TipoMovimiento;
  cantidad: number;
  fecha?: string;
  puestoId?: number | null;
  guardiaCedula?: string | null;
  guardiaNombre?: string | null;
  estadoDevuelto?: 'NUEVO' | 'USADO' | 'DANADO' | null;
  motivo?: string | null;
  documento?: string | null;
}

export interface Tenencia {
  articuloId: number;
  articulo: string;
  variante: string;
  tipoArticulo: TipoArticulo;
  unidad: string;
  tenedor: string;
  tenedorTipo: 'GUARDIA' | 'PUESTO';
  nombre: string;
  cedula: string | null;
  puestoNombre: string | null;
  cantidad: number;
  ultimaFecha: string | null;
}

export interface Arma {
  id: number;
  serie: string;
  clase: ClaseArma;
  marca: string | null;
  modelo: string | null;
  calibre: string | null;
  estado: EstadoArma;
  puestoId: number | null;
  puestoNombre: string | null;
  guardiaCedula: string | null;
  guardiaNombre: string | null;
  asignadaAt: string | null;
  permisoNumero: string | null;
  permisoVence: string | null;
  permiso: EstadoPermiso;
  diasParaVencer: number | null;
  notas: string | null;
  /** La nota empieza por «CORREGIR»: un dato del Excel de la carga inicial quedó con duda. */
  requiereCorreccion: boolean;
  categoria: CategoriaArma | null;
  municiones: number | null;
  ciudad: string | null;
  uso: string | null;
  /** Fecha del mantenimiento más reciente (null = sin registro). */
  ultimoMantenimiento: string | null;
  /** Cómo salió el último mantenimiento (null si no se anotó). */
  ultimoResultadoMantenimiento: ResultadoMantenimiento | null;
  /** Día en que se cumple el plazo del último mantenimiento. */
  proximoMantenimiento: string | null;
  mantenimiento: EstadoMantenimiento;
  /** Días que faltan para cumplir el plazo (negativo = ya pasó). */
  diasParaMantenimiento: number | null;
}

export interface MantenimientoArma {
  id: number;
  fecha: string;
  realizadoPor: string;
  observaciones: string | null;
  registradoPorNombre: string;
  createdAt: string;
  /** Null en los registros anteriores a estos campos. */
  tipo: TipoMantenimiento | null;
  trabajos: TrabajoMantenimiento[];
  piezas: string[];
  resultado: ResultadoMantenimiento | null;
  costo: number | null;
}

export interface DatosMantenimiento {
  fecha: string;
  realizadoPor: string;
  observaciones?: string | null;
  tipo?: TipoMantenimiento | null;
  trabajos?: TrabajoMantenimiento[];
  piezas?: string[];
  resultado?: ResultadoMantenimiento | null;
  costo?: number | null;
}

export interface EventoArma {
  id: number;
  tipo: string;
  detalle: string | null;
  puestoNombre: string | null;
  guardiaNombre: string | null;
  porNombre: string;
  createdAt: string;
}

export interface ResumenInventario {
  fecha: string;
  articulos: { total: number; porReponer: number; sobreMaximo: number };
  armas: {
    total: number;
    asignadas: number;
    disponibles: number;
    mantenimiento: number;
    permisosVencidos: number;
    permisosPorVencer: number;
    sinPermiso: number;
  };
  reposicion: {
    id: number;
    tipo: TipoArticulo;
    nombre: string;
    variante: string;
    unidad: string;
    enBodega: number;
    stockMinimo: number;
    reponer: number;
    estado: EstadoStock;
  }[];
  permisos: {
    id: number;
    serie: string;
    clase: ClaseArma;
    marca: string | null;
    modelo: string | null;
    estado: EstadoArma;
    permisoNumero: string | null;
    permisoVence: string | null;
    permiso: EstadoPermiso;
    diasParaVencer: number | null;
  }[];
}

export interface DatosArma {
  serie?: string;
  clase?: ClaseArma;
  marca?: string | null;
  modelo?: string | null;
  calibre?: string | null;
  permisoNumero?: string | null;
  permisoVence?: string | null;
  notas?: string | null;
  categoria?: CategoriaArma | null;
  municiones?: number | null;
  ciudad?: string | null;
  uso?: string | null;
}

/** Respuesta de «Importar desde Excel» (vista previa o carga hecha). */
export interface ResultadoImportacion {
  confirmado: boolean;
  avisos: string[];
  armas: {
    enElExcel: number;
    nuevas: number;
    yaRegistradas: number;
    paraCorregir: { serie: string; puesto: string | null; nota: string }[];
  };
  chalecos: {
    articulo: string;
    filasACargar: number;
    unidades: number;
    enBodega: number;
    enPuestos: number;
    filasEnCero: number;
    yaCargados: boolean;
  };
  accesorios: {
    aCargar: { nombre: string; variante: string; tipo: string; cantidad: number; yaCargado: boolean }[];
    sinCantidad: number;
  };
  /** Puestos del Excel que ya existen en la aplicación (se enlazan) y los que aún no (quedan por nombre). */
  puestos: { enlazados: string[]; sinEnlazar: string[] };
}

/** Para sumar el equipo sin mezclar cosas: los chalecos y la munición van aparte; lo demás es «otro equipo». */
export type ClaseEquipo = 'CHALECO' | 'MUNICION' | 'OTRO';

/** Armas y equipo de un puesto de un contrato (pestaña «Armas y equipo» del contrato en Operaciones). */
export interface InventarioDePuesto {
  puestoId: number;
  nombre: string;
  armas: {
    id: number;
    serie: string;
    clase: ClaseArma;
    marca: string | null;
    modelo: string | null;
    calibre: string | null;
    categoria: CategoriaArma | null;
    municiones: number | null;
    permisoVence: string | null;
    permiso: EstadoPermiso;
    requiereCorreccion: boolean;
  }[];
  equipo: { articuloId: number; articulo: string; variante: string; unidad: string; clase: ClaseEquipo; cantidad: number }[];
  totalArmas: number;
  totalEquipo: number;
  chalecos: number;
  municion: number;
  otroEquipo: number;
}

/** Un contrato con lo que tiene en sus puestos (pestaña «Por contrato» de Inventario). */
export interface InventarioDeContrato {
  contratoId: number;
  numero: string;
  entidad: string;
  tipoEntidad: 'PUBLICA' | 'PRIVADA';
  estado: string;
  fechaInicio: string | null;
  fechaFin: string | null;
  puestos: number;
  armas: number;
  armasPorVencer: number;
  armasVencidas: number;
  armasPorCorregir: number;
  chalecos: number;
  municion: number;
  otroEquipo: number;
}

export interface InventarioPorContratos {
  contratos: InventarioDeContrato[];
  /** Lo que no se pudo atar a un puesto de la aplicación (nombre que no coincide, o entregado a un guardia). */
  sinEnlazar: { armas: number; chalecos: number; municion: number; otroEquipo: number; puestos: string[] };
  /** Lo que está guardado y no asignado. */
  rastrillo: { armas: number; chalecos: number; municion: number; otroEquipo: number };
  /** Contratos + sin enlazar + rastrillo: debe coincidir con el Resumen. */
  totales: { armas: number; chalecos: number; municion: number; otroEquipo: number };
}

export interface DatosArticulo {
  tipo?: TipoArticulo;
  nombre?: string;
  variante?: string;
  unidad?: string;
  stockMinimo?: number;
  stockMaximo?: number | null;
  activo?: boolean;
}
