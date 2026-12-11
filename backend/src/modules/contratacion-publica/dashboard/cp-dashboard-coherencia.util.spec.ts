// Coherencia del Dashboard de Contratación Pública (2026-12-11): un usuario nuevo vio «Con contrato vigente: 1» junto a
// «Vigentes 0» y «Vencidos sin cerrar 31» (eran contratos «POR COMPLETAR» con fechas provisionales). Aquí se prueban
// TODAS las combinaciones de estado x número x fechas y que cada cifra del tablero cuadre con las demás.
import {
  armarDashboard,
  cajaDeContrato,
  contratoPendienteDe,
  esPorCompletar,
  esVigente,
  faltantesDe,
  type CajaContrato,
  type ContratoFila,
  type EntidadFila,
} from './cp-dashboard.util';
import { DIMENSIONES_CP, partesDeContratos, type ContratoPivotFila } from './cp-pivot.util';
import { armarPivot, parsearConsulta } from '../../ventas/ventas-pivot.util';

const HOY = '2026-12-11';
const sumaDias = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const entidad = (id: number, p: Partial<EntidadFila> = {}): EntidadFila => ({
  id, nombre: `Entidad ${id}`, tipo: 'PUBLICA', ruc: '1', direccion: 'x', sector: 'Salud', provincia: 'Guayas', ...p,
});
const contrato = (p: Partial<ContratoFila> & { id: number; entidadId: number }): ContratoFila => ({
  numero: 'CE-1', estado: 'ACTIVO', fechaInicio: '2026-01-01', fechaFin: '2027-12-31', valorTotal: 1000, administradorNombre: 'Ana', puestos: 1, ...p,
});

describe('cajaDeContrato: cada contrato en una sola caja, también en los bordes', () => {
  const caja = (p: Partial<ContratoFila>) => cajaDeContrato(contrato({ id: 1, entidadId: 1, ...p }), HOY);

  it.each([
    ['empieza hoy', { fechaInicio: HOY, fechaFin: sumaDias(HOY, 200) }, 'vigentes'],
    ['termina hoy', { fechaInicio: '2026-01-01', fechaFin: HOY }, 'vigentes'],
    ['terminó ayer', { fechaInicio: '2026-01-01', fechaFin: sumaDias(HOY, -1) }, 'vencidosSinCerrar'],
    ['empieza mañana', { fechaInicio: sumaDias(HOY, 1), fechaFin: sumaDias(HOY, 300) }, 'porIniciar'],
    ['vence en 90 días justos: sigue vigente', { fechaFin: sumaDias(HOY, 90) }, 'vigentes'],
    ['vence en 91 días: vigente', { fechaFin: sumaDias(HOY, 91) }, 'vigentes'],
  ] as [string, Partial<ContratoFila>, CajaContrato][])('ACTIVO que %s', (_n, p, esperado) => {
    expect(caja(p)).toBe(esperado);
  });

  it('«POR COMPLETAR» activo es «Por completar» con cualquier fecha (vencida, futura o vigente), con o sin mayúsculas', () => {
    for (const fechas of [
      { fechaInicio: '2026-07-01', fechaFin: '2026-10-01' }, // provisionales ya pasadas (el caso real)
      { fechaInicio: sumaDias(HOY, 5), fechaFin: sumaDias(HOY, 50) },
      { fechaInicio: '2026-01-01', fechaFin: sumaDias(HOY, 30) },
    ]) {
      expect(caja({ numero: 'POR COMPLETAR - Hacienda Zumocacao', ...fechas })).toBe('porCompletar');
      expect(caja({ numero: '  por completar', ...fechas })).toBe('porCompletar');
    }
  });

  it('cualquier estado que no sea ACTIVO es «Finalizado», sea o no «por completar»', () => {
    for (const estado of ['FINALIZADO', 'CANCELADO', 'RENOVADO']) {
      expect(caja({ estado })).toBe('finalizados');
      expect(caja({ estado, numero: 'POR COMPLETAR - X', fechaFin: '2026-10-01' })).toBe('finalizados');
    }
  });

  it('un «por completar» no es vigente nunca; un real vigente sí', () => {
    expect(esVigente(contrato({ id: 1, entidadId: 1, numero: 'POR COMPLETAR - X' }), HOY)).toBe(false);
    expect(esVigente(contrato({ id: 1, entidadId: 1 }), HOY)).toBe(true);
    expect(esPorCompletar(contrato({ id: 1, entidadId: 1, numero: 'CE-POR COMPLETAR' }))).toBe(false);
  });
});

