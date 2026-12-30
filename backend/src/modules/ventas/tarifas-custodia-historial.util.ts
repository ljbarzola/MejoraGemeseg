// Historial de las tarifas del cotizador de custodia: qué cambió entre lo que había y lo que se guardó.
import type { TarifasCustodia } from './cotizador-custodia.util';

export interface CambioTarifa {
  campo: string;
  antes: string;
  despues: string;
}

export const NOMBRE_CAMPO: Partial<Record<keyof TarifasCustodia, string>> = {
  combustibleGalon: 'Combustible ($/galón)',
  rendimientoKmGalon: 'Rendimiento (km/galón)',
  mantenimientoKm: 'Mantenimiento propio ($/km)',
  depreciacionKm: 'Depreciación propia ($/km)',
  alquilerDia: 'Alquiler del vehículo ($/día)',
  seguroAlquilerDia: 'Seguro del alquiler ($/día)',
  cargoKmAlquilado: 'Cargo por km alquilado ($/km)',
  esperaVehiculoHora: 'Espera del vehículo ($/hora)',
  adicionalChofer: 'Adicional por chofer ($/viaje)',
  minAgentes: 'Mínimo de custodios',
  comida: 'Alimentación por comida ($)',
  hospedaje: 'Hospedaje por noche ($)',
  seguroOperacion: 'Seguro de la operación ($)',
  administracionFija: 'Administración fija ($)',
  equipos: 'Equipos y comunicaciones ($)',
  imprevistosPct: 'Imprevistos (%)',
  recargoPct: 'Recargo de ganancia (%)',
};

const NADA = '—';

/** Compara dos listas por su clave (nombre de región o id del extra) y anota altas, bajas y cambios. */
function compararLista<T>(
  antes: T[],
  despues: T[],
  clave: (x: T) => string,
  nombre: (x: T) => string,
  valor: (x: T) => string,
): CambioTarifa[] {
  const cambios: CambioTarifa[] = [];
  const previos = new Map(antes.map((x) => [clave(x), x]));
  for (const x of despues) {
    const p = previos.get(clave(x));
    previos.delete(clave(x));
    if (!p) cambios.push({ campo: nombre(x), antes: NADA, despues: valor(x) });
    else if (valor(p) !== valor(x) || nombre(p) !== nombre(x)) cambios.push({ campo: nombre(x), antes: valor(p), despues: valor(x) });
  }
  for (const p of previos.values()) cambios.push({ campo: nombre(p), antes: valor(p), despues: NADA });
  return cambios;
}

export function diferenciasTarifas(antes: TarifasCustodia, despues: TarifasCustodia): CambioTarifa[] {
  const sueltos = (Object.keys(NOMBRE_CAMPO) as (keyof TarifasCustodia)[])
    .filter((k) => antes[k] !== despues[k])
    .map((k) => ({ campo: NOMBRE_CAMPO[k] as string, antes: String(antes[k]), despues: String(despues[k]) }));
  return [
    ...sueltos,
    ...compararLista(antes.regiones, despues.regiones, (r) => r.nombre.toLowerCase(), (r) => `Región ${r.nombre} ($/viaje)`, (r) => String(r.agente)),
    ...compararLista(
      antes.extras,
      despues.extras,
      (x) => x.id,
      (x) => `Extra «${x.nombre}»`,
      (x) => `${x.valor}${x.modo === 'PORCENTAJE' ? ' %' : ` $${x.unidad ? ` por ${x.unidad}` : ''}`}`,
    ),
  ];
}
