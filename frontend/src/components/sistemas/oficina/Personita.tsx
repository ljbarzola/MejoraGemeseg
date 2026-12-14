import { memo, useMemo } from 'react';
import type { EstadoAgente } from '../../../types/agent';
import { puestoSvg, semillaDe } from './dibujo/puesto.js';

/** Color y texto de cada estado. Mismos valores que el monitor local (monitor-agentes). */
export const ESTADOS: Record<EstadoAgente, { color: string; texto: string }> = {
  trabajando: { color: '#1D9E75', texto: 'Trabajando' },
  espera: { color: '#BA7517', texto: 'Te espera' },
  fallo: { color: '#E24B4A', texto: 'Falló' },
  libre: { color: '#888780', texto: 'Libre' },
};

/**
 * El puesto de trabajo de un agente: la personita en su escritorio.
 * El dibujo vive en dibujo/puesto.js, compartido con el monitor local de desarrollo.
 * Solo recibe números y estados conocidos, así que insertar el SVG como HTML es seguro.
 */
function Personita({ estado, clave, color, ancho }: { estado: EstadoAgente; clave: string; color: string; ancho?: number }) {
  const html = useMemo(() => puestoSvg({ estado, semilla: semillaDe(clave), color, ancho }), [estado, clave, color, ancho]);
  return <span className="pz-dibujo" dangerouslySetInnerHTML={{ __html: html }} />;
}

export default memo(Personita);
