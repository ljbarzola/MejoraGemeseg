/**
 * Borradores de formularios largos en el navegador (localStorage): lo que la persona va escribiendo se guarda solo,
 * para no perderlo si cierra la ventana, se cae la conexión o se recarga la página. Todo acceso al almacenamiento va
 * envuelto: en una ventana privada o con el almacenamiento bloqueado simplemente no hay borrador.
 * Nunca se guardan fotos ni archivos, solo los textos y las opciones del formulario.
 */
import { getUser } from '../services/auth.service';

/** Un borrador más viejo que esto ya no se ofrece (el viaje o el catálogo pudieron cambiar). */
const VIGENCIA_MS = 7 * 24 * 3600 * 1000;

interface Sobre<T> {
  /** Marca de qué versión del registro se estaba editando (p. ej. su `updatedAt`); null en un registro nuevo. */
  base: string | null;
  guardadoEn: string;
  datos: T;
}

/** Clave por empresa, usuario y registro: en un equipo compartido nadie ve el borrador de otra persona. */
export function claveBorrador(formulario: string, registro: string | number): string {
  const u = getUser();
  return `borrador:${formulario}:${u?.companyId ?? 0}:${u?.id ?? 0}:${registro}`;
}

export function leerBorradorLocal<T>(clave: string, base: string | null): T | null {
  try {
    const crudo = localStorage.getItem(clave);
    if (!crudo) return null;
    const sobre = JSON.parse(crudo) as Sobre<T>;
    if (!sobre || typeof sobre !== 'object' || !sobre.datos) return null;
    if (sobre.base !== base) return null; // el registro cambió desde entonces: el borrador ya no vale
    if (Date.now() - new Date(sobre.guardadoEn).getTime() > VIGENCIA_MS) return null;
    return sobre.datos;
  } catch {
    return null;
  }
}

export function guardarBorradorLocal<T>(clave: string, base: string | null, datos: T): void {
  try {
    const sobre: Sobre<T> = { base, guardadoEn: new Date().toISOString(), datos };
    localStorage.setItem(clave, JSON.stringify(sobre));
  } catch {
    /* sin almacenamiento o sin espacio: se sigue sin borrador */
  }
}

export function borrarBorradorLocal(clave: string): void {
  try {
    localStorage.removeItem(clave);
  } catch {
    /* nada que borrar */
  }
}
