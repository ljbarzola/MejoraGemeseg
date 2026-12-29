// Dashboard de Contratación Pública (2026-11-18): cifras por entidad. Lógica pura (sin base de
// datos) para poder probarla; el servicio solo trae las filas y llama a `armarDashboard`.
// Las fechas son días de Ecuador en texto YYYY-MM-DD (nunca el día UTC de un timestamp).
import { PROVINCIAS_EC } from '../../ventas/ubicacion.util';

export type TipoEntidad = 'PUBLICA' | 'PRIVADA';

export interface EntidadFila {
  /** Solo tiene órdenes terminadas: no se cuenta como entidad. */
  historica?: boolean;
  id: number;
  nombre: string;
  tipo: string;
  ruc: string | null;
  direccion: string | null;
  sector: string | null;
  provincia: string | null;
}

export interface ContratoFila {
  id: number;
  entidadId: number;
  numero: string;
  estado: string;
  fechaInicio: string;
  fechaFin: string;
  valorTotal: number | null;
  administradorNombre: string | null;
  /** Objeto del contrato: los de relleno dicen «fechas provisionales» aunque ya tengan un número real. */
  objeto?: string | null;
  puestos: number;
  /** Puestos del contrato con su tipo de turno (8H, 12H, 24H) y guardias que requieren (opcional: sin él no hay desglose). */
  puestosDetalle?: { tipoTurno: string; guardias: number }[];
}

export interface EntregaFila {
  /** null = pedido a nombre de una entidad sin registrar: cuenta solo en «Otras (sin registrar)». */
  entidadId: number | null;
  estado: string;
  fechaLimite: string;
  /** Día de Ecuador en que se entregó (null si no se entregó). */
  entregadoDia: string | null;
}

export interface BitacoraFila {
  entidadId: number;
  resultado: string;
  hallazgosAbiertos: number;
}

export interface FaltaFila {
  contratoId: number;
  estado: string;
}

export interface VisitaFila {
  contratoId: number;
}

export interface EntradaDashboard {
  hoy: string;
  entidades: EntidadFila[];
  contratos: ContratoFila[];
  entregas: EntregaFila[];
  /** null = la persona no ve Operaciones: los bloques de bitácoras y faltas no se arman. */
  operaciones: { bitacoras: BitacoraFila[]; faltas: FaltaFila[]; visitas: VisitaFila[] } | null;
}

/** Número de contrato con que se cargaron los horarios antes de tener el contrato real. */
export const NUMERO_POR_COMPLETAR = 'POR COMPLETAR';

const diasEntre = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

/** El número es el de relleno («POR COMPLETAR - …»). */
export const tieneNumeroProvisional = (c: ContratoFila) =>
  c.numero.trim().toUpperCase().startsWith(NUMERO_POR_COMPLETAR);

/**
 * Un contrato cargado como relleno: número «POR COMPLETAR - …» o, si ya le pusieron el número real, un objeto que sigue
 * diciendo «fechas provisionales» (caso «Hospital Móvil No. 2»). Sus fechas son provisionales: no cuenta como vigente ni vencido.
 */
export const esPorCompletar = (c: ContratoFila) =>
  tieneNumeroProvisional(c) || /fechas provisionales/i.test(c.objeto ?? '');

/** Vigente = activo, con número real y la fecha de hoy entre su inicio y su fin. Los «por completar» NUNCA son vigentes. */
export const esVigente = (c: ContratoFila, hoy: string) =>
  c.estado === 'ACTIVO' && !esPorCompletar(c) && c.fechaInicio <= hoy && hoy <= c.fechaFin;

/** Un vigente «vence pronto» si le quedan de 0 a 90 días (el último día cuenta). */
export const DIAS_POR_VENCER = 90;

/** Qué le falta a una entidad, en palabras de la pantalla. */
export function faltantesDe(e: EntidadFila, contratos: ContratoFila[]): string[] {
  const f: string[] = [];
  if (!e.ruc?.trim()) f.push('RUC');
  if (!e.direccion?.trim()) f.push('Dirección');
  if (!e.sector) f.push('Sector');
  if (!e.provincia) f.push('Provincia');
  const activos = contratos.filter((c) => c.estado === 'ACTIVO');
  if (activos.length === 0) {
    f.push('Contrato');
    return f;
  }
  if (activos.some(tieneNumeroProvisional)) f.push('Número del contrato');
  if (activos.some((c) => esPorCompletar(c) && !tieneNumeroProvisional(c))) f.push('Fechas del contrato');
  if (activos.some((c) => c.valorTotal === null || c.valorTotal === 0)) f.push('Valor del contrato');
  if (activos.some((c) => !c.administradorNombre?.trim())) f.push('Administrador del contrato');
  return f;
}

