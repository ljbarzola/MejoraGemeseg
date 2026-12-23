/**
 * Sugerencia de categoría, centro de costo y sustento a partir de cómo se registraron los últimos gastos de un proveedor.
 * Función pura. Siempre devuelve el motivo para mostrarlo junto al dato: nada se elige sin que quien registra lo vea.
 */
export interface GastoHistorial {
  categoria: string;
  centroCosto: string;
  sustento: string;
}

export interface SugerenciaGasto {
  categoria: string;
  centroCosto: string;
  sustento: string;
  /** Frase corta para mostrar junto a lo sugerido (vacía si no hay nada que sugerir). */
  motivo: string;
  /** Cuántos gastos se miraron. */
  n: number;
  origen: 'HISTORIAL' | 'HABITUAL' | 'NOMBRE' | 'NINGUNA';
}

/** Cuántos gastos recientes se miran. */
export const GASTOS_A_MIRAR = 5;

const moda = (valores: string[]) => {
  const cuenta = new Map<string, number>();
  for (const v of valores) cuenta.set(v, (cuenta.get(v) ?? 0) + 1);
  let mejor = '';
  let veces = 0;
  for (const [v, c] of cuenta) if (c > veces) { mejor = v; veces = c; }
  return { valor: mejor, veces };
};

/**
 * Proveedores cuyo nombre dice claramente a qué categoría pertenecen (gasolineras, empresas de luz, agua, telefonía, aseguradoras).
 * Lista corta a propósito: si el nombre no es inequívoco, no se sugiere nada.
 */
const POR_NOMBRE: { categoria: string; palabras: RegExp }[] = [
  { categoria: 'COMBUSTIBLE', palabras: /\b(gasolinera|primax|petroecuador|petrocomercial|terpel|combustible|estacion de servicio)\b/ },
  { categoria: 'SERVICIOS_BASICOS', palabras: /\b(cnel|empresa electrica|emaap|interagua|agua potable)\b/ },
  { categoria: 'COMUNICACIONES', palabras: /\b(conecel|claro|otecel|movistar|cnt|netlife|puntonet|telefonica|andinatel|etapa telecom)\b/ },
  { categoria: 'SEGUROS', palabras: /\b(aseguradora|seguros)\b/ },
];
const sinTildes = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Categoría por el nombre del proveedor, solo cuando el nombre es inequívoco. */
export function sugerirPorNombre(nombre: string, categorias: Record<string, string>): SugerenciaGasto | null {
  const t = sinTildes(nombre ?? '');
  const hallada = POR_NOMBRE.find((r) => r.palabras.test(t) && categorias[r.categoria]);
  if (!hallada) return null;
  return {
    categoria: hallada.categoria, centroCosto: '', sustento: '', n: 0, origen: 'NOMBRE',
    motivo: `Se sugiere por el nombre del proveedor («${nombre.trim()}»). Como es su primer gasto, confirma que sea la categoría correcta; el sustento lo eliges tú.`,
  };
}

/** `recientes`: del más nuevo al más viejo, ya sin anulados. `nombre` y `categorias` solo se usan si no hay historial (proveedor nuevo). */
export function sugerirDesdeHistorial(recientes: GastoHistorial[], categoriaHabitual: string, nombre?: string, categorias?: Record<string, string>): SugerenciaGasto {
  const lista = recientes.slice(0, GASTOS_A_MIRAR);
  const n = lista.length;
  const vacia: SugerenciaGasto = { categoria: '', centroCosto: '', sustento: '', motivo: '', n, origen: 'NINGUNA' };
  const cat = moda(lista.map((g) => g.categoria).filter(Boolean));
  // La categoría se sugiere si coincide en todos o en una mayoría clara (60% o más).
  if (n > 0 && cat.valor && cat.veces / n >= 0.6) {
    const todos = cat.veces === n;
    // Solo cuentan los gastos de esa categoría para el centro de costo y el sustento: si todos coinciden, se sugieren.
    const mismos = lista.filter((g) => g.categoria === cat.valor);
    const unico = (k: 'centroCosto' | 'sustento') => {
      const v = [...new Set(mismos.map((g) => g[k]))];
      return mismos.length >= 2 && v.length === 1 && v[0] ? v[0] : '';
    };
    const centroCosto = unico('centroCosto');
    const sustento = unico('sustento');
    const cuantos = n === 1 ? 'su único gasto anterior' : todos ? `sus últimos ${n} gastos` : `${cat.veces} de sus últimos ${n} gastos`;
    const cosas = ['categoría', centroCosto && 'centro de costo', sustento && 'sustento'].filter(Boolean);
    const detalle = cosas.length > 1 ? ` (${cosas.slice(0, -1).join(', ')} y ${cosas[cosas.length - 1]})` : '';
    // Si falta el sustento (o el centro de costo), se dice por qué: con un solo gasto no hay patrón, y con varios no fue siempre el mismo.
    const porQue = !sustento ? (mismos.length < 2 ? ' Con un solo gasto previo no se sugiere el sustento: elígelo tú.' : ' El sustento no se sugiere porque no fue siempre el mismo: elígelo tú.') : '';
    return {
      categoria: cat.valor, centroCosto, sustento, n, origen: 'HISTORIAL',
      motivo: (n === 1 ? 'Así se registró el gasto anterior de este proveedor' : `Así se registraron ${cuantos} de este proveedor`) + detalle + '.' + porQue,
    };
  }
  if (categoriaHabitual) return { ...vacia, categoria: categoriaHabitual, origen: 'HABITUAL', motivo: 'Es la categoría habitual de este proveedor.' };
  if (!n && nombre && categorias) return sugerirPorNombre(nombre, categorias) ?? vacia;
  return vacia;
}
