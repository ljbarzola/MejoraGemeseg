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
  SIN_PERMISO: 'Sin fecha',
  VIGENTE: 'Vigente',
  POR_VENCER: 'Vence en 90 días o menos',
  VENCIDO: 'Vencido',
};
/** Cómo está el arma por mantenimiento (el permiso va aparte). */
export type SituacionMantenimiento = 'EN_MANTENIMIENTO' | 'NO_APTA' | 'VENCIDO' | 'AL_DIA' | 'SIN_DATO';
export const SITUACION_MANTENIMIENTO_LABEL: Record<SituacionMantenimiento, string> = {
  EN_MANTENIMIENTO: 'En mantenimiento',
  NO_APTA: 'No apta',
  VENCIDO: 'Mantenimiento vencido',
  AL_DIA: 'Al día',
  SIN_DATO: 'Sin dato',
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
  /** Meses de vida útil: con ellos el artículo «caduca» (chalecos). null = no caduca. */
  vidaUtilMeses?: number | null;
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
  puestoId?: number | null;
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
  /** Caducidad del lote que entra (solo ENTRADA). */
  vence?: string | null;
  /** Lote que se entrega (solo ENTREGA de lo que caduca): su fecha de caducidad. Sin esto el servidor toma el vigente que vence antes. */
  lote?: string | null;
  /** Se confirmó en pantalla que se entrega un lote vencido. */
  confirmarVencido?: boolean;
}

export interface LotesArticulo {
  fecha: string;
  /** El artículo caduca (tiene vida útil o lotes con fecha). */
  caduca: boolean;
  lotes: { vence: string; disponible: number; estado: 'VENCIDO' | 'POR_VENCER_30' | 'POR_VENCER_90' | 'VIGENTE'; dias: number }[];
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
  puestoId?: number | null;
  puestoNombre: string | null;
  cantidad: number;
  ultimaFecha: string | null;
  /** Caducidad del lote que vence primero de lo que tiene (null: no caduca o se entregó antes de anotar el lote). */
  caduca?: string | null;
  /** Cuántas unidades suyas ya están vencidas. */
  vencidas?: number;
}

export type ArticuloDotacion = 'ARMA' | 'CHALECO' | 'MUNICION';
/** Una fila del listado «Dotación del contrato»: un arma, un chaleco o municiones. */
export interface FilaDotacion {
  id: number;
  contratoId: number;
  /** Nulo = para todo el contrato. */
  puestoId: number | null;
  puestoNombre: string | null;
  articulo: ArticuloDotacion;
  categoria: string | null;
  clase: string | null;
  cantidad: number;
  /** REQUISITO: la agregó una persona. ENTREGA: viene de algo ya entregado. */
  origen: 'REQUISITO' | 'ENTREGA';
  serie: string | null;
  marca: string | null;
  modelo: string | null;
  /** Caducidad del chaleco. */
  vence: string | null;
  detalle: string | null;
  arma: { id: number; serie: string; clase: string; categoria: string | null; marca: string | null; modelo: string | null; calibre: string | null; permisoVence: string | null; permiso: EstadoPermiso; diasParaVencer: number | null; situacionMantenimiento: SituacionMantenimiento; municiones: number | null; ciudad: string | null } | null;
}
/** Una línea del historial del listado: entrega, devolución o corrección de un arma, o algo anotado en el listado. */
export interface MovimientoDotacion {
  clave: string;
  tipo: string;
  fecha: string;
  porNombre: string;
  puestoNombre: string | null;
  detalle: string | null;
  serie: string | null;
}
export interface DotacionContrato {
  contratoId: number;
  numero: string;
  entidad: string;
  puestos: { id: number; nombre: string }[];
  filas: FilaDotacion[];
}

