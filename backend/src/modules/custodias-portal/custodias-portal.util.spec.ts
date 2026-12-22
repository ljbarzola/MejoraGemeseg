import type { PuntoMapa } from '../custodias/custodias-seguimiento.util';
import {
  HASH_CONTRASENA_FALSO,
  alcanceDelCliente,
  correoDefinirContrasena,
  destinoDeCorreoPermitido,
  enlaceDefinirContrasena,
  esCorreoPortalValido,
  esTokenEnlacePortal,
  etiquetaEventoPortal,
  generarTokenEnlacePortal,
  generarTokenSesionPortal,
  hashearContrasena,
  hashearTokenPortal,
  ipDePeticion,
  mapaParaCliente,
  motivoContrasenaDebil,
  normalizarCorreoPortal,
  textoRuta,
  tokenPortalDeCabecera,
  verificarContrasena,
} from './custodias-portal.util';

describe('tokens del portal', () => {
  it('el token de sesión lleva el prefijo cp_ y no se repite', () => {
    const a = generarTokenSesionPortal();
    const b = generarTokenSesionPortal();
    expect(a.startsWith('cp_')).toBe(true);
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThan(40);
  });

  it('el token del enlace no lleva prefijo y pasa su propia validación', () => {
    const t = generarTokenEnlacePortal();
    expect(t.startsWith('cp_')).toBe(false);
    expect(esTokenEnlacePortal(t)).toBe(true);
    expect(esTokenEnlacePortal('corto')).toBe(false);
    expect(esTokenEnlacePortal(`${t}!`)).toBe(false);
    expect(esTokenEnlacePortal(undefined)).toBe(false);
  });

  it('el hash es sha256 en hexadecimal, estable y distinto del token', () => {
    const t = generarTokenSesionPortal();
    const h = hashearTokenPortal(t);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashearTokenPortal(t)).toBe(h);
    expect(h).not.toContain(t);
  });

  it('lee el token de la cabecera Authorization solo si es Bearer cp_…', () => {
    const t = generarTokenSesionPortal();
    expect(tokenPortalDeCabecera(`Bearer ${t}`)).toBe(t);
    expect(tokenPortalDeCabecera(`  Bearer ${t}  `)).toBe(t);
    // Un JWT de la app, un token del celular (cd_) o uno de sesión de campo (cs_) NO sirven aquí.
    expect(
      tokenPortalDeCabecera(
        'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.abc.def',
      ),
    ).toBeNull();
    expect(tokenPortalDeCabecera(`Bearer cd_${'a'.repeat(30)}`)).toBeNull();
    expect(tokenPortalDeCabecera(`Bearer cs_${'a'.repeat(30)}`)).toBeNull();
    expect(tokenPortalDeCabecera(t)).toBeNull();
    expect(tokenPortalDeCabecera(undefined)).toBeNull();
    expect(tokenPortalDeCabecera(['x'])).toBeNull();
  });
});

describe('correo del portal', () => {
  it('normaliza a minúsculas y sin espacios', () => {
    expect(normalizarCorreoPortal('  Ana.Perez@Cliente.COM ')).toBe(
      'ana.perez@cliente.com',
    );
    expect(normalizarCorreoPortal(undefined)).toBe('');
  });

  it('valida el formato', () => {
    expect(esCorreoPortalValido('ana@cliente.com')).toBe(true);
    expect(esCorreoPortalValido('ana@cliente')).toBe(false);
    expect(esCorreoPortalValido('ana cliente@x.com')).toBe(false);
    expect(esCorreoPortalValido('')).toBe(false);
    expect(esCorreoPortalValido(`${'a'.repeat(250)}@x.com`)).toBe(false);
  });
});

