/**
 * Avisos de datos mal escritos (placa, contenedor, cédula, teléfono, correo). Cada función devuelve un aviso en
 * español para la persona, o null cuando el dato está bien o está vacío. Son AVISOS, nunca bloquean el guardado:
 * quien escribe puede tener un dato raro y correcto (placa extranjera, pasaporte, teléfono de otro país).
 */

const limpiar = (v: string) => v.trim().toUpperCase().replace(/[\s\-_.]/g, '');

// ───────────────────────────── Placa ─────────────────────────────

/** Placa ecuatoriana: 3 letras y 3 o 4 números (ABC-1234, ABC1234, GEM-101); las motos, 2 letras, 3 números y 1 letra. */
export function avisoPlaca(valor: string): string | null {
  const p = limpiar(valor);
  if (!p) return null;
  if (/^[A-Z]{3}\d{3,4}$/.test(p)) return null;
  if (/^[A-Z]{2}\d{3}[A-Z]$/.test(p)) return null; // moto, p. ej. AB-123C
  return 'La placa no parece de Ecuador: son 3 letras y 3 o 4 números, por ejemplo ABC-1234. Revísala.';
}

// ───────────────────────────── Contenedor (ISO 6346) ─────────────────────────────

// Valor de cada letra para el dígito de control: del 10 en adelante, saltando los múltiplos de 11.
const VALOR_LETRA_ISO: Record<string, number> = {};
(() => {
  let n = 10;
  for (const letra of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
    if (n % 11 === 0) n++;
    VALOR_LETRA_ISO[letra] = n;
    n++;
  }
})();

/** Dígito de control de los 10 primeros caracteres (4 letras y 6 números) de un número de contenedor ISO 6346. */
export function digitoControlContenedor(primeros10: string): number {
  let suma = 0;
  for (let i = 0; i < 10; i++) {
    const c = primeros10[i];
    const valor = i < 4 ? VALOR_LETRA_ISO[c] : Number(c);
    suma += valor * 2 ** i;
  }
  return (suma % 11) % 10;
}

/** Número de contenedor: 4 letras (la cuarta U, J o Z), 6 números y el dígito de control (p. ej. CSQU3054383). */
export function avisoContenedor(valor: string): string | null {
  const c = limpiar(valor);
  if (!c) return null;
  if (!/^[A-Z]{3}[UJZ]\d{7}$/.test(c)) {
    return 'El número de contenedor lleva 4 letras (la última U, J o Z) y 7 números, por ejemplo CSQU3054383. Revísalo.';
  }
  if (digitoControlContenedor(c.slice(0, 10)) !== Number(c[10])) {
    return 'El dígito de control (el último número) no cuadra: revisa que el número del contenedor esté completo, tal como está pintado en la puerta.';
  }
  return null;
}

// ───────────────────────────── Cédula ─────────────────────────────

/** ¿La cédula ecuatoriana de 10 números es correcta? (provincia 01-24 o 30 y dígito verificador; el tercer número puede ser 6: hay cédulas «096…» reales.) */
function problemaCedula(c: string): string | null {
  const provincia = Number(c.slice(0, 2));
  if (!((provincia >= 1 && provincia <= 24) || provincia === 30)) {
    return 'Los dos primeros números de la cédula (la provincia) no son válidos. Revísala.';
  }
  let suma = 0;
  for (let i = 0; i < 9; i++) {
    let v = Number(c[i]) * (i % 2 === 0 ? 2 : 1);
    if (v > 9) v -= 9;
    suma += v;
  }
  const verificador = (10 - (suma % 10)) % 10;
  return verificador === Number(c[9]) ? null : 'El dígito verificador de la cédula no cuadra. Revísala.';
}

/**
 * Cédula ecuatoriana. Solo se opina de lo que parece una cédula (solo números): con 10 se comprueba de verdad y con
 * otra cantidad se avisa. Todo lo demás (pasaporte, letras, RUC de 13 números, claves internas) es un documento
 * válido y no se dice nada.
 */
export function avisoCedula(valor: string): string | null {
  const c = valor.trim().replace(/[\s\-.]/g, '');
  if (!c) return null;
  if (!/^\d+$/.test(c)) return null;
  if (c.length === 13) return null; // RUC
  if (c.length !== 10) return 'Una cédula tiene 10 números. Si es otro documento (por ejemplo un pasaporte), ignora este aviso.';
  return problemaCedula(c);
}

// ───────────────────────────── RUC ─────────────────────────────

