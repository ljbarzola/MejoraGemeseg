import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ContabilidadService } from './contabilidad.service';
import { EmisoresService } from './emisores.service';
import ExcelJS from 'exceljs';
import { NominaPdfService } from './nomina-pdf.service';
import { generarExcelNomina } from './nomina-excel.util';
import { PrismaService } from '../../prisma/prisma.service';
import { diaEcuador, tarifaVigente } from './tarifas.util';

function makeCustodia(overrides: Partial<any> = {}) {
  return {
    id: 1,
    numeroGuia: 'G-001',
    tipoCustodia: 'HACIENDA',
    estado: 'LLEGO',
    choferName: 'Juan Chofer',
    choferCedula: '1111111111',
    custodio1Name: 'Ana Custodio',
    custodio1Cedula: '2222222222',
    custodio2Name: 'Luis Custodio',
    custodio2Cedula: '3333333333',
    cliente: 'Cliente X',
    placa: 'ABC-123',
    direccionSalida: 'Origen',
    direccionLlegada: 'Destino',
    fechaHoraSalida: new Date('2026-08-01T15:00:00Z'),
    fechaHoraLlegada: new Date('2026-08-01T19:00:00Z'),
    createdAt: new Date('2026-08-01T14:00:00Z'),
    companyId: 1,
    ...overrides,
  };
}

const TARIFAS_2020 = [
  { tipo: 'HACIENDA', valorPorPersona: 20, vigenteDesde: '2020-01-01' },
  { tipo: 'PUERTO', valorPorPersona: 10, vigenteDesde: '2020-01-01' },
  { tipo: 'VIP', valorPorPersona: 23, vigenteDesde: '2020-01-01' },
];

describe('tarifas.util', () => {
  it('usa la tarifa vigente el día del viaje, no la más nueva', () => {
    const tarifas = [
      ...TARIFAS_2020,
      { tipo: 'HACIENDA', valorPorPersona: 25, vigenteDesde: '2026-09-01' },
    ];
    expect(tarifaVigente(tarifas, 'HACIENDA', '2026-08-31')).toBe(20);
    expect(tarifaVigente(tarifas, 'HACIENDA', '2026-09-01')).toBe(25);
  });

  it('sin tarifa que cubra la fecha devuelve null (no cero)', () => {
    expect(tarifaVigente(TARIFAS_2020, 'HACIENDA', '2019-12-31')).toBeNull();
    expect(tarifaVigente([], 'VIP', '2026-08-01')).toBeNull();
  });

  it('el día de Ecuador es UTC-5', () => {
    expect(diaEcuador(new Date('2026-08-02T03:00:00Z'))).toBe('2026-08-01');
  });
});