describe('reglas de la contraseña', () => {
  const ctx = { email: 'maria.lopez@cliente.com' };

  it('acepta una contraseña razonable', () => {
    expect(motivoContrasenaDebil('Puerto2026x', ctx)).toBeNull();
    expect(motivoContrasenaDebil('mi clave segura 7', ctx)).toBeNull();
  });

  it('exige 8 caracteres como mínimo y 128 como máximo', () => {
    expect(motivoContrasenaDebil('Ab1', ctx)).toMatch(/al menos 8/);
    expect(motivoContrasenaDebil('Ab1cdef', ctx)).toMatch(/al menos 8/);
    expect(motivoContrasenaDebil(`A1${'b'.repeat(130)}`, ctx)).toMatch(/128/);
    expect(motivoContrasenaDebil(undefined, ctx)).toMatch(/al menos 8/);
  });

  it('exige una letra y un número', () => {
    expect(motivoContrasenaDebil('solo letras aqui', ctx)).toMatch(
      /letra y un número/,
    );
    expect(motivoContrasenaDebil('94817263540', ctx)).toMatch(
      /letra y un número/,
    );
  });

  it('rechaza las comunes, las de un solo carácter y las de solo espacios', () => {
    expect(motivoContrasenaDebil('Password123', ctx)).toMatch(/muy común/);
    expect(motivoContrasenaDebil('Gemeseg123', ctx)).toMatch(/muy común/);
    expect(motivoContrasenaDebil('aaaaaaaa1', ctx)).toMatch(
      /fácil de adivinar/,
    );
    expect(motivoContrasenaDebil('        ', ctx)).toMatch(/espacios|letra/);
  });

  it('no deja usar la parte local del propio correo', () => {
    expect(motivoContrasenaDebil('maria.lopez2026', ctx)).toMatch(/correo/);
    expect(motivoContrasenaDebil('MARIA.LOPEZ-7', ctx)).toMatch(/correo/);
    // Una parte local muy corta no cuenta (daría falsos rechazos).
    expect(
      motivoContrasenaDebil('Puerto2026x', { email: 'jo@x.com' }),
    ).toBeNull();
  });
});

describe('hash de la contraseña', () => {
  it('verifica la correcta, rechaza la incorrecta y no guarda el texto', async () => {
    const h = await hashearContrasena('Puerto2026x');
    expect(h).toMatch(/^[0-9a-f]{32}:[0-9a-f]{128}$/);
    expect(h).not.toContain('Puerto2026x');
    expect(await verificarContrasena('Puerto2026x', h)).toBe(true);
    expect(await verificarContrasena('Puerto2026y', h)).toBe(false);
  });

  it('cada hash lleva su propia sal', async () => {
    expect(await hashearContrasena('Puerto2026x')).not.toBe(
      await hashearContrasena('Puerto2026x'),
    );
  });

  it('un hash mal formado, vacío o falso nunca coincide', async () => {
    expect(await verificarContrasena('x', null)).toBe(false);
    expect(await verificarContrasena('x', '')).toBe(false);
    expect(await verificarContrasena('x', 'sin-formato')).toBe(false);
    expect(await verificarContrasena('x', 'zz:zz')).toBe(false);
    expect(await verificarContrasena('', HASH_CONTRASENA_FALSO)).toBe(false);
  });
});

describe('alcanceDelCliente', () => {
  it('devuelve la empresa y el cliente de la sesión, listos para el where', () => {
    expect(alcanceDelCliente({ companyId: 3, salesClientId: 41 })).toEqual({
      companyId: 3,
      clienteId: 41,
      estado: { not: 'ANULADO' },
    });
  });

  it('con datos corruptos devuelve ids imposibles, nunca «todos los viajes»', () => {
    const casos: [unknown, unknown][] = [
      [0, 5],
      [3, 0],
      [undefined, 5],
      [3, null],
      [3.5, 5],
      [-2, 5],
    ];
    for (const [companyId, salesClientId] of casos) {
      const a = alcanceDelCliente({ companyId, salesClientId } as {
        companyId: number;
        salesClientId: number;
      });
      expect(a.companyId === -1 || a.clienteId === -1).toBe(true);
      expect(a.companyId).not.toBeUndefined();
      expect(a.clienteId).not.toBeUndefined();
    }
  });
});

describe('ipDePeticion', () => {
  it('toma la última dirección de x-forwarded-for (la que agrega Cloud Run)', () => {
    expect(
      ipDePeticion({
        headers: { 'x-forwarded-for': '1.1.1.1, 2.2.2.2' },
        ip: '9.9.9.9',
      }),
    ).toBe('2.2.2.2');
    expect(ipDePeticion({ headers: {}, ip: '9.9.9.9' })).toBe('9.9.9.9');
    expect(ipDePeticion({ headers: {} })).toBe('desconocida');
  });
});

