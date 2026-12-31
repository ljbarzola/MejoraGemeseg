import { describe, expect, it } from 'vitest';
import { medirMovimiento } from './movimiento';

/** Miniatura de 1000 puntos de un gris parejo, con `cambiados` puntos en otro gris. */
const cuadro = (fondo: number, cambiados = 0, otro = fondo) => {
  const c = new Uint8ClampedArray(1000).fill(fondo);
  c.fill(otro, 0, cambiados);
  return c;
};

describe('medirMovimiento', () => {
  it('de día ignora cambios leves y cuenta los fuertes', () => {
    expect(medirMovimiento(cuadro(150), cuadro(150, 300, 165), 'alta').hay).toBe(false);
    expect(medirMovimiento(cuadro(150), cuadro(150, 30, 200), 'media').hay).toBe(true);
  });

  it('de noche cuenta cambios más chicos', () => {
    expect(medirMovimiento(cuadro(40), cuadro(40, 20, 60), 'media').hay).toBe(true);
  });

  it('el ruido leve de una cámara a oscuras no dispara', () => {
    expect(medirMovimiento(cuadro(40), cuadro(40, 1000, 50), 'alta').hay).toBe(false);
  });

  it('la sensibilidad cambia cuánto se exige', () => {
    const antes = cuadro(150);
    const ahora = cuadro(150, 30, 200);
    expect(medirMovimiento(antes, ahora, 'baja').hay).toBe(false);
    expect(medirMovimiento(antes, ahora, 'media').hay).toBe(true);
  });
});
