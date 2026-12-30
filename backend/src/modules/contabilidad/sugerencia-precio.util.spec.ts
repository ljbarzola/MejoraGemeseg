import { sugerenciasDe, tiposDeLinea, type PrecioFacturado } from './sugerencia-precio.util';

const viaje = { clienteId: 1, tipo: 'VIP', ciudadSalida: 'Machala', ciudadLlegada: 'Puerto Bolívar', dias: 3 };
const h = (clienteId: number, precio: number, extra: Partial<PrecioFacturado> = {}): PrecioFacturado =>
  ({ ...viaje, clienteId, precio, factura: '001-900-000000001', fecha: '29/12/2026', ...extra });
const c = (descripcion: string, precio: number) => ({ clienteId: 1, cotizacion: 'COT-1', fecha: '01/12/2026', descripcion, precio });

describe('sugerenciasDe (borrador de precio)', () => {
  it('prefiere el último precio de ese cliente aunque haya uno más reciente de otro', () => {
    expect(sugerenciasDe(viaje, [h(2, 90), h(1, 80), h(1, 70)], [])).toMatchObject([{ monto: 80, origen: 'CLIENTE', factura: { numero: expect.any(String) } }]);
  });
  it('sin historial del cliente usa la referencia de la ruta (sin importar tildes)', () => {
    expect(sugerenciasDe(viaje, [h(2, 90, { ciudadLlegada: 'puerto bolivar' })], [])).toMatchObject([{ monto: 90, origen: 'RUTA' }]);
  });
  it('otra ruta, otro tipo o sin ciudades: nada', () => {
    expect(sugerenciasDe(viaje, [h(1, 80, { tipo: 'PUERTO' }), h(1, 80, { ciudadSalida: 'Guayaquil' })], [])).toEqual([]);
    expect(sugerenciasDe({ ...viaje, ciudadSalida: null }, [h(1, 80)], [])).toEqual([]);
  });
  it('la cotización va primero; entre las del mismo tipo gana la que más coincide y las ajenas no entran', () => {
    const r = sugerenciasDe(viaje, [h(1, 80)], [
      c('Servicio de Custodia Móvil - Puerto Bolivar', 90),
      c('Custodia VIP: Machala - Puerto Bolivar', 100),
      c('Custodia VIP: Machala - Pasaje', 690),
      c('Cámaras Machala - Puerto Bolivar', 500),
    ]);
    // La «Custodia Móvil» no dice el tipo: no entra.
    expect(r.map((s) => s.monto)).toEqual([100, 80]);
  });
  it('una línea por día se multiplica por los días del viaje', () => {
    expect(sugerenciasDe(viaje, [], [c('Custodia VIP Puerto Bolívar, por día', 66)])[0]).toMatchObject({
      monto: 198,
      cotizacion: { descripcion: 'Custodia VIP Puerto Bolívar, por día', porDia: { dias: 3, tarifa: 66 } },
    });
  });

  describe('el tipo de custodia es obligatorio', () => {
    const hacienda = { ...viaje, tipo: 'HACIENDA' };
    const lineas = [c('Custodia VIP: Machala - Puerto Bolivar', 150), c('Custodia Hacienda Machala - Puerto Bolivar (por día)', 66)];
    it('un viaje de hacienda solo toma la línea de hacienda', () => {
      expect(sugerenciasDe(hacienda, [], lineas).map((s) => s.cotizacion?.descripcion)).toEqual(['Custodia Hacienda Machala - Puerto Bolivar (por día)']);
    });
    it('un viaje VIP solo toma la línea VIP', () => {
      expect(sugerenciasDe(viaje, [], lineas).map((s) => s.monto)).toEqual([150]);
    });
    it('sin una línea del mismo tipo no hay sugerencia por cotización y se pasa al historial del mismo tipo', () => {
      const r = sugerenciasDe({ ...viaje, tipo: 'PUERTO' }, [h(1, 80, { tipo: 'PUERTO' }), h(1, 95)], lineas);
      expect(r).toMatchObject([{ origen: 'CLIENTE', monto: 80 }]);
    });
    it('una línea que nombra dos tipos o ninguno no se sugiere', () => {
      expect(sugerenciasDe(viaje, [], [c('Custodia VIP y hacienda Machala - Puerto Bolivar', 120), c('Custodia móvil Machala - Puerto Bolivar', 90)])).toEqual([]);
    });
    it('«Puerto Bolívar» es una ciudad, no el tipo «puerto»', () => {
      expect(tiposDeLinea('Custodia VIP Machala - Puerto Bolívar')).toEqual(['VIP']);
      expect(tiposDeLinea('Custodia de contenedores al puerto de Guayaquil')).toEqual(['PUERTO']);
      expect(tiposDeLinea('Escolta finca bananera', ['Machala'])).toEqual(['HACIENDA']);
    });
  });

  describe('líneas del Cotizador de custodia', () => {
    const linea = (descripcion: string, entrada: Record<string, unknown>) => ({ ...c(descripcion, 100), entrada });
    it('usa el tipo guardado en la línea, aunque el texto no lo diga', () => {
      const lineas = [linea('Custodia especial: Machala → Puerto Bolívar', { tipo: 'VIP' })];
      expect(sugerenciasDe(viaje, [], lineas)).toHaveLength(1);
      expect(sugerenciasDe({ ...viaje, tipo: 'HACIENDA' }, [], lineas)).toEqual([]);
    });
    it('una línea vieja sin tipo solo sale si coincide la ruta, y con aviso', () => {
      const vieja = linea('Servicio de custodia móvil: Machala → Puerto Bolívar (12 km)', { origen: 'Machala', destino: 'Puerto Bolívar' });
      expect(sugerenciasDe(viaje, [], [vieja])[0]).toMatchObject({ monto: 100, cotizacion: { aviso: 'Sin tipo en la cotización: revísalo' } });
      expect(sugerenciasDe({ ...viaje, ciudadSalida: 'Guayaquil' }, [], [vieja])).toEqual([]);
    });
  });
});
