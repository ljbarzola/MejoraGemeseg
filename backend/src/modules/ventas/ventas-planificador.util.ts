// Lógica PURA del planificador de visitas (sin base de datos ni IA): qué semana es, cómo se puntúan los
// candidatos, la semana armada con reglas fijas (plan B cuando la IA no responde) y la validación de lo
// que devuelve el modelo. El modelo solo ELIGE de una lista cerrada de candidatos: el cliente, la
// oportunidad y el lugar los toma siempre el servidor de datos reales, nunca del texto del modelo.

import { distanciaMetros } from './checkin.util';

export const MAX_PROPUESTAS_SEMANA = 8;
/** Hasta qué distancia de la ubicación del vendedor se le propone una visita. */
export const RADIO_KM = 80;
export const MAX_POR_DIA = 2;
/** Por defecto, de las ideas de la semana a lo sumo estas son clientes nuevos; el resto son clientes actuales. */
export const MAX_NUEVOS_MIXTO = 3;
export const MAX_CANDIDATOS = 25;
export type ModoProspeccion = 'MIXTO' | 'SOLO_NUEVOS' | 'SOLO_CLIENTES';

/** Lo que se entendió del texto que escribió la persona al pedir otra propuesta. */
export interface AjustePlanificador {
  modo: ModoProspeccion;
  /** null = el radio de por defecto (RADIO_KM). */
  radioKm: number | null;
  /** Cuántos clientes nuevos pidió («4 nuevos»); null = sin tope concreto. */
  maxNuevos: number | null;
  texto: string;
}

const sinAjuste = (texto: string): AjustePlanificador => ({
  modo: 'MIXTO',
  radioKm: null,
  maxNuevos: null,
  texto,
});

/**
 * Traduce el ajuste libre de «Volver a proponer» a reglas que el servidor puede aplicar, además de mandárselo
 * a la IA. Solo reconoce frases explícitas: lo demás sigue como texto para el modelo, nunca cambia el modo.
 */
export function interpretarAjuste(ajuste?: string | null): AjustePlanificador {
  const texto = (ajuste ?? '').trim().slice(0, 600);
  if (!texto) return sinAjuste(texto);
  const plano = sinTildes(texto);
  const r = sinAjuste(texto);
  if (/solo nuevos|solo negocios nuevos|solo los nuevos|solo clientes nuevos|solo posibles clientes|unicamente nuevos|sin clientes actuales|no quiero clientes actuales|solo prospeccion|solo prospecciones/.test(plano)) {
    r.modo = 'SOLO_NUEVOS';
  } else if (/solo antiguos|solo clientes antiguos|solo clientes actuales|solo los actuales|sin nuevos|no quiero nuevos|nada de nuevos|solo seguimiento/.test(plano)) {
    r.modo = 'SOLO_CLIENTES';
  }
  const km = plano.match(/(\d{1,3})\s*(?:km|kms|kilometros)/);
  if (km) {
    const n = Number(km[1]);
    if (n >= 1 && n <= 300) r.radioKm = n;
  }
  // «4 nuevos», «2 negocios nuevos», «3 clientes nuevos».
  const nuevos = plano.match(/(\d{1,2})\s*(?:negocios |clientes |posibles clientes |prospectos )?nuevos/);
  if (nuevos) {
    const n = Number(nuevos[1]);
    if (n >= 0 && n <= MAX_PROPUESTAS_SEMANA) r.maxNuevos = n;
  }
  return r;
}

/** Cuántos clientes nuevos caben esta semana según lo que pidió la persona. */
export function topeDeNuevos(ajuste: AjustePlanificador): number {
  if (ajuste.modo === 'SOLO_CLIENTES') return 0;
  if (ajuste.maxNuevos != null) return Math.min(ajuste.maxNuevos, MAX_PROPUESTAS_SEMANA);
  return ajuste.modo === 'SOLO_NUEVOS' ? MAX_PROPUESTAS_SEMANA : MAX_NUEVOS_MIXTO;
}

const SUFIJOS_LEGALES =
  /\b(s\.?\s?a\.?|c\.?\s?a\.?|cia\.?|compania|ltda\.?|limitada|s\.?a\.?s\.?|e\.?p\.?|corp\.?|corporacion|grupo|almacenes|empresa|sucursal|matriz|sede|agencia|oficina|bodega central)\b/g;

