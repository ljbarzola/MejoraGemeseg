import { api } from './auth.service';

/**
 * Padrón único de personal (2026-12-09). Dueño: RRHH (`/personal/padron`). Operaciones usa el mismo listado por
 * `/operaciones/guardias-listado` (guardiasListado.service.ts). Todo es API real del backend; ver
 * `backend/src/modules/personal/padron/`.
 */

export type AreaOrg = 'SEGURIDAD' | 'ADMINISTRATIVO';
export const AREA_ORG_ETIQUETA: Record<AreaOrg, string> = { SEGURIDAD: 'Personal de seguridad', ADMINISTRATIVO: 'Administrativo' };

export type TipoDocumento = 'CEDULA' | 'CONTRATO' | 'CERTIFICADO' | 'ANTECEDENTES' | 'LICENCIA' | 'FOTO' | 'OTRO';
export const TIPO_DOCUMENTO_ETIQUETA: Record<TipoDocumento, string> = {
  CEDULA: 'Cédula',
  CONTRATO: 'Contrato',
  CERTIFICADO: 'Certificados',
  ANTECEDENTES: 'Antecedentes penales',
  LICENCIA: 'Licencia o permiso',
  FOTO: 'Foto',
  OTRO: 'Otros',
};

export interface DocumentoCarpeta {
  id: string;
  nombre: string;
  tipo: TipoDocumento;
  mimeType?: string | null;
  modificadoEn?: string | null;
}

export interface PuestoPersona {
  /** Id de la asignación (se usa para quitarla). */
  asignacionId: number;
  puestoId: number;
  puesto: string;
  contratoId: number;
  contrato: string;
  entidadId: number;
  entidad: string;
}

export const SEXOS = ['Masculino', 'Femenino'] as const;
export type Sexo = (typeof SEXOS)[number];
export const ESTADOS_CIVILES = ['Soltero/a', 'Casado/a', 'Unión de hecho', 'Divorciado/a', 'Viudo/a'] as const;
export type EstadoCivil = (typeof ESTADOS_CIVILES)[number];

export type EstadoCarpeta = 'ENCONTRADA' | 'SIN_CARPETA' | 'SIN_LEER';

export interface PersonaPadron {
  id: number;
  nombre: string;
  apellidos: string;
  nombres: string;
  nombreSeparadoExacto: boolean;
  /** Cédula de verdad; null si aún no la tiene (nunca se muestra la clave interna). */
  cedula: string | null;
  /** Clave con la que RRHH la identifica en ficha, documentos y movimientos (puede ser interna «ID-…»). Úsala para esos endpoints. */
  clave: string;
  cargo: string | null;
  areaOrg: AreaOrg;
  /** false = su cargo no entra en las cifras ni alertas de entrenamiento. */
  cuentaEntrenamiento: boolean;
  telefono: string | null;
  correo: string | null;
  /** Casilla «Es custodio» de los datos laborales. */
  esCustodio: boolean;
  sexo: Sexo | null;
  estadoCivil: EstadoCivil | null;
  lugarResidencia: string | null;
  /** Fecha de nacimiento de la ficha (AAAA-MM-DD); null si no se ha escrito. De aquí sale la columna «Edad». */
  fechaNacimiento: string | null;
  /** Último entrenamiento y su vencimiento (AAAA-MM-DD). El vencimiento = último + 24 meses, salvo que se escriba a mano. */
  ultimoEntrenamiento: string | null;
  entrenamientoVence: string | null;
  nivelI: boolean | null;
  nivelII: boolean | null;
  /** Bachiller: Sí / No / sin dato. Nivel I y Nivel II no vencen; su fecha es opcional. */
  bachiller: boolean | null;
  nivelIFecha: string | null;
  nivelIIFecha: string | null;
  /** Ingreso del periodo ACTUAL (los anteriores están en getPeriodosPersona). */
  fechaIngreso: string | null;
  activo: boolean;
  fechaSalida: string | null;
  motivoSalidaId: number | null;
  motivoSalida: string | null;
  motivoCuentaRotacion: boolean | null;
  /** Provincia que se muestra: la propia o, si no tiene, la de la entidad de su puesto (deducida al leer). */
  provincia: string | null;
  /** La que la persona tiene guardada de verdad (null si no tiene propia). El formulario de edición usa esta. */
  provinciaPropia: string | null;
  provinciaDeducida: boolean;
  /** Sector de la entidad de su puesto, si lo tiene. */
  sector: string | null;
  /** Dónde trabaja según Operaciones (su puesto en un contrato activo); null si no tiene puesto. */
  asignacion: {
    origen: 'PUESTO';
    /** Id de la entidad en Operaciones (no el de la tabla vieja de RRHH). */
    entidadId: number;
    entidad: string;
    tipo: 'PUBLICA' | 'PRIVADA';
    contratoId: number;
    contrato: string;
    puesto: string;
    /** Provincia y cantón de la entidad (null si no los tiene). */
    provincia: string | null;
    canton: string | null;
    puestosTotal: number;
  } | null;
  /** TODOS sus puestos actuales (contratos activos): entidad, contrato y puesto. */
  puestos: PuestoPersona[];
  notas: string | null;
  origen: string;
  creadoEn: string;
  carpeta: {
    estado: EstadoCarpeta;
    folderId: string | null;
    url: string | null;
    nombre: string | null;
    vinculo: 'VINCULO_PREVIO' | 'CARPETA_RRHH' | 'CEDULA' | 'NOMBRE' | null;
    leidaEn: string | null;
    documentos: DocumentoCarpeta[];
    /** Documentos clave que no se ven en su carpeta (etiquetas: «Cédula», «Contrato», «Certificados»). */
    faltantes: string[];
  };
}

