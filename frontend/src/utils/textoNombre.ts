// Nombres que llegan todo en MAYÚSCULAS (puestos, ubicaciones anotadas, ciudades) se muestran con mayúsculas y minúsculas normales
// (2026-12-17). Solo se tocan los textos que vienen enteros en mayúsculas; los siglas de 3 letras o menos (CNE, KIA, SRI) se respetan.
const SIGLAS = new Set(['CNEL', 'CNE', 'IESS', 'CETAD', 'SRI', 'MSP', 'MIES', 'SERCOP', 'GAD', 'EP', 'UPC', 'ECU']);
const MINUSCULAS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'e', 'en', 'a', 'al', 'con', 'por', 'para', 'o', 'u']);

export function nombreLegible(texto: string | null | undefined): string {
  const t = (texto ?? '').trim();
  if (!t) return '';
  return t
    .split(/(\s+|-)/)
    .map((p, i, todas) => {
      if (!p.trim() || p === '-') return p;
      const letras = p.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g, '');
      const baja = p.toLowerCase();
      if (i > 0 && MINUSCULAS.has(baja)) return baja;
      if (p !== p.toUpperCase()) return p; // ya trae minúsculas: alguien lo escribió así
      if (SIGLAS.has(p)) return p;
      if (letras.length <= 3 && /[A-Za-zÁÉÍÓÚÜÑ]/.test(p) && !/\d/.test(p)) return p; // siglas cortas: CNE, KIA, SRI, EX
      void todas;
      return baja.charAt(0).toUpperCase() + baja.slice(1);
    })
    .join('');
}

/** Un contrato «POR COMPLETAR - Entidad» no tiene número todavía: se muestra «Sin número». */
export const esSinNumero = (numero: string | null | undefined): boolean => !numero || /^POR COMPLETAR/i.test(numero.trim());
