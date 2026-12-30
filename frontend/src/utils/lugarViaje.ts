/** Cómo se lee el origen o el destino de un viaje: ciudad y dirección, lo que haya (el mismo dato en todas las pantallas). */
export function lugarViaje(ciudad?: string | null, direccion?: string | null): string {
  return [ciudad, direccion].map((t) => (t ?? '').trim()).filter(Boolean).join(' · ');
}
