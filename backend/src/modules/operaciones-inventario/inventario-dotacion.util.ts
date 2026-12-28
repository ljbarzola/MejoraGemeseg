/**
 * «Dotación del contrato»: un solo listado, una fila por artículo que exige el contrato (arma, chaleco o municiones).
 * Lógica pura que pone las filas al día con lo que de verdad hay entregado en los puestos (la hace Operaciones o el propio listado).
 *
 * - Fila REQUISITO: la agregó una persona. Si su arma sale del puesto, la fila queda sin serie.
 * - Fila ENTREGA: nació de algo ya entregado. Si eso vuelve al rastrillo, la fila se quita.
 */
export type ArticuloDotacion = 'ARMA' | 'CHALECO' | 'MUNICION';
export type OrigenFila = 'REQUISITO' | 'ENTREGA';

export interface FilaGuardada {
  id: number;
  contratoId: number;
  puestoId: number | null;
  articulo: ArticuloDotacion;
  categoria: string | null;
  clase: string | null;
  armaId: number | null;
  cantidad: number;
  serie: string | null;
  origen: OrigenFila;
}
export interface ArmaEntregada {
  id: number;
  contratoId: number;
  puestoId: number;
  categoria: string | null;
  clase: string;
}
/** Chalecos o municiones que hay entregados en un puesto. */
export interface MaterialEntregado {
  contratoId: number;
  puestoId: number;
  articulo: 'CHALECO' | 'MUNICION';
  cantidad: number;
}
export type FilaNueva = Omit<FilaGuardada, 'id' | 'serie'>;
export interface PlanDotacion {
  borrar: number[];
  desligar: number[];
  ligar: { id: number; armaId: number }[];
  cantidades: { id: number; cantidad: number }[];
  insertar: FilaNueva[];
}

/** Si un arma sirve para lo que pide la fila. «NO_LETAL» vale para traumática o de fogueo; un arma sin clase anotada no se descarta. */
export function armaSirve(f: { categoria: string | null; clase: string | null }, a: { categoria: string | null; clase: string }): boolean {
  const categoria = !f.categoria || !a.categoria || (f.categoria === 'NO_LETAL' ? a.categoria === 'TRAUMATICA' || a.categoria === 'FOGUEO' : a.categoria === f.categoria);
  return categoria && (!f.clase || f.clase === a.clase);
}

/** Qué hay que cambiar en las filas para que cuadren con lo entregado. No cambia nada del inventario. */
export function planDotacion(filas: FilaGuardada[], armas: ArmaEntregada[], material: MaterialEntregado[], contratoDePuesto: Map<number, number>): PlanDotacion {
  const plan: PlanDotacion = { borrar: [], desligar: [], ligar: [], cantidades: [], insertar: [] };
  // Las filas de un puesto que ya no existe en su contrato se quitan.
  const vivas = filas.filter((f) => {
    if (f.puestoId == null || contratoDePuesto.get(f.puestoId) === f.contratoId) return true;
    plan.borrar.push(f.id);
    return false;
  });

  // ── Armas ──
  const porId = new Map(armas.map((a) => [a.id, a]));
  const ligadas = new Set<number>();
  const vacias: FilaGuardada[] = [];
  for (const f of vivas) {
    if (f.articulo !== 'ARMA') continue;
    const a = f.armaId != null ? porId.get(f.armaId) : undefined;
    if (a && a.contratoId === f.contratoId && (f.puestoId == null || f.puestoId === a.puestoId) && !ligadas.has(a.id)) {
      ligadas.add(a.id);
    } else if (f.origen === 'ENTREGA') {
      plan.borrar.push(f.id);
    } else {
      if (f.armaId != null) plan.desligar.push(f.id);
      vacias.push(f);
    }
  }
  // Primero las filas de un puesto concreto; después las de todo el contrato.
  vacias.sort((x, y) => (x.puestoId == null ? 1 : 0) - (y.puestoId == null ? 1 : 0) || x.id - y.id);
  for (const a of armas) {
    if (ligadas.has(a.id)) continue;
    const i = vacias.findIndex((f) => f.contratoId === a.contratoId && (f.puestoId == null || f.puestoId === a.puestoId) && armaSirve(f, a));
    if (i >= 0) plan.ligar.push({ id: vacias.splice(i, 1)[0].id, armaId: a.id });
    else plan.insertar.push({ contratoId: a.contratoId, puestoId: null, articulo: 'ARMA', categoria: null, clase: null, armaId: a.id, cantidad: 1, origen: 'ENTREGA' });
  }

  // ── Chalecos y municiones: se cuentan por puesto ──
  for (const articulo of ['CHALECO', 'MUNICION'] as const) {
    const suyas = vivas.filter((f) => f.articulo === articulo);
    const entregado = new Map<string, MaterialEntregado>();
    for (const m of material) {
      if (m.articulo !== articulo || m.cantidad <= 0) continue;
      const k = `${m.contratoId}|${m.puestoId}`;
      const previo = entregado.get(k);
      if (previo) previo.cantidad += m.cantidad;
      else entregado.set(k, { ...m });
    }
    const cuanto = (f: FilaGuardada) => (articulo === 'CHALECO' ? 1 : f.cantidad);
    // Lo que se devolvió sale de las filas que nacieron de una entrega (primero las que no tienen serie escrita).
    const quedan = new Map<string, number>();
    const entregas = suyas.filter((f) => f.origen === 'ENTREGA').sort((x, y) => (x.serie ? 0 : 1) - (y.serie ? 0 : 1) || x.id - y.id);
    for (const f of entregas) {
      const k = `${f.contratoId}|${f.puestoId}`;
      const libre = (entregado.get(k)?.cantidad ?? 0) - (quedan.get(k) ?? 0);
      const n = Math.min(cuanto(f), Math.max(0, libre));
      if (n <= 0) plan.borrar.push(f.id);
      else {
        quedan.set(k, (quedan.get(k) ?? 0) + n);
        if (n !== cuanto(f)) plan.cantidades.push({ id: f.id, cantidad: n });
      }
    }
    // Lo entregado que ninguna fila cubre todavía entra como fila nueva.
    const paraTodo = new Map<number, number>();
    for (const f of suyas) if (f.puestoId == null) paraTodo.set(f.contratoId, (paraTodo.get(f.contratoId) ?? 0) + cuanto(f));
    for (const [k, m] of entregado) {
      const delPuesto = suyas.filter((f) => f.origen === 'REQUISITO' && f.puestoId === m.puestoId && f.contratoId === m.contratoId).reduce((n, f) => n + cuanto(f), 0);
      let falta = m.cantidad - delPuesto - (quedan.get(k) ?? 0);
      const toma = Math.max(0, Math.min(falta, paraTodo.get(m.contratoId) ?? 0));
      paraTodo.set(m.contratoId, (paraTodo.get(m.contratoId) ?? 0) - toma);
      falta -= toma;
      if (falta <= 0) continue;
      const base = { contratoId: m.contratoId, puestoId: m.puestoId, articulo, categoria: null, clase: null, armaId: null, origen: 'ENTREGA' as const };
      if (articulo === 'CHALECO') for (let i = 0; i < falta; i++) plan.insertar.push({ ...base, cantidad: 1 });
      else {
        const previa = entregas.find((f) => `${f.contratoId}|${f.puestoId}` === k && !plan.borrar.includes(f.id));
        if (previa) plan.cantidades.push({ id: previa.id, cantidad: (quedan.get(k) ?? 0) + falta });
        else plan.insertar.push({ ...base, cantidad: falta });
      }
    }
  }
  return plan;
}
