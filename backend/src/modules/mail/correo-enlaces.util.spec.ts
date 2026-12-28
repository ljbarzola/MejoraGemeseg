import { cuerpoConEnlaces } from './correo-enlaces.util';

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

  it('sin enlaces no cambia nada', () => {
    expect(cuerpoConEnlaces('Hola\nmundo')).toEqual({ bodyText: 'Hola\nmundo', bodyHtml: undefined });
  });
});
