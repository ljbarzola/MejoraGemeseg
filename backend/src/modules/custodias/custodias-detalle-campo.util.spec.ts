import { detalleOculto, horasDetalleValidas, segundosParaVerDetalle } from './custodias-detalle-campo.util';

describe('detalle del viaje en el celular (M-087)', () => {
  const ahora = new Date('2026-12-15T10:00:00Z');
  it('lo esconde si falta más que las horas configuradas', () => {
    expect(detalleOculto('LISTO_PARA_CUSTODIAR', new Date('2026-12-15T14:00:00Z'), 2, ahora)).toBe(true);
  });
  it('lo muestra dentro de la ventana', () => {
    expect(detalleOculto('LISTO_PARA_CUSTODIAR', new Date('2026-12-15T11:30:00Z'), 2, ahora)).toBe(false);
  });
  it('siempre lo muestra con 0 horas, sin hora de salida o si ya salió', () => {
    expect(detalleOculto('LISTO_PARA_CUSTODIAR', new Date('2026-12-20T10:00:00Z'), 0, ahora)).toBe(false);
    expect(detalleOculto('LISTO_PARA_CUSTODIAR', null, 2, ahora)).toBe(false);
    expect(detalleOculto('EN_CAMINO', new Date('2026-12-20T10:00:00Z'), 2, ahora)).toBe(false);
  });
  it('calcula los segundos que faltan', () => {
    expect(segundosParaVerDetalle('LISTO_PARA_CUSTODIAR', new Date('2026-12-15T14:00:00Z'), 2, ahora)).toBe(7200);
  });
  it('valida las horas', () => {
    expect(horasDetalleValidas(2)).toBe(2);
    expect(horasDetalleValidas(-1)).toBeNull();
    expect(horasDetalleValidas(100)).toBeNull();
    expect(horasDetalleValidas('2')).toBeNull();
  });
});
