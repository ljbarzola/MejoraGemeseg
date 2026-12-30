import {
  TARIFAS_CUSTODIA_POR_DEFECTO as T,
  calcularCustodia,
  limpiarEntrada,
  limpiarLineaCustodia,
  limpiarTarifas,
  tarifasDe,
  type EntradaCustodia,
} from './cotizador-custodia.util';

// Ejemplo de la hoja «GEMESEG | Cotizador de Custodia Móvil» (Guayaquil → Quito Sur, 2 choferes, sin custodios).
const hoja = {
  origen: 'Guayaquil',
  destino: 'Quito Sur',
  kmIda: 410,
  incluyeRegreso: false,
  kmRegreso: 410,
  kmAdicionales: 0,
  vehiculoTipo: 'ALQUILADO',
  vehiculos: 1,
  diasAlquiler: 1,
  region: 'Sierra',
  viajes: 1,
  horasTraslado: 24,
  horasEspera: 7,
  horasOtras: 0,
  agentes: 0,
  choferes: 2,
  comidasAgente: 0,
  comidasChofer: 3,
  noches: 0,
  peajes: 8,
  parqueos: 0,
  trasladosExtra: 0,
  otrosGastos: 0,
  extras: [],
  imprevistosPct: null,
  margenPct: 30,
};

const entrada = (p: Partial<Record<keyof EntradaCustodia, unknown>> = {}) => limpiarEntrada({ ...hoja, ...p });

