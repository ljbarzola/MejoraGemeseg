/**
 * RUC y cédula del Ecuador: solo números, 10 (cédula) o 13 (RUC). Pasaporte y «Otro» no se revisan, ni los
 * clientes del exterior. El servidor revisa lo mismo (backend `cacao/common/identificacion.util.ts`).
 */
export const MENSAJE_IDENTIFICACION = 'Debe tener 10 o 13 dígitos, solo números (sin espacios ni guiones).';

/** ¿El país escrito es del exterior? Vacío cuenta como Ecuador. */
export function esPaisExterior(pais: string): boolean {
  const p = pais.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  return p !== '' && p !== 'ecuador';
}

const provinciaValida = (n: string) => {
  const p = Number(n.slice(0, 2));
  return (p >= 1 && p <= 24) || p === 30;
};

/** Cédula: provincia 01-24 o 30, tercer dígito menor que 6 y dígito verificador (módulo 10). */
export function cedulaValida(c: string): boolean {
  if (!/^\d{10}$/.test(c) || !provinciaValida(c) || Number(c[2]) >= 6) return false;
  let suma = 0;
  for (let i = 0; i < 9; i++) {
    let v = Number(c[i]) * (i % 2 === 0 ? 2 : 1);
    if (v > 9) v -= 9;
    suma += v;
  }
  return (10 - (suma % 10)) % 10 === Number(c[9]);
}

export function modulo11(digitos: string, coeficientes: number[], posicionVerificador: number): boolean {
  const suma = coeficientes.reduce((s, c, i) => s + c * Number(digitos[i]), 0);
  const resto = suma % 11;
  return (resto === 0 ? 0 : 11 - resto) === Number(digitos[posicionVerificador]);
}

/** RUC de 13 dígitos: persona natural, sociedad privada (tercer dígito 9) o entidad pública (6). Igual que el servidor. */
export function rucValido(r: string): boolean {
  if (!/^\d{13}$/.test(r) || !provinciaValida(r)) return false;
  const tercero = Number(r[2]);
  if (tercero < 6) return cedulaValida(r.slice(0, 10)) && r.slice(10) !== '000';
  // Sociedades: el SRI emite RUC nuevos que no cumplen el módulo 11 (Contabilidad tampoco lo exige), así que
  // solo se revisa la forma: provincia, tercer dígito y establecimiento. El módulo 11 no se exige.
  if (tercero === 9) return r.slice(10) !== '000';
  if (tercero === 6) return r.slice(9) !== '0000';
  return false;
}

/** Texto del error de un número de identificación, o '' si está bien (o vacío: es opcional). */
export function errorIdentificacion(tipo: string, numero: string, exterior = false): string {
  const n = numero.trim();
  if (!n || exterior) return '';
  if (tipo === 'CEDULA') {
    if (!/^\d{10}$/.test(n)) return 'La cédula debe tener 10 dígitos, solo números. Si es un RUC, elige el tipo «RUC».';
    return cedulaValida(n) ? '' : 'La cédula no es válida: revisa los dígitos.';
  }
  if (tipo === 'RUC') {
    if (!/^\d{13}$/.test(n)) return 'El RUC debe tener 13 dígitos, solo números. Si es una cédula, elige el tipo «Cédula».';
    return rucValido(n) ? '' : 'El RUC no es válido: revisa los dígitos.';
  }
  return '';
}

/**
 * Aviso (no error) para un RUC de sociedad (tercer dígito 9) o de entidad pública (6) cuyo dígito verificador no coincide
 * con el módulo 11. El SRI emite RUC nuevos que no lo cumplen, así que no se bloquea el guardado: solo se pide revisar.
 * Devuelve '' si no aplica o si coincide. El servidor no cambia: es solo de pantalla.
 */
export const AVISO_DIGITO_VERIFICADOR = 'El dígito verificador no coincide; revisa el RUC';
export function avisoDigitoVerificador(tipo: string, numero: string, exterior = false): string {
  const n = numero.trim();
  if (exterior || tipo !== 'RUC' || !rucValido(n)) return '';
  const tercero = Number(n[2]);
  if (tercero === 9) return modulo11(n, [4, 3, 2, 7, 6, 5, 4, 3, 2], 9) ? '' : AVISO_DIGITO_VERIFICADOR;
  if (tercero === 6) return modulo11(n, [3, 2, 7, 6, 5, 4, 3, 2], 8) ? '' : AVISO_DIGITO_VERIFICADOR;
  return '';
}

/** Nombre visible del tipo de identificación (la clave interna es «CEDULA», sin tilde). */
export function etiquetaTipoId(tipo?: string | null): string {
  const t: Record<string, string> = { CEDULA: 'Cédula', RUC: 'RUC', PASAPORTE: 'Pasaporte', OTRO: 'Otro' };
  return (tipo && t[tipo]) || 'Identificación';
}

/** «Este RUC ya es de …» según el tipo, para el número que ya usa otro registro. */
export function mensajeIdentificacionRepetida(tipo: string, nombre: string): string {
  if (tipo === 'RUC') return `Este RUC ya es de ${nombre}`;
  if (tipo === 'CEDULA') return `Esta cédula ya es de ${nombre}`;
  return `Esta identificación ya es de ${nombre}`;
}

/** Si el servidor rechazó el guardado por una identificación repetida, el texto para ponerlo junto al campo; si no, ''. */
export function repetidaDelServidor(err: any): string {
  const d = err?.response?.data;
  return err?.response?.status === 409 && d?.campo === 'idNumber' && typeof d?.message === 'string' ? d.message : '';
}

/**
 * ¿Otro registro de la lista ya tiene este número de identificación? Compara sin importar mayúsculas (como el servidor)
 * y sin contar el que se está editando. Devuelve ese registro, o null.
 */
export function registroConIdentificacion<T extends { id: number; idNumber?: string | null }>(lista: T[], numero: string, idPropio?: number | null): T | null {
  const n = numero.trim().toUpperCase();
  if (!n) return null;
  return lista.find((x) => x.id !== idPropio && (x.idNumber ?? '').trim().toUpperCase() === n) ?? null;
}