/** El contrato activo que explica lo que falta: primero el «por completar», luego el que no tiene valor o administrador. */
export function contratoPendienteDe(contratos: ContratoFila[]): ContratoFila | null {
  const activos = contratos.filter((c) => c.estado === 'ACTIVO');
  return (
    activos.find(esPorCompletar) ??
    activos.find((c) => !c.valorTotal || !c.administradorNombre?.trim()) ??
    activos[0] ??
    null
  );
}

/** Una entrega en una sola de cuatro cajas, en este orden. */
export function cajaDeEntrega(e: EntregaFila, hoy: string): 'rechazadas' | 'aTiempo' | 'atrasadas' | 'pendientes' {
  if (e.estado === 'RECHAZADO') return 'rechazadas';
  if (e.estado === 'ENTREGADO' || e.estado === 'APROBADO') {
    return e.entregadoDia && e.entregadoDia > e.fechaLimite ? 'atrasadas' : 'aTiempo';
  }
  return e.fechaLimite < hoy ? 'atrasadas' : 'pendientes';
}

/** Los tipos de turno de un puesto, en el orden en que se muestran. */
export const TIPOS_TURNO = [
  { clave: '8H', etiqueta: '8 horas' },
  { clave: '12H', etiqueta: '12 horas' },
  { clave: '24H', etiqueta: '24 horas' },
] as const;
export const etiquetaTurno = (clave: string) => TIPOS_TURNO.find((t) => t.clave === clave)?.etiqueta ?? 'Otro turno';

export type CajaContrato = 'vigentes' | 'porCompletar' | 'vencidosSinCerrar' | 'porIniciar' | 'finalizados';
export const ETIQUETAS_ESTADO: Record<CajaContrato, string> = {
  vigentes: 'Vigentes',
  porCompletar: 'Por completar',
  vencidosSinCerrar: 'Vencidos sin cerrar',
  porIniciar: 'Por iniciar',
  finalizados: 'Finalizados',
};

/**
 * Un contrato en UNA sola caja de estado (2026-12-09; ajustada 2026-12-11). La caja «Vigentes» incluye a los que vencen
 * en los próximos 90 días («vencen en 90 días» es un detalle de esa caja, no una caja aparte: así «Vigentes» coincide
 * con «Con contrato vigente» y con el valor vigente). «Por completar» = ACTIVO cargado como relleno, con fechas
 * provisionales: ni vigente ni vencido. «Vencido sin cerrar» = ACTIVO con fin ya pasado (hay que finalizarlo o
 * renovarlo); «Por iniciar» = ACTIVO con inicio futuro; cualquier otro estado = «Finalizado».
 */
export function cajaDeContrato(c: ContratoFila, hoy: string): CajaContrato {
  if (c.estado !== 'ACTIVO') return 'finalizados';
  if (esPorCompletar(c)) return 'porCompletar';
  if (c.fechaFin < hoy) return 'vencidosSinCerrar';
  if (c.fechaInicio > hoy) return 'porIniciar';
  return 'vigentes';
}

/** Puestos y guardias requeridos por tipo de turno (8H, 12H, 24H; cualquier otro valor va en «Otro turno»). */
export function armarPuestosPorTurno(contratos: { id: number; puestosDetalle?: { tipoTurno: string; guardias: number }[] }[]) {
  const filas = new Map<string, { tipoTurno: string; etiqueta: string; puestos: number; guardias: number; contratos: Set<number> }>();
  for (const t of TIPOS_TURNO) filas.set(t.clave, { tipoTurno: t.clave, etiqueta: t.etiqueta, puestos: 0, guardias: 0, contratos: new Set() });
  for (const c of contratos) {
    for (const p of c.puestosDetalle ?? []) {
      const clave = filas.has(p.tipoTurno) ? p.tipoTurno : 'OTRO';
      const f = filas.get(clave) ?? { tipoTurno: 'OTRO', etiqueta: 'Otro turno', puestos: 0, guardias: 0, contratos: new Set<number>() };
      f.puestos++;
      f.guardias += p.guardias;
      f.contratos.add(c.id);
      filas.set(clave, f);
    }
  }
  const lista = [...filas.values()].map((f) => ({ tipoTurno: f.tipoTurno, etiqueta: f.etiqueta, puestos: f.puestos, guardias: f.guardias, contratos: f.contratos.size }));
  return {
    tipos: lista.filter((f) => f.tipoTurno !== 'OTRO' || f.puestos > 0),
    puestos: lista.reduce((s, f) => s + f.puestos, 0),
    guardias: lista.reduce((s, f) => s + f.guardias, 0),
  };
}

