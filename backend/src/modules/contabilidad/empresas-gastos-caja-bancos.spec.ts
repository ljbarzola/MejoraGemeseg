import { BadRequestException } from '@nestjs/common';
import { GastosService } from './gastos.service';
import { CajaChicaService } from './caja-chica.service';
import { ConciliacionService } from './conciliacion.service';
import { RetencionesEmitidasService } from './retenciones-emitidas.service';

/**
 * «Contabilidad por empresa» (2026-12-14) en gastos, caja chica, bancos y retenciones emitidas:
 * la empresa se elige al crear, los ligados la HEREDAN de su origen, las empresas no se cruzan y cada empresa
 * numera sus retenciones con su propia serie. Los servicios hablan SQL directo, así que el mock responde por
 * el texto de la consulta y deja registrado qué valores se escribieron.
 */

type Llamada = { sql: string; vals: unknown[] };
type Ruta = [RegExp, unknown | ((vals: unknown[]) => unknown)];

function cliente(rutas: Ruta[], registro: Llamada[]) {
  const responder = (sql: string, vals: unknown[]) => {
    registro.push({ sql, vals });
    for (const [re, res] of rutas) if (re.test(sql)) return typeof res === 'function' ? (res as (v: unknown[]) => unknown)(vals) : res;
    return [];
  };
  return {
    $queryRaw: jest.fn(async (s: TemplateStringsArray, ...v: unknown[]) => responder(Array.from(s).join('?'), v)),
    $executeRaw: jest.fn(async (s: TemplateStringsArray, ...v: unknown[]) => { responder(Array.from(s).join('?'), v); return 1; }),
    $queryRawUnsafe: jest.fn(async (sql: string, ...v: unknown[]) => responder(sql, v)),
  };
}

/** `emisores.exigir` real en lo que importa: sin empresa → 400; con empresa → la devuelve. */
const emisoresFalsos = (extra: Record<string, unknown> = {}) => ({
  exigir: jest.fn(async (_companyId: number, id: unknown) => {
    if (id === undefined || id === null || id === '') throw new BadRequestException('Elige la empresa.');
    return { id: Number(id), nombre: `Empresa ${id}` };
  }),
  principal: jest.fn(async () => ({ id: 1 })),
  ids: jest.fn(async () => [1, 2, 3]),
  ...extra,
});

