import {
  asuntoPorDocumentos,
  controlDocumentosVacio,
  correosPruebaPermitidos,
  diaLegible,
  esDiaValido,
  filtrarCorreosPorEntorno,
  lineaControlDocumento,
  listaDocumentos,
  normalizarControlDocumentos,
  normalizarDocumentos,
  resolverControlDocumentos,
  resolverDocumentosAutomaticos,
  unirDestinatarios,
} from './custodias-documentos.util';

describe('control de documentos', () => {
  it('imprime la línea completa solo con lo que está escrito', () => {
    expect(
      lineaControlDocumento({
        codigo: 'FOR-SC-119',
        version: '02',
        vigenteDesde: '2026-03-01',
        mostrar: true,
      }),
    ).toBe('Código: FOR-SC-119 · Versión 02 · Vigente desde 01/03/2026');
    expect(
      lineaControlDocumento({
        codigo: 'FOR-SC-119',
        version: '',
        vigenteDesde: null,
        mostrar: true,
      }),
    ).toBe('Código: FOR-SC-119');
  });

  it('no imprime nada si está vacío o desactivado', () => {
    expect(lineaControlDocumento(controlDocumentosVacio().GUIA)).toBeNull();
    expect(
      lineaControlDocumento({
        codigo: 'X',
        version: '1',
        vigenteDesde: null,
        mostrar: false,
      }),
    ).toBeNull();
    expect(lineaControlDocumento(null)).toBeNull();
  });

  it('valida días reales del calendario', () => {
    expect(esDiaValido('2026-03-01')).toBe(true);
    expect(esDiaValido('2026-02-30')).toBe(false);
    expect(esDiaValido('01/03/2026')).toBe(false);
    expect(diaLegible('2026-03-01')).toBe('01/03/2026');
    expect(diaLegible(null)).toBe('');
  });

  it('un PUT solo cambia lo que llega y conserva el resto', () => {
    const actual = resolverControlDocumentos({
      GUIA: {
        codigo: 'FOR-SC-100',
        version: '01',
        vigenteDesde: '2026-01-01',
        mostrar: true,
      },
    });
    const r = normalizarControlDocumentos(
      { TRAZABILIDAD: { codigo: ' FOR-SC-119 ', version: 2 } },
      actual,
    );
    expect(r.TRAZABILIDAD).toEqual({
      codigo: 'FOR-SC-119',
      version: '2',
      vigenteDesde: null,
      mostrar: true,
    });
    expect(r.GUIA.codigo).toBe('FOR-SC-100');
    // el original no se modifica
    expect(actual.TRAZABILIDAD.codigo).toBe('');
  });

  it('vaciar la fecha la deja en null y apagar «mostrar» se respeta', () => {
    const actual = resolverControlDocumentos({
      GUIA: {
        codigo: 'A',
        version: '1',
        vigenteDesde: '2026-01-01',
        mostrar: true,
      },
    });
    const r = normalizarControlDocumentos(
      { GUIA: { vigenteDesde: '', mostrar: false } },
      actual,
    );
    expect(r.GUIA.vigenteDesde).toBeNull();
    expect(r.GUIA.mostrar).toBe(false);
  });

  it('rechaza tipos, fechas y largos inválidos con mensajes en español', () => {
    const base = controlDocumentosVacio();
    expect(() => normalizarControlDocumentos({ OTRO: {} }, base)).toThrow(
      'no existe',
    );
    expect(() =>
      normalizarControlDocumentos(
        { GUIA: { vigenteDesde: '2026-13-01' } },
        base,
      ),
    ).toThrow('fecha de vigencia');
    expect(() =>
      normalizarControlDocumentos({ GUIA: { codigo: 'x'.repeat(41) } }, base),
    ).toThrow('40 caracteres');
    expect(() =>
      normalizarControlDocumentos({ GUIA: { mostrar: 'si' } }, base),
    ).toThrow();
    expect(() => normalizarControlDocumentos('x', base)).toThrow();
  });

  it('lo leído de la base se toma con tolerancia', () => {
    expect(resolverControlDocumentos(null)).toEqual(controlDocumentosVacio());
    expect(
      resolverControlDocumentos({
        GUIA: 'roto',
        TRAZABILIDAD: { codigo: 5, vigenteDesde: 'mal' },
      }).TRAZABILIDAD,
    ).toEqual({
      codigo: '',
      version: '',
      vigenteDesde: null,
      mostrar: true,
    });
  });
});

