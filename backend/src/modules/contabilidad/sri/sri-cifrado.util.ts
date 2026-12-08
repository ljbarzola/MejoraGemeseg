import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'crypto';

/**
 * Cifrado del certificado .p12 y de su contraseña antes de guardarlos en la base (AES-256-GCM).
 * La clave sale de la variable de entorno `SRI_CERT_ENCRYPTION_KEY` (texto de al menos 16 caracteres, secreto de producción):
 * sin ella no se guarda ni se lee nada. Formato guardado: `v1.<iv>.<etiqueta>.<datos>` en base64.
 */
export const VARIABLE_CLAVE_CIFRADO = 'SRI_CERT_ENCRYPTION_KEY';

export class ClaveCifradoFaltanteError extends Error {
  constructor() {
    super('El servidor no tiene configurada la clave de cifrado del certificado. Pide a Sistemas que la configure antes de subirlo.');
  }
}

export class CertificadoIlegibleError extends Error {
  constructor() {
    super('No se pudo leer el certificado guardado (cambió la clave de cifrado del servidor). Vuelve a subirlo.');
  }
}

const SAL = 'gemeseg-sri-cert-v1';

function claveDerivada(): Buffer {
  const base = process.env[VARIABLE_CLAVE_CIFRADO] ?? '';
  if (base.length < 16) throw new ClaveCifradoFaltanteError();
  return scryptSync(base, SAL, 32);
}

export const hayClaveCifrado = (): boolean => (process.env[VARIABLE_CLAVE_CIFRADO] ?? '').length >= 16;

export function cifrar(datos: Buffer | string): string {
  const clave = claveDerivada();
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', clave, iv);
  const cifrado = Buffer.concat([c.update(typeof datos === 'string' ? Buffer.from(datos, 'utf8') : datos), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), cifrado.toString('base64')].join('.');
}

export function descifrar(guardado: string): Buffer {
  const clave = claveDerivada();
  const [version, iv, etiqueta, datos] = guardado.split('.');
  if (version !== 'v1' || !iv || !etiqueta || !datos) throw new CertificadoIlegibleError();
  try {
    const d = createDecipheriv('aes-256-gcm', clave, Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(etiqueta, 'base64'));
    return Buffer.concat([d.update(Buffer.from(datos, 'base64')), d.final()]);
  } catch {
    throw new CertificadoIlegibleError();
  }
}
