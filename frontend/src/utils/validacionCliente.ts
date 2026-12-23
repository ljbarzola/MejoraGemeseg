import { avisoCedula } from './validacionDatos';

/**
 * Datos de un cliente de Custodias (2026-12-22): lo que el servidor NO deja guardar. Es la misma regla que Proveedores
 * (forma, provincia, «001» final y cédula con su dígito verificador); el dígito de un RUC de sociedad solo se avisa
 * (`avisoRuc`), porque el SRI emite RUC nuevos que no lo cumplen. Cada función devuelve el problema en español o null
 * (vacío = sin dato, no es un error). Mantener igual que `problemaRucCliente` y compañía en
 * `backend/src/modules/custodias-clientes/custodias-clientes.util.ts`.
 */

export function problemaRuc(valor: string): string | null {
  const v = valor.trim().replace(/[\s.-]/g, '');
  if (!valor.trim()) return null;
  if (!/^\d+$/.test(v)) return 'El RUC lleva solo números: 13 si es RUC o 10 si es cédula.';
  if (v.length === 10) return avisoCedula(v);
  if (v.length !== 13) return `Faltan o sobran números: el RUC tiene 13 y la cédula 10 (llevas ${v.length}).`;
  const provincia = Number(v.slice(0, 2));
  if (!((provincia >= 1 && provincia <= 24) || provincia === 30)) return 'Los dos primeros números (la provincia) van del 01 al 24 o son 30.';
  if (v.slice(10) === '000') return 'El RUC termina en 001 (o en otro establecimiento), nunca en 000.';
  const tercero = Number(v[2]);
  if (tercero === 7 || tercero === 8) return 'El tercer número del RUC no puede ser 7 ni 8.';
  if (tercero < 6 && avisoCedula(v.slice(0, 10))) return 'Es un RUC de persona natural: sus 10 primeros números deben ser una cédula válida.';
  return null;
}

export function problemaTelefono(valor: string): string | null {
  const t = valor.trim();
  if (!t) return null;
  const digitos = t.replace(/\D/g, '');
  if (!/^[\d\s()+.-]+$/.test(t) || digitos.length < 7 || digitos.length > 15) {
    return 'El teléfono no es válido: escribe solo números, por ejemplo 0991234567 o 042345678.';
  }
  return null;
}

export function problemaCorreo(valor: string): string | null {
  const c = valor.trim();
  if (!c) return null;
  return /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]{2,}$/.test(c)
    ? null
    : 'El correo no es válido: debe tener @ y un dominio, por ejemplo nombre@empresa.com.';
}