describe('Gastos por empresa', () => {
  const dtoBase = {
    proveedorId: 5, tipoComprobante: '01', numero: '001-001-000000123', autorizacion: '1'.repeat(49), fechaEmision: '2026-11-02',
    sustento: '02', categoria: 'OTROS', subtotal15: 100, formaPago: 'CONTADO',
  };

  it('crear un gasto exige la empresa y la guarda en el gasto y en su pago automático', async () => {
    const reg: Llamada[] = [];
    const tx = cliente([
      [/FROM "ContabProveedor" WHERE "id"/, [{ id: 5, activo: true }]],
      [/INSERT INTO "ContabGasto"/, [{ id: 77 }]],
    ], reg);
    const prisma = { ...tx, $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    const service = new GastosService(prisma as never, emisoresFalsos() as never);
    jest.spyOn(service, 'detalleGasto').mockResolvedValue({} as never);

    await service.crearGasto(1, 9, { ...dtoBase, emisorId: 3 });

    const insertGasto = reg.find((c) => /INSERT INTO "ContabGasto"/.test(c.sql))!;
    expect(insertGasto.vals.slice(0, 2)).toEqual([1, 3]); // companyId, emisorId
    const pago = reg.find((c) => /INSERT INTO "ContabPagoGasto"/.test(c.sql))!;
    expect(pago.vals.slice(0, 3)).toEqual([1, 3, 77]); // companyId, emisorId (heredada), gastoId
  });

  it('sin empresa no se crea el gasto', async () => {
    const prisma = { $transaction: jest.fn() };
    const service = new GastosService(prisma as never, emisoresFalsos() as never);
    await expect(service.crearGasto(1, 9, dtoBase)).rejects.toThrow('Elige la empresa.');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it('un pago a un gasto hereda la empresa del gasto (nunca la del cuerpo)', async () => {
    const reg: Llamada[] = [];
    const tx = cliente([
      [/FROM "ContabGasto" WHERE "id"/, [{ estado: 'REGISTRADO', total: 100, emision: '2026-11-02', emisorId: 9 }]],
      [/SUM\("monto"\)/, [{ pagado: 0 }]],
    ], reg);
    const prisma = { ...tx, $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    const service = new GastosService(prisma as never, emisoresFalsos() as never);
    jest.spyOn(service, 'detalleGasto').mockResolvedValue({} as never);

    await service.registrarPago(1, 9, 77, { fecha: '2026-11-10', monto: 40, medio: 'TRANSFERENCIA', emisorId: 2 } as never);

    const pago = reg.find((c) => /INSERT INTO "ContabPagoGasto"/.test(c.sql))!;
    expect(pago.vals.slice(0, 3)).toEqual([1, 9, 77]);
  });

  it('editar un gasto no cambia su empresa', async () => {
    const tx = cliente([], []);
    const prisma = { ...tx, $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    const service = new GastosService(prisma as never, emisoresFalsos() as never);
    jest.spyOn(service, 'detalleGasto').mockResolvedValue({
      estado: 'REGISTRADO', retencion: null, pagosManuales: 0, origen: 'MANUAL', emisorId: 1,
    } as never);
    await expect(service.actualizarGasto(1, 9, 77, { ...dtoBase, emisorId: 2 })).rejects.toThrow('La empresa de un gasto no se puede cambiar');
  });

  it('los listados pasan las empresas marcadas al SQL', async () => {
    const reg: Llamada[] = [];
    const prisma = cliente([], reg);
    const service = new GastosService(prisma as never, emisoresFalsos() as never);
    await service.listarGastos(1, undefined, undefined, undefined, [2, 3]);
    const lista = reg.find((c) => /FROM "ContabGasto" g JOIN/.test(c.sql))!;
    expect(lista.vals).toContainEqual([2, 3]);
  });
});

describe('Caja chica por empresa', () => {
  const caja = { id: 1, emisorId: 4, estado: 'ABIERTA', montoFondo: 200, fechaApertura: '2026-01-01', nombre: 'Caja Quito' };

  it('una caja nueva exige la empresa y la guarda', async () => {
    const reg: Llamada[] = [];
    const prisma = {
      ...cliente([[/INSERT INTO "ContabCajaChica"/, [{ id: 8 }]]], reg),
      user: { findFirst: jest.fn(async () => ({ id: 3, fullName: 'Ana' })) },
    };
    const service = new CajaChicaService(prisma as never, {} as never, emisoresFalsos() as never);
    jest.spyOn(service as never, 'cajaCompleta').mockResolvedValue({} as never);
    await service.crear(1, 9, { nombre: 'Caja Quito', responsableUserId: 3, montoFondo: 200, fechaApertura: '2026-01-05', emisorId: 4 });
    const ins = reg.find((c) => /INSERT INTO "ContabCajaChica" /.test(c.sql))!;
    expect(ins.vals.slice(0, 2)).toEqual([1, 4]);
    await expect(service.crear(1, 9, { nombre: 'Otra', responsableUserId: 3, montoFondo: 50 })).rejects.toThrow('Elige la empresa.');
  });

  it('el gasto menor hereda la empresa de la caja', async () => {
    const reg: Llamada[] = [];
    const tx = cliente([
      [/FROM "ContabCajaChica" WHERE "id"/, [caja]],
      [/SUM\("total"\)/, [{ gastado: 0 }]],
      [/SUM\("monto"\)/, [{ ingresos: 0 }]], // ingresos de caja (2026-12-15)
      [/INSERT INTO "ContabCajaChicaMovimiento"/, [{ id: 10 }]],
    ], reg);
    const prisma = { ...tx, $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    const service = new CajaChicaService(prisma as never, {} as never, emisoresFalsos() as never);
    jest.spyOn(service as never, 'movimiento').mockResolvedValue({} as never);
    await service.crearMovimiento(1, 9, 1, { fecha: '2026-02-01', descripcion: 'Resmas de papel', conComprobante: false, montoSinComprobante: 12.5, emisorId: 2 } as never);
    const ins = reg.find((c) => /INSERT INTO "ContabCajaChicaMovimiento"/.test(c.sql))!;
    expect(ins.vals.slice(0, 2)).toEqual([1, 4]);
  });

  it('la reposición y los gastos que crea heredan la empresa de la caja', async () => {
    const reg: Llamada[] = [];
    const tx = cliente([
      [/FROM "ContabCajaChica" WHERE "id"/, [caja]],
      [/SUM\("total"\)/, [{ gastado: 20 }]],
      [/SUM\("monto"\)/, [{ ingresos: 0 }]], // ingresos de caja (2026-12-15)
      [/FROM "ContabCajaChicaMovimiento" WHERE "cajaId"/, [{
        id: 10, fecha: '2026-02-01', descripcion: 'Papel', categoria: 'OTROS', conComprobante: true, proveedorId: 5, tipoComprobante: '01',
        numero: '001-001-000000123', autorizacion: '1'.repeat(49), sustento: '02', subtotal15: 20, subtotal0: 0, iva: 3, total: 23, adjuntoKey: null,
      }]],
      [/MAX\("numero"\)/, [{ numero: 1 }]],
      [/INSERT INTO "ContabCajaChicaReposicion"/, [{ id: 20 }]],
    ], reg);
    const prisma = { ...tx, $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    const gastos = { crearGastoEnTx: jest.fn(async () => 30) };
    const service = new CajaChicaService(prisma as never, gastos as never, emisoresFalsos() as never);

    await service.reponer(1, 9, 1, { fecha: '2026-02-10', medio: 'TRANSFERENCIA', referencia: 'R1' });

    const rep = reg.find((c) => /INSERT INTO "ContabCajaChicaReposicion"/.test(c.sql))!;
    expect(rep.vals.slice(0, 3)).toEqual([1, 4, 1]); // companyId, emisorId, cajaId
    expect(gastos.crearGastoEnTx).toHaveBeenCalledTimes(1);
    expect((gastos.crearGastoEnTx.mock.calls[0] as unknown[])[4]).toBe(4); // emisorId de la caja
  });
});

describe('Bancos: las empresas no se cruzan', () => {
  function servicio(rutas: Ruta[], registro: Llamada[], sinEmpresa = false) {
    const tx = cliente(rutas, registro);
    const prisma = { ...tx, $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    return new ConciliacionService(prisma as never, emisoresFalsos(sinEmpresa ? {} : {}) as never, {} as never);
  }
  const movimiento: Ruta = [/FROM "ContabExtractoMov" m JOIN "ContabExtracto" x/, [{ id: 1, monto: -50, estado: 'PENDIENTE', emisorId: 1 }]];

  it('un pago de OTRA empresa no se puede conciliar con el movimiento del banco', async () => {
    const reg: Llamada[] = [];
    const service = servicio([
      movimiento,
      [/FROM "ContabPagoGasto" WHERE "companyId"/, []], // con el filtro de empresa no aparece…
    ], reg);
    // …y el chequeo de existencia (sin filtro de empresa) dice que sí existe: es de otra empresa.
    (service as never as { prisma: { $queryRawUnsafe: jest.Mock } }).prisma.$queryRawUnsafe.mockResolvedValue([{ n: 1 }]);
    await expect(service.conciliar(1, 9, 1, [{ tipo: 'PAGO_GASTO', ids: [5] }])).rejects.toThrow('otra empresa');
  });

  it('con la misma empresa se concilia y la consulta filtra por la empresa del estado de cuenta', async () => {
    const reg: Llamada[] = [];
    const service = servicio([
      movimiento,
      [/FROM "ContabPagoGasto" WHERE "companyId"/, [{ id: 5, monto: 50 }]],
    ], reg);
    await expect(service.conciliar(1, 9, 1, [{ tipo: 'PAGO_GASTO', ids: [5] }])).resolves.toEqual({ ok: true });
    const q = reg.find((c) => /FROM "ContabPagoGasto" WHERE "companyId"/.test(c.sql))!;
    expect(q.vals).toContain(1); // emisorId del movimiento
    expect(q.sql).toMatch(/"emisorId" IS NOT DISTINCT FROM/);
  });

  it('importar un estado de cuenta exige la empresa', async () => {
    const service = servicio([], []);
    await expect(service.importarRevisado(1, 9, { movimientos: [{ fecha: '2026-02-01', monto: 10 }] })).rejects.toThrow('Elige la empresa.');
  });
});

describe('Retenciones emitidas: cada empresa numera con su serie', () => {
  async function emitirPara(emisorId: number, siguiente: number, max: number) {
    const reg: Llamada[] = [];
    const tx = cliente([
      [/FROM "ContabGasto" g JOIN "ContabProveedor"/, [{
        id: 40 + emisorId, numero: '001-001-000000010', fechaEmision: '2026-11-01', proveedorId: 1, proveedorNombre: 'P', proveedorIdentificacion: '1790000000001',
        tipoComprobante: '01', subtotal: 100, iva: 15, total: 115, formaPago: 'CONTADO', estado: 'REGISTRADO', emisorId,
      }]],
      [/FROM "ContabRetencionCodigo"/, [{ id: 1, impuesto: 'RENTA', codigo: '303', descripcion: 'Honorarios', porcentaje: 10, activo: true, orden: 1 }]],
      [/"automatico" LIMIT 1/, [{ id: 99 }]],
      [/FROM "ContabEmisor" WHERE "id"/, [{ establecimiento: '001', puntoEmision: '900', siguiente }]],
      [/MAX\("secuencial"\)/, [{ max }]],
      [/INSERT INTO "ContabRetencionEmitida" /, [{ id: 55 }]],
    ], reg);
    const prisma = { ...tx, $transaction: jest.fn(async (cb: (t: unknown) => unknown) => cb(tx)) };
    const service = new RetencionesEmitidasService(prisma as never, emisoresFalsos() as never);
    jest.spyOn(service, 'detalle').mockResolvedValue({} as never);
    await service.emitir(1, 9, 40 + emisorId, { autorizacion: '1'.repeat(49), lineas: [{ codigoId: 1, base: 100 }] });
    const ins = reg.find((c) => /INSERT INTO "ContabRetencionEmitida" /.test(c.sql))!;
    const sube = reg.find((c) => /UPDATE "ContabEmisor" SET "siguienteRetencion"/.test(c.sql))!;
    return { ins, sube };
  }

  it('dos empresas con el mismo 001-900 no chocan: cada una usa y avanza SU contador', async () => {
    const a = await emitirPara(1, 5, 4);
    const b = await emitirPara(2, 1, 0);
    // companyId, emisorId, gastoId, proveedorId, estab, pto, secuencial, numero
    expect(a.ins.vals.slice(0, 8)).toEqual([1, 1, 41, 1, '001', '900', 5, '001-900-000000005']);
    expect(b.ins.vals.slice(0, 8)).toEqual([1, 2, 42, 1, '001', '900', 1, '001-900-000000001']);
    expect(a.sube.vals.slice(0, 2)).toEqual([6, 1]); // siguiente = 6 para la empresa 1
    expect(b.sube.vals.slice(0, 2)).toEqual([2, 2]); // siguiente = 2 para la empresa 2
  });

  it('el número nunca baja de lo ya emitido en esa serie y empresa', async () => {
    const { ins, sube } = await emitirPara(1, 3, 10); // el contador decía 3 pero ya hay hasta la 10
    expect(ins.vals[6]).toBe(11);
    expect(sube.vals.slice(0, 2)).toEqual([12, 1]);
  });
});
