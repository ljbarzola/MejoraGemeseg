import {
  armarDashboard,
  cajaDeEntrega,
  faltantesDe,
  type ContratoFila,
  type EntidadFila,
} from './cp-dashboard.util';

const HOY = '2026-11-18';

const entidad = (p: Partial<EntidadFila> & { id: number }): EntidadFila => ({
  nombre: `Entidad ${p.id}`,
  tipo: 'PUBLICA',
  ruc: '1790000000001',
  direccion: 'Quito',
  sector: 'Ministerio',
  provincia: 'Pichincha',
  ...p,
});

const contrato = (p: Partial<ContratoFila> & { id: number; entidadId: number }): ContratoFila => ({
  numero: 'CE-2026-1',
  estado: 'ACTIVO',
  fechaInicio: '2026-01-01',
  fechaFin: '2026-12-31',
  valorTotal: 1000,
  administradorNombre: 'Ana',
  puestos: 2,
  ...p,
});

describe('faltantesDe', () => {
  it('una entidad completa con contrato completo no tiene faltantes', () => {
    expect(faltantesDe(entidad({ id: 1 }), [contrato({ id: 1, entidadId: 1 })])).toEqual([]);
  });

  it('nombra cada dato que falta, y el contrato «POR COMPLETAR» sin valor ni administrador', () => {
    const e = entidad({ id: 1, ruc: null, direccion: ' ', sector: null, provincia: null });
    const c = contrato({ id: 1, entidadId: 1, numero: 'POR COMPLETAR - Casa de la Cultura', valorTotal: null, administradorNombre: null });
    expect(faltantesDe(e, [c])).toEqual([
      'RUC', 'Dirección', 'Sector', 'Provincia', 'Número del contrato', 'Valor del contrato', 'Administrador del contrato',
    ]);
  });

  it('sin contrato activo dice «Contrato» y no inventa datos del contrato', () => {
    expect(faltantesDe(entidad({ id: 1 }), [contrato({ id: 1, entidadId: 1, estado: 'FINALIZADO' })])).toEqual(['Contrato']);
  });
});

describe('cajaDeEntrega', () => {
  it('reparte cada entrega en una sola caja', () => {
    expect(cajaDeEntrega({ entidadId: 1, estado: 'RECHAZADO', fechaLimite: '2026-11-10', entregadoDia: '2026-11-09' }, HOY)).toBe('rechazadas');
    expect(cajaDeEntrega({ entidadId: 1, estado: 'APROBADO', fechaLimite: '2026-11-10', entregadoDia: '2026-11-10' }, HOY)).toBe('aTiempo');
    expect(cajaDeEntrega({ entidadId: 1, estado: 'ENTREGADO', fechaLimite: '2026-11-10', entregadoDia: '2026-11-12' }, HOY)).toBe('atrasadas');
    expect(cajaDeEntrega({ entidadId: 1, estado: 'PENDIENTE', fechaLimite: '2026-11-17', entregadoDia: null }, HOY)).toBe('atrasadas');
    expect(cajaDeEntrega({ entidadId: 1, estado: 'PENDIENTE', fechaLimite: HOY, entregadoDia: null }, HOY)).toBe('pendientes');
  });
});