/** Una persona por id o por clave (cédula o interna). Para abrir su ficha desde cualquier pantalla. */
export const getPersonaPadron = (p: { id?: number; clave?: string }): Promise<PersonaPadron> =>
  api.get('/personal/padron/persona', { params: p.id !== undefined ? { id: p.id } : { clave: p.clave } }).then((r) => r.data);

export const getPadron = (): Promise<{ personas: PersonaPadron[]; lecturaCompletaHecha: boolean }> =>
  api.get('/personal/padron').then((r) => r.data);

export interface PersonaNueva {
  nombre: string;
  cedula?: string | null;
  cargo?: string | null;
  fechaIngreso?: string | null;
  telefono?: string | null;
  correo?: string | null;
  provincia?: string | null;
  notas?: string | null;
  esCustodio?: boolean;
  sexo?: string | null;
  estadoCivil?: string | null;
  lugarResidencia?: string | null;
  ultimoEntrenamiento?: string | null;
  entrenamientoVence?: string | null;
  nivelI?: boolean | null;
  nivelII?: boolean | null;
  bachiller?: boolean | null;
  nivelIFecha?: string | null;
  nivelIIFecha?: string | null;
}
export const crearPersonaPadron = (b: PersonaNueva): Promise<{ id: number; clave: string }> => api.post('/personal/padron', b).then((r) => r.data);
/** Poner la cédula a quien aún no la tiene (desde su ficha): la misma operación del antiguo «Poner cédula». */
export const ponerCedulaPadron = (id: number, cedula: string): Promise<PersonaPadron> =>
  api.post(`/personal/padron/${id}/cedula`, { cedula }).then((r) => r.data);
export const editarPersonaPadron = (id: number, b: Partial<PersonaNueva>): Promise<{ ok: true }> => api.patch(`/personal/padron/${id}`, b).then((r) => r.data);

/** Salida con fecha real (AAAA-MM-DD, no futura) y motivo del catálogo. Abre el movimiento de salida (sistemas por dar de baja). */
export const registrarSalidaPadron = (id: number, b: { fecha: string; motivoId: number; notas?: string }): Promise<{ ok: true; movimientoId: number }> =>
  api.post(`/personal/padron/${id}/salida`, b).then((r) => r.data);
/** Reingreso: abre un periodo laboral nuevo desde `fecha` (hoy si no se manda) y conserva la salida anterior. */
export const reactivarPersonaPadron = (id: number, fecha?: string): Promise<{ ok: true }> => api.post(`/personal/padron/${id}/reactivar`, fecha ? { fecha } : {}).then((r) => r.data);

