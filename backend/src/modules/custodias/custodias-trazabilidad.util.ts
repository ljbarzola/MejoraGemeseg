// Reglas puras del Reporte de trazabilidad (2026-12-03, Fase D): marcaciones esperadas, filas de la bitácora de trayecto,
// proyección del esquema del mapa, enlaces a OpenStreetMap y textos. Sin base de datos ni PDFKit, para poder probarlas.

import {
  distanciaM,
  marcacionesTardias,
  type ClasePuntoMapa,
} from './custodias-seguimiento.util';

/** Fotos que entran en el PDF (el resto se ve en el enlace del correo). */
export const MAX_FOTOS_TRAZABILIDAD = 25;

const MIN_MS = 60_000;
const dos = (n: number) => String(n).padStart(2, '0');
const enEcuador = (f: Date) => new Date(f.getTime() - 5 * 3600_000);

// ───────────────────────────── Fechas y duración (hora de Ecuador, UTC-5) ─────────────────────────────

/** «01/12/2026 16:20:44». */
export function fechaHoraSegundos(f: Date | null | undefined): string {
  if (!f || Number.isNaN(f.getTime())) return '—';
  const d = enEcuador(f);
  return `${dos(d.getUTCDate())}/${dos(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${dos(d.getUTCHours())}:${dos(d.getUTCMinutes())}:${dos(d.getUTCSeconds())}`;
}

/** «01/12/2026 16:20». */
export function fechaHoraMinutos(f: Date | null | undefined): string {
  if (!f || Number.isNaN(f.getTime())) return '—';
  return fechaHoraSegundos(f).slice(0, 16);
}

/** «16:13:09». */
export function horaSegundos(f: Date): string {
  const d = enEcuador(f);
  return `${dos(d.getUTCHours())}:${dos(d.getUTCMinutes())}:${dos(d.getUTCSeconds())}`;
}

/** «16:13»; si el día es distinto al del servicio, antepone «02/12 » para que no haya confusión en servicios largos. */
export function horaDeBitacora(f: Date, diaBase: Date | null): string {
  const d = enEcuador(f);
  const hora = `${dos(d.getUTCHours())}:${dos(d.getUTCMinutes())}`;
  if (!diaBase) return hora;
  const b = enEcuador(diaBase);
  const mismoDia =
    b.getUTCFullYear() === d.getUTCFullYear() &&
    b.getUTCMonth() === d.getUTCMonth() &&
    b.getUTCDate() === d.getUTCDate();
  return mismoDia
    ? hora
    : `${dos(d.getUTCDate())}/${dos(d.getUTCMonth() + 1)} ${hora}`;
}

/** «0h 8m», «5h 02m», «1d 3h 5m». Negativos o vacíos dan «0h 0m». */
export function duracionTexto(ms: number | null | undefined): string {
  const total = Math.max(0, Math.floor((ms ?? 0) / MIN_MS));
  const dias = Math.floor(total / 1440);
  const horas = Math.floor((total % 1440) / 60);
  const min = total % 60;
  if (dias > 0) return `${dias}d ${horas}h ${min}m`;
  return `${horas}h ${min}m`;
}

// ───────────────────────────── Marcaciones esperadas ─────────────────────────────

export interface MarcacionEsperada {
  esperadaEn: Date;
  cumplida: boolean;
  /** Cuándo se hizo (solo si `cumplida`). */
  ocurridoEn: Date | null;
  /** Se hizo pasada la hora más la tolerancia. */
  tardia: boolean;
}

/**
 * Las marcaciones que tocaban en el servicio, con la misma regla de las alarmas (CustodiasSeguimientoService.detectar):
 * la siguiente toca a «la última marcación (o la salida) + el intervalo»; pasada esa hora más la tolerancia está
 * atrasada, y por cada intervalo completo que sigue sin marcar hay otra alerta. Una marcación cumple la primera hora
 * cuya ventana alcanza (antes de la hora siguiente); las horas que ya pasaron enteras son «no realizadas».
 *
 * `hastaEn` es el cierre del servicio (la llegada) o, si sigue en camino, ahora. Sin salida no se pueden calcular horas.
 * `alertasVenceEn` son las horas de las alertas «marcación atrasada» ya registradas: cubren el caso de un intervalo que
 * se cambió a mitad del viaje (si una alerta no coincide con ninguna hora calculada, se agrega como no realizada).
 */
