import {
  PRIORIDAD,
  cambiosDeCuenta,
  clasificarSenal,
  diaEcuador,
  esDemorado,
  estadoEfectivo,
  evaluarHorario,
  evaluarPrueba,
  finDePrueba,
  instanteEcuador,
  promedioSegundos,
  sinSenalDePrueba,
  type CuentaComparable,
  type HorarioCuenta,
} from './central-motor.util';

const codigo = {
  nombre: 'Robo',
  prioridad: PRIORIDAD.URGENTE,
  suena: true,
  requiereAtencion: true,
};
const activa = { estado: 'ACTIVA' as const };

describe('clasificarSenal', () => {
  it('usa la definición del código', () => {
    expect(clasificarSenal('E130', codigo, activa)).toMatchObject({
      prioridad: 1,
      suena: true,
      motivo: 'CODIGO',
      requiereAtencion: true,
    });
  });
  it('un código informativo de una cuenta conocida no requiere atención', () => {
    expect(
      clasificarSenal('E401', { ...codigo, requiereAtencion: false }, activa)
        .requiereAtencion,
    ).toBe(false);
  });
  it('un código desconocido nunca se descarta', () => {
    expect(clasificarSenal('ZZZ', null, activa)).toMatchObject({
      requiereAtencion: true,
      motivo: 'CODIGO_DESCONOCIDO',
      suena: true,
    });
  });
  it('una cuenta desconocida entra a la bandeja aunque el código sea informativo', () => {
    const c = clasificarSenal(
      'E401',
      { ...codigo, prioridad: 4, suena: false, requiereAtencion: false },
      null,
    );
    expect(c).toMatchObject({
      requiereAtencion: true,
      motivo: 'CUENTA_DESCONOCIDA',
      suena: true,
      prioridad: PRIORIDAD.ALTA,
    });
  });
  it('una cuenta en prueba queda registrada pero no suena', () => {
    expect(clasificarSenal('E130', codigo, { estado: 'PRUEBA' })).toMatchObject(
      { suena: false, cuentaEnPrueba: true, requiereAtencion: true },
    );
    expect(clasificarSenal('ZZZ', null, { estado: 'PRUEBA' }).suena).toBe(
      false,
    );
  });
  it('una cuenta de baja solo se registra: ni bandeja ni sirena, aunque el código sea urgente o desconocido', () => {
    expect(clasificarSenal('E130', codigo, { estado: 'BAJA' })).toMatchObject({
      requiereAtencion: false,
      suena: false,
    });
    expect(clasificarSenal('ZZZ', null, { estado: 'BAJA' })).toMatchObject({
      requiereAtencion: false,
      suena: false,
    });
  });
});