export interface PeriodoLaboral {
  id: number;
  fechaIngreso: string | null;
  fechaSalida: string | null;
  motivoSalidaId: number | null;
  motivo: string | null;
  cargo: string | null;
  notas: string | null;
  /** true = periodo abierto (sigue en la empresa). */
  actual: boolean;
}
export interface PeriodosPersona {
  periodos: PeriodoLaboral[];
  primerIngreso: string | null;
  /** Ingreso del periodo actual; null si la persona ya salió. De aquí sale la antigüedad. */
  ingresoActual: string | null;
}
export const getPeriodosPersona = (id: number): Promise<PeriodosPersona> => api.get(`/personal/padron/${id}/periodos`).then((r) => r.data);

// ───────────── Catálogos ─────────────
export interface MotivoSalida {
  id: number;
  nombre: string;
  cuentaRotacion: boolean;
  activo: boolean;
  orden: number;
  enUso: number;
}
export const getMotivosSalida = (): Promise<MotivoSalida[]> => api.get('/personal/padron/motivos-salida').then((r) => r.data);
export const crearMotivoSalida = (b: { nombre: string; cuentaRotacion: boolean }) => api.post('/personal/padron/motivos-salida', b).then((r) => r.data);
export const editarMotivoSalida = (id: number, b: Partial<Pick<MotivoSalida, 'nombre' | 'cuentaRotacion' | 'activo'>>) => api.patch(`/personal/padron/motivos-salida/${id}`, b).then((r) => r.data);
export const quitarMotivoSalida = (id: number): Promise<{ ok: true; desactivado: boolean }> => api.delete(`/personal/padron/motivos-salida/${id}`).then((r) => r.data);

export interface CargoPersonal {
  id: number;
  nombre: string;
  area: AreaOrg;
  activo: boolean;
  orden: number;
  enUso: number;
  cuentaEntrenamiento: boolean;
}
export const getCargos = (): Promise<CargoPersonal[]> => api.get('/personal/padron/cargos').then((r) => r.data);
export const crearCargo = (b: { nombre: string; area: AreaOrg; cuentaEntrenamiento?: boolean }) => api.post('/personal/padron/cargos', b).then((r) => r.data);
export const editarCargo = (id: number, b: Partial<Pick<CargoPersonal, 'nombre' | 'area' | 'activo' | 'cuentaEntrenamiento'>>) => api.patch(`/personal/padron/cargos/${id}`, b).then((r) => r.data);
export const quitarCargo = (id: number): Promise<{ ok: true; desactivado: boolean }> => api.delete(`/personal/padron/cargos/${id}`).then((r) => r.data);

// ───────────── Conflictos de la unión de listados ─────────────
export interface ConflictoPadron {
  id: number;
  tipo: 'NOMBRE_DISTINTO' | 'FECHA_INGRESO_DISTINTA' | 'ESTADO_DISTINTO' | 'POSIBLE_DUPLICADO' | 'ENLAZADO_POR_NOMBRE';
  detalle: string;
  resuelto: boolean;
  creadoEn: string;
  personaId: number | null;
  personaNombre: string | null;
  otraPersonaId: number | null;
  otraPersonaNombre: string | null;
}
export const getConflictosPadron = (todos = false): Promise<ConflictoPadron[]> => api.get('/personal/padron/conflictos', { params: { todos } }).then((r) => r.data);
export const marcarConflictoPadron = (id: number, resuelto: boolean) => api.patch(`/personal/padron/conflictos/${id}`, { resuelto }).then((r) => r.data);

