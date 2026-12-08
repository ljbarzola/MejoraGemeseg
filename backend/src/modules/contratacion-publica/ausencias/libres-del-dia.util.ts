// «Libres hoy» / «Buscar reemplazo»: de los guardias del listado propio de Operaciones, quiénes están libres un
// día (sin turno de trabajo, o con descanso) y quiénes tienen un turno que NO choca con el que hay que cubrir.
// Es código fijo: solo ordena y propone; quién cubre lo decide una persona. Las horas de la semana son las
// PROGRAMADAS en los horarios (borrador o aprobados), no lo que realmente trabajaron.

export interface GuardiaListado {
  cedula: string | null;
  nombre: string;
}

export interface CeldaSemana {
  cedula: string;
  fecha: string; // YYYY-MM-DD
  codigo: string;
  puestoNombre: string;
  contratoId: number;
  /** Nombre con el que quedó la celda en el horario (sirve para guardias sin cédula con un identificador interno). */
  nombre?: string;
}

export interface CodigoHoras {
  nombre: string;
  esDescanso: boolean;
  esCustodia: boolean;
  horaInicio: string | null;
  horaFin: string | null;
}

/** Turno que hay que cubrir (solo cuando se busca reemplazo para una falta concreta). */
export interface TurnoACubrir {
  contratoId: number;
  horaInicio: string | null;
  horaFin: string | null;
}

export interface LibreDelDia {
  cedula: string | null;
  nombre: string;
  /**
   * LIBRE = sin turno de trabajo ese día; COMPATIBLE = tiene un turno que no choca con el que se cubre;
   * SIN_CEDULA = no se puede saber su horario (los horarios y las faltas se llevan por cédula).
   */
  tipo: 'LIBRE' | 'COMPATIBLE' | 'SIN_CEDULA';
  /** «Libre (L)», «Sin turno» o «Turno 06:00–14:00 en Puesto X». */
  turnoHoy: string;
  /** Horas de turno programadas en la semana (lunes a domingo del día consultado). */
  horasSemana: number;
  /** Turnos de la semana que no tienen horas definidas (no suman a las horas). */
  turnosSinHoras: number;
  /** Algo a tener en cuenta antes de llamarlo, o null. */
  aviso: string | null;
  /**
   * Solo al buscar reemplazo: si cubrir ese turno lo dejaría más de 12 h seguidas (porque se junta con su turno,
   * el de antes o el de después), las horas seguidas que sumaría; si no, null. Es un aviso, no un bloqueo.
   */
  horasSeguidas: number | null;
  /** Sin cédula no se puede asignar como cobertura (el horario y las faltas se llevan por cédula). */
  puedeAsignar: boolean;
}

const MS_DIA = 86_400_000;
const aMs = (iso: string) => {
  const [a, m, d] = iso.split('-').map(Number);
  return Date.UTC(a, m - 1, d);
};
const aISO = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Lunes y domingo de la semana de una fecha. */
export function semanaDe(iso: string): { desde: string; hasta: string } {
  const ms = aMs(iso);
  const dow = (new Date(ms).getUTCDay() + 6) % 7; // 0 = lunes
  return { desde: aISO(ms - dow * MS_DIA), hasta: aISO(ms - dow * MS_DIA + 6 * MS_DIA) };
}

const aMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

/** Duración en horas de un turno; fin menor o igual que inicio cruza la medianoche. Null si no tiene horas. */
export function horasDelTurno(inicio: string | null, fin: string | null): number | null {
  if (!inicio || !fin) return null;
  let d = aMin(fin) - aMin(inicio);
  if (d <= 0) d += 1440;
  return d / 60;
}

/** Ventana en minutos desde las 00:00 del día; si cruza la medianoche el fin pasa de 1440. */
function ventana(inicio: string, fin: string, desplazo = 0): [number, number] {
  const i = aMin(inicio);
  let f = aMin(fin);
  if (f <= i) f += 1440;
  return [i + desplazo, f + desplazo];
}

const chocan = (a: [number, number], b: [number, number]) => a[0] < b[1] && b[0] < a[1];