describe('enlaces y correo', () => {
  it('arma el enlace de definir contraseña con el token y el slug', () => {
    expect(
      enlaceDefinirContrasena(
        'https://app.gemeseg.com/',
        'abc_DEF-1',
        'gemeseg',
      ),
    ).toBe(
      'https://app.gemeseg.com/portal/definir-contrasena?token=abc_DEF-1&empresa=gemeseg',
    );
    expect(enlaceDefinirContrasena('http://localhost:5173', 'tok')).toBe(
      'http://localhost:5173/portal/definir-contrasena?token=tok',
    );
  });

  it('el correo de invitación lleva el enlace, la vigencia y la firma de la empresa (no «Sistemas»)', () => {
    const c = correoDefinirContrasena({
      tipo: 'INVITACION',
      nombre: 'Ana',
      empresa: 'Gemeseg',
      enlace: 'https://x/portal/definir-contrasena?token=t',
      horas: 72,
    });
    expect(c.asunto).toContain('Gemeseg');
    expect(c.texto).toContain('https://x/portal/definir-contrasena?token=t');
    expect(c.texto).toContain('3 días');
    expect(c.texto).toContain('Hola Ana,');
    expect(c.texto.trim().endsWith('Gemeseg')).toBe(true);
    expect(c.texto).not.toContain('Sistemas');
  });

  it('el correo de restablecer dice cuántas horas vale', () => {
    const c = correoDefinirContrasena({
      tipo: 'RESTABLECER',
      nombre: '',
      empresa: 'Gemeseg',
      enlace: 'https://x/y',
      horas: 2,
    });
    expect(c.texto).toContain('2 horas');
    expect(c.texto).toContain('Hola,');
  });
});

describe('correo fuera de producción', () => {
  it('en pruebas solo sale a las cuentas permitidas (por defecto test@gemeseg.com)', () => {
    const e = { produccion: false, permitidosCrudo: undefined };
    expect(destinoDeCorreoPermitido('test@gemeseg.com', e).enviar).toBe(true);
    expect(destinoDeCorreoPermitido('TEST@gemeseg.com', e).enviar).toBe(true);
    expect(destinoDeCorreoPermitido('cliente@empresa.com', e).enviar).toBe(
      false,
    );
  });

  it('respeta la lista CORREO_PRUEBA_PERMITIDOS', () => {
    const e = { produccion: false, permitidosCrudo: 'a@x.com, b@x.com' };
    expect(destinoDeCorreoPermitido('b@x.com', e).enviar).toBe(true);
    expect(destinoDeCorreoPermitido('test@gemeseg.com', e).enviar).toBe(false);
    expect(destinoDeCorreoPermitido('c@x.com', e).permitidos).toEqual([
      'a@x.com',
      'b@x.com',
    ]);
  });

  it('en producción no se filtra nada', () => {
    expect(
      destinoDeCorreoPermitido('cliente@empresa.com', { produccion: true })
        .enviar,
    ).toBe(true);
  });
});

