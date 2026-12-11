import { BadRequestException } from '@nestjs/common';
import { hkdfSync } from 'crypto';
import { levantarSmtpFalso, type SmtpFalso } from './smtp-falso';
import { hostSmtpValido, SmtpMailService } from './smtp-mail.service';
import { cifrarSecreto, descifrarSecreto, llaveCorreo, llaveDerivada } from './mail-cred.util';

describe('SmtpMailService (contra un servidor SMTP falso local)', () => {
  let falso: SmtpFalso;
  const servicio = new SmtpMailService();
  beforeAll(async () => { falso = await levantarSmtpFalso('ventas@gemeseg.com', 'clave-correcta'); });
  afterAll(async () => { await falso.cerrar(); });

  const cfg = (pass = 'clave-correcta', port?: number) => ({ host: '127.0.0.1', port: port ?? falso.port, user: 'ventas@gemeseg.com', pass });

  it('verify con datos correctos no lanza y no envía nada', async () => {
    const antes = falso.correos.length;
    await expect(servicio.verificar(cfg())).resolves.toBeUndefined();
    expect(falso.correos.length).toBe(antes);
  });

  it('verify con contraseña mala dice «Usuario o contraseña incorrectos»', async () => {
    await expect(servicio.verificar(cfg('mala'))).rejects.toThrow('Usuario o contraseña incorrectos.');
  });

  it('verify a un puerto cerrado dice no se pudo conectar a host:puerto', async () => {
    await expect(servicio.verificar(cfg('x', 1))).rejects.toThrow(/No se pudo conectar a 127\.0\.0\.1:1\./);
  });

  it('envía con el From (nombre y correo), HTML y adjunto correctos', async () => {
    await servicio.enviar(cfg(), {
      to: ['cliente@ejemplo.com'],
      subject: 'Guía de custodia ñ',
      bodyText: 'Hola texto',
      bodyHtml: '<p>Hola <b>html</b></p>',
      attachments: [{ filename: 'guía 1.pdf', contentType: 'application/pdf', content: Buffer.from('%PDF-falso') }],
      from: 'ventas@gemeseg.com',
      fromName: 'Ventas Gemeseg',
    });
    const c = falso.correos[falso.correos.length - 1];
    expect(c.from).toBe('ventas@gemeseg.com');
    expect(c.to).toEqual(['cliente@ejemplo.com']);
    expect(c.data).toMatch(/From: "?Ventas Gemeseg"? <ventas@gemeseg\.com>/);
    expect(c.data).toMatch(/Content-Type: text\/html/);
    expect(c.data).toMatch(/Content-Type: application\/pdf/);
    expect(c.data).toContain(Buffer.from('%PDF-falso').toString('base64'));
  });

  it('un error de envío es corto y no contiene la contraseña', async () => {
    const err = await servicio.enviar(cfg('mala'), { to: 'a@b.com', subject: 's', bodyText: 't', from: 'ventas@gemeseg.com' }).catch((e) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).not.toContain('mala');
    expect(err.message).toContain('Usuario o contraseña incorrectos.');
  });
});

describe('hostSmtpValido', () => {
  it('acepta nombres normales y en producción rechaza la red interna', () => {
    expect(hostSmtpValido('mail.gemeseg.com', true)).toBe(true);
    expect(hostSmtpValido('127.0.0.1', true)).toBe(false);
    expect(hostSmtpValido('localhost', true)).toBe(false);
    expect(hostSmtpValido('10.0.0.5', true)).toBe(false);
    expect(hostSmtpValido('127.0.0.1', false)).toBe(true);
    expect(hostSmtpValido('mal host', false)).toBe(false);
  });
});

