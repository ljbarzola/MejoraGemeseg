import { ConciliacionService } from './conciliacion.service';
import { TIPOS_COMPROBANTE, TIPOS_CON_AUTORIZACION, TIPOS_CON_SERIE, TIPO_CARGO_BANCO } from './gastos.util';

/** Un cargo del banco (comisión, mantenimiento) se anota como gasto sin pedir proveedor, número ni autorización. */
describe('Cargo del banco sin comprobante', () => {
  const movimiento = (monto: number, estado = 'PENDIENTE') => ({
    id: 24, monto, estado, fecha: '2026-12-22', referencia: 'REF1', descripcion: 'COMISION MANTENIMIENTO', banco: 'Banco Pacífico', emisorId: 1,
  });

  function servicio(mov: ReturnType<typeof movimiento> | null, proveedorExistente: number | null) {
    const sqls: string[] = [];
    const prisma = {
      $queryRaw: jest.fn(async (strings: TemplateStringsArray) => {
        const sql = strings.join('?');
        sqls.push(sql);
        if (/FROM "ContabExtractoMov" m JOIN "ContabExtracto" x/.test(sql)) return mov ? [mov] : [];
        if (/SELECT "id" FROM "ContabProveedor"/.test(sql)) return proveedorExistente ? [{ id: proveedorExistente }] : [];
        if (/INSERT INTO "ContabProveedor"/.test(sql)) return [{ id: 77 }];
        return [];
      }),
    };
    const gastos = { crearGasto: jest.fn(async () => ({ id: 5, pagos: [{ id: 9, automatico: true }] })) };
    const service = new ConciliacionService(prisma as never, {} as never, gastos as never);
    const conciliar = jest.spyOn(service, 'conciliar').mockResolvedValue({ ok: true });
    return { service, gastos, conciliar, sqls };
  }

  it('crea el banco como proveedor interno, el gasto «sin comprobante» y lo concilia', async () => {
    const { service, gastos, conciliar, sqls } = servicio(movimiento(-3.5), null);
    await expect(service.registrarCargoBanco(1, 9, 24)).resolves.toEqual({ ok: true, gastoId: 5 });
    expect(sqls.some((s) => /INSERT INTO "ContabProveedor"/.test(s))).toBe(true);
    const dto = (gastos.crearGasto.mock.calls[0] as unknown as [number, number, Record<string, unknown>])[2];
    expect(dto).toMatchObject({
      proveedorId: 77, tipoComprobante: TIPO_CARGO_BANCO, categoria: 'COMISIONES_BANCARIAS', sustento: '02', subtotalExento: 3.5, formaPago: 'CONTADO', emisorId: 1,
    });
    expect(conciliar).toHaveBeenCalledWith(1, 9, 24, [{ tipo: 'PAGO_GASTO', ids: [9] }]);
  });

  it('si el banco ya existe como proveedor, lo reutiliza', async () => {
    const { service, gastos, sqls } = servicio(movimiento(-3.5), 40);
    await service.registrarCargoBanco(1, 9, 24);
    expect(sqls.some((s) => /INSERT INTO "ContabProveedor"/.test(s))).toBe(false);
    expect((gastos.crearGasto.mock.calls[0] as unknown as [number, number, Record<string, unknown>])[2].proveedorId).toBe(40);
  });

  it('un crédito del banco o un movimiento ya conciliado no se registra como gasto', async () => {
    await expect(servicio(movimiento(10), null).service.registrarCargoBanco(1, 9, 24)).rejects.toThrow('Solo un débito');
    await expect(servicio(movimiento(-5, 'CONCILIADO'), null).service.registrarCargoBanco(1, 9, 24)).rejects.toThrow('ya está conciliado');
    await expect(servicio(null, null).service.registrarCargoBanco(1, 9, 24)).rejects.toThrow('no encontrado');
  });

  it('el tipo «sin comprobante» no pide serie ni autorización (y por eso el ATS no lo toma)', () => {
    expect(TIPOS_COMPROBANTE[TIPO_CARGO_BANCO]).toMatch(/Sin comprobante/);
    expect(TIPOS_CON_SERIE).not.toContain(TIPO_CARGO_BANCO);
    expect(TIPOS_CON_AUTORIZACION).not.toContain(TIPO_CARGO_BANCO);
  });
});