describe('mapaParaCliente', () => {
  const punto = (p: Partial<PuntoMapa>): PuntoMapa => ({
    clase: 'AUTO',
    lat: -2,
    lng: -79,
    precisionM: 10,
    en: '2026-12-01T10:00:00.000Z',
    etiqueta: 'x',
    detalle: 'texto interno del custodio',
    intacta: null,
    tipoAlerta: null,
    alertaId: null,
    ...p,
  });

  const base = {
    custodiaId: 7,
    numeroGuia: 'G-7',
    estado: 'EN_CAMINO',
    rutaPuntos: [{ id: 1, nombre: 'Peaje', lat: -2.1, lng: -79.9 }],
  };

  it('quita las alertas propias del sistema y sus puntos', () => {
    const m = mapaParaCliente({
      ...base,
      puntos: [
        punto({ clase: 'INICIO', etiqueta: 'Salida' }),
        punto({
          clase: 'ALERTA',
          etiqueta: 'Marcación atrasada',
          tipoAlerta: 'MARCACION_ATRASADA',
          alertaId: 5,
        }),
        punto({
          clase: 'FIN',
          etiqueta: 'Llegada',
          en: '2026-12-01T12:00:00.000Z',
        }),
      ],
    });
    expect(m.puntos.map((p) => p.clase)).toEqual(['INICIO', 'FIN']);
    expect(m.polilinea).toHaveLength(2);
  });

  it('una marcación tardía o con la carga alterada se ve como marcación normal', () => {
    const m = mapaParaCliente({
      ...base,
      puntos: [
        punto({
          clase: 'MARCACION_TARDIA',
          etiqueta: 'Marcación tardía',
          intacta: true,
        }),
        punto({
          clase: 'ALERTA',
          etiqueta: 'Marcación: carga alterada',
          intacta: false,
          alertaId: 9,
          tipoAlerta: 'CARGA_ALTERADA',
        }),
      ],
    });
    expect(m.puntos.map((p) => [p.clase, p.etiqueta])).toEqual([
      ['MARCACION', 'Marcación'],
      ['MARCACION', 'Marcación'],
    ]);
  });

  it('una parada no autorizada se ve como «Parada» y se oculta el texto del custodio', () => {
    const m = mapaParaCliente({
      ...base,
      puntos: [
        punto({
          clase: 'PARADA_NO_AUTORIZADA',
          etiqueta: 'Parada no autorizada',
          detalle: 'descanso',
        }),
      ],
    });
    expect(m.puntos[0]).toMatchObject({ clase: 'PARADA', etiqueta: 'Parada' });
    expect(JSON.stringify(m)).not.toContain('descanso');
    expect(JSON.stringify(m)).not.toContain('texto interno');
    expect(m.puntos[0]).not.toHaveProperty('detalle');
    expect(m.puntos[0]).not.toHaveProperty('alertaId');
    expect(m.puntos[0]).not.toHaveProperty('intacta');
  });

  it('no devuelve alertas ni ids internos de la ruta', () => {
    const m = mapaParaCliente({ ...base, puntos: [] }) as Record<
      string,
      unknown
    >;
    expect(m).not.toHaveProperty('alertas');
    expect(m.rutaPuntos).toEqual([{ nombre: 'Peaje', lat: -2.1, lng: -79.9 }]);
  });
});

describe('textos del viaje', () => {
  it('la ruta usa ciudades, luego direcciones, luego el nombre de la ruta', () => {
    expect(
      textoRuta({
        ciudadSalida: 'Guayaquil',
        ciudadLlegada: 'Machala',
        rutaNombre: 'GYE-MCH',
      }),
    ).toBe('Guayaquil → Machala');
    expect(
      textoRuta({ direccionSalida: 'Bodega 4', direccionLlegada: 'Puerto' }),
    ).toBe('Bodega 4 → Puerto');
    expect(
      textoRuta({ rutaNombre: 'GYE-MCH', ciudadSalida: 'Guayaquil' }),
    ).toBe('GYE-MCH');
    expect(textoRuta({})).toBe('');
  });

  it('el recorrido solo muestra hitos propios (nunca observaciones)', () => {
    expect(
      etiquetaEventoPortal({
        tipo: 'SALIDA',
        novedadTipo: null,
        puntoNombre: null,
      }),
    ).toBe('Salida');
    expect(
      etiquetaEventoPortal({
        tipo: 'PUNTO',
        novedadTipo: null,
        puntoNombre: 'Peaje Naranjal',
      }),
    ).toBe('Peaje Naranjal');
    expect(
      etiquetaEventoPortal({
        tipo: 'NOVEDAD',
        novedadTipo: 'RETEN',
        puntoNombre: null,
      }),
    ).toBe('Retén');
    expect(
      etiquetaEventoPortal({
        tipo: 'NOVEDAD',
        novedadTipo: 'XYZ',
        puntoNombre: null,
      }),
    ).toBe('Novedad');
    expect(
      etiquetaEventoPortal({
        tipo: 'OBSERVACION',
        novedadTipo: null,
        puntoNombre: null,
      }),
    ).toBeNull();
  });
});