export function marcacionesEsperadas(entrada: {
  salidaEn: Date | null;
  hastaEn: Date | null;
  marcaciones: Date[];
  intervaloMin: number;
  toleranciaMin: number;
  alertasVenceEn?: Date[];
}): MarcacionEsperada[] {
  const orden = [...entrada.marcaciones].sort(
    (a, b) => a.getTime() - b.getTime(),
  );
  const intervalo = Math.max(1, entrada.intervaloMin) * MIN_MS;
  const tol = Math.max(0, entrada.toleranciaMin) * MIN_MS;
  if (!entrada.salidaEn) {
    return orden.map((m) => ({
      esperadaEn: m,
      cumplida: true,
      ocurridoEn: m,
      tardia: false,
    }));
  }
  const lista: MarcacionEsperada[] = [];
  let base = entrada.salidaEn.getTime();
  for (const m of orden) {
    const t = m.getTime();
    let vence = base + intervalo;
    // Las horas que pasaron enteras sin marcar.
    while (t >= vence + intervalo) {
      lista.push({
        esperadaEn: new Date(vence),
        cumplida: false,
        ocurridoEn: null,
        tardia: false,
      });
      vence += intervalo;
    }
    lista.push({
      esperadaEn: new Date(vence),
      cumplida: true,
      ocurridoEn: m,
      tardia: t > vence + tol,
    });
    base = t;
  }
  if (entrada.hastaEn) {
    const fin = entrada.hastaEn.getTime();
    let vence = base + intervalo;
    while (fin > vence + tol) {
      lista.push({
        esperadaEn: new Date(vence),
        cumplida: false,
        ocurridoEn: null,
        tardia: false,
      });
      vence += intervalo;
    }
  }
  for (const a of entrada.alertasVenceEn ?? []) {
    const cubierta = lista.some(
      (x) => Math.abs(x.esperadaEn.getTime() - a.getTime()) <= intervalo / 2,
    );
    if (!cubierta)
      lista.push({
        esperadaEn: a,
        cumplida: false,
        ocurridoEn: null,
        tardia: false,
      });
  }
  return lista.sort((x, y) => x.esperadaEn.getTime() - y.esperadaEn.getTime());
}

// ───────────────────────────── Bitácora de trayecto ─────────────────────────────

export interface EventoBitacora {
  clientUuid: string;
  tipo: string;
  novedadTipo: string | null;
  puntoNombre: string | null;
  texto: string | null;
  ocurridoEn: Date;
  lat: number | null;
  lng: number | null;
  datos: unknown;
}

/** Qué se dibuja en la columna «Marcación»: ✓ cumplida, ✓ ámbar tardía, ! carga alterada, ✗ no realizada. */
export type CheckBitacora = 'OK' | 'TARDIA' | 'ALERTA' | 'NO_REALIZADA' | null;

export interface FilaBitacora {
  n: number;
  en: Date;
  detalle: string;
  check: CheckBitacora;
  lat: number | null;
  lng: number | null;
  /** Fila resaltada (parada no autorizada, carga alterada, marcación no realizada). */
  resaltar: boolean;
}

const NOVEDAD_ETIQUETA: Record<string, string> = {
  TRAFICO: 'Tráfico',
  RETEN: 'Retén',
  DESVIO: 'Desvío',
  AVERIA: 'Avería',
  ACCIDENTE: 'Accidente',
  OTRO: 'Otra novedad',
};

const objeto = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};

const conTexto = (base: string, texto: string | null) =>
  texto && texto.trim() ? `${base}: ${texto.trim()}` : base;

/**
 * Filas de la bitácora en orden de hora. Los eventos vienen sin observaciones. Con `noRealizadas` se intercalan las
 * marcaciones que tocaban y no se hicieron (con su hora esperada).
 */