// ───────────── Lectura de Drive (solo lectura) ─────────────
export interface ResumenLecturaDrive {
  conCarpeta: number;
  sinCarpeta: number;
  /** Quiénes no tienen carpeta (hasta 50). */
  sinCarpetaNombres: string[];
  /** Carpetas de Drive que no corresponden a nadie del listado (hasta 50). */
  carpetasSinPersona: string[];
  ambiguas: { carpeta: string; personas: string[] }[];
  /** Cuántas personas con carpeta no tienen cada documento clave. */
  faltantes: Record<string, number>;
  /** Qué está bien y qué no (conteos; el detalle sale de getDetalleLecturaDrive). Pueden faltar en lecturas hechas antes del 2026-12-10. */
  todoBien?: number; conProblemas?: number; carpetasEnDrive?: number; huerfanas?: number; duplicadas?: number;
  entidadDistinta?: number; sinAsignacion?: number; nombreDistinto?: number; cedulaDistinta?: number; cedulaMalEscrita?: number;
  vacias?: number; sinAcceso?: number; faltanDocumentos?: number; administrativos?: { conCarpeta: number; sinCarpeta: number };
  entidadesSinAcceso?: string[];
}
export interface EstadoLecturaDrive {
  id: number;
  estado: 'EN_CURSO' | 'LISTA' | 'ERROR';
  /** true = leyó todas las carpetas; false = solo las modificadas desde la lectura anterior. */
  completa: boolean;
  fase: 'ENUMERANDO' | 'LEYENDO' | 'EMPAREJANDO' | 'TERMINADA' | null;
  iniciadaEn: string;
  terminadaEn: string | null;
  carpetasTotal: number;
  carpetasLeidas: number;
  carpetasSinCambios: number;
  /** Carpetas que no se pudieron leer (sin acceso o Drive no respondió). */
  carpetasConError?: number;
  llamadasDrive: number;
  /** Reintentos por límite de consultas de Drive. */
  reintentos?: number;
  /** Más de 1 = la lectura se retomó tras un corte. */
  tramos?: number;
  personasTotal: number;
  conCarpeta: number;
  sinCarpeta: number;
  resumen: ResumenLecturaDrive | null;
  error: string | null;
  origen: 'DRIVE' | 'SIMULADO';
}
export const getEstadoLecturaDrive = (): Promise<{ actual: EstadoLecturaDrive | null; ultimaLista: EstadoLecturaDrive | null }> =>
  api.get('/personal/padron/drive/estado').then((r) => r.data);
/** Arranca la lectura en segundo plano y devuelve enseguida. `completa: true` fuerza leer todas las carpetas. */
export const iniciarLecturaDrive = (completa = false): Promise<EstadoLecturaDrive> =>
  api.post('/personal/padron/drive/leer', { completa }).then((r) => r.data);

// ───────────── Dashboard ─────────────
export interface FilaReparto {
  clave: string;
  etiqueta: string;
  activos: number;
  ingresos: number;
  salidas: number;
}
export interface FilaMovimiento {
  id: number;
  nombre: string;
  cedula: string;
  cargo: string;
  area: string;
  provincia: string;
  proyecto: string;
  fechaIngreso: string | null;
  fechaSalida: string | null;
  motivo: string;
  cuentaRotacion: boolean | null;
}
export interface DashboardRrhh {
  mes: string;
  desde: string;
  hasta: string;
  generadoEn: string;
  resumen: {
    ingresos: number;
    salidas: number;
    salidasQueCuentan: number;
    balance: number;
    activosInicio: number;
    activosCierre: number;
    promedioActivos: number;
    /** % (1 decimal) o null si no hay activos para promediar. */
    rotacionBruta: number | null;
    rotacionNeta: number | null;
  };
  salidasPorMotivo: { motivoId: number | null; nombre: string; cuentaRotacion: boolean; cantidad: number }[];
  porArea: FilaReparto[];
  porCargo: FilaReparto[];
  porProvincia: FilaReparto[];
  porProyecto: FilaReparto[];
  porTipoNegocio: FilaReparto[];
  documentacion: {
    leida: boolean;
    ultimaLectura: string | null;
    activos: number;
    conCarpeta: number;
    sinCarpeta: number;
    porcentajeConCarpeta: number | null;
    faltantesPorTipo: { tipo: TipoDocumento; etiqueta: string; faltan: number }[];
    personasSinCarpeta: { id: number; nombre: string }[];
    personasConFaltantes: { id: number; nombre: string; faltan: string[] }[];
  };
  induccion: {
    disponible: boolean;
    porPersona: boolean;
    total: number;
    completadas: number;
    items: { id: number; nombre: string; completada: boolean; fecha: string | null }[];
  };
  detalle: { ingresos: FilaMovimiento[]; salidas: FilaMovimiento[] };
  porCompletar: { sinFechaIngreso: number; bajasSinFechaSalida: number; salidasSinMotivo: number; sinCargo: number };
  /** Reparto por PUESTOS (una fila por puesto de servicio de los contratos activos); null si no se pudo armar. */
  porPuesto?: FilaPuestoDash[] | null;
  /** Capacitación por persona: aún no hay datos (`disponible: false`, `filas` vacías). */
  capacitacionPorPersona?: { disponible: boolean; columnas: string[]; filas: unknown[]; enServicio?: number };
}
export interface FilaPuestoDash {
  clave: string;
  sector?: string;
  puesto: string;
  contrato: string;
  provincia: string;
  tipoTurno: string;
  tipo: string;
  requeridos: number;
  asignados: number;
}
export const getDashboardRrhh = (mes?: string): Promise<DashboardRrhh> => api.get('/personal/padron/dashboard', { params: mes ? { mes } : {} }).then((r) => r.data);

