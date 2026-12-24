import ExcelJS from 'exceljs';
import { leerLibroExcel } from './excel-hojas.util';
import { htmlDeLibro } from './libro-pdf.util';

describe('htmlDeLibro (PDF de un Excel ya armado)', () => {
  it('pinta cada hoja, conserva los ceros de una cédula y escapa el texto', async () => {
    const libro = new ExcelJS.Workbook();
    const a = libro.addWorksheet('Personas');
    a.addRow(['Cédula', 'Nombre', 'Monto']);
    a.addRow(['0912345678', '<b>Ana</b>', 1234.5]);
    a.getCell('C2').numFmt = '#,##0.00';
    libro.addWorksheet('Resumen').addRow(['Total']);

    const html = htmlDeLibro('Informe', await leerLibroExcel(Buffer.from(await libro.xlsx.writeBuffer())));

    expect(html).toContain('<h2>Personas</h2>');
    expect(html).toContain('<h2>Resumen</h2>');
    expect(html).toContain('>0912345678</td>');
    expect(html).toContain('>1.234,50</td>');
    expect(html).toContain('&lt;b&gt;Ana&lt;/b&gt;');
  });
});
