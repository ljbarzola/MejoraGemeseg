import * as fs from 'fs';
import * as path from 'path';
import {
  analizarLectura,
  cedulaMalEscritaEnNombre,
  clasificarDocumento,
  documentosClaveFaltantes,
  documentosDeArchivos,
  emparejarCarpetas,
  leerNombreCarpeta,
  parecidoNombres,
  periodosComoPersonas,
  porcentajeRotacion,
  rangoDeMes,
} from './padron.util';

describe('padron.util', () => {
  it('lee el nombre y la cédula de una carpeta en los tres formatos', () => {
    expect(leerNombreCarpeta('Perez Gomez Juan')).toEqual({ nombre: 'Perez Gomez Juan', cedula: null });
    expect(leerNombreCarpeta('Perez Gomez Juan - 0912345678')).toEqual({ nombre: 'Perez Gomez Juan', cedula: '0912345678' });
    expect(leerNombreCarpeta('Perez Gomez Juan - 0912345678 - Guardia')).toEqual({ nombre: 'Perez Gomez Juan', cedula: '0912345678' });
    expect(leerNombreCarpeta('0912345678')).toEqual({ nombre: '0912345678', cedula: '0912345678' });
  });

  it('clasifica los archivos solo por su nombre', () => {
    expect(clasificarDocumento('Cedula Luis Andrade.pdf')).toBe('CEDULA');
    expect(clasificarDocumento('CI Carla.pdf')).toBe('CEDULA');
    expect(clasificarDocumento('Contrato de trabajo.pdf')).toBe('CONTRATO');
    expect(clasificarDocumento('Certificado curso seguridad.pdf')).toBe('CERTIFICADO');
    expect(clasificarDocumento('Antecedentes penales.pdf')).toBe('ANTECEDENTES');
    expect(clasificarDocumento('algo raro.pdf')).toBe('OTRO');
  });

  it('no cuenta como documento los archivos internos del sistema', () => {
    const docs = documentosDeArchivos([
      { id: '1', name: 'datos.json' },
      { id: '2', name: 'Datos_Personales.json' },
      { id: '3', name: 'cedula.pdf', mimeType: 'application/pdf' },
    ]);
    expect(docs.map((d) => d.nombre)).toEqual(['cedula.pdf']);
  });

  it('dice qué documentos clave faltan', () => {
    expect(documentosClaveFaltantes(['CEDULA'])).toEqual(['CONTRATO', 'CERTIFICADO']);
    expect(documentosClaveFaltantes(['CEDULA', 'CONTRATO', 'CERTIFICADO'])).toEqual([]);
  });

  it('compara nombres sin importar orden, tildes ni mayúsculas', () => {
    expect(parecidoNombres('Pérez Gómez Juan', 'JUAN PEREZ GOMEZ')).toBe(1);
    expect(parecidoNombres('Pérez Gómez Juan', 'Mora Teresa')).toBe(0);
  });

  describe('emparejarCarpetas', () => {
    const personas = [
      { id: 1, nombre: 'Perez Gomez Juan', cedula: '0912345678', claveRrhh: '0912345678', driveCarpetaId: null },
      { id: 2, nombre: 'Mora Teresa', cedula: null, claveRrhh: null, driveCarpetaId: null },
      { id: 3, nombre: 'Lopez Ana', cedula: '0923456789', claveRrhh: null, driveCarpetaId: null },
      { id: 4, nombre: 'Sin Carpeta Pedro', cedula: null, claveRrhh: null, driveCarpetaId: null },
    ];

    it('usa primero la carpeta que RRHH ya tenía ligada, luego la cédula y luego el nombre', () => {
      const r = emparejarCarpetas(
        personas,
        [
          { folderId: 'F-RRHH', nombre: 'carpeta con otro nombre' },
          { folderId: 'F-CED', nombre: 'Lopez Ana - 0923456789' },
          { folderId: 'F-NOM', nombre: 'TERESA MORA' },
          { folderId: 'F-HUERFANA', nombre: 'Nadie Aqui' },
        ],
        new Map([['0912345678', 'F-RRHH']]),
      );
      expect(r.porPersona.get(1)).toEqual({ folderId: 'F-RRHH', vinculo: 'CARPETA_RRHH' });
      expect(r.porPersona.get(3)).toEqual({ folderId: 'F-CED', vinculo: 'CEDULA' });
      expect(r.porPersona.get(2)).toEqual({ folderId: 'F-NOM', vinculo: 'NOMBRE' });
      expect(r.porPersona.has(4)).toBe(false);
      expect(r.sinPersona.map((c) => c.folderId)).toEqual(['F-HUERFANA']);
    });

    it('no adivina: dos carpetas con el mismo nombre quedan ambiguas y sin emparejar', () => {
      const r = emparejarCarpetas(
        [personas[1]],
        [
          { folderId: 'A', nombre: 'Mora Teresa' },
          { folderId: 'B', nombre: 'Teresa Mora' },
        ],
        new Map(),
      );
      expect(r.porPersona.size).toBe(0);
      expect(r.ambiguas).toHaveLength(1);
    });

    it('una carpeta nunca se asigna a dos personas', () => {
      const r = emparejarCarpetas(
        [
          { id: 10, nombre: 'Mora Teresa', cedula: null, claveRrhh: null, driveCarpetaId: null },
          { id: 11, nombre: 'Teresa Mora', cedula: null, claveRrhh: null, driveCarpetaId: null },
        ],
        [{ folderId: 'A', nombre: 'Mora Teresa' }],
        new Map(),
      );
      expect(r.porPersona.size).toBe(0);
    });
  });

  it('arma el rango de un mes', () => {
    expect(rangoDeMes('2026-12')).toEqual({ mes: '2026-12', desde: '2026-12-01', hasta: '2026-12-31', cierreAnterior: '2026-11-30' });
    expect(rangoDeMes('2026-02')?.hasta).toBe('2026-02-28');
    expect(rangoDeMes('2026-13')).toBeNull();
    expect(rangoDeMes('basura')).toBeNull();
  });

  it('calcula la rotación y no divide entre cero', () => {
    expect(porcentajeRotacion(5, 58.5)).toBe(8.5);
    expect(porcentajeRotacion(4, 58.5)).toBe(6.8);
    expect(porcentajeRotacion(3, 0)).toBeNull();
  });
});

