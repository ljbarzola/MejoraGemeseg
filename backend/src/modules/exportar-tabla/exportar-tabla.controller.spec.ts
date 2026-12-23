import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { ExportarTablaController } from './exportar-tabla.controller';
import { ExportarTablaDto } from './exportar-tabla.dto';
import { VentasExportarController } from '../ventas/ventas-exportar.controller';
import { SectionPermissionGuard } from '../../common/guards/section-permission.guard';
import { SECTION_KEY } from '../../common/decorators/section.decorator';

const proto = (c: { prototype: object }, m: string) =>
  (c.prototype as Record<string, unknown>)[m] as object;

describe('exportar tabla: quién puede dar formato', () => {
  it('la ruta común pide sesión pero NO el permiso de ninguna sección', () => {
    const guards = Reflect.getMetadata(GUARDS_METADATA, ExportarTablaController) as unknown[];
    expect(guards).toHaveLength(1);
    expect(guards).not.toContain(SectionPermissionGuard);
    expect(Reflect.getMetadata(SECTION_KEY, proto(ExportarTablaController, 'exportar'))).toBeUndefined();
    expect(Reflect.getMetadata(SECTION_KEY, ExportarTablaController)).toBeUndefined();
  });

  it('el historial de Ventas sigue pidiendo VENTAS (lee datos)', () => {
    expect(Reflect.getMetadata(SECTION_KEY, proto(VentasExportarController, 'historiales'))).toEqual({
      section: 'VENTAS',
      access: 'view',
    });
  });

  it('el alias antiguo de Ventas solo da formato: ya no exige VENTAS', () => {
    expect(Reflect.getMetadata(SECTION_KEY, proto(VentasExportarController, 'exportar'))).toBeUndefined();
  });
});

describe('exportar tabla: límites del cuerpo', () => {
  const base = { formato: 'xlsx', titulo: 'Prueba', columns: [{ key: 'a', label: 'A' }], rows: [{ a: 1 }] };
  const errores = async (parcial: object) =>
    (await validate(plainToInstance(ExportarTablaDto, { ...base, ...parcial }))).map((e) => e.property);

  it('acepta un pedido normal', async () => {
    expect(await errores({})).toEqual([]);
  });
  it('rechaza formato desconocido, título largo, sin columnas, más de 60 columnas y más de 20.000 filas', async () => {
    expect(await errores({ formato: 'csv' })).toEqual(['formato']);
    expect(await errores({ titulo: 'x'.repeat(81) })).toEqual(['titulo']);
    expect(await errores({ columns: [] })).toEqual(['columns']);
    expect(await errores({ columns: Array.from({ length: 61 }, (_, i) => ({ key: `c${i}`, label: 'c' })) })).toEqual(['columns']);
    expect(await errores({ rows: new Array(20001).fill({ a: 1 }) })).toEqual(['rows']);
  });
});
