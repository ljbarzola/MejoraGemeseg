import {
  estadoDelMes, diasEnPaso, estaDetenido, mesesDeCurAntiguo, periodosDeOrden, valorMensualOrden, mensajeAviso, PLAZOS_POR_DEFECTO,
  type FacturaMes,
} from './cp-cobros.util';

const fac = (o: Partial<FacturaMes> = {}): FacturaMes => ({ emitidas: 1, borradores: 0, total: 1000, cobrado: 0, acreditado: 0, saldo: 1000, primeraEmision: '2026-11-05', ultimoCobro: null, numeros: ['001-900-000000001'], ids: [1], ...o });

describe('periodosDeOrden', () => {
  it('mes calendario: desde el mes de inicio hasta el mes actual', () => {
    const p = periodosDeOrden({ inicio: '2026-10-01', fin: '2027-09-30', diaCorte: null }, '2026-12-17');
    expect(p.map((x) => x.mes)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(p.map((x) => x.cerrado)).toEqual([true, true, false]);
    expect(p[2].enCurso).toBe(true);
  });
  it('el primer mes a mitad de mes cuenta solo la parte con servicio', () => {
    const p = periodosDeOrden({ inicio: '2026-11-16', fin: '2027-10-15', diaCorte: null }, '2026-12-17');
    expect(p[0].mes).toBe('2026-11');
    expect(p[0].fraccion).toBeCloseTo(15 / 30, 5);
  });
  it('con día de corte 24, el ciclo se nombra por el mes en que termina', () => {
    const p = periodosDeOrden({ inicio: '2026-09-24', fin: '2027-09-23', diaCorte: 24 }, '2026-12-17');
    expect(p.map((x) => x.mes)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(p[0].desde).toBe('2026-09-24');
    expect(p[0].hasta).toBe('2026-10-23');
    expect(p[2].cerrado).toBe(false);
  });
  it('una orden terminada no pasa de su fin; hastaElFin llega al último mes', () => {
    expect(periodosDeOrden({ inicio: '2026-01-01', fin: '2026-03-31', diaCorte: null }, '2026-12-17').map((x) => x.mes)).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(periodosDeOrden({ inicio: '2026-11-01', fin: '2027-02-28', diaCorte: null }, '2026-12-17', true)).toHaveLength(4);
  });
  it('sin fechas no hay meses', () => {
    expect(periodosDeOrden({ inicio: null, fin: null, diaCorte: null }, '2026-12-17')).toEqual([]);
  });
});

describe('estadoDelMes', () => {
  const cerrado = { cerrado: true };
  it('mes cerrado sin factura: Sin factura; mes en curso: En curso', () => {
    expect(estadoDelMes(cerrado, null, null)).toBe('SIN_FACTURA');
    expect(estadoDelMes({ cerrado: false }, null, null)).toBe('EN_CURSO');
  });
  it('un borrador no cuenta como factura', () => {
    expect(estadoDelMes(cerrado, fac({ emitidas: 0, borradores: 1, ids: [2], numeros: [] }), null)).toBe('SIN_FACTURA');
  });
  it('factura emitida sin CUR: Sin CUR; con CUR y saldo: Sin pago; saldada: Pagado', () => {
    expect(estadoDelMes(cerrado, fac(), null)).toBe('SIN_CUR');
    expect(estadoDelMes(cerrado, fac(), { numero: 'C1', fecha: '2026-11-20', porConfirmar: false })).toBe('SIN_PAGO');
    expect(estadoDelMes(cerrado, fac({ cobrado: 1000, saldo: 0 }), { numero: 'C1', fecha: '2026-11-20', porConfirmar: false })).toBe('PAGADO');
  });
  it('CUR sin factura ligada (dato anterior): no se cobra como sin factura', () => {
    expect(estadoDelMes(cerrado, null, { numero: null, fecha: null, porConfirmar: true })).toBe('FACTURA_SIN_LIGAR');
  });
  it('un pago parcial deja el mes en Sin pago', () => {
    expect(estadoDelMes(cerrado, fac({ cobrado: 400, saldo: 600 }), { numero: 'C1', fecha: '2026-11-20', porConfirmar: false })).toBe('SIN_PAGO');
  });
});

describe('días y plazos', () => {
  const hoy = '2026-12-17';
  it('Sin factura cuenta desde que terminó el mes; Sin CUR desde la factura; Sin pago desde el CUR', () => {
    expect(diasEnPaso('SIN_FACTURA', { hasta: '2026-11-30' }, null, null, hoy)).toBe(17);
    expect(diasEnPaso('SIN_CUR', { hasta: '2026-11-30' }, fac({ primeraEmision: '2026-12-01' }), null, hoy)).toBe(16);
    expect(diasEnPaso('SIN_PAGO', { hasta: '2026-11-30' }, fac(), { numero: 'C', fecha: '2026-11-17', porConfirmar: false }, hoy)).toBe(30);
  });
  it('un CUR sin fecha no se puede medir: nunca queda detenido', () => {
    const d = diasEnPaso('SIN_PAGO', { hasta: '2026-11-30' }, fac(), { numero: null, fecha: null, porConfirmar: true }, hoy);
    expect(d).toBeNull();
    expect(estaDetenido('SIN_PAGO', d, PLAZOS_POR_DEFECTO)).toBe(false);
  });
  it('detenido solo cuando pasa el plazo (10 / 15 / 30 por defecto)', () => {
    expect(estaDetenido('SIN_FACTURA', 10, PLAZOS_POR_DEFECTO)).toBe(false);
    expect(estaDetenido('SIN_FACTURA', 11, PLAZOS_POR_DEFECTO)).toBe(true);
    expect(estaDetenido('SIN_CUR', 16, PLAZOS_POR_DEFECTO)).toBe(true);
    expect(estaDetenido('SIN_PAGO', 30, PLAZOS_POR_DEFECTO)).toBe(false);
    expect(estaDetenido('PAGADO', 99, PLAZOS_POR_DEFECTO)).toBe(false);
  });
});

describe('conversión del antiguo «CUR registrados»', () => {
  const periodos = periodosDeOrden({ inicio: '2026-01-01', fin: '2026-12-31', diaCorte: null }, '2026-12-17', true);
  it('los primeros N meses de la orden', () => {
    expect(mesesDeCurAntiguo(periodos, 3)).toEqual(['2026-01', '2026-02', '2026-03']);
  });
  it('0, vacío o más que la duración: sin error', () => {
    expect(mesesDeCurAntiguo(periodos, 0)).toEqual([]);
    expect(mesesDeCurAntiguo(periodos, 40)).toHaveLength(12);
  });
});

describe('valor mensual y avisos', () => {
  it('monto total ÷ duración', () => {
    expect(valorMensualOrden({ inicio: '2026-01-01', fin: '2026-12-31', valorTotal: 12000, duracionMeses: 12 })).toBe(1000);
    expect(valorMensualOrden({ inicio: null, fin: null, valorTotal: null, duracionMeses: null })).toBeNull();
  });
  it('el aviso lista los primeros meses y resume el resto', () => {
    const items = ['A', 'B', 'C', 'D'].map((e) => ({ paso: 'SIN_CUR' as const, entidad: e, numero: '1', mes: '2026-11' }));
    const m = mensajeAviso('SIN_CUR', items);
    expect(m.titulo).toBe('4 facturas de órdenes públicas sin CUR');
    expect(m.mensaje).toContain('y 1 más');
  });
});
