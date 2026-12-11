import { detectarCorreo, dominioDe, esMxDeGoogle } from './mail-deteccion.util';

const mx = (...r: [string, number][]) => async () => r.map(([exchange, priority]) => ({ exchange, priority }));
const dnsNoDebeUsarse = async () => { throw new Error('no se debía consultar el DNS'); };

describe('detectarCorreo', () => {
  describe('1. Gmail API (usuario de nuestro Workspace) va primero', () => {
    it('si Gmail API puede impersonar la dirección → Google Workspace, aunque el MX sea DirectAdmin (gemeseg.com)', async () => {
      const esWorkspace = jest.fn(async () => true);
      const d = await detectarCorreo('sistemas@gemeseg.com', mx(['mail.gemeseg.com', 10]), esWorkspace);
      expect(d).toMatchObject({ tipo: 'GOOGLE', host: null });
      expect(esWorkspace).toHaveBeenCalledWith('sistemas@gemeseg.com');
    });

    it('si Gmail API no puede (no es usuario de Workspace, alias, no se puede delegar) → servidor de correo por MX', async () => {
      const d = await detectarCorreo('ventas@gemeseg.com', mx(['MX2.gemeseg.com.', 20], ['mail.gemeseg.com.', 10]), async () => false);
      expect(d).toEqual({ tipo: 'SMTP', host: 'mail.gemeseg.com', mx: ['mail.gemeseg.com', 'mx2.gemeseg.com'] });
    });

    it('MX de Google pero la dirección no existe en nuestro Workspace → NO_WORKSPACE (no se ofrece el MX de Google como servidor)', async () => {
      const d = await detectarCorreo('x@otra-empresa.com', mx(['aspmx.l.google.com', 1], ['alt1.aspmx.l.google.com', 5]), async () => false);
      expect(d).toMatchObject({ tipo: 'NO_WORKSPACE', host: null });
    });
  });

  describe('2. Gmail personal', () => {
    it('@gmail.com y @googlemail.com → SMTP de Google (contraseña de aplicación), sin intentar la delegación ni el DNS', async () => {
      const esWorkspace = jest.fn(async () => true);
      for (const correo of ['persona@gmail.com', 'persona@GoogleMail.com']) {
        expect(await detectarCorreo(correo, dnsNoDebeUsarse, esWorkspace)).toEqual({ tipo: 'GMAIL_PERSONAL', host: 'smtp.gmail.com', mx: [] });
      }
      expect(esWorkspace).not.toHaveBeenCalled();
    });
  });

  describe('3. Por el registro MX', () => {
    it('otro MX → servidor de correo con el MX de menor prioridad (sin punto final ni mayúsculas)', async () => {
      const d = await detectarCorreo('ventas@gemeseg.com', mx(['MX2.gemeseg.com.', 20], ['mail.gemeseg.com.', 10]));
      expect(d).toEqual({ tipo: 'SMTP', host: 'mail.gemeseg.com', mx: ['mail.gemeseg.com', 'mx2.gemeseg.com'] });
    });

    it('no confunde dominios parecidos a Google', async () => {
      expect(esMxDeGoogle('aspmx.l.google.com')).toBe(true);
      expect(esMxDeGoogle('mail.notgoogle.com')).toBe(false);
      expect(esMxDeGoogle('google.com.evil.net')).toBe(false);
      expect((await detectarCorreo('a@b.com', mx(['mail.googlex.com', 1]))).tipo).toBe('SMTP');
    });

    it('sin MX, con error de DNS, MX nulo o correo mal escrito → SIN_MX', async () => {
      const falla = async () => { throw Object.assign(new Error('queryMx ENODATA'), { code: 'ENODATA' }); };
      expect(await detectarCorreo('a@no-existe.test', falla, async () => false)).toEqual({ tipo: 'SIN_MX', host: null, mx: [] });
      expect((await detectarCorreo('a@b.com', async () => [])).tipo).toBe('SIN_MX');
      expect((await detectarCorreo('a@b.com', mx(['.', 0]))).tipo).toBe('SIN_MX');
      expect((await detectarCorreo('sin-arroba', mx(['mail.b.com', 1]))).tipo).toBe('SIN_MX');
    });
  });

  it('dominioDe saca el dominio en minúsculas', () => {
    expect(dominioDe(' Ventas@Gemeseg.COM ')).toBe('gemeseg.com');
    expect(dominioDe('a@b')).toBeNull();
  });
});