describe('ContabilidadService', () => {
  let service: ContabilidadService;
  let prisma: {
    custodia: { findMany: jest.Mock; findFirst: jest.Mock };
    employeeDriveFolder: { findMany: jest.Mock; findFirst: jest.Mock };
    $queryRaw: jest.Mock;
    $executeRaw: jest.Mock;
  };
  // Filas de «ContabAjusteCustodia» que devuelve la base simulada (cada prueba pone las suyas).
  let ajustes: any[];
  // Filas de «ContabPagoCustodia» (pagos registrados como pagados).
  let pagados: any[];
  // Empresas emisoras de la cuenta (Gemeseg, Megamont y Adasmeg) y el servicio de empresas simulado.
  const EMISORES = [
    { id: 1, nombre: 'Gemeseg', activo: true },
    { id: 2, nombre: 'Megamont', activo: true },
    { id: 3, nombre: 'Adasmeg', activo: false },
  ];
  let emisores: { exigir: jest.Mock; basicos: jest.Mock; sugeridasDeViajes: jest.Mock };
  // Empresa sugerida por viaje (id del viaje → id de la empresa); lo que no está aquí es «Por asignar».
  let sugeridas: Record<number, number | null>;

  beforeEach(() => {
    ajustes = [];
    pagados = [];
    sugeridas = {};
    // Misma regla del servicio real: obligatoria, de la cuenta (1 y 2 y 3 existen; el 99 es de otra cuenta) y activa.
    emisores = {
      exigir: jest.fn(async (_companyId: number, id: unknown) => {
        if (id === undefined || id === null || id === '') throw new BadRequestException('Elige la empresa.');
        const e = EMISORES.find((x) => x.id === Number(id));
        if (!e) throw new BadRequestException('La empresa elegida no existe en tu cuenta.');
        if (!e.activo) throw new BadRequestException('La empresa está desactivada.');
        return e;
      }),
      basicos: jest.fn(async () => EMISORES.map((e) => ({ ...e, pilar: null, esPrincipal: e.id === 1 }))),
      sugeridasDeViajes: jest.fn(async (_companyId: number, viajes: { id: number }[]) => new Map(viajes.map((v) => [v.id, sugeridas[v.id] ?? null]))),
    };
    prisma = {
      custodia: { findMany: jest.fn(), findFirst: jest.fn() },
      employeeDriveFolder: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      // Una sola función atiende todas las consultas crudas: según la tabla que nombra la consulta devuelve ajustes o tarifas.
      $queryRaw: jest.fn().mockImplementation((strings: TemplateStringsArray) => {
        const sql = strings.join('');
        if (sql.includes('ContabAjusteCustodia')) return Promise.resolve(ajustes);
        if (sql.includes('ContabPagoCustodia')) return Promise.resolve(pagados);
        if (sql.includes('ContabEmisor')) return Promise.resolve(EMISORES);
        return Promise.resolve(TARIFAS_2020);
      }),
      $executeRaw: jest.fn().mockResolvedValue(1),
    };
    service = new ContabilidadService(prisma as unknown as PrismaService, emisores as unknown as EmisoresService);
  });

  describe('getNomina', () => {
    it('solo paga custodias LLEGÓ, con la tarifa completa por persona', async () => {
      prisma.custodia.findMany.mockResolvedValue([
        makeCustodia({ id: 1, tipoCustodia: 'HACIENDA' }),
      ]);
      const nomina = await service.getNomina(1, '2026-08-01', '2026-08-31');

      expect(prisma.custodia.findMany.mock.calls[0][0].where.estado).toBe('LLEGO');
      expect(nomina.resumen.total_custodias).toBe(1);
      expect(nomina.resumen.total_pagado).toBe(60); // 3 personas x $20 (HACIENDA)
      expect(nomina.empleados).toHaveLength(3);
      expect(nomina.empleados.every((e) => e.total_usd === 20)).toBe(true);
    });

    it('suma dos veces a la misma persona si aparece en dos roles del viaje', async () => {
      prisma.custodia.findMany.mockResolvedValue([
        makeCustodia({
          tipoCustodia: 'VIP',
          choferCedula: '1111111111',
          custodio1Cedula: '1111111111',
          custodio1Name: 'Juan Chofer',
        }),
      ]);
      const nomina = await service.getNomina(1, '2026-08-01', '2026-08-31');
      const juan = nomina.empleados.find((e) => e.cedula === '1111111111');
      expect(juan?.total_viajes).toBe(2);
      expect(juan?.total_usd).toBe(46); // 2 x $23 (VIP)
    });

    it('un tipo sin tarifa se cuenta pero paga 0 y se avisa', async () => {
      prisma.$queryRaw.mockResolvedValue([
        { tipo: 'PUERTO', valorPorPersona: 10, vigenteDesde: '2020-01-01' },
      ]);
      prisma.custodia.findMany.mockResolvedValue([
        makeCustodia({ tipoCustodia: 'HACIENDA' }),
      ]);
      const nomina = await service.getNomina(1, '2026-08-01', '2026-08-31');
      expect(nomina.resumen.total_pagado).toBe(0);
      expect(nomina.resumen.viajes_sin_tarifa).toBe(1);
      expect(nomina.resumen.tipos_sin_tarifa).toEqual(['HACIENDA']);
    });

    it('la matriz cronológica tiene columna y suma para toda persona con viajes, esté o no en el padrón', async () => {
      // El padrón de custodios está vacío: antes, nadie tenía columna.
      prisma.custodia.findMany.mockResolvedValue([
        makeCustodia({ id: 1, tipoCustodia: 'HACIENDA' }),
        makeCustodia({ id: 2, numeroGuia: 'G-002', tipoCustodia: 'PUERTO' }),
      ]);
      const nomina = await service.getNomina(1, '2026-08-01', '2026-08-31');

      expect([...nomina.matriz.columnas_trabajadores].sort()).toEqual(
        ['Ana Custodio', 'Juan Chofer', 'Luis Custodio'],
      );
      expect(nomina.matriz.totales_por_trabajador['Juan Chofer']).toBe(30); // $20 + $10
      expect(nomina.matriz.gran_total).toBe(90); // 3 personas x ($20 + $10)
      expect(nomina.matriz.filas[0].celdas['Ana Custodio'].monto).toBe(20);
    });

    it('rechaza un período sin fechas', async () => {
      await expect(service.getNomina(1, '', '')).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('getPagos', () => {
    it('da una fila por persona y viaje, de todos los viajes que llegaron, con la tarifa del día', async () => {
      prisma.custodia.findMany.mockResolvedValue([
        makeCustodia({ id: 1, tipoCustodia: 'HACIENDA' }),
        makeCustodia({ id: 2, numeroGuia: 'G-002', tipoCustodia: 'PUERTO' }),
      ]);
      const { pagos } = await service.getPagos(1);

      expect(prisma.custodia.findMany.mock.calls[0][0].where.estado).toBe('LLEGO');
      expect(pagos).toHaveLength(6); // 2 viajes x 3 personas
      expect(pagos.filter((p) => p.numeroGuia === 'G-001').every((p) => p.monto === 20)).toBe(true);
      expect(pagos.filter((p) => p.numeroGuia === 'G-002').every((p) => p.monto === 10)).toBe(true);
      expect(pagos.map((p) => p.rol)).toEqual(expect.arrayContaining(['Chofer', 'Custodio 1', 'Custodio 2']));
    });

    it('el custodio 3 y el 4 cobran como custodios, pero solo si el viaje los tiene con nombre', async () => {
      prisma.custodia.findMany.mockResolvedValue([
        makeCustodia({
          id: 1,
          custodio3Name: 'Eva Tercera',
          custodio3Cedula: '4444444444',
          custodio4Name: 'Raúl Cuarto',
          custodio4Cedula: '',
        }),
        makeCustodia({ id: 2, numeroGuia: 'G-002', custodio3Name: '', custodio4Name: '' }),
      ]);
      const { pagos } = await service.getPagos(1);
      expect(pagos.filter((p) => p.numeroGuia === 'G-001')).toHaveLength(5);
      expect(pagos.filter((p) => p.numeroGuia === 'G-002')).toHaveLength(3);
      const c4 = pagos.find((p) => p.rol === 'Custodio 4')!;
      expect(c4).toMatchObject({ persona: 'Raúl Cuarto', monto: 20 });
    });

    it('marca sin tarifa (y paga 0) el viaje cuyo tipo no tiene tarifa ese día', async () => {
      prisma.$queryRaw.mockResolvedValue([]);
      prisma.custodia.findMany.mockResolvedValue([makeCustodia()]);
      const { pagos } = await service.getPagos(1);
      expect(pagos.every((p) => p.sinTarifa && p.monto === 0)).toBe(true);
    });
  });

  describe('getDashboard', () => {
    it('totaliza solo las finalizadas, por 3 personas', async () => {
      prisma.custodia.findMany.mockResolvedValue([
        makeCustodia({ id: 1, tipoCustodia: 'HACIENDA' }),
      ]);
      const d = await service.getDashboard(1, '2026-08');
      expect(d.kpis.viajes_finalizados).toBe(1);
      expect(d.kpis.total_nomina_usd).toBe(60);
      expect(d.por_tipo.find((t) => t.tipo === 'HACIENDA')?.total_costo).toBe(60);
    });
  });

  describe('ajustes (extras y descuentos)', () => {
    const ajuste = (o: Partial<any> = {}) => ({
      id: 1, tipo: 'EXTRA', cedula: '1111111111', persona: 'Juan Chofer', fecha: '2026-08-01',
      monto: 5, concepto: 'Espera extra', custodiaId: null, numeroGuia: null, ...o,
    });

    it('el extra y el descuento se suman al neto del rol de pago, aunque no sean de un viaje', async () => {
      prisma.custodia.findMany.mockResolvedValue([makeCustodia()]);
      ajustes = [
        ajuste({ id: 1, tipo: 'EXTRA', monto: 5 }),
        ajuste({ id: 2, tipo: 'DESCUENTO', monto: 2, concepto: 'Uniforme' }),
      ];
      const nomina = await service.getNomina(1, '2026-08-01', '2026-08-31');
      const juan = nomina.empleados.find((e) => e.cedula === '1111111111');
      expect(juan?.subtotal_viajes_usd).toBe(20);
      expect(juan?.ajustes_usd).toBe(3);
      expect(juan?.total_usd).toBe(23);
      expect(nomina.resumen.total_pagado).toBe(63); // 3 x $20 + (5 - 2)
    });

    it('una persona con solo un descuento y sin viajes aparece en el rol del período', async () => {
      prisma.custodia.findMany.mockResolvedValue([]);
      ajustes = [ajuste({ tipo: 'DESCUENTO', cedula: '9999999999', persona: 'Pedro Libre', monto: 10 })];
      const nomina = await service.getNomina(1, '2026-08-01', '2026-08-31');
      const pedro = nomina.empleados.find((e) => e.cedula === '9999999999');
      expect(pedro?.total_viajes).toBe(0);
      expect(pedro?.total_usd).toBe(-10);
    });

    it('la matriz cronológica muestra lo que cobra cada persona con sus ajustes y cuadra con el resumen', async () => {
      prisma.custodia.findMany.mockResolvedValue([makeCustodia({ id: 7 })]);
      ajustes = [
        ajuste({ id: 1, custodiaId: 7, numeroGuia: 'G-001', cedula: '2222222222', persona: 'Ana Custodio', monto: 10 }),
        ajuste({ id: 2, tipo: 'DESCUENTO', custodiaId: 7, numeroGuia: 'G-001', monto: 5 }),
        ajuste({ id: 3, cedula: '3333333333', persona: 'Luis Custodio', monto: 4 }), // no es de un viaje
        ajuste({ id: 4, tipo: 'DESCUENTO', cedula: '9999999999', persona: 'Pedro Libre', monto: 3 }), // sin viajes
      ];
      const nomina = await service.getNomina(1, '2026-08-01', '2026-08-31');
      const celdas = nomina.matriz.filas[0].celdas;
      expect(celdas['Ana Custodio']).toEqual(expect.objectContaining({ monto: 20, ajuste: 10, total: 30 }));
      expect(celdas['Juan Chofer']).toEqual(expect.objectContaining({ monto: 20, ajuste: -5, total: 15 }));
      expect(celdas['Luis Custodio'].total).toBe(20);
      expect(nomina.matriz.ajustes_sueltos).toEqual({ 'Luis Custodio': 4, 'Pedro Libre': -3 });
      for (const e of nomina.empleados) expect(nomina.matriz.totales_por_trabajador[e.nombre]).toBe(e.total_usd);
      expect(nomina.matriz.gran_total).toBe(nomina.resumen.total_pagado); // 60 + 10 - 5 + 4 - 3
      expect(nomina.matriz.gran_total).toBe(66);
    });

    it('el ajuste ligado a un viaje sale en la fila de esa persona en ese viaje', async () => {
      prisma.custodia.findMany.mockResolvedValue([makeCustodia({ id: 7 })]);
      ajustes = [ajuste({ custodiaId: 7, numeroGuia: 'G-001', monto: 5 })];
      const { pagos } = await service.getPagos(1);
      const juan = pagos.find((p) => p.cedula === '1111111111')!;
      expect(juan.monto).toBe(20);
      expect(juan.ajuste).toBe(5);
      expect(juan.total).toBe(25);
      expect(pagos.filter((p) => p.cedula !== '1111111111').every((p) => p.ajuste === 0)).toBe(true);
    });

    it('el dashboard suma los ajustes del mes al total, pero el promedio por viaje usa solo los viajes', async () => {
      prisma.custodia.findMany.mockResolvedValue([makeCustodia()]);
      ajustes = [ajuste({ tipo: 'DESCUENTO', monto: 10 })];
      const d = await service.getDashboard(1, '2026-08');
      expect(d.kpis.total_nomina_usd).toBe(50); // 60 - 10
      expect(d.kpis.ajustes_usd).toBe(-10);
      expect(d.kpis.promedio_por_viaje).toBe(60);
    });

    it('rechaza tipo, monto, motivo y persona inválidos sin tocar la base', async () => {
      const base = { tipo: 'EXTRA', persona: 'Juan', monto: 5, concepto: 'Motivo', fecha: '2026-08-01' };
      for (const malo of [
        { ...base, tipo: 'OTRO' },
        { ...base, monto: 0 },
        { ...base, concepto: '  ' },
        { ...base, persona: '' },
        { ...base, fecha: undefined },
      ]) {
        await expect(service.crearAjuste(1, 9, malo as any)).rejects.toBeInstanceOf(BadRequestException);
      }
      expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });

    it('no deja ligar el ajuste a un viaje en el que la persona no participó', async () => {
      prisma.custodia.findFirst.mockResolvedValue(makeCustodia({ id: 7 }));
      await expect(
        service.crearAjuste(1, 9, {
          tipo: 'EXTRA', persona: 'Otra Persona', cedula: '5555555555', monto: 5, concepto: 'Extra', custodiaId: 7,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });

    it('un ajuste de un viaje toma el día de ese viaje', async () => {
      prisma.custodia.findFirst.mockResolvedValue(makeCustodia({ id: 7 })); // salió 2026-08-01 10:00 Ecuador
      await service.crearAjuste(1, 9, {
        tipo: 'EXTRA', persona: 'Juan Chofer', cedula: '1111111111', monto: 5, concepto: 'Extra',
        custodiaId: 7, fecha: '2030-01-01', emisorId: 1,
      });
      expect(prisma.$executeRaw).toHaveBeenCalled();
      const valores = prisma.$executeRaw.mock.calls[0].slice(1);
      expect(valores).toContain('2026-08-01');
      expect(valores).not.toContain('2030-01-01');
    });

    it('editar o quitar un ajuste que no es de la empresa avisa que no existe', async () => {
      ajustes = [];
      await expect(
        service.actualizarAjuste(1, 5, { tipo: 'EXTRA', persona: 'Juan', monto: 5, concepto: 'x', fecha: '2026-08-01' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      prisma.$executeRaw.mockResolvedValue(0);
      await expect(service.eliminarAjuste(1, 5)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('pagos registrados (pagado / deshacer)', () => {
    it('registra el pago congelando tarifa, ajuste y total, y se salta el que ya estaba pagado', async () => {
      prisma.custodia.findMany.mockResolvedValue([makeCustodia({ id: 7 })]);
      // registrarPagos escribe dentro de una transacción: el cliente de la transacción es el mismo mock.
      (prisma as unknown as { $transaction: jest.Mock }).$transaction = jest.fn((fn: (tx: unknown) => unknown) => fn(prisma));
      pagados = [{ id: 1, custodiaId: 7, rol: 'Chofer', monto: 20, ajuste: 0, total: 20, pagadoEn: '2026-08-02', referencia: null }];
      const r = await service.registrarPagos(1, 9, {
        items: [{ custodiaId: 7, rol: 'Chofer' }, { custodiaId: 7, rol: 'Custodio 1' }],
        fecha: '2026-08-03',
        referencia: ' Transf. 123 ',
        emisorId: 2,
      });
      expect(r).toEqual({ registrados: 1, yaPagados: 1 });
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
      const valores = prisma.$executeRaw.mock.calls[0].slice(1);
      // El pago queda a nombre de la empresa elegida (Megamont, id 2).
      expect(valores).toEqual(expect.arrayContaining([7, 'Custodio 1', 20, '2026-08-03', 'Transf. 123', 2]));
    });

    it('el pago registrado se ve con lo que se congeló aunque la tarifa de hoy sea otra', async () => {
      prisma.custodia.findMany.mockResolvedValue([makeCustodia({ id: 7 })]);
      pagados = [{ id: 4, custodiaId: 7, rol: 'Chofer', monto: 15, ajuste: 2, total: 17, pagadoEn: '2026-08-02', referencia: 'T-9' }];
      const { pagos } = await service.getPagos(1);
      const chofer = pagos.find((p) => p.rol === 'Chofer')!;
      expect(chofer).toEqual(expect.objectContaining({ pagado: true, monto: 15, ajuste: 2, total: 17, pagoId: 4, referencia: 'T-9' }));
      const custodio = pagos.find((p) => p.rol === 'Custodio 1')!;
      expect(custodio).toEqual(expect.objectContaining({ pagado: false, monto: 20, total: 20, pagoId: null }));
    });

    it('rechaza fecha futura, lista vacía, un pago que no existe y un viaje sin tarifa', async () => {
      prisma.custodia.findMany.mockResolvedValue([makeCustodia({ id: 7 })]);
      await expect(service.registrarPagos(1, 9, { items: [], emisorId: 1 })).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.registrarPagos(1, 9, { items: [{ custodiaId: 7, rol: 'Chofer' }], fecha: '2999-01-01', emisorId: 1 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.registrarPagos(1, 9, { items: [{ custodiaId: 99, rol: 'Chofer' }], emisorId: 1 }),
      ).rejects.toBeInstanceOf(BadRequestException);

      prisma.$queryRaw.mockImplementation(() => Promise.resolve([]));
      await expect(
        service.registrarPagos(1, 9, { items: [{ custodiaId: 7, rol: 'Chofer' }], emisorId: 1 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });

    it('deshacer exige ids y avisa si no existen', async () => {
      (prisma as unknown as { $transaction: jest.Mock }).$transaction = jest.fn((fn: (tx: unknown) => unknown) => fn(prisma));
      await expect(service.deshacerPagos(1, [])).rejects.toBeInstanceOf(BadRequestException);
      prisma.$executeRaw.mockResolvedValue(0);
      await expect(service.deshacerPagos(1, [5])).rejects.toBeInstanceOf(NotFoundException);
      prisma.$executeRaw.mockResolvedValue(2);
      await expect(service.deshacerPagos(1, [5, 6])).resolves.toEqual({ deshechos: 2 });
    });

    it('editar el pago pide un día válido y no futuro', async () => {
      await expect(service.editarPagoRegistrado(1, 5, { fecha: '' })).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.editarPagoRegistrado(1, 5, { fecha: '2999-01-01' })).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.editarPagoRegistrado(1, 5, { fecha: '2026-08-02', referencia: 'x' })).resolves.toEqual({ ok: true });
    });

    it('no se puede crear, cambiar ni quitar un ajuste ligado a un pago ya registrado', async () => {
      prisma.custodia.findFirst.mockResolvedValue(makeCustodia({ id: 7 }));
      const dto = { tipo: 'EXTRA', persona: 'Juan Chofer', cedula: '1111111111', monto: 5, concepto: 'Extra', custodiaId: 7 };
      // Con el pago registrado, la consulta de «pagos registrados» devuelve la fila.
      pagados = [{ id: 1 }];
      await expect(service.crearAjuste(1, 9, dto)).rejects.toBeInstanceOf(BadRequestException);
      ajustes = [{ id: 3, custodiaId: 7, cedula: '1111111111', persona: 'Juan Chofer', tipo: 'EXTRA', monto: 5 }];
      await expect(service.actualizarAjuste(1, 3, dto)).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.eliminarAjuste(1, 3)).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });
  });

  describe('contabilidad por empresa (emisor)', () => {
    const pagoReg = (custodiaId: number, rol: string, emisorId: number, o: Partial<any> = {}) => ({
      id: custodiaId * 10, custodiaId, rol, monto: 20, ajuste: 0, total: 20, pagadoEn: '2026-08-02', referencia: null,
      emisorId, emisorNombre: EMISORES.find((e) => e.id === emisorId)?.nombre ?? null, ...o,
    });
    const ROLES = ['Chofer', 'Custodio 1', 'Custodio 2'];
    /** Viaje 1 pagado por Gemeseg (1), viaje 2 pagado por Megamont (2) y viaje 3 todavía sin pagar. */
    const escenario = () => {
      prisma.custodia.findMany.mockResolvedValue([
        makeCustodia({ id: 1, numeroGuia: 'G-001' }),
        makeCustodia({ id: 2, numeroGuia: 'G-002' }),
        makeCustodia({ id: 3, numeroGuia: 'G-003' }),
      ]);
      pagados = [...ROLES.map((r) => pagoReg(1, r, 1)), ...ROLES.map((r) => pagoReg(2, r, 2))];
    };

    it('registrar guarda la empresa elegida en cada pago del lote', async () => {
      prisma.custodia.findMany.mockResolvedValue([makeCustodia({ id: 7 })]);
      (prisma as unknown as { $transaction: jest.Mock }).$transaction = jest.fn((fn: (tx: unknown) => unknown) => fn(prisma));
      const r = await service.registrarPagos(1, 9, { items: ROLES.map((rol) => ({ custodiaId: 7, rol })), emisorId: 2 });
      expect(r.registrados).toBe(3);
      expect(emisores.exigir).toHaveBeenCalledWith(1, 2, expect.any(String));
      for (const llamada of prisma.$executeRaw.mock.calls) expect(llamada.slice(1)).toContain(2);
    });

    it('registrar rechaza una empresa ajena, desactivada o ausente, sin escribir nada', async () => {
      prisma.custodia.findMany.mockResolvedValue([makeCustodia({ id: 7 })]);
      const items = [{ custodiaId: 7, rol: 'Chofer' }];
      for (const emisorId of [99, 3, undefined, null]) {
        await expect(service.registrarPagos(1, 9, { items, emisorId: emisorId as any })).rejects.toBeInstanceOf(BadRequestException);
      }
      expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });

    it('registrar rechaza si un extra o descuento ligado al viaje es de otra empresa (todo o nada)', async () => {
      prisma.custodia.findMany.mockResolvedValue([makeCustodia({ id: 7 })]);
      ajustes = [{ id: 3, custodiaId: 7, cedula: '1111111111', persona: 'Juan Chofer', tipo: 'EXTRA', monto: 5, concepto: 'x', fecha: '2026-08-01', numeroGuia: 'G-001', emisorId: 1, emisorNombre: 'Gemeseg' }];
      await expect(
        service.registrarPagos(1, 9, { items: ROLES.map((rol) => ({ custodiaId: 7, rol })), emisorId: 2 }),
      ).rejects.toThrow(/Gemeseg/);
      expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });

    it('un ajuste nuevo exige empresa válida y la guarda; no se acepta una ajena o desactivada', async () => {
      const dto = { tipo: 'EXTRA', persona: 'Pedro', cedula: '9999999999', monto: 5, concepto: 'Extra', fecha: '2026-08-01' };
      await service.crearAjuste(1, 9, { ...dto, emisorId: 2 });
      expect(prisma.$executeRaw.mock.calls[0].slice(1)).toContain(2);
      prisma.$executeRaw.mockClear();
      for (const emisorId of [99, 3, undefined]) {
        await expect(service.crearAjuste(1, 9, { ...dto, emisorId: emisorId as any })).rejects.toBeInstanceOf(BadRequestException);
      }
      expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });

    it('al editar un ajuste sin mandar la empresa se conserva la que tenía', async () => {
      prisma.$queryRaw.mockImplementation((strings: TemplateStringsArray) => {
        const sql = strings.join('');
        if (sql.includes('SELECT "id", "custodiaId", "cedula", "persona", "emisorId"')) return Promise.resolve([{ id: 5, custodiaId: null, cedula: '', persona: 'Pedro', emisorId: 2 }]);
        return Promise.resolve(sql.includes('ContabPagoCustodia') ? [] : TARIFAS_2020);
      });
      await service.actualizarAjuste(1, 5, { tipo: 'EXTRA', persona: 'Pedro', monto: 5, concepto: 'x', fecha: '2026-08-01' });
      expect(emisores.exigir).toHaveBeenCalledWith(1, 2, expect.any(String));
      expect(prisma.$executeRaw.mock.calls[0].slice(1)).toContain(2);
    });

    it('Pagos: lo pagado se filtra por empresa y lo pendiente (sin empresa) se ve siempre', async () => {
      escenario();
      const todas = await service.getPagos(1);
      expect(todas.pagos).toHaveLength(9);
      const soloMega = await service.getPagos(1, [2]);
      // 3 de Megamont + 3 pendientes del viaje 3; los 3 de Gemeseg quedan fuera.
      expect(soloMega.pagos).toHaveLength(6);
      expect(soloMega.pagos.filter((p) => p.pagado).every((p) => p.emisorNombre === 'Megamont')).toBe(true);
      const pendientes = soloMega.pagos.filter((p) => !p.pagado);
      expect(pendientes).toHaveLength(3);
      expect(pendientes.every((p) => p.emisorId === null && p.emisorNombre === null)).toBe(true);
    });

    it('Dashboard: cuenta lo pagado de las empresas marcadas y lo por pagar sin empresa aparte («por asignar»)', async () => {
      escenario();
      const todas = await service.getDashboard(1, '2026-08');
      expect(todas.kpis.viajes_finalizados).toBe(3);
      expect(todas.kpis.total_nomina_usd).toBe(180); // 3 viajes x 3 personas x $20
      expect(todas.kpis.pagado_usd).toBe(120);
      const gem = await service.getDashboard(1, '2026-08', undefined, undefined, {}, [1]);
      // Solo el viaje 1 (Gemeseg): el viaje 3 (sin pagar y sin empresa deducible) NO se mezcla, va aparte.
      expect(gem.kpis.viajes_finalizados).toBe(1);
      expect(gem.kpis.total_nomina_usd).toBe(60);
      expect(gem.kpis.pagado_usd).toBe(60);
      expect(gem.kpis.por_pagar_usd).toBe(0);
      expect(gem.kpis.por_asignar_usd).toBe(60);
      expect(gem.kpis.por_asignar_viajes).toBe(1);
      const mega = await service.getDashboard(1, '2026-08', undefined, undefined, {}, [2]);
      expect(mega.kpis.total_nomina_usd).toBe(60);
      expect(mega.kpis.pagado_usd).toBe(60);
      expect(mega.kpis.por_asignar_usd).toBe(60);
      expect(mega.empresas.texto).toBe('Empresas: Megamont');
      const ambas = await service.getDashboard(1, '2026-08', undefined, undefined, {}, [1, 2, 3]);
      expect(ambas.empresas).toMatchObject({ todas: true, texto: 'Todas las empresas', varias: true });
      expect(ambas.kpis.total_nomina_usd).toBe(180);
      expect(ambas.kpis.por_asignar_usd).toBe(0); // con todas marcadas nada se separa
    });

    it('lo por pagar se asigna a la empresa sugerida por la línea de servicio del cliente', async () => {
      escenario();
      sugeridas = { 3: 1 }; // el cliente del viaje 3 es de la línea de Gemeseg
      const gem = await service.getPagos(1, [1]);
      const pendGem = gem.pagos.filter((p) => !p.pagado);
      expect(pendGem).toHaveLength(3);
      expect(pendGem.every((p) => p.emisorId === 1 && p.emisorNombre === 'Gemeseg' && p.empresaSugerida === true)).toBe(true);
      // Con solo Megamont marcada, lo sugerido para Gemeseg ya no aparece.
      const mega = await service.getPagos(1, [2]);
      expect(mega.pagos.filter((p) => !p.pagado)).toHaveLength(0);
      expect(mega.pagos).toHaveLength(3);
      // Dashboard de Gemeseg: el viaje 1 pagado + el viaje 3 pendiente cuentan juntos y no queda nada por asignar.
      const d = await service.getDashboard(1, '2026-08', undefined, undefined, {}, [1]);
      expect(d.kpis.viajes_finalizados).toBe(2);
      expect(d.kpis.total_nomina_usd).toBe(120);
      expect(d.kpis.por_pagar_usd).toBe(60);
      expect(d.kpis.por_asignar_usd).toBe(0);
      // Y el de Megamont solo ve lo suyo.
      const dm = await service.getDashboard(1, '2026-08', undefined, undefined, {}, [2]);
      expect(dm.kpis.total_nomina_usd).toBe(60);
      expect(dm.kpis.por_pagar_usd).toBe(0);
    });

    it('Dashboard: los extras y descuentos solo cuentan en la empresa a la que pertenecen', async () => {
      prisma.custodia.findMany.mockResolvedValue([makeCustodia({ id: 3 })]);
      ajustes = [
        { id: 1, tipo: 'EXTRA', cedula: '1111111111', persona: 'Juan Chofer', fecha: '2026-08-01', monto: 5, concepto: 'a', custodiaId: null, numeroGuia: null, emisorId: 1, emisorNombre: 'Gemeseg' },
        { id: 2, tipo: 'DESCUENTO', cedula: '1111111111', persona: 'Juan Chofer', fecha: '2026-08-01', monto: 2, concepto: 'b', custodiaId: null, numeroGuia: null, emisorId: 2, emisorNombre: 'Megamont' },
      ];
      const gem = await service.getDashboard(1, '2026-08', undefined, undefined, {}, [1]);
      expect(gem.kpis.ajustes_usd).toBe(5);
      const mega = await service.getDashboard(1, '2026-08', undefined, undefined, {}, [2]);
      expect(mega.kpis.ajustes_usd).toBe(-2);
      const ambas = await service.getDashboard(1, '2026-08', undefined, undefined, {}, [1, 2]);
      expect(ambas.kpis.ajustes_usd).toBe(3);
    });

    it('Ajustes: la lista se filtra por empresa y trae su nombre', async () => {
      ajustes = [
        { id: 1, tipo: 'EXTRA', cedula: '1', persona: 'A', fecha: '2026-08-01', monto: 5, concepto: 'a', custodiaId: null, numeroGuia: null, emisorId: 1, emisorNombre: 'Gemeseg' },
        { id: 2, tipo: 'EXTRA', cedula: '2', persona: 'B', fecha: '2026-08-01', monto: 7, concepto: 'b', custodiaId: null, numeroGuia: null, emisorId: 2, emisorNombre: 'Megamont' },
      ];
      expect((await service.getAjustes(1)).ajustes).toHaveLength(2);
      const solo = (await service.getAjustes(1, [2])).ajustes;
      expect(solo).toHaveLength(1);
      expect(solo[0]).toMatchObject({ id: 2, emisorId: 2, emisorNombre: 'Megamont', firmado: 7 });
    });

    it('Nómina y matriz: filtran por empresa (lo pendiente siempre) y dicen qué empresas abarcan', async () => {
      escenario();
      const nomina = await service.getNomina(1, '2026-08-01', '2026-08-31', [2]);
      expect(nomina.empresas).toMatchObject({ todas: false, varias: false, texto: 'Empresas: Megamont' });
      expect(nomina.resumen.total_custodias).toBe(2); // viaje 2 (Megamont) + viaje 3 (sin pagar)
      expect(nomina.resumen.total_pagado).toBe(120);
      expect(nomina.matriz.filas.map((f: any) => f.numero_guia).sort()).toEqual(['G-002', 'G-003']);
      const detalle = nomina.empleados_detalle.flatMap((e: any) => e.detalle);
      expect(detalle.filter((v: any) => v.empresa === 'Megamont')).toHaveLength(3);
      expect(detalle.filter((v: any) => v.empresa === 'Por asignar')).toHaveLength(3);
      const dos = await service.getNomina(1, '2026-08-01', '2026-08-31', [1, 2]);
      expect(dos.empresas).toMatchObject({ varias: true, texto: 'Empresas: Gemeseg, Megamont' });
      expect(dos.resumen.total_pagado).toBe(180);
    });

    it('el Excel de la nómina dice qué empresas abarca y agrega la columna Empresa solo con más de una marcada', async () => {
      escenario();
      const leer = async (ids: number[]) => {
        const nomina = await service.getNomina(1, '2026-08-01', '2026-08-31', ids);
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load((await generarExcelNomina(nomina, { documento: 'detalle' })) as any);
        return wb.getWorksheet('Detalle')!;
      };
      const una = await leer([2]);
      expect(una.getRow(1).getCell(1).value).toBe('Empresas: Megamont');
      expect(una.getRow(2).values).not.toContain('Empresa');
      const varias = await leer([1, 2]);
      expect(varias.getRow(1).getCell(1).value).toBe('Empresas: Gemeseg, Megamont');
      expect(varias.getRow(2).values).toContain('Empresa');
    });
  });

  describe('PDF de la nómina con empresas', () => {
    it('genera la matriz, el detalle y el rol con las empresas marcadas (una o varias) sin fallar', async () => {
      const custodia = makeCustodia({ id: 1 });
      prisma.custodia.findMany.mockResolvedValue([custodia]);
      pagados = ['Chofer', 'Custodio 1', 'Custodio 2'].map((rol) => ({
        id: 1, custodiaId: 1, rol, monto: 20, ajuste: 0, total: 20, pagadoEn: '2026-08-02', referencia: null, emisorId: 2, emisorNombre: 'Megamont',
      }));
      const pdf = new NominaPdfService();
      for (const ids of [[2], [1, 2]]) {
        const nomina = await service.getNomina(1, '2026-08-01', '2026-08-31', ids);
        for (const buf of [
          await pdf.generarPdfResumen(nomina), await pdf.generarPdfDetalle(nomina),
          await pdf.generarPdfNomina(nomina), await pdf.generarPdfIndividual(nomina, '1111111111'),
        ]) expect(buf.subarray(0, 4).toString()).toBe('%PDF');
      }
    });
  });

  describe('tarifas', () => {
    it('una tarifa se puede corregir aunque ya rija; no puede repetir tipo y día de otra', async () => {
      prisma.$queryRaw.mockResolvedValueOnce([{ tipo: 'VIP', vigenteDesde: '2020-01-01' }]); // la tarifa
      prisma.$queryRaw.mockResolvedValueOnce([]); // sin otra igual
      await service.actualizarTarifa(1, 5, { valorPorPersona: 30 });
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);

      prisma.$queryRaw.mockResolvedValueOnce([{ tipo: 'VIP', vigenteDesde: '2020-01-01' }]);
      prisma.$queryRaw.mockResolvedValueOnce([{ id: 9 }]); // ya hay otra ese día
      await expect(
        service.actualizarTarifa(1, 5, { valorPorPersona: 30, vigenteDesde: '2021-01-01' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rechaza un valor que no es mayor a 0 al corregir', async () => {
      prisma.$queryRaw.mockResolvedValueOnce([{ tipo: 'VIP', vigenteDesde: '2020-01-01' }]);
      await expect(
        service.actualizarTarifa(1, 5, { valorPorPersona: 0 }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });

    it('rechaza un tipo inválido y un valor que no es mayor a 0', async () => {
      await expect(
        service.crearTarifa(1, 9, { tipo: 'OTRO', valorPorPersona: 5, vigenteDesde: '2026-09-01' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.crearTarifa(1, 9, { tipo: 'VIP', valorPorPersona: 0, vigenteDesde: '2026-09-01' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });

    it('se puede quitar una tarifa aunque ya rija, y avisa si no existe', async () => {
      await expect(service.eliminarTarifa(1, 5)).resolves.toBeDefined();
      expect(prisma.$executeRaw).toHaveBeenCalledTimes(1);
      prisma.$executeRaw.mockResolvedValue(0);
      await expect(service.eliminarTarifa(1, 5)).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
