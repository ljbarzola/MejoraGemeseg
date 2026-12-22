import { useEffect, useState } from 'react';

// Una sola etiqueta calculada para el estado de un viaje de custodia.
//
// En la base de datos hay tres estados (LISTO_PARA_CUSTODIAR, EN_CAMINO, LLEGO). «Programado» y «Listo para salir» son el
// MISMO estado guardado (LISTO_PARA_CUSTODIAR): lo que los separa es la hora de salida.
//  - Programado: la salida todavía no llegó (se muestra «sale HH:MM»).
//  - Listo para salir: ya llegó la hora de salida, o el viaje no tiene hora de salida.
// Las horas son de Ecuador, sin importar la zona del equipo.

const ZONA = 'America/Guayaquil';

export type ClaveEstadoViaje = 'PROGRAMADO' | 'LISTO' | 'EN_CAMINO' | 'LLEGO' | 'ANULADO';

export interface EtiquetaEstadoViaje {
  clave: ClaveEstadoViaje;
  /** El texto completo, p. ej. «Programado · sale 14:30». */
  texto: string;
  /** Solo el detalle de la salida («sale 14:30»), para mostrarlo aparte debajo del estado; vacío si no es «Programado». */
  detalle: string;
  /** Texto fijo de la clave (para filtros y listas): «Programado», «Listo para salir», «En camino», «Llegó». */
  corto: string;
  color: string;
  fondo: string;
}

/** Orden en que se ofrecen las opciones del filtro de la columna Estado. */
export const ORDEN_ESTADO_VIAJE: ClaveEstadoViaje[] = ['PROGRAMADO', 'LISTO', 'EN_CAMINO', 'LLEGO', 'ANULADO'];

export const ETIQUETA_CLAVE_ESTADO_VIAJE: Record<ClaveEstadoViaje, string> = {
  PROGRAMADO: 'Programado',
  LISTO: 'Listo para salir',
  EN_CAMINO: 'En camino',
  LLEGO: 'Llegó',
  ANULADO: 'Anulado',
};

const COLORES: Record<ClaveEstadoViaje, { color: string; fondo: string }> = {
  PROGRAMADO: { color: '#12375f', fondo: '#eef1f8' },
  LISTO: { color: '#b45309', fondo: '#fef3c7' },
  EN_CAMINO: { color: '#2b6cb0', fondo: '#2b6cb01f' },
  LLEGO: { color: '#2f855a', fondo: '#2f855a1f' },
  ANULADO: { color: '#9b2c2c', fondo: '#fed7d7' },
};

const diaEC = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: ZONA }).format(d); // aaaa-mm-dd
const horaEC = (d: Date) => new Intl.DateTimeFormat('es-EC', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: ZONA }).format(d);
const diaMesEC = (d: Date) => new Intl.DateTimeFormat('es-EC', { day: '2-digit', month: '2-digit', timeZone: ZONA }).format(d);

/** «sale 14:30» si es hoy en Ecuador, «sale mañana 14:30» si es mañana, «sale 09/12 14:30» si es otro día. */
function cuandoSale(salida: Date, ahora: Date): string {
  const hora = horaEC(salida);
  const dia = diaEC(salida);
  if (dia === diaEC(ahora)) return `sale ${hora}`;
  const manana = diaEC(new Date(ahora.getTime() + 24 * 3600 * 1000));
  if (dia === manana) return `sale mañana ${hora}`;
  return `sale ${diaMesEC(salida)} ${hora}`;
}

/** La clave calculada (sin el texto): sirve para filtrar y ordenar. */
export function claveEstadoViaje(estado: string, fechaHoraSalida?: string | Date | null, ahora: number | Date = Date.now()): ClaveEstadoViaje {
  if (estado === 'EN_CAMINO') return 'EN_CAMINO';
  if (estado === 'LLEGO') return 'LLEGO';
  if (estado === 'ANULADO') return 'ANULADO';
  const salida = fechaHoraSalida ? new Date(fechaHoraSalida).getTime() : NaN;
  return Number.isFinite(salida) && salida > new Date(ahora).getTime() ? 'PROGRAMADO' : 'LISTO';
}

export function etiquetaEstadoViaje(estado: string, fechaHoraSalida?: string | Date | null, ahora: number | Date = Date.now()): EtiquetaEstadoViaje {
  const clave = claveEstadoViaje(estado, fechaHoraSalida, ahora);
  const corto = ETIQUETA_CLAVE_ESTADO_VIAJE[clave];
  const detalle = clave === 'PROGRAMADO' ? cuandoSale(new Date(fechaHoraSalida as string | Date), new Date(ahora)) : '';
  const texto = detalle ? `${corto} · ${detalle}` : corto;
  return { clave, texto, detalle, corto, ...COLORES[clave] };
}

/** La hora actual en milisegundos, renovada cada minuto: la etiqueta pasa sola de «Programado» a «Listo para salir». */
export function useAhoraMinuto(): number {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setAhora(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  return ahora;
}
