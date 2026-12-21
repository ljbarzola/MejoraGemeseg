import { registerDecorator, ValidationOptions } from 'class-validator';

export const MENSAJE_IDENTIFICACION =
  'La cédula o el RUC debe tener 10 o 13 dígitos, solo números (sin espacios ni guiones)';

/** Cédula o RUC ecuatoriano: solo números, 10 (cédula) o 13 (RUC). */
export function esCedulaORucValido(numero: string): boolean {
  return /^(\d{10}|\d{13})$/.test(numero.trim());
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