// ───────────── Reportes de RRHH: perfil del personal y altas y salidas por mes (Fase 2, 2026-12-15) ─────────────
export interface PerfilPersona {
  id: number;
  nombre: string;
  cedula: string;
  cargo: string;
  area: string;
  sexo: string;
  estadoCivil: string;
  edad: number | null;
  antiguedadMeses: number | null;
  fechaIngreso: string | null;
  fechaSalida: string | null;
  motivoSalida: string;
  provincia: string;
  residencia: string;
  entidad: string;
  puesto: string;
  tipo: string;
  entrenamiento: string;
  entrenamientoVence: string | null;
  cuentaEntrenamiento: boolean;
  activo: boolean;
  /** Más de 1 = reingresó. */
  periodos: number;
  /** El grupo de la persona en cada tarjeta. La lista de una tarjeta es `personas.filter(p => p.g[clave].includes(etiqueta))`. */
  g: Record<string, string[]>;
}
export interface TarjetaPerfil { clave: string; titulo: string; hint: string; filas: { etiqueta: string; cantidad: number }[]; total: number }
export interface MesMovimientos {
  mes: string;
  altas: number;
  reingresos: number;
  salidas: number;
  salidasQueCuentan: number;
  activosInicio: number;
  activosCierre: number;
  rotacionBruta: number | null;
  rotacionNeta: number | null;
  porMotivo: Record<string, number>;
  porSexo: Record<string, number>;
}
export interface EventoMovimiento { mes: string; tipo: 'alta' | 'salida'; personaId: number; fecha: string; reingreso: boolean; motivo: string; cuentaRotacion: boolean | null; entidades?: string[] }
export type EstadoPerfil = 'activos' | 'inactivos' | 'todos';
export interface PerfilRrhh {
  generadoEn: string;
  hoy: string;
  filtros: { estado: EstadoPerfil; entidad: string | null; provincia: string | null };
  opciones: { entidades: string[]; provincias: string[] };
  resumen: {
    personas: number; activos: number; inactivos: number; edadPromedio: number | null; conEdad: number; antiguedadPromedioMeses: number | null; conAntiguedad: number;
    mujeres: number; hombres: number; mayores56: number; jovenes18a25: number; entrenamientoVencido: number; entrenamientoPorVencer: number;
  };
  tarjetas: TarjetaPerfil[];
  /** Todo el personal que cumple entidad y provincia (activos e inactivos): el filtro de estado se aplica en pantalla con `activo`. */
  personas: PerfilPersona[];
  movimientos: {
    anio: number;
    anios: number[];
    meses: MesMovimientos[];
    eventos: EventoMovimiento[];
    motivos: { nombre: string; cuentaRotacion: boolean; total: number }[];
    /** Desde qué día (AAAA-MM-DD) se guarda la entidad al registrar una salida. */
    entidadDesde?: string | null;
    anual: { altas: number; reingresos: number; salidas: number; salidasQueCuentan: number; activosInicio: number; activosCierre: number; rotacionBruta: number | null; rotacionNeta: number | null;
      /** Rotación por sexo: salidas del año de ese sexo ÷ promedio de personas de ese sexo en servicio. */
      porSexo: { sexo: string; salidas: number; activosInicio: number; activosCierre: number; rotacionBruta: number | null }[];
    };
  };
}
export const getPerfilRrhh = (p: { estado?: EstadoPerfil; entidad?: string; provincia?: string; anio?: number }): Promise<PerfilRrhh> =>
  api.get('/personal/padron/dashboard/perfil', { params: { estado: p.estado, entidad: p.entidad || undefined, provincia: p.provincia || undefined, anio: p.anio } }).then((r) => r.data);

