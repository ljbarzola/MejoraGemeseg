import { BadRequestException } from '@nestjs/common';
import { CPCobrosService } from './cp-cobros.service';
import { convertirCurAntiguo } from './cp-cobros.migracion';

jest.mock('../../bitacora/bitacora-fecha.util', () => ({ hoyEcuador: () => '2026-12-17' }));

/** Orden pública de $12.000 al año, mes calendario, que empezó el 1 de agosto de 2026. */
const ORDEN = {
  id: 7, numero: 'ORD-7', estado: 'ACTIVO', objeto: 'Seguridad', fechaInicio: new Date('2026-08-01T00:00:00Z'), fechaFin: new Date('2027-07-31T00:00:00Z'),
  valorTotal: 12000, diaCorte: null, entidadId: 3, entidad: 'Dirección Provincial de Salud', tipoEntidad: 'PUBLICA', provinciaEntidad: 'Pichincha',
  provincia: null, region: null, duracionMeses: 12, baja: false,
};

interface Estado {
  facturas: any[];
  curs: any[];
  avisos: { contratoId: number; mes: string; paso: string }[];
  ejecutadas: { sql: string; args: unknown[] }[];
}

function armar(parcial: Partial<Estado> = {}) {
  const e: Estado = { facturas: [], curs: [], avisos: [], ejecutadas: [], ...parcial };
  const prisma = {
    $queryRawUnsafe: jest.fn(async (sql: string) => {
      if (sql.includes('FROM "CPContrato" c') && sql.includes('"CPContratoEconomia"')) return [ORDEN];
      if (sql.includes('FROM "ContabFactura"')) return e.facturas;
      if (sql.includes('FROM "CPCobroMes"')) return e.curs;
      if (sql.includes('FROM "CPCobroAviso"')) return e.avisos;
      if (sql.includes('FROM "CPCobroConfig"')) return [{ diasSinFactura: 10, diasSinCur: 15, diasSinPago: 30, contarDesde: '2026-08', ultimaRevision: null }];
      return [];
    }),
    $executeRawUnsafe: jest.fn(async (sql: string, ...args: unknown[]) => {
      e.ejecutadas.push({ sql, args });
      if (sql.includes('INSERT INTO "CPCobroAviso"')) e.avisos.push({ contratoId: args[0] as number, mes: args[1] as string, paso: args[2] as string });
      return 1;
    }),
  };
  const notificaciones = { create: jest.fn(async () => ({})) };
  const permisos = {
    getCompanyUserIdsWithWriteAccess: jest.fn(async (_c: number, area: string) => (area === 'CONTABILIDAD' ? [11, 12] : [21])),
  };
  const service = new CPCobrosService(prisma as never, permisos as never, notificaciones as never);
  return { e, prisma, notificaciones, permisos, service };
}

const user = { userId: 1, companyId: 1 };
const factura = (mes: string, o: any = {}) => ({ contratoId: 7, mes, id: 100 + +mes.slice(5), numero: `001-900-0000000${+mes.slice(5)}`, estado: 'EMITIDA', fechaEmision: `${mes}-28`, total: 1000, cobrado: 0, acreditado: 0, ultimoCobro: null, ...o });