export function construirBitacora(entrada: {
  eventos: EventoBitacora[];
  salidaEn: Date | null;
  intervaloMin: number;
  toleranciaMin: number;
  noRealizadas?: Date[];
  /** Horas de las alertas «marcación atrasada» registradas (misma regla que el mapa). */
  alertasVenceEn?: Date[];
}): FilaBitacora[] {
  const tardias = marcacionesTardias(
    entrada.salidaEn,
    entrada.eventos.filter((e) => e.tipo === 'MARCACION'),
    entrada.intervaloMin,
    entrada.toleranciaMin,
    entrada.alertasVenceEn ?? [],
  );
  const crudas: Omit<FilaBitacora, 'n'>[] = [];
  for (const e of entrada.eventos) {
    const base = { en: e.ocurridoEn, lat: e.lat, lng: e.lng };
    const d = objeto(e.datos);
    if (e.tipo === 'SALIDA') {
      crudas.push({
        ...base,
        detalle: conTexto('Salida del servicio', e.texto),
        check: null,
        resaltar: false,
      });
    } else if (e.tipo === 'LLEGADA') {
      crudas.push({
        ...base,
        detalle: conTexto('Llegada al destino', e.texto),
        check: null,
        resaltar: false,
      });
    } else if (e.tipo === 'PUNTO') {
      crudas.push({
        ...base,
        detalle: conTexto(
          `Punto de control${e.puntoNombre ? `: ${e.puntoNombre}` : ''}`,
          e.texto && e.texto !== e.puntoNombre ? e.texto : null,
        ),
        check: null,
        resaltar: false,
      });
    } else if (e.tipo === 'MARCACION') {
      const intacta = d.intacta !== false;
      crudas.push({
        ...base,
        detalle: intacta
          ? e.texto && e.texto.trim()
            ? e.texto.trim()
            : 'Marcación'
          : conTexto('Carga alterada', e.texto),
        check: !intacta
          ? 'ALERTA'
          : tardias.has(e.clientUuid)
            ? 'TARDIA'
            : 'OK',
        resaltar: !intacta,
      });
    } else if (e.tipo === 'NOVEDAD' && e.novedadTipo === 'PARADA') {
      const autorizada = d.autorizada !== false;
      const motivo = typeof d.motivo === 'string' ? d.motivo : '';
      const titulo = autorizada ? 'Parada' : 'Parada no autorizada';
      const cuerpo = [motivo, e.texto]
        .filter((x) => x && String(x).trim())
        .join(' — ');
      crudas.push({
        ...base,
        detalle: cuerpo ? `${titulo}: ${cuerpo}` : titulo,
        check: null,
        resaltar: !autorizada,
      });
    } else if (e.tipo === 'NOVEDAD') {
      crudas.push({
        ...base,
        detalle: conTexto(
          `Novedad – ${NOVEDAD_ETIQUETA[e.novedadTipo ?? ''] ?? 'Novedad'}`,
          e.texto,
        ),
        check: null,
        resaltar: false,
      });
    }
  }
  for (const f of entrada.noRealizadas ?? []) {
    crudas.push({
      en: f,
      detalle: 'Marcación no realizada (hora esperada)',
      check: 'NO_REALIZADA',
      lat: null,
      lng: null,
      resaltar: true,
    });
  }
  crudas.sort((a, b) => a.en.getTime() - b.en.getTime());
  return crudas.map((f, i) => ({ ...f, n: i + 1 }));
}

// ───────────────────────────── Esquema del mapa (proyección) ─────────────────────────────

export interface PuntoGeo {
  lat: number;
  lng: number;
}

