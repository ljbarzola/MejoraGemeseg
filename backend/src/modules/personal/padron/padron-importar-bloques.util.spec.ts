import { ajustarMapa, armarHoja, FilaHoja, pareceCedula } from './padron-importar-bloques.util';
import { emparejarColumnas, emparejarEntidad, enmascararMuestra, leerCedula, leerRespuestaFilas } from './padron-importar.util';

// Cédulas ficticias con dígito verificador correcto.
const C = ['0931007918', '0931015838', '0931023758', '0931031678', '0931039598', '0931047518'];

/** Arma las filas de una hoja; una fila vacía se salta (deja el hueco en la numeración, como en el Excel). */
const hoja = (...filas: string[][]): FilaHoja[] =>
  filas.map((celdas, i) => ({ fila: i + 1, celdas })).filter((f) => f.celdas.some(Boolean));

const mapaDe = (h: ReturnType<typeof armarHoja>) =>
  ajustarMapa(
    emparejarColumnas(h.encabezados.map((e, i) => ({ indice: i, encabezado: /^Columna \d+$/.test(e) ? '' : e, muestras: h.filas.map((f) => f.celdas[i]).filter(Boolean) }))),
    h.encabezados,
    h.filas,
  );
/** Valor del campo en cada persona. */
const campo = (h: ReturnType<typeof armarHoja>, clave: string) => {
  const i = mapaDe(h).indexOf(clave);
  return h.filas.map((f) => f.celdas[i] ?? '');
};

describe('armarHoja (listas por bloques y formatos no comunes)', () => {
  it('lista común: no salta a nadie ni inventa grupos', () => {
    const h = armarHoja(hoja(['Cédula', 'Apellidos', 'Nombres'], [C[0], 'PEREZ MORA', 'JUAN'], [C[1], 'LOPEZ VERA', 'ANA']));
    expect(h.filas).toHaveLength(2);
    expect(h.saltadas.map((s) => s.tipo)).toEqual(['ENCABEZADO']);
    expect(h.grupos).toEqual([]);
  });

  it('bloques por entidad con títulos repetidos, totales y firmas', () => {
    const h = armarHoja(hoja(
      ['LISTADO DE GUARDIAS POR ENTIDAD', '', ''],
      [],
      ['HOSPITAL EJEMPLO SUR', '', ''],
      ['N°', 'NOMBRES Y APELLIDOS', 'CEDULA'],
      ['1', 'JUAN PEREZ MORA', C[0]],
      ['2', 'ANA LOPEZ VERA', C[1]],
      ['', 'TOTAL: 2', ''],
      [],
      ['EJEMPLO AGENCIA CENTRO', '', ''],
      ['N°', 'NOMBRES Y APELLIDOS', 'CEDULA'],
      ['1', 'LUIS CEDENO ALAVA', C[2]],
      ['Observaciones: ninguna', '', ''],
      ['Elaborado por:', '', ''],
      ['Ing. Carla Ejemplo', '', ''],
    ));
    expect(h.filas.map((f) => f.grupo)).toEqual(['HOSPITAL EJEMPLO SUR', 'HOSPITAL EJEMPLO SUR', 'EJEMPLO AGENCIA CENTRO']);
    expect(campo(h, 'cedula')).toEqual([C[0], C[1], C[2]]);
    expect(h.saltadas.filter((s) => s.tipo === 'ENCABEZADO')).toHaveLength(2);
    expect(h.saltadas.filter((s) => s.tipo === 'NOTA').map((s) => s.texto)).toEqual(
      ['LISTADO DE GUARDIAS POR ENTIDAD', 'TOTAL: 2', 'Observaciones: ninguna', 'Elaborado por:', 'Ing. Carla Ejemplo'],
    );
  });

  it('columnas en otro orden entre bloques y «ENTIDAD:» con su valor', () => {
    const h = armarHoja(hoja(
      ['ENTIDAD:', 'TERMINAL EJEMPLO'],
      ['CEDULA', 'APELLIDOS', 'NOMBRES'],
      [C[0], 'PEREZ MORA', 'JUAN'],
      ['ENTIDAD: BIBLIOTECA EJEMPLO'],
      ['APELLIDOS', 'NOMBRES', 'CEDULA'],
      ['LOPEZ VERA', 'ANA', C[1]],
    ));
    expect(campo(h, 'cedula')).toEqual([C[0], C[1]]);
    expect(campo(h, 'apellidos')).toEqual(['PEREZ MORA', 'LOPEZ VERA']);
    expect(h.grupos).toEqual(['TERMINAL EJEMPLO', 'BIBLIOTECA EJEMPLO']);
  });

  it('sin ningún título de columna: la primera persona no se pierde', () => {
    const h = armarHoja(hoja(
      ['CONJUNTO LOS CEIBOS'],
      ['PEREZ MORA JUAN CARLOS', C[0]],
      ['LOPEZ VERA ANA LUCIA', C[1]],
      [],
      ['FABRICA ANDINA'],
      ['CEDENO ALAVA LUIS ALBERTO', C[2]],
    ));
    expect(h.sinEncabezado).toBe(true);
    expect(h.filas.map((f) => f.grupo)).toEqual(['CONJUNTO LOS CEIBOS', 'CONJUNTO LOS CEIBOS', 'FABRICA ANDINA']);
    expect(mapaDe(h)).toEqual(['apellidosNombres', 'cedula']);
  });

  it('un bloque sin títulos propios con la cédula en otra columna se acomoda', () => {
    const h = armarHoja(hoja(
      ['CEDULA', 'NOMBRE COMPLETO'],
      [C[0], 'JUAN PEREZ MORA'],
      [],
      ['PARQUE HISTORICO'],
      ['ANA LOPEZ VERA', C[1]],
      ['LUIS CEDENO ALAVA', C[2]],
    ));
    expect(campo(h, 'cedula')).toEqual([C[0], C[1], C[2]]);
  });

  it('portada arriba, encabezado en la fila 4 y totales y firmas al final', () => {
    const h = armarHoja(hoja(
      ['GEMESEG CIA. LTDA.'],
      ['Nómina de personal de seguridad - corte diciembre'],
      ['Fecha de corte:', '20/12/2026'],
      ['No.', 'CI', 'APELLIDOS Y NOMBRES', 'ENTIDAD'],
      ['1', C[0], 'PEREZ MORA JUAN', 'MUNICIPIO EJEMPLO'],
      ['', '', 'TOTAL GUARDIAS', '1'],
      ['', '_______________', '', ''],
      ['', 'Firma Jefe de Operaciones', '', 'Firma RRHH'],
    ));
    expect(h.filas).toHaveLength(1);
    expect(campo(h, 'grupo')).toEqual(['MUNICIPIO EJEMPLO']);
  });

  it('una persona sin cédula dentro del listado sigue siendo persona (saldrá con error, no se esconde)', () => {
    const h = armarHoja(hoja(['CEDULA', 'APELLIDOS', 'NOMBRES'], [C[0], 'PEREZ', 'JUAN'], ['', 'LOPEZ VERA', 'ANA'], [C[1], 'CEDENO', 'LUIS']));
    expect(h.filas).toHaveLength(3);
  });

  it('lista de solo nombres: cada fila es una persona, no un título', () => {
    const h = armarHoja(hoja(['NOMBRES Y APELLIDOS'], ['JUAN PEREZ MORA'], ['ANA LOPEZ VERA'], ['LUIS CEDENO ALAVA']));
    expect(h.filas).toHaveLength(3);
  });

  it('las filas dudosas se pueden decidir desde fuera (IA)', () => {
    const filas = hoja(['CEDULA', 'NOMBRE COMPLETO'], [C[0], 'JUAN PEREZ MORA'], ['MARIA AUXILIADORA'], [C[1], 'ANA LOPEZ VERA']);
    const sin = armarHoja(filas);
    expect(sin.dudosas).toEqual([{ fila: 3, texto: 'MARIA AUXILIADORA' }]);
    const con = armarHoja(filas, [], new Map([[3, 'grupo']]));
    expect(con.filas.map((f) => f.grupo)).toEqual([undefined, 'MARIA AUXILIADORA']);
  });
});

