/**
 * «Recursos asignados» de un viaje (M-090, 2026-12-15): quién y con qué va. Arriba el chofer, el supervisor y el
 * vehículo; abajo los custodios tripulantes y, debajo, el custodio de cabina de cada contenedor. Una persona sale UNA
 * sola vez: el custodio que va en cabina no se repite entre los tripulantes. La copia del frontend vive en
 * `frontend/src/utils/recursosViaje.ts`: si cambia una, cambia la otra.
 */
import type { GuiaCustodia, RefCustodio } from './custodia-guia.types';

export interface PersonaRecurso {
  rol: string;
  nombre: string;
  cedula: string;
}

export interface CabinaRecurso {
  /** 1, 2…: el contenedor al que acompaña. */
  contenedor: number;
  numeroContenedor: string;
  custodio: PersonaRecurso | null;
  placa: string;
  tipoVehiculo: string;
}

export interface RecursosViaje {
  chofer: PersonaRecurso | null;
  supervisor: string;
  vehiculo: string;
  tripulantes: PersonaRecurso[];
  cabinas: CabinaRecurso[];
}

type FilaViaje = Record<string, unknown>;

const REFS: RefCustodio[] = ['custodio1', 'custodio2', 'custodio3', 'custodio4'];
const ROLES: Record<RefCustodio, string> = {
  custodio1: 'Custodio 1',
  custodio2: 'Custodio 2',
  custodio3: 'Custodio 3',
  custodio4: 'Custodio 4',
};

const txt = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export function recursosDelViaje(custodia: FilaViaje, guia: GuiaCustodia | null | undefined): RecursosViaje {
  const persona = (rol: string, nombre: unknown, cedula: unknown): PersonaRecurso | null =>
    txt(nombre) ? { rol, nombre: txt(nombre), cedula: txt(cedula) } : null;
  const deRef = (ref: RefCustodio) => persona(ROLES[ref], custodia[`${ref}Name`], custodia[`${ref}Cedula`]);

  const cabinas: CabinaRecurso[] = [];
  const enCabina = new Set<RefCustodio>();
  (guia?.contenedores ?? []).forEach((c, i) => {
    const ref = c.cabina?.custodio ?? null;
    const placa = txt(c.cabina?.placa);
    const tipoVehiculo = txt(c.cabina?.tipoVehiculo);
    const custodio = ref && REFS.includes(ref) ? deRef(ref) : null;
    if (!custodio && !placa && !tipoVehiculo) return;
    if (ref && custodio) enCabina.add(ref);
    cabinas.push({ contenedor: i + 1, numeroContenedor: txt(c.numero), custodio, placa, tipoVehiculo });
  });

  const patrulla = txt(custodia.patrulla);
  const placaGemeseg = txt(custodia.placa);
  const vehiculo = [patrulla ? `Patrulla ${patrulla}` : '', placaGemeseg ? `Placa ${placaGemeseg}` : '']
    .filter(Boolean)
    .join(' · ');

  return {
    chofer: persona('Chofer custodio', custodia.choferName, custodia.choferCedula),
    supervisor: txt(guia?.supervisor),
    vehiculo,
    tripulantes: REFS.filter((r) => !enCabina.has(r))
      .map(deRef)
      .filter((p): p is PersonaRecurso => !!p),
    cabinas,
  };
}