describe('cotizador-custodia.util', () => {
  describe('calcularCustodia', () => {
    const pagos = [
      { tipo: 'HACIENDA', valorPorPersona: 20, vigenteDesde: '2020-01-01' },
      { tipo: 'HACIENDA', valorPorPersona: 22, vigenteDesde: '2027-01-01' },
    ];
    const personal = (p: Parameters<typeof entrada>[0]) => {
      const r = calcularCustodia(entrada({ agentes: 2, choferes: 1, ...p }), { ...T, pagos });
      return { r, lineas: r.conceptos.filter((c) => c.clave === 'agentes' || c.clave === 'choferes') };
    };

    it('el personal se cobra con la tarifa de pago del tipo, igual para custodios y chofer', () => {
      const { r, lineas } = personal({ tipo: 'HACIENDA', fecha: '2026-12-30' });
      expect(lineas.map((c) => [c.concepto, c.unidades, c.costoUnitario])).toEqual([
        ['Custodios (tarifa de pago Hacienda)', 2, 20],
        ['Choferes (tarifa de pago Hacienda)', 1, 20],
      ]);
      expect(r.avisos).toEqual([]);
    });

    it('toma la tarifa de pago vigente el día del viaje', () => {
      expect(personal({ tipo: 'HACIENDA', fecha: '2027-02-01' }).lineas[0].costoUnitario).toBe(22);
      expect(limpiarEntrada({ ...hoja, fecha: '31/12/2026' })).not.toHaveProperty('fecha');
    });

    it('sin tarifa de pago del tipo usa la de la región y lo avisa', () => {
      const { r, lineas } = personal({ tipo: 'VIP', fecha: '2026-12-30' });
      expect(lineas.map((c) => [c.concepto, c.costoUnitario])).toEqual([
        ['Custodios (región Sierra, sin tarifa de pago VIP)', 45],
        ['Choferes (región Sierra, sin tarifa de pago VIP)', 55],
      ]);
      expect(r.avisos).toEqual(['Sin tarifa de pago para VIP: se usó la de la región Sierra.']);
    });

    it('sin tipo (bot o líneas viejas) sigue la tarifa por región, sin aviso', () => {
      const { r, lineas } = personal({});
      expect(lineas[0].concepto).toBe('Custodios (región Sierra)');
      expect(r.avisos).toEqual([]);
    });

    it('mismos costos que la hoja, con la ganancia como recargo sobre el costo (mínimo de custodios en 0, como la hoja)', () => {
      const r = calcularCustodia(entrada(), { ...T, minAgentes: 0 });
      expect(r.ok).toBe(true);
      expect(r.costoDirecto).toBe(325.89);
      expect(r.imprevistos).toBe(32.59);
      expect(r.costoTotal).toBe(358.48);
      expect(r.precioSinIva).toBe(466.02);
      expect(r.utilidad).toBe(107.54);
      expect(r.margenEfectivoPct).toBe(23.08);
      expect(r.costoPorKm).toBe(0.87);
      expect(r.precioPorKm).toBe(1.14);
    });

    it('con las tarifas por defecto exige al menos un custodio (los choferes no cuentan)', () => {
      const r = calcularCustodia(entrada(), T);
      expect(r.ok).toBe(false);
      expect(r.errores[0]).toMatch(/al menos 1 custodio/);
      expect(r.precioSinIva).toBe(0);
    });

    it('no calcula IVA: el precio sale sin IVA y la cotización lo suma al final, como con los productos', () => {
      const r = calcularCustodia(entrada({ agentes: 1 }), T);
      expect(r).not.toHaveProperty('iva');
      expect(r).not.toHaveProperty('ivaPct');
      expect(r.precioSinIva).toBeGreaterThan(0);
    });

    it('el recargo sale de la propia custodia: 30 % si no se envía otro', () => {
      expect(limpiarEntrada({ ...hoja, margenPct: undefined }).margenPct).toBe(30);
      expect(limpiarEntrada({ ...hoja, margenPct: null }).margenPct).toBe(30);
      const con40 = calcularCustodia(entrada({ agentes: 1, margenPct: 40 }), T);
      expect(con40.margenPct).toBe(40);
      expect(con40.precioSinIva).toBeCloseTo(con40.costoTotal * 1.4, 1);
    });

    it('la ganancia es un recargo sobre el costo: precio = costo × (1 + recargo)', () => {
      const r = calcularCustodia(entrada({ agentes: 1, margenPct: 50, imprevistosPct: 0 }), T);
      expect(r.precioSinIva).toBeCloseTo(r.costoDirecto * 1.5, 1);
      expect(r.utilidad).toBeCloseTo(r.costoTotal * 0.5, 1);
    });

    it('los adicionales (espera, km adicionales, otros gastos, extras) no llevan imprevistos, sí ganancia (decisión de Leidy 30-dic)', () => {
      const t = { ...T, esperaVehiculoHora: 5, extras: [{ id: 'pernocta', nombre: 'Pernocta', modo: 'FIJO' as const, valor: 40, unidad: 'noche' }] };
      const base = calcularCustodia(entrada({ agentes: 1, horasEspera: 0 }), t);
      const con = calcularCustodia(entrada({ agentes: 1, horasEspera: 7, kmAdicionales: 100, otrosGastos: 15, extras: [{ id: 'pernocta', cantidad: 1 }] }), t);
      expect(con.imprevistos).toBe(base.imprevistos);
      expect(con.baseImprevistos).toBe(base.baseImprevistos);
      const costoAdicional = con.costoDirecto - base.costoDirecto;
      expect(con.precioSinIva - base.precioSinIva).toBeCloseTo(costoAdicional * (1 + con.margenPct / 100), 1);
    });

    it('el vehículo siempre vuelve; el servicio solo cuenta el regreso si la custodia lo cubre', () => {
      const soloIda = calcularCustodia(entrada({ agentes: 1, kmRegreso: null, kmAdicionales: 20 }), T);
      expect(soloIda.kmServicio).toBe(430);
      expect(soloIda.kmVehiculo).toBe(840);
      const conRegreso = calcularCustodia(entrada({ agentes: 1, incluyeRegreso: true, kmRegreso: null, kmAdicionales: 20 }), T);
      expect(conRegreso.kmServicio).toBe(840);
    });

    it('vehículo propio cobra mantenimiento y depreciación en vez de alquiler', () => {
      const r = calcularCustodia(entrada({ agentes: 1, vehiculoTipo: 'PROPIO' }), T);
      const claves = r.conceptos.map((c) => c.clave);
      expect(claves).toContain('mantenimiento');
      expect(claves).toContain('depreciacion');
      expect(claves).not.toContain('alquiler');
    });

    it('rechaza una región que no está en las tarifas y un recargo fuera de 0 a 300 %', () => {
      expect(calcularCustodia(entrada({ agentes: 1, region: 'Oriente' }), T).errores).toContain('Elige la región del servicio.');
      expect(calcularCustodia(entrada({ agentes: 1, margenPct: 150 }), T).ok).toBe(true);
      expect(() => limpiarEntrada({ ...hoja, margenPct: 301 })).toThrow(/recargo/i);
      expect(() => limpiarEntrada({ ...hoja, margenPct: -1 })).toThrow(/recargo/i);
    });

    it('suma los extras: fijo × cantidad y porcentaje sobre el costo normal', () => {
      const tarifas = {
        ...T,
        extras: T.extras.map((e) =>
          e.id === 'pernocta' ? { ...e, valor: 50 } : e.id === 'recargo-nocturno' ? { ...e, valor: 10 } : e,
        ),
      };
      const base = calcularCustodia(entrada({ agentes: 1 }), tarifas);
      const conExtras = calcularCustodia(
        entrada({ agentes: 1, extras: [{ id: 'pernocta', cantidad: 2 }, { id: 'recargo-nocturno', cantidad: 1 }] }),
        tarifas,
      );
      const pernocta = conExtras.conceptos.find((c) => c.clave === 'extra-pernocta');
      const nocturno = conExtras.conceptos.find((c) => c.clave === 'extra-recargo-nocturno');
      expect(pernocta?.total).toBe(100);
      expect(nocturno?.total).toBeCloseTo(base.costoDirecto * 0.1, 1);
      expect(conExtras.costoDirecto).toBeGreaterThan(base.costoDirecto + 100);
    });

    it('un extra que ya no existe en las tarifas da error', () => {
      const r = calcularCustodia(entrada({ agentes: 1, extras: [{ id: 'borrado', cantidad: 1 }] }), T);
      expect(r.ok).toBe(false);
    });
  });

  describe('limpiarEntrada', () => {
    it('rechaza números negativos o absurdos', () => {
      expect(() => limpiarEntrada({ ...hoja, kmIda: -5 })).toThrow(/km de ida/);
      expect(() => limpiarEntrada({ ...hoja, peajes: 99_999_999_999 })).toThrow();
      expect(() => limpiarEntrada('hola')).toThrow();
    });

    it('un id de extra con caracteres raros se rechaza', () => {
      expect(() => limpiarEntrada({ ...hoja, extras: [{ id: '../x', cantidad: 1 }] })).toThrow();
    });
  });

  describe('tarifas', () => {
    it('sin nada guardado usa las de la hoja; con basura guardada también', () => {
      expect(tarifasDe(undefined)).toEqual(T);
      expect(tarifasDe({ regiones: [] })).toEqual(T);
    });

    it('lo que no se envía se conserva de la base', () => {
      const t = limpiarTarifas({ imprevistosPct: 0 }, T);
      expect(t.imprevistosPct).toBe(0);
      expect(t.comida).toBe(T.comida);
      expect(t.regiones).toEqual(T.regiones);
    });

    it('rechaza regiones repetidas, imprevistos fuera de rango y rendimiento 0', () => {
      expect(() => limpiarTarifas({ regiones: [{ nombre: 'Costa', agente: 1 }, { nombre: 'costa', agente: 2 }] }, T)).toThrow(/repetida/);
      expect(() => limpiarTarifas({ imprevistosPct: 120 }, T)).toThrow();
      expect(() => limpiarTarifas({ rendimientoKmGalon: 0 }, T)).toThrow(/rendimiento/i);
    });
  });

  describe('limpiarLineaCustodia', () => {
    it('acepta una línea guardada tal como sale del cálculo y acota sus números', () => {
      const r = calcularCustodia(entrada({ agentes: 1 }), T);
      const linea = limpiarLineaCustodia({
        isCustodia: true,
        id: 'custodia-1',
        description: 'Servicio de custodia móvil',
        qty: 1,
        entrada: entrada({ agentes: 1 }),
        resultado: { ...r, calculadoEn: '2026-11-16T10:00:00Z' },
      });
      expect(linea.resultado.precioSinIva).toBe(r.precioSinIva);
      expect(linea.resultado.conceptos.length).toBe(r.conceptos.length);
      expect(() => limpiarLineaCustodia({ isCustodia: true, id: 'x', entrada: hoja })).toThrow(/cálculo/);
      expect(() =>
        limpiarLineaCustodia({ isCustodia: true, id: 'x', entrada: hoja, resultado: { precioSinIva: -1 } }),
      ).toThrow();
    });
  });
});
