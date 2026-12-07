import {
  aplicarConfigSeguimiento,
  calcularProxima,
  cercaDePuntoRuta,
  CONFIG_SEGUIMIENTO_DEFECTO,
  cierraAlertaAtrasada,
  claveAtrasada,
  claveParada,
  construirMapa,
  distanciaM,
  enVentanaPurga,
  errorIntervaloMarcacion,
  estaAtrasada,
  evaluarQuietud,
  horaEcuador,
  marcacionesTardias,
  normalizarMotivosParada,
  resolverMotivosParada,
  segundosHasta,
  textoAlerta,
} from './custodias-seguimiento.util';

const MIN = 60_000;
const t = (iso: string) => new Date(iso);

describe('próxima marcación', () => {
  it('es la última marcación (o la salida) más el intervalo', () => {
    expect(calcularProxima(t('2026-12-03T19:00:00Z'), 30).toISOString()).toBe(
      '2026-12-03T19:30:00.000Z',
    );
  });

  it('cuenta los segundos con signo hasta la próxima', () => {
    const proxima = t('2026-12-03T19:30:00Z');
    expect(segundosHasta(proxima, t('2026-12-03T19:29:00Z'))).toBe(60);
    expect(segundosHasta(proxima, t('2026-12-03T19:31:30Z'))).toBe(-90);
    expect(segundosHasta(null, new Date())).toBeNull();
  });

  it('solo está atrasada pasada la hora más la tolerancia', () => {
    const proxima = t('2026-12-03T19:30:00Z');
    expect(estaAtrasada(proxima, 5, t('2026-12-03T19:34:59Z'))).toBe(false);
    expect(estaAtrasada(proxima, 5, t('2026-12-03T19:35:01Z'))).toBe(true);
    expect(estaAtrasada(proxima, 0, t('2026-12-03T19:30:01Z'))).toBe(true);
  });
});

describe('claves de alerta', () => {
  const vence = t('2026-12-03T19:30:00Z');

  it('hay una clave por cada intervalo vencido', () => {
    const base = `${vence.getTime() / 1000}`;
    expect(claveAtrasada(vence, t('2026-12-03T19:36:00Z'), 30)).toBe(
      `${base}:0`,
    );
    expect(claveAtrasada(vence, t('2026-12-03T19:59:59Z'), 30)).toBe(
      `${base}:0`,
    );
    expect(claveAtrasada(vence, t('2026-12-03T20:00:00Z'), 30)).toBe(
      `${base}:1`,
    );
    expect(claveAtrasada(vence, t('2026-12-03T20:45:00Z'), 30)).toBe(
      `${base}:2`,
    );
  });

  it('una marcación nueva (otra hora esperada) da otra clave aunque el contador vuelva a 0', () => {
    const otra = t('2026-12-03T20:10:00Z');
    expect(claveAtrasada(otra, t('2026-12-03T20:16:00Z'), 30)).not.toBe(
      claveAtrasada(vence, t('2026-12-03T19:36:00Z'), 30),
    );
  });

  it('la clave de la parada es el inicio de la parada en segundos', () => {
    expect(claveParada(t('2026-12-03T19:30:00Z'))).toBe(
      `p${t('2026-12-03T19:30:00Z').getTime() / 1000}`,
    );
  });
});

describe('cierra sola la alerta si la marcación fue a tiempo', () => {
  const vence = t('2026-12-03T19:30:00Z');

  it('una marcación hasta la hora más la tolerancia la cierra', () => {
    expect(cierraAlertaAtrasada(t('2026-12-03T19:28:00Z'), vence, 5, 30)).toBe(
      true,
    );
    expect(cierraAlertaAtrasada(t('2026-12-03T19:35:00Z'), vence, 5, 30)).toBe(
      true,
    );
  });

  it('una marcación fuera de la tolerancia no la cierra', () => {
    expect(cierraAlertaAtrasada(t('2026-12-03T19:36:00Z'), vence, 5, 30)).toBe(
      false,
    );
  });

  it('una marcación de otro intervalo (muy anterior) no la cierra', () => {
    expect(cierraAlertaAtrasada(t('2026-12-03T18:50:00Z'), vence, 5, 30)).toBe(
      false,
    );
  });
});

describe('hora de Ecuador y textos', () => {
  it('muestra la hora en UTC-5', () => {
    expect(horaEcuador(t('2026-12-03T19:30:00Z'))).toBe('14:30');
    expect(horaEcuador(t('2026-12-03T04:05:00Z'))).toBe('23:05');
  });

  it('arma los textos cortos de cada alerta', () => {
    expect(
      textoAlerta('MARCACION_ATRASADA', 'GEM-0009', t('2026-12-03T19:30:00Z')),
    ).toBe('GEM-0009 no marcó a las 14:30');
    expect(textoAlerta('CARGA_ALTERADA', 'GEM-0009', null)).toBe(
      'Carga alterada en GEM-0009',
    );
    expect(textoAlerta('PARADA_NO_AUTORIZADA', 'GEM-0009', null)).toBe(
      'Parada no autorizada en GEM-0009',
    );
  });
});

