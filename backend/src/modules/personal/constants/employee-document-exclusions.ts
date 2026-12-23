// Archivos que el propio sistema deja en la carpeta de Drive de una persona y que
// nunca deben tratarse como un documento subido por ella.
//
// Lo único que el sistema escribe hoy es el marcador de "quitar de la lista".
// Los archivos de datos (con cualquier nombre) que hayan quedado de versiones
// anteriores tampoco son documentos de la persona: se ignoran por su extensión.

// Lo escribe "quitar de la lista" en la carpeta de un guardia que ya está
// fuera. El sync lo ve y no vuelve a crear el registro. No es un documento
// de la persona.
export const NO_MOSTRAR_EN_LISTA_FILENAME = 'no-mostrar-en-lista.txt';

const EXTENSIONES_NO_DOCUMENTO = ['.json'];

/** true si el archivo es interno del sistema (o un resto de datos) y no un documento de la persona. */
export function esArchivoNoDocumento(nombre: string | null | undefined): boolean {
  const n = String(nombre ?? '').trim().toLowerCase();
  if (!n) return false;
  return n === NO_MOSTRAR_EN_LISTA_FILENAME || EXTENSIONES_NO_DOCUMENTO.some((ext) => n.endsWith(ext));
}
