// Firma del cliente por tipo de servicio (2026-12-02): el acuerdo general de la empresa puede tener, además, un valor
// propio para Hacienda, Contenedores (Puerto) y VIP. Reglas puras, sin base de datos.
//
// Quién manda al decidir cuándo firma el cliente de un viaje: el ajuste del viaje, luego el del cliente, luego el del
// tipo de servicio y, al final, el general de la empresa.

import { BadRequestException } from '@nestjs/common';
import { MOMENTOS_FIRMA, type MomentoFirma } from './custodias-campo.util';

export const TIPOS_FIRMA = ['HACIENDA', 'PUERTO', 'VIP'] as const;
export type TipoFirma = (typeof TIPOS_FIRMA)[number];

/** Lo que vale para un viaje ya resuelto: uno de los tres momentos o «sin firma». */
export type MomentoFirmaEfectivo = MomentoFirma | 'NINGUNA';

/** Lo que se guarda para un tipo: un momento, «sin firma» o «GENERAL» (usa el acuerdo general de la empresa). */
export type FirmaTipoValor = MomentoFirmaEfectivo | 'GENERAL';
export type FirmaPorTipo = Record<TipoFirma, FirmaTipoValor>;

export const VALORES_FIRMA_TIPO: readonly FirmaTipoValor[] = [...MOMENTOS_FIRMA, 'NINGUNA', 'GENERAL'];

/** De entrada: Hacienda firma al llegar, Contenedores no lleva firma y VIP sigue el acuerdo general. */
export const FIRMA_POR_TIPO_DEFECTO: FirmaPorTipo = { HACIENDA: 'LLEGADA', PUERTO: 'NINGUNA', VIP: 'GENERAL' };

export const esTipoFirma = (v: unknown): v is TipoFirma =>
  typeof v === 'string' && (TIPOS_FIRMA as readonly string[]).includes(v);

const esValorFirmaTipo = (v: unknown): v is FirmaTipoValor =>
  typeof v === 'string' && (VALORES_FIRMA_TIPO as readonly string[]).includes(v);

const esObjeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Lo guardado en la columna (o nada) con lo de por defecto donde no hay un valor válido. */
export function resolverFirmaPorTipo(guardado: unknown): FirmaPorTipo {
  let crudo: unknown = guardado;
  if (typeof crudo === 'string') {
    try {
      crudo = JSON.parse(crudo);
    } catch {
      crudo = null;
    }
  }
  const salida: FirmaPorTipo = { ...FIRMA_POR_TIPO_DEFECTO };
  if (!esObjeto(crudo)) return salida;
  for (const t of TIPOS_FIRMA) {
    const v = crudo[t];
    if (esValorFirmaTipo(v)) salida[t] = v;
  }
  return salida;
}

/** Revisa lo que llega de la pantalla de Configuración: solo los tipos que vengan cambian; el resto se conserva. */
export function normalizarFirmaPorTipo(entrada: unknown, actual: FirmaPorTipo): FirmaPorTipo {
  if (!esObjeto(entrada)) throw new BadRequestException('La firma por tipo de servicio no es válida.');
  const salida: FirmaPorTipo = { ...actual };
  for (const [clave, valor] of Object.entries(entrada)) {
    if (!esTipoFirma(clave)) throw new BadRequestException('Ese tipo de servicio no existe.');
    if (!esValorFirmaTipo(valor)) {
      throw new BadRequestException(
        'La firma debe ser al salir, al llegar, en los dos momentos, sin firma o como el acuerdo general.',
      );
    }
    salida[clave] = valor;
  }
  return salida;
}

/** El valor del tipo de un viaje, o null si no hay (tipo desconocido) o se usa el acuerdo general. */
export function firmaDelTipo(porTipo: FirmaPorTipo, tipo: string | null | undefined): MomentoFirmaEfectivo | null {
  if (!esTipoFirma(tipo)) return null;
  const v = porTipo[tipo];
  return v === 'GENERAL' ? null : v;
}
