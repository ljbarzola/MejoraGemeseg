import { armarPivot, parsearConsulta } from '../../ventas/ventas-pivot.util';
import { DIMENSIONES_CP, partesDeContratos, type ContratoPivotFila } from './cp-pivot.util';
import type { EntidadFila } from './cp-dashboard.util';

const HOY = '2026-12-09';
const entidades: EntidadFila[] = [
  { id: 1, nombre: 'Ministerio', tipo: 'PUBLICA', ruc: null, direccion: null, sector: 'Ministerio', provincia: 'Pichincha' },
  { id: 2, nombre: 'Kia', tipo: 'PRIVADA', ruc: null, direccion: null, sector: null, provincia: 'Guayas' },
];
const c = (p: Partial<ContratoPivotFila> & { id: number; entidadId: number }): ContratoPivotFila => ({
  numero: 'X', estado: 'ACTIVO', fechaInicio: '2026-03-01', fechaFin: '2027-12-01', valorTotal: 1000,
  administradorNombre: null, puestos: 1, tipoCompra: null, ...p,
});

describe('tabla dinámica de Contratación Pública', () => {
  const partes = partesDeContratos(
    entidades,
    [
      c({ id: 1, entidadId: 1, valorTotal: 300, tipoCompra: 'Catálogo electrónico' }),
      c({ id: 2, entidadId: 1, valorTotal: 200, fechaFin: '2026-12-01' }), // ya venció sin cerrar
      c({ id: 3, entidadId: 2, valorTotal: null }),
      c({ id: 4, entidadId: 9, valorTotal: 5 }), // entidad que no está: se ignora
    ],
    HOY,
  );

  it('una parte por contrato, con monto en centavos y sin las entidades ausentes', () => {
    expect(partes).toHaveLength(3);
    expect(partes[0].centavos).toBe(30000);
    expect(partes[2].sinMonto).toBe(true);
  });

  it('agrupa por pública o privada: contratos, entidades y monto', () => {
    const q = parsearConsulta({ filas: 'tipo', medidas: 'monto,ventas,clientes' }, { dimensiones: DIMENSIONES_CP, filaInicial: 'entidad' });
    const r = armarPivot(partes, q);
    const publica = r.datos.find((f) => f.clave === 'Pública')!;
    expect(publica.total).toMatchObject({ monto: 500, ventas: 2, clientes: 1 });
    expect(r.datos.find((f) => f.clave === 'Privada')!.total).toMatchObject({ monto: 0, ventas: 1 });
    expect(r.sinMonto).toBe(1);
  });

  it('filtra por una dimensión propia y rechaza las de Ventas', () => {
    const q = parsearConsulta({ filas: 'entidad', filtros: JSON.stringify({ estado: ['Vencidos sin cerrar'] }) }, { dimensiones: DIMENSIONES_CP });
    expect(armarPivot(partes, q).ventas).toBe(1);
    expect(() => parsearConsulta({ filas: 'vendedor' }, { dimensiones: DIMENSIONES_CP })).toThrow();
  });

  it('por tipo de turno: un contrato con dos turnos cuenta UNO en el total y reparte su monto en centavos exactos', () => {
    const p = partesDeContratos(
      entidades,
      [
        c({ id: 1, entidadId: 1, valorTotal: 100.01, puestosDetalle: [{ tipoTurno: '12H', guardias: 4 }, { tipoTurno: '12H', guardias: 2 }, { tipoTurno: '24H', guardias: 3 }] }),
        c({ id: 2, entidadId: 2, valorTotal: 50, puestosDetalle: [] }),
      ],
      HOY,
    );
    expect(p).toHaveLength(3);
    expect(p.reduce((t, x) => t + x.centavos, 0)).toBe(15001);
    const q = parsearConsulta({ filas: 'turno', medidas: 'ventas,puestos,guardias' }, { dimensiones: DIMENSIONES_CP });
    const r = armarPivot(p, q);
    expect(r.datos.find((f) => f.clave === '12 horas')!.total).toMatchObject({ ventas: 1, puestos: 2, guardias: 6 });
    expect(r.datos.find((f) => f.clave === '24 horas')!.total).toMatchObject({ puestos: 1, guardias: 3 });
    expect(r.datos.find((f) => f.clave === 'Sin puestos')!.total).toMatchObject({ ventas: 1, puestos: 0 });
    expect(r.total.total).toMatchObject({ ventas: 2, puestos: 3, guardias: 9 });
  });
});