export interface Arma {
  situacionMantenimiento: SituacionMantenimiento;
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
  /** Fase 1: sin mantenimiento ni permiso vencido, sin «no apta» pendiente y fuera de mantenimiento. null = de baja. */
  operativa: boolean | null;
  motivosNoOperativa: string[];
  ultimaInspeccion: { resultado: ResultadoMantenimiento; momento: MomentoInspeccion; fecha: string } | null;
  /** Inspección con plazo: la inspección o el mantenimiento más reciente (un mantenimiento cuenta como inspección). null = nunca. */
  ultimaRevision: string | null;
  origenRevision: 'INSPECCION' | 'MANTENIMIENTO' | null;
  diasDesdeRevision: number | null;
  /** AL_DIA, POR_VENCER (faltan 30 días o menos), VENCIDO o SIN_REGISTRO (nunca). */
  inspeccion: EstadoMantenimiento;
  inspeccionPendiente: boolean;
  proximaInspeccion: string | null;
  diasParaInspeccion: number | null;
  /** Permiso de PORTE (el de tenencia es permisoNumero/permisoVence). */
  permisoPorteNumero: string | null;
  permisoPorteVence: string | null;
  permisoPorte: EstadoPermiso;
  diasParaVencerPorte: number | null;
  /** De dónde vino el arma: compra, regreso de un puesto, reparación… */
  origen: string | null;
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
    /** Armas de baja: no cuentan en el total. */
    bajas?: number;
    asignadas: number;
    disponibles: number;
    mantenimiento: number;
    permisosVencidos: number;
    permisosPorVencer: number;
    sinPermiso: number;
    operativas: number;
    /** % de armas operativas (null si no hay armas vigentes). */
    porcentajeOperativas: number | null;
    sinMantenimiento: number;
  };
  noOperativas: { id: number; serie: string; clase: ClaseArma; marca: string | null; modelo: string | null; estado: EstadoArma; motivos: string[] }[];
  caducidad: { vencidas: number; vencen30: number; vencen90: number; vigentes: number; reponer: number };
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
  /** Lo que hay en el rastrillo (la bodega o armería de Gemeseg). */
  rastrillo: {
    armasOperativas: number;
    armasNoOperativas: number;
    armasEnMantenimiento: number;
    porClase: Partial<Record<ClaseArma, number>>;
    chalecos: number;
    uniformes: number;
    municion: number;
    otroEquipo: number;
    material: { id: number; nombre: string; variante: string; unidad: string; enBodega: number; categoria: 'CHALECO' | 'UNIFORME' | 'MUNICION' | 'OTRO' }[];
  };
  inspecciones: {
    plazoMeses: number;
    pendientes: number;
    nunca: number;
    vencidas: number;
    porVencer: number;
    lista: { id: number; serie: string; clase: ClaseArma; estado: EstadoArma; ultima: string | null; dias: number | null; origen: 'INSPECCION' | 'MANTENIMIENTO' | null; tiene: string }[];
  };
  /** Puestos de contratos terminados que todavía tienen armas o material. */
  contratosTerminados: { puestoId: number | null; puesto: string; contratoNumero: string | null; entidad: string; armas: number; equipo: number }[];
  permisos: {
    tipo: 'TENENCIA' | 'PORTE';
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
    /** Guardia y puesto que la tienen, o «En el rastrillo». */
    tiene: string;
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
  permisoPorteNumero?: string | null;
  permisoPorteVence?: string | null;
  /** De dónde vino el arma (compra, regreso de un puesto, reparación…). */
  origen?: string | null;
  /** Solo al registrar: inspección al recibirla. */
  inspeccion?: DatosInspeccion;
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
  vidaUtilMeses?: number | null;
}

// ───────────── Fase 1 (2026-12-15): inspección del arma y caducidad ─────────────

export type MomentoInspeccion = 'RECEPCION' | 'ASIGNACION' | 'DEVOLUCION' | 'REVISION';
export type ItemInspeccion = 'CANON' | 'CORREDERA' | 'OXIDO' | 'CARGADORES' | 'SERIE' | 'ESTADO_GENERAL';
/** Mismas claves que el servidor (inventario.util.ts); el orden es el de la pantalla. */
export const ITEMS_INSPECCION: ItemInspeccion[] = ['CANON', 'CORREDERA', 'OXIDO', 'CARGADORES', 'SERIE', 'ESTADO_GENERAL'];
export const ITEM_INSPECCION_LABEL: Record<ItemInspeccion, string> = {
  CANON: 'Cañón sin torceduras ni obstrucciones',
  CORREDERA: 'Corredera o cerrojo y mecanismo en buen estado',
  OXIDO: 'Sin óxido ni golpes',
  CARGADORES: 'Cargadores completos y funcionando',
  SERIE: 'Número de serie legible',
  ESTADO_GENERAL: 'Estado general bueno',
};
export const MOMENTO_INSPECCION_LABEL: Record<MomentoInspeccion, string> = {
  RECEPCION: 'Al recibirla',
  ASIGNACION: 'Al asignarla',
  DEVOLUCION: 'Al devolverla',
  REVISION: 'Revisión periódica',
};

/** Un puesto con lo que tiene hoy (pestaña «Puestos»). `puestoId` null = nombre cargado del Excel que no existe en la aplicación. */
export type CategoriaMaterial = 'CHALECO' | 'UNIFORME' | 'MUNICION' | 'OTRO';
export interface PuestoInventario {
  key: string;
  puestoId: number | null;
  nombre: string;
  contratoId: number | null;
  contratoNumero: string | null;
  contratoEstado: string | null;
  contratoFechaFin: string | null;
  contratoTerminado: boolean;
  /** Contrato activo que todavía no empieza (su fecha de inicio es futura). */
  contratoPorIniciar?: boolean;
  /** Orden sin fechas reales («POR COMPLETAR…»): no está terminada, sus fechas son de relleno. */
  contratoSinFechas?: boolean;
  entidad: string;
  tipoEntidad: string | null;
  armas: Arma[];
  equipo: { articuloId: number; articulo: string; variante: string; unidad: string; categoria: CategoriaMaterial; cantidad: number; tipoArticulo: TipoArticulo }[];
  totalArmas: number;
  armasSinInspeccion: number;
  chalecos: number;
  uniformes: number;
  municion: number;
  otroEquipo: number;
  totalEquipo: number;
}

export interface InventarioPuestos {
  puestos: PuestoInventario[];
  contratosTerminados: ResumenInventario['contratosTerminados'];
}

