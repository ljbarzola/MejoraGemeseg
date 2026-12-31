import {
  paginaHistorial,
  type FilaHistorial,
} from './central-prueba-historial.util';

const fila = (cambios: Partial<FilaHistorial> = {}): FilaHistorial => ({
  fecha: '2026-12-30T15:00:00.000Z',
  origen: 'a.jpg',
  modo: 'Local rápido',
  version: 'v2',
  fotos: 1,
  nivel: 'alarma',
  accion: 'Alguien trepa una reja',
  ms: 2000,
  costoUsd: 0,
  ...cambios,
});

describe('paginaHistorial', () => {
  it('escapa lo que escribió el modelo y el nombre del archivo', () => {
    const html = paginaHistorial([
      fila({ accion: '<script>x</script>', origen: '<img src=x>.jpg' }),
    ]);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('cuenta aciertos solo con nivel esperado y sin contar los fallos', () => {
    const filas = [
      fila(),
      fila({ nivel: 'normal' }),
      fila({ nivel: 'error' }),
      fila({ origen: 'sin-esperado.jpg' }),
    ];
    const html = paginaHistorial(filas, { 'a.jpg': 'alarma|revisar' });
    expect(html).toContain('<td>1 de 2</td>');
  });
});
