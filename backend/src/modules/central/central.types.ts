import type { EstadoCuenta, FuncionCodigo } from './central-motor.util';

export interface UsuarioCentral {
  userId: number;
  role: string;
  companyId: number;
}

export interface CuentaFila {
  id: number;
  companyId: number;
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
  zonas: { numero: string; nombre: string }[];
  contactos: { nombre: string; telefono: string; relacion?: string }[];
  usuariosPanel: { numero: string; nombre: string }[];
  equipos: {
    tipo: string;
    marca?: string;
    ubicacion?: string;
    zona?: string;
    enlace?: string;
    estado: string;
  }[];
  salesClientId: number | null;
  pruebaHasta: Date | null;
  creadoEn: Date;
  actualizadoEn: Date;
}

export interface CodigoFila {
  id: number;
  codigo: string;
  nombre: string;
  funcion: FuncionCodigo;
  prioridad: number;
  suena: boolean;
  requiereAtencion: boolean;
}

export interface EventoFila {
  id: number;
  companyId: number;
  senalId: number | null;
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
  estado: 'PENDIENTE' | 'EN_ATENCION' | 'EN_ESPERA' | 'CERRADO';
  operadorId: number | null;
  operadorNombre: string | null;
  ocurridoEn: Date;
  creadoEn: Date;
  pendienteDesde: Date;
  tomadoEn: Date | null;
  cerradoEn: Date | null;
  cerradoPorId: number | null;
  cerradoPorNombre: string | null;
  resolucion: string | null;
  categorizacion: string | null;
  observacion: string | null;
}

/** Forma única de una señal, venga de donde venga (hoy el botón de ejemplo; después el espejo y el receptor). */
export interface SenalNormalizada {
  cuenta: string;
  codigo: string;
  zona?: string | null;
  hora: Date;
  origen: string;
  idExterno: string;
}
