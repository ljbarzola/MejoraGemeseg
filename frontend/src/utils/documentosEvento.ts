/** Aviso interno de que cambió lo que hay por entregar (el contador del menú se vuelve a leer sin cambiar de pantalla). */
export const EVENTO_DOCUMENTOS = 'documentos-por-entregar-cambio';
export const avisarCambioDocumentos = () => window.dispatchEvent(new Event(EVENTO_DOCUMENTOS));
