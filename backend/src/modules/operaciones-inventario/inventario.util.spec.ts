import {
  claveTenedor,
  cruzaMinimo,
  estadoMantenimiento,
  estadoPermiso,
  estadoStock,
  fechaMantenimientoValida,
  motivoNoSePuede,
  reposicionSugerida,
  requiereCorreccion,
  saldoBodega,
  saldosPorTenedor,
  sumarMeses,
  totalEntregado,
  type MovimientoCalculo,
} from './inventario.util';

const mov = (tipo: string, cantidad: number, tenedor: string | null = null): MovimientoCalculo => ({ tipo, cantidad, tenedor });

describe('claveTenedor', () => {
  it('prefiere al guardia sobre el puesto', () => {
    expect(claveTenedor({ guardiaCedula: '123', puestoId: 4 })).toBe('G:123');
    expect(claveTenedor({ puestoId: 4 })).toBe('P:4');
    expect(claveTenedor({})).toBeNull();
    expect(claveTenedor({ guardiaCedula: '  ' })).toBeNull();
  });
});

describe('claveTenedor con un puesto solo con su nombre (carga desde el Excel)', () => {
  it('usa el nombre sin importar mayúsculas ni espacios, y la cédula y el puestoId mandan antes', () => {
    expect(claveTenedor({ puestoNombre: ' Kia Matriz ' })).toBe('N:KIA MATRIZ');
    expect(claveTenedor({ puestoNombre: 'kia matriz' })).toBe('N:KIA MATRIZ');
    expect(claveTenedor({ puestoNombre: '   ' })).toBeNull();
    expect(claveTenedor({ puestoId: 4, puestoNombre: 'Kia Matriz' })).toBe('P:4');
    expect(claveTenedor({ guardiaCedula: '123', puestoNombre: 'Kia Matriz' })).toBe('G:123');
  });
});

describe('requiereCorreccion', () => {
  it('solo marca la nota que empieza por CORREGIR', () => {
    expect(requiereCorreccion('CORREGIR (leído del Excel): serie borrosa')).toBe(true);
    expect(requiereCorreccion('  corregir: algo')).toBe(true);
    expect(requiereCorreccion('Nombre del puesto corregido: «A» → «B».')).toBe(false);
    expect(requiereCorreccion(null)).toBe(false);
    expect(requiereCorreccion('')).toBe(false);
  });
});

describe('saldos del kardex', () => {
  const movs = [
    mov('ENTRADA', 100),
    mov('ENTREGA', 30, 'G:1'),
    mov('ENTREGA', 20, 'P:7'),
    mov('DEVOLUCION', 10, 'G:1'),
    mov('BAJA', 5, 'P:7'), // sale de lo que tiene el puesto, no de la bodega
    mov('BAJA', 2), // sale de la bodega
    mov('AJUSTE', -3),
  ];

  it('calcula la bodega con entradas, entregas, devoluciones, bajas de bodega y ajustes', () => {
    // 100 - 30 - 20 + 10 - 2 - 3
    expect(saldoBodega(movs)).toBe(55);
  });

  it('calcula lo que tiene cada tenedor y descarta a quien devolvió todo', () => {
    const saldos = saldosPorTenedor(movs);
    expect(saldos.get('G:1')).toBe(20);
    expect(saldos.get('P:7')).toBe(15);
    expect(saldosPorTenedor([mov('ENTREGA', 5, 'G:9'), mov('DEVOLUCION', 5, 'G:9')]).has('G:9')).toBe(false);
  });

  it('suma lo entregado', () => {
    expect(totalEntregado(movs)).toBe(35);
  });
});

describe('estadoStock y reposición', () => {
  it('clasifica según mínimo y máximo', () => {
    expect(estadoStock(0, 5, 20)).toBe('SIN_STOCK');
    expect(estadoStock(5, 5, 20)).toBe('BAJO_MINIMO');
    expect(estadoStock(10, 5, 20)).toBe('NORMAL');
    expect(estadoStock(25, 5, 20)).toBe('SOBRE_MAXIMO');
    expect(estadoStock(3, 0, null)).toBe('NORMAL');
  });

  it('sugiere reponer hasta el máximo, o hasta el doble del mínimo si no hay máximo', () => {
    expect(reposicionSugerida(3, 5, 20)).toBe(17);
    expect(reposicionSugerida(3, 5, null)).toBe(7);
    expect(reposicionSugerida(10, 5, 20)).toBe(0);
    expect(reposicionSugerida(0, 0, null)).toBe(0);
  });

  it('avisa solo cuando el movimiento hace cruzar el mínimo', () => {
    expect(cruzaMinimo(8, 5, 5)).toBe(true);
    expect(cruzaMinimo(5, 3, 5)).toBe(false);
    expect(cruzaMinimo(3, 0, 0)).toBe(true);
    expect(cruzaMinimo(0, 0, 0)).toBe(false);
  });
});