describe('evaluarHorario (America/Guayaquil)', () => {
  // 2026-03-02 es lunes.
  const cuenta: HorarioCuenta = {
    id: 7,
    estado: 'ACTIVA',
    horaApertura: '08:00',
    horaCierre: '18:00',
    dias: [1, 2, 3, 4, 5],
    toleranciaMin: 15,
    creadoEn: new Date('2026-01-01T00:00:00Z'),
  };
  const ec = (dia: string, hora: string) => instanteEcuador(dia, hora);

  it('el día se calcula en hora de Ecuador', () => {
    expect(diaEcuador(new Date('2026-03-02T03:00:00Z'))).toBe('2026-03-01');
  });
  it('levanta «Aún no abrió» pasada la tolerancia y no antes', () => {
    expect(evaluarHorario(cuenta, [], ec('2026-03-02', '08:10'))).toEqual([]);
    expect(evaluarHorario(cuenta, [], ec('2026-03-02', '08:20'))).toMatchObject(
      [{ tipo: 'AUN_NO_ABRIO', clave: 'NO_ABRIO:7:2026-03-02' }],
    );
  });
  it('una apertura temprana evita el aviso', () => {
    expect(
      evaluarHorario(
        cuenta,
        [{ funcion: 'APERTURA', ocurridaEn: ec('2026-03-02', '07:30') }],
        ec('2026-03-02', '09:00'),
      ),
    ).toEqual([]);
  });
  it('levanta «Aún no cerró» solo si la última señal es una apertura', () => {
    const abrio = {
      funcion: 'APERTURA' as const,
      ocurridaEn: ec('2026-03-02', '07:55'),
    };
    const cerro = {
      funcion: 'CIERRE' as const,
      ocurridaEn: ec('2026-03-02', '17:50'),
    };
    expect(
      evaluarHorario(cuenta, [abrio], ec('2026-03-02', '18:30')),
    ).toMatchObject([{ tipo: 'AUN_NO_CERRO' }]);
    expect(
      evaluarHorario(cuenta, [abrio, cerro], ec('2026-03-02', '18:30')),
    ).toEqual([]);
  });
  it('la misma falta produce siempre la misma clave (no se duplica)', () => {
    const a = evaluarHorario(cuenta, [], ec('2026-03-02', '08:20'));
    const b = evaluarHorario(cuenta, [], ec('2026-03-02', '11:00'));
    expect(a[0].clave).toBe(b[0].clave);
  });
  it('no corre en días no laborables, en cuentas de baja ni para antes de crear la cuenta', () => {
    expect(evaluarHorario(cuenta, [], ec('2026-03-01', '09:00'))).toEqual([]);
    expect(
      evaluarHorario(
        { ...cuenta, estado: 'BAJA' },
        [],
        ec('2026-03-02', '09:00'),
      ),
    ).toEqual([]);
    expect(
      evaluarHorario(
        { ...cuenta, creadoEn: ec('2026-03-02', '08:30') },
        [],
        ec('2026-03-02', '09:00'),
      ),
    ).toEqual([]);
  });
  it('turno que cruza la medianoche: el cierre es del día siguiente', () => {
    const nocturna = { ...cuenta, horaApertura: '22:00', horaCierre: '06:00' };
    const abrio = {
      funcion: 'APERTURA' as const,
      ocurridaEn: ec('2026-03-02', '22:00'),
    };
    expect(
      evaluarHorario(nocturna, [abrio], ec('2026-03-02', '23:00')),
    ).toEqual([]);
    expect(
      evaluarHorario(nocturna, [abrio], ec('2026-03-03', '06:30')),
    ).toMatchObject([{ tipo: 'AUN_NO_CERRO', clave: 'NO_CERRO:7:2026-03-02' }]);
  });
});

describe('señal de prueba', () => {
  const cuenta = {
    id: 3,
    estado: 'ACTIVA' as const,
    pruebaCadaHoras: 24,
    creadoEn: new Date('2026-03-01T00:00:00Z'),
  };
  const ahora = new Date('2026-03-03T12:00:00Z');

  it('falla cuando pasó más que la frecuencia', () => {
    expect(
      sinSenalDePrueba(cuenta, new Date('2026-03-03T00:00:00Z'), ahora),
    ).toBe(false);
    expect(
      sinSenalDePrueba(cuenta, new Date('2026-03-02T00:00:00Z'), ahora),
    ).toBe(true);
  });
  it('sin frecuencia o de baja no falla', () => {
    expect(
      evaluarPrueba({ ...cuenta, pruebaCadaHoras: null }, null, ahora),
    ).toBeNull();
    expect(
      evaluarPrueba({ ...cuenta, estado: 'BAJA' }, null, ahora),
    ).toBeNull();
  });
  it('una clave por periodo sin señal', () => {
    const a = evaluarPrueba(cuenta, null, ahora);
    const b = evaluarPrueba(cuenta, null, new Date('2026-03-03T13:00:00Z'));
    const c = evaluarPrueba(cuenta, null, new Date('2026-03-04T13:00:00Z'));
    expect(a?.clave).toBe(b?.clave);
    expect(c?.clave).not.toBe(a?.clave);
  });
});

describe('demorados y tiempos', () => {
  const ahora = new Date('2026-03-02T12:00:00Z');
  it('demorado solo si sigue abierto', () => {
    const creadoEn = new Date('2026-03-02T11:40:00Z');
    expect(esDemorado({ estado: 'PENDIENTE', creadoEn }, 10, ahora)).toBe(true);
    expect(esDemorado({ estado: 'CERRADO', creadoEn }, 10, ahora)).toBe(false);
    expect(esDemorado({ estado: 'PENDIENTE', creadoEn }, 30, ahora)).toBe(
      false,
    );
  });
  it('promedia solo lo que tiene fin', () => {
    expect(
      promedioSegundos([
        { desde: ahora, hasta: new Date(ahora.getTime() + 60_000) },
        { desde: ahora, hasta: null },
      ]),
    ).toBe(60);
    expect(promedioSegundos([])).toBeNull();
  });
});

