/**
 * Reglas del motor de la Central, como funciones puras (sin base de datos ni reloj propio) para poder probarlas.
 * Las horas de las cuentas son de Ecuador continental (America/Guayaquil, UTC-5 todo el año, sin horario de verano).
 */
export const PRIORIDAD = { URGENTE: 1, ALTA: 2, MEDIA: 3, BAJA: 4 } as const;

export type FuncionCodigo = 'NORMAL' | 'APERTURA' | 'CIERRE' | 'PRUEBA';
export type EstadoCuenta = 'ACTIVA' | 'PRUEBA' | 'BAJA';
export type MotivoEvento =
  'CODIGO' | 'CODIGO_DESCONOCIDO' | 'CUENTA_DESCONOCIDA';

export interface CodigoMotor {
  nombre: string;
  prioridad: number;
  suena: boolean;
  requiereAtencion: boolean;
}

export interface Clasificacion {
  /** false = señal informativa: queda en «Señales» y no entra a la bandeja. */
  requiereAtencion: boolean;
  prioridad: number;
  suena: boolean;
  motivo: MotivoEvento;
  titulo: string;
  cuentaEnPrueba: boolean;
}

/**
 * Una cuenta o un código desconocidos NUNCA se descartan: entran a la bandeja, con prioridad alta y sonando.
 * Excepción: todo lo que mande una cuenta de baja queda solo registrado.
 */
export function clasificarSenal(
  codigo: string,
  definicion: CodigoMotor | null,
  cuenta: { estado: EstadoCuenta } | null,
): Clasificacion {
  const cuentaEnPrueba = cuenta?.estado === 'PRUEBA';
  const nombre = definicion?.nombre ?? `Código desconocido ${codigo}`;
  if (!cuenta) {
    return {
      requiereAtencion: true,
      prioridad: Math.min(
        definicion?.prioridad ?? PRIORIDAD.ALTA,
        PRIORIDAD.ALTA,
      ),
      suena: true,
      motivo: 'CUENTA_DESCONOCIDA',
      titulo: `Cuenta desconocida · ${nombre}`,
      cuentaEnPrueba: false,
    };
  }
  // Ya no es cliente pero su equipo sigue enviando: solo se registra en «Señales», ni bandeja ni sirena.
  if (cuenta.estado === 'BAJA') {
    return {
      requiereAtencion: false,
      prioridad: definicion?.prioridad ?? PRIORIDAD.BAJA,
      suena: false,
      motivo: definicion ? 'CODIGO' : 'CODIGO_DESCONOCIDO',
      titulo: nombre,
      cuentaEnPrueba: false,
    };
  }
  if (!definicion) {
    return {
      requiereAtencion: true,
      prioridad: PRIORIDAD.ALTA,
      suena: !cuentaEnPrueba,
      motivo: 'CODIGO_DESCONOCIDO',
      titulo: nombre,
      cuentaEnPrueba,
    };
  }
  return {
    requiereAtencion: definicion.requiereAtencion,
    prioridad: definicion.prioridad,
    suena: definicion.suena && !cuentaEnPrueba,
    motivo: 'CODIGO',
    titulo: nombre,
    cuentaEnPrueba,
  };
}

// ───────────── Fechas de Ecuador ─────────────

const DESFASE_EC_MS = 5 * 60 * 60 * 1000;

/** Día (AAAA-MM-DD) en Ecuador de un instante. */
export function diaEcuador(instante: Date): string {
  return new Date(instante.getTime() - DESFASE_EC_MS)
    .toISOString()
    .slice(0, 10);
}

/** Instante de las HH:MM de Ecuador de un día AAAA-MM-DD. */
export function instanteEcuador(dia: string, hora: string): Date {
  return new Date(`${dia}T${hora}:00-05:00`);
}

/** 0 = domingo … 6 = sábado. */
export function diaSemana(dia: string): number {
  return new Date(`${dia}T12:00:00Z`).getUTCDay();
}