describe('el caso del usuario nuevo en producción', () => {
  // 1 contrato real que vence en 60 días + 31 «POR COMPLETAR» con fechas provisionales (1 jul - 1 oct 2026).
  const entidades = [entidad(1, { nombre: 'Ministerio de Gobierno' }), ...Array.from({ length: 31 }, (_, i) => entidad(100 + i))];
  const contratos = [
    contrato({ id: 1, entidadId: 1, numero: 'CE-20250002958693', fechaFin: sumaDias(HOY, 60), valorTotal: 315624 }),
    ...Array.from({ length: 31 }, (_, i) =>
      contrato({ id: 100 + i, entidadId: 100 + i, numero: `POR COMPLETAR - E${i}`, fechaInicio: '2026-07-01', fechaFin: '2026-10-01', valorTotal: null, administradorNombre: null })),
  ];
  const r = armarDashboard({ hoy: HOY, entidades, contratos, entregas: [], operaciones: null });
  const caja = (k: CajaContrato) => r.contratos.porEstado.find((x) => x.clave === k)!;

  it('«Vigentes» coincide con «Con contrato vigente» y los por completar no son vencidos', () => {
    expect(r.kpis.conContratoVigente).toBe(1);
    expect(caja('vigentes')).toMatchObject({ contratos: 1, valor: 315624, vencenEn90: 1 });
    expect(caja('porCompletar').contratos).toBe(31);
    expect(caja('vencidosSinCerrar').contratos).toBe(0);
    expect(r.kpis.contratosPorCompletar).toBe(31);
  });

  it('los 31 aparecen en «Datos por completar» apuntando a su contrato provisional', () => {
    const conPorCompletar = r.datosPorCompletar.filter((x) => x.faltan.includes('Número del contrato'));
    expect(conPorCompletar).toHaveLength(31);
    expect(conPorCompletar.every((x) => x.contratoId !== null && x.contratoId >= 100)).toBe(true);
  });

  it('en la tabla dinámica salen igual: Vigentes 1, Por completar 31, y su mes no es el provisional', () => {
    const filas: ContratoPivotFila[] = contratos.map((c) => ({ ...c, tipoCompra: null }));
    const partes = partesDeContratos(entidades, filas, HOY);
    const q = parsearConsulta({ filas: 'estado', medidas: 'ventas' }, { dimensiones: DIMENSIONES_CP });
    const datos = armarPivot(partes, q).datos;
    expect(datos.find((f) => f.clave === 'Vigentes')!.total).toMatchObject({ ventas: 1 });
    expect(datos.find((f) => f.clave === 'Por completar')!.total).toMatchObject({ ventas: 31 });
    const q2 = parsearConsulta({ filas: 'mes', medidas: 'ventas' }, { dimensiones: DIMENSIONES_CP });
    const meses = armarPivot(partes, q2).datos.map((f) => f.clave);
    expect(meses).toContain('Por completar');
    expect(meses).not.toContain('2026-07');
  });
});

describe('contrato de relleno con número real (Hospital Móvil No. 2)', () => {
  const c = contrato({ id: 22, entidadId: 24, numero: 'CE-20260003006007', objeto: 'Servicio de vigilancia (datos del contrato por completar; fechas provisionales)', fechaInicio: '2026-07-01', fechaFin: '2026-10-01', valorTotal: null });
  it('cuenta como «Por completar» (no vencido), y pide las fechas, no el número', () => {
    expect(cajaDeContrato(c, HOY)).toBe('porCompletar');
    expect(faltantesDe(entidad(24), [c])).toEqual(['Fechas del contrato', 'Valor del contrato']);
  });
  it('con el objeto real y fechas vencidas sí es «vencido sin cerrar»', () => {
    expect(cajaDeContrato({ ...c, objeto: 'Vigilancia del edificio' }, HOY)).toBe('vencidosSinCerrar');
  });
});

