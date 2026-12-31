export type EstadoEvento = 'PENDIENTE' | 'EN_ATENCION' | 'EN_ESPERA' | 'CERRADO';
export type EstadoCuenta = 'ACTIVA' | 'PRUEBA' | 'BAJA';
export type FuncionCodigo = 'NORMAL' | 'APERTURA' | 'CIERRE' | 'PRUEBA';
export type TipoCatalogo = 'RESOLUCION' | 'CATEGORIA' | 'RESULTADO_LLAMADA';

export interface EventoCentral {
  id: number;
  cuentaId: number | null;
  cuentaNumero: string;
  cuentaNombre: string | null;
  cuentaEstado: EstadoCuenta | null;
  codigo: string;
  titulo: string;
  zona: string | null;
  zonaNombre: string | null;
  prioridad: number;
  suena: boolean;
  motivo: string;
  cuentaEnPrueba: boolean;
  estado: EstadoEvento;
  operadorId: number | null;
  operadorNombre: string | null;
  ocurridoEn: string;
  creadoEn: string;
  tomadoEn: string | null;
  cerradoEn: string | null;
  cerradoPorId: number | null;
  cerradoPorNombre: string | null;
  resolucion: string | null;
  categorizacion: string | null;
  observacion: string | null;
  demorado: boolean;
}

/** Resultado de tomar o cerrar varios: lo que no se pudo trae su motivo. */
export interface ResultadoVarios { hechos: number[]; fallidos: { id: number; motivo: string }[] }

export interface Contacto { nombre: string; telefono: string; relacion?: string }
export interface Zona { numero: string; nombre: string }

export type TipoEquipo = 'PANEL' | 'CAMARA' | 'SENSOR' | 'GPS' | 'BOTON' | 'OTRO';
export interface Equipo {
  tipo: TipoEquipo;
  marca?: string;
  ubicacion?: string;
  zona?: string;
  enlace?: string;
  estado: 'INSTALADO' | 'RETIRADO';
}
export interface ContratoCuenta { id: number; titulo: string | null; estado: string; hasta: string | null; servicios: string[] }

export interface CuentaDatos {
  numero: string;
  nombre: string;
  direccion: string | null;
  lat: number | null;
  lng: number | null;
  palabraClave: string | null;
  notas: string | null;
  estado: EstadoCuenta;
  horaApertura: string | null;
  horaCierre: string | null;
  dias: number[];
  toleranciaMin: number;
  pruebaCadaHoras: number | null;
  zonas: Zona[];
  contactos: Contacto[];
  usuariosPanel: Zona[];
  equipos: Equipo[];
  salesClientId: number | null;
  /** ISO con zona. Solo con estado PRUEBA; null = sin fecha de fin. */
  pruebaHasta: string | null;
}

export interface EntradaBitacora {
  id: number;
  usuarioNombre: string;
  /** Un cambio por línea. */
  detalle: string;
  creadoEn: string;
}

export interface CuentaCentral extends CuentaDatos {
  id: number;
  ultimaPrueba?: string | null;
  /** Lo calcula el servidor (solo en la lista de cuentas). */
  sinSenalPrueba?: boolean;
  clienteNombre?: string | null;
  contratos?: ContratoCuenta[];
}

export interface EntradaHistorial {
  id: number;
  tipo: string;
  usuarioNombre: string;
  detalle: string;
  creadoEn: string;
}

export interface DetalleEvento {
  evento: EventoCentral;
  cuenta: CuentaCentral | null;
  historial: EntradaHistorial[];
  ultimos: { id: number; titulo: string; estado: EstadoEvento; creadoEn: string; resolucion: string | null; prioridad: number }[];
}

export interface Bandeja {
  ahora: string;
  minutosDemorado: number;
  minutosAvisoSupervisor: number;
  yo: { userId: number; esSupervisor: boolean; puedeConfigurar: boolean; esAdmin: boolean };
  ejemploDisponible: boolean;
  eventos: EventoCentral[];
}

export interface Supervision {
  ahora: string;
  minutosDemorado: number;
  eventos: EventoCentral[];
}

export interface SinPrueba {
  id: number;
  numero: string;
  nombre: string;
  estado: EstadoCuenta;
  pruebaCadaHoras: number;
  ultimaPrueba: string | null;
}

export interface BajaEnviando { id: number; numero: string; nombre: string; senales: number; ultima: string }

export interface ResumenCentral {
  ahora: string;
  minutosDemorado: number;
  pendientes: { prioridad: number; total: number; sinTomar: number }[];
  demorados: number;
  segundosHastaTomar: number | null;
  segundosHastaCerrar: number | null;
  eventosDelPeriodo: number;
  sinPrueba: SinPrueba[];
  bajaEnviando: BajaEnviando[];
  pasos: { codigos: number; resoluciones: number; categorias: number; resultados: number; cuentas: number };
}

export interface SenalCentral {
  id: number;
  origen: string;
  cuentaNumero: string;
  cuentaNombre: string | null;
  codigo: string;
  codigoNombre: string | null;
  zona: string | null;
  ocurridaEn: string;
  cuentaDeBaja: boolean;
  eventoId: number | null;
  eventoEstado: EstadoEvento | null;
  eventoTitulo: string | null;
}

export interface CodigoCentral {
  id: number;
  codigo: string;
  nombre: string;
  funcion: FuncionCodigo;
  prioridad: number;
  suena: boolean;
  requiereAtencion: boolean;
}

export interface ItemCatalogo { id: number; tipo: TipoCatalogo; nombre: string; activo: boolean }

export interface ConfigCentral {
  codigos: CodigoCentral[];
  catalogos: ItemCatalogo[];
  minutosDemorado: number;
  minutosAvisoSupervisor: number;
  supervisores: number[];
  usuarios: { id: number; fullName: string }[];
}