// ───────────── Reparto por puestos (Operaciones / Contratación Pública) ─────────────
export interface CoberturaPuestos { puestos: number; requeridos: number; asignados: number; faltan: number }
export interface RepartoPuestosDetalle {
  generadaEn: string;
  resumen: { puestos: number; contratos: number; entidades: number; guardiasRequeridos: number; guardiasAsignados: number; faltan: number; sobran: number; puestosCubiertos: number; puestosIncompletos: number; puestosSinGuardia: number; porcentajeCobertura: number | null };
  porTurno: ({ tipoTurno: string; etiqueta: string } & CoberturaPuestos)[];
  porTipoNegocio: ({ clave: string; etiqueta: string } & CoberturaPuestos)[];
  /** Por sector de la entidad (`guardias` = guardias asignados; «Sin sector» si la entidad no lo tiene). */
  porSector: { sector: string; puestos: number; guardias: number; requeridos: number; asignados: number; faltan: number }[];
  porProvincia: ({ clave: string; etiqueta: string; turnos: Record<string, CoberturaPuestos> } & CoberturaPuestos)[];
  porContrato: ({ contratoId: number; contrato: string; entidad: string; tipo: string; provincia: string } & CoberturaPuestos)[];
  porEntidad: ({ entidadId: number; entidad: string; tipo: string; provincia: string; contratos: number } & CoberturaPuestos)[];
  detalle: { puestoId: number; puesto: string; contratoId: number; contrato: string; entidad: string; tipo: string; sector: string; provincia: string; tipoTurno: string; requeridos: number; asignados: number; faltan: number }[];
}
export const getRepartoPuestos = (): Promise<RepartoPuestosDetalle> => api.get('/personal/padron/dashboard/puestos').then((r) => r.data);

// ───────────── Revisión de la última lectura de Drive ─────────────
export type TipoProblemaCarpeta = 'ENTIDAD_DISTINTA' | 'SIN_ASIGNACION' | 'NOMBRE_DISTINTO' | 'CEDULA_DISTINTA' | 'CEDULA_MAL_ESCRITA' | 'VACIA' | 'FALTAN_DOCUMENTOS' | 'DUPLICADA' | 'SIN_ACCESO' | 'INCOMPLETA';
export interface DetalleLecturaDrive {
  leidaEn: string | null;
  origen: 'DRIVE' | 'SIMULADO';
  resumen: {
    personasActivas: number; conCarpeta: number; sinCarpeta: number; todoBien: number; conProblemas: number; carpetasEnDrive: number;
    huerfanas: number; duplicadas: number; ambiguas: number; entidadDistinta: number; sinAsignacion: number; nombreDistinto: number;
    cedulaDistinta: number; cedulaMalEscrita: number; vacias: number; sinAcceso: number; faltanDocumentos: number;
    faltantesPorTipo: Record<string, number>; administrativos: { conCarpeta: number; sinCarpeta: number };
  };
  conCarpeta: { personaId: number; nombre: string; cedula: string | null; area: AreaOrg; carpetaId: string; carpeta: string; entidadCarpeta: string | null; entidadListado: string | null; vinculo: string | null; documentos: number; faltantes: string[]; problemas: { tipo: TipoProblemaCarpeta; detalle: string }[] }[];
  sinCarpeta: { personaId: number; nombre: string; cedula: string | null; entidadListado: string | null }[];
  huerfanas: { carpetaId: string; carpeta: string; entidadCarpeta: string | null; origen: string }[];
  ambiguas: { carpetaId: string; carpeta: string; entidadCarpeta: string | null; personas: string[] }[];
  duplicadas: { clave: string; nombre: string; carpetas: { carpetaId: string; carpeta: string; entidadCarpeta: string | null }[] }[];
  sinAcceso: { carpetaId: string; carpeta: string; entidadCarpeta: string | null; motivo: string }[];
}
export const getDetalleLecturaDrive = (): Promise<DetalleLecturaDrive> => api.get('/personal/padron/drive/detalle').then((r) => r.data);

