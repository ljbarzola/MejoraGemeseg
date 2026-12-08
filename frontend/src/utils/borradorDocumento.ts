// Borrador de «Generar documento» (RRHH): lo que la persona escribió a mano en los campos de una
// plantilla para un guardia concreto. Vive en localStorage, por plantilla + cédula, para que no se
// pierda si sale a completar la ficha del guardia o navega sin querer.
//
// Solo se guardan los campos que la persona CAMBIÓ respecto de lo que llenó el sistema: así, al
// volver, lo que el sistema ahora sabe (por ejemplo, lo recién completado en la ficha) manda sobre
// lo que la persona nunca tocó.

const PREFIJO = 'rrhh-doc-borrador:';
const CLAVE_PENDIENTE = 'rrhh-doc-borrador-pendiente';
const SIETE_DIAS_MS = 7 * 24 * 60 * 60 * 1000;

export interface BorradorDocumento {
  templateId: number;
  templateName: string;
  cedula: string;
  nombre: string;
  savedAt: number;
  /** Solo los campos que la persona cambió (variableName → valor escrito). */
  typed: Record<string, string>;
}

export interface RetornoPendiente {
  templateId: number;
  cedula: string;
  nombre: string;
  savedAt: number;
}

const claveBorrador = (templateId: number, cedula: string) => `${PREFIJO}${templateId}:${cedula}`;

function leerJson<T>(clave: string): T | null {
  try {
    const raw = window.localStorage.getItem(clave);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

const vigente = (savedAt: unknown) => typeof savedAt === 'number' && Date.now() - savedAt <= SIETE_DIAS_MS;

export function leerBorrador(templateId: number, cedula: string): BorradorDocumento | null {
  if (!templateId || !cedula) return null;
  const clave = claveBorrador(templateId, cedula);
  const b = leerJson<BorradorDocumento>(clave);
  if (!b || !b.typed || typeof b.typed !== 'object' || !vigente(b.savedAt)) {
    if (b) borrarBorrador(templateId, cedula);
    return null;
  }
  return b;
}

export function guardarBorrador(b: Omit<BorradorDocumento, 'savedAt'>): void {
  try {
    window.localStorage.setItem(claveBorrador(b.templateId, b.cedula), JSON.stringify({ ...b, savedAt: Date.now() }));
  } catch {
    // Sin espacio o localStorage bloqueado: el borrador es una comodidad, no debe romper la pantalla.
  }
}

export function borrarBorrador(templateId: number, cedula: string): void {
  try {
    window.localStorage.removeItem(claveBorrador(templateId, cedula));
    const p = leerJson<RetornoPendiente>(CLAVE_PENDIENTE);
    if (p && p.templateId === templateId && p.cedula === cedula) window.localStorage.removeItem(CLAVE_PENDIENTE);
  } catch {
    // ver arriba
  }
}

/** Marca a qué plantilla + guardia hay que volver al reabrir «Generar documento». */
export function guardarRetornoPendiente(p: Omit<RetornoPendiente, 'savedAt'>): void {
  try {
    window.localStorage.setItem(CLAVE_PENDIENTE, JSON.stringify({ ...p, savedAt: Date.now() }));
  } catch {
    // ver arriba
  }
}

export function leerRetornoPendiente(): RetornoPendiente | null {
  const p = leerJson<RetornoPendiente>(CLAVE_PENDIENTE);
  if (!p || !p.templateId || !p.cedula || !vigente(p.savedAt)) return null;
  // Solo vale si el borrador al que apunta sigue ahí.
  if (!leerJson<BorradorDocumento>(claveBorrador(p.templateId, p.cedula))) return null;
  return p;
}

export function borrarRetornoPendiente(): void {
  try {
    window.localStorage.removeItem(CLAVE_PENDIENTE);
  } catch {
    // ver arriba
  }
}
