import {
  claveDeMarcador,
  encontrarBloquesFirmaCliente,
  insertarFirmasCliente,
  unirMarcadoresPartidos,
} from './ventas-marcadores.util';

describe('ventas-marcadores.util', () => {
  it('claveDeMarcador quita los espacios que el detector antiguo dejaba tras el punto', () => {
    expect(claveDeMarcador('Contrato.        Dirección del sitio protegido')).toBe('Contrato.Dirección del sitio protegido');
    expect(claveDeMarcador('  Cliente.Correo   electrónico ')).toBe('Cliente.Correo electrónico');
  });

  it('une un marcador partido en dos trozos de texto', () => {
    const xml =
      '<w:p><w:r><w:t xml:space="preserve">Dirección: </w:t></w:r><w:r><w:t xml:space="preserve">[Contrato.</w:t></w:r>' +
      '<w:r><w:t xml:space="preserve">Dirección del sitio protegido]</w:t></w:r></w:p>';
    const out = unirMarcadoresPartidos(xml, ['Contrato.        Dirección del sitio protegido']);
    expect(out).toContain('[Contrato.Dirección del sitio protegido]');
    expect(out).toContain('Dirección: ');
  });

  it('no toca corchetes que no son campos de la plantilla', () => {
    const xml = '<w:p><w:r><w:t>ver [anexo</w:t></w:r><w:r><w:t> B]</w:t></w:r></w:p>';
    expect(unirMarcadoresPartidos(xml, ['Cliente.Nombre'])).toBe(xml);
  });

  it('encuentra el bloque «EL CLIENTE» de una tabla y pone la firma antes de la tabla, con la sangría de su columna', () => {
    const celda = (txt: string) =>
      `<w:tc><w:p><w:r><w:t>${txt}</w:t></w:r></w:p></w:tc>`;
    const xml =
      '<w:p><w:r><w:t>Para constancia</w:t></w:r></w:p>' +
      '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4680"/><w:gridCol w:w="4680"/></w:tblGrid>' +
      `<w:tr>${celda('MEGAMONT')}${celda('EL CLIENTE')}</w:tr></w:tbl>`;
    const bloques = encontrarBloquesFirmaCliente(xml);
    expect(bloques).toHaveLength(1);
    // columna 2 empieza en 4680; el campo (2400 twips) se centra en sus 4680: 4680 + (4680-2400)/2
    expect(bloques[0].sangria).toBe(5820);
    const r = insertarFirmasCliente(xml, (n) => `{{signature:1:y:::firmacliente${n}:160:36}}`);
    expect(r.firmas).toBe(1);
    expect(r.xml.indexOf('firmacliente1')).toBeLessThan(r.xml.indexOf('<w:tbl>'));
  });
});
