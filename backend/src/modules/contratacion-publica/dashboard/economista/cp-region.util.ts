/**
 * Región natural de Ecuador (Costa, Sierra, Amazonía, Insular) por provincia, y provincia por lugar de servicio.
 * Lo usa el informe mensual de Contratación Pública (2026-12-15) y el script de carga del Excel del área.
 * Sin dependencias: se prueba solo.
 */
export type Region = 'COSTA' | 'SIERRA' | 'AMAZONIA' | 'INSULAR';

export const REGIONES: { clave: Region; etiqueta: string }[] = [
  { clave: 'COSTA', etiqueta: 'Costa' },
  { clave: 'SIERRA', etiqueta: 'Sierra' },
  { clave: 'AMAZONIA', etiqueta: 'Amazonía' },
  { clave: 'INSULAR', etiqueta: 'Insular' },
];

const REGION_DE_PROVINCIA: Record<string, Region> = {
  Esmeraldas: 'COSTA',
  Manabí: 'COSTA',
  Guayas: 'COSTA',
  'Los Ríos': 'COSTA',
  'Santa Elena': 'COSTA',
  'El Oro': 'COSTA',
  Carchi: 'SIERRA',
  Imbabura: 'SIERRA',
  Pichincha: 'SIERRA',
  Cotopaxi: 'SIERRA',
  Tungurahua: 'SIERRA',
  Chimborazo: 'SIERRA',
  Bolívar: 'SIERRA',
  Cañar: 'SIERRA',
  Azuay: 'SIERRA',
  Loja: 'SIERRA',
  'Santo Domingo de los Tsáchilas': 'SIERRA',
  Sucumbíos: 'AMAZONIA',
  Napo: 'AMAZONIA',
  Orellana: 'AMAZONIA',
  Pastaza: 'AMAZONIA',
  'Morona Santiago': 'AMAZONIA',
  'Zamora Chinchipe': 'AMAZONIA',
  Galápagos: 'INSULAR',
};

export const regionDeProvincia = (provincia: string | null | undefined): Region | null =>
  (provincia && REGION_DE_PROVINCIA[provincia]) || null;

/** Texto de la región como lo escribe el Excel del área («AMAZONIA», «Amazonía», «COSTA »). */
export function normalizarRegion(v: unknown): Region | null {
  const t = String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
  if (t.startsWith('COSTA')) return 'COSTA';
  if (t.startsWith('SIERRA')) return 'SIERRA';
  if (t.startsWith('AMAZON') || t === 'ORIENTE') return 'AMAZONIA';
  if (t.startsWith('INSULAR') || t.startsWith('GALAPAGOS')) return 'INSULAR';
  return null;
}

export const etiquetaRegion = (r: string | null | undefined) =>
  REGIONES.find((x) => x.clave === r)?.etiqueta ?? 'Sin región';

const sinTildes = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

/** Lugares de servicio que aparecen en el Excel del área (ciudad, cantón o provincia) → provincia. */
const PROVINCIA_DE_LUGAR: Record<string, string> = {
  QUININDE: 'Esmeraldas',
  RIOVERDE: 'Esmeraldas',
  ESMERALDAS: 'Esmeraldas',
  ESMERLADAS: 'Esmeraldas',
  MUISNE: 'Esmeraldas',
  GUAYAQUIL: 'Guayas',
  DURAN: 'Guayas',
  NARANJITO: 'Guayas',
  MILAGRO: 'Guayas',
  QUITO: 'Pichincha',
  'SANTA ELENA': 'Santa Elena',
  SALINAS: 'Santa Elena',
  JUNIN: 'Manabí',
  MANABI: 'Manabí',
  MANTA: 'Manabí',
  TOSAGUA: 'Manabí',
  JAMA: 'Manabí',
  PORTOVIEJO: 'Manabí',
  PAJAN: 'Manabí',
  PASTAZA: 'Pastaza',
  CUENCA: 'Azuay',
  OTAVALO: 'Imbabura',
  IBARRA: 'Imbabura',
  TUNGURAHUA: 'Tungurahua',
  AMBATO: 'Tungurahua',
  CANAR: 'Cañar',
  TULCAN: 'Carchi',
  CARCHI: 'Carchi',
  'LAGO AGRIO': 'Sucumbíos',
  SUCUMBIOS: 'Sucumbíos',
  GUARANDA: 'Bolívar',
  'EL COCA': 'Orellana',
  ORELLANA: 'Orellana',
  AGUARICO: 'Orellana',
  RIOBAMBA: 'Chimborazo',
  ALAUSI: 'Chimborazo',
  TENA: 'Napo',
  MORONA: 'Morona Santiago',
};

export const provinciaDeLugar = (lugar: string | null | undefined): string | null =>
  (lugar && PROVINCIA_DE_LUGAR[sinTildes(lugar)]) || null;
