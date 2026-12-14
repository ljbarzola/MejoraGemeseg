/**
 * Reglas puras de las empresas emisoras (sin base de datos): numeración por emisor y herencia de empresa.
 */
import { BadRequestException } from '@nestjs/common';

export type TipoDocumentoEmisor = 'FACTURA' | 'NOTA_CREDITO' | 'RETENCION';

export interface SerieEmisor {
  establecimiento: string;
  puntoEmision: string;
  retEstablecimiento: string;
  retPuntoEmision: string;
  siguienteSecuencial: number;
  siguienteNotaCredito: number;
  siguienteRetencion: number;
}

/** Número con el formato del SRI: EEE-PPP-SSSSSSSSS. */
export function numeroSri(establecimiento: string, puntoEmision: string, secuencial: number): string {
  return `${establecimiento}-${puntoEmision}-${String(secuencial).padStart(9, '0')}`;
}

/**
 * El número que le toca al próximo documento de un tipo en la serie PROPIA del emisor, y lo que queda como «siguiente».
 * Cada emisor lleva su contador por tipo: dos RUC distintos pueden tener ambos 001-900-000000001.
 */
export function proximoNumero(e: SerieEmisor, tipo: TipoDocumentoEmisor) {
  const secuencial = tipo === 'FACTURA' ? e.siguienteSecuencial : tipo === 'NOTA_CREDITO' ? e.siguienteNotaCredito : e.siguienteRetencion;
  if (secuencial > 999999999) {
    throw new BadRequestException(tipo === 'FACTURA' ? 'Se agotó la numeración de esta serie.' : tipo === 'NOTA_CREDITO' ? 'Se agotó la numeración de notas de crédito.' : 'Se agotó la numeración de retenciones.');
  }
  const establecimiento = tipo === 'RETENCION' ? e.retEstablecimiento : e.establecimiento;
  const puntoEmision = tipo === 'RETENCION' ? e.retPuntoEmision : e.puntoEmision;
  return { establecimiento, puntoEmision, secuencial, numero: numeroSri(establecimiento, puntoEmision, secuencial), siguiente: secuencial + 1 };
}

/**
 * Un documento ligado (nota de crédito, retención, cobro, pago de un gasto…) HEREDA la empresa de su origen: nunca se toma
 * del cuerpo de la petición. Si la persona manda otra empresa distinta a la del origen se rechaza (no se cruzan empresas).
 */
export function empresaHeredada(origenEmisorId: number | null | undefined, pedidoEmisorId?: unknown): number {
  if (!origenEmisorId) throw new BadRequestException('El documento de origen no tiene empresa asignada.');
  if (pedidoEmisorId !== undefined && pedidoEmisorId !== null && pedidoEmisorId !== '' && Number(pedidoEmisorId) !== origenEmisorId) {
    throw new BadRequestException('Un documento ligado es siempre de la misma empresa que su origen: no se pueden cruzar empresas.');
  }
  return origenEmisorId;
}

/** De qué pilar son los servicios de un contrato o cotización: el único pilar común, o null si hay mezcla o ninguno. */
export function pilarUnico(pilares: (string | null | undefined)[]): string | null {
  const conocidos = [...new Set(pilares.filter((p): p is string => !!p))];
  return conocidos.length === 1 ? conocidos[0] : null;
}

/** La empresa que se propone: la única marcada en el filtro; si no, la única activa del pilar; si no, ninguna. */
export function empresaSugerida(
  emisores: { id: number; pilar: string | null; activo: boolean }[],
  filtro: number[],
  pilar?: string | null,
): number | null {
  const activos = emisores.filter((e) => e.activo);
  const marcados = activos.filter((e) => filtro.includes(e.id));
  if (marcados.length === 1 && filtro.length === 1) return marcados[0].id;
  const porPilar = pilar ? activos.filter((e) => e.pilar === pilar) : [];
  if (porPilar.length === 1) return porPilar[0].id;
  if (marcados.length === 1) return marcados[0].id;
  if (activos.length === 1) return activos[0].id;
  return null;
}
