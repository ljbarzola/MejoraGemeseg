import {
  cajaDe,
  construirBitacora,
  distanciaRecorridaM,
  duracionTexto,
  enlaceOsmPunto,
  enlaceOsmRecorrido,
  etiquetaDistancia,
  fechaHoraSegundos,
  grupoColor,
  horaDeBitacora,
  marcacionesEsperadas,
  nombreArchivoTrazabilidad,
  pasoAgradable,
  proyectar,
  zoomParaCaja,
  type EventoBitacora,
} from './custodias-trazabilidad.util';

// Las horas se escriben en UTC y el reporte las imprime en Ecuador (UTC-5): 21:00Z = 16:00 en Ecuador.
const t = (hhmm: string) => new Date(`2026-12-01T${hhmm}:00Z`);

describe('marcacionesEsperadas', () => {
  const base = { intervaloMin: 30, toleranciaMin: 5 };

  it('sin salida no se pueden calcular horas: solo las hechas', () => {
    const r = marcacionesEsperadas({
      ...base,
      salidaEn: null,
      hastaEn: null,
      marcaciones: [t('21:10')],
    });
    expect(r).toHaveLength(1);
    expect(r[0].cumplida).toBe(true);
  });

  it('marcaciones a tiempo: cada una cumple su hora y no sobra ninguna', () => {
    const r = marcacionesEsperadas({
      ...base,
      salidaEn: t('21:00'),
      hastaEn: t('22:20'),
      marcaciones: [t('21:29'), t('21:58')],
    });
    expect(r.map((x) => x.cumplida)).toEqual([true, true]);
    expect(r.every((x) => !x.tardia)).toBe(true);
    // La tercera hora (22:28) todavía no llegaba al terminar el servicio a las 22:20.
    expect(r).toHaveLength(2);
  });

  it('una hora que pasó entera sin marcar queda como no realizada', () => {
    const r = marcacionesEsperadas({
      ...base,
      salidaEn: t('21:00'),
      hastaEn: t('22:45'),
      marcaciones: [t('22:05')],
    });
    // 21:30 no se marcó (la marcación llegó a las 22:05, ya pasada la hora de las 22:00); 22:00 la cumple la de las 22:05;
    // después de ella la siguiente tocaba a las 22:35 (+5 = 22:40) y el servicio terminó a las 22:45: tampoco se hizo.
    expect(
      r.map((x) => [x.esperadaEn.toISOString().slice(11, 16), x.cumplida]),
    ).toEqual([
      ['21:30', false],
      ['22:00', true],
      ['22:35', false],
    ]);
    expect(r[1].tardia).toBe(false); // 22:05 está dentro de la tolerancia de 5 min
  });

  it('al terminar, la hora esperada que ya venció (con tolerancia) cuenta como no realizada', () => {
    const r = marcacionesEsperadas({
      ...base,
      salidaEn: t('21:00'),
      hastaEn: t('21:50'),
      marcaciones: [],
    });
    expect(r.map((x) => x.cumplida)).toEqual([false]);
    expect(r[0].esperadaEn.toISOString()).toContain('21:30');
  });

  it('llegar justo en la hora esperada no cuenta como no realizada (dentro de la tolerancia)', () => {
    const r = marcacionesEsperadas({
      ...base,
      salidaEn: t('21:00'),
      hastaEn: t('21:34'),
      marcaciones: [],
    });
    expect(r).toHaveLength(0);
  });

  it('una marcación pasada la tolerancia es tardía pero cumplida', () => {
    const r = marcacionesEsperadas({
      ...base,
      salidaEn: t('21:00'),
      hastaEn: t('21:55'),
      marcaciones: [t('21:42')],
    });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ cumplida: true, tardia: true });
  });

  it('una alerta que no coincide con ninguna hora calculada (intervalo cambiado) se agrega', () => {
    const r = marcacionesEsperadas({
      ...base,
      salidaEn: t('21:00'),
      hastaEn: t('21:20'),
      marcaciones: [],
      alertasVenceEn: [t('21:10')],
    });
    expect(r.map((x) => x.cumplida)).toEqual([false]);
  });

  it('una alerta que coincide con una hora calculada no se duplica', () => {
    const r = marcacionesEsperadas({
      ...base,
      salidaEn: t('21:00'),
      hastaEn: t('21:50'),
      marcaciones: [],
      alertasVenceEn: [t('21:30')],
    });
    expect(r).toHaveLength(1);
  });
});

