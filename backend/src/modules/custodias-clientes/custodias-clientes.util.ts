import { DEFAULT_SUBSERVICIOS } from '../ventas/ventas-subservicios.const';
import { problemaIdentificacionProveedor } from '../contabilidad/gastos.util';
import { esCorreo } from '../custodias/custodias-campo.util';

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


// ───────────────────────────── Datos del cliente (2026-12-22) ─────────────────────────────

/**
 * RUC (13 números) o cédula (10) del cliente, con la misma regla que Proveedores en Contabilidad: forma, provincia, el
 * «001» final y la cédula con su dígito verificador. El dígito de un RUC de sociedad no se exige (hay RUC nuevos del SRI
 * que no lo cumplen). Vacío = sin dato (no es un error).
 */
export function problemaRucCliente(valor: string | null | undefined): string | null {
  const id = (valor ?? '').trim();
  if (!id) return null;
  if (/^\d{10}$/.test(id)) return problemaIdentificacionProveedor('CEDULA', id);
  if (/^\d{13}$/.test(id)) return problemaIdentificacionProveedor('RUC', id);
  return 'El RUC debe tener 13 números, o la cédula 10, sin letras ni espacios.';
}

/** Teléfono: solo números y los signos de siempre (+, espacios, guiones, paréntesis), de 7 a 15 dígitos. */
export function problemaTelefonoCliente(valor: string | null | undefined): string | null {
  const t = (valor ?? '').trim();
  if (!t) return null;
  const digitos = t.replace(/\D/g, '');
  if (!/^[\d\s()+.\-]+$/.test(t) || digitos.length < 7 || digitos.length > 15) {
    return 'El teléfono no es válido: escribe solo números, por ejemplo 0991234567 o 042345678.';
  }
  return null;
}

export function problemaCorreoCliente(valor: string | null | undefined): string | null {
  const c = (valor ?? '').trim();
  if (!c) return null;
  return esCorreo(c) ? null : 'El correo no es válido: debe tener @ y un dominio, por ejemplo nombre@empresa.com.';
}