// ───────────── Puestos de una persona (ficha) ─────────────
/** Un puesto de un contrato ACTIVO que se puede elegir en «Asignar puesto» (la pantalla arma entidad → contrato → puesto). */
export interface PuestoAsignable {
  entidadId: number;
  entidad: string;
  contratoId: number;
  contrato: string;
  puestoId: number;
  puesto: string;
  tipoTurno: string;
  requeridos: number;
  asignados: number;
}
export const getPuestosAsignables = (): Promise<PuestoAsignable[]> => api.get('/personal/padron/puestos-asignables').then((r) => r.data);
/** Mismo guardado y mismas validaciones que «Editar / asignar guardias» de Operaciones. Devuelve la ficha actualizada. */
/** `desde`: día en que empezó en el puesto (AAAA-MM-DD, hoy o pasado); sin él, hoy. */
export const asignarPuestoPersona = (id: number, puestoId: number, desde?: string): Promise<PersonaPadron> =>
  api.post(`/personal/padron/${id}/puestos`, { puestoId, ...(desde ? { desde } : {}) }).then((r) => r.data);
export interface FilaHistorialPuesto {
  id: number;
  entidad: string;
  contrato: string;
  puesto: string;
  desde: string;
  /** null = sigue en ese puesto. */
  hasta: string | null;
  /** La fecha de entrada se dedujo de sus horarios (asignaciones que ya existían antes del historial). */
  desdeAproximado: boolean;
  /** FICHA_RRHH, FICHA_OPERACIONES, EDITAR_ASIGNAR, IMPORTACION, CARGA_INICIAL o MANUAL (anotado a mano: se puede borrar). */
  origen: string;
  /** null = puesto pasado anotado a mano que ya no existe en el catálogo. */
  puestoId: number | null;
  /** false = la fila quedó abierta (sin «Hasta») pero hoy ya no tiene ese puesto asignado. */
  vigente?: boolean;
}
export interface FilaHistorialManual {
  /** Del catálogo; sin él, entidad y puesto van como texto libre. */
  puestoId?: number | null;
  entidad?: string;
  contrato?: string;
  puesto?: string;
  desde: string;
  hasta: string;
}
/** Corrige el Desde/Hasta de una fila (corregir el Desde deja de marcarlo «aprox.»). Devuelve el historial completo. */
export const editarFilaHistorialPuestos = (id: number, filaId: number, datos: { desde: string; hasta: string | null }): Promise<FilaHistorialPuesto[]> =>
  api.patch(`/personal/padron/${id}/historial-puestos/${filaId}`, datos).then((r) => r.data);
/** Anota a mano un puesto pasado. */
export const agregarFilaHistorialPuestos = (id: number, datos: FilaHistorialManual): Promise<FilaHistorialPuesto[]> =>
  api.post(`/personal/padron/${id}/historial-puestos`, datos).then((r) => r.data);
/** Borra una fila anotada a mano (las del sistema no se borran). */
export const borrarFilaHistorialPuestos = (id: number, filaId: number): Promise<FilaHistorialPuesto[]> =>
  api.delete(`/personal/padron/${id}/historial-puestos/${filaId}`).then((r) => r.data);
/** Todos los puestos en que estuvo la persona (el actual primero). Solo lectura. */
export const getHistorialPuestos = (id: number): Promise<FilaHistorialPuesto[]> => api.get(`/personal/padron/${id}/historial-puestos`).then((r) => r.data);
export interface AvisoQuitarPuesto {
  puesto: string;
  entidad: string;
  contrato: string;
  /** Turnos de trabajo de hoy en adelante (día de Ecuador) que tiene en ese puesto. */
  total: number;
  /** Frase lista para el diálogo («Tiene 12 turnos desde el 15/12 en el horario de diciembre de 2026»); vacía si no tiene. */
  texto: string;
}
export const getAvisoQuitarPuesto = (id: number, asignacionId: number): Promise<AvisoQuitarPuesto> =>
  api.get(`/personal/padron/${id}/puestos/${asignacionId}/aviso-quitar`).then((r) => r.data);