describe('bitácora de trayecto', () => {
  const ev = (
    parcial: Partial<EventoBitacora> &
      Pick<EventoBitacora, 'tipo' | 'ocurridoEn'>,
  ): EventoBitacora => ({
    clientUuid: Math.random().toString(36),
    novedadTipo: null,
    puntoNombre: null,
    texto: null,
    lat: -2.16,
    lng: -79.91,
    datos: null,
    ...parcial,
  });

  it('ordena por hora, numera y marca el check de cada marcación', () => {
    const filas = construirBitacora({
      eventos: [
        ev({
          tipo: 'MARCACION',
          ocurridoEn: t('21:29'),
          texto: 'pasando el puente',
        }),
        ev({ tipo: 'SALIDA', ocurridoEn: t('21:00') }),
        ev({
          tipo: 'MARCACION',
          ocurridoEn: t('21:50'),
          datos: { intacta: false },
          texto: 'sello roto',
        }),
        ev({ tipo: 'LLEGADA', ocurridoEn: t('22:10') }),
      ],
      salidaEn: t('21:00'),
      intervaloMin: 30,
      toleranciaMin: 5,
    });
    expect(filas.map((f) => f.n)).toEqual([1, 2, 3, 4]);
    expect(filas.map((f) => f.check)).toEqual([null, 'OK', 'ALERTA', null]);
    expect(filas[1].detalle).toBe('pasando el puente');
    expect(filas[2].detalle).toBe('Carga alterada: sello roto');
    expect(filas[2].resaltar).toBe(true);
  });

  it('una marcación tardía lleva el check ámbar', () => {
    const filas = construirBitacora({
      eventos: [
        ev({ tipo: 'SALIDA', ocurridoEn: t('21:00') }),
        ev({ tipo: 'MARCACION', ocurridoEn: t('21:50') }),
      ],
      salidaEn: t('21:00'),
      intervaloMin: 30,
      toleranciaMin: 5,
    });
    expect(filas[1].check).toBe('TARDIA');
  });

  it('las paradas y novedades se describen y la parada no autorizada se resalta', () => {
    const filas = construirBitacora({
      eventos: [
        ev({
          tipo: 'NOVEDAD',
          novedadTipo: 'PARADA',
          ocurridoEn: t('21:10'),
          datos: { motivo: 'Gasolinera', autorizada: true },
        }),
        ev({
          tipo: 'NOVEDAD',
          novedadTipo: 'PARADA',
          ocurridoEn: t('21:20'),
          datos: { motivo: 'Comida', autorizada: false },
          texto: 'sin aviso',
        }),
        ev({
          tipo: 'NOVEDAD',
          novedadTipo: 'TRAFICO',
          ocurridoEn: t('21:30'),
          texto: 'accidente adelante',
        }),
      ],
      salidaEn: t('21:00'),
      intervaloMin: 30,
      toleranciaMin: 5,
    });
    expect(filas[0].detalle).toBe('Parada: Gasolinera');
    expect(filas[1].detalle).toBe('Parada no autorizada: Comida — sin aviso');
    expect(filas[1].resaltar).toBe(true);
    expect(filas[2].detalle).toBe('Novedad – Tráfico: accidente adelante');
  });

  it('con las no realizadas, se intercalan por su hora esperada', () => {
    const filas = construirBitacora({
      eventos: [
        ev({ tipo: 'SALIDA', ocurridoEn: t('21:00') }),
        ev({ tipo: 'LLEGADA', ocurridoEn: t('22:10') }),
      ],
      salidaEn: t('21:00'),
      intervaloMin: 30,
      toleranciaMin: 5,
      noRealizadas: [t('21:30')],
    });
    expect(filas.map((f) => f.check)).toEqual([null, 'NO_REALIZADA', null]);
    expect(filas[1].lat).toBeNull();
  });
});