/**
 * Variantes de un nombre para buscarlo en el mapa. El modelo suele dar el nombre largo («Almacenes De Prati
 * Luque», «Agripac S.A. General Elizalde») y en OpenStreetMap el negocio está con el corto («De Prati»,
 * «Agripac»): se prueba el nombre corto que dio el modelo, el completo y el completo sin sufijos legales ni
 * la ciudad.
 */
export function variantesDeNombre(nombre: string, nombreCorto?: string | null, ciudad?: string | null): string[] {
  const limpiar = (s: string) => s.replace(/\s+/g, ' ').trim();
  const sinSufijos = (s: string) => {
    let t = ` ${s} `;
    t = t.replace(/[(),.]/g, ' ');
    t = sinTildes(t).replace(SUFIJOS_LEGALES, ' ');
    if (ciudad) t = t.replace(new RegExp(`\\b${sinTildes(ciudad).replace(/[^a-z0-9 ]/g, '')}\\b`, 'g'), ' ');
    return limpiar(t);
  };
  const lista = [nombreCorto ?? '', nombre, sinSufijos(nombre)].map(limpiar).filter((s) => s.length >= 3);
  const vistos = new Set<string>();
  return lista.filter((s) => {
    const k = sinTildes(s);
    if (vistos.has(k)) return false;
    vistos.add(k);
    return true;
  });
}

export interface Candidato {
  salesClientId: number;
  opportunityId: number | null;
  clienteNombre: string;
  etapa: string | null;
  titulo: string | null;
  montoCotizado: number | null;
  proximaAccion: string | null; // texto
  proximaAccionDia: string | null; // YYYY-MM-DD
  ultimaVisitaDia: string | null; // YYYY-MM-DD
  ultimaVisitaResultado: string | null;
  diasSinMovimiento: number;
  ciudad: string | null;
  provincia: string | null;
  direccion: string | null;
  lugarNombre: string | null;
  lat: number | null;
  lng: number | null;
  osmId: string | null;
  /** Distancia en línea recta desde la ubicación del vendedor; null si no se sabe (sin punto en el mapa). */
  distanciaKm: number | null;
}

/** Desde dónde se planifica: la ubicación del vendedor (GPS del navegador o, si no, su última visita). */
export interface BaseVendedor {
  /** Punto en el mapa de la sede; null si no se pudo ubicar y solo se conoce el nombre. */
  lat: number | null;
  lng: number | null;
  ciudad: string | null;
  provincia: string | null;
  /** PERFIL = el campo «Ubicación» del usuario; ULTIMA_VISITA = respaldo si el usuario no la tiene. */
  fuente: 'PERFIL' | 'ULTIMA_VISITA';
}

// El campo «Ubicación» del usuario es un nombre libre de sede; estas abreviaturas se entienden como ciudad.
const ALIAS_SEDE: Record<string, string> = {
  gye: 'Guayaquil',
  gquil: 'Guayaquil',
  uio: 'Quito',
  cue: 'Cuenca',
  ctg: 'Cuenca',
};
export function nombreDeSede(nombre: string | null | undefined): string | null {
  const limpio = (nombre ?? '').trim().replace(/\s+/g, ' ');
  if (!limpio) return null;
  return ALIAS_SEDE[sinTildes(limpio)] ?? limpio;
}

/**
 * Negocio nuevo propuesto por la IA y VERIFICADO en el mapa antes de mostrarse. No es un cliente del CRM:
 * al aceptar se crea solo la visita, con el nombre y el lugar que confirmó OpenStreetMap.
 */
/** Lo que la IA encontró en internet de un negocio nuevo. Es información generada: la persona debe verificarla. */
export interface DatosWeb {
  direccion: string | null;
  telefono: string | null;
  sitioWeb: string | null;
  detalle: string | null;
  fuente: string | null;
  /** false = la búsqueda no encontró el negocio con claridad. */
  confirmado: boolean;
}

export function leerDatosWeb(texto: string | null | undefined): DatosWeb | null {
  if (!texto) return null;
  try {
    const d = JSON.parse(texto) as Partial<DatosWeb>;
    return {
      direccion: d.direccion ?? null,
      telefono: d.telefono ?? null,
      sitioWeb: d.sitioWeb ?? null,
      detalle: d.detalle ?? null,
      fuente: d.fuente ?? null,
      confirmado: d.confirmado !== false,
    };
  } catch {
    return null;
  }
}