describe('armarDashboard', () => {
  const base = {
    hoy: HOY,
    entidades: [
      entidad({ id: 1, nombre: 'Ministerio' }),
      entidad({ id: 2, nombre: 'Kia', tipo: 'PRIVADA', sector: 'Comercio', provincia: 'Guayas' }),
      entidad({ id: 3, nombre: 'Sin datos', ruc: null, provincia: null }),
    ],
    contratos: [
      contrato({ id: 10, entidadId: 1, valorTotal: 315624, fechaFin: '2026-12-10', puestos: 6 }),
      contrato({ id: 20, entidadId: 2, valorTotal: 5000, fechaFin: '2027-06-30', puestos: 4 }),
      contrato({ id: 30, entidadId: 3, numero: 'POR COMPLETAR', valorTotal: null, fechaFin: '2026-11-30' }),
      contrato({ id: 40, entidadId: 3, estado: 'FINALIZADO', fechaFin: '2026-01-31', valorTotal: 99999 }),
    ],
    entregas: [
      { entidadId: 1, estado: 'APROBADO', fechaLimite: '2026-11-05', entregadoDia: '2026-11-04' },
      { entidadId: 1, estado: 'PENDIENTE', fechaLimite: '2026-11-10', entregadoDia: null },
      { entidadId: 99, estado: 'PENDIENTE', fechaLimite: '2026-11-10', entregadoDia: null },
    ],
    operaciones: {
      bitacoras: [
        { entidadId: 1, resultado: 'CON_ERRORES', hallazgosAbiertos: 2 },
        { entidadId: 1, resultado: 'CONFORME', hallazgosAbiertos: 0 },
      ],
      faltas: [
        { contratoId: 10, estado: 'CUBIERTA' },
        { contratoId: 10, estado: 'POR_CUBRIR' },
        { contratoId: 10, estado: 'ANULADA' },
      ],
      visitas: [{ contratoId: 20 }],
    },
  };

  it('las cifras de arriba cuentan solo contratos vigentes, y los por vencer por tramos', () => {
    const { kpis } = armarDashboard(base);
    expect(kpis).toMatchObject({
      entidades: 3, publicas: 2, privadas: 1, conContratoVigente: 2, contratosVigentes: 2, contratosPorCompletar: 1,
      porVencer30: 1, porVencer60: 1, porVencer90: 1,
      valorVigente: 320624, vigentesSinValor: 0,
    });
  });

  it('datos por completar: solo las entidades a las que les falta algo, la más incompleta primero', () => {
    const r = armarDashboard(base);
    expect(r.datosPorCompletar.map((x) => x.nombre)).toEqual(['Sin datos']);
    expect(r.datosPorCompletar[0].contratoId).toBe(30);
  });

  it('valor por entidad separa públicas y privadas y ordena de mayor a menor', () => {
    const { contratos } = armarDashboard(base);
    expect(contratos.valorPorEntidad.map((x) => x.nombre)).toEqual(['Ministerio', 'Kia']);
    expect(contratos.valorPublicas).toBe(315624);
    expect(contratos.valorPrivadas).toBe(5000);
    expect(contratos.porVencer.map((x) => x.dias)).toEqual([22]);
  });

  it('entregas: ignora las de entidades fuera del filtro', () => {
    const { entregas } = armarDashboard(base);
    expect(entregas).toMatchObject({ total: 2, aTiempo: 1, atrasadas: 1, pendientes: 0, rechazadas: 0 });
  });

  it('entregas: los pedidos de entidades sin registrar suman en «Otras» y en los totales, y en nada más', () => {
    const sin = armarDashboard(base);
    expect(sin.entregas.otras).toBeNull();
    const con = armarDashboard({
      ...base,
      entregas: [
        ...base.entregas,
        { entidadId: null, estado: 'PENDIENTE', fechaLimite: '2026-11-01', entregadoDia: null }, // atrasada
        { entidadId: null, estado: 'PENDIENTE', fechaLimite: '2026-12-30', entregadoDia: null },
      ],
    });
    expect(con.entregas.otras).toMatchObject({ total: 2, atrasadas: 1, pendientes: 1 });
    expect(con.entregas.total).toBe(sin.entregas.total + 2);
    expect(con.entregas.atrasadas).toBe(sin.entregas.atrasadas + 1);
    // Lista por entidad, KPIs, mapa y sectores quedan igual que sin esos pedidos.
    expect(con.entregas.porEntidad).toEqual(sin.entregas.porEntidad);
    expect(con.kpis).toEqual(sin.kpis);
    expect(con.mapa).toEqual(sin.mapa);
    expect(con.porSector).toEqual(sin.porSector);
  });

  it('mapa: cuenta entidades y puestos de contratos activos por provincia, y aparte las que no tienen provincia', () => {
    const { mapa } = armarDashboard(base);
    expect(mapa.sinProvincia).toBe(1);
    expect(mapa.provincias).toEqual(expect.arrayContaining([
      expect.objectContaining({ provincia: 'Pichincha', entidades: 1, puestos: 6 }),
      expect.objectContaining({ provincia: 'Guayas', entidades: 1, puestos: 4 }),
    ]));
  });

  it('mapa: separa públicas y privadas y suma el valor de los contratos vigentes de cada provincia', () => {
    const { mapa } = armarDashboard(base);
    expect(mapa.provincias).toEqual(expect.arrayContaining([
      expect.objectContaining({ provincia: 'Pichincha', publicas: 1, privadas: 0, valor: 315624 }),
      expect.objectContaining({ provincia: 'Guayas', publicas: 0, privadas: 1, valor: 5000 }),
    ]));
  });

  it('contratos por estado: cada contrato en una sola caja, con su valor', () => {
    const { contratos } = armarDashboard({
      ...base,
      contratos: [
        ...base.contratos,
        contrato({ id: 50, entidadId: 1, fechaInicio: '2026-01-01', fechaFin: '2026-10-31', valorTotal: 700 }),
        contrato({ id: 60, entidadId: 2, fechaInicio: '2027-01-01', fechaFin: '2027-12-31', valorTotal: 300 }),
      ],
    });
    const caja = (k: string) => contratos.porEstado.find((x) => x.clave === k)!;
    expect(caja('vigentes')).toMatchObject({ contratos: 2, valor: 320624, vencenEn90: 1 });
    expect(caja('porCompletar')).toMatchObject({ contratos: 1, valor: 0 });
    expect(caja('vencidosSinCerrar')).toMatchObject({ contratos: 1, valor: 700 });
    expect(caja('porIniciar')).toMatchObject({ contratos: 1, valor: 300 });
    expect(caja('finalizados')).toMatchObject({ contratos: 1, valor: 99999 });
  });

  it('cumplimiento de entregas: a tiempo sobre lo que ya tiene resultado; sin resultados no inventa un porcentaje', () => {
    expect(armarDashboard(base).entregas.cumplimientoPct).toBe(50);
    expect(armarDashboard({ ...base, entregas: [{ entidadId: 1, estado: 'PENDIENTE', fechaLimite: HOY, entregadoDia: null }] }).entregas.cumplimientoPct).toBeNull();
  });

  it('operaciones: bitácoras con errores y hallazgos, faltas sin contar las anuladas, visitas por entidad', () => {
    const { operaciones } = armarDashboard(base);
    expect(operaciones!.bitacoras).toMatchObject({ total: 2, conErrores: 1, hallazgosAbiertos: 2 });
    expect(operaciones!.faltas).toMatchObject({ total: 2, cubiertas: 1, sinCubrir: 1, visitas: 1 });
  });

  it('sin permiso de Operaciones no arma esos bloques', () => {
    expect(armarDashboard({ ...base, operaciones: null }).operaciones).toBeNull();
  });
});