describe('proyección del esquema del mapa', () => {
  it('un solo punto queda al centro y no revienta', () => {
    const p = proyectar([{ lat: -2.16, lng: -79.91 }], {
      ancho: 400,
      alto: 300,
      margen: 20,
    });
    expect(p.xy).toHaveLength(1);
    expect(p.xy[0].x).toBeCloseTo(200, 5);
    expect(p.xy[0].y).toBeCloseTo(150, 5);
    expect(Number.isFinite(p.metrosPorUnidad)).toBe(true);
  });

  it('el norte queda arriba y el este a la derecha, dentro del margen', () => {
    const puntos = [
      { lat: -2.16, lng: -79.92 },
      { lat: -2.15, lng: -79.9 },
    ];
    const p = proyectar(puntos, { ancho: 400, alto: 300, margen: 20 });
    expect(p.xy[1].x).toBeGreaterThan(p.xy[0].x);
    expect(p.xy[1].y).toBeLessThan(p.xy[0].y);
    for (const { x, y } of p.xy) {
      expect(x).toBeGreaterThanOrEqual(20 - 1e-6);
      expect(x).toBeLessThanOrEqual(380 + 1e-6);
      expect(y).toBeGreaterThanOrEqual(20 - 1e-6);
      expect(y).toBeLessThanOrEqual(280 + 1e-6);
    }
  });

  it('usa la misma escala en los dos ejes (las distancias no se deforman)', () => {
    // ~1 km al este y ~1 km al norte del origen
    const kmGradoLng = 1 / (111.32 * Math.cos((-2.15 * Math.PI) / 180));
    const puntos = [
      { lat: -2.15, lng: -79.9 },
      { lat: -2.15, lng: -79.9 + kmGradoLng },
      { lat: -2.15 + 1 / 110.57, lng: -79.9 },
    ];
    const p = proyectar(puntos, { ancho: 400, alto: 400, margen: 0 });
    const dx = Math.abs(p.xy[1].x - p.xy[0].x);
    const dy = Math.abs(p.xy[2].y - p.xy[0].y);
    expect(dx / dy).toBeGreaterThan(0.98);
    expect(dx / dy).toBeLessThan(1.02);
  });

  it('metrosPorUnidad permite dibujar una escala real', () => {
    const p = proyectar(
      [
        { lat: -2.15, lng: -79.9 },
        { lat: -2.15, lng: -79.89 },
      ],
      { ancho: 500, alto: 500, margen: 0 },
    );
    // 0,01 grado de longitud ≈ 1,11 km; en 500 unidades
    expect(p.metrosPorUnidad * 500).toBeGreaterThan(1000);
    expect(p.metrosPorUnidad * 500).toBeLessThan(1200);
  });

  it('sin puntos no hay nada que dibujar', () => {
    expect(proyectar([], { ancho: 100, alto: 100, margen: 5 }).xy).toEqual([]);
    expect(cajaDe([])).toBeNull();
  });
});