describe('documentos de un envío', () => {
  it('por defecto solo la guía, sin repetidos y con la guía primero', () => {
    expect(normalizarDocumentos(undefined)).toEqual(['GUIA']);
    expect(normalizarDocumentos(['TRAZABILIDAD', 'GUIA', 'GUIA'])).toEqual([
      'GUIA',
      'TRAZABILIDAD',
    ]);
  });

  it('rechaza una lista vacía o con un documento que no existe', () => {
    expect(() => normalizarDocumentos([])).toThrow('al menos un documento');
    expect(() => normalizarDocumentos(['FACTURA'])).toThrow('no existe');
    expect(() => normalizarDocumentos('GUIA')).toThrow();
  });

  it('el envío automático sin configurar manda los dos', () => {
    expect(resolverDocumentosAutomaticos(null)).toEqual([
      'GUIA',
      'TRAZABILIDAD',
    ]);
    expect(resolverDocumentosAutomaticos(['TRAZABILIDAD'])).toEqual([
      'TRAZABILIDAD',
    ]);
    expect(resolverDocumentosAutomaticos([])).toEqual(['GUIA', 'TRAZABILIDAD']);
  });

  it('arma la lista y el asunto', () => {
    expect(listaDocumentos(['GUIA'])).toBe('Guía de custodia');
    expect(listaDocumentos(['GUIA', 'TRAZABILIDAD'])).toBe(
      'Guía de custodia y reporte de trazabilidad',
    );
    expect(asuntoPorDocumentos(['GUIA'], 'Guía de custodia {guia}')).toBe(
      'Guía de custodia {guia}',
    );
    expect(
      asuntoPorDocumentos(['TRAZABILIDAD'], 'Guía de custodia {guia}'),
    ).toBe('Reporte de trazabilidad {guia}');
  });
});

describe('correos fuera de producción', () => {
  it('sin variable, solo la cuenta de prueba por defecto', () => {
    expect(correosPruebaPermitidos(undefined)).toEqual(['test@gemeseg.com']);
    expect(correosPruebaPermitidos('  ')).toEqual(['test@gemeseg.com']);
  });

  it('lee la variable separada por comas, sin repetidos y en minúsculas', () => {
    expect(correosPruebaPermitidos('A@x.com, b@x.com,a@x.com')).toEqual([
      'a@x.com',
      'b@x.com',
    ]);
  });

  it('fuera de producción omite lo que no está permitido', () => {
    const r = filtrarCorreosPorEntorno(
      ['Test@Gemeseg.com', 'cliente@empresa.com'],
      {
        produccion: false,
        permitidos: ['test@gemeseg.com'],
      },
    );
    expect(r.enviar).toEqual(['Test@Gemeseg.com']);
    expect(r.omitidos).toEqual(['cliente@empresa.com']);
  });

  it('en producción no filtra', () => {
    const r = filtrarCorreosPorEntorno(['cliente@empresa.com'], {
      produccion: true,
      permitidos: [],
    });
    expect(r.enviar).toEqual(['cliente@empresa.com']);
    expect(r.omitidos).toEqual([]);
  });

  it('si ninguno está permitido, no se envía a nadie', () => {
    const r = filtrarCorreosPorEntorno(['a@b.com'], {
      produccion: false,
      permitidos: ['test@gemeseg.com'],
    });
    expect(r.enviar).toEqual([]);
  });
});

describe('destinatarios sugeridos', () => {
  it('junta sin repetir y respeta el orden de las fuentes', () => {
    const lista = unirDestinatarios([
      [
        {
          correo: 'Cliente@x.com',
          nombre: 'X',
          etiqueta: 'Cliente · X',
          origen: 'CLIENTE',
          marcadoPorDefecto: true,
        },
      ],
      [
        {
          correo: 'cliente@x.com',
          nombre: 'Ana',
          etiqueta: 'Contacto · Ana',
          origen: 'CONTACTO',
          marcadoPorDefecto: false,
        },
        {
          correo: 'ana@x.com',
          nombre: 'Ana',
          etiqueta: 'Contacto · Ana',
          origen: 'CONTACTO',
          marcadoPorDefecto: false,
        },
      ],
    ]);
    expect(lista.map((d) => d.correo)).toEqual(['cliente@x.com', 'ana@x.com']);
    expect(lista[0].origen).toBe('CLIENTE');
  });
});
