import { promises as dns } from 'dns';

/**
 * Detección del tipo de casilla (2026-12-11). Orden:
 * 1. @gmail.com / @googlemail.com (cuenta personal) → GMAIL_PERSONAL: la delegación de Workspace no puede impersonarla;
 *    va por SMTP (smtp.gmail.com) con una contraseña de aplicación.
 * 2. Si Gmail API puede impersonar esa dirección (usuario de nuestro Workspace) → GOOGLE, sin contraseña. Se mira ANTES
 *    que el MX porque un dominio puede tener Workspace sin MX de Google (gemeseg.com tiene su correo entrante en DirectAdmin).
 * 3. Si no: por el registro MX. Sin MX → SIN_MX. MX de Google pero la dirección no es usuario de Workspace → NO_WORKSPACE.
 *    Cualquier otro MX → SMTP, con el MX de menor prioridad como servidor (gemeseg.com → mail.gemeseg.com).
 */
export type TipoDetectado = 'GOOGLE' | 'GMAIL_PERSONAL' | 'SMTP' | 'SIN_MX' | 'NO_WORKSPACE';

export const SMTP_GMAIL = 'smtp.gmail.com';
export type ComprobarWorkspace = (email: string) => Promise<boolean>;

export interface DeteccionCorreo {
  tipo: TipoDetectado;
  /** Servidor de correo (MX de menor prioridad) cuando tipo = SMTP. */
  host: string | null;
  mx: string[];
}

export type ResolverMx = (dominio: string) => Promise<{ exchange: string; priority: number }[]>;

export const MENSAJE_NO_WORKSPACE =
  'Ese correo usa Google, pero no existe como usuario de Google Workspace de la empresa; revisa el correo.';

export const MENSAJE_SIN_MX =
  'No encontramos el servidor de correo de ese dominio; revisa el correo o abre Opciones avanzadas.';

const limpiar = (mx: string) => mx.trim().toLowerCase().replace(/\.$/, '');

export const esMxDeGoogle = (mx: string): boolean => /(^|\.)(google|googlemail)\.com$/.test(limpiar(mx));

export const esGmailPersonal = (dominio: string | null): boolean => dominio === 'gmail.com' || dominio === 'googlemail.com';

export const dominioDe = (email: string): string | null => {
  const m = /^[^\s@]+@([^\s@]+\.[^\s@]+)$/.exec(email.trim());
  return m ? m[1].toLowerCase() : null;
};

export async function detectarCorreo(
  email: string,
  resolver: ResolverMx = (d) => dns.resolveMx(d),
  esWorkspace?: ComprobarWorkspace,
): Promise<DeteccionCorreo> {
  const dominio = dominioDe(email);
  const vacio: DeteccionCorreo = { tipo: 'SIN_MX', host: null, mx: [] };
  if (!dominio) return vacio;
  if (esGmailPersonal(dominio)) return { tipo: 'GMAIL_PERSONAL', host: SMTP_GMAIL, mx: [] };
  if (esWorkspace && (await esWorkspace(email))) return { tipo: 'GOOGLE', host: null, mx: [] };
  let registros: { exchange: string; priority: number }[];
  try {
    registros = await resolver(dominio);
  } catch {
    // ENOTFOUND / ENODATA / tiempo agotado: para quien escribe es lo mismo, el dominio no tiene correo que podamos ver.
    return vacio;
  }
  const mx = [...(registros ?? [])]
    .sort((a, b) => a.priority - b.priority)
    .map((r) => limpiar(r.exchange ?? ''))
    .filter((e) => e && e !== '.');
  if (!mx.length) return vacio;
  if (esMxDeGoogle(mx[0])) return { tipo: 'NO_WORKSPACE', host: null, mx };
  return { tipo: 'SMTP', host: mx[0], mx };
}
