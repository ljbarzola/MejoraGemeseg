import { permisosDeProvincia } from './documentos.util';

describe('permisos por provincia', () => {
  const agencia = { id: 1, desdePuestos: null };
  const sucursal = { id: 2, desdePuestos: 10 };
  const creadoPorElUsuario = { id: 3, desdePuestos: null };

  it('cuenta también los tipos que crea el usuario', () => {
    expect(permisosDeProvincia([agencia, sucursal, creadoPorElUsuario], new Set([1]), 3)).toEqual({ nivel: 'ROJO', faltan: [3] });
    expect(permisosDeProvincia([agencia, creadoPorElUsuario], new Set([1, 3]), 3)).toEqual({ nivel: 'VERDE', faltan: [] });
  });

  it('el que se exige desde N puestos solo cuenta al llegar a N', () => {
    expect(permisosDeProvincia([agencia, sucursal], new Set([1]), 9)).toEqual({ nivel: 'VERDE', faltan: [] });
    expect(permisosDeProvincia([agencia, sucursal], new Set([1]), 10)).toEqual({ nivel: 'AMARILLO', faltan: [2] });
    expect(permisosDeProvincia([agencia, sucursal], new Set(), 10)).toEqual({ nivel: 'ROJO', faltan: [1, 2] });
  });

  it('el tipo cubierto por otro vigente no falta, pero cubrir no funciona al revés', () => {
    const cubre = { ...sucursal, cubreATipoId: agencia.id };
    expect(permisosDeProvincia([agencia, cubre], new Set([2]), 20)).toEqual({ nivel: 'VERDE', faltan: [] });
    expect(permisosDeProvincia([agencia, cubre], new Set([1]), 20)).toEqual({ nivel: 'AMARILLO', faltan: [2] });
    expect(permisosDeProvincia([agencia, cubre], new Set(), 20)).toEqual({ nivel: 'ROJO', faltan: [1, 2] });
  });

  it('sin tipos de provincia no falta nada', () => {
    expect(permisosDeProvincia([], new Set(), 50)).toEqual({ nivel: 'VERDE', faltan: [] });
  });
});
