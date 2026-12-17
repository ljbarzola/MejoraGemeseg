import {
  compararCodigos, filasDePlan, padreDeducido, planificarImportacion, problemaCodigo, sugerirCuenta, tipoDeTexto, type CuentaExistente, type FilaPlan,
} from './plan-cuentas.util';

const fila = (n: number, codigo: string, nombre: string, extra: Partial<FilaPlan> = {}): FilaPlan => ({
  fila: n, codigo, codigoNumerico: false, nombre, tipo: '', padre: '', esGrupo: null, activa: null, clase: null, ...extra,
});
const existente = (id: number, codigo: string, extra: Partial<CuentaExistente> = {}): CuentaExistente => ({
  id, codigo, nombre: `Cuenta ${codigo}`, tipo: 'ACTIVO', padreId: null, esGrupo: false, activa: true, clase: null, ...extra,
});

describe('tipoDeTexto', () => {
  it('entiende mayúsculas, tildes y sinónimos', () => {
    expect(tipoDeTexto('COSTOS Y GASTOS')).toBe('COSTOS_GASTOS');
    expect(tipoDeTexto('Costos y gastos')).toBe('COSTOS_GASTOS');
    expect(tipoDeTexto('  activo ')).toBe('ACTIVO');
    expect(tipoDeTexto('Cuentas de orden')).toBe('ORDEN');
    expect(tipoDeTexto('inventado')).toBeNull();
  });
});

describe('códigos', () => {
  it('valida el formato', () => {
    expect(problemaCodigo('5.01.02.09.02')).toBeNull();
    expect(problemaCodigo('')).not.toBeNull();
    expect(problemaCodigo('5..1')).not.toBeNull();
    expect(problemaCodigo('5.')).not.toBeNull();
    expect(problemaCodigo('a b')).not.toBeNull();
  });
  it('ordena de forma natural (1.2 antes que 1.10, el padre antes que sus hijas)', () => {
    expect(['1.10', '1.2', '1', '1.2.1'].sort(compararCodigos)).toEqual(['1', '1.2', '1.2.1', '1.10']);
  });
  it('deduce el padre quitando tramos', () => {
    const hay = new Set(['5.01']);
    expect(padreDeducido('5.01.02.09', (c) => hay.has(c))).toBe('5.01');
    expect(padreDeducido('5', () => true)).toBeNull();
  });
});

describe('filasDePlan', () => {
  it('lee el formato corto del plan (es_grupo / es_movimiento) y el de la descarga', () => {
    const corto = filasDePlan([['codigo', 'nombre', 'tipo', 'padre', 'es_grupo', 'es_movimiento'], ['1', 'ACTIVOS', 'ACTIVO', '', 'true', 'false']]);
    expect(corto.filas[0]).toMatchObject({ codigo: '1', tipo: 'ACTIVO', esGrupo: true, fila: 2 });
    const largo = filasDePlan([['Código', 'Nombre', 'Tipo', 'Cuenta padre', 'Es grupo', 'Activa'], ['1.01', 'Corriente', 'Activo', '1', 'No', 'Sí']]);
    expect(largo.filas[0]).toMatchObject({ codigo: '1.01', padre: '1', esGrupo: false, activa: true });
  });
  it('un «Es movimiento» = Sí significa que no es grupo', () => {
    const r = filasDePlan([['codigo', 'nombre', 'es_movimiento'], ['1', 'X', 'sí']]);
    expect(r.filas[0].esGrupo).toBe(false);
  });
  it('avisa del código leído como número y de valores Sí/No ilegibles', () => {
    const r = filasDePlan([['codigo', 'nombre', 'es_grupo'], [1.1, 'X', 'quizá'], ['2', 'Y', 'sí']]);
    expect(r.ilegibles).toHaveLength(1);
    expect(r.filas).toHaveLength(1);
    const n = filasDePlan([['codigo', 'nombre'], [1.1, 'X']]);
    expect(n.filas[0].codigoNumerico).toBe(true);
  });
  it('sin encabezados Código y Nombre pide corregir la hoja', () => {
    expect(() => filasDePlan([['a', 'b'], ['1', '2']])).toThrow(/encabezados/);
  });
});