/** `hasta`: último día en el puesto (AAAA-MM-DD, hoy o pasado); sin él, hoy. */
export const quitarPuestoPersona = (id: number, asignacionId: number, hasta?: string): Promise<{ persona: PersonaPadron; turnosPorReasignar: number }> =>
  api.delete(`/personal/padron/${id}/puestos/${asignacionId}`, { params: hasta ? { hasta } : undefined }).then((r) => r.data);

// ───────────── Importar guardias desde Excel (2026-12-18) ─────────────

export interface CampoImportacion {
  clave: string;
  etiqueta: string;
  tipo: string;
  opciones?: string[];
  personalizado?: boolean;
}
export interface FilaHojaImportacion { fila: number; celdas: string[]; grupo?: string }
/** Fila que no se tomó como persona (título de grupo o de columnas, total, nota). */
export interface FilaSaltadaImportacion extends FilaHojaImportacion {
  tipo: 'GRUPO' | 'ENCABEZADO' | 'NOTA' | 'SIN_PERSONA';
  texto: string;
  motivo: string;
}
export interface HojaImportacion {
  indice: number;
  nombre: string;
  encabezados: string[];
  filas: FilaHojaImportacion[];
  saltadas: FilaSaltadaImportacion[];
  grupos: string[];
  /** Campo de cada columna (null = no se usa). */
  mapa: (string | null)[];
  usar: boolean;
}
export interface AnalisisImportacion {
  archivo: string;
  hojas: HojaImportacion[];
  campos: { fijos: CampoImportacion[]; nombreJunto: CampoImportacion[]; personalizados: CampoImportacion[] };
  /** no-disponible = sin IA en este servidor; usada = la IA identificó las columnas; fallo = la IA no respondió. */
  ia: 'no-disponible' | 'usada' | 'fallo';
  usadaIA: boolean;
}
export type AccionExiste = 'ACTUALIZAR_VACIOS' | 'ACTUALIZAR_TODO' | 'SALTAR';
export type EstadoFilaImportacion = 'NUEVO' | 'EXISTE' | 'DUPLICADO_ARCHIVO' | 'ERROR' | 'EXCLUIDA';
export interface FilaImportacion {
  n: number;
  fila: number;
  hoja: string;
  valores: Record<string, string>;
  incluir: boolean;
  accion?: AccionExiste;
}
export interface FilaImportacionRevisada extends FilaImportacion {
  /** Entidad del sistema que corresponde a `valores.grupo`; null si no se encontró. */
  entidad?: string | null;
  estado: EstadoFilaImportacion;
  errores: { campo: string; mensaje: string }[];
  avisos: { campo?: string; mensaje: string }[];
  existe?: { id: number; nombre: string; cargo: string | null; activo: boolean; area: 'SEGURIDAD' | 'ADMINISTRATIVO' };
  lista?: 'SEGURIDAD' | 'ADMINISTRATIVO';
  duplicadaDe?: number;
}
export interface DetalleFilaImportacion { n: number; fila: number; hoja: string; nombre: string; mensaje: string }
export interface ResumenImportacion {
  creadas: number;
  actualizadas: number;
  sinCambios: number;
  saltadas: number;
  excluidas: number;
  conErrores: DetalleFilaImportacion[];
  fallidas: DetalleFilaImportacion[];
}

export const analizarImportacionGuardias = (archivo: File): Promise<AnalisisImportacion> => {
  const fd = new FormData();
  fd.append('archivo', archivo);
  return api.post('/personal/padron/importar/analizar', fd, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data);
};
export const borradorImportacionGuardias = (hojas: { nombre: string; mapa: (string | null)[]; filas: FilaHojaImportacion[] }[]): Promise<{ filas: FilaImportacionRevisada[]; entidades: string[] }> =>
  api.post('/personal/padron/importar/borrador', { hojas }).then((r) => r.data);
export const revisarImportacionGuardias = (filas: FilaImportacion[]): Promise<{ filas: FilaImportacionRevisada[] }> =>
  api.post('/personal/padron/importar/revisar', { filas }).then((r) => r.data);
export const crearImportacionGuardias = (filas: FilaImportacion[]): Promise<ResumenImportacion> =>
  api.post('/personal/padron/importar/crear', { filas }, { timeout: 280000 }).then((r) => r.data);