describe('intervalos y configuración', () => {
  it('en producción el intervalo mínimo es 5 y fuera de ella 1', () => {
    expect(errorIntervaloMarcacion(2, true)).toMatch(/entre 5 y 240/);
    expect(errorIntervaloMarcacion(2, false)).toBeNull();
    expect(errorIntervaloMarcacion(5, true)).toBeNull();
    expect(errorIntervaloMarcacion(241, false)).not.toBeNull();
    expect(errorIntervaloMarcacion(12.5, false)).not.toBeNull();
    expect(errorIntervaloMarcacion('30', false)).not.toBeNull();
  });

  it('nulo o ausente significa «el de la empresa»', () => {
    expect(errorIntervaloMarcacion(null, true)).toBeNull();
    expect(errorIntervaloMarcacion(undefined, true)).toBeNull();
  });

  it('aplica solo lo que llegó y valida los rangos', () => {
    const r = aplicarConfigSeguimiento(
      CONFIG_SEGUIMIENTO_DEFECTO,
      { intervaloMarcacionMin: 15, paradaRadioM: 200 },
      true,
    );
    expect(r).toMatchObject({
      intervaloMarcacionMin: 15,
      paradaRadioM: 200,
      paradaMinutos: 10,
    });
    expect(() =>
      aplicarConfigSeguimiento(
        CONFIG_SEGUIMIENTO_DEFECTO,
        { intervaloMarcacionMin: 3 },
        true,
      ),
    ).toThrow();
    expect(() =>
      aplicarConfigSeguimiento(
        CONFIG_SEGUIMIENTO_DEFECTO,
        { intervaloMarcacionMin: null },
        true,
      ),
    ).toThrow();
    expect(() =>
      aplicarConfigSeguimiento(
        CONFIG_SEGUIMIENTO_DEFECTO,
        { ubicacionAutoMin: 1 },
        true,
      ),
    ).toThrow();
    expect(() =>
      aplicarConfigSeguimiento(
        CONFIG_SEGUIMIENTO_DEFECTO,
        { ubicacionAutoMin: 1 },
        false,
      ),
    ).not.toThrow();
    expect(() =>
      aplicarConfigSeguimiento(
        CONFIG_SEGUIMIENTO_DEFECTO,
        { toleranciaMarcacionMin: 61 },
        false,
      ),
    ).toThrow();
    expect(() =>
      aplicarConfigSeguimiento(
        CONFIG_SEGUIMIENTO_DEFECTO,
        { paradaRadioM: 10 },
        false,
      ),
    ).toThrow();
  });

  it('limpia los motivos de parada: sin vacíos ni repetidos', () => {
    expect(
      normalizarMotivosParada(['  Gasolinera ', 'gasolinera', '', 'Comida']),
    ).toEqual(['Gasolinera', 'Comida']);
    expect(() => normalizarMotivosParada([])).toThrow();
    expect(() => normalizarMotivosParada('x')).toThrow();
    expect(() =>
      normalizarMotivosParada(
        Array.from({ length: 21 }, (_, i) => `Motivo ${i}`),
      ),
    ).toThrow();
  });

  it('sin motivos guardados usa los de por defecto', () => {
    expect(resolverMotivosParada(null)).toContain('Gasolinera');
    expect(resolverMotivosParada(['Peaje'])).toEqual(['Peaje']);
  });
});

