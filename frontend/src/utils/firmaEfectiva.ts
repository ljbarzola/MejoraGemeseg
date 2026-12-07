import {
  FIRMA_POR_TIPO_DEFECTO, TIPOS_FIRMA,
  type ConfigCustodias, type MomentoFirmaEfectivo,
} from '../types/custodiaGuia';

/** De dónde sale el momento de firma que vale para un viaje que no lo ajusta: el cliente, el tipo de servicio o lo general. */
export type OrigenFirma = 'CLIENTE' | 'TIPO' | 'GENERAL';

export interface FirmaConfigurada {
  momento: MomentoFirmaEfectivo;
  origen: OrigenFirma;
}

const FRASE: Record<MomentoFirmaEfectivo, string> = {
  SALIDA: 'firma al salir',
  LLEGADA: 'firma al llegar',
  AMBOS: 'firma al salir y al llegar',
  NINGUNA: 'sin firma',
};

/** «firma al llegar», «sin firma»… (en minúscula, para usarla dentro de una frase). */
export const fraseFirma = (m: MomentoFirmaEfectivo): string => FRASE[m];

/**
 * Lo que la Configuración de Custodias dice para un viaje, con el mismo orden de prioridad que el servidor
 * (`firmaMomentoEfectivo`): primero el cliente, luego el tipo de servicio y al final lo general de la empresa.
 * (El ajuste del propio viaje manda sobre todo esto y lo resuelve el formulario.)
 */
export function firmaConfigurada(
  config: Pick<ConfigCustodias, 'firmaMomento' | 'firmaPorTipo' | 'firmasPorCliente'>,
  clienteId: number | null,
  tipo: string,
): FirmaConfigurada {
  if (clienteId) {
    const delCliente = (config.firmasPorCliente ?? []).find((f) => f.salesClientId === clienteId);
    if (delCliente) return { momento: delCliente.firmaMomento, origen: 'CLIENTE' };
  }
  const porTipo = config.firmaPorTipo ?? FIRMA_POR_TIPO_DEFECTO;
  const delTipo = TIPOS_FIRMA.some((t) => t.valor === tipo) ? porTipo[tipo as keyof typeof porTipo] : undefined;
  if (delTipo && delTipo !== 'GENERAL') return { momento: delTipo, origen: 'TIPO' };
  return { momento: config.firmaMomento, origen: 'GENERAL' };
}

/** La frase que se muestra bajo «Momento de la firma»: dice qué vale y por qué. */
export function textoFirmaConfigurada(f: FirmaConfigurada, clienteNombre: string, tipo: string): string {
  const frase = FRASE[f.momento];
  if (f.origen === 'CLIENTE') return `Según la configuración de ${clienteNombre || 'este cliente'}: ${frase}`;
  if (f.origen === 'TIPO') {
    const nombreTipo = TIPOS_FIRMA.find((t) => t.valor === tipo)?.etiqueta ?? 'este servicio';
    return `Por defecto para ${nombreTipo}: ${frase}`;
  }
  return `Por defecto de la empresa: ${frase}`;
}
