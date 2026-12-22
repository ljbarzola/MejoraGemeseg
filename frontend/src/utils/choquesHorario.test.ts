import { describe, expect, it } from 'vitest';
import { choquesDeMatriz, lineaChoque } from './choquesHorario';

const codigos = new Map([
  ['D', { codigo: 'D', horaInicio: '07:00', horaFin: '19:00' }],
  ['N', { codigo: 'N', horaInicio: '19:00', horaFin: '07:00' }],
  ['L', { codigo: 'L', esDescanso: true }],
]);
const puestos = [{ id: 1, nombre: 'Puesto 24h' }, { id: 2, nombre: 'Puesto 12h' }, { id: 3, nombre: 'Otro' }];
const nombres = new Map([['09', 'ACEVEDO']]);

describe('choques dentro del horario visto', () => {
  it('D en dos puestos el mismo día: una línea', () => {
    const r = choquesDeMatriz({ '1|09|2026-12-22': 'D', '2|09|2026-12-22': 'D' }, puestos, codigos, nombres);
    expect(r.map(lineaChoque)).toEqual(['ACEVEDO · 22/12 · Puesto 24h y Puesto 12h']);
  });
  it('día en uno y noche en otro no cuenta; descanso tampoco', () => {
    expect(choquesDeMatriz({ '1|09|2026-12-22': 'D', '2|09|2026-12-22': 'N' }, puestos, codigos, nombres)).toEqual([]);
    expect(choquesDeMatriz({ '1|09|2026-12-22': 'D', '2|09|2026-12-22': 'L' }, puestos, codigos, nombres)).toEqual([]);
  });
  it('al quitar una celda el aviso desaparece', () => {
    const m: Record<string, string> = { '1|09|2026-12-22': 'D', '2|09|2026-12-22': 'D' };
    expect(choquesDeMatriz(m, puestos, codigos, nombres)).toHaveLength(1);
    m['2|09|2026-12-22'] = '';
    expect(choquesDeMatriz(m, puestos, codigos, nombres)).toHaveLength(0);
  });
});
