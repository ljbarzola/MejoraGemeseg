import type { MarketingGastoCampania } from '../../types/marketing';

export const dinero = (n: number) => `$${n.toFixed(2)}`;

export interface EstimacionTanda {
  imagenes: number;
  videos: number;
  /** null = no hay precio conocido para algo de lo que se pide. */
  costo: number | null;
  /** Gasto de la campaña si se genera esto (solo con precio conocido). */
  proyectado: number | null;
  /** Mensaje que impide generar (límite, tope diario, falta de precio con límite); vacío si se puede. */
  bloqueo: string;
  /** Aviso sin bloqueo (se acerca al límite). */
  aviso: string;
}

/** Calcula el costo estimado de una tanda y si los límites la dejan pasar (mismas reglas que el servidor). */
export function estimarTanda(g: MarketingGastoCampania, imagenes: number, videos: number): EstimacionTanda {
  const { imagen, video } = g.costos;
  const sinPrecio = (imagenes > 0 && imagen.costo === null) || (videos > 0 && video.costo === null);
  const costo = sinPrecio ? null : imagenes * (imagen.costo ?? 0) + videos * (video.costo ?? 0);
  const limiteC = g.campania.limite;
  const limiteM = g.mes.limite;
  const proyectado = costo === null ? null : g.campania.gastado + costo;
  let bloqueo = '';
  let aviso = '';
  if (imagenes > g.restantesHoy.imagenes) {
    bloqueo = `Hoy solo quedan ${g.restantesHoy.imagenes} imágenes del tope diario.`;
  } else if (videos > g.restantesHoy.videos) {
    bloqueo = `Hoy solo quedan ${g.restantesHoy.videos} videos del tope diario.`;
  } else if ((limiteC !== null || limiteM !== null) && costo === null && imagenes + videos > 0) {
    bloqueo = 'Hay un límite de gasto activo y falta el costo por imagen o video: escríbelo en Configuración → Límites de gasto.';
  } else if (costo !== null && limiteC !== null && g.campania.gastado + costo > limiteC + 1e-9) {
    bloqueo = `Pasaría el límite de la campaña (${dinero(limiteC)}): llevas ${dinero(g.campania.gastado)}.`;
  } else if (costo !== null && limiteM !== null && g.mes.gastado + costo > limiteM + 1e-9) {
    bloqueo = `Pasaría el límite del mes (${dinero(limiteM)}): llevan ${dinero(g.mes.gastado)}.`;
  } else if (costo !== null && limiteC !== null && ((g.campania.gastado + costo) / limiteC) * 100 >= 80) {
    aviso = `Con esto la campaña llegaría al ${Math.round(((g.campania.gastado + costo) / limiteC) * 100)} % de su límite.`;
  } else if (costo !== null && limiteM !== null && ((g.mes.gastado + costo) / limiteM) * 100 >= 80) {
    aviso = `Con esto el mes llegaría al ${Math.round(((g.mes.gastado + costo) / limiteM) * 100)} % del límite.`;
  }
  return { imagenes, videos, costo, proyectado, bloqueo, aviso };
}

export const textoUnidades = (imagenes: number, videos: number) => {
  const partes: string[] = [];
  if (imagenes) partes.push(`${imagenes} ${imagenes === 1 ? 'imagen' : 'imágenes'}`);
  if (videos) partes.push(`${videos} ${videos === 1 ? 'video' : 'videos'}`);
  return partes.join(' y ') || 'ninguna pieza';
};