export interface ProspectoVerificado {
  nombre: string;
  perfil: string | null;
  dia: string | null;
  motivo: string | null;
  ofrecer: string | null;
  preguntar: string | null;
  direccion: string | null;
  ciudad: string | null;
  provincia: string | null;
  lat: number | null;
  lng: number | null;
  osmId: string | null;
  lugarNombre: string | null;
  distanciaKm: number | null;
  /** Lo encontrado en internet (se llena después de verificar en el mapa). */
  web?: DatosWeb | null;
}

export interface PropuestaBorrador {
  /** null en las prospecciones nuevas: no hay cliente en el Directorio. */
  salesClientId: number | null;
  opportunityId: number | null;
  clienteNombre: string;
  dia: string;
  motivo: string;
  ofrecer: string | null;
  preguntar: string | null;
  origen: 'IA' | 'REGLAS';
  tipo: 'CLIENTE' | 'NUEVO';
  perfil?: string | null;
  prospecto?: ProspectoVerificado;
}

const DIA_RE = /^\d{4}-\d{2}-\d{2}$/;
export const esDia = (s: unknown): s is string => typeof s === 'string' && DIA_RE.test(s);

const aFecha = (dia: string) => new Date(`${dia}T00:00:00Z`);
const aDia = (f: Date) => f.toISOString().slice(0, 10);

export function sumarDias(dia: string, n: number): string {
  const f = aFecha(dia);
  f.setUTCDate(f.getUTCDate() + n);
  return aDia(f);
}

/** Lunes de la semana de un día (YYYY-MM-DD). El sábado y el domingo cuentan para la semana que empieza. */
export function lunesDe(dia: string): string {
  const f = aFecha(dia);
  const d = f.getUTCDay(); // 0 domingo … 6 sábado
  if (d === 6) return sumarDias(dia, 2);
  if (d === 0) return sumarDias(dia, 1);
  return sumarDias(dia, -(d - 1));
}

export const diasHabiles = (lunes: string): string[] => [0, 1, 2, 3, 4].map((n) => sumarDias(lunes, n));

const sinTildes = (s: string | null | undefined) =>
  (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function distanciaKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  return Math.round((distanciaMetros(a, b) / 1000) * 10) / 10;
}

// Ciudades de Ecuador que suelen aparecer escritas en una dirección, con su provincia. Sirve para saber de qué zona es
// un cliente que tiene la dirección escrita pero ningún punto en el mapa.
const CIUDADES_EC: Record<string, string> = {
  quito: 'Pichincha', guayaquil: 'Guayas', cuenca: 'Azuay', loja: 'Loja', ambato: 'Tungurahua', manta: 'Manabí',
  portoviejo: 'Manabí', machala: 'El Oro', esmeraldas: 'Esmeraldas', riobamba: 'Chimborazo', ibarra: 'Imbabura',
  latacunga: 'Cotopaxi', babahoyo: 'Los Ríos', quevedo: 'Los Ríos', tulcan: 'Carchi', azogues: 'Cañar',
  puyo: 'Pastaza', tena: 'Napo', macas: 'Morona Santiago', zamora: 'Zamora Chinchipe',
  'santo domingo': 'Santo Domingo de los Tsáchilas', daule: 'Guayas', duran: 'Guayas', samborondon: 'Guayas',
  'santa elena': 'Santa Elena', salinas: 'Santa Elena', cayambe: 'Pichincha', machachi: 'Pichincha',
  sangolqui: 'Pichincha', cumbaya: 'Pichincha', tumbaco: 'Pichincha', otavalo: 'Imbabura', catamayo: 'Loja',
  vilcabamba: 'Loja', gye: 'Guayas', uio: 'Pichincha',
};
const NOMBRE_CIUDAD: Record<string, string> = { gye: 'Guayaquil', uio: 'Quito', tulcan: 'Tulcán', duran: 'Durán', samborondon: 'Samborondón', sangolqui: 'Sangolquí', cumbaya: 'Cumbayá' };

/** Ciudad y provincia que menciona una dirección escrita («Av. 10 de Agosto, Quito»); null si no nombra ninguna. */
export function inferirZonaDeTexto(texto: string | null | undefined): { ciudad: string | null; provincia: string } | null {
  const plano = ` ${sinTildes(texto).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ')} `;
  if (plano.trim().length < 3) return null;
  for (const [ciudad, provincia] of Object.entries(CIUDADES_EC)) {
    if (plano.includes(` ${ciudad} `)) {
      const bonito = NOMBRE_CIUDAD[ciudad] ?? ciudad.replace(/\b\w/g, (m) => m.toUpperCase());
      return { ciudad: bonito, provincia };
    }
  }
  for (const p of new Set(Object.values(CIUDADES_EC))) {
    if (plano.includes(` ${sinTildes(p)} `)) return { ciudad: null, provincia: p };
  }
  return null;
}