/**
 * Garantía de que la lectura de Drive del padrón NO escribe: el código de `padron/` no puede contener ninguna llamada de
 * escritura de Drive, y el cliente de lectura pide solo el scope `drive.readonly`.
 */
describe('lectura de Drive del padrón: solo lectura', () => {
  const dir = __dirname;
  const archivos = fs.readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'));

  it('ningún archivo de padron/ llama a crear, actualizar, borrar, copiar ni compartir en Drive', () => {
    const prohibido = /\.files\.(create|update|delete|copy|emptyTrash)\b|\.permissions\.|\.drives\.(create|update|delete)\b|\.revisions\.(update|delete)\b/;
    for (const f of archivos) {
      const texto = fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter((l) => !l.trim().startsWith('*') && !l.trim().startsWith('//')).join('\n');
      expect({ archivo: f, escribe: prohibido.test(texto) }).toEqual({ archivo: f, escribe: false });
    }
  });

  it('el cliente de lectura usa solo el scope drive.readonly y no descarga contenido', () => {
    const cliente = fs.readFileSync(path.join(dir, 'drive-solo-lectura.client.ts'), 'utf8');
    expect(cliente).toContain("'https://www.googleapis.com/auth/drive.readonly'");
    expect(cliente).not.toMatch(/auth\/drive['"]/);
    expect(cliente).not.toMatch(/alt:\s*['"]media['"]|\.export\(|\.files\.get\(/);
  });

  it('el servicio de lectura no usa el DriveService general (que sí puede escribir)', () => {
    const servicio = fs.readFileSync(path.join(dir, 'drive-lectura.service.ts'), 'utf8');
    expect(servicio).not.toMatch(/drive\.service/);
  });
});

describe('revisión de la lectura (analizarLectura)', () => {
  const persona = (o: Record<string, unknown>) => ({ id: 1, nombre: 'Perez Gomez Juan', cedula: '0912345678', claveRrhh: '0912345678', activo: true, area: 'SEGURIDAD' as const, driveCarpetaId: 'F1', driveVinculo: 'CEDULA', entidadListado: { nombre: 'Pichincha - Banco', folderId: null }, ...o });
  const carpeta = (o: Record<string, unknown>) => ({ folderId: 'F1', nombre: 'Perez Gomez Juan', origen: 'PRIVADA', entidadNombre: 'Pichincha - Banco', entidadFolderId: 'E1', tiposDocumentos: ['CEDULA', 'CONTRATO', 'CERTIFICADO'], archivosTotal: 3, truncada: false, error: null, leida: true, ...o });

  it('una carpeta en orden no tiene problemas', () => {
    const a = analizarLectura([persona({})], [carpeta({})]);
    expect(a.resumen).toMatchObject({ conCarpeta: 1, sinCarpeta: 0, todoBien: 1, conProblemas: 0 });
  });

  it('detecta entidad distinta, nombre distinto, cédula distinta y cédula mal escrita', () => {
    const a = analizarLectura([persona({})], [carpeta({ nombre: 'Lopez Ana - 0999999999', entidadNombre: 'Guayas - Otra' })]);
    const tipos = a.conCarpeta[0].problemas.map((p) => p.tipo);
    expect(tipos).toEqual(expect.arrayContaining(['ENTIDAD_DISTINTA', 'NOMBRE_DISTINTO', 'CEDULA_DISTINTA']));
    expect(cedulaMalEscritaEnNombre('Perez Juan - 171234567')?.largo).toBe(9);
    expect(cedulaMalEscritaEnNombre('Perez Juan - 1712345678')).toBeNull();
  });

  it('separa duplicadas, huérfanas y vacías, y aparta a los administrativos', () => {
    const a = analizarLectura(
      [persona({}), persona({ id: 2, nombre: 'Admin Uno', cedula: null, claveRrhh: null, area: 'ADMINISTRATIVO', driveCarpetaId: null })],
      [carpeta({ archivosTotal: 0, tiposDocumentos: [] }), carpeta({ folderId: 'F2', entidadNombre: 'Azuay - Otra' }), carpeta({ folderId: 'F3', nombre: 'Nadie Aqui' })],
    );
    expect(a.resumen.duplicadas).toBe(1);
    expect(a.resumen.huerfanas).toBe(1);
    expect(a.resumen.vacias).toBe(1);
    expect(a.resumen.administrativos).toEqual({ conCarpeta: 0, sinCarpeta: 1 });
  });
});

describe('periodosComoPersonas', () => {
  const base = { cedula: 'x', activo: true };
  it('quien salió y volvió aporta su salida pasada y su reingreso como filas distintas', () => {
    const personas = [{ ...base, id: 1, fechaIngreso: '2026-12-05', fechaSalida: null, motivoSalidaId: null }];
    const filas = periodosComoPersonas(personas, [
      { personaId: 1, fechaIngreso: '2026-03-01', fechaSalida: '2026-10-15', motivoSalidaId: 4 },
      { personaId: 1, fechaIngreso: '2026-12-05', fechaSalida: null, motivoSalidaId: null },
    ]);
    expect(filas).toHaveLength(2);
    expect(filas[0]).toMatchObject({ fechaIngreso: '2026-03-01', fechaSalida: '2026-10-15', motivoSalidaId: 4, activo: false });
    expect(filas[1]).toMatchObject({ fechaIngreso: '2026-12-05', fechaSalida: null, activo: true });
  });
  it('quien no tiene periodos queda tal cual y los de otra persona no se mezclan', () => {
    const personas = [
      { ...base, id: 1, fechaIngreso: '2026-01-01', fechaSalida: null, motivoSalidaId: null },
      { ...base, id: 2, fechaIngreso: '2026-02-01', fechaSalida: null, motivoSalidaId: null },
    ];
    const filas = periodosComoPersonas(personas, [{ personaId: 2, fechaIngreso: '2026-02-01', fechaSalida: '2026-06-30', motivoSalidaId: null }]);
    expect(filas[0]).toBe(personas[0]);
    expect(filas[1]).toMatchObject({ id: 2, fechaSalida: '2026-06-30', activo: false });
  });
});
