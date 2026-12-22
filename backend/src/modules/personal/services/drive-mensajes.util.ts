/**
 * Texto corto y entendible para un fallo de Google Drive (2026-12-22). El detalle técnico (mensaje del cliente de Google, rutas, cuenta
 * de servicio) va solo al log del servidor; a la pantalla solo llega esto. Nunca incluye la cuenta de servicio ni nombres de archivos de credenciales.
 */
export function motivoDriveAmable(err: unknown): string {
  const e = err as { message?: string; code?: number | string; response?: { status?: number } };
  const texto = String(e?.message ?? '').toLowerCase();
  const codigo = Number(e?.code ?? e?.response?.status);
  if (texto.includes('no configurado') || texto.includes('credenciales') || texto.includes('no hay conexión')) {
    return 'No hay conexión con Google Drive en este momento.';
  }
  if (codigo === 404 || texto.includes('not found') || texto.includes('no se encontr')) {
    return 'No se encontró la carpeta o el archivo en Drive.';
  }
  if (codigo === 403 || texto.includes('permission') || texto.includes('forbidden') || texto.includes('insufficient')) {
    return 'Gemeseg no tiene permiso sobre esa carpeta de Drive. Pide a Sistemas que la comparta.';
  }
  return 'Google Drive no respondió.';
}
