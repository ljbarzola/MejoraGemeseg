export type EstadoPuesto = 'trabajando' | 'espera' | 'fallo' | 'libre';
export type PisoSala = 'madera' | 'baldosa' | 'alfombra';

export const ESTILO_AREA: Record<string, { color: string; piso: PisoSala }>;
export function estiloArea(area: string): { color: string; piso: PisoSala };
export function semillaDe(texto: string): number;
export function puestoSvg(opciones?: { estado?: EstadoPuesto; semilla?: number; color?: string; ancho?: number }): string;
export function plantaSalaSvg(): string;