describe('contratoPendienteDe', () => {
  it('prefiere el «por completar» sobre un vigente completo, y no inventa si no hay activos', () => {
    const real = contrato({ id: 1, entidadId: 1 });
    const prov = contrato({ id: 2, entidadId: 1, numero: 'POR COMPLETAR - X', valorTotal: null });
    expect(contratoPendienteDe([real, prov])?.id).toBe(2);
    expect(contratoPendienteDe([real, contrato({ id: 3, entidadId: 1, administradorNombre: null })])?.id).toBe(3);
    expect(contratoPendienteDe([contrato({ id: 4, entidadId: 1, estado: 'FINALIZADO' })])).toBeNull();
  });
});

describe('todas las combinaciones: cada cifra del tablero cuadra con las demás', () => {
  // Producto de: estado x número x ventana de fechas x valor x tipo/sector/provincia de la entidad.
  const estados = ['ACTIVO', 'FINALIZADO'];
  const numeros = ['CE-2026-7', 'POR COMPLETAR - Cliente'];
  const ventanas: [string, string][] = [
    ['2026-01-01', '2027-12-31'], // vigente largo
    ['2026-01-01', sumaDias(HOY, 45)], // vence pronto
    ['2026-01-01', sumaDias(HOY, 90)], // borde 90
    ['2026-01-01', sumaDias(HOY, 91)], // borde 91
    ['2026-01-01', HOY], // vence hoy
    ['2026-01-01', sumaDias(HOY, -1)], // venció ayer
    [HOY, sumaDias(HOY, 100)], // empieza hoy
    [sumaDias(HOY, 1), sumaDias(HOY, 100)], // por iniciar
    ['2026-07-01', '2026-10-01'], // provisional vencida
  ];
  const valores: (number | null)[] = [null, 0, 2500.5];
  const entidadesTipo: Partial<EntidadFila>[] = [
    { tipo: 'PUBLICA', sector: 'Salud', provincia: 'Guayas' },
    { tipo: 'PRIVADA', sector: null, provincia: null },
  ];

  const filasEntidad: EntidadFila[] = [];
  const filasContrato: ContratoFila[] = [];
  let cid = 1;
  entidadesTipo.forEach((et, ei) => {
    const e = entidad(ei + 1, et);
    filasEntidad.push(e);
    for (const estado of estados) for (const numero of numeros) for (const [fi, ff] of ventanas) for (const v of valores) {
      filasContrato.push(contrato({ id: cid++, entidadId: e.id, estado, numero, fechaInicio: fi, fechaFin: ff, valorTotal: v, puestos: 2, puestosDetalle: [{ tipoTurno: '12H', guardias: 3 }, { tipoTurno: '24H', guardias: 4 }] }));
    }
  });
  const r = armarDashboard({ hoy: HOY, entidades: filasEntidad, contratos: filasContrato, entregas: [], operaciones: null });
  const cajaDe = (k: CajaContrato) => r.contratos.porEstado.find((x) => x.clave === k)!;
  const esperados = (k: CajaContrato) => filasContrato.filter((c) => cajaDeContrato(c, HOY) === k);

  it('hay contratos en todas las cajas y la suma de cajas es el total', () => {
    for (const k of ['vigentes', 'porCompletar', 'vencidosSinCerrar', 'porIniciar', 'finalizados'] as CajaContrato[]) {
      expect(cajaDe(k).contratos).toBeGreaterThan(0);
      expect(cajaDe(k).contratos).toBe(esperados(k).length);
    }
    expect(r.contratos.porEstado.reduce((s, x) => s + x.contratos, 0)).toBe(filasContrato.length);
  });

  it('«Vigentes» = contratos vigentes = valor vigente = suma del valor por entidad = suma por sector', () => {
    const vig = filasContrato.filter((c) => esVigente(c, HOY));
    const valor = vig.reduce((s, c) => s + (c.valorTotal ?? 0), 0);
    expect(cajaDe('vigentes').contratos).toBe(vig.length);
    expect(r.kpis.contratosVigentes).toBe(vig.length);
    expect(cajaDe('vigentes').valor).toBeCloseTo(valor, 2);
    expect(r.kpis.valorVigente).toBeCloseTo(valor, 2);
    expect(r.contratos.valorPublicas + r.contratos.valorPrivadas).toBeCloseTo(valor, 2);
    expect(r.contratos.valorPorEntidad.reduce((s, x) => s + x.valor, 0)).toBeCloseTo(valor, 2);
    expect(r.porSector.reduce((s, x) => s + x.contratosVigentes, 0)).toBe(vig.length);
    expect(r.porSector.reduce((s, x) => s + x.valor, 0)).toBeCloseTo(valor, 2);
    // el mapa solo pinta entidades con provincia (las demás salen como «sin provincia»)
    const conProv = vig.filter((c) => filasEntidad.find((e) => e.id === c.entidadId)!.provincia);
    expect(r.mapa.provincias.reduce((s, x) => s + x.valor, 0)).toBeCloseTo(conProv.reduce((s, c) => s + (c.valorTotal ?? 0), 0), 2);
    expect(r.kpis.vigentesSinValor).toBe(vig.filter((c) => !c.valorTotal).length);
  });

  it('«Vencen en 90 días»: KPI, lista, tramos y detalle de «Vigentes» dicen lo mismo, y son un subconjunto de los vigentes', () => {
    const pron = filasContrato.filter((c) => esVigente(c, HOY) && c.fechaFin <= sumaDias(HOY, 90));
    expect(r.kpis.porVencer90).toBe(pron.length);
    expect(r.contratos.porVencer).toHaveLength(pron.length);
    expect(cajaDe('vigentes').vencenEn90).toBe(pron.length);
    expect(r.kpis.porVencer30).toBeLessThanOrEqual(r.kpis.porVencer60);
    expect(r.kpis.porVencer60).toBeLessThanOrEqual(r.kpis.porVencer90);
    expect(r.kpis.porVencer90).toBeLessThanOrEqual(r.kpis.contratosVigentes);
    expect(r.contratos.porVencer.every((x) => x.dias >= 0 && x.dias <= 90)).toBe(true);
    expect(r.contratos.porVencer.some((x) => x.dias === 90)).toBe(true);
    expect(r.contratos.porVencer.some((x) => x.dias === 91)).toBe(false);
  });

  it('los «por completar» no se cuelan en vigentes, vencidos, valor ni «por vencer»', () => {
    const prov = filasContrato.filter(esPorCompletar);
    expect(prov.length).toBeGreaterThan(0);
    const activosProv = prov.filter((c) => c.estado === 'ACTIVO');
    expect(cajaDe('porCompletar').contratos).toBe(activosProv.length);
    expect(r.kpis.contratosPorCompletar).toBe(activosProv.length);
    expect(cajaDe('porCompletar').valor).toBeCloseTo(activosProv.reduce((s, c) => s + (c.valorTotal ?? 0), 0), 2);
    const idsProv = new Set(prov.map((c) => c.id));
    expect(r.contratos.porVencer.some((x) => idsProv.has(x.contratoId))).toBe(false);
    expect(cajaDe('vencidosSinCerrar').contratos).toBe(filasContrato.filter((c) => !esPorCompletar(c) && c.estado === 'ACTIVO' && c.fechaFin < HOY).length);
  });

  it('entidades: públicas + privadas, sector y mapa suman el total', () => {
    expect(r.kpis.publicas + r.kpis.privadas).toBe(r.kpis.entidades);
    expect(r.porSector.reduce((s, x) => s + x.entidades, 0)).toBe(r.kpis.entidades);
    expect(r.mapa.provincias.reduce((s, x) => s + x.entidades, 0) + r.mapa.sinProvincia).toBe(r.kpis.entidades);
    expect(r.kpis.conContratoVigente).toBe(new Set(filasContrato.filter((c) => esVigente(c, HOY)).map((c) => c.entidadId)).size);
    expect(r.kpis.conContratoVigente).toBeLessThanOrEqual(r.kpis.entidades);
  });

  it('puestos: el tablero de turnos y el mapa cuentan los mismos contratos activos (incluye «por completar»)', () => {
    const activos = filasContrato.filter((c) => c.estado === 'ACTIVO');
    expect(r.turnos.puestos).toBe(activos.length * 2);
    expect(r.turnos.guardias).toBe(activos.length * 7);
    expect(r.mapa.provincias.reduce((s, x) => s + x.puestos, 0)).toBe(
      activos.filter((c) => filasEntidad.find((e) => e.id === c.entidadId)!.provincia).reduce((s, c) => s + c.puestos, 0),
    );
  });

  it('«Datos por completar»: toda entidad con un contrato «por completar» activo lo nombra y apunta a él', () => {
    for (const e of r.datosPorCompletar) {
      const activos = filasContrato.filter((c) => c.entidadId === e.entidadId && c.estado === 'ACTIVO');
      if (activos.some(esPorCompletar)) {
        expect(e.faltan).toContain('Número del contrato');
        expect(esPorCompletar(filasContrato.find((c) => c.id === e.contratoId)!)).toBe(true);
      }
    }
  });

  it('la tabla dinámica reparte los contratos en las mismas cajas y con el mismo monto que el tablero', () => {
    const partes = partesDeContratos(filasEntidad, filasContrato.map((c) => ({ ...c, tipoCompra: null })), HOY);
    const q = parsearConsulta({ filas: 'estado', medidas: 'ventas,monto' }, { dimensiones: DIMENSIONES_CP });
    const datos = armarPivot(partes, q).datos;
    for (const caja of r.contratos.porEstado) {
      const fila = datos.find((f) => f.clave === caja.etiqueta);
      expect(fila?.total.ventas).toBe(caja.contratos);
      expect(fila!.total.monto).toBeCloseTo(caja.valor, 2);
    }
  });

  it('con el filtro por tipo (solo las entidades de ese tipo llegan) las cifras siguen cuadrando', () => {
    const soloPrivadas = armarDashboard({
      hoy: HOY, entidades: filasEntidad.filter((e) => e.tipo === 'PRIVADA'), contratos: filasContrato.filter((c) => c.entidadId === 2), entregas: [], operaciones: null,
    });
    expect(soloPrivadas.kpis).toMatchObject({ entidades: 1, publicas: 0, privadas: 1 });
    expect(soloPrivadas.contratos.porEstado.reduce((s, x) => s + x.contratos, 0)).toBe(filasContrato.filter((c) => c.entidadId === 2).length);
    expect(soloPrivadas.contratos.valorPublicas).toBe(0);
    // contratos de una entidad fuera del filtro no entran en ninguna cifra
    const huerfanos = armarDashboard({ hoy: HOY, entidades: [], contratos: filasContrato, entregas: [], operaciones: null });
    expect(huerfanos.kpis).toMatchObject({ contratosVigentes: 0, contratosPorCompletar: 0, valorVigente: 0 });
    expect(huerfanos.contratos.porEstado.every((x) => x.contratos === 0)).toBe(true);
  });
});