/**
 * RUC ecuatoriano (13 números). Persona natural: cédula correcta + establecimiento; sociedad privada (tercer número 9) y
 * pública (6): dígito verificador con módulo 11. Es un AVISO: el SRI emite RUC nuevos de sociedades que no cumplen el
 * módulo 11, así que un RUC «raro» puede ser correcto (el servidor solo bloquea largo, provincia y el «000» final).
 */
export function avisoRuc(valor: string): string | null {
  const r = valor.trim().replace(/[\s\-.]/g, '');
  if (!r) return null;
  if (!/^\d{13}$/.test(r)) return 'Un RUC tiene 13 números, sin letras.';
  const provincia = Number(r.slice(0, 2));
  if (!((provincia >= 1 && provincia <= 24) || provincia === 30)) return 'Los dos primeros números del RUC (la provincia) no son válidos. Revísalo.';
  if (r.slice(10) === '000') return 'El RUC termina en 001 (o en otro establecimiento), nunca en 000. Revísalo.';
  const tercero = Number(r[2]);
  if (tercero < 6) return problemaCedula(r.slice(0, 10)) ? 'Los 10 primeros números del RUC deberían ser una cédula válida. Revísalo.' : null;
  const coef = tercero === 9 ? [4, 3, 2, 7, 6, 5, 4, 3, 2] : tercero === 6 ? [3, 2, 7, 6, 5, 4, 3, 2] : null;
  if (!coef) return 'El tercer número del RUC no puede ser 7 ni 8. Revísalo.';
  const suma = coef.reduce((s, c, i) => s + c * Number(r[i]), 0);
  const resto = suma % 11;
  const verificador = resto === 0 ? 0 : 11 - resto;
  return verificador === Number(r[coef.length])
    ? null
    : 'El dígito verificador del RUC no cuadra. Si el SRI te lo dio así (hay RUC nuevos que no cumplen la regla), ignora este aviso.';
}

// ───────────────────────────── Teléfono ─────────────────────────────

/** Teléfono de Ecuador: celular 09XXXXXXXX (o +5939XXXXXXXX) y fijo 0X XXX XXXX. Un número con + de otro país no se revisa. */
export function avisoTelefono(valor: string): string | null {
  const bruto = valor.trim();
  if (!bruto) return null;
  // Las cargas traen a veces dos números en la misma casilla («099… / 098…»): se revisa cada uno.
  const varios = bruto.split(/[/;,]/).map((x) => x.trim()).filter(Boolean);
  if (varios.length > 1) return varios.map(avisoTelefono).find(Boolean) ?? null;
  const conMas = bruto.startsWith('+');
  let n = bruto.replace(/[^\d]/g, '');
  if (conMas) {
    if (!n.startsWith('593')) return null; // número de otro país
    n = `0${n.slice(3)}`;
  } else if (n.startsWith('593') && n.length >= 11) {
    n = `0${n.slice(3)}`;
  }
  if (/^09\d{8}$/.test(n)) return null; // celular
  if (/^0[2-7]\d{7}$/.test(n)) return null; // fijo con código de provincia
  return 'El teléfono no parece de Ecuador: un celular es 09XXXXXXXX y un fijo, 02 XXX XXXX. Revísalo.';
}

// ───────────────────────────── Correo ─────────────────────────────

export function avisoCorreo(valor: string): string | null {
  const c = valor.trim();
  if (!c) return null;
  return /^[^\s@,;<>()]+@[^\s@,;<>()]+\.[^\s@,;<>()]{2,}$/.test(c)
    ? null
    : 'El correo no parece válido: debe tener @ y un dominio, por ejemplo nombre@empresa.com.';
}

/** Dominios que casi siempre son un error al escribir → el que se quiso poner (misma lista que la carga del Excel de RRHH). */
const DOMINIOS_MAL_ESCRITOS: Record<string, string> = {
  'gmil.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmial.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gmail.co': 'gmail.com',
  'gmail.con': 'gmail.com', 'gmail.cm': 'gmail.com', 'hotmai.com': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'hotmial.com': 'hotmail.com',
  'hotmail.con': 'hotmail.com', 'outlok.com': 'outlook.com', 'outlook.con': 'outlook.com', 'yaho.com': 'yahoo.com', 'yahoo.con': 'yahoo.com',
};

/** El correo corregido si el dominio está mal escrito («…@gmil.com» → «…@gmail.com»); null si no hay nada que sugerir. */
export function sugerirCorreo(valor: string): string | null {
  const c = valor.trim();
  const arroba = c.lastIndexOf('@');
  if (arroba < 1) return null;
  const bueno = DOMINIOS_MAL_ESCRITOS[c.slice(arroba + 1).toLowerCase()];
  return bueno ? `${c.slice(0, arroba + 1)}${bueno}` : null;
}