describe('permiso del arma', () => {
  it('distingue vigente, por vencer, vencido y sin permiso', () => {
    expect(estadoPermiso(null, '2026-11-06')).toBe('SIN_PERMISO');
    expect(estadoPermiso('2026-11-05', '2026-11-06')).toBe('VENCIDO');
    expect(estadoPermiso('2026-11-06', '2026-11-06')).toBe('POR_VENCER');
    expect(estadoPermiso('2026-12-06', '2026-11-06')).toBe('POR_VENCER');
    expect(estadoPermiso('2026-12-07', '2026-11-06')).toBe('VIGENTE');
  });
});

describe('motivoNoSePuede', () => {
  it('no deja asignar un arma ya asignada, en mantenimiento o con el permiso vencido', () => {
    expect(motivoNoSePuede('ASIGNAR', 'DISPONIBLE', 'VIGENTE')).toBeNull();
    expect(motivoNoSePuede('ASIGNAR', 'DISPONIBLE', 'SIN_PERMISO')).toBeNull();
    expect(motivoNoSePuede('ASIGNAR', 'ASIGNADA', 'VIGENTE')).toMatch(/ya está asignada/);
    expect(motivoNoSePuede('ASIGNAR', 'MANTENIMIENTO', 'VIGENTE')).toMatch(/mantenimiento/);
    expect(motivoNoSePuede('ASIGNAR', 'DISPONIBLE', 'VENCIDO')).toMatch(/vencido/);
  });

  it('exige devolver antes de mandar a mantenimiento o dar de baja, y nada se hace sobre una baja', () => {
    expect(motivoNoSePuede('MANTENIMIENTO', 'ASIGNADA', 'VIGENTE')).toMatch(/devuélvela/);
    expect(motivoNoSePuede('BAJA', 'ASIGNADA', 'VIGENTE')).toMatch(/devuélvela/);
    expect(motivoNoSePuede('BAJA', 'DISPONIBLE', 'VIGENTE')).toBeNull();
    expect(motivoNoSePuede('REACTIVAR', 'MANTENIMIENTO', 'VIGENTE')).toBeNull();
    expect(motivoNoSePuede('DEVOLVER', 'BAJA', 'VIGENTE')).toMatch(/baja/);
  });
});

describe('mantenimiento de armas', () => {
  it('suma meses sin pasarse del último día del mes', () => {
    expect(sumarMeses('2026-01-31', 1)).toBe('2026-02-28');
    expect(sumarMeses('2026-08-15', 6)).toBe('2027-02-15');
    expect(sumarMeses('2026-12-14', 6)).toBe('2027-06-14');
  });

  it('valida la fecha: día real entre 1950 y 2100', () => {
    expect(fechaMantenimientoValida('2026-12-14')).toBe(true);
    expect(fechaMantenimientoValida('1949-12-31')).toBe(false);
    expect(fechaMantenimientoValida('2101-01-01')).toBe(false);
    expect(fechaMantenimientoValida('2026-02-30')).toBe(false);
    expect(fechaMantenimientoValida('14/12/2026')).toBe(false);
  });

  it('calcula el estado con el plazo de 6 meses', () => {
    const hoy = '2026-12-14';
    expect(estadoMantenimiento(null, 6, hoy)).toBe('SIN_REGISTRO');
    expect(estadoMantenimiento('2026-10-01', 6, hoy)).toBe('AL_DIA');
    // plazo cumple 2027-01-10: faltan 27 días
    expect(estadoMantenimiento('2026-07-10', 6, hoy)).toBe('POR_VENCER');
    // plazo cumple hoy: aún no vence
    expect(estadoMantenimiento('2026-06-14', 6, hoy)).toBe('POR_VENCER');
    expect(estadoMantenimiento('2026-06-13', 6, hoy)).toBe('VENCIDO');
    // una fecha futura cuenta como al día
    expect(estadoMantenimiento('2027-01-05', 6, hoy)).toBe('AL_DIA');
  });

  it('respeta el plazo que se configure', () => {
    expect(estadoMantenimiento('2026-06-13', 12, '2026-12-14')).toBe('AL_DIA');
  });
});
