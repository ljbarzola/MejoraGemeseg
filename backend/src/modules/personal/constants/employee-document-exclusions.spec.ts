import { esArchivoNoDocumento } from './employee-document-exclusions';

describe('esArchivoNoDocumento', () => {
  it('ignora el marcador de "quitar de la lista" y cualquier archivo de datos que haya quedado en la carpeta', () => {
    expect(esArchivoNoDocumento('no-mostrar-en-lista.txt')).toBe(true);
    expect(esArchivoNoDocumento('Algo.JSON')).toBe(true);
  });

  it('no ignora los documentos reales de la persona', () => {
    expect(esArchivoNoDocumento('Cedula.pdf')).toBe(false);
    expect(esArchivoNoDocumento('Contrato firmado.docx')).toBe(false);
    expect(esArchivoNoDocumento('')).toBe(false);
    expect(esArchivoNoDocumento(null)).toBe(false);
  });
});