export function armarDashboard(d: EntradaDashboard) {
  const { hoy } = d;
  const porEntidad = new Map<number, ContratoFila[]>();
  for (const c of d.contratos) {
    const lista = porEntidad.get(c.entidadId) ?? [];
    lista.push(c);
    porEntidad.set(c.entidadId, lista);
  }
  const entidadDe = new Map(d.entidades.map((e) => [e.id, e]));
  const contratoDe = new Map(d.contratos.map((c) => [c.id, c]));
  // Las que solo tienen órdenes terminadas no cuentan como entidades (registradas, datos por completar, mapa, sector); sus órdenes sí.
  const registradas = d.entidades.filter((e) => !e.historica);
  const vigentes = d.contratos.filter((c) => entidadDe.has(c.entidadId) && esVigente(c, hoy));

  // ---------------------------------------------------------------- cifras de arriba
  const porVencer = vigentes
    .map((c) => ({ c, dias: diasEntre(hoy, c.fechaFin) }))
    .filter((x) => x.dias >= 0 && x.dias <= DIAS_POR_VENCER);
  const kpis = {
    entidades: registradas.length,
    publicas: registradas.filter((e) => e.tipo !== 'PRIVADA').length,
    privadas: registradas.filter((e) => e.tipo === 'PRIVADA').length,
    conContratoVigente: new Set(vigentes.map((c) => c.entidadId)).size,
    contratosVigentes: vigentes.length,
    contratosPorCompletar: d.contratos.filter((c) => entidadDe.has(c.entidadId) && cajaDeContrato(c, hoy) === 'porCompletar').length,
    porVencer30: porVencer.filter((x) => x.dias <= 30).length,
    porVencer60: porVencer.filter((x) => x.dias <= 60).length,
    porVencer90: porVencer.length,
    valorVigente: vigentes.reduce((s, c) => s + (c.valorTotal ?? 0), 0),
    vigentesSinValor: vigentes.filter((c) => !c.valorTotal).length,
  };

  // ---------------------------------------------------------------- datos por completar
  const datosPorCompletar = registradas
    .map((e) => {
      const contratos = porEntidad.get(e.id) ?? [];
      const activo = contratoPendienteDe(contratos);
      return { entidadId: e.id, nombre: e.nombre, tipo: e.tipo, contratoId: activo?.id ?? null, faltan: faltantesDe(e, contratos) };
    })
    .filter((x) => x.faltan.length > 0)
    .sort((a, b) => b.faltan.length - a.faltan.length || a.nombre.localeCompare(b.nombre, 'es'));

  // ---------------------------------------------------------------- contratos y vencimientos
  const valorPorEntidad = d.entidades
    .map((e) => {
      const vs = vigentes.filter((c) => c.entidadId === e.id);
      return { entidadId: e.id, nombre: e.nombre, tipo: e.tipo, contratos: vs.length, valor: vs.reduce((s, c) => s + (c.valorTotal ?? 0), 0) };
    })
    .filter((x) => x.valor > 0)
    .sort((a, b) => b.valor - a.valor);
  const porEstado = (Object.keys(ETIQUETAS_ESTADO) as CajaContrato[]).map((clave) => {
    const cs = d.contratos.filter((c) => entidadDe.has(c.entidadId) && cajaDeContrato(c, hoy) === clave);
    return {
      clave,
      etiqueta: ETIQUETAS_ESTADO[clave],
      contratos: cs.length,
      valor: cs.reduce((s, c) => s + (c.valorTotal ?? 0), 0),
      // Solo en «Vigentes»: cuántos de ellos vencen en los próximos 90 días (ya están contados dentro).
      vencenEn90: clave === 'vigentes' ? cs.filter((c) => diasEntre(hoy, c.fechaFin) <= DIAS_POR_VENCER).length : 0,
    };
  });
  const contratos = {
    porEstado,
    valorPorEntidad,
    valorPublicas: valorPorEntidad.filter((x) => x.tipo !== 'PRIVADA').reduce((s, x) => s + x.valor, 0),
    valorPrivadas: valorPorEntidad.filter((x) => x.tipo === 'PRIVADA').reduce((s, x) => s + x.valor, 0),
    porVencer: porVencer
      .sort((a, b) => a.dias - b.dias)
      .map(({ c, dias }) => ({ contratoId: c.id, numero: c.numero, entidadId: c.entidadId, entidadNombre: entidadDe.get(c.entidadId)?.nombre ?? '', fechaFin: c.fechaFin, dias })),
  };

  // ---------------------------------------------------------------- entregas
  const cajas = new Map<number, { total: number; aTiempo: number; atrasadas: number; rechazadas: number; pendientes: number }>();
  const otras = { total: 0, aTiempo: 0, atrasadas: 0, rechazadas: 0, pendientes: 0 };
  for (const e of d.entregas) {
    if (e.entidadId === null) {
      otras.total++;
      otras[cajaDeEntrega(e, hoy)]++;
      continue;
    }
    if (!entidadDe.has(e.entidadId)) continue;
    const c = cajas.get(e.entidadId) ?? { total: 0, aTiempo: 0, atrasadas: 0, rechazadas: 0, pendientes: 0 };
    c.total++;
    c[cajaDeEntrega(e, hoy)]++;
    cajas.set(e.entidadId, c);
  }
  const entregasPorEntidad = [...cajas.entries()]
    .map(([entidadId, c]) => ({ entidadId, nombre: entidadDe.get(entidadId)!.nombre, ...c }))
    .sort((a, b) => b.atrasadas - a.atrasadas || b.total - a.total);
  const suma = (k: 'total' | 'aTiempo' | 'atrasadas' | 'rechazadas' | 'pendientes') => entregasPorEntidad.reduce((s, x) => s + x[k], 0) + otras[k];
  const entregas = {
    total: suma('total'), aTiempo: suma('aTiempo'), atrasadas: suma('atrasadas'), rechazadas: suma('rechazadas'), pendientes: suma('pendientes'),
    porEntidad: entregasPorEntidad,
    // Pedidos a nombre de entidades sin registrar, agrupados aparte: suman en los totales de Entregas y en nada más.
    otras: otras.total > 0 ? otras : null,
    // Cumplimiento: de lo que ya tiene resultado (a tiempo, atrasado o rechazado), cuánto llegó a tiempo. Los
    // pendientes que aún no vencen no cuentan. Sin resultados, null (no se inventa un porcentaje).
    cumplimientoPct: (() => {
      const resueltas = suma('aTiempo') + suma('atrasadas') + suma('rechazadas');
      return resueltas > 0 ? Math.round((suma('aTiempo') / resueltas) * 100) : null;
    })(),
  };

  // ---------------------------------------------------------------- mapa
  // Por provincia: entidades (públicas y privadas), puestos de contratos activos y valor de los vigentes.
  const provincias = new Map<string, { entidades: number; publicas: number; privadas: number; puestos: number; valor: number }>();
  let sinProvincia = 0;
  for (const e of registradas) {
    if (!e.provincia) { sinProvincia++; continue; }
    const p = provincias.get(e.provincia) ?? { entidades: 0, publicas: 0, privadas: 0, puestos: 0, valor: 0 };
    p.entidades++;
    if (e.tipo === 'PRIVADA') p.privadas++;
    else p.publicas++;
    const deEntidad = porEntidad.get(e.id) ?? [];
    p.puestos += deEntidad.filter((c) => c.estado === 'ACTIVO').reduce((s, c) => s + c.puestos, 0);
    p.valor += deEntidad.filter((c) => esVigente(c, hoy)).reduce((s, c) => s + (c.valorTotal ?? 0), 0);
    provincias.set(e.provincia, p);
  }
  const mapa = {
    sinProvincia,
    provincias: PROVINCIAS_EC.filter((p) => provincias.has(p.nombre)).map((p) => ({ provincia: p.nombre, lat: p.lat, lng: p.lng, ...provincias.get(p.nombre)! })),
  };

  // ---------------------------------------------------------------- por sector y puestos por tipo de turno (2026-12-09)
  // Sector: entidades, contratos vigentes y su valor. Turnos: puestos y guardias que requieren, de contratos ACTIVOS (como el mapa).
  const sectores = new Map<string, { sector: string; entidades: number; contratosVigentes: number; valor: number }>();
  for (const e of registradas) {
    const nombre = e.sector?.trim() || 'Sin sector';
    const s = sectores.get(nombre) ?? { sector: nombre, entidades: 0, contratosVigentes: 0, valor: 0 };
    s.entidades++;
    for (const c of porEntidad.get(e.id) ?? []) {
      if (!esVigente(c, hoy)) continue;
      s.contratosVigentes++;
      s.valor += c.valorTotal ?? 0;
    }
    sectores.set(nombre, s);
  }
  const porSector = [...sectores.values()].sort((a, b) => (a.sector === 'Sin sector' ? 1 : 0) - (b.sector === 'Sin sector' ? 1 : 0) || b.valor - a.valor || b.entidades - a.entidades || a.sector.localeCompare(b.sector, 'es'));
  const turnos = armarPuestosPorTurno(d.contratos.filter((c) => c.estado === 'ACTIVO'));

  // ---------------------------------------------------------------- operaciones (bitácoras, faltas, visitas)
  let operaciones: null | {
    bitacoras: { total: number; conErrores: number; hallazgosAbiertos: number; porEntidad: { entidadId: number; nombre: string; hojas: number; conErrores: number; hallazgosAbiertos: number }[] };
    faltas: { total: number; cubiertas: number; sinCubrir: number; visitas: number; porEntidad: { entidadId: number; nombre: string; faltas: number; cubiertas: number; sinCubrir: number; visitas: number; contratoIds: number[] }[] };
  } = null;
  if (d.operaciones) {
    const bit = new Map<number, { hojas: number; conErrores: number; hallazgosAbiertos: number }>();
    for (const b of d.operaciones.bitacoras) {
      if (!entidadDe.has(b.entidadId)) continue;
      const x = bit.get(b.entidadId) ?? { hojas: 0, conErrores: 0, hallazgosAbiertos: 0 };
      x.hojas++;
      if (b.resultado === 'CON_ERRORES') x.conErrores++;
      x.hallazgosAbiertos += b.hallazgosAbiertos;
      bit.set(b.entidadId, x);
    }
    const bitPorEntidad = [...bit.entries()]
      .map(([entidadId, x]) => ({ entidadId, nombre: entidadDe.get(entidadId)!.nombre, ...x }))
      .sort((a, b) => b.hallazgosAbiertos - a.hallazgosAbiertos || b.conErrores - a.conErrores || b.hojas - a.hojas);

    const fal = new Map<number, { faltas: number; cubiertas: number; sinCubrir: number; visitas: number }>();
    const cajaFalta = (contratoId: number) => {
      const entidadId = contratoDe.get(contratoId)?.entidadId;
      if (entidadId === undefined || !entidadDe.has(entidadId)) return null;
      const x = fal.get(entidadId) ?? { faltas: 0, cubiertas: 0, sinCubrir: 0, visitas: 0 };
      fal.set(entidadId, x);
      return x;
    };
    for (const f of d.operaciones.faltas) {
      if (f.estado === 'ANULADA') continue;
      const x = cajaFalta(f.contratoId);
      if (!x) continue;
      x.faltas++;
      if (f.estado === 'CUBIERTA') x.cubiertas++;
      else x.sinCubrir++;
    }
    for (const v of d.operaciones.visitas) {
      const x = cajaFalta(v.contratoId);
      if (x) x.visitas++;
    }
    const falPorEntidad = [...fal.entries()]
      // `contratoIds`: para abrir en Contratos las órdenes de esa entidad.
      .map(([entidadId, x]) => ({ entidadId, nombre: entidadDe.get(entidadId)!.nombre, ...x, contratoIds: (porEntidad.get(entidadId) ?? []).map((c) => c.id) }))
      .sort((a, b) => b.sinCubrir - a.sinCubrir || b.faltas - a.faltas || b.visitas - a.visitas);
    operaciones = {
      bitacoras: {
        total: bitPorEntidad.reduce((s, x) => s + x.hojas, 0),
        conErrores: bitPorEntidad.reduce((s, x) => s + x.conErrores, 0),
        hallazgosAbiertos: bitPorEntidad.reduce((s, x) => s + x.hallazgosAbiertos, 0),
        porEntidad: bitPorEntidad,
      },
      faltas: {
        total: falPorEntidad.reduce((s, x) => s + x.faltas, 0),
        cubiertas: falPorEntidad.reduce((s, x) => s + x.cubiertas, 0),
        sinCubrir: falPorEntidad.reduce((s, x) => s + x.sinCubrir, 0),
        visitas: falPorEntidad.reduce((s, x) => s + x.visitas, 0),
        porEntidad: falPorEntidad,
      },
    };
  }

  return { hoy, kpis, datosPorCompletar, contratos, entregas, mapa, porSector, turnos, operaciones };
}

export type DashboardCP = ReturnType<typeof armarDashboard>;
