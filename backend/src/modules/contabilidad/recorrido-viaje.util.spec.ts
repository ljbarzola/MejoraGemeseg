import { kmDeRecorrido, kmDeViaje, sinKmPorque, type PuntoGps } from './recorrido-viaje.util';
import { sugerenciaAutomatica } from './borrador-cotizador.util';
import { TARIFAS_CUSTODIA_POR_DEFECTO } from '../ventas/cotizador-custodia.util';

const t0 = new Date('2026-12-30T18:10:00Z').getTime();
/** n puntos automáticos cada minuto desde t0, avanzando `pasoM` metros hacia el norte cada vez. */
const recorrido = (n: number, pasoM: number, desdeMin = 0): PuntoGps[] =>
  Array.from({ length: n }, (_, i) => ({
    lat: -2.17 + (i * pasoM) / 111_320,
    lng: -79.92,
    en: new Date(t0 + (desdeMin + i) * 60_000),
    precisionM: 10,
    clase: 'UBICACION' as const,
  }));

const datos = (km: ReturnType<typeof kmDeViaje>, sinKm?: string) => ({
  tipo: 'HACIENDA', ciudadSalida: 'Guayaquil', ciudadLlegada: 'Machala', origenTexto: 'Guayaquil', origenFuente: '',
  custodios: 2, chofer: true, dias: 1, horas: 1, kmExtra: null, km, sinKm,
});

describe('recorrido-viaje.util: por qué no hay km', () => {
  it('con puntos pero sin moverse (pruebas en el mismo sitio) dice que el celular sí registró el recorrido', () => {
    const quieto = recorrido(17, 0.2); // 17 puntos, ~3 m en total
    expect(kmDeViaje(quieto, [], null, null)).toBeNull();
    expect(sinKmPorque(quieto)).toBe('el celular registró el recorrido (17 puntos), pero el vehículo casi no se movió (menos de 0,5 km): escribe los km en el cotizador');
    const r = sugerenciaAutomatica(datos(null, sinKmPorque(quieto)), TARIFAS_CUSTODIA_POR_DEFECTO);
    expect(r.sugerencia).toBeNull();
    expect(r.faltan).toContain('los km: el celular registró el recorrido (17 puntos), pero el vehículo casi no se movió (menos de 0,5 km): escribe los km en el cotizador');
  });

  it('sin ningún dato de ubicación lo dice así', () => {
    expect(sinKmPorque([])).toBe('no hay recorrido del celular ni ruta planificada: escribe los km en el cotizador');
    const r = sugerenciaAutomatica(datos(null), TARIFAS_CUSTODIA_POR_DEFECTO);
    expect(r.faltan).toContain('los km: no hay recorrido del celular ni ruta planificada: escribe los km en el cotizador');
  });

  it('si los puntos son de antes de la salida marcada, se miden igual (son de este viaje)', () => {
    const antes = recorrido(10, 300); // 2,7 km entre las 18:10 y las 18:19
    const salida = new Date(t0 + 60 * 60_000); // salida marcada una hora después
    const llegada = new Date(t0 + 61 * 60_000);
    expect(kmDeRecorrido(antes, salida, llegada)).toEqual({ km: 2.7, puntos: 10 });
  });

  it('con puntos dentro del intervalo usa solo esos', () => {
    const puntos = [...recorrido(5, 1000), ...recorrido(5, 300, 120).map((p) => ({ ...p, lat: p.lat + 1 }))];
    const r = kmDeRecorrido(puntos, new Date(t0), new Date(t0 + 4 * 60_000));
    expect(r).toEqual({ km: 4, puntos: 5 });
  });
});