describe('distancias y quietud', () => {
  const quito = { lat: -0.1807, lng: -78.4678 };

  it('calcula la distancia en metros', () => {
    expect(distanciaM(quito, quito)).toBeCloseTo(0, 3);
    // Un grado de latitud ≈ 111 km.
    expect(distanciaM({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeGreaterThan(
      110_000,
    );
    expect(distanciaM({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBeLessThan(
      112_000,
    );
  });

  it('el primer punto fija el ancla y no hay parada', () => {
    const r = evaluarQuietud(
      { paradaDesde: null, paradaLat: null, paradaLng: null },
      { ...quito, tomadaEn: t('2026-12-03T19:00:00Z') },
      10,
      150,
    );
    expect(r.enParada).toBe(false);
    expect(r.estado.paradaDesde?.toISOString()).toBe(
      '2026-12-03T19:00:00.000Z',
    );
  });

  it('quieto dentro del radio durante los minutos configurados es una parada', () => {
    let estado = {
      paradaDesde: null as Date | null,
      paradaLat: null as number | null,
      paradaLng: null as number | null,
    };
    let enParada = false;
    for (let m = 0; m <= 12; m += 4) {
      // Pequeñas variaciones de GPS (unos 10 m).
      const r = evaluarQuietud(
        estado,
        {
          lat: quito.lat + (m % 8 ? 0.00005 : 0),
          lng: quito.lng,
          tomadaEn: new Date(t('2026-12-03T19:00:00Z').getTime() + m * MIN),
        },
        10,
        150,
      );
      estado = r.estado;
      enParada = r.enParada;
    }
    expect(enParada).toBe(true);
    expect(estado.paradaDesde?.toISOString()).toBe('2026-12-03T19:00:00.000Z');
  });

  it('si se mueve fuera del radio la parada empieza de nuevo', () => {
    const previo = {
      paradaDesde: t('2026-12-03T19:00:00Z'),
      paradaLat: quito.lat,
      paradaLng: quito.lng,
    };
    const r = evaluarQuietud(
      previo,
      {
        lat: quito.lat + 0.01,
        lng: quito.lng,
        tomadaEn: t('2026-12-03T19:20:00Z'),
      },
      10,
      150,
    );
    expect(r.enParada).toBe(false);
    expect(r.estado.paradaDesde?.toISOString()).toBe(
      '2026-12-03T19:20:00.000Z',
    );
  });

  it('un punto más viejo que el ancla no cambia nada', () => {
    const previo = {
      paradaDesde: t('2026-12-03T19:00:00Z'),
      paradaLat: quito.lat,
      paradaLng: quito.lng,
    };
    const r = evaluarQuietud(
      previo,
      {
        lat: quito.lat + 0.5,
        lng: quito.lng,
        tomadaEn: t('2026-12-03T18:00:00Z'),
      },
      10,
      150,
    );
    expect(r.estado).toBe(previo);
    expect(r.enParada).toBe(false);
  });

  it('detecta si está cerca de un punto de la ruta', () => {
    const punto = { lat: quito.lat + 0.001, lng: quito.lng }; // ≈ 111 m
    expect(cercaDePuntoRuta(quito, [punto], 300)).toBe(true);
    expect(cercaDePuntoRuta(quito, [punto], 50)).toBe(false);
    expect(cercaDePuntoRuta(quito, [], 300)).toBe(false);
  });
});

describe('ventana de la limpieza', () => {
  it('solo entre las 03:00 y las 03:01 de Ecuador', () => {
    expect(enVentanaPurga(t('2026-12-03T08:00:30Z'))).toBe(true); // 03:00 Ecuador
    expect(enVentanaPurga(t('2026-12-03T08:01:30Z'))).toBe(true);
    expect(enVentanaPurga(t('2026-12-03T08:02:00Z'))).toBe(false);
    expect(enVentanaPurga(t('2026-12-03T03:00:00Z'))).toBe(false); // 22:00 Ecuador
  });
});

describe('mapa del recorrido', () => {
  const salida = t('2026-12-03T14:00:00Z');
  const ev = (
    clientUuid: string,
    tipo: string,
    min: number,
    extra: Record<string, unknown> = {},
  ) => ({
    clientUuid,
    tipo,
    novedadTipo: null as string | null,
    puntoNombre: null as string | null,
    texto: null as string | null,
    ocurridoEn: new Date(salida.getTime() + min * MIN),
    lat: -0.18 + min / 10000,
    lng: -78.46,
    precisionM: 10,
    datos: null as unknown,
    ...extra,
  });

  it('marca como tardía la marcación hecha fuera de intervalo más tolerancia', () => {
    const tardias = marcacionesTardias(
      salida,
      [
        { clientUuid: 'm1', ocurridoEn: new Date(salida.getTime() + 29 * MIN) }, // a tiempo
        {
          clientUuid: 'm2',
          ocurridoEn: new Date(salida.getTime() + 29 * MIN + 40 * MIN),
        }, // 40 > 30 + 5
      ],
      30,
      5,
    );
    expect([...tardias]).toEqual(['m2']);
  });

  it('clasifica los puntos por clase y arma la línea en orden de tiempo', () => {
    const { puntos, polilinea } = construirMapa({
      eventos: [
        ev('s', 'SALIDA', 0),
        ev('m1', 'MARCACION', 29, { datos: { intacta: true } }),
        ev('m2', 'MARCACION', 70, { datos: { intacta: true } }), // tardía
        ev('m3', 'MARCACION', 95, { datos: { intacta: false } }),
        ev('p1', 'NOVEDAD', 80, {
          novedadTipo: 'PARADA',
          texto: 'baño',
          datos: { motivo: 'Descanso', autorizada: false },
        }),
        ev('p2', 'NOVEDAD', 85, {
          novedadTipo: 'PARADA',
          datos: { motivo: 'Gasolinera', autorizada: true },
        }),
        ev('l', 'LLEGADA', 120),
      ],
      ubicacionesAuto: [
        {
          lat: -0.181,
          lng: -78.46,
          precisionM: 8,
          tomadaEn: new Date(salida.getTime() + 5 * MIN),
        },
      ],
      alertas: [
        {
          id: 1,
          tipo: 'PARADA_NO_AUTORIZADA',
          eventoUuid: 'p1',
          creadaEn: new Date(salida.getTime() + 80 * MIN),
          venceEn: null,
          lat: null,
          lng: null,
        },
        {
          id: 2,
          tipo: 'CARGA_ALTERADA',
          eventoUuid: 'm3',
          creadaEn: new Date(salida.getTime() + 95 * MIN),
          venceEn: null,
          lat: null,
          lng: null,
        },
        {
          id: 3,
          tipo: 'MARCACION_ATRASADA',
          eventoUuid: null,
          creadaEn: new Date(salida.getTime() + 40 * MIN),
          venceEn: new Date(salida.getTime() + 59 * MIN),
          lat: -0.182,
          lng: -78.46,
        },
      ],
      intervaloMin: 30,
      toleranciaMin: 5,
      guia: 'GEM-0009',
    });
    const clases = puntos.map((p) => p.clase);
    expect(clases).toEqual([
      'INICIO',
      'AUTO',
      'MARCACION',
      'ALERTA', // marcación atrasada en su última posición conocida (40 min)
      'MARCACION_TARDIA',
      'PARADA_NO_AUTORIZADA',
      'PARADA',
      'ALERTA', // carga alterada (marcación m3)
      'FIN',
    ]);
    expect(puntos.find((p) => p.alertaId === 1)?.clase).toBe(
      'PARADA_NO_AUTORIZADA',
    );
    expect(puntos.find((p) => p.alertaId === 3)?.etiqueta).toContain(
      'GEM-0009 no marcó a las',
    );
    // La alerta sin punto propio en el recorrido no entra en la línea: 8 puntos (todo menos esa).
    expect(polilinea).toHaveLength(8);
  });

  it('pinta amarilla la marcación tardía aunque no haya evento SALIDA (usa la salida del viaje) o haya una alerta que la cubra', () => {
    const base = {
      ubicacionesAuto: [],
      intervaloMin: 30,
      toleranciaMin: 5,
      guia: 'GEM-2',
    };
    // Sin evento SALIDA: sin la hora de salida del viaje la primera marcación nunca sería tardía.
    const conSalidaDelViaje = construirMapa({
      ...base,
      eventos: [ev('m1', 'MARCACION', 50, { datos: { intacta: true } })],
      alertas: [],
      salidaEn: salida,
    });
    expect(conSalidaDelViaje.puntos.map((p) => p.clase)).toEqual([
      'MARCACION_TARDIA',
    ]);
    // Sin salida conocida pero con una alerta «marcación atrasada» que cubre la hora de la marcación.
    const conAlerta = construirMapa({
      ...base,
      eventos: [ev('m1', 'MARCACION', 50, { datos: { intacta: true } })],
      alertas: [
        {
          id: 9,
          tipo: 'MARCACION_ATRASADA',
          eventoUuid: null,
          creadaEn: new Date(salida.getTime() + 40 * MIN),
          venceEn: new Date(salida.getTime() + 30 * MIN),
          lat: null,
          lng: null,
        },
      ],
    });
    expect(conAlerta.puntos.map((p) => p.clase)).toEqual(['MARCACION_TARDIA']);
    // A tiempo sigue verde.
    const aTiempo = construirMapa({
      ...base,
      eventos: [ev('m1', 'MARCACION', 29, { datos: { intacta: true } })],
      alertas: [],
      salidaEn: salida,
    });
    expect(aTiempo.puntos.map((p) => p.clase)).toEqual(['MARCACION']);
  });

  it('ignora los eventos sin coordenadas', () => {
    const { puntos } = construirMapa({
      eventos: [
        ev('s', 'SALIDA', 0, { lat: null, lng: null }),
        ev('l', 'LLEGADA', 10),
      ],
      ubicacionesAuto: [],
      alertas: [],
      intervaloMin: 30,
      toleranciaMin: 5,
      guia: 'GEM-1',
    });
    expect(puntos.map((p) => p.clase)).toEqual(['FIN']);
  });
});