export interface CajaGeo {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export function cajaDe(puntos: PuntoGeo[]): CajaGeo | null {
  if (puntos.length === 0) return null;
  const c: CajaGeo = {
    minLat: Infinity,
    maxLat: -Infinity,
    minLng: Infinity,
    maxLng: -Infinity,
  };
  for (const p of puntos) {
    c.minLat = Math.min(c.minLat, p.lat);
    c.maxLat = Math.max(c.maxLat, p.lat);
    c.minLng = Math.min(c.minLng, p.lng);
    c.maxLng = Math.max(c.maxLng, p.lng);
  }
  return c;
}

const METROS_POR_GRADO = 111_320;
/** Lado mínimo de lo que se muestra (en grados, unos 90 m) para que un solo punto, o puntos casi iguales, no se amplíen sin sentido. */
const SPAN_MINIMO = 0.0008;

export interface Proyeccion {
  /** Posición de cada punto en el área (0,0 = esquina superior izquierda), en el mismo orden. */
  xy: { x: number; y: number }[];
  /** Metros que representa cada unidad del área (cada punto de PDF). */
  metrosPorUnidad: number;
}

/**
 * Proyección equirectangular alrededor del centro de los puntos (x por la longitud corregida por el coseno de la latitud,
 * y por la latitud, norte arriba), ajustada a un área `ancho` × `alto` con un `margen` y la misma escala en los dos ejes.
 */
export function proyectar(
  puntos: PuntoGeo[],
  area: { ancho: number; alto: number; margen: number },
): Proyeccion {
  const caja = cajaDe(puntos);
  if (!caja) return { xy: [], metrosPorUnidad: 1 };
  const latC = (caja.minLat + caja.maxLat) / 2;
  const lngC = (caja.minLng + caja.maxLng) / 2;
  const kx = Math.cos((latC * Math.PI) / 180);
  const spanX = Math.max((caja.maxLng - caja.minLng) * kx, SPAN_MINIMO);
  const spanY = Math.max(caja.maxLat - caja.minLat, SPAN_MINIMO);
  const escala = Math.min(
    (area.ancho - 2 * area.margen) / spanX,
    (area.alto - 2 * area.margen) / spanY,
  );
  return {
    xy: puntos.map((p) => ({
      x: area.ancho / 2 + (p.lng - lngC) * kx * escala,
      y: area.alto / 2 - (p.lat - latC) * escala,
    })),
    metrosPorUnidad: METROS_POR_GRADO / escala,
  };
}

/** El número «redondo» (1, 2 o 5 por una potencia de 10) más grande que no pasa de `metros`. */
export function pasoAgradable(metros: number): number {
  if (!Number.isFinite(metros) || metros <= 0) return 1;
  const potencia = 10 ** Math.floor(Math.log10(metros));
  for (const f of [5, 2, 1]) if (f * potencia <= metros) return f * potencia;
  return potencia;
}

/** «500 m», «2 km», «1,5 km». */
export function etiquetaDistancia(metros: number): string {
  if (metros >= 1000) {
    const km = metros / 1000;
    return `${Number.isInteger(km) ? km : String(km).replace('.', ',')} km`;
  }
  return `${Math.round(metros)} m`;
}

/** Distancia aproximada recorrida: la suma de los tramos de la línea, en metros. */
export function distanciaRecorridaM(linea: PuntoGeo[]): number {
  let total = 0;
  for (let i = 1; i < linea.length; i++)
    total += distanciaM(linea[i - 1], linea[i]);
  return total;
}

// ───────────────────────────── Enlaces a OpenStreetMap ─────────────────────────────

const coord = (n: number) => n.toFixed(6);

/** Enlace a un punto en openstreetmap.org (solo un enlace: el servidor no descarga mapas). */
export function enlaceOsmPunto(lat: number, lng: number, zoom = 18): string {
  return `https://www.openstreetmap.org/?mlat=${coord(lat)}&mlon=${coord(lng)}#map=${zoom}/${coord(lat)}/${coord(lng)}`;
}

/** El zoom (3 a 18) con el que una caja entra en una vista de unos 800 × 600 px. */
export function zoomParaCaja(caja: CajaGeo): number {
  const spanLng = Math.max(caja.maxLng - caja.minLng, 0.00001);
  const spanLat = Math.max(caja.maxLat - caja.minLat, 0.00001);
  const z = Math.min(
    Math.log2((800 * 360) / (256 * spanLng)),
    Math.log2((600 * 180) / (256 * spanLat)),
  );
  return Math.max(3, Math.min(18, Math.floor(z)));
}

/** Enlace a la zona de todo el recorrido en openstreetmap.org. */
export function enlaceOsmRecorrido(caja: CajaGeo): string {
  const lat = (caja.minLat + caja.maxLat) / 2;
  const lng = (caja.minLng + caja.maxLng) / 2;
  return `https://www.openstreetmap.org/#map=${zoomParaCaja(caja)}/${coord(lat)}/${coord(lng)}`;
}

// ───────────────────────────── Colores del mapa ─────────────────────────────

/** Los colores del recorrido (los mismos del mapa de la oficina). */
export const COLORES_MAPA = {
  inicio: '#3b82f6',
  automatica: '#38bdf8',
  cumplida: '#10b981',
  alerta: '#f59e0b',
  paradaNoAutorizada: '#f97316',
  fin: '#8b5cf6',
  otro: '#94a3b8',
} as const;

export type GrupoColorMapa = keyof typeof COLORES_MAPA;

/** A qué color de la leyenda pertenece cada clase de punto del mapa. */
export function grupoColor(clase: ClasePuntoMapa): GrupoColorMapa {
  switch (clase) {
    case 'INICIO':
      return 'inicio';
    case 'AUTO':
      return 'automatica';
    case 'MARCACION':
      return 'cumplida';
    case 'MARCACION_TARDIA':
    case 'ALERTA':
      return 'alerta';
    case 'PARADA_NO_AUTORIZADA':
      return 'paradaNoAutorizada';
    case 'FIN':
      return 'fin';
    default:
      return 'otro';
  }
}

// ───────────────────────────── Nombre del archivo ─────────────────────────────

/** «Trazabilidad_GEM-0009_Inmobiliaria_Guangala_SA.pdf»: sin tildes ni caracteres raros. */
export function nombreArchivoTrazabilidad(
  numeroGuia: string,
  cliente: string,
): string {
  const limpio = (t: string, permitido: string) =>
    (t ?? '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(new RegExp(`[^a-zA-Z0-9${permitido}]+`, 'g'), '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 50);
  const partes = [
    'Trazabilidad',
    limpio(numeroGuia, '-'),
    limpio(cliente, ''),
  ].filter(Boolean);
  return `${partes.join('_')}.pdf`;
}