/**
 * Deja solo lo que está en la zona de la persona (su «Ubicación»): con punto en el mapa, hasta `radioKm`; sin punto,
 * por la ciudad o provincia (la del mapa o la deducida de la dirección escrita). Lo que no se puede ubicar de
 * ninguna manera NO se incluye (no se mezcla Loja con Quito por no saber): se cuenta en `sinZona`.
 */
export function filtrarPorZona(
  candidatos: Candidato[],
  base: BaseVendedor | null,
  radioKm = RADIO_KM,
): { cercanos: Candidato[]; lejos: Candidato[]; sinZona: Candidato[] } {
  if (!base) return { cercanos: candidatos, lejos: [], sinZona: [] };
  const zonasBase = new Set([sinTildes(base.ciudad), sinTildes(base.provincia)].filter(Boolean));
  const cercanos: Candidato[] = [];
  const lejos: Candidato[] = [];
  const sinZona: Candidato[] = [];
  for (const c of candidatos) {
    if (c.distanciaKm != null && base.lat != null) {
      if (c.distanciaKm <= radioKm) cercanos.push(c);
      else lejos.push(c);
      continue;
    }
    const suyas = [sinTildes(c.ciudad), sinTildes(c.provincia)].filter(Boolean);
    if (!suyas.length) {
      sinZona.push(c);
    } else if (!zonasBase.size || suyas.some((z) => zonasBase.has(z))) {
      cercanos.push(c);
    } else {
      lejos.push(c);
    }
  }
  return { cercanos, lejos, sinZona };
}

const textoCorto = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/\s+/g, ' ');
  return t ? t.slice(0, max) : null;
};

/** Puntaje para decidir a quién proponer primero. Mayor = más urgente. */
export function puntuar(c: Candidato, hoy: string): number {
  let p = 0;
  if (c.proximaAccionDia && c.proximaAccionDia <= hoy) p += 4; // la próxima acción ya venció
  else if (c.proximaAccionDia) p += 1;
  if (c.montoCotizado && c.montoCotizado > 0) p += 2; // cotizó y espera respuesta
  if (c.diasSinMovimiento >= 14) p += 2;
  else if (c.diasSinMovimiento >= 7) p += 1;
  if (!c.ultimaVisitaDia) p += 1; // nunca se le visitó
  else if (c.ultimaVisitaDia <= sumarDias(hoy, -30)) p += 1;
  if (c.ultimaVisitaResultado === 'FOLLOW_UP' || c.ultimaVisitaResultado === 'INTERESTED') p += 1;
  // Lo más cercano a la ubicación del vendedor va primero (hasta 2 puntos menos al llegar a 60 km).
  if (c.distanciaKm != null) p -= Math.min(2, c.distanciaKm / 30);
  return p;
}

export function ordenarCandidatos(candidatos: Candidato[], hoy: string): Candidato[] {
  return [...candidatos].sort((a, b) => puntuar(b, hoy) - puntuar(a, hoy) || b.diasSinMovimiento - a.diasSinMovimiento);
}

/**
 * Reparte las ideas por los días de la semana: máximo MAX_POR_DIA al día y, cuando se puede, la misma
 * ciudad el mismo día. Los días que ya pasaron de esta semana no se usan.
 */
export function repartirPorDias(
  elegidos: Candidato[],
  lunes: string,
  hoy: string,
): { candidato: Candidato; dia: string }[] {
  const futuros = diasHabiles(lunes).filter((d) => d >= hoy);
  const usables = futuros.length ? futuros : diasHabiles(lunes);
  const porCiudad = new Map<string, Candidato[]>();
  for (const c of elegidos) {
    const k = (c.ciudad || c.provincia || 'sin zona').toLowerCase();
    porCiudad.set(k, [...(porCiudad.get(k) ?? []), c]);
  }
  const cupo = new Map<string, number>(usables.map((d) => [d, 0]));
  const salida: { candidato: Candidato; dia: string }[] = [];
  for (const grupo of porCiudad.values()) {
    for (const c of grupo) {
      // Primero se llenan los días con menos visitas: una por día antes de poner la segunda.
      const menor = Math.min(...usables.map((d) => cupo.get(d) ?? 0));
      const libres = usables.filter((d) => (cupo.get(d) ?? 0) === menor && menor < MAX_POR_DIA);
      if (!libres.length) continue;
      const dia = libres.find((d) => salida.some((s) => s.dia === d && sameZone(s.candidato, c))) ?? libres[0];
      cupo.set(dia, (cupo.get(dia) ?? 0) + 1);
      salida.push({ candidato: c, dia });
    }
  }
  return salida.sort((a, b) => a.dia.localeCompare(b.dia));
}