describe('apoyos', () => {
  it('reconoce cédulas con guiones, espacios o sin el cero, y no las fechas', () => {
    expect(pareceCedula('093100791-8')).toBe(true);
    expect(pareceCedula('09 3100 7918')).toBe(true);
    expect(pareceCedula('931007918')).toBe(true);
    expect(pareceCedula('2025-03-01')).toBe(false);
    expect(leerCedula('93100791-8')).toMatchObject({ valor: C[0], aviso: expect.stringContaining('cero') });
  });
  it('oculta las cifras aunque vengan separadas', () => {
    expect(enmascararMuestra('C.I. 093100791-8')).toBe('C.I. 999999999-9');
    expect(enmascararMuestra('09 3100 7918')).toBe('99 9999 9999');
  });
  it('lee solo las filas preguntadas de la respuesta de la IA', () => {
    expect([...leerRespuestaFilas('```json\n{"filas":{"3":"grupo","9":"persona","4":"otra"}}\n```', new Set([3, 4]))]).toEqual([[3, 'grupo']]);
    expect(leerRespuestaFilas('no sé', new Set([3])).size).toBe(0);
  });
});

describe('entidad y cédula', () => {
  const ENTIDADES = ['Guayas - Hospital General del Sur', 'Hospital General del Norte', 'Terminal Ejemplo S.A.'];

  it('empareja el título del bloque con la entidad del sistema sin adivinar entre dos parecidas', () => {
    expect(emparejarEntidad('HOSPITAL GENERAL EJEMPLO DEL SUR', ENTIDADES)).toBe(ENTIDADES[0]);
    expect(emparejarEntidad('terminal', ENTIDADES)).toBe(ENTIDADES[2]);
    expect(emparejarEntidad('Hospital General', ENTIDADES)).toBeNull();
    expect(emparejarEntidad('Museo Central', ENTIDADES)).toBeNull();
  });

  it('una cédula que no cuadra es un aviso, no un error', () => {
    expect(leerCedula('1234567890')).toEqual({ valor: '1234567890', aviso: 'Cédula inválida' });
    expect(leerCedula('TEMP-1')).toEqual({ valor: 'TEMP1', error: 'Cédula inválida' });
  });
});
