/**
 * Las líneas que una factura debe tener por los viajes de custodia que cobra (2026-12-29). Sirve para que no se quite ni se
 * cambie la línea de unos viajes dejando los viajes como «Facturado» (ese dinero no se volvería a ofrecer para cobrar).
 */
export interface ViajeFacturado { custodiaId: number; numeroGuia: string; tipo: string; precioBase: number | null; precioExtras: number }
export interface LineaBasica { descripcion?: string; cantidad: number; precioUnitario: number }

const igual = (a: number, b: number) => Math.abs(a - b) < 0.005;

export interface LineaEsperada { clave: string; cantidad: number; precioUnitario: number; guias: string[] }

/** Una línea por tipo y valor base, más una por los adicionales de cada viaje. Los viajes sin precio guardado no se comprueban. */
export function lineasEsperadas(viajes: ViajeFacturado[]): LineaEsperada[] {
  const bases = new Map<string, LineaEsperada>();
  const extras: LineaEsperada[] = [];
  for (const v of viajes) {
    if (v.precioBase === null || v.precioBase <= 0) continue;
    const clave = `${v.tipo}|${v.precioBase}`;
    const g = bases.get(clave) ?? { clave, cantidad: 0, precioUnitario: v.precioBase, guias: [] };
    g.cantidad += 1;
    g.guias.push(v.numeroGuia);
    bases.set(clave, g);
    if (v.precioExtras > 0) extras.push({ clave: `extra|${v.custodiaId}`, cantidad: 1, precioUnitario: v.precioExtras, guias: [v.numeroGuia] });
  }
  return [...bases.values(), ...extras];
}

/** Las líneas de viajes que ya no están (con la misma cantidad y precio) entre las que se quieren guardar. */
export function lineasDeViajesFaltantes(viajes: ViajeFacturado[], lineas: LineaBasica[]): LineaEsperada[] {
  const libres = [...lineas];
  return lineasEsperadas(viajes).filter((e) => {
    const i = libres.findIndex((l) => igual(Number(l.cantidad), e.cantidad) && igual(Number(l.precioUnitario), e.precioUnitario));
    if (i < 0) return true;
    libres.splice(i, 1);
    return false;
  });
}

/**
 * Las líneas sin un viaje: resta 1 a la línea de su tipo y valor (la quita si queda en 0) y quita la de sus adicionales.
 * Devuelve null si las líneas no cuadran con el viaje (p. ej. factura antigua sin precio por viaje).
 */
export function quitarViajeDeLineas<L extends LineaBasica>(viajes: ViajeFacturado[], custodiaId: number, lineas: L[]): L[] | null {
  const viaje = viajes.find((v) => v.custodiaId === custodiaId);
  if (!viaje || viaje.precioBase === null || viaje.precioBase <= 0) return null;
  const grupo = viajes.filter((v) => v.tipo === viaje.tipo && v.precioBase === viaje.precioBase).length;
  const salida = lineas.map((l) => ({ ...l }));
  const buscar = (cantidad: number, precio: number, pista: string) => {
    const sirve = (l: L) => igual(Number(l.cantidad), cantidad) && igual(Number(l.precioUnitario), precio);
    const conPista = salida.findIndex((l) => sirve(l) && (l.descripcion ?? '').includes(pista));
    return conPista >= 0 ? conPista : salida.findIndex(sirve);
  };
  if (viaje.precioExtras > 0) {
    const e = buscar(1, viaje.precioExtras, viaje.numeroGuia);
    if (e < 0) return null;
    salida.splice(e, 1);
  }
  const i = buscar(grupo, viaje.precioBase, 'Custodia');
  if (i < 0) return null;
  if (grupo === 1) salida.splice(i, 1);
  else {
    const queda = grupo - 1;
    salida[i].cantidad = queda;
    salida[i].descripcion = (salida[i].descripcion ?? '').replace(/\(\d+ viajes?\)/, `(${queda} viaje${queda === 1 ? '' : 's'})`);
  }
  return salida;
}