export interface ConfigInventario {
  mantenimientoMeses: number;
  inspeccionMeses: number;
}

export interface DatosInspeccion {
  momento?: MomentoInspeccion;
  /** Día de la revisión (AAAA-MM-DD); sin él, hoy. */
  fecha?: string;
  items: { clave: ItemInspeccion; ok: boolean }[];
  noApta?: boolean;
  observaciones?: string | null;
}

/** Lotes con caducidad por artículo y plan de reposición (chalecos…). */
export interface CaducidadArticulo {
  id: number;
  nombre: string;
  variante: string;
  tipo: TipoArticulo;
  unidad: string;
  vidaUtilMeses: number | null;
  vencidas: number;
  vencen30: number;
  vencen90: number;
  vigentes: number;
  /** Unidades a reponer: vencidas + las que vencen en 90 días. */
  reponer: number;
  proximoVence: string | null;
  lotes: { entrada: string; vence: string; cantidad: number; estado: 'VENCIDO' | 'POR_VENCER_30' | 'POR_VENCER_90' | 'VIGENTE'; dias: number }[];
}

export interface PlanCaducidad {
  fecha: string;
  articulos: CaducidadArticulo[];
  totales: { vencidas: number; vencen30: number; vencen90: number; vigentes: number; reponer: number };
}

/** Arma entregada que no está en ningún puesto de la aplicación (vista de Contratación Pública). */
export interface ArmaSinPuesto {
  id: number;
  serie: string;
  clase: ClaseArma;
  marca: string | null;
  modelo: string | null;
  calibre: string | null;
  puestoNombre: string | null;
  ciudad: string | null;
  guardiaNombre: string | null;
  contratoNumero: string | null;
  entidad: string | null;
  observacion: string | null;
  /** Versión corta para la tabla; la completa (`observacion`) va en el tooltip. */
  observacionCorta?: string | null;
}

/** Armas por tipo y por contrato para la pestaña Inventario del Dashboard de Contratación Pública (solo lectura). */
export interface InventarioCPContrato {
  contratoId: number;
  numero: string | null;
  entidad: string;
  tipoEntidad: string | null;
  region: string;
  terminado: boolean;
  /** Contrato activo que todavía no empieza: sus armas no cuentan en «órdenes vigentes» del Dashboard. */
  porIniciar?: boolean;
  sinFechas: boolean;
  total: number;
  /** Armas de cada clase (REVOLVER, PISTOLA, ESCOPETA, OTRA). */
  porClase: Record<string, number>;
  /** Armas de cada clase de poder (LETAL, LETAL_MOVIL, TRAUMATICA, FOGUEO, SIN_CLASE). */
  porCategoria: Record<string, number>;
  armas: { id: number; serie: string; clase: string; categoria: string; marca: string | null; modelo: string | null; calibre: string | null; puestoNombre: string; permisoVence: string | null; permiso: EstadoPermiso; diasParaVencer: number | null; situacionMantenimiento: SituacionMantenimiento; municiones: number | null; ciudad: string | null }[];
  /** El listado «Dotación del contrato». */
  filas: FilaDotacion[];
  /** Puestos del contrato que tienen dotación (chalecos, uniformes, munición…). */
  dotacion: DotacionDePuesto[];
}

export interface DotacionDePuesto {
  puestoNombre: string;
  /** `detalle`: marca, serie y caducidad anotadas al entregar (chalecos). */
  equipo: { articulo: string; variante: string; unidad: string; categoria: string; cantidad: number; detalle: string | null }[];
}

export interface InventarioCP {
  tipos: { clase: string; entregadas: number; libres: number; fuera: number; sinPuesto: number }[];
  /** Lo mismo por clase de poder (letal, letal móvil, traumática, fogueo, sin clasificar). */
  categorias: { categoria: string; entregadas: number; libres: number; fuera: number; sinPuesto: number }[];
  /** fuera = en el rastrillo pero fuera de servicio; sinPuesto = entregadas sin puesto en la app. */
  totales: { entregadas: number; libres: number; fuera: number; sinPuesto: number; contratos: number; sinSerie: number };
  contratos: InventarioCPContrato[];
  /** Dotación anotada en lugares que no son un puesto de la aplicación. */
  dotacionSinContrato?: DotacionDePuesto[];
}

/** Arma libre en el rastrillo (armería de Gemeseg), tal como la ve Contratación Pública. `operativa` = cuenta como «Libres en rastrillo». */
export interface ArmaRastrillo {
  id: number;
  serie: string;
  clase: ClaseArma;
  marca: string | null;
  modelo: string | null;
  calibre: string | null;
  categoria: CategoriaArma | null;
  permisoVence: string | null;
  permiso: EstadoPermiso;
  diasParaVencer: number | null;
  situacionMantenimiento: SituacionMantenimiento;
  municiones: number | null;
  ciudad: string | null;
  uso: string | null;
  operativa: boolean;
  motivos: string[];
}

/** Lo que hay guardado en la armería además de las armas libres. */
export interface MaterialRastrillo {
  enMantenimiento: number;
  material: { id: number; tipo: TipoArticulo; nombre: string; variante: string; unidad: string; cantidad: number }[];
}