describe('CPCobrosService.cobrosDeOrden', () => {
  it('arma mes a mes desde el inicio hasta el mes actual con el paso de cada uno', async () => {
    const { service } = armar({
      facturas: [
        factura('2026-08', { cobrado: 1000, ultimoCobro: '2026-09-25' }), // pagada
        factura('2026-09'), // factura con CUR y sin pago
        factura('2026-10'), // factura sin CUR
      ],
      curs: [
        { contratoId: 7, mes: '2026-08', curNumero: 'CUR-1', curFecha: '2026-09-02', porConfirmar: false },
        { contratoId: 7, mes: '2026-09', curNumero: 'CUR-2', curFecha: '2026-10-05', porConfirmar: false },
      ],
    });
    const r = await service.cobrosDeOrden(user, 7);
    expect(r.meses.map((m) => m.mes)).toEqual(['2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(r.meses.map((m) => m.estado)).toEqual(['PAGADO', 'SIN_PAGO', 'SIN_CUR', 'SIN_FACTURA', 'EN_CURSO']);
    expect(r.meses[0].pago).toEqual({ fecha: '2026-09-25', monto: 1000, completo: true });
    expect(r.meses[1].pago).toBeNull();
    expect(r.meses[3].valorEsperado).toBe(1000);
    // detenidos: Sin pago (73 días desde el CUR), Sin CUR (50 días desde la factura), Sin factura (17 días desde el cierre)
    expect(r.meses.filter((m) => m.detenido).map((m) => m.mes)).toEqual(['2026-09', '2026-10', '2026-11']);
    expect(r.explicacion).toHaveLength(4);
  });
});

describe('CPCobrosService.pendientes', () => {
  it('suma por paso y no mezcla meses anteriores al seguimiento', async () => {
    const { service } = armar({ facturas: [factura('2026-10')] });
    const r = await service.pendientes(1, {}, '2026-12-17');
    // 2026-08 y 2026-09 sin factura, 2026-10 sin CUR, 2026-11 sin factura (agosto en adelante cuenta: contarDesde = 2026-08)
    expect(r.totales.SIN_FACTURA.meses).toBe(3);
    expect(r.totales.SIN_FACTURA.valor).toBe(3000);
    expect(r.totales.SIN_CUR).toMatchObject({ meses: 1, valor: 1000 });
    expect(r.totales.SIN_PAGO.meses).toBe(0);
    expect(r.items[0].detenido).toBe(true);
  });

  it('el filtro de tipo deja fuera las órdenes de otro tipo', async () => {
    const { service } = armar();
    expect((await service.pendientes(1, { tipo: 'PRIVADA' })).items).toHaveLength(0);
  });
});

describe('CPCobrosService.revisarAvisos', () => {
  it('cada paso avisa a UNA sola área y un mes no se avisa dos veces', async () => {
    const { service, notificaciones, e } = armar({ facturas: [factura('2026-10')] });
    const r1 = await service.revisarAvisos(1);
    const porArea = new Map<number, string[]>();
    for (const [n] of notificaciones.create.mock.calls as any[]) {
      porArea.set(n.userId, [...(porArea.get(n.userId) ?? []), n.title]);
    }
    // Contabilidad (11, 12): meses sin factura. Contratación Pública (21): la factura sin CUR.
    expect(porArea.get(11)).toHaveLength(1);
    expect(porArea.get(11)![0]).toMatch(/sin factura/);
    expect(porArea.get(21)).toEqual(['Una factura de orden pública sin CUR']);
    expect(r1.avisos.map((a) => a.area).sort()).toEqual(['CONTABILIDAD', 'CONTRATACION_PUBLICA']);
    expect(e.avisos.length).toBeGreaterThan(0);

    notificaciones.create.mockClear();
    await service.revisarAvisos(1);
    expect(notificaciones.create).not.toHaveBeenCalled();
  });

  it('simular no envía ni marca nada', async () => {
    const { service, notificaciones, e } = armar();
    const r = await service.revisarAvisos(1, { simular: true });
    expect(r.simulado).toBe(true);
    expect(notificaciones.create).not.toHaveBeenCalled();
    expect(e.avisos).toHaveLength(0);
  });

  it('sin nadie con permiso de escribir, no marca el mes como avisado', async () => {
    const { service, permisos, e } = armar();
    permisos.getCompanyUserIdsWithWriteAccess.mockResolvedValue([]);
    await service.revisarAvisos(1);
    expect(e.avisos).toHaveLength(0);
  });
});

describe('CPCobrosService.guardarCur', () => {
  it('exige número, y no acepta una fecha futura o mal escrita', async () => {
    const { service } = armar();
    await expect(service.guardarCur(user, 7, '2026-10', { numero: '', fecha: '2026-11-02' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.guardarCur(user, 7, '2026-10', { numero: 'C-1', fecha: 'ayer' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.guardarCur(user, 7, '2026-10', { numero: 'C-1', fecha: '2027-01-01' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('un mes que no es de la orden se rechaza', async () => {
    const { service } = armar();
    await expect(service.guardarCur(user, 7, '2026-05', { numero: 'C-1', fecha: '2026-11-02' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.guardarCur(user, 7, '2027-03', { numero: 'C-1', fecha: '2026-11-02' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('guarda el CUR y lo deja confirmado (no «por confirmar»)', async () => {
    const { service, e } = armar();
    await service.guardarCur(user, 7, '2026-10', { numero: 'C-1', fecha: '2026-11-02' });
    const insert = e.ejecutadas.find((x) => x.sql.includes('INSERT INTO "CPCobroMes"'))!;
    expect(insert.args).toEqual([7, '2026-10', 1, 'C-1', '2026-11-02', 1, false]);
  });

  it('un CUR sin fecha se guarda «por confirmar»', async () => {
    const { service, e } = armar();
    await service.guardarCur(user, 7, '2026-10', { numero: 'C-1' });
    const insert = e.ejecutadas.find((x) => x.sql.includes('INSERT INTO "CPCobroMes"'))!;
    expect(insert.args).toEqual([7, '2026-10', 1, 'C-1', null, 1, true]);
  });
});

describe('CUR por confirmar (sin número o sin fecha)', () => {
  const curSinFecha = { contratoId: 7, mes: '2026-10', curNumero: 'C-9', curFecha: null, porConfirmar: false };

  it('un CUR sin fecha cuenta como por confirmar aunque la marca no esté puesta', async () => {
    const { service } = armar({ facturas: [factura('2026-10')], curs: [curSinFecha] });
    const r = await service.cobrosDeOrden(user, 7);
    expect(r.meses.find((m) => m.mes === '2026-10')!.cur).toEqual({ numero: 'C-9', fecha: null, porConfirmar: true });
  });

  it('aparece como aviso aparte para Contratación Pública, sin sumar dinero', async () => {
    const { service } = armar({ facturas: [factura('2026-10')], curs: [curSinFecha] });
    const r = await service.pendientes(1, {}, '2026-12-17');
    const pc = r.items.filter((i) => i.paso === 'CUR_POR_CONFIRMAR');
    expect(pc).toHaveLength(1);
    expect(pc[0]).toMatchObject({ mes: '2026-10', area: 'CONTRATACION_PUBLICA', detenido: true, valor: 0 });
    expect(r.totales.CUR_POR_CONFIRMAR).toMatchObject({ meses: 1, detenidos: 1, valor: 0 });
  });

  it('avisa a Contratación Pública (y solo a ella) una vez', async () => {
    const { service, notificaciones } = armar({ facturas: [factura('2026-10')], curs: [curSinFecha] });
    await service.revisarAvisos(1);
    const titulos = (notificaciones.create.mock.calls as any[]).filter(([n]) => n.userId === 21).map(([n]) => n.title);
    expect(titulos).toContain('Un CUR por confirmar');
    expect((notificaciones.create.mock.calls as any[]).filter(([n]) => [11, 12].includes(n.userId)).map(([n]) => n.title)).not.toContain('Un CUR por confirmar');
    notificaciones.create.mockClear();
    await service.revisarAvisos(1);
    expect(notificaciones.create).not.toHaveBeenCalled();
  });

  it('Contabilidad (Por cobrar a entidades) no ve el CUR por confirmar', async () => {
    const { service } = armar({ facturas: [factura('2026-10')], curs: [curSinFecha] });
    const r = await service.porCobrarEntidades(user);
    expect(r.entidades.flatMap((e) => e.items).some((i) => i.paso === 'CUR_POR_CONFIRMAR')).toBe(false);
    expect(Object.keys(r.totales)).toEqual(['SIN_FACTURA', 'SIN_CUR', 'SIN_PAGO']);
  });
});

describe('órdenes sin meses', () => {
  it('una orden sin fechas reales no rompe la ficha ni los totales', async () => {
    const { service, prisma } = armar();
    const base = prisma.$queryRawUnsafe.getMockImplementation()!;
    prisma.$queryRawUnsafe.mockImplementation(async (sql: string, ...a: unknown[]) => (sql.includes('FROM "CPContrato" c') && sql.includes('"CPContratoEconomia"') ? [{ ...ORDEN, numero: 'POR COMPLETAR 1' }] : base(sql, ...a)));
    const r = await service.cobrosDeOrden(user, 7);
    expect(r.meses).toEqual([]);
    expect(r.aviso).toBeTruthy();
    expect((await service.pendientes(1, {}, '2026-12-17')).items).toEqual([]);
  });

  it('una orden que no existe responde «no encontrada», no un error interno', async () => {
    const { service, prisma } = armar();
    const base = prisma.$queryRawUnsafe.getMockImplementation()!;
    prisma.$queryRawUnsafe.mockImplementation(async (sql: string, ...a: unknown[]) => (sql.includes('FROM "CPContrato" c') && sql.includes('"CPContratoEconomia"') ? [] : base(sql, ...a)));
    await expect(service.cobrosDeOrden(user, 99)).rejects.toThrow('Orden no encontrada');
  });
});

describe('CPCobrosService.sugerirOrdenes', () => {
  it('reconoce la entidad por RUC y propone el primer mes sin factura', async () => {
    const { service, prisma } = armar({ facturas: [] });
    const base = prisma.$queryRawUnsafe.getMockImplementation()!;
    prisma.$queryRawUnsafe.mockImplementation(async (sql: string, ...a: unknown[]) => {
      if (sql.includes('FROM "CPEntidadPublica"')) return [{ id: 3, nombre: 'Dirección Provincial de Salud', ruc: '1760001550001' }, { id: 4, nombre: 'Otra', ruc: null }];
      if (sql.includes('"cpContratoId", "cpMes", numero')) return [{ cpContratoId: 7, cpMes: '2026-08', numero: '001-900-000000001' }];
      return base(sql, ...a);
    });
    const r = await service.sugerirOrdenes(user, { identificacion: '1760001550001' });
    expect(r.ordenes).toHaveLength(1);
    expect(r.ordenes[0].sugerido).toBe('2026-09');
    expect(r.ordenes[0].meses[0].facturaNumero).toBe('001-900-000000001');
  });

  it('un cliente que no es entidad no trae órdenes', async () => {
    const { service, prisma } = armar();
    const base = prisma.$queryRawUnsafe.getMockImplementation()!;
    prisma.$queryRawUnsafe.mockImplementation(async (sql: string, ...a: unknown[]) => (sql.includes('FROM "CPEntidadPublica"') ? [{ id: 3, nombre: 'Salud', ruc: '1760001550001' }] : base(sql, ...a)));
    expect((await service.sugerirOrdenes(user, { identificacion: '0999999999001', nombre: 'Empresa privada' })).ordenes).toEqual([]);
  });
});

describe('convertirCurAntiguo', () => {
  function bd(hecha: boolean, economia = true) {
    const inserts: unknown[][] = [];
    return {
      inserts,
      prisma: {
        $queryRawUnsafe: jest.fn(async (sql: string) => {
          if (sql.includes('to_regclass')) return [{ existe: economia }];
          if (sql.includes('"MigracionDatos"')) return [{ hecha }];
          if (sql.includes('FROM "CPContratoEconomia" x')) return [{ contratoId: 7, companyId: 1, curDevengado: 3 }];
          return [ORDEN];
        }),
        $executeRawUnsafe: jest.fn(async (sql: string, ...a: unknown[]) => {
          if (sql.includes('INSERT INTO "CPCobroMes"')) inserts.push(a);
          return 1;
        }),
      },
    };
  }

  it('crea los primeros N meses «por confirmar», sin número ni fecha', async () => {
    const { prisma, inserts } = bd(false);
    expect(await convertirCurAntiguo(prisma as never)).toBe(3);
    expect(inserts.map((a) => a[1])).toEqual(['2026-08', '2026-09', '2026-10']);
    expect(prisma.$executeRawUnsafe.mock.calls.some((c: any[]) => String(c[0]).includes('"porConfirmar") VALUES ($1, $2, $3, true)'))).toBe(true);
    expect(prisma.$executeRawUnsafe.mock.calls.some((c: any[]) => String(c[0]).includes('INSERT INTO "MigracionDatos"'))).toBe(true);
  });

  it('solo corre una vez', async () => {
    const { prisma, inserts } = bd(true);
    expect(await convertirCurAntiguo(prisma as never)).toBe(0);
    expect(inserts).toHaveLength(0);
  });

  it('si la tabla de datos de la orden aún no existe, no marca nada', async () => {
    const { prisma } = bd(false, false);
    expect(await convertirCurAntiguo(prisma as never)).toBe(0);
    expect(prisma.$executeRawUnsafe.mock.calls.some((c: any[]) => String(c[0]).includes('INSERT INTO "MigracionDatos"'))).toBe(false);
  });
});
