import { CorreoEnvioService } from './correo-envio.service';
import { detectarCorreo } from './mail-deteccion.util';
import { cifrarSecreto } from './mail-cred.util';
import type { SmtpMailService } from './smtp-mail.service';

jest.mock('./mail-deteccion.util', () => ({ ...jest.requireActual('./mail-deteccion.util'), detectarCorreo: jest.fn() }));
const detectar = detectarCorreo as jest.Mock;

const LLAVE = 'llave-de-prueba-de-al-menos-32-caracteres-ok';

/** Prisma de mentira: una tabla CorreoEnvioModulo en memoria y la casilla general de NotificationConfig. */
function montar(filas: Record<string, any>, general: { senderEmail: string | null; senderName: string | null } | null) {
  const prisma: any = {
    notificationConfig: { findUnique: jest.fn(async () => general) },
    // $queryRaw`... WHERE "companyId" = ${companyId} AND "modulo" = ${modulo}` → valores: [companyId, modulo]
    $queryRaw: jest.fn(async (_s: TemplateStringsArray, _c: number, modulo: string) => (filas[modulo] ? [filas[modulo]] : [])),
  };
  prisma.$executeRaw = jest.fn(async () => 1);
  const smtp = { verificar: jest.fn(async () => undefined), verificarAuto: jest.fn(async () => 587) } as unknown as SmtpMailService;
  return { servicio: new CorreoEnvioService(prisma, smtp), prisma, smtp };
}

const filaSmtp = (extra: Record<string, any> = {}) => ({
  senderEmail: 'ventas@gemeseg.com', senderName: 'Ventas', tipo: 'SMTP',
  smtpHost: 'mail.gemeseg.com', smtpPort: 465, smtpUser: 'ventas@gemeseg.com', smtpPass: cifrarSecreto('clave-ventas', LLAVE), ...extra,
});

