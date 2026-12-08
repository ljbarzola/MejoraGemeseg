// Una sola etiqueta calculada para el estado de un viaje (equivalente en backend de frontend/src/utils/estadoViaje.ts).
// En la base solo hay tres estados (LISTO_PARA_CUSTODIAR, EN_CAMINO, LLEGO). «Programado» y «Listo para salir» son el
// MISMO estado guardado: lo que los separa es la hora de salida (futura = Programado). Horas de Ecuador.

const ZONA = 'America/Guayaquil';

export type ClaveEstadoViaje = 'PROGRAMADO' | 'LISTO' | 'EN_CAMINO' | 'LLEGO';

const CORTO: Record<ClaveEstadoViaje, string> = {
  PROGRAMADO: 'Programado',
  LISTO: 'Listo para salir',
  EN_CAMINO: 'En camino',
  LLEGO: 'Llegó',
};

const diaEC = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(d);
const horaEC = (d: Date) =>
  new Intl.DateTimeFormat('es-EC', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: ZONA }).format(d);
const diaMesEC = (d: Date) =>
  new Intl.DateTimeFormat('es-EC', { day: '2-digit', month: '2-digit', timeZone: ZONA }).format(d);

export function claveEstadoViaje(
  estado: string,
  fechaHoraSalida?: Date | string | null,
  ahora: Date = new Date(),
): ClaveEstadoViaje {
  if (estado === 'EN_CAMINO') return 'EN_CAMINO';
  if (estado === 'LLEGO') return 'LLEGO';
  const salida = fechaHoraSalida ? new Date(fechaHoraSalida).getTime() : NaN;
  return Number.isFinite(salida) && salida > ahora.getTime() ? 'PROGRAMADO' : 'LISTO';
}

/** «Programado · sale 14:30» / «Programado · sale mañana 14:30» / «Programado · sale 09/12 14:30» / «Listo para salir» / «En camino» / «Llegó». */
export function etiquetaEstadoViaje(
  estado: string,
  fechaHoraSalida?: Date | string | null,
  ahora: Date = new Date(),
): { clave: ClaveEstadoViaje; texto: string; corto: string } {
  const clave = claveEstadoViaje(estado, fechaHoraSalida, ahora);
  const corto = CORTO[clave];
  if (clave !== 'PROGRAMADO') return { clave, texto: corto, corto };
  const salida = new Date(fechaHoraSalida as Date | string);
  const dia = diaEC(salida);
  const manana = diaEC(new Date(ahora.getTime() + 24 * 3600 * 1000));
  const cuando =
    dia === diaEC(ahora)
      ? `sale ${horaEC(salida)}`
      : dia === manana
        ? `sale mañana ${horaEC(salida)}`
        : `sale ${diaMesEC(salida)} ${horaEC(salida)}`;
  return { clave, texto: `${corto} · ${cuando}`, corto };
}