describe('planificarImportacion', () => {
  it('da de alta con padre deducido, tipo heredado y grupo deducido; el padre va antes que la hija', () => {
    const p = planificarImportacion([], [
      fila(3, '1.01', 'Corriente'), fila(2, '1', 'Activos', { tipo: 'Activo' }), fila(4, '1.01.01', 'Caja'),
    ]);
    expect(p.errores).toEqual([]);
    expect(p.altas.map((a) => a.codigo)).toEqual(['1', '1.01', '1.01.01']);
    expect(p.altas[1]).toMatchObject({ padre: '1', tipo: 'ACTIVO', esGrupo: true });
    expect(p.altas[2]).toMatchObject({ padre: '1.01', esGrupo: false });
  });

  it('no borra: lo que no viene en la hoja no aparece; lo igual es «sin cambios» y lo distinto «cambio»', () => {
    const ex = [existente(1, '1', { esGrupo: true }), existente(2, '1.01', { padreId: 1 })];
    const p = planificarImportacion(ex, [fila(2, '1', 'Cuenta 1'), fila(3, '1.01', 'Nombre nuevo')]);
    expect(p.sinCambios).toBe(1);
    expect(p.cambios).toHaveLength(1);
    expect(p.cambios[0].diferencias).toEqual([{ campo: 'Nombre', antes: 'Cuenta 1.01', despues: 'Nombre nuevo' }]);
    expect(p.altas).toHaveLength(0);
  });

  it('rechaza código repetido, padre inexistente, tipo distinto al del padre y padre de movimiento', () => {
    const ex = [existente(1, '1', { esGrupo: true }), existente(2, '1.01', { padreId: 1 })];
    const p = planificarImportacion(ex, [
      fila(2, '7', 'A', { tipo: 'Activo' }), fila(3, '7', 'B', { tipo: 'Activo' }),
      fila(4, '9.01', 'Huérfana', { tipo: 'Activo' }), fila(5, '1.02', 'Otro tipo', { tipo: 'Pasivo', padre: '1' }),
      fila(6, '1.01.01', 'Bajo movimiento', { padre: '1.01' }),
    ]);
    const msg = (n: number) => p.errores.find((e) => e.fila === n)?.mensaje ?? '';
    expect(msg(3)).toMatch(/repetido/);
    expect(msg(4)).toMatch(/No se encontró su cuenta padre/);
    expect(msg(5)).toMatch(/no coincide/);
    expect(msg(6)).toMatch(/movimiento/);
    expect(p.altas.map((a) => a.codigo)).toEqual(['7']);
  });

  it('una fila con error deja fuera a sus hijas y no frena a las demás', () => {
    const p = planificarImportacion([], [fila(2, '1', ''), fila(3, '1.01', 'Hija', { tipo: 'Activo', padre: '1' }), fila(4, '2', 'Pasivos', { tipo: 'Pasivo' })]);
    expect(p.altas.map((a) => a.codigo)).toEqual(['2']);
    expect(p.errores.map((e) => e.fila)).toEqual([2, 3]);
  });

  it('no deja desactivar un grupo con cuentas activas ni pasar a movimiento uno con hijas', () => {
    const ex = [existente(1, '1', { esGrupo: true }), existente(2, '1.01', { padreId: 1 })];
    const p = planificarImportacion(ex, [fila(2, '1', 'Cuenta 1', { activa: false }), fila(3, '1.01', 'Cuenta 1.01')]);
    expect(p.errores.some((e) => e.fila === 2 && /desactivar/.test(e.mensaje))).toBe(true);
    const q = planificarImportacion(ex, [fila(2, '1', 'Cuenta 1', { esGrupo: false })]);
    expect(q.errores[0].mensaje).toMatch(/movimiento/);
  });

  it('no mueve una cuenta dentro de su propia descendencia', () => {
    const ex = [existente(1, '1', { esGrupo: true }), existente(2, '1.01', { padreId: 1, esGrupo: true })];
    const p = planificarImportacion(ex, [fila(2, '1', 'Cuenta 1', { padre: '1.01' })]);
    expect(p.errores[0].mensaje).toMatch(/propias cuentas/);
  });

  it('un código numérico con decimales se pide en texto', () => {
    const p = planificarImportacion([], [fila(2, '1.1', 'X', { tipo: 'Activo', codigoNumerico: true })]);
    expect(p.errores[0].mensaje).toMatch(/formato de texto/);
  });
});

describe('sugerirCuenta', () => {
  const cuentas = [
    { id: 100, codigo: '5', nombre: 'GASTOS DE VENTAS Y ADMINISTRATIVOS', tipo: 'COSTOS_GASTOS', esGrupo: true, activa: true, padreId: null },
    { id: 1, codigo: '5.01.01', nombre: 'SUELDOS DE VENTAS', tipo: 'COSTOS_GASTOS', esGrupo: true, activa: true, padreId: 100 },
    { id: 2, codigo: '5.01.02', nombre: 'GASTOS ADMINISTRATIVOS MATRIZ', tipo: 'COSTOS_GASTOS', esGrupo: true, activa: true, padreId: 100 },
    { id: 3, codigo: '5.01.01.07.09', nombre: 'HONORARIOS PROFESIONALES', tipo: 'COSTOS_GASTOS', esGrupo: false, activa: true, padreId: 1 },
    { id: 4, codigo: '5.01.02.11.01', nombre: 'HONORARIOS PROFESIONALES', tipo: 'COSTOS_GASTOS', esGrupo: false, activa: true, padreId: 2 },
    { id: 5, codigo: '5.01.02.09.04', nombre: 'ENERGÍA ELÉCTRICA', tipo: 'COSTOS_GASTOS', esGrupo: false, activa: false, padreId: 2 },
  ];
  it('prefiere la cuenta administrativa y de movimiento activa', () => {
    expect(sugerirCuenta('HONORARIOS', cuentas)?.id).toBe(4);
  });
  it('no sugiere cuentas desactivadas ni inventa si no hay parecida', () => {
    expect(sugerirCuenta('SERVICIOS_BASICOS', cuentas)).toBeNull();
    expect(sugerirCuenta('ARMAMENTO', cuentas)).toBeNull();
  });
});