function sameZone(a: Candidato, b: Candidato): boolean {
  const za = (a.ciudad || a.provincia || '').toLowerCase();
  const zb = (b.ciudad || b.provincia || '').toLowerCase();
  return !!za && za === zb;
}

export function motivoPorReglas(c: Candidato, hoy: string): { motivo: string; ofrecer: string; preguntar: string } {
  if (c.proximaAccionDia && c.proximaAccionDia <= hoy) {
    return {
      motivo: `Tenía una próxima acción pendiente${c.proximaAccion ? `: ${c.proximaAccion}` : ''}.`,
      ofrecer: c.titulo ? `Retomar lo conversado sobre «${c.titulo}».` : 'Retomar lo que quedó pendiente.',
      preguntar: '¿Qué falta para avanzar y en qué fecha podemos cerrarlo?',
    };
  }
  if (c.montoCotizado && c.montoCotizado > 0) {
    return {
      motivo: 'Se le envió una cotización y no hay respuesta registrada.',
      ofrecer: 'Resolver dudas de la cotización y ajustar el alcance si hace falta.',
      preguntar: '¿Pudo revisar la cotización? ¿Qué le haría falta para decidir?',
    };
  }
  if (c.diasSinMovimiento >= 14) {
    return {
      motivo: `La oportunidad lleva ${c.diasSinMovimiento} días sin movimiento.`,
      ofrecer: 'Retomar el contacto y confirmar si sigue interesado.',
      preguntar: '¿Sigue vigente la necesidad? ¿Hay un nuevo plazo?',
    };
  }
  return {
    motivo: c.ultimaVisitaDia ? 'Hace tiempo que no se le visita.' : 'Aún no se le ha visitado.',
    ofrecer: 'Presentar los servicios que le pueden servir.',
    preguntar: '¿Cómo manejan hoy su seguridad y qué les gustaría mejorar?',
  };
}

/** Semana armada con reglas fijas: plan B cuando la IA no está disponible o responde mal. */
export function propuestasPorReglas(candidatos: Candidato[], lunes: string, hoy: string): PropuestaBorrador[] {
  const unicos = new Map<number, Candidato>();
  for (const c of ordenarCandidatos(candidatos, hoy)) if (!unicos.has(c.salesClientId)) unicos.set(c.salesClientId, c);
  const elegidos = [...unicos.values()].slice(0, MAX_PROPUESTAS_SEMANA);
  return repartirPorDias(elegidos, lunes, hoy).map(({ candidato, dia }) => ({
    salesClientId: candidato.salesClientId,
    opportunityId: candidato.opportunityId,
    clienteNombre: candidato.clienteNombre,
    dia,
    ...motivoPorReglas(candidato, hoy),
    origen: 'REGLAS' as const,
    tipo: 'CLIENTE' as const,
  }));
}

/**
 * Valida la respuesta del modelo: solo clientes de la lista cerrada, una idea por cliente, el día debe
 * ser de lunes a viernes de la semana (si no, se reacomoda), máximo MAX_PROPUESTAS_SEMANA y MAX_POR_DIA al
 * día. Devuelve [] si no queda nada utilizable (el servicio entonces usa las reglas fijas).
 */
