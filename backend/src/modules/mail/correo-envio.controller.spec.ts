import { CorreoEnvioController } from './correo-envio.controller';

jest.mock('./mail-deteccion.util', () => ({ ...jest.requireActual('./mail-deteccion.util'), detectarCorreo: jest.fn() }));
import { detectarCorreo } from './mail-deteccion.util';

describe('CorreoEnvioController.detectar', () => {
  const gmail = { esUsuarioWorkspace: jest.fn(async () => true) };
  const permisos = { hasSectionAccess: jest.fn(async () => true) };
  const controlador = new CorreoEnvioController({} as any, gmail as any, permisos as any);
  const req = { user: { companyId: 1 } };

  it('prueba primero Gmail API (la llamada a Google se simula) y devuelve el tipo detectado', async () => {
    (detectarCorreo as jest.Mock).mockImplementation(async (email: string, _r: unknown, esWorkspace: (e: string) => Promise<boolean>) => ({
      tipo: (await esWorkspace(email)) ? 'GOOGLE' : 'SMTP', host: null, mx: [],
    }));
    expect(await controlador.detectar('VENTAS', { email: ' sistemas@gemeseg.com ' }, req)).toEqual({ tipo: 'GOOGLE', host: null, mensaje: null });
    expect(gmail.esUsuarioWorkspace).toHaveBeenCalledWith('sistemas@gemeseg.com');
    gmail.esUsuarioWorkspace.mockResolvedValueOnce(false);
    expect((await controlador.detectar('VENTAS', { email: 'ventas@gemeseg.com' }, req)).tipo).toBe('SMTP');
  });

  it('sin MX o sin usuario de Workspace devuelve el mensaje corto', async () => {
    (detectarCorreo as jest.Mock).mockResolvedValueOnce({ tipo: 'SIN_MX', host: null, mx: [] });
    expect((await controlador.detectar('VENTAS', { email: 'a@no-existe.test' }, req)).mensaje).toMatch(/^No encontramos el servidor de correo/);
    (detectarCorreo as jest.Mock).mockResolvedValueOnce({ tipo: 'NO_WORKSPACE', host: null, mx: [] });
    expect((await controlador.detectar('VENTAS', { email: 'a@otra.com' }, req)).mensaje).toMatch(/Google Workspace/);
  });

  it('un correo mal escrito se rechaza', async () => {
    await expect(controlador.detectar('VENTAS', { email: 'sin-arroba' }, req)).rejects.toThrow('Escribe un correo válido');
  });
});

describe('CorreoEnvioController.probar', () => {
  const crear = () => {
    const gmail = { sendMail: jest.fn(async () => undefined) };
    const correos = { resolver: jest.fn(async () => ({ from: 'ventas@gemeseg.com', tipo: 'SMTP' })) };
    const permisos = { hasSectionAccess: jest.fn(async () => true) };
    const controlador = new CorreoEnvioController(correos as any, gmail as any, permisos as any);
    return { gmail, correos, permisos, controlador };
  };
  const req = (userId = 1) => ({ user: { companyId: 1, userId, email: 'leidy@gemeseg.com' } });
  const entorno = { NODE_ENV: process.env.NODE_ENV, CORREO_PRUEBA_PERMITIDOS: process.env.CORREO_PRUEBA_PERMITIDOS };
  afterEach(() => {
    process.env.NODE_ENV = entorno.NODE_ENV;
    if (entorno.CORREO_PRUEBA_PERMITIDOS === undefined) delete process.env.CORREO_PRUEBA_PERMITIDOS; else process.env.CORREO_PRUEBA_PERMITIDOS = entorno.CORREO_PRUEBA_PERMITIDOS;
  });

  it('en producción envía a cualquier dirección válida, con módulo, remitente y fecha en el correo', async () => {
    process.env.NODE_ENV = 'production';
    const { controlador, gmail } = crear();
    const r = await controlador.probar('VENTAS', { para: ' cliente@otra-empresa.com ' }, req());
    expect(r).toEqual({ ok: true, enviadoA: ['cliente@otra-empresa.com'], desde: 'ventas@gemeseg.com' });
    const envio = (gmail.sendMail.mock.calls as any[][])[0][0];
    expect(envio).toMatchObject({ to: ['cliente@otra-empresa.com'], modulo: 'VENTAS', companyId: 1 });
    expect(envio.subject).toContain('Prueba de envío desde Gemeseg');
    expect(envio.bodyText).toMatch(/módulo Ventas, remitente ventas@gemeseg\.com, .+/);
  });

  it('sin «para» usa el correo de quien pulsa; con varias direcciones o una mal escrita lo rechaza', async () => {
    process.env.NODE_ENV = 'production';
    const { controlador, gmail } = crear();
    expect((await controlador.probar('RRHH', {}, req())).enviadoA).toEqual(['leidy@gemeseg.com']);
    await expect(controlador.probar('RRHH', { para: 'a@b.com, c@d.com' }, req())).rejects.toThrow('un solo correo válido');
    await expect(controlador.probar('RRHH', { para: 'sin-arroba' }, req())).rejects.toThrow('un solo correo válido');
    expect(gmail.sendMail).toHaveBeenCalledTimes(1);
  });

  it('fuera de producción solo a CORREO_PRUEBA_PERMITIDOS y el mensaje lo explica', async () => {
    process.env.NODE_ENV = 'development';
    process.env.CORREO_PRUEBA_PERMITIDOS = 'test@gemeseg.com';
    const { controlador, gmail } = crear();
    await expect(controlador.probar('VENTAS', { para: 'otra@gemeseg.com' }, req())).rejects.toThrow(/Fuera de producción solo se puede enviar a las cuentas de prueba \(test@gemeseg\.com\)/);
    expect(gmail.sendMail).not.toHaveBeenCalled();
    expect((await controlador.probar('VENTAS', { para: 'TEST@gemeseg.com' }, req())).enviadoA).toEqual(['TEST@gemeseg.com']);
  });

  it('exige permiso de escribir y que la casilla exista (propia o general)', async () => {
    process.env.NODE_ENV = 'production';
    const a = crear();
    a.permisos.hasSectionAccess.mockResolvedValue(false);
    await expect(a.controlador.probar('GENERAL', { para: 'a@b.com' }, req())).rejects.toThrow('No tienes permiso');
    expect(a.permisos.hasSectionAccess).toHaveBeenCalledWith(expect.anything(), 'COMPANY_SETTINGS', 'write');
    const b = crear();
    b.correos.resolver.mockResolvedValue({ from: null } as any);
    await expect(b.controlador.probar('VENTAS', { para: 'a@b.com' }, req())).rejects.toThrow('Guarda primero');
  });

  it('máximo 5 pruebas por minuto por usuario (otro usuario no se ve afectado)', async () => {
    process.env.NODE_ENV = 'production';
    const { controlador, gmail } = crear();
    for (let i = 0; i < 5; i++) await controlador.probar('VENTAS', { para: 'a@b.com' }, req(7));
    await expect(controlador.probar('VENTAS', { para: 'a@b.com' }, req(7))).rejects.toThrow('demasiadas pruebas');
    await expect(controlador.probar('VENTAS', { para: 'a@b.com' }, req(7))).rejects.toMatchObject({ status: 429 });
    await controlador.probar('VENTAS', { para: 'a@b.com' }, req(8));
    expect(gmail.sendMail).toHaveBeenCalledTimes(6);
  });
});
