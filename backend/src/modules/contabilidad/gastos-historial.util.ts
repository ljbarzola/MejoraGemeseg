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
  origen: 'HISTORIAL' | 'HABITUAL' | 'NINGUNA';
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

/** `recientes`: del más nuevo al más viejo, ya sin anulados. */
export function sugerirDesdeHistorial(recientes: GastoHistorial[], categoriaHabitual: string): SugerenciaGasto {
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
    return {
      categoria: cat.valor, centroCosto, sustento, n, origen: 'HISTORIAL',
      motivo: (n === 1 ? 'Así se registró el gasto anterior de este proveedor' : `Así se registraron ${cuantos} de este proveedor`) + detalle + '.',
    };
  }
  if (categoriaHabitual) return { ...vacia, categoria: categoriaHabitual, origen: 'HABITUAL', motivo: 'Es la categoría habitual de este proveedor.' };
  return vacia;
}
