import { limpiarUrlBase, urlFrontend } from './frontend-url.util';

describe('urlFrontend', () => {
  const original = process.env.FRONTEND_URL;
  afterEach(() => {
    if (original === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = original;
  });

  it.each(['https://app.gemeseg.com\r\r\n', 'https://app.gemeseg.com\n', 'https://app.gemeseg.com/\r\n', '  https://app.gemeseg.com// '])('limpia %j', (valor) => {
    process.env.FRONTEND_URL = valor;
    expect(urlFrontend()).toBe('https://app.gemeseg.com');
  });

  it('sin variable queda vacía', () => {
    delete process.env.FRONTEND_URL;
    expect(urlFrontend()).toBe('');
    expect(limpiarUrlBase(null)).toBe('');
  });
});
