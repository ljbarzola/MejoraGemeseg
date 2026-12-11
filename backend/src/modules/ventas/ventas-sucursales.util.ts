/**
 * Numeración de documentos por sucursal (p. ej. Megamont Loja = ML, Megamont Guayaquil = MG).
 * Desde 2026-12-11 la lista vive en cada plantilla (columna `SalesTemplate.numberingBranches`, JSON), en el editor de
 * numeración de la plantilla. La clave global `sucursales_numeracion` de SalesSetting solo se lee una vez, al arrancar,
 * para copiarla a las plantillas que aún no tienen la suya. Lo de aquí son funciones puras.
 */

/** Clave de la config global antigua (solo la usa la migración inicial). */
export const CLAVE_SUCURSALES = 'sucursales_numeracion';
/** Clave dentro de `fieldValues` donde el documento guarda la sucursal elegida (no es un campo de la plantilla). */
export const CAMPO_SUCURSAL = '__sucursal';
export const MAX_SUCURSALES = 20;

export interface Sucursal {
  clave: string;
  nombre: string;
  prefijo: string;
  /** Ciudades con las que se propone esta sucursal por defecto (el vendedor puede cambiarla). */
  ciudades: string[];
}

export interface ConfigSucursales {
  sucursales: Sucursal[];
  /** Plantillas que pedían elegir sucursal. `null` = nunca guardado: aplicaba a las plantillas «Megamont». */
  plantillas: number[] | null;
}

export const SUCURSALES_INICIALES: Sucursal[] = [
  { clave: 'loja', nombre: 'Loja', prefijo: 'ML', ciudades: ['Loja'] },
  { clave: 'guayaquil', nombre: 'Guayaquil', prefijo: 'MG', ciudades: ['Guayaquil'] },
];

export function sinTildes(texto: string): string {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function claveDeSucursal(nombre: string): string {
  return sinTildes(nombre).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

/** Lee la config global antigua (solo para la migración inicial) y devuelve siempre una configuración válida. */
export function configSucursalesDe(guardado: unknown): ConfigSucursales {
  const g = (guardado && typeof guardado === 'object' ? guardado : {}) as Partial<ConfigSucursales>;
  const lista = Array.isArray(g.sucursales) ? g.sucursales : null;
  const sucursales: Sucursal[] = lista
    ? lista
        .filter((s) => s && typeof s === 'object' && s.clave && s.prefijo)
        .map((s) => ({
          clave: String(s.clave),
          nombre: String(s.nombre || s.clave),
          prefijo: String(s.prefijo),
          ciudades: Array.isArray(s.ciudades) ? s.ciudades.map((c) => String(c)).filter(Boolean) : [],
        }))
    : SUCURSALES_INICIALES.map((s) => ({ ...s, ciudades: [...s.ciudades] }));
  const plantillas = Array.isArray(g.plantillas) ? g.plantillas.map((n) => Number(n)).filter((n) => Number.isInteger(n)) : null;
  return { sucursales, plantillas };
}

/** Sucursales guardadas en la plantilla (`numberingBranches`). Sin nada o vacío: la plantilla usa su prefijo único. */
export function sucursalesDeColumna(guardado: unknown): Sucursal[] {
  return Array.isArray(guardado) ? configSucursalesDe({ sucursales: guardado }).sucursales : [];
}

export function numeroConPrefijo(prefijo: string, numero: number, digitos: number): string {
  return `${prefijo}-${String(numero).padStart(digitos, '0')}`;
}

/** Sucursal propuesta según los valores de ciudad del documento (la primera que coincida). */
export function sucursalPorCiudad(sucursales: Sucursal[], valores: string[]): Sucursal | null {
  const vistos = valores.map((v) => sinTildes(v)).filter(Boolean);
  for (const v of vistos) {
    const hallada = sucursales.find((s) => s.ciudades.some((c) => sinTildes(c) === v) || sinTildes(s.nombre) === v);
    if (hallada) return hallada;
  }
  return null;
}

/** Valida lo que llega del editor de la plantilla; devuelve el mensaje de error o la lista limpia. */
export function validarSucursales(
  entrada: Array<Partial<Sucursal>>,
): { error: string } | { sucursales: Sucursal[] } {
  if (!Array.isArray(entrada)) return { error: 'La lista de sucursales no es válida.' };
  if (entrada.length > MAX_SUCURSALES) return { error: `Se admiten hasta ${MAX_SUCURSALES} sucursales.` };
  const claves = new Set<string>();
  const prefijos = new Set<string>();
  const limpia: Sucursal[] = [];
  for (const s of entrada) {
    const nombre = String(s?.nombre ?? '').trim().slice(0, 60);
    if (!nombre) return { error: 'Cada sucursal necesita un nombre (por ejemplo «Loja»).' };
    const prefijo = String(s.prefijo ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{1,10}$/.test(prefijo)) {
      return { error: `El prefijo de «${nombre}» debe tener de 1 a 10 letras o números, sin espacios (por ejemplo ML).` };
    }
    const clave = String(s.clave ?? '').trim() || claveDeSucursal(nombre);
    if (!clave) return { error: `Ponle un nombre con letras o números a la sucursal «${nombre}».` };
    if (claves.has(clave)) return { error: `La sucursal «${nombre}» está repetida.` };
    if (prefijos.has(prefijo)) return { error: `El prefijo ${prefijo} está repetido: cada sucursal lleva el suyo.` };
    claves.add(clave);
    prefijos.add(prefijo);
    const ciudades = Array.isArray(s.ciudades)
      ? [...new Set(s.ciudades.map((c) => String(c).trim()).filter(Boolean))].slice(0, 20)
      : [];
    limpia.push({ clave, nombre, prefijo, ciudades });
  }
  return { sucursales: limpia };
}