describe('CorreoEnvioService.resolver con casillas SMTP', () => {
  const anterior = process.env.MAIL_CRED_KEY;
  const anteriorJwt = process.env.JWT_SECRET;
  beforeEach(() => { process.env.MAIL_CRED_KEY = LLAVE; detectar.mockReset(); });
  afterAll(() => {
    if (anterior === undefined) delete process.env.MAIL_CRED_KEY; else process.env.MAIL_CRED_KEY = anterior;
    if (anteriorJwt === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = anteriorJwt;
  });

  it('un módulo con casilla SMTP sale por SMTP con la contraseña descifrada solo en memoria', async () => {
    const { servicio } = montar({ VENTAS: filaSmtp() }, { senderEmail: 'general@gemeseg.com', senderName: null });
    const r = await servicio.resolver(1, 'VENTAS');
    expect(r).toMatchObject({ from: 'ventas@gemeseg.com', tipo: 'SMTP', origen: 'MODULO' });
    expect(r.smtp).toEqual({ host: 'mail.gemeseg.com', port: 465, user: 'ventas@gemeseg.com', pass: 'clave-ventas' });
  });

  it('un módulo de Google sigue saliendo por Google (sin datos SMTP)', async () => {
    const { servicio } = montar({ RRHH: { senderEmail: 'rrhh@gemeseg.com', senderName: null, tipo: 'GOOGLE' } }, null);
    const r = await servicio.resolver(1, 'RRHH');
    expect(r).toMatchObject({ from: 'rrhh@gemeseg.com', tipo: 'GOOGLE' });
    expect(r.smtp).toBeUndefined();
  });

  it('Custodias usa la casilla de Operaciones', async () => {
    const { servicio } = montar({ OPERACIONES: filaSmtp({ senderEmail: 'operaciones@gemeseg.com' }) }, null);
    expect((await servicio.resolver(1, 'CUSTODIAS')).from).toBe('operaciones@gemeseg.com');
  });

  it('sin casilla propia cae a la general; si la general es SMTP sale por SMTP', async () => {
    const { servicio } = montar({ GENERAL: filaSmtp({ senderEmail: 'general@gemeseg.com' }) }, { senderEmail: 'general@gemeseg.com', senderName: null });
    const r = await servicio.resolver(1, 'VENTAS');
    expect(r).toMatchObject({ from: 'general@gemeseg.com', tipo: 'SMTP', origen: 'GENERAL' });
    expect(r.smtp?.pass).toBe('clave-ventas');
  });

  it('sin MAIL_CRED_KEY ni JWT_SECRET no se puede usar y el aviso es corto (la app no se cae)', async () => {
    delete process.env.MAIL_CRED_KEY;
    delete process.env.JWT_SECRET;
    const { servicio } = montar({ VENTAS: filaSmtp() }, null);
    const r = await servicio.resolver(1, 'VENTAS');
    expect(r.tipo).toBe('SMTP');
    expect(r.smtp).toBeUndefined();
    expect(r.smtpError).toContain('llave');
  });

  it('sin MAIL_CRED_KEY, JWT_SECRET alcanza: guarda y vuelve a leer la contraseña', async () => {
    delete process.env.MAIL_CRED_KEY;
    process.env.JWT_SECRET = 'jwt-secret-de-produccion-de-prueba-123456';
    const { servicio, prisma } = montar({}, null);
    detectar.mockResolvedValue({ tipo: 'SMTP', host: 'mail.gemeseg.com', mx: ['mail.gemeseg.com'] });
    await servicio.guardar(1, 'VENTAS', { tipo: 'SMTP', senderEmail: 'ventas@gemeseg.com', smtp: { password: 'clave-jwt' } });
    const guardado = (prisma.$executeRaw as jest.Mock).mock.calls[0].find((v: unknown) => typeof v === 'string' && v.startsWith('v1:'));
    expect(guardado).toBeDefined();
    const { servicio: otro } = montar({ VENTAS: filaSmtp({ smtpPass: guardado }) }, null);
    expect((await otro.resolver(1, 'VENTAS')).smtp?.pass).toBe('clave-jwt');
  });

  it('con otra llave la contraseña no se puede leer y no se filtra', async () => {
    process.env.MAIL_CRED_KEY = 'otra-llave-distinta-de-al-menos-32-caracteres';
    const { servicio } = montar({ VENTAS: filaSmtp() }, null);
    const r = await servicio.resolver(1, 'VENTAS');
    expect(r.smtp).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain('clave-ventas');
  });

  it('obtener nunca devuelve la contraseña, solo si hay una guardada', async () => {
    const { servicio } = montar({ VENTAS: filaSmtp() }, null);
    const c = await servicio.obtener(1, 'VENTAS');
    expect(c.smtp).toEqual({ host: 'mail.gemeseg.com', port: 465, usuario: 'ventas@gemeseg.com', tienePassword: true });
    const texto = JSON.stringify(c);
    expect(texto).not.toContain('clave-ventas');
    expect(texto).not.toContain('v1:');
  });

  describe('guardar con servidor y puerto automáticos', () => {
    it('el servidor sale del MX y el puerto del que funcione (465, luego 587)', async () => {
      const { servicio, smtp, prisma } = montar({}, null);
      detectar.mockResolvedValue({ tipo: 'SMTP', host: 'mail.gemeseg.com', mx: ['mail.gemeseg.com'] });
      await servicio.guardar(1, 'VENTAS', { tipo: 'SMTP', senderEmail: 'ventas@gemeseg.com', smtp: { password: 'clave-ventas' } });
      expect(smtp.verificarAuto).toHaveBeenCalledWith({ host: 'mail.gemeseg.com', port: undefined, user: 'ventas@gemeseg.com', pass: 'clave-ventas' });
      expect(smtp.verificar).not.toHaveBeenCalled();
      const valores = (prisma.$executeRaw as jest.Mock).mock.calls[0];
      expect(valores).toEqual(expect.arrayContaining(['mail.gemeseg.com', 587, 'ventas@gemeseg.com']));
    });

    it('Gmail personal: servidor smtp.gmail.com, puerto automático y la contraseña de aplicación cifrada', async () => {
      const { servicio, smtp, prisma } = montar({}, null);
      detectar.mockResolvedValue({ tipo: 'GMAIL_PERSONAL', host: 'smtp.gmail.com', mx: [] });
      await servicio.guardar(1, 'VENTAS', { tipo: 'SMTP', senderEmail: 'persona@gmail.com', smtp: { password: 'abcd efgh ijkl mnop' } });
      expect(smtp.verificarAuto).toHaveBeenCalledWith({ host: 'smtp.gmail.com', port: undefined, user: 'persona@gmail.com', pass: 'abcd efgh ijkl mnop' });
      expect(JSON.stringify((prisma.$executeRaw as jest.Mock).mock.calls[0])).not.toContain('abcd efgh');
    });

    it('un correo de Google que no es usuario de Workspace no se guarda por servidor', async () => {
      const { servicio, prisma } = montar({}, null);
      detectar.mockResolvedValue({ tipo: 'NO_WORKSPACE', host: null, mx: ['aspmx.l.google.com'] });
      await expect(servicio.guardar(1, 'VENTAS', { tipo: 'SMTP', senderEmail: 'x@otra.com', smtp: { password: 'x' } })).rejects.toThrow(/Google Workspace/);
      expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });

    it('con servidor y puerto en Opciones avanzadas no consulta el MX ni prueba otro puerto', async () => {
      const { servicio, smtp } = montar({}, null);
      await servicio.guardar(1, 'VENTAS', { tipo: 'SMTP', senderEmail: 'ventas@gemeseg.com', smtp: { host: 'smtp.otro.com', port: 587, usuario: 'ventas', password: 'x' } });
      expect(detectar).not.toHaveBeenCalled();
      expect(smtp.verificarAuto).not.toHaveBeenCalled();
      expect(smtp.verificar).toHaveBeenCalledWith({ host: 'smtp.otro.com', port: 587, user: 'ventas', pass: 'x' });
    });

    it('sin MX avisa con el mensaje corto y no guarda', async () => {
      const { servicio, prisma } = montar({}, null);
      detectar.mockResolvedValue({ tipo: 'SIN_MX', host: null, mx: [] });
      await expect(servicio.guardar(1, 'VENTAS', { tipo: 'SMTP', senderEmail: 'a@no-existe.test', smtp: { password: 'x' } }))
        .rejects.toThrow('No encontramos el servidor de correo de ese dominio; revisa el correo o abre Opciones avanzadas.');
      expect(prisma.$executeRaw).not.toHaveBeenCalled();
    });

    it('la casilla ya guardada sigue usando su servidor y puerto al cambiar solo el nombre o la contraseña guardada se conserva', async () => {
      const { servicio, smtp } = montar({ VENTAS: filaSmtp({ smtpPort: 587 }) }, null);
      await servicio.guardar(1, 'VENTAS', { tipo: 'SMTP', senderEmail: 'ventas@gemeseg.com', senderName: 'Nuevo', smtp: {} });
      expect(detectar).not.toHaveBeenCalled();
      expect(smtp.verificar).toHaveBeenCalledWith({ host: 'mail.gemeseg.com', port: 587, user: 'ventas@gemeseg.com', pass: 'clave-ventas' });
    });
  });
});