export function sumarDias(dia: string, n: number): string {
  return new Date(Date.parse(`${dia}T12:00:00Z`) + n * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

export const esHora = (t: string | null | undefined): t is string =>
  !!t && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

// ───────────── Horario de apertura y cierre ─────────────

export type TipoAutomatico = 'AUN_NO_ABRIO' | 'AUN_NO_CERRO' | 'FALLO_PRUEBA';

export const AUTOMATICOS: Record<
  TipoAutomatico,
  { titulo: string; prioridad: number }
> = {
  AUN_NO_ABRIO: { titulo: 'Aún no abrió', prioridad: PRIORIDAD.MEDIA },
  AUN_NO_CERRO: { titulo: 'Aún no cerró', prioridad: PRIORIDAD.ALTA },
  FALLO_PRUEBA: { titulo: 'Fallo de prueba', prioridad: PRIORIDAD.MEDIA },
};

export interface EventoAutomatico {
  tipo: TipoAutomatico;
  /** Identifica el hecho: con la clave única en la base no se crea dos veces. */
  clave: string;
  /** Desde cuándo corresponde (la «hora» del evento). */
  vence: Date;
}

export interface HorarioCuenta {
  id: number;
  estado: EstadoCuenta;
  horaApertura: string | null;
  horaCierre: string | null;
  dias: number[];
  toleranciaMin: number;
  creadoEn: Date;
}

export interface MarcaHorario {
  funcion: 'APERTURA' | 'CIERRE';
  ocurridaEn: Date;
}

/** Cuánto antes de la hora de apertura ya cuenta una señal de apertura. */
const MARGEN_APERTURA_MS = 2 * 60 * 60 * 1000;
/** Un vencimiento más viejo que esto ya no genera evento (la central estuvo sin consultarse). */
const VIGENCIA_MS = 12 * 60 * 60 * 1000;

/**
 * «Aún no abrió»: pasó la apertura (más la tolerancia) de un día laborable y no llegó ninguna señal de apertura ni de
 * cierre. «Aún no cerró»: pasó el cierre (más la tolerancia) y la última señal de horario es una apertura.
 * Si el cierre es menor que la apertura, el turno termina al día siguiente.
 */
export function evaluarHorario(
  cuenta: HorarioCuenta,
  marcas: MarcaHorario[],
  ahora: Date,
): EventoAutomatico[] {
  const salida: EventoAutomatico[] = [];
  if (cuenta.estado === 'BAJA') return salida;
  const tol = cuenta.toleranciaMin * 60_000;
  const hoy = diaEcuador(ahora);
  const vigente = (vence: Date) =>
    ahora.getTime() >= vence.getTime() &&
    ahora.getTime() - vence.getTime() <= VIGENCIA_MS &&
    vence.getTime() >= cuenta.creadoEn.getTime();

  for (const dia of [sumarDias(hoy, -1), hoy]) {
    if (!cuenta.dias.includes(diaSemana(dia))) continue;
    const apertura = esHora(cuenta.horaApertura)
      ? instanteEcuador(dia, cuenta.horaApertura)
      : null;
    let cierre = esHora(cuenta.horaCierre)
      ? instanteEcuador(dia, cuenta.horaCierre)
      : null;
    if (apertura && cierre && cierre <= apertura)
      cierre = instanteEcuador(sumarDias(dia, 1), cuenta.horaCierre!);
    const desde = apertura ? apertura.getTime() - MARGEN_APERTURA_MS : null;

    if (apertura && desde !== null) {
      const vence = new Date(apertura.getTime() + tol);
      // Si ya pasó también la hora de cierre, «aún no abrió» ya no se levanta.
      const todaviaEnTurno = !cierre || ahora < cierre;
      const hayMarca = marcas.some(
        (m) => m.ocurridaEn.getTime() >= desde && m.ocurridaEn <= ahora,
      );
      if (vigente(vence) && todaviaEnTurno && !hayMarca) {
        salida.push({
          tipo: 'AUN_NO_ABRIO',
          clave: `NO_ABRIO:${cuenta.id}:${dia}`,
          vence,
        });
      }
    }
    if (cierre) {
      const vence = new Date(cierre.getTime() + tol);
      if (!vigente(vence)) continue;
      const inicio = desde ?? cierre.getTime() - 24 * 60 * 60 * 1000;
      const ultima = marcas
        .filter(
          (m) => m.ocurridaEn.getTime() >= inicio && m.ocurridaEn <= ahora,
        )
        .sort((a, b) => b.ocurridaEn.getTime() - a.ocurridaEn.getTime())[0];
      if (ultima?.funcion === 'APERTURA') {
        salida.push({
          tipo: 'AUN_NO_CERRO',
          clave: `NO_CERRO:${cuenta.id}:${dia}`,
          vence,
        });
      }
    }
  }
  return salida;
}

// ───────────── Señal de prueba ─────────────

export interface PruebaCuenta {
  id: number;
  estado: EstadoCuenta;
  pruebaCadaHoras: number | null;
  creadoEn: Date;
}

/** ¿La cuenta lleva más de lo esperado sin mandar su señal de prueba? (cuentas de baja: nunca). */
export function sinSenalDePrueba(
  cuenta: PruebaCuenta,
  ultimaPrueba: Date | null,
  ahora: Date,
): boolean {
  if (cuenta.estado === 'BAJA' || !cuenta.pruebaCadaHoras) return false;
  const desde = ultimaPrueba ?? cuenta.creadoEn;
  return ahora.getTime() - desde.getTime() > cuenta.pruebaCadaHoras * 3_600_000;
}

/** Un evento por cada periodo completo sin señal; la clave incluye desde cuándo calla y qué periodo es. */
export function evaluarPrueba(
  cuenta: PruebaCuenta,
  ultimaPrueba: Date | null,
  ahora: Date,
): EventoAutomatico | null {
  if (!sinSenalDePrueba(cuenta, ultimaPrueba, ahora)) return null;
  const desde = ultimaPrueba ?? cuenta.creadoEn;
  const periodo = cuenta.pruebaCadaHoras! * 3_600_000;
  const n = Math.floor((ahora.getTime() - desde.getTime() - 1) / periodo);
  return {
    tipo: 'FALLO_PRUEBA',
    clave: `PRUEBA:${cuenta.id}:${desde.getTime()}:${n}`,
    vence: new Date(desde.getTime() + n * periodo),
  };
}

// ───────────── Prueba con vencimiento ─────────────

export interface PruebaVigente {
  estado: EstadoCuenta;
  pruebaHasta: Date | null;
}

/** El estado que vale AHORA: una prueba vencida es una cuenta activa, aunque la base todavía no se haya actualizado. */
export function estadoEfectivo(
  cuenta: PruebaVigente,
  ahora: Date,
): EstadoCuenta {
  return cuenta.estado === 'PRUEBA' &&
    cuenta.pruebaHasta &&
    cuenta.pruebaHasta.getTime() <= ahora.getTime()
    ? 'ACTIVA'
    : cuenta.estado;
}

/**
 * Qué fecha de fin queda al guardar. Una puesta en prueba nueva la exige; la que ya estaba en prueba conserva la suya
 * (o sigue sin fecha) si no se pide otra. Con otro estado queda en null.
 */
export function finDePrueba(
  antes: PruebaVigente | null,
  estado: EstadoCuenta,
  pedido: Date | null,
  ahora: Date,
): { hasta: Date | null; error?: string } {
  if (estado !== 'PRUEBA') return { hasta: null };
  const seguia = !!antes && estadoEfectivo(antes, ahora) === 'PRUEBA';
  if (seguia && (!pedido || pedido.getTime() === antes?.pruebaHasta?.getTime()))
    return { hasta: antes?.pruebaHasta ?? null };
  if (!pedido)
    return { hasta: null, error: 'Elige hasta cuándo queda en prueba.' };
  if (pedido.getTime() <= ahora.getTime())
    return {
      hasta: null,
      error: 'El fin de la prueba debe ser posterior a este momento.',
    };
  return { hasta: pedido };
}

// ───────────── Bitácora de la cuenta ─────────────

export interface CuentaComparable {
  numero: string;
  nombre: string;
  direccion: string | null;
  lat: number | null;
  lng: number | null;
  palabraClave: string | null;
  notas: string | null;
  estado: EstadoCuenta;
  pruebaHasta: Date | null;
  horaApertura: string | null;
  horaCierre: string | null;
  dias: number[];
  toleranciaMin: number;
  pruebaCadaHoras: number | null;
  zonas: { numero: string; nombre: string }[];
  contactos: { nombre: string; telefono: string; relacion?: string }[];
  usuariosPanel: { numero: string; nombre: string }[];
  equipos: {
    tipo: string;
    marca?: string;
    ubicacion?: string;
    zona?: string;
    enlace?: string;
    estado: string;
  }[];
  cliente: { id: number; nombre: string } | null;
}

const NOMBRE_ESTADO: Record<EstadoCuenta, string> = {
  ACTIVA: 'Activa',
  PRUEBA: 'En prueba',
  BAJA: 'De baja',
};
const NOMBRE_EQUIPO: Record<string, string> = {
  PANEL: 'Panel',
  CAMARA: 'Cámara',
  SENSOR: 'Sensor',
  GPS: 'GPS',
  BOTON: 'Botón de pánico',
  OTRO: 'Otro',
};
const NOMBRE_DIA = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

const limpio = (t: string | null | undefined) => (t ?? '').trim();

/** «23/12/2026 14:00» en hora de Ecuador. */
export function fechaHoraTexto(instante: Date): string {
  const iso = new Date(instante.getTime() - DESFASE_EC_MS).toISOString();
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 16)}`;
}

/** Une cada elemento de antes con su par de después, probando las claves de la más exacta a la más suelta. */
function emparejar<T>(antes: T[], despues: T[], claves: ((x: T) => string)[]) {
  const pares: [T, T][] = [];
  const quitados = [...antes];
  const nuevos = [...despues];
  for (const clave of claves) {
    for (let i = 0; i < nuevos.length;) {
      const j = quitados.findIndex((q) => clave(q) === clave(nuevos[i]));
      if (j < 0) {
        i += 1;
        continue;
      }
      pares.push([quitados[j], nuevos[i]]);
      quitados.splice(j, 1);
      nuevos.splice(i, 1);
    }
  }
  return { pares, quitados, nuevos };
}

function cambiosDeContactos(
  antes: CuentaComparable['contactos'],
  despues: CuentaComparable['contactos'],
): string[] {
  const nombre = (c: CuentaComparable['contactos'][number]) =>
    limpio(c.nombre).toLowerCase();
  const { pares, quitados, nuevos } = emparejar(antes, despues, [
    (c) => JSON.stringify([nombre(c), limpio(c.telefono), limpio(c.relacion)]),
    nombre,
    (c) => limpio(c.telefono),
  ]);
  const salida = [
    ...nuevos.map((c) => `Contactos: agregó a ${limpio(c.nombre)}`),
    ...quitados.map((c) => `Contactos: quitó a ${limpio(c.nombre)}`),
  ];
  for (const [a, d] of pares) {
    if (limpio(a.nombre) !== limpio(d.nombre))
      salida.push(
        `Contactos: cambió el nombre de ${limpio(a.nombre)} a ${limpio(d.nombre)}`,
      );
    if (limpio(a.telefono) !== limpio(d.telefono)) {
      salida.push(
        `Contactos: cambió el teléfono de ${limpio(d.nombre)} (${limpio(a.telefono)} → ${limpio(d.telefono)})`,
      );
    }
    if (limpio(a.relacion) !== limpio(d.relacion))
      salida.push(`Contactos: cambió la relación de ${limpio(d.nombre)}`);
  }
  // El orden es el de llamada: se compara solo entre los que estaban antes y siguen.
  const posiciones = [...pares]
    .sort((x, y) => despues.indexOf(x[1]) - despues.indexOf(y[1]))
    .map(([a]) => antes.indexOf(a));
  if (posiciones.some((p, i) => i > 0 && p < posiciones[i - 1]))
    salida.push('Contactos: cambió el orden de llamada');
  return salida;
}

function cambiosDeFilas(
  titulo: string,
  antes: CuentaComparable['zonas'],
  despues: CuentaComparable['zonas'],
): string[] {
  const texto = (f: CuentaComparable['zonas'][number]) =>
    `${limpio(f.numero)} ${limpio(f.nombre)}`;
  const { pares, quitados, nuevos } = emparejar(antes, despues, [
    texto,
    (f) => limpio(f.numero),
  ]);
  return [
    ...nuevos.map((f) => `${titulo}: agregó ${texto(f)}`),
    ...quitados.map((f) => `${titulo}: quitó ${texto(f)}`),
    ...pares
      .filter(([a, d]) => texto(a) !== texto(d))
      .map(([a, d]) => `${titulo}: cambió ${texto(a)} → ${texto(d)}`),
  ];
}

function cambiosDeEquipos(
  antes: CuentaComparable['equipos'],
  despues: CuentaComparable['equipos'],
): string[] {
  type Equipo = CuentaComparable['equipos'][number];
  const datos = (e: Equipo) =>
    JSON.stringify([
      e.tipo,
      limpio(e.marca),
      limpio(e.ubicacion),
      limpio(e.zona),
      limpio(e.enlace),
    ]);
  const etiqueta = (e: Equipo) => {
    const donde = limpio(e.ubicacion) || limpio(e.marca);
    return `${NOMBRE_EQUIPO[e.tipo] ?? e.tipo}${donde ? ` · ${donde}` : ''}`;
  };
  const { pares, quitados, nuevos } = emparejar(antes, despues, [
    (e) => `${datos(e)}${e.estado}`,
    datos,
    (e) => JSON.stringify([e.tipo, limpio(e.ubicacion), limpio(e.marca)]),
    (e) => JSON.stringify([e.tipo, limpio(e.ubicacion)]),
  ]);
  const salida = [
    ...nuevos.map((e) => `Equipos: agregó ${etiqueta(e)}`),
    ...quitados.map((e) => `Equipos: quitó ${etiqueta(e)}`),
  ];
  for (const [a, d] of pares) {
    if (a.estado !== d.estado)
      salida.push(
        `Equipos: ${d.estado === 'RETIRADO' ? 'retiró' : 'volvió a instalar'} ${etiqueta(d)}`,
      );
    // El enlace de la cámara no se copia a la bitácora.
    if (datos(a) !== datos(d))
      salida.push(`Equipos: cambió los datos de ${etiqueta(d)}`);
  }
  return salida;
}

const textoEstado = (c: CuentaComparable) =>
  c.estado !== 'PRUEBA'
    ? NOMBRE_ESTADO[c.estado]
    : `${NOMBRE_ESTADO.PRUEBA} ${c.pruebaHasta ? `hasta ${fechaHoraTexto(c.pruebaHasta)}` : 'sin fecha de fin'}`;

/**
 * Lo que cambió, en lenguaje normal, una línea por cambio. `antes` null = cuenta nueva. La palabra clave NUNCA se
 * escribe: solo que cambió.
 */
export function cambiosDeCuenta(
  antes: CuentaComparable | null,
  despues: CuentaComparable,
): string[] {
  const listas = (a: CuentaComparable | null) => [
    ...cambiosDeContactos(a?.contactos ?? [], despues.contactos),
    ...cambiosDeFilas('Zonas', a?.zonas ?? [], despues.zonas),
    ...cambiosDeFilas(
      'Usuarios del panel',
      a?.usuariosPanel ?? [],
      despues.usuariosPanel,
    ),
    ...cambiosDeEquipos(a?.equipos ?? [], despues.equipos),
  ];
  if (!antes)
    return [
      'Creó la cuenta',
      `Estado: ${textoEstado(despues)}`,
      ...listas(null),
    ];

  const salida: string[] = [];
  const campo = (etiqueta: string, a: string, d: string) => {
    if (a !== d)
      salida.push(`${etiqueta}: ${a || 'sin dato'} → ${d || 'sin dato'}`);
  };
  campo('Número de cuenta', limpio(antes.numero), limpio(despues.numero));
  campo('Nombre', limpio(antes.nombre), limpio(despues.nombre));
  campo('Estado', textoEstado(antes), textoEstado(despues));
  campo(
    'Cliente del Directorio',
    antes.cliente?.nombre ?? 'Sin enlazar',
    despues.cliente?.nombre ?? 'Sin enlazar',
  );
  campo('Dirección', limpio(antes.direccion), limpio(despues.direccion));
  if (antes.lat !== despues.lat || antes.lng !== despues.lng)
    salida.push('Cambió la ubicación en el mapa');
  if (limpio(antes.palabraClave) !== limpio(despues.palabraClave))
    salida.push('Cambió la palabra clave');
  if (limpio(antes.notas) !== limpio(despues.notas))
    salida.push('Cambió las notas para el operador');
  campo(
    'Hora de apertura',
    limpio(antes.horaApertura),
    limpio(despues.horaApertura),
  );
  campo('Hora de cierre', limpio(antes.horaCierre), limpio(despues.horaCierre));
  const dias = (l: number[]) =>
    [...new Set(l)]
      .sort()
      .map((d) => NOMBRE_DIA[d])
      .join(', ');
  campo('Días con horario', dias(antes.dias), dias(despues.dias));
  campo(
    'Tolerancia (min)',
    String(antes.toleranciaMin),
    String(despues.toleranciaMin),
  );
  campo(
    'Señal de prueba cada (horas)',
    String(antes.pruebaCadaHoras ?? ''),
    String(despues.pruebaCadaHoras ?? ''),
  );
  return [...salida, ...listas(antes)];
}

// ───────────── Demorados y tiempos ─────────────

/** Demorado = sigue sin cerrar y entró hace más de los minutos configurados. */
export function esDemorado(
  evento: { estado: string; creadoEn: Date },
  minutos: number,
  ahora: Date,
): boolean {
  return (
    evento.estado !== 'CERRADO' &&
    ahora.getTime() - evento.creadoEn.getTime() > minutos * 60_000
  );
}

/** Promedio en segundos, o null si no hay datos. */
export function promedioSegundos(
  tramos: { desde: Date; hasta: Date | null }[],
): number | null {
  const validos = tramos.filter(
    (t): t is { desde: Date; hasta: Date } => !!t.hasta,
  );
  if (validos.length === 0) return null;
  const total = validos.reduce(
    (s, t) => s + (t.hasta.getTime() - t.desde.getTime()),
    0,
  );
  return Math.round(total / validos.length / 1000);
}
