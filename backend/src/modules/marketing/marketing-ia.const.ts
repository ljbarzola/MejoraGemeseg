/** Modelos de generación de archivos de Marketing: los usan MarketingService y el control de gasto. */
export const MODELO_IMAGEN = 'gemini-3.1-flash-image';
export const MODELO_VIDEO = process.env.MARKETING_MODELO_VIDEO || 'veo-3.1-fast-generate-001';
export const TOPE_IMAGENES_DIA = Number(process.env.MARKETING_TOPE_IMAGENES_DIA) || 40;
export const TOPE_VIDEOS_DIA = Number(process.env.MARKETING_TOPE_VIDEOS_DIA) || 5;
/** Máximo de piezas por tanda de «Generar piezas» (misma cifra que usaba la generación al aprobar). */
export const MAX_PIEZAS_POR_TANDA = 6;
/** A partir de este porcentaje del límite se avisa; al 100 % se bloquea. */
export const PORCENTAJE_AVISO = 80;