export function validarSalidaIA(
  salida: unknown,
  candidatos: Candidato[],
  lunes: string,
  hoy: string,
  limite = MAX_PROPUESTAS_SEMANA,
): PropuestaBorrador[] {
  const lista = (salida as { propuestas?: unknown } | null)?.propuestas;
  if (!Array.isArray(lista)) return [];
  const porCliente = new Map<number, Candidato>();
  for (const c of candidatos) if (!porCliente.has(c.salesClientId)) porCliente.set(c.salesClientId, c);
  const validosDias = diasHabiles(lunes);
  const vistos = new Set<number>();
  const cupo = new Map<string, number>();
  const salida2: PropuestaBorrador[] = [];
  for (const raw of lista) {
    if (salida2.length >= limite) break;
    const r = raw as Record<string, unknown>;
    const id = Number(r?.salesClientId);
    const cand = porCliente.get(id);
    if (!cand || vistos.has(id)) continue;
    const motivo = textoCorto(r.motivo, 400);
    if (!motivo) continue;
    let dia = esDia(r.dia) && validosDias.includes(r.dia) ? r.dia : null;
    const futuros = validosDias.filter((d) => d >= hoy);
    const opciones = futuros.length ? futuros : validosDias;
    if (!dia || (dia < hoy && futuros.length)) dia = null;
    if (dia && (cupo.get(dia) ?? 0) >= MAX_POR_DIA) dia = null;
    if (!dia) dia = opciones.find((d) => (cupo.get(d) ?? 0) < MAX_POR_DIA) ?? null;
    if (!dia) continue;
    vistos.add(id);
    cupo.set(dia, (cupo.get(dia) ?? 0) + 1);
    salida2.push({
      salesClientId: id,
      opportunityId: cand.opportunityId,
      clienteNombre: cand.clienteNombre,
      dia,
      motivo,
      ofrecer: textoCorto(r.ofrecer, 400),
      preguntar: textoCorto(r.preguntar, 400),
      origen: 'IA',
      tipo: 'CLIENTE',
    });
  }
  return unaCiudadPorDia(salida2, candidatos, lunes, hoy);
}

/**
 * Un mismo día no mezcla ciudades distintas (ni Quito por la mañana y Guayaquil en la tarde): si el modelo
 * lo hizo, se reparten de nuevo los días agrupando por ciudad y se conserva lo que dijo de cada cliente.
 */
export function unaCiudadPorDia(
  borradores: PropuestaBorrador[],
  candidatos: Candidato[],
  lunes: string,
  hoy: string,
): PropuestaBorrador[] {
  const porCliente = new Map(candidatos.map((c) => [c.salesClientId, c]));
  const ciudadesPorDia = new Map<string, Set<string>>();
  for (const b of borradores) {
    const c = porCliente.get(b.salesClientId ?? -1);
    const ciudad = sinTildes(c?.ciudad || c?.provincia);
    if (!ciudad) continue;
    ciudadesPorDia.set(b.dia, (ciudadesPorDia.get(b.dia) ?? new Set()).add(ciudad));
  }
  const mezcla = [...ciudadesPorDia.values()].some((set) => set.size > 1);
  if (!mezcla) return borradores.sort((a, b) => a.dia.localeCompare(b.dia));
  const elegidos = borradores.map((b) => porCliente.get(b.salesClientId ?? -1)).filter((c): c is Candidato => !!c);
  const nuevoDia = new Map(repartirPorDias(elegidos, lunes, hoy).map((r) => [r.candidato.salesClientId, r.dia]));
  return borradores
    .filter((b) => nuevoDia.has(b.salesClientId ?? -1))
    .map((b) => ({ ...b, dia: nuevoDia.get(b.salesClientId ?? -1) as string }))
    .sort((a, b) => a.dia.localeCompare(b.dia));
}

/**
 * Reparte TODAS las ideas de la semana (clientes y clientes nuevos) entre los días disponibles. Llena un día
 * antes de poner el segundo en el mismo, y trata de no mezclar ciudades. Se aplica al final para que lo que
 * escribió la IA no concentrara todo en lunes y martes.
 */
export function repartirBorradores(
  borradores: PropuestaBorrador[],
  candidatos: Candidato[],
  lunes: string,
  hoy: string,
): PropuestaBorrador[] {
  if (!borradores.length) return borradores;
  const porCliente = new Map(candidatos.map((c) => [c.salesClientId, c]));
  const futuros = diasHabiles(lunes).filter((d) => d >= hoy);
  const dias = futuros.length ? futuros : diasHabiles(lunes);
  const cupo = new Map<string, number>(dias.map((d) => [d, 0]));
  const zonasPorDia = new Map<string, string>();
  return borradores
    .map((b) => {
      const c = b.prospecto ?? porCliente.get(b.salesClientId ?? -1);
      const zona = sinTildes(c?.ciudad || c?.provincia);
      const menor = Math.min(...dias.map((d) => cupo.get(d) ?? 0));
      const libres = dias.filter((d) => (cupo.get(d) ?? 0) === menor && menor < MAX_POR_DIA);
      const dia =
        (zona ? libres.find((d) => !zonasPorDia.has(d) || zonasPorDia.get(d) === zona) : undefined) ??
        libres[0] ??
        b.dia;
      cupo.set(dia, (cupo.get(dia) ?? 0) + 1);
      if (zona) zonasPorDia.set(dia, zona);
      return { ...b, dia };
    })
    .sort((a, b) => a.dia.localeCompare(b.dia));
}