describe('escala, distancias y enlaces', () => {
  it('toma el número redondo más grande que cabe', () => {
    expect(pasoAgradable(730)).toBe(500);
    expect(pasoAgradable(1900)).toBe(1000);
    expect(pasoAgradable(2100)).toBe(2000);
    expect(pasoAgradable(0.4)).toBeCloseTo(0.2, 10);
    expect(pasoAgradable(0)).toBe(1);
  });

  it('escribe las distancias', () => {
    expect(etiquetaDistancia(500)).toBe('500 m');
    expect(etiquetaDistancia(2000)).toBe('2 km');
    expect(etiquetaDistancia(1500)).toBe('1,5 km');
  });

  it('suma los tramos del recorrido', () => {
    const m = distanciaRecorridaM([
      { lat: 0, lng: 0 },
      { lat: 0, lng: 0.01 },
      { lat: 0.01, lng: 0.01 },
    ]);
    expect(m).toBeGreaterThan(2200);
    expect(m).toBeLessThan(2250);
  });

  it('arma los enlaces a OpenStreetMap', () => {
    expect(enlaceOsmPunto(-2.1634826, -79.9134711)).toBe(
      'https://www.openstreetmap.org/?mlat=-2.163483&mlon=-79.913471#map=18/-2.163483/-79.913471',
    );
    const caja = cajaDe([
      { lat: -2.16, lng: -79.92 },
      { lat: -2.15, lng: -79.9 },
    ])!;
    expect(enlaceOsmRecorrido(caja)).toMatch(
      /^https:\/\/www\.openstreetmap\.org\/#map=\d+\/-2\.155000\/-79\.910000$/,
    );
  });

  it('el zoom se ajusta al tamaño de la zona', () => {
    const chico = zoomParaCaja({
      minLat: -2.1601,
      maxLat: -2.16,
      minLng: -79.9101,
      maxLng: -79.91,
    });
    const grande = zoomParaCaja({
      minLat: -2.5,
      maxLat: -2.0,
      minLng: -80.2,
      maxLng: -79.7,
    });
    expect(chico).toBeGreaterThan(grande);
    expect(chico).toBeLessThanOrEqual(18);
    expect(grande).toBeGreaterThanOrEqual(3);
  });

  it('agrupa las clases del mapa en los colores de la leyenda', () => {
    expect(grupoColor('INICIO')).toBe('inicio');
    expect(grupoColor('AUTO')).toBe('automatica');
    expect(grupoColor('MARCACION')).toBe('cumplida');
    expect(grupoColor('MARCACION_TARDIA')).toBe('alerta');
    expect(grupoColor('ALERTA')).toBe('alerta');
    expect(grupoColor('PARADA_NO_AUTORIZADA')).toBe('paradaNoAutorizada');
    expect(grupoColor('FIN')).toBe('fin');
    expect(grupoColor('PARADA')).toBe('otro');
  });
});

describe('textos', () => {
  it('imprime fechas y horas de Ecuador', () => {
    expect(fechaHoraSegundos(new Date('2026-12-01T21:20:44Z'))).toBe(
      '01/12/2026 16:20:44',
    );
    expect(fechaHoraSegundos(null)).toBe('—');
    const base = new Date('2026-12-01T21:00:00Z');
    expect(horaDeBitacora(new Date('2026-12-01T21:13:00Z'), base)).toBe(
      '16:13',
    );
    expect(horaDeBitacora(new Date('2026-12-02T10:05:00Z'), base)).toBe(
      '02/12 05:05',
    );
  });

  it('escribe la duración', () => {
    expect(duracionTexto(8 * 60_000 + 30_000)).toBe('0h 8m');
    expect(duracionTexto(5 * 3600_000 + 2 * 60_000)).toBe('5h 2m');
    expect(duracionTexto(27 * 3600_000 + 5 * 60_000)).toBe('1d 3h 5m');
    expect(duracionTexto(-5)).toBe('0h 0m');
  });

  it('arma el nombre del archivo sin tildes ni caracteres raros', () => {
    expect(
      nombreArchivoTrazabilidad('GEM-0009', 'Inmobiliaria Guangalá S.A.'),
    ).toBe('Trazabilidad_GEM-0009_Inmobiliaria_Guangala_S_A.pdf');
    expect(nombreArchivoTrazabilidad('GEM-0009', '')).toBe(
      'Trazabilidad_GEM-0009.pdf',
    );
  });
});