describe('por sector y puestos por tipo de turno', () => {
  const d = armarDashboard({
    hoy: HOY,
    entidades: [
      entidad({ id: 1, sector: 'Salud' }),
      entidad({ id: 2, sector: 'Salud', tipo: 'PRIVADA' }),
      entidad({ id: 3, sector: null }),
    ],
    contratos: [
      contrato({ id: 1, entidadId: 1, valorTotal: 1000, puestosDetalle: [{ tipoTurno: '8H', guardias: 2 }, { tipoTurno: '24H', guardias: 4 }] }),
      contrato({ id: 2, entidadId: 2, valorTotal: 500, puestosDetalle: [{ tipoTurno: '12H', guardias: 3 }, { tipoTurno: '12H', guardias: 3 }] }),
      contrato({ id: 3, entidadId: 3, valorTotal: 200, estado: 'FINALIZADO', puestosDetalle: [{ tipoTurno: '8H', guardias: 9 }] }),
    ],
    entregas: [],
    operaciones: null,
  });

  it('agrupa por sector: entidades, contratos vigentes y valor; «Sin sector» va al final', () => {
    expect(d.porSector.map((s) => s.sector)).toEqual(['Salud', 'Sin sector']);
    expect(d.porSector[0]).toMatchObject({ entidades: 2, contratosVigentes: 2, valor: 1500 });
    expect(d.porSector[1]).toMatchObject({ entidades: 1, contratosVigentes: 0, valor: 0 });
  });

  it('cuenta puestos y guardias por turno solo de contratos activos', () => {
    expect(d.turnos.tipos.map((t) => [t.tipoTurno, t.puestos, t.guardias])).toEqual([['8H', 1, 2], ['12H', 2, 6], ['24H', 1, 4]]);
    expect(d.turnos).toMatchObject({ puestos: 4, guardias: 12 });
  });
});
