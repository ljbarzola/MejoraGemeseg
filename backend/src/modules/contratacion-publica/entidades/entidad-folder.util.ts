/**
 * Tipo de carpeta de Drive (FolderConfig.type): la carpeta raíz ÚNICA de
 * Contratación Pública. Cada entidad tiene una subcarpeta ahí dentro.
 */
export const DRIVE_FOLDER_TYPE_ENTREGAS = 'CP_ENTREGAS';

/**
 * Carpeta de los pedidos que NO son de una entidad (documentos generales y procesos por participar): vive dentro de la
 * carpeta raíz de Contratación Pública, pero no es una entidad, así que la sincronización no la ofrece como tal.
 */
export const NOMBRE_CARPETA_PEDIDOS = 'Documentos solicitados';

/**
 * Carpeta de los documentos de la empresa (permisos, pólizas, convenio marco…): vive dentro de la carpeta raíz de Contratación
 * Pública con una subcarpeta «General» y una por provincia. No es una entidad: la sincronización la ignora.
 */
export const NOMBRE_CARPETA_EMPRESA = 'Documentación de la empresa';

/** Nombre apto para una carpeta o archivo de Drive (sin caracteres prohibidos, máx. 120). */
export function nombreCarpeta(texto: string): string {
  return (
    texto
      .replace(/[\\/:*?"<>|]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || 'Sin nombre'
  );
}

/**
 * Clave para comparar nombres de entidad/carpeta: sin diferencias de
 * mayúsculas ni de espacios. Misma regla que `DriveService.findChildFolderByName`
 * (no quita tildes), así lo que Drive considera "la misma carpeta" coincide con
 * lo que el sistema considera "la misma entidad".
 */
export function claveNombre(texto: string): string {
  return nombreCarpeta(texto).toLocaleLowerCase('es');
}
