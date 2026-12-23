import { describe, it, expect } from 'vitest';
import { estadoDeContrato } from './estadoContrato';

const base = { estado: 'ACTIVO', numero: 'CE-1', objeto: 'Servicio', fechaInicio: '2026-01-01T00:00:00.000Z', fechaFin: '2026-12-31T00:00:00.000Z' };

describe('estadoDeContrato (misma regla que el Dashboard)', () => {
  it('vigente entre inicio y fin', () => {
    expect(estadoDeContrato(base, '2026-06-15').clave).toBe('VIGENTE');
    expect(estadoDeContrato(base, '2026-01-01').clave).toBe('VIGENTE');
    expect(estadoDeContrato(base, '2026-12-31').clave).toBe('VIGENTE');
  });
  it('por iniciar si empieza en el futuro (no se llama «Activo»)', () => {
    expect(estadoDeContrato({ ...base, fechaInicio: '2027-01-01T00:00:00.000Z', fechaFin: '2027-12-31T00:00:00.000Z' }, '2026-12-22').clave).toBe('POR_INICIAR');
  });
  it('terminado si ya pasó la fecha de fin o fue finalizado a mano', () => {
    expect(estadoDeContrato(base, '2027-01-02').clave).toBe('TERMINADO');
    expect(estadoDeContrato({ ...base, estado: 'FINALIZADO' }, '2026-06-15').clave).toBe('TERMINADO');
  });
  it('sin fechas si el número es «POR COMPLETAR» o dice fechas provisionales', () => {
    expect(estadoDeContrato({ ...base, numero: 'POR COMPLETAR - X' }, '2026-06-15').clave).toBe('SIN_FECHAS');
    expect(estadoDeContrato({ ...base, objeto: 'Orden (fechas provisionales)' }, '2026-06-15').clave).toBe('SIN_FECHAS');
  });
  it('baja gana sobre todo lo demás', () => {
    expect(estadoDeContrato({ ...base, baja: true }, '2026-06-15').clave).toBe('BAJA');
  });
});
