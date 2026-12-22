import { horasEnPuesto } from './horasTurno';

export interface ChoqueDia { cedula: string; nombre: string; fecha: string; puestos: string[] }

interface PuestoMin { id: number; nombre: string; turnos?: { nombre?: string; horaInicio?: string | null; horaFin?: string | null }[] | null }
interface CodigoMin { codigo: string; esDescanso?: boolean; esCustodia?: boolean; horaInicio?: string | null; horaFin?: string | null }

const min = (h: string) => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
const tramo = (i: string, f: string) => { const a = min(i); let b = min(f); if (b <= a) b += 1440; return [a, b] as const; };

/**
 * Guardias que aparecen en dos puestos el mismo día DENTRO del horario que se está viendo (2026-12-22). Se calcula con la matriz que
 * hay en pantalla, así se actualiza al cambiar una celda, sin recargar. Un día de Día en un puesto y de Noche en otro no cuenta (las
 * horas, las del puesto, no se pisan). Una línea por guardia y día, ordenadas por nombre y fecha.
 * `matriz`: clave «puestoId|cédula|fecha» → código.
 */
export function choquesDeMatriz(matriz: Record<string, string>, puestos: PuestoMin[], codigos: Map<string, CodigoMin>, nombres: Map<string, string>): ChoqueDia[] {
  const porPuesto = new Map(puestos.map((p) => [p.id, p]));
  const dias = new Map<string, { puestoId: number; ini: string | null; fin: string | null }[]>();
  for (const [clave, codigo] of Object.entries(matriz)) {
    if (!codigo) continue;
    const c = codigos.get(codigo);
    if (!c || c.esDescanso || c.esCustodia) continue;
    const [pid, cedula, fecha] = clave.split('|');
    const p = porPuesto.get(Number(pid));
    if (!p || !cedula || !fecha) continue;
    const h = horasEnPuesto(c, p.turnos ?? []);
    const k = `${cedula}|${fecha}`;
    dias.set(k, [...(dias.get(k) ?? []), { puestoId: p.id, ini: h.horaInicio, fin: h.horaFin }]);
  }
  const out: ChoqueDia[] = [];
  for (const [k, lista] of dias) {
    if (lista.length < 2) continue;
    const pisan = lista.filter((a, i) => lista.some((b, j) => {
      if (i === j || a.puestoId === b.puestoId) return false;
      if (!a.ini || !a.fin || !b.ini || !b.fin) return true;
      const [a1, a2] = tramo(a.ini, a.fin);
      const [b1, b2] = tramo(b.ini, b.fin);
      return a1 < b2 && b1 < a2;
    }));
    const ids = [...new Set(pisan.map((x) => x.puestoId))];
    if (ids.length < 2) continue;
    const [cedula, fecha] = k.split('|');
    out.push({ cedula, nombre: nombres.get(cedula) ?? cedula, fecha, puestos: ids.map((id) => porPuesto.get(id)!.nombre) });
  }
  return out.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es') || a.fecha.localeCompare(b.fecha));
}

/** «ACEVEDO ZAMBRANO JORGE JAVIER · 22/12 · Puesto 24h y Puesto 12h». */
export function lineaChoque(c: ChoqueDia): string {
  const fecha = `${c.fecha.slice(8, 10)}/${c.fecha.slice(5, 7)}`;
  return `${c.nombre} · ${fecha} · ${c.puestos.join(' y ')}`;
}