/** Horas SEGUIDAS que quedaría trabajando si cubre `necesidad` y se le juntan turnos que la tocan; null si no pasan de 12. */
function horasSeguidasAlCubrir(ventanas: [number, number][], necesidad: [number, number] | null): number | null {
  if (!necesidad) return null;
  let [ini, fin] = necesidad;
  let creciendo = true;
  while (creciendo) {
    creciendo = false;
    for (const v of ventanas) {
      if (v[1] >= ini && v[0] <= fin && (v[0] < ini || v[1] > fin)) {
        ini = Math.min(ini, v[0]);
        fin = Math.max(fin, v[1]);
        creciendo = true;
      }
    }
  }
  const horas = (fin - ini) / 60;
  return horas > 12 ? Math.round(horas * 10) / 10 : null;
}

const normalizar = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
/** Identificadores internos que usan los horarios para quien aún no tiene cédula. */
const esIdInterno = (c: string) => /^(ID|TEMP)-/i.test(c);

const rango = (inicio: string | null, fin: string | null) => (inicio && fin ? `${inicio}–${fin}` : null);

export interface EntradaLibres {
  fecha: string;
  guardias: GuardiaListado[];
  /** Celdas de los horarios de la empresa desde el día anterior hasta el domingo de esa semana. */
  celdas: CeldaSemana[];
  codigos: Record<string, CodigoHoras>;
  /** Cédulas con una falta activa ese día o que ya cubren otra falta ese día: no se proponen. */
  ocupadas: string[];
  cubrir?: TurnoACubrir | null;
}

const ORDEN_TIPO = { LIBRE: 0, COMPATIBLE: 1, SIN_CEDULA: 2 } as const;