describe('cifrado de la contraseña (AES-256-GCM)', () => {
  const llave = 'una-llave-de-prueba-de-al-menos-32-caracteres';
  it('cifra y descifra, y el cifrado no contiene el texto', () => {
    const c = cifrarSecreto('mi-clave', llave);
    expect(c).not.toContain('mi-clave');
    expect(c.startsWith('v1:')).toBe(true);
    expect(descifrarSecreto(c, llave)).toBe('mi-clave');
    expect(cifrarSecreto('mi-clave', llave)).not.toBe(c); // IV distinto cada vez
  });
  it('con otra llave o dato alterado falla', () => {
    const c = cifrarSecreto('mi-clave', llave);
    expect(() => descifrarSecreto(c, 'otra-llave-distinta-de-al-menos-32-caracteres')).toThrow();
    expect(() => descifrarSecreto(c.slice(0, -4) + 'AAAA', llave)).toThrow();
  });
  it('sin llave ni JWT_SECRET, o con llave corta, no hay cifrado', () => {
    expect(llaveCorreo('', '')).toBeNull();
    expect(llaveCorreo('corta', 'tambien-corto')).toBeNull();
    expect(llaveCorreo('a'.repeat(64), '')).toHaveLength(32);
    expect(() => cifrarSecreto('x', '', '')).toThrow(/MAIL_CRED_KEY/);
  });
});

describe('llave derivada de JWT_SECRET (HKDF, info «mail-cred-v1»)', () => {
  const jwt = 'un-jwt-secret-de-prueba-bastante-largo-1234567890';
  it('sin MAIL_CRED_KEY se deriva de JWT_SECRET: 32 bytes, siempre la misma y con el info fijo', () => {
    const llave = llaveCorreo('', jwt)!;
    expect(llave).toHaveLength(32);
    expect(llave.equals(llaveCorreo(undefined, jwt)!)).toBe(true);
    expect(llave.equals(llaveDerivada(jwt)!)).toBe(true);
    const esperada = Buffer.from(hkdfSync('sha256', Buffer.from(jwt), Buffer.alloc(0), Buffer.from('mail-cred-v1'), 32));
    expect(llave.equals(esperada)).toBe(true);
    // No es el JWT_SECRET ni su SHA-256 a secas: el info separa esta llave de cualquier otro uso del secreto.
    expect(llave.equals(Buffer.from(jwt).subarray(0, 32))).toBe(false);
  });
  it('otro JWT_SECRET da otra llave y un JWT_SECRET muy corto no sirve', () => {
    expect(llaveCorreo('', jwt)!.equals(llaveCorreo('', jwt + 'x')!)).toBe(false);
    expect(llaveCorreo('', 'corto')).toBeNull();
  });
  it('MAIL_CRED_KEY, si existe y es válida, tiene prioridad sobre JWT_SECRET', () => {
    const hex = 'ab'.repeat(32);
    expect(llaveCorreo(hex, jwt)!.equals(Buffer.from(hex, 'hex'))).toBe(true);
    expect(llaveCorreo(hex, jwt)!.equals(llaveDerivada(jwt)!)).toBe(false);
    // una MAIL_CRED_KEY inválida (corta) no bloquea: se usa la derivada
    expect(llaveCorreo('corta', jwt)!.equals(llaveDerivada(jwt)!)).toBe(true);
  });
  it('cifra y descifra solo con JWT_SECRET; con otro JWT_SECRET no se puede leer', () => {
    const c = cifrarSecreto('clave-correo', '', jwt);
    expect(c).not.toContain('clave-correo');
    expect(descifrarSecreto(c, '', jwt)).toBe('clave-correo');
    expect(() => descifrarSecreto(c, '', jwt + 'x')).toThrow();
  });
});

describe('SmtpMailService.verificarAuto', () => {
  it('si no hay nada escuchando en 465 ni en 587, avisa con un mensaje corto y sin la contraseña', async () => {
    const err = await new SmtpMailService().verificarAuto({ host: '127.0.0.1', user: 'a@b.com', pass: 'secreta-123' }).catch((e) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.message).toMatch(/No se pudo conectar a 127\.0\.0\.1 \(puertos 465 y 587\)/);
    expect(err.message).not.toContain('secreta-123');
  });
});
