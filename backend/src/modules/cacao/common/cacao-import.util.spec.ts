import { leerTabla } from './cacao-import.util';

describe('leerTabla', () => {
  const columnas = [
    { clave: 'name', titulo: 'Nombre', requerida: true },
    { clave: 'idNumber', titulo: 'Identificación' },
  ];

  it('no toma como datos los títulos repetidos, los totales ni las firmas', async () => {
    const csv = [
      'Nombre;Identificación',
      'PROVEEDOR EJEMPLO UNO;0912345675',
      'Nombre;Identificación',
      'PROVEEDOR EJEMPLO DOS;',
      'TOTAL;2',
      'Elaborado por;EJEMPLO',
    ].join('\n');
    const { filas } = await leerTabla(Buffer.from(csv), columnas, 100);
    expect(filas.map((f) => f.celdas.name)).toEqual(['PROVEEDOR EJEMPLO UNO', 'PROVEEDOR EJEMPLO DOS']);
  });
});
