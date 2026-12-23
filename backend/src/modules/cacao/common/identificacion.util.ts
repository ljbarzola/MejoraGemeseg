import { registerDecorator, ValidationOptions } from 'class-validator';

export const MENSAJE_IDENTIFICACION =
  'La cédula o el RUC debe tener 10 o 13 dígitos, solo números (sin espacios ni guiones)';

/** Cédula o RUC ecuatoriano: solo números, 10 (cédula) o 13 (RUC). */
export function esCedulaORucValido(numero: string): boolean {
  return /^(\d{10}|\d{13})$/.test(numero.trim());
}

const provinciaValida = (n: string) => {
  const p = Number(n.slice(0, 2));
  return (p >= 1 && p <= 24) || p === 30;
};

/** Cédula ecuatoriana: provincia 01-24 o 30, tercer dígito menor que 6 y dígito verificador (módulo 10). */
export function cedulaEcuatorianaValida(c: string): boolean {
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
  const verificador = resto === 0 ? 0 : 11 - resto;
  return verificador === Number(digitos[posicionVerificador]);
}

/**
 * RUC ecuatoriano de 13 dígitos: persona natural (tercer dígito menor que 6: cédula válida + establecimiento),
 * sociedad privada (tercer dígito 9, módulo 11) o entidad pública (tercer dígito 6, módulo 11 sobre 8 dígitos).
 * El establecimiento nunca es «000» (ni «0000» en las públicas).
 */
export function rucEcuatorianoValido(r: string): boolean {
  if (!/^\d{13}$/.test(r) || !provinciaValida(r)) return false;
  const tercero = Number(r[2]);
  if (tercero < 6) return cedulaEcuatorianaValida(r.slice(0, 10)) && r.slice(10) !== '000';
  // Sociedades: el SRI emite RUC nuevos que no cumplen el módulo 11 (Contabilidad tampoco lo exige), así que
  // solo se revisa la forma: provincia, tercer dígito y establecimiento. El módulo 11 no se exige.
  if (tercero === 9) return r.slice(10) !== '000';
  if (tercero === 6) return r.slice(9) !== '0000';
  return false;
}

/**
 * Qué está mal en una cédula o un RUC escrito (con su tipo), o null si está bien. Pasaporte y «Otro» no se revisan
 * (un proveedor «sin identificación» tampoco: sin número no hay nada que revisar).
 */
export function problemaIdentificacion(tipo: string | null | undefined, numero: string | null | undefined): string | null {
  const n = (numero ?? '').trim();
  if (!n) return null;
  if (tipo === 'CEDULA') {
    if (!/^\d{10}$/.test(n)) return 'La cédula debe tener 10 dígitos, solo números. Si es un RUC, elige el tipo «RUC».';
    return cedulaEcuatorianaValida(n) ? null : 'La cédula no es válida: revisa los dígitos.';
  }
  if (tipo === 'RUC') {
    if (!/^\d{13}$/.test(n)) return 'El RUC debe tener 13 dígitos, solo números. Si es una cédula, elige el tipo «Cédula».';
    return rucEcuatorianoValido(n) ? null : 'El RUC no es válido: revisa los dígitos.';
  }
  return null;
}

/** «Este RUC ya es de …» / «Esta cédula ya es de …» según el tipo de identificación. */
export function frasePertenece(tipo: string | null | undefined, nombre: string): string {
  if (tipo === 'RUC') return `Este RUC ya es de ${nombre}`;
  if (tipo === 'CEDULA') return `Esta cédula ya es de ${nombre}`;
  return `Esta identificación ya es de ${nombre}`;
}

/** ¿El país escrito es uno del exterior? Vacío cuenta como Ecuador (el valor por defecto). */
export function esPaisExterior(pais: unknown): boolean {
  if (typeof pais !== 'string') return false;
  const p = pais
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return p !== '' && p !== 'ecuador';
}

/**
 * Valida el número de identificación: si el tipo es Cédula o RUC debe tener 10 o 13 dígitos. Pasaporte y
 * «Otro» no se revisan. Con `conPais`, un cliente del exterior (país distinto de Ecuador) tampoco se revisa.
 * Si el tipo no viene (edición parcial) no se puede saber qué se espera y no se revisa.
 */
export function IdentificacionEcuatoriana(opciones: { conPais?: boolean } = {}, validationOptions?: ValidationOptions) {
  return function (object: object, propertyName: string) {
    registerDecorator({
      name: 'identificacionEcuatoriana',
      target: object.constructor,
      propertyName,
      options: { message: MENSAJE_IDENTIFICACION, ...validationOptions },
      validator: {
        validate(value: unknown, args) {
          if (value === null || value === undefined) return true;
          if (typeof value !== 'string' || value.trim() === '') return true;
          const o = (args?.object ?? {}) as { idType?: string | null; country?: string | null };
          if (o.idType !== 'CEDULA' && o.idType !== 'RUC') return true;
          if (opciones.conPais && esPaisExterior(o.country)) return true;
          return esCedulaORucValido(value);
        },
      },
    });
  };
}