/**
 * Prospecciones nuevas que el modelo propuso y el servidor ya verificó en el mapa. No tienen salesClientId:
 * se reparten en los días que aún tienen cupo (hasta `limite`, por defecto toda la semana) sin mezclar ciudades.
 */
export function validarProspecciones(
  salida: unknown,
  verificados: ProspectoVerificado[],
  borradoresCliente: PropuestaBorrador[],
  candidatos: Candidato[],
  lunes: string,
  hoy: string,
  limite = MAX_PROPUESTAS_SEMANA,
): PropuestaBorrador[] {
  const raw = (salida as { prospecciones?: unknown } | null)?.prospecciones;
  if (!Array.isArray(raw) || !verificados.length) return [];
  const porNombre = new Map(verificados.map((p) => [sinTildes(p.nombre), p]));
  const dias = diasHabiles(lunes);
  const futuros = dias.filter((d) => d >= hoy);
  const opciones = futuros.length ? futuros : dias;
  const cupo = new Map<string, number>();
  const zonasPorDia = new Map<string, string>();
  const porCliente = new Map(candidatos.map((c) => [c.salesClientId, c]));
  for (const b of borradoresCliente) {
    cupo.set(b.dia, (cupo.get(b.dia) ?? 0) + 1);
    const c = b.prospecto ?? porCliente.get(b.salesClientId ?? -1);
    const zona = sinTildes(c?.ciudad || c?.provincia);
    if (zona) zonasPorDia.set(b.dia, zona);
  }
  const usados = new Set<string>();
  const salida2: PropuestaBorrador[] = [];
  for (const item of raw) {
    if (salida2.length >= limite) break;
    const r = item as Record<string, unknown>;
    const p = porNombre.get(sinTildes(textoCorto(r.nombre, 120)));
    if (!p || usados.has(sinTildes(p.nombre))) continue;
    const motivo = textoCorto(r.motivo, 400) ?? p.motivo;
    if (!motivo) continue;
    const zona = sinTildes(p.ciudad || p.provincia);
    const dia =
      opciones.find((d) => (cupo.get(d) ?? 0) < MAX_POR_DIA && (!zona || !zonasPorDia.has(d) || zonasPorDia.get(d) === zona)) ??
      opciones.find((d) => (cupo.get(d) ?? 0) < MAX_POR_DIA);
    if (!dia) continue;
    usados.add(sinTildes(p.nombre));
    cupo.set(dia, (cupo.get(dia) ?? 0) + 1);
    if (zona) zonasPorDia.set(dia, zona);
    salida2.push({
      salesClientId: null,
      opportunityId: null,
      clienteNombre: p.nombre,
      dia,
      motivo,
      ofrecer: textoCorto(r.ofrecer, 400) ?? p.ofrecer,
      preguntar: textoCorto(r.preguntar, 400) ?? p.preguntar,
      origen: 'IA',
      tipo: 'NUEVO',
      perfil: p.perfil,
      prospecto: p,
    });
  }
  return salida2;
}

export function parsearJson(mensaje: string): unknown {
  const limpio = mensaje.replace(/```json/gi, '').replace(/```/g, '').trim();
  // El modelo a veces devuelve directamente la lista [...] en vez de {"propuestas": [...]}.
  if (limpio.startsWith('[')) {
    try {
      const lista = JSON.parse(limpio.slice(0, limpio.lastIndexOf(']') + 1));
      return Array.isArray(lista) ? { propuestas: lista } : null;
    } catch {
      return null;
    }
  }
  const inicio = limpio.indexOf('{');
  const fin = limpio.lastIndexOf('}');
  if (inicio < 0 || fin <= inicio) return null;
  try {
    return JSON.parse(limpio.slice(inicio, fin + 1));
  } catch {
    return null;
  }
}
