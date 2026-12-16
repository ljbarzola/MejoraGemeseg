/**
 * La palabra «rastrillo» (la bodega o armería de Operaciones). Antes llevaba una explicación al pasar el cursor; Leidy pidió
 * quitarla (2026-12-15): en Operaciones todos saben qué es el rastrillo. Se deja el componente para no tocar cada texto.
 */
export default function Rastrillo({ texto = 'rastrillo' }: { texto?: string }) {
  return <>{texto}</>;
}
