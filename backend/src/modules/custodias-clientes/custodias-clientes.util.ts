import { DEFAULT_SUBSERVICIOS } from '../ventas/ventas-subservicios.const';

/** Cómo llegó un cliente a la lista de Custodias. */
export type OrigenClienteCustodias = 'MANUAL' | 'VENTAS' | 'VIAJE';

export const ORIGENES_CLIENTE: OrigenClienteCustodias[] = [
  'MANUAL',
  'VENTAS',
  'VIAJE',
];

/**
 * Nombre en el catálogo de servicios de Ventas del sub-servicio «Custodia de Mercadería en Movimiento»
 * (clave CUSTODIA_DE_MERCADERIA_EN_MOVIMIENTO, de Seguridad Física). Las oportunidades y los contratos guardan los
 * servicios por el nombre del catálogo (SalesService.name), que se siembra con esta misma etiqueta.
 */
export const CLAVE_SUBSERVICIO_CUSTODIA =
  'CUSTODIA_DE_MERCADERIA_EN_MOVIMIENTO';
export const NOMBRE_SERVICIO_CUSTODIA: string =
  DEFAULT_SUBSERVICIOS.SEGURIDAD_FISICA.find(
    (s) => s.key === CLAVE_SUBSERVICIO_CUSTODIA,
  )?.label ?? 'Custodia de Mercadería en Movimiento';

/**
 * Servicios del catálogo de Ventas que, al aceptarse una oportunidad o registrarse un contrato, mandan al cliente a
 * Custodias › Clientes. Decisión de Leidy (2026-12-09): la custodia de mercadería y la Seguridad VIP (escoltas).
 * Se comparan por nombre en minúsculas (SalesService.name se siembra con estas etiquetas).
 */
export const CLAVES_SERVICIOS_A_CUSTODIAS = [
  CLAVE_SUBSERVICIO_CUSTODIA,
  'SEGURIDAD_VIP',
];
export const NOMBRES_SERVICIOS_A_CUSTODIAS: string[] =
  CLAVES_SERVICIOS_A_CUSTODIAS.map(
    (clave) =>
      DEFAULT_SUBSERVICIOS.SEGURIDAD_FISICA.find((s) => s.key === clave)?.label,
  )
    .filter((n): n is string => !!n)
    .map((n) => n.toLowerCase());

/** Ruta a la que llevan los avisos de la app y la entrada del menú. */
export const ENLACE_CLIENTES_CUSTODIAS = '/custodias/clientes';
