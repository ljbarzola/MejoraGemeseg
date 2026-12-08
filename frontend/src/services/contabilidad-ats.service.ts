import { api } from './auth.service';

// Etapa 2 de Contabilidad: Anexo Transaccional Simplificado (ATS) del SRI en XML, con su validación previa.

export type SeccionAts = 'INFORMANTE' | 'COMPRAS' | 'VENTAS' | 'ANULADOS';

export interface ProblemaAts {
  nivel: 'ERROR' | 'AVISO';
  seccion: SeccionAts;
  /** «Gasto 001-001-000000123 · EJEMPLO X» */
  documento: string;
  /** Qué falta y cómo corregirlo. */
  detalle: string;
  /** Ruta del front donde se corrige (p. ej. '/contabilidad/gastos?gasto=12'). */
  enlace: string | null;
}

export interface ValidacionAts {
  mes: string;
  informante: { ruc: string; razonSocial: string; establecimientos: number };
  resumen: {
    compras: { documentos: number; baseImponible: number; baseImpGrav: number; baseNoGraIva: number; baseImpExe: number; montoIva: number; retenidoRenta: number; retenidoIva: number };
    ventas: { clientes: number; documentos: number; baseImponible: number; baseImpGrav: number; montoIva: number; retenidoIva: number; retenidoRenta: number };
    notasCredito: { documentos: number; total: number };
    anulados: number;
    totalVentas: number;
  };
  problemas: ProblemaAts[];
  puedeGenerar: boolean;
}

export const validarAts = (mes: string): Promise<ValidacionAts> => api.get('/contabilidad/ats/validar', { params: { mes } }).then((r) => r.data);
export const getXmlAts = (mes: string): Promise<Blob> => api.get('/contabilidad/ats/xml', { params: { mes }, responseType: 'blob' }).then((r) => r.data);
