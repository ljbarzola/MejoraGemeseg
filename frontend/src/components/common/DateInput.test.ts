import { describe, expect, it } from 'vitest';
import { interpretarFecha } from './DateInput';
import { conFechasInvalidas } from './fechasInvalidas';

describe('fecha escrita a mano', () => {
  it.each(['31/02/2026', '30/02/2026', '29/02/2027', '00/01/2026', '32/01/2026', '01/13/2026', '31/02', '1', '12/0', '29/12/202'])(
    '«%s» queda vacía e inválida, nunca como la anterior',
    (texto) => expect(interpretarFecha(texto)).toEqual({ iso: '', invalida: true }),
  );

  it('acepta días reales y el campo vacío', () => {
    expect(interpretarFecha('29/02/2028')).toEqual({ iso: '2028-02-29', invalida: false });
    expect(interpretarFecha('28/02/2026')).toEqual({ iso: '2026-02-28', invalida: false });
    expect(interpretarFecha('')).toEqual({ iso: '', invalida: false });
  });

  it('la ventana lista la fecha mala como «Revisar» en lugar de «Falta» del mismo campo', () => {
    const faltan = [{ id: 'dia', etiqueta: 'Día' }, { id: 'hora', etiqueta: 'Hora' }];
    expect(conFechasInvalidas(faltan, {})).toBe(faltan);
    expect(conFechasInvalidas(faltan, { a: { id: 'dia', etiqueta: 'Día', tipo: 'revisar' } })).toEqual([
      { id: 'hora', etiqueta: 'Hora' }, { id: 'dia', etiqueta: 'Día', tipo: 'revisar' },
    ]);
  });
});
