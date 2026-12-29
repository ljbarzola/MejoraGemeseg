import { cuerpoConEnlaces, textoAHtmlCorreo } from './correo-enlaces.util';

describe('enlaces en los correos', () => {
  const url = 'https://app.gemeseg.com/guia-fotos/rv1aGBI6SGKCdxSnM2YqYAUdWcoRoAQg8TAJKr8W1WM';

  it('deja la URL entera en el href y sola en su renglón', () => {
    const r = cuerpoConEnlaces(`Fotos del recorrido: ${url} (disponible hasta 22/03/2027)`);
    expect(r.bodyText).toBe(`Fotos del recorrido:\n${url}\n(disponible hasta 22/03/2027)`);
    expect(r.bodyHtml).toContain(`href="${url}"`);
    expect(r.bodyHtml).toContain('guia-fotos/');
  });

  it('no mete la puntuación final dentro del enlace y escapa el resto', () => {
    const r = cuerpoConEnlaces('<b> Mira https://app.gemeseg.com/tasks/5.');
    expect(r.bodyHtml).toContain('href="https://app.gemeseg.com/tasks/5"');
    expect(r.bodyHtml).toContain('&lt;b&gt;');
  });

  it.each(['\r\r\n', '\n', '\r\n'])('une la dirección partida antes de la ruta (salto %j)', (salto) => {
    const base = `https://app.gemeseg.com${salto}`; // con '\r\r\n' es el valor que tenía el secreto de producción
    const r = cuerpoConEnlaces(`Puedes verlo aquí: ${base}/tasks/126\n\nTu Perfil: ${base}/profile`);
    for (const completa of ['https://app.gemeseg.com/tasks/126', 'https://app.gemeseg.com/profile']) {
      expect(r.bodyHtml).toContain(`href="${completa}"`);
      expect(r.bodyHtml).toContain(`>${completa}</a>`);
      expect(r.bodyText).toContain(completa);
    }
    expect(textoAHtmlCorreo(`${base}/tasks/126`)).toContain('href="https://app.gemeseg.com/tasks/126"');
  });

  it('sin enlaces no cambia nada', () => {
    expect(cuerpoConEnlaces('Hola\nmundo')).toEqual({ bodyText: 'Hola\nmundo', bodyHtml: undefined });
  });
});