describe('el periodo afecta solo a entregas, bitácoras, faltas y visitas, no al estado de los contratos', () => {
  it('las entregas y su porcentaje salen de las filas que llegan (ya filtradas por periodo); los contratos no cambian', () => {
    const base = { hoy: HOY, entidades: [entidad(1)], contratos: [contrato({ id: 1, entidadId: 1, fechaFin: sumaDias(HOY, 20) })], operaciones: null };
    const conEntregas = armarDashboard({ ...base, entregas: [{ entidadId: 1, estado: 'APROBADO', fechaLimite: '2026-12-05', entregadoDia: '2026-12-04' }] });
    const sinEntregas = armarDashboard({ ...base, entregas: [] });
    expect(conEntregas.contratos).toEqual(sinEntregas.contratos);
    expect(conEntregas.kpis).toEqual(sinEntregas.kpis);
    expect(conEntregas.entregas.cumplimientoPct).toBe(100);
    expect(sinEntregas.entregas.cumplimientoPct).toBeNull();
  });

  it('cada entrega cae en una sola caja y total = suma de cajas, con cualquier combinación de estado y fechas', () => {
    const entregas = [];
    for (const estado of ['PENDIENTE', 'ENTREGADO', 'APROBADO', 'RECHAZADO'])
      for (const lim of [sumaDias(HOY, -3), HOY, sumaDias(HOY, 3)])
        for (const ent of [null, sumaDias(lim, -1), lim, sumaDias(lim, 2)])
          entregas.push({ entidadId: 1, estado, fechaLimite: lim, entregadoDia: ent });
    const { entregas: e } = armarDashboard({ hoy: HOY, entidades: [entidad(1)], contratos: [], entregas, operaciones: null });
    expect(e.total).toBe(entregas.length);
    expect(e.aTiempo + e.atrasadas + e.rechazadas + e.pendientes).toBe(e.total);
    expect(e.porEntidad.reduce((s, x) => s + x.total, 0)).toBe(e.total);
  });
});