describe('prueba con vencimiento', () => {
  const ahora = new Date('2026-03-02T12:00:00Z');
  const antes = new Date('2026-03-02T11:59:00Z');
  const despues = new Date('2026-03-02T13:00:00Z');

  it('una prueba vencida vale como activa y la señal suena', () => {
    const estado = estadoEfectivo(
      { estado: 'PRUEBA', pruebaHasta: antes },
      ahora,
    );
    expect(estado).toBe('ACTIVA');
    expect(clasificarSenal('E130', codigo, { estado })).toMatchObject({
      suena: true,
      cuentaEnPrueba: false,
    });
  });
  it('vigente o sin fecha sigue en prueba', () => {
    expect(
      estadoEfectivo({ estado: 'PRUEBA', pruebaHasta: despues }, ahora),
    ).toBe('PRUEBA');
    expect(estadoEfectivo({ estado: 'PRUEBA', pruebaHasta: null }, ahora)).toBe(
      'PRUEBA',
    );
  });
  it('una puesta en prueba nueva exige una fecha futura', () => {
    const activaAntes = { estado: 'ACTIVA' as const, pruebaHasta: null };
    expect(finDePrueba(activaAntes, 'PRUEBA', null, ahora).error).toBeDefined();
    expect(finDePrueba(null, 'PRUEBA', antes, ahora).error).toBeDefined();
    expect(
      finDePrueba(
        { estado: 'PRUEBA', pruebaHasta: antes },
        'PRUEBA',
        null,
        ahora,
      ).error,
    ).toBeDefined();
    expect(finDePrueba(activaAntes, 'PRUEBA', despues, ahora)).toEqual({
      hasta: despues,
    });
  });
  it('la que ya estaba en prueba conserva lo suyo y al salir queda sin fecha', () => {
    expect(
      finDePrueba(
        { estado: 'PRUEBA', pruebaHasta: null },
        'PRUEBA',
        null,
        ahora,
      ),
    ).toEqual({ hasta: null });
    expect(
      finDePrueba(
        { estado: 'PRUEBA', pruebaHasta: despues },
        'PRUEBA',
        null,
        ahora,
      ),
    ).toEqual({ hasta: despues });
    expect(
      finDePrueba(
        { estado: 'PRUEBA', pruebaHasta: despues },
        'ACTIVA',
        despues,
        ahora,
      ),
    ).toEqual({ hasta: null });
  });
});

describe('bitácora de la cuenta', () => {
  const base: CuentaComparable = {
    numero: '1',
    nombre: 'Local',
    direccion: null,
    lat: null,
    lng: null,
    palabraClave: 'girasol',
    notas: null,
    estado: 'ACTIVA',
    pruebaHasta: null,
    horaApertura: null,
    horaCierre: null,
    dias: [1, 2],
    toleranciaMin: 15,
    pruebaCadaHoras: null,
    zonas: [],
    contactos: [],
    usuariosPanel: [],
    cliente: null,
    equipos: [{ tipo: 'CAMARA', ubicacion: 'Bodega', estado: 'INSTALADO' }],
  };

  it('sin cambios no anota nada', () => {
    expect(cambiosDeCuenta(base, { ...base, dias: [2, 1] })).toEqual([]);
  });
  it('nunca escribe la palabra clave', () => {
    expect(cambiosDeCuenta(base, { ...base, palabraClave: 'puente' })).toEqual([
      'Cambió la palabra clave',
    ]);
    expect(cambiosDeCuenta(null, base).join(' ')).not.toContain('girasol');
  });
  it('cuenta en lenguaje normal lo que cambió', () => {
    expect(
      cambiosDeCuenta(base, {
        ...base,
        estado: 'PRUEBA',
        pruebaHasta: new Date('2026-03-02T13:00:00Z'),
        contactos: [{ nombre: 'Ana Pérez', telefono: '099' }],
        equipos: [{ tipo: 'CAMARA', ubicacion: 'Bodega', estado: 'RETIRADO' }],
      }),
    ).toEqual([
      'Estado: Activa → En prueba hasta 02/03/2026 08:00',
      'Contactos: agregó a Ana Pérez',
      'Equipos: retiró Cámara · Bodega',
    ]);
  });
});