export function libresDelDia(e: EntradaLibres): LibreDelDia[] {
  const { desde, hasta } = semanaDe(e.fecha);
  const ayer = aISO(aMs(e.fecha) - MS_DIA);
  const ocupadas = new Set(e.ocupadas);
  const porCedula = new Map<string, CeldaSemana[]>();
  for (const c of e.celdas) {
    const l = porCedula.get(c.cedula);
    if (l) l.push(c);
    else porCedula.set(c.cedula, [c]);
  }
  const necesidad = e.cubrir?.horaInicio && e.cubrir.horaFin ? ventana(e.cubrir.horaInicio, e.cubrir.horaFin) : null;

  const salida: LibreDelDia[] = [];
  const vistos = new Set<string>();
  for (const g of e.guardias) {
    if (g.cedula) {
      if (vistos.has(g.cedula) || ocupadas.has(g.cedula)) continue;
      vistos.add(g.cedula);
    }
    let celdas: CeldaSemana[];
    if (g.cedula) {
      celdas = porCedula.get(g.cedula) ?? [];
    } else {
      // Sin cédula: sus horarios pueden estar guardados con un identificador interno (ID-…) y su nombre.
      const nombre = normalizar(g.nombre);
      celdas = e.celdas.filter((c) => esIdInterno(c.cedula) && c.nombre && normalizar(c.nombre) === nombre);
      if (celdas.length === 0) {
        salida.push({ cedula: null, nombre: g.nombre, tipo: 'SIN_CEDULA', turnoHoy: 'Horario desconocido', horasSemana: 0, turnosSinHoras: 0, aviso: null, horasSeguidas: null, puedeAsignar: false });
        continue;
      }
    }

    let horasSemana = 0;
    let turnosSinHoras = 0;
    for (const c of celdas) {
      if (c.fecha < desde || c.fecha > hasta) continue;
      const info = e.codigos[c.codigo];
      if (!info || info.esDescanso) continue;
      const h = horasDelTurno(info.horaInicio, info.horaFin);
      if (h === null) {
        if (!info.esCustodia) turnosSinHoras += 1;
      } else horasSemana += h;
    }

    const delDia = celdas.filter((c) => c.fecha === e.fecha);
    const trabajoHoy = delDia.filter((c) => !e.codigos[c.codigo]?.esDescanso);
    const descansoHoy = delDia.find((c) => e.codigos[c.codigo]?.esDescanso);

    // Un turno de noche de ayer termina hoy por la mañana: se avisa, y cuenta para el choque.
    let aviso: string | null = null;
    const ventanasHoy: [number, number][] = [];
    for (const c of celdas.filter((x) => x.fecha === ayer)) {
      const info = e.codigos[c.codigo];
      if (info && !info.esDescanso && info.horaInicio && info.horaFin && aMin(info.horaFin) <= aMin(info.horaInicio)) {
        ventanasHoy.push(ventana(info.horaInicio, info.horaFin, -1440));
        aviso = `Trabajó el turno de noche (${c.codigo}) ayer: confirmar que descansó`;
      }
    }

    if (!g.cedula) {
      // Tiene horario pero no cédula: se ve su semana, pero no se puede asignar hasta que se la pongan.
      const partes = trabajoHoy.map((c) => {
        const info = e.codigos[c.codigo];
        const r = info ? rango(info.horaInicio, info.horaFin) : null;
        return r ? `${r} en ${c.puestoNombre}` : `${c.codigo} en ${c.puestoNombre}`;
      });
      salida.push({
        cedula: null,
        nombre: g.nombre,
        tipo: 'SIN_CEDULA',
        turnoHoy: partes.length ? `Turno ${partes.join(' y ')}` : descansoHoy ? `Libre (${descansoHoy.codigo})` : 'Sin turno',
        horasSemana,
        turnosSinHoras,
        aviso: 'No tiene cédula en el listado: ponle la cédula para poder asignarlo.',
        horasSeguidas: null,
        puedeAsignar: false,
      });
      continue;
    }

    if (trabajoHoy.length === 0) {
      salida.push({
        cedula: g.cedula,
        nombre: g.nombre,
        tipo: 'LIBRE',
        turnoHoy: descansoHoy ? `Libre (${descansoHoy.codigo})` : 'Sin turno',
        horasSemana,
        turnosSinHoras,
        aviso,
        horasSeguidas: horasSeguidasAlCubrir(ventanasHoy, necesidad),
        puedeAsignar: !!g.cedula,
      });
      continue;
    }

    // Con turno de trabajo: solo se ofrece si se busca reemplazo, el turno tiene horas, no choca con el que se
    // cubre y no es de este mismo contrato (el servidor no deja cubrir a quien ya trabaja en el contrato).
    if (!necesidad || !e.cubrir) continue;
    let compatible = true;
    const partes: string[] = [];
    for (const c of trabajoHoy) {
      const info = e.codigos[c.codigo];
      if (!info || info.esCustodia || !info.horaInicio || !info.horaFin || c.contratoId === e.cubrir.contratoId) {
        compatible = false;
        break;
      }
      ventanasHoy.push(ventana(info.horaInicio, info.horaFin));
      partes.push(`${rango(info.horaInicio, info.horaFin)} en ${c.puestoNombre}`);
    }
    if (!compatible) continue;
    if (ventanasHoy.some((v) => chocan(v, necesidad))) continue;
    salida.push({
      cedula: g.cedula,
      nombre: g.nombre,
      tipo: 'COMPATIBLE',
      turnoHoy: `Turno ${partes.join(' y ')}`,
      horasSemana,
      turnosSinHoras,
      aviso,
      horasSeguidas: horasSeguidasAlCubrir(ventanasHoy, necesidad),
      puedeAsignar: !!g.cedula,
    });
  }

  // Primero los libres todo el día, luego los de turno compatible y al final quienes no tienen cédula; dentro de cada
  // grupo, primero quien NO pasaría de 12 h seguidas, luego quien tiene menos horas en la semana y, por último, el nombre.
  return salida.sort(
    (a, b) =>
      ORDEN_TIPO[a.tipo] - ORDEN_TIPO[b.tipo] ||
      Number(a.horasSeguidas !== null) - Number(b.horasSeguidas !== null) ||
      a.horasSemana - b.horasSemana ||
      a.nombre.localeCompare(b.nombre, 'es'),
  );
}
