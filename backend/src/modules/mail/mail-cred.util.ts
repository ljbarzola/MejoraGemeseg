import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'crypto';

/**
 * Cifrado de la contraseña de las casillas por servidor de correo (SMTP / DirectAdmin), 2026-12-10.
 *
 * AES-256-GCM. La llave es `MAIL_CRED_KEY` si existe (64 caracteres hexadecimales = 32 bytes, o cualquier texto de al menos
 * 32 caracteres, reducido a 32 bytes con SHA-256). Si no existe, se DERIVA de `JWT_SECRET` (que ya está en producción) con
 * HKDF-SHA256 y un `info` fijo («mail-cred-v1»), así el despliegue no depende de un secreto nuevo. Ojo: si se cambia
 * JWT_SECRET (y no hay MAIL_CRED_KEY), las contraseñas guardadas quedan ilegibles y hay que escribirlas otra vez.
 * Sin ninguna de las dos, el resto del sistema funciona igual: solo no se puede guardar ni usar una casilla SMTP.
 *
 * Formato guardado: `v1:<iv>:<etiqueta>:<cifrado>` (todo en base64). Nunca se devuelve al front ni se escribe en logs.
 */
const PREFIJO = 'v1';
const LARGO_MINIMO_TEXTO = 32;
const LARGO_MINIMO_JWT = 16;
export const INFO_LLAVE_DERIVADA = 'mail-cred-v1';

export class LlaveCorreoNoDisponibleError extends Error {
  constructor() {
    super('Falta la llave de cifrado del correo (MAIL_CRED_KEY o JWT_SECRET).');
    this.name = 'LlaveCorreoNoDisponibleError';
  }
}

/** Llave derivada de JWT_SECRET con HKDF-SHA256 y `info` fijo; null si no hay secreto utilizable. */
export function llaveDerivada(jwtSecret: string | undefined = process.env.JWT_SECRET): Buffer | null {
  const v = (jwtSecret ?? '').trim();
  if (v.length < LARGO_MINIMO_JWT) return null;
  return Buffer.from(hkdfSync('sha256', Buffer.from(v, 'utf8'), Buffer.alloc(0), Buffer.from(INFO_LLAVE_DERIVADA, 'utf8'), 32));
}

/**
 * La llave en bytes: MAIL_CRED_KEY si es válida; si no, la derivada de JWT_SECRET; si tampoco hay, null.
 * (Los parámetros existen para las pruebas: por defecto leen el entorno.)
 */
export function llaveCorreo(
  env: string | undefined = process.env.MAIL_CRED_KEY,
  jwtSecret: string | undefined = process.env.JWT_SECRET,
): Buffer | null {
  const v = (env ?? '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(v)) return Buffer.from(v, 'hex');
  if (v.length >= LARGO_MINIMO_TEXTO) return createHash('sha256').update(v, 'utf8').digest();
  return llaveDerivada(jwtSecret);
}

export const cifradoCorreoDisponible = (env?: string, jwtSecret?: string): boolean => llaveCorreo(env, jwtSecret) !== null;

export function cifrarSecreto(texto: string, env?: string, jwtSecret?: string): string {
  const llave = llaveCorreo(env, jwtSecret);
  if (!llave) throw new LlaveCorreoNoDisponibleError();
  const iv = randomBytes(12);
  const cifrador = createCipheriv('aes-256-gcm', llave, iv);
  const cifrado = Buffer.concat([cifrador.update(texto, 'utf8'), cifrador.final()]);
  const etiqueta = cifrador.getAuthTag();
  return [PREFIJO, iv.toString('base64'), etiqueta.toString('base64'), cifrado.toString('base64')].join(':');
}

/** Devuelve el texto original. Lanza si falta la llave, si la llave cambió o si el dato fue alterado. */
export function descifrarSecreto(guardado: string, env?: string, jwtSecret?: string): string {
  const llave = llaveCorreo(env, jwtSecret);
  if (!llave) throw new LlaveCorreoNoDisponibleError();
  const [version, iv, etiqueta, cifrado] = guardado.split(':');
  if (version !== PREFIJO || !iv || !etiqueta || !cifrado) throw new Error('Formato de secreto no reconocido.');
  const descifrador = createDecipheriv('aes-256-gcm', llave, Buffer.from(iv, 'base64'));
  descifrador.setAuthTag(Buffer.from(etiqueta, 'base64'));
  return Buffer.concat([descifrador.update(Buffer.from(cifrado, 'base64')), descifrador.final()]).toString('utf8');
}
