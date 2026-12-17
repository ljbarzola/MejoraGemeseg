// Las listas opcionales del formulario de una custodia (contenedores, haciendas): pueden quedar vacías porque el
// custodio las completa en campo. Nunca se lee `lista[0]` sin comprobar que existe; el servidor deriva de la guía
// las columnas de siempre (nombre de la primera hacienda, sacos, contenedores), así que el formulario no las manda.

/** Las tarjetas llenadas de `lista`, solo si el viaje es del tipo al que pertenece esa lista; si no, ninguna. */
export function usadosDeTipo<T>(tipoViaje: string, tipoLista: string, lista: T[] | undefined | null, usado: (x: T) => boolean): T[] {
  return tipoViaje === tipoLista ? (lista ?? []).filter(usado) : [];
}
