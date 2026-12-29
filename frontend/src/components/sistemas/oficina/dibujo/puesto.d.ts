export type EstadoPuesto = 'trabajando' | 'espera' | 'fallo' | 'libre';
export type PisoSala = 'madera' | 'baldosa' | 'alfombra';
export type FormaSala = 'recta' | 'ovalada' | 'ele' | 'chaflan' | 'curva' | 'mirador' | 'redondeada';
export type EstiloSala = { color: string; piso: PisoSala; forma: FormaSala; detalle: string };

export const ESTILO_AREA: Record<string, EstiloSala>;
export function estiloArea(area: string): EstiloSala;
export function semillaDe(texto: string): number;
export function puestoSvg(opciones?: { estado?: EstadoPuesto; semilla?: number; color?: string; ancho?: number }): string;
export function plantaSalaSvg(): string;
export function decoradoSala(area: string): string;
